# --- Étape 1 : build du front avec Vite ---
FROM node:26-alpine AS build

WORKDIR /app

COPY package*.json ./
RUN npm ci

COPY . .
RUN npm run build


# --- Étape 2 : image d'exécution (sans Vite ni dépendances de dev) ---
FROM node:26-alpine

ENV NODE_ENV=production

# su-exec : l'entrypoint démarre en root pour préparer les volumes,
# puis lance Node avec l'utilisateur non privilégié "node".
RUN apk add --no-cache su-exec

WORKDIR /app

COPY package*.json ./
RUN npm ci --omit=dev && npm cache clean --force

COPY --from=build /app/dist ./dist
COPY public/config ./defaults/config
COPY server.js entrypoint.sh ./
COPY lib ./lib
COPY routes ./routes

RUN mkdir -p /app/data /app/dist/config

VOLUME ["/app/dist/config", "/app/data"]

EXPOSE 4173

HEALTHCHECK CMD wget -nv --spider --tries=1 http://127.0.0.1:4173/api/health || exit 1

CMD ["sh", "/app/entrypoint.sh"]
