// Réglages du serveur, lus une seule fois depuis les variables d'environnement.
// Les valeurs par défaut correspondent au déploiement Raidtech d'origine.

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

// TRUST_PROXY : nombre de proxys de confiance devant Honey, ou une valeur
// acceptée par Express ("loopback", une liste d'IP/sous-réseaux...).
// "false" désactive la confiance : req.ip est alors l'adresse TCP réelle.
function trustProxy() {
    const raw = env.TRUST_PROXY ?? "1"
    if (raw === "false") return false
    if (raw === "true") {
        throw new Error("TRUST_PROXY=true is unsafe: use a number of proxies or a list of trusted addresses")
    }
    return /^\d+$/.test(raw) ? Number(raw) : raw
}

// COOKIE_SECURE : "true" (défaut, HTTPS obligatoire), "false" (HTTP local)
// ou "auto" (selon que la requête arrive en HTTPS).
function cookieSecure() {
    const raw = env.COOKIE_SECURE ?? "true"
    if (raw === "auto") return "auto"
    if (raw === "true" || raw === "false") return raw === "true"
    throw new Error('COOKIE_SECURE must be "true", "false" or "auto"')
}

export const settings = {
    port: integer("PORT", 4173),
    distDir: env.DIST_DIR || "/app/dist",
    configFile: env.CONFIG_FILE || "/app/dist/config/config.json",
    dataDir: env.DATA_DIR || "/app/data",

    trustProxy: trustProxy(),
    cookieSecure: cookieSecure(),
    sessionSecret: required("SESSION_SECRET"),

    oidc: {
        issuer: required("OIDC_ISSUER"),
        clientId: required("OIDC_CLIENT_ID"),
        clientSecret: required("OIDC_CLIENT_SECRET"),
        redirectUri: new URL(required("OIDC_REDIRECT_URI"))
    },
    adminGroup: env.ADMIN_GROUP || "Raidtech Hub Admins",

    // Les réglages Uptime Kuma sont lus dans lib/uptime-kuma.js (kumaSettings).

    roadmap: {
        baseUrl: new URL(env.ROADMAP_URL || "https://roadmap.raidtech.xyz")
    }
}

// Origine publique du Hub, déduite de l'URL de retour OIDC.
settings.publicOrigin = settings.oidc.redirectUri.origin
