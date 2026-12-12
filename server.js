import express from "express"
import path from "node:path"
import session from "express-session"
import helmet from "helmet"

import { settings } from "./lib/settings.js"
import { SqliteSessionStore } from "./lib/session-store.js"
import { startOidcDiscovery } from "./lib/oidc.js"
import { withConfigLock, readConfigWithIds } from "./lib/config-store.js"
import { authRouter, SESSION_COOKIE } from "./routes/auth.js"
import { servicesRouter } from "./routes/services.js"
import { kumaRouter } from "./routes/kuma.js"
import { roadmapRouter } from "./routes/roadmap.js"

const app = express()

app.disable("x-powered-by")
app.set("trust proxy", settings.trustProxy)

// Security headers. Service icons and Roadmap images can come
// from other domains, and the ping dots request service URLs
// from the browser: img-src and connect-src are widened
// accordingly; everything else keeps Helmet's strict defaults.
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

app.use(authRouter({ cookieOptions }))
app.use(kumaRouter())
app.use(servicesRouter())
app.use(roadmapRouter())

// Static files
app.use(express.static(settings.distDir))

app.get("/{*path}", (req, res, next) => {
    res.sendFile(path.join(settings.distDir, "index.html"), error => {
        if (error) next(error)
    })
})

// Error handling
app.use((error, req, res, next) => {
    console.error("Server error:", error.message)

    if (res.headersSent) return next(error)

    res.status(500).json({ error: "Internal server error" })
})

startOidcDiscovery()

// Give ids to the services of old configurations at startup,
// so the front-end receives identifiable services.
withConfigLock(readConfigWithIds).catch(error => {
    console.error(`Unable to read ${settings.configFile}:`, error.message)
})

app.listen(settings.port, "0.0.0.0", () => {
    console.log(`Raidtech Hub server listening on port ${settings.port}`)
})
