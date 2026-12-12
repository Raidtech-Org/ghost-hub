#!/bin/sh
set -e

CONFIG_DIR=/app/dist/config
DATA_DIR="${DATA_DIR:-/app/data}"

mkdir -p "$CONFIG_DIR" "$DATA_DIR"

# Copy the default configuration without overwriting existing files
cp -rn /app/defaults/config/. "$CONFIG_DIR"/

if [ "$(id -u)" = "0" ]; then
    # Volumes mounted from the host are often owned by root:
    # hand them to the "node" user before dropping privileges.
    chown -R node:node "$CONFIG_DIR" "$DATA_DIR"
    exec su-exec node node /app/server.js
fi

exec node /app/server.js
