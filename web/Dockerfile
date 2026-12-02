# Overlay website + coding hub — Next.js standalone (Node 20). Built from the REPO ROOT (see render.yaml) so the
# Overlay landing pages in ../docs are copied into public/ by `npm run build` (prebuild → npm run site).
FROM node:20-alpine AS builder
WORKDIR /repo/web
COPY web/package*.json ./
RUN npm install
COPY web/ ./
COPY docs/ /repo/docs/
ARG NEXT_PUBLIC_API_URL=/api
ARG NEXT_PUBLIC_GITHUB_CLIENT_ID
ARG NEXT_PUBLIC_GOOGLE_CLIENT_ID
ENV NEXT_PUBLIC_API_URL=$NEXT_PUBLIC_API_URL \
    NEXT_PUBLIC_GITHUB_CLIENT_ID=$NEXT_PUBLIC_GITHUB_CLIENT_ID \
    NEXT_PUBLIC_GOOGLE_CLIENT_ID=$NEXT_PUBLIC_GOOGLE_CLIENT_ID
RUN npm run build

FROM node:20-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production
COPY --from=builder /repo/web/.next/standalone ./
COPY --from=builder /repo/web/.next/static ./.next/static
COPY --from=builder /repo/web/public ./public
EXPOSE 3000
ENV PORT=3000 HOSTNAME=0.0.0.0
CMD ["node", "server.js"]
