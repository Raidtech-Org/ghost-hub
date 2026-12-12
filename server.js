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

// En-têtes de sécurité. Les icônes de services et les images de la Roadmap
// peuvent venir d'autres domaines, et les « ping dots » interrogent les URL
// des services depuis le navigateur : img-src et connect-src sont élargis
// en conséquence, le reste garde les valeurs strictes de Helmet.
app.use(
    helmet({
        contentSecurityPolicy: {
            directives: {
                "img-src": ["'self'", "data:", "https:", "http:"],
                "connect-src": ["'self'", "https:", "http:"],
                "font-src": ["'self'", "data:"],
                "frame-ancestors": ["'none'"],
                // Les services peuvent être en HTTP : ne pas forcer HTTPS.
                "upgrade-insecure-requests": null
            }
        },
        // Le Hub ouvre des liens vers les services dans de nouveaux onglets.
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

// Santé du serveur
app.get("/api/health", (req, res) => {
    res.json({ status: "ok" })
})

app.use(authRouter({ cookieOptions }))
app.use(kumaRouter())
app.use(servicesRouter())
app.use(roadmapRouter())

// Fichiers statiques
app.use(express.static(settings.distDir))

app.get("/{*path}", (req, res, next) => {
    res.sendFile(path.join(settings.distDir, "index.html"), error => {
        if (error) next(error)
    })
})

// Gestion des erreurs
app.use((error, req, res, next) => {
    console.error("Server error:", error.message)

    if (res.headersSent) return next(error)

    res.status(500).json({ error: "Internal server error" })
})

startOidcDiscovery()

// Attribue un identifiant aux services des anciennes configurations dès le
// démarrage, pour que le front reçoive des services identifiables.
withConfigLock(readConfigWithIds).catch(error => {
    console.error(`Unable to read ${settings.configFile}:`, error.message)
})

app.listen(settings.port, "0.0.0.0", () => {
    console.log(`Raidtech Hub server listening on port ${settings.port}`)
})
