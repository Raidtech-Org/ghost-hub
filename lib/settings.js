// Server settings, read once from environment variables.
// Only SESSION_SECRET is required: authentication through an OIDC
// provider (Authentik...), the Roadmap and Uptime Kuma are optional.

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

function optionalUrl(name) {
    const raw = env[name]
    if (!raw) return null
    try {
        return new URL(raw)
    } catch {
        throw new Error(`Environment variable ${name} must be a valid URL`)
    }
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
const publicUrl = optionalUrl("PUBLIC_URL")
const roadmapUrl = optionalUrl("ROADMAP_URL")

export const settings = {
    port: integer("PORT", 4173),
    distDir: env.DIST_DIR || "/app/dist",
    configFile: env.CONFIG_FILE || "/app/dist/config/config.json",
    dataDir: env.DATA_DIR || "/app/data",

    trustProxy: trustProxy(),
    cookieSecure: cookieSecure(),
    sessionSecret: required("SESSION_SECRET"),

    // "oidc" or "local"
    authMode: oidc ? "oidc" : "local",
    oidc,
    adminGroup: env.ADMIN_GROUP || "Raidtech Hub Admins",

    // Public origin of the Hub (https://hub.example.com), used to check
    // where Roadmap votes come from. null: the request's own origin is used.
    publicOrigin: publicUrl?.origin || oidc?.redirectUri.origin || null,

    // Uptime Kuma settings are read in lib/uptime-kuma.js (kumaSettings).

    // ShipShipShip Roadmap: disabled when ROADMAP_URL is not set.
    roadmap: roadmapUrl ? { baseUrl: roadmapUrl } : null
}
