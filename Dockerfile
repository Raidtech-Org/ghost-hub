# --- Stage 1: build the front-end with Vite ---
FROM node:26-alpine AS build

WORKDIR /app

COPY package*.json ./
RUN npm ci

COPY . .
RUN npm run build


# --- Stage 2: runtime image (no Vite, no dev dependencies) ---
FROM node:26-alpine

ENV NODE_ENV=production

# su-exec: the entrypoint starts as root to prepare the volumes,
# then runs Node as the unprivileged "node" user.
RUN apk add --no-cache su-exec

WORKDIR /app

COPY package*.json ./
RUN npm ci --omit=dev && npm cache clean --force

COPY --from=build /app/dist ./dist
COPY public/config ./defaults/config
COPY server.js entrypoint.sh ./
COPY lib ./lib
COPY routes ./routes
COPY scripts/reset-admin.js ./scripts/

RUN mkdir -p /app/data /app/dist/config

VOLUME ["/app/dist/config", "/app/data"]

EXPOSE 4173

HEALTHCHECK CMD wget -nv --spider --tries=1 http://127.0.0.1:4173/api/health || exit 1

CMD ["sh", "/app/entrypoint.sh"]
