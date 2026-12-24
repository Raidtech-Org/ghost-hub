// Server settings, read once from environment variables.
// Only SESSION_SECRET is required: authentication through an OIDC
// provider (Authentik...) is optional.

import path from "node:path"

const env = process.env

function required(name) {
    const value = env[name]
    if (!value) {
        throw new Error(`Missing required environment variable: ${name}`)
    }
    return value
}

function integer(name, fallback) {
    const raw = env[name]
    if (raw === undefined || raw === "") return fallback
    const value = Number(raw)
    if (!Number.isInteger(value)) {
        throw new Error(`Environment variable ${name} must be an integer`)
    }
    return value
}

// TRUST_PROXY: number of trusted proxies in front of the Hub, or any value
// Express accepts ("loopback", a list of IPs/subnets...).
// "false" disables trust: req.ip is then the real TCP address.
function trustProxy() {
    const raw = env.TRUST_PROXY ?? "1"
    if (raw === "false") return false
    if (raw === "true") {
        throw new Error("TRUST_PROXY=true is unsafe: use a number of proxies or a list of trusted addresses")
    }
    return /^\d+$/.test(raw) ? Number(raw) : raw
}

// COOKIE_SECURE: "true" (default, HTTPS required), "false" (local HTTP)
// or "auto" (depending on whether the request arrives over HTTPS).
function cookieSecure() {
    const raw = env.COOKIE_SECURE ?? "true"
    if (raw === "auto") return "auto"
    if (raw === "true" || raw === "false") return raw === "true"
    throw new Error('COOKIE_SECURE must be "true", "false" or "auto"')
}

// OIDC is enabled when any OIDC_* variable is set; it then needs all four.
// Otherwise the Hub uses a local administrator account.
const OIDC_VARIABLES = ["OIDC_ISSUER", "OIDC_CLIENT_ID", "OIDC_CLIENT_SECRET", "OIDC_REDIRECT_URI"]

function oidcSettings() {
    if (!OIDC_VARIABLES.some(name => env[name])) return null

    const missing = OIDC_VARIABLES.filter(name => !env[name])
    if (missing.length > 0) {
        throw new Error(
            `Incomplete OIDC configuration, missing: ${missing.join(", ")}. ` +
                "Set all OIDC_* variables, or none to use a local administrator account."
        )
    }

    return {
        issuer: env.OIDC_ISSUER,
        clientId: env.OIDC_CLIENT_ID,
        clientSecret: env.OIDC_CLIENT_SECRET,
        redirectUri: new URL(env.OIDC_REDIRECT_URI)
    }
}

const oidc = oidcSettings()
const configFile = env.CONFIG_FILE || "/app/dist/config/config.json"
const dataDir = env.DATA_DIR || "/app/data"

export const settings = {
    port: integer("PORT", 4173),
    distDir: env.DIST_DIR || "/app/dist",
    configFile,
    dataDir,

    // Images uploaded from the customization panel (logo, favicon, wallpapers).
    // Next to config.json: they live in the config volume and are served at /config/branding/.
    brandingDir: path.join(path.dirname(configFile), "branding"),

    // Hosted web pages, served at /p/<slug>/.
    sitesDir: path.join(dataDir, "sites"),
    siteMaxUploadBytes: integer("SITE_MAX_UPLOAD_MB", 50) * 1024 * 1024,
    siteMaxFiles: integer("SITE_MAX_FILES", 2000),
    // Pages per user (administrators have no limit).
    siteMaxPerUser: integer("SITE_MAX_PER_USER", 10),

    trustProxy: trustProxy(),
    cookieSecure: cookieSecure(),
    sessionSecret: required("SESSION_SECRET"),

    // "oidc" or "local"
    authMode: oidc ? "oidc" : "local",
    oidc,
    adminGroup: env.ADMIN_GROUP || "Ghost Hub Admins",

    // Who may host web pages: "admins" (default) or "users" (any signed-in user).
    sitesAccess: sitesAccess()
}

function sitesAccess() {
    const raw = env.SITES_ACCESS || "admins"
    if (raw !== "users" && raw !== "admins") {
        throw new Error('SITES_ACCESS must be "users" or "admins"')
    }
    return raw
}
