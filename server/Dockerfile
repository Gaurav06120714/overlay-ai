# Overlay server — multi-stage build.
# Targets:
#   development → hot-reload via nodemon (used by docker-compose.override.yml)
#   production  → compiled dist on a slim non-root runtime (default)

# ---------- base ----------
FROM node:20-alpine AS base
WORKDIR /app
ENV NODE_ENV=development
# libssl/openssl are required by Prisma's query engine on Alpine.
RUN apk add --no-cache openssl

# ---------- deps (all deps, for building + dev) ----------
FROM base AS deps
COPY package*.json ./
RUN npm install

# ---------- development ----------
FROM base AS development
COPY --from=deps /app/node_modules ./node_modules
COPY . .
EXPOSE 4000
CMD ["npm", "run", "dev"]

# ---------- builder (compile TS, generate Prisma client) ----------
FROM base AS builder
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN npx prisma generate && npm run build && npm prune --omit=dev

# ---------- production ----------
FROM node:20-alpine AS production
WORKDIR /app
ENV NODE_ENV=production
RUN apk add --no-cache openssl && addgroup -S app && adduser -S app -G app
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/dist ./dist
COPY --from=builder /app/prisma ./prisma
COPY --from=builder /app/package.json ./package.json
USER app
EXPOSE 4000
# Apply committed migrations on boot (prod-safe — no data loss, no fabricated drift),
# then serve. `migrate deploy` is idempotent: a no-op when the DB is already up to date.
# ENCRYPTION_KEY must be 64 hex chars; when only ENCRYPTION_SEED is set (Render generates it), derive a stable key from it.
# REDIS_DB picks a separate Redis database on a shared instance (keys and job queues stay apart).
CMD ["sh", "-c", "[ -z \"$ENCRYPTION_KEY\" ] && [ -n \"$ENCRYPTION_SEED\" ] && export ENCRYPTION_KEY=$(printf %s \"$ENCRYPTION_SEED\" | sha256sum | cut -c1-64); [ -n \"$REDIS_DB\" ] && export REDIS_URL=\"${REDIS_URL%/}/$REDIS_DB\"; npx prisma migrate deploy || echo 'prisma migrate deploy failed (continuing)'; node dist/index.js"]
