# ⚡ RAIDTECH HUB

### Your self-hosted services, unified.

<p align="center">
  <img src="public/img/icon.png" width="110" alt="Raidtech Hub">
</p>

<p align="center">
  <strong>One interface. One ecosystem. Full control.</strong>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/RAIDTECH-HUB-8B5CF6?style=for-the-badge">
  <img src="https://img.shields.io/badge/SELF--HOSTED-YES-22C55E?style=for-the-badge">
  <img src="https://img.shields.io/badge/DOCKER-SUPPORTED-2496ED?style=for-the-badge&logo=docker&logoColor=white">
  <img src="https://img.shields.io/badge/LICENSE-MIT-green?style=for-the-badge">
</p>

<img width="1852" height="1034" alt="Raidtech Hub screenshot" src="screenshot.jpg" />

---

## 🚀 About

**Raidtech Hub** is a customized self-hosted dashboard developed as part of the Raidtech ecosystem. It is based on [Honey](https://github.com/dani3l0/honey) by dani3l0 (see [Credits](#-credits)).

It provides a centralized interface to access services, manage applications and monitor infrastructure, while bringing the Raidtech project roadmap directly into the Hub.

Built around simplicity, customization and control, Raidtech Hub brings together essential tools for managing a self-hosted environment.

## ✨ Features

| Feature | Description |
|---|---|
| 🏠 Dashboard | Centralized access to services |
| ⚙️ Administration | Manage and configure applications |
| 📊 Monitoring | Uptime Kuma integration |
| 🔄 Synchronization | Synchronize managed monitors with the public status page |
| 🔐 Authentication | Authentik integration through OpenID Connect |
| 🧭 Roadmap | Browse public project updates, upcoming features and released changes |
| 💬 Community feedback | Vote on feedback items and react to roadmap entries |
| 🔔 Release notifications | Get an in-app indicator when new roadmap items are released |
| 🖼️ Image viewer | Open roadmap images in an enlarged viewer |
| 🎨 Custom UI | Personalized interface, styles and visual components |
| 🧩 Integrations | Connected services within the Raidtech ecosystem |

## 🔗 Integrations

### Uptime Kuma

Raidtech Hub integrates directly with Uptime Kuma through Socket.IO.

Implemented capabilities:

- Create monitoring instances for managed services.
- Update existing monitor names and URLs.
- Remove monitors managed by Raidtech Hub.
- Synchronize monitors with the Raidtech public status page.
- Preserve existing status page groups and monitor memberships.
- Reuse existing monitors when possible.

### Authentik

Authentication is handled through OpenID Connect (OIDC), using `openid-client`.

The integration provides centralized authentication through an Authentik identity provider.

### Raidtech Roadmap

The Hub displays public roadmap entries from the Raidtech ecosystem through the [Raidtech Roadmap](https://roadmap.raidtech.xyz/).

Implemented capabilities:

- Browse public entries by status: Released, Feedback Status and Upcoming.
- Open an entry to view its details, tags, dates and content.
- Vote on entries in the Feedback Status category.
- React to other roadmap entries with predefined reactions.
- See reaction counts and the current user's interaction state.
- Display a notification indicator when new entries are released.
- Enlarge roadmap images in an integrated image viewer.
- Retrieve roadmap data through a Hub API proxy with short-lived caching.

Roadmap voting and reactions are available without requiring a Hub account. The Hub proxy applies origin validation, rate limits and cooldowns to write actions.

Rate limits are applied per client IP, as computed by Express from `TRUST_PROXY`. Set it to the exact number of reverse proxies in front of the Hub, and do not expose port 4173 directly to the Internet: otherwise a client could forge `X-Forwarded-For`.

## 🛠️ Technology Stack

| Component | Technology |
|---|---|
| Runtime | Node.js 26 (24+ supported) |
| Frontend build | Vite 5 |
| Backend | Express 5 |
| Authentication | OpenID Connect |
| Monitoring communication | Socket.IO Client |
| HTTP security | Helmet |
| Session management | Express Session, persisted in SQLite (`node:sqlite`) |
| Deployment | Docker |
| Version control | Git / GitHub |

## 🏗️ Architecture

```text
                   USER
                     |
                     v
             +---------------+
             |  RAIDTECH HUB |
             |               |
             |  Dashboard    |
             |  Backend API  |
             |  Roadmap UI   |
             +-------+-------+
                     |
       +-------------+-------------+
       |             |             |
       v             v             v
 +-----------+ +-----------+ +----------------+
 | Authentik  | | Uptime    | | Raidtech       |
 | OIDC      | | Kuma      | | Roadmap API    |
 +-----------+ +-----+-----+ +----------------+
                     |
                     v
             +---------------+
             | Raidtech      |
             | Status Page   |
             +---------------+
```

## 📦 Installation

### Requirements

- Docker (with Docker Compose)
- Git
- An Authentik instance for OIDC authentication
- A reverse proxy serving the Hub over HTTPS
- Optional: an Uptime Kuma instance for monitoring integration

### 1. Clone the repository

```bash
git clone https://github.com/raidoudou/raidtech-hub.git
cd raidtech-hub
```

### 2. Configure environment variables

```bash
cp .env.example .env
```

Fill in `.env` for your own environment (see the [Configuration Reference](#-configuration-reference)).

**Never commit this file or share its contents.**

### 3. Build and start

```bash
docker compose up -d --build
```

On first start, the default configuration from `public/config/config.json` is copied to `./config` without overwriting existing files. Sessions are stored in `./data`.

The application listens on port **4173**, bound to `127.0.0.1` by default in `docker-compose.yaml`: put your reverse proxy in front of it.

See [Deploy with Docker Compose](#-deploy-with-docker-compose) for the complete walkthrough: Authentik provider, reverse proxy, checks, updates and backups.

<details>
<summary>Without Docker Compose</summary>

```bash
docker build -t raidtech-hub:latest .

docker run -d \
  --name raidtech-hub \
  --restart unless-stopped \
  -p 127.0.0.1:4173:4173 \
  -v "$(pwd)/config:/app/dist/config" \
  -v "$(pwd)/data:/app/data" \
  --env-file .env \
  raidtech-hub:latest
```

</details>

### Upgrading from an earlier version

- Add the `./data` volume, otherwise sessions are lost when the container is recreated.
- Services now have a stable `id`. Existing `config.json` files are migrated automatically on first start.
- The container now runs Node as the unprivileged `node` user. The entrypoint fixes the ownership of the mounted `config` and `data` directories automatically.

## 🚢 Deploy with Docker Compose

This walkthrough deploys the Hub on a server with Docker Compose, behind an HTTPS reverse proxy. The examples use `hub.example.com` for the Hub and `auth.example.com` for Authentik: replace them with your own domains.

### 1. Create the Authentik provider

In Authentik, create an **OAuth2/OpenID Provider** and an **Application** that uses it:

| Setting | Value |
|---|---|
| Client type | Confidential |
| Redirect URI | `https://hub.example.com/auth/callback` |
| Scopes | `openid`, `profile`, `email` |

Then create a group named `Raidtech Hub Admins` (or the value of `ADMIN_GROUP`) and add the users who may edit services. Authentik sends group membership in the `groups` claim of the `profile` scope.

Copy these values into `.env`:

| Authentik | `.env` |
|---|---|
| OpenID Configuration Issuer (`https://auth.example.com/application/o/<slug>/`) | `OIDC_ISSUER` |
| Client ID | `OIDC_CLIENT_ID` |
| Client Secret | `OIDC_CLIENT_SECRET` |
| Redirect URI | `OIDC_REDIRECT_URI` |

Generate the session secret with `openssl rand -hex 32` and put it in `SESSION_SECRET`.

### 2. Prepare the server

```bash
git clone https://github.com/raidoudou/raidtech-hub.git
cd raidtech-hub
cp .env.example .env
nano .env    # fill in the values from step 1
```

The repository's `docker-compose.yaml` is ready to use:

```yaml
services:
  raidtech-hub:
    build: .
    image: raidtech-hub:latest
    container_name: raidtech-hub
    restart: unless-stopped
    env_file: .env
    volumes:
      - ./config:/app/dist/config   # config.json (services, UI settings)
      - ./data:/app/data            # sessions database
    ports:
      - "127.0.0.1:4173:4173"       # reachable only from the host
```

### 3. Configure the reverse proxy

The Hub must be served over HTTPS (session cookies are `Secure` by default), and the proxy must forward the `Host` header and the original scheme. Without them, admin changes are rejected with `403 Invalid request origin`.

**Proxy on the same host**, for example Caddy:

```caddyfile
hub.example.com {
    reverse_proxy 127.0.0.1:4173
}
```

or nginx:

```nginx
server {
    listen 443 ssl;
    server_name hub.example.com;
    # ssl_certificate / ssl_certificate_key ...

    location / {
        proxy_pass http://127.0.0.1:4173;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

Keep `TRUST_PROXY=1`: there is exactly one proxy in front of the Hub.

**Proxy in another container** (Traefik, Nginx Proxy Manager, Caddy...): attach the Hub to the proxy's Docker network and remove the published port. Create a `docker-compose.override.yml` next to `docker-compose.yaml`:

```yaml
services:
  raidtech-hub:
    ports: !reset []
    networks:
      - proxy

networks:
  proxy:
    external: true   # name of your reverse proxy's network
```

Then point the proxy to `http://raidtech-hub:4173`. Docker Compose merges the override file automatically (the `!reset` tag needs Docker Compose 2.24 or later).

**Proxy on another machine**: publish `"4173:4173"` instead of `127.0.0.1:4173:4173`, and allow only the proxy's IP address in your firewall. Never expose port 4173 to the Internet: a client could then forge `X-Forwarded-For`.

### 4. Start and check

```bash
docker compose up -d --build
docker compose ps                        # STATUS should become "healthy"
curl http://127.0.0.1:4173/api/health    # {"status":"ok"}
docker compose logs -f raidtech-hub
```

In the logs, look for `Authentik OIDC discovery successful`. Then open `https://hub.example.com`, click the profile button and sign in with an account from the admin group: the edit button appears on the Services page.

### 5. Update

```bash
cd raidtech-hub
git pull
docker compose up -d --build
docker image prune -f    # remove the old image layers
```

`config` and `data` are kept: they live in host directories, outside the image.

### 6. Back up

Back up the `config` directory (services and UI settings), the `data` directory (sessions) and your `.env` file. To restore, copy them back next to `docker-compose.yaml` and run `docker compose up -d`.

### Use the published image instead of building

Pushing a `v*` tag (for example `v1.0.0`) runs the `Create and publish a Docker image` workflow, which publishes the image to `ghcr.io/raidoudou/raidtech-hub` for `amd64` and `arm64`. You can then deploy without cloning the repository: keep only `docker-compose.yaml` and `.env`, and replace `build: .` and `image:` with:

```yaml
    image: ghcr.io/raidoudou/raidtech-hub:v1.0.0
```

To update, change the tag and run `docker compose pull && docker compose up -d`. A new GitHub package is private by default: make it public in its package settings, or run `docker login ghcr.io` on the server.

## 🔐 Configuration Reference

`.env.example` lists every variable with an example value.

### Authentication

| Variable | Required | Description |
|---|---|---|
| `OIDC_ISSUER` | yes | Authentik OpenID Connect issuer URL |
| `OIDC_CLIENT_ID` | yes | OIDC application client ID |
| `OIDC_CLIENT_SECRET` | yes | OIDC client secret |
| `OIDC_REDIRECT_URI` | yes | Authentication callback URL (`https://<hub>/auth/callback`) |
| `SESSION_SECRET` | yes | Express session signing secret (long random string) |
| `ADMIN_GROUP` | no | Authentik group granting admin rights (default `Raidtech Hub Admins`) |

### Network

| Variable | Default | Description |
|---|---|---|
| `TRUST_PROXY` | `1` | Number of reverse proxies in front of the Hub, a list of trusted addresses, or `false` if exposed directly |
| `COOKIE_SECURE` | `true` | `true` (HTTPS only), `false` (local HTTP testing) or `auto` |
| `PORT` | `4173` | Listening port |

### Uptime Kuma

| Variable | Default | Description |
|---|---|---|
| `KUMA_URL` | | Uptime Kuma instance URL |
| `KUMA_USERNAME` | | Uptime Kuma username |
| `KUMA_PASSWORD` | | Uptime Kuma password |
| `KUMA_PARENT_GROUP_ID` | `7` | ID of the Kuma `group` monitor that receives monitors created by the Hub |
| `KUMA_STATUS_PAGE_SLUG` | `raidtech` | Slug of the public status page to synchronize |
| `KUMA_STATUS_PAGE_GROUP` | `Raidtech Web Services` | Status page group where monitors are added |

The URL and credentials are only required when a service has monitoring enabled.

### Roadmap

| Variable | Default | Description |
|---|---|---|
| `ROADMAP_URL` | `https://roadmap.raidtech.xyz` | ShipShipShip instance (origin only) |

### Configuration files

The application reads its configuration from `/app/dist/config/config.json`. Mount a host directory at `/app/dist/config` to keep it. The default configuration lives in `public/config/config.json`.

## 🐳 Docker Details

The image is built in two stages:

1. A build stage installs all dependencies and builds the frontend with Vite.
2. The runtime stage (Node.js 26 Alpine) contains only production dependencies, the built frontend and the server.

At startup, `entrypoint.sh` initializes the configuration, fixes volume ownership, then starts the Express backend as the `node` user.

The container exposes port `4173` and includes a health check against `http://127.0.0.1:4173/api/health`.

## 🧑‍💻 Development

```bash
npm ci
npm run build          # build the frontend into dist/
npm run check          # syntax check of the server files
npm run format         # format the code with Prettier
```

The server code is split into:

| Path | Role |
|---|---|
| `server.js` | Express bootstrap: security headers, sessions, routers |
| `routes/` | `auth`, `services`, `kuma` and `roadmap` routes |
| `lib/` | Settings, config storage, session store, OIDC and Uptime Kuma helpers |
| `scripts/` | Maintenance scripts (`test-kuma-status.js`, syntax check) |

CI runs the formatting check, the syntax check, the frontend build and a Docker build on every pull request.

## 💾 Backup & Version Control

Raidtech Hub is developed in the open and its source code is available in this public GitHub repository.

**Repository:** [raidoudou/raidtech-hub](https://github.com/raidoudou/raidtech-hub)

Back up the `config` and `data` directories. Sensitive configuration, environment files and local runtime data are excluded through `.gitignore`.

## 🙏 Credits

Raidtech Hub is a fork of [Honey](https://github.com/dani3l0/honey) by **dani3l0**, which provides the original dashboard interface. The Raidtech customizations are listed in [docs/CUSTOMIZATIONS.md](docs/CUSTOMIZATIONS.md).

## 📄 License

The Raidtech changes are distributed under the [MIT License](LICENSE). The upstream Honey repository does not publish a license file: the code that comes from Honey remains the work of its author.

## 🧭 Project Vision

Raidtech Hub is part of the wider **Raidtech ecosystem**.

The objective is to create a unified environment for accessing, managing and monitoring self-hosted applications.

A centralized experience, designed around infrastructure ownership and flexibility.

---

<p align="center">
  <strong>RAIDTECH</strong>
  <br>
  <sub>Built for self-hosting. Designed for control.</sub>
</p>
