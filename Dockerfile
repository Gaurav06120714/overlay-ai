# Overlay: website (Next.js) + API server (Express) in ONE container, so one always-on free instance serves
# overlayai.dev. The server listens on $PORT (public) and streams page requests to the website on 127.0.0.1:3000.

# ---------- website ----------
FROM node:20-alpine AS web
WORKDIR /repo/web
COPY web/package*.json ./
RUN npm install
COPY web/ ./
COPY docs/ /repo/docs/
ENV NEXT_PUBLIC_API_URL=/api
# Baked into the pages at build time: link previews (og:image), canonical URLs and structured data.
ENV NEXT_PUBLIC_APP_URL=https://overlayai.dev
# Readable by the runtime user whatever permissions the checkout had.
RUN npm run build && chmod -R a+rX public .next

# ---------- server ----------
FROM node:20-alpine AS server
WORKDIR /app
RUN apk add --no-cache openssl
COPY server/package*.json ./
RUN npm install
COPY server/ ./
RUN npx prisma generate && npm run build && npm prune --omit=dev

# ---------- runtime ----------
FROM node:20-alpine
WORKDIR /app
ENV NODE_ENV=production
RUN apk add --no-cache openssl && addgroup -S app && adduser -S app -G app
COPY --from=server /app/node_modules ./node_modules
COPY --from=server /app/dist ./dist
COPY --from=server /app/prisma ./prisma
COPY --from=server /app/package.json ./package.json
COPY --from=web /repo/web/.next/standalone ./web
COPY --from=web /repo/web/.next/static ./web/.next/static
COPY --from=web /repo/web/public ./web/public
COPY start.sh ./start.sh
USER app
EXPOSE 10000
CMD ["sh", "./start.sh"]
