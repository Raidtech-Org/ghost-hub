# 👻 Ghost Hub

Self-hosted dashboard for your services, with web page hosting on the same subdomain.

<p align="center">
  <img src="public/img/icon.svg" width="110" alt="Ghost Hub">
</p>

Ghost Hub is a fork of [Raidtech Hub](https://github.com/raidoudou/raidtech-hub), itself based on [Honey](https://github.com/dani3l0/honey) by dani3l0. It drops the Uptime Kuma and Roadmap integrations, and adds customization from the interface and web page hosting. The administration screens are in French.

<img src="docs/images/home.jpg" alt="The home page in the dark theme: the ghost logo, the title and the Theme, Services and More buttons">

## Features

| Feature | Description |
|---|---|
| Dashboard | Central access to your services, drag and drop to reorder them |
| Administration | Add, edit and delete services from the interface |
| Customization | Title, subtitle, central logo, favicon, light and dark wallpapers, editable by the administrator |
| Web pages | Users publish an HTML page or a static site (.zip), served at `https://hub.example.com/p/<address>/` |
| Authentication | Local administrator account, or any OpenID Connect provider (Authentik...) |

## Customization

Signed in as an administrator: profile button → **Personnaliser le Hub**.

- **Title and subtitle**: saved in `config.json`, applied immediately.
- **Central logo, favicon, light wallpaper, dark wallpaper**: **Remplacer** uploads an image (PNG, JPEG, WebP, GIF, AVIF, SVG or ICO, up to 15 MB), **Par défaut** restores the original image.

Uploaded images are stored in `config/branding/` (configuration volume) and served at `/config/branding/`. The type is checked from the file's content, not its name. SVG files are served with a security policy that blocks every script.

<img src="docs/images/customize.jpg" alt="The Personnaliser le Hub window: title and subtitle, then the central logo, the favicon and the light and dark wallpapers, each with Remplacer and Par défaut">

## Hosted web pages

Profile button → **Pages web** (or **Mes pages web** for a non-administrator user).

- Upload an `.html` file (a single page) or a `.zip` archive with an `index.html` at its root. CSS, JavaScript, images, fonts and any other files go in the archive next to `index.html` and are referenced with relative paths (`css/style.css`, `js/app.js`). An archive made from a folder (`my-site/index.html`) is accepted as is.
- Choose the address: `my-site` is published at `https://hub.example.com/p/my-site/`.
- **Remplacer** publishes a new version, **Supprimer** removes the page and its files.
- An administrator sees every page, and can **add it to the Hub's services** in one click.

<img src="docs/images/web-pages.jpg" alt="The Pages web window: a file, an address and a title to publish, then the example pages already online, with Remplacer, Ajouter aux services and Supprimer">

Who may publish: `SITES_ACCESS=admins` (administrators only, the default) or `SITES_ACCESS=users` (any signed-in user). With a local account only the administrator exists, so the setting only matters with OIDC.

### Isolation

Hosted pages share the Hub's domain, so they are served with the CSP `sandbox` directive (without `allow-same-origin`): the browser runs them in an opaque origin. A hosted page:

- cannot read the Hub's cookies or storage, and cannot call its API on behalf of the visitor;
- can run JavaScript, submit forms, open windows and load its own files (CSS, images, modules, fonts, JSON);
- cannot use `localStorage`, `sessionStorage`, cookies or service workers.

A page can still visually imitate the Hub. Only set `SITES_ACCESS=users` if you trust every user who can sign in.

### Storage

| Path | Content |
|---|---|
| `data/sites/<address>/` | Files of each page |
| `data/sites.json` | List of pages: title, owner, size, dates |

Files and folders starting with a dot, and `__MACOSX/`, are skipped on import. Paths that escape the archive (`../`) are refused.

## Installation

Requirements: Docker with Docker Compose, and an HTTPS reverse proxy.

```bash
git clone https://github.com/raidoudou/ghost-hub.git
cd ghost-hub
cp .env.example .env    # set at least SESSION_SECRET (openssl rand -hex 32)
docker compose up -d --build
docker compose logs -f ghost-hub
```

On first start, the default configuration (`public/config/config.json`) is copied to `./config` without overwriting existing files; sessions, the local account and hosted pages live in `./data`. The Hub listens on `127.0.0.1:4173`.

- **Local account**: the logs show a `Setup code`. Open the Hub, click the profile button, enter the code, then choose a username and a password (10 characters or more).
- **OIDC (Authentik...)**: set the four `OIDC_*` variables. Members of the `ADMIN_GROUP` group (`Ghost Hub Admins` by default) are administrators.

### Reverse proxy

The Hub must be served over HTTPS, and the proxy must forward the `Host` header and the original scheme, otherwise changes are refused (`403 Invalid request origin`). Also allow uploads large enough for pages (`SITE_MAX_UPLOAD_MB`, 50 MB by default).

Caddy (no size limit by default):

```caddyfile
hub.example.com {
    reverse_proxy 127.0.0.1:4173
}
```

nginx (1 MB limit by default, raise it):

```nginx
server {
    listen 443 ssl;
    server_name hub.example.com;
    client_max_body_size 50m;

    location / {
        proxy_pass http://127.0.0.1:4173;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

Keep `TRUST_PROXY=1` when there is exactly one proxy in front of the Hub. Never expose port 4173 directly to the Internet.

### Update and backup

```bash
git pull
docker compose up -d --build
```

Back up `config/` (services, texts, customization images), `data/` (sessions, local account, hosted pages) and `.env`.

### Migrating from Raidtech Hub

Keep your `config/` and `data/` folders. On startup, the `uptimeKuma` fields of services are removed from `config.json`. The `KUMA_*`, `ROADMAP_URL` and `PUBLIC_URL` variables are no longer read. The session cookie is renamed: everyone has to sign in again once.

## Environment variables

| Variable | Default | Description |
|---|---|---|
| `SESSION_SECRET` | required | Session signing secret, unique to each instance |
| `OIDC_ISSUER`, `OIDC_CLIENT_ID`, `OIDC_CLIENT_SECRET`, `OIDC_REDIRECT_URI` | empty | All four together enable OIDC; none = local administrator account |
| `ADMIN_GROUP` | `Ghost Hub Admins` | OIDC group that grants admin rights |
| `TRUST_PROXY` | `1` | Number of trusted proxies, or `false` |
| `COOKIE_SECURE` | `true` | `true` (HTTPS), `false` (local HTTP) or `auto` |
| `SITES_ACCESS` | `admins` | Who may publish pages: `admins` or `users` |
| `SITE_MAX_UPLOAD_MB` | `50` | Maximum size of one upload (.html or .zip) |
| `SITE_MAX_FILES` | `2000` | Maximum number of files in an archive |
| `SITE_MAX_PER_USER` | `10` | Pages per user (no limit for administrators) |

Reset the local account's password: `docker compose exec ghost-hub node scripts/reset-admin.js`.

## Development

```bash
npm install
npm run build
SESSION_SECRET=dev DIST_DIR=dist CONFIG_FILE=./test-config/config.json DATA_DIR=./data COOKIE_SECURE=false TRUST_PROXY=false npm start
```

Copy `public/config/config.json` to `test-config/` first. `npm run check` checks the server syntax, `npm run format` formats the code.

## Credits

- [Honey](https://github.com/dani3l0/honey) by dani3l0
- [Raidtech Hub](https://github.com/raidoudou/raidtech-hub) by Raidtech

## License

MIT, see [LICENSE](LICENSE).
