import express from "express"
import path from "node:path"
import session from "express-session"
import helmet from "helmet"

import { settings } from "./lib/settings.js"
import { SqliteSessionStore } from "./lib/session-store.js"
import { startOidcDiscovery } from "./lib/oidc.js"
import { ensureSetupCode } from "./lib/local-auth.js"
import { withConfigLock, readConfigWithIds } from "./lib/config-store.js"
import { authRouter, SESSION_COOKIE } from "./routes/auth.js"
import { servicesRouter } from "./routes/services.js"
import { brandingRouter } from "./routes/branding.js"
import { sitesRouter, sitesStatic } from "./routes/sites.js"

const app = express()

app.disable("x-powered-by")
app.set("trust proxy", settings.trustProxy)

// Hosted pages (/p/<slug>/) come before Helmet: they get their own
// sandboxed headers, see routes/sites.js.
app.use(sitesStatic())

// Security headers. Service icons can come from other domains, and the
// ping dots request service URLs from the browser: img-src and connect-src
// are widened accordingly; everything else keeps Helmet's strict defaults.
app.use(
    helmet({
        contentSecurityPolicy: {
            directives: {
                // Cloudflare Web Analytics: Cloudflare injects this beacon
                // into pages served through its proxy.
                "script-src": ["'self'", "https://static.cloudflareinsights.com"],
                "img-src": ["'self'", "data:", "https:", "http:"],
                "connect-src": ["'self'", "https:", "http:"],
                "font-src": ["'self'", "data:"],
                "frame-ancestors": ["'none'"],
                // Services may use HTTP: do not force HTTPS.
                "upgrade-insecure-requests": null
            }
        },
        // The Hub opens service links in new tabs.
        crossOriginOpenerPolicy: { policy: "same-origin-allow-popups" }
    })
)

const cookieOptions = {
    httpOnly: true,
    secure: settings.cookieSecure,
    sameSite: "lax"
}

app.use(
    session({
        name: SESSION_COOKIE,
        secret: settings.sessionSecret,
        store: new SqliteSessionStore({ file: path.join(settings.dataDir, "sessions.db") }),
        resave: false,
        saveUninitialized: false,
        cookie: { ...cookieOptions, maxAge: 8 * 60 * 60 * 1000 }
    })
)

app.use(express.json({ limit: "32kb" }))

// Server health
app.get("/api/health", (req, res) => {
    res.json({ status: "ok" })
})

// The configuration read by the front-end, always fresh: the administrator
// can change the title, the logo and the wallpapers at any time.
app.get("/config/config.json", (req, res, next) => {
    res.set("Cache-Control", "no-cache")
    res.sendFile(settings.configFile, error => {
        if (error) next(error)
    })
})

app.use(authRouter({ cookieOptions }))
app.use(servicesRouter())
app.use(brandingRouter())
app.use(sitesRouter())

// Unknown API routes answer 404 instead of the front-end page.
app.all(["/api", "/api/{*path}"], (req, res) => {
    res.status(404).json({ error: "Not found" })
})

// The config volume is mounted inside distDir. Its files are served only by
// the routes above (config.json, and the branding images with their sandbox
// CSP): variants such as /config//branding/x.svg or /config/%62randing/x.svg
// must not reach the generic static handler, which would serve an uploaded
// SVG in the Hub's own origin.
app.use((req, res, next) => {
    let pathname
    try {
        pathname = decodeURIComponent(req.path)
    } catch {
        return res.status(400).end()
    }
    pathname = path.posix.normalize(pathname.replaceAll("\\", "/").replace(/\/+/g, "/")).toLowerCase()
    if (pathname === "/config" || pathname.startsWith("/config/")) {
        return res.status(404).type("text/plain").send("Not found")
    }
    next()
})

// Static files
app.use(express.static(settings.distDir))

app.get("/{*path}", (req, res, next) => {
    res.sendFile(path.join(settings.distDir, "index.html"), error => {
        if (error) next(error)
    })
})

// Error handling. Client errors raised by Express or its middleware
// (body too large, file not found...) keep their status.
app.use((error, req, res, next) => {
    if (res.headersSent) return next(error)

    const status = error.status || error.statusCode || 500

    if (status === 413) {
        return res.status(413).json({ error: "Fichier trop volumineux" })
    }
    if (status >= 400 && status < 500) {
        return res.status(status).json({ error: error.expose ? error.message : "Bad request" })
    }

    console.error("Server error:", error.message)
    res.status(500).json({ error: "Internal server error" })
})

console.log(
    `Authentication: ${settings.authMode === "oidc" ? "OIDC provider" : "local administrator account"}. ` +
        `Hosted pages: ${settings.sitesAccess === "admins" ? "administrators only" : "every signed-in user"}.`
)

if (settings.authMode === "oidc") {
    startOidcDiscovery()
} else {
    // Prints the setup code in the logs while no administrator exists.
    ensureSetupCode()
}

// Give ids to the services of old configurations at startup,
// so the front-end receives identifiable services.
withConfigLock(readConfigWithIds).catch(error => {
    console.error(`Unable to read ${settings.configFile}:`, error.message)
})

app.listen(settings.port, "0.0.0.0", () => {
    console.log(`Ghost Hub server listening on port ${settings.port}`)
})
