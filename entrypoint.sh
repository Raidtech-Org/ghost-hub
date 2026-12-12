#!/bin/sh
set -e

CONFIG_DIR=/app/dist/config
DATA_DIR="${DATA_DIR:-/app/data}"

mkdir -p "$CONFIG_DIR" "$DATA_DIR"

# Copie la configuration par défaut sans écraser les fichiers existants
cp -rn /app/defaults/config/. "$CONFIG_DIR"/

if [ "$(id -u)" = "0" ]; then
    # Les volumes montés depuis l'hôte appartiennent souvent à root :
    # on les rend accessibles à l'utilisateur "node" avant de lâcher les droits.
    chown -R node:node "$CONFIG_DIR" "$DATA_DIR"
    exec su-exec node node /app/server.js
fi

exec node /app/server.js
