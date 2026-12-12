import { settings } from "./settings.js"

// Vérification des droits administrateur à chaque écriture
export function requireAdmin(req, res, next) {
    const groups = req.session?.user?.groups

    if (!req.session?.user || !Array.isArray(groups) || !groups.includes(settings.adminGroup)) {
        return res.status(403).json({ error: "Administrator access required" })
    }

    next()
}

// Protection CSRF : les écritures doivent provenir de la même origine
export function requireSameOrigin(req, res, next) {
    const origin = req.get("origin")
    const expectedOrigin = `${req.protocol}://${req.get("host")}`

    if (!origin || origin !== expectedOrigin) {
        return res.status(403).json({ error: "Invalid request origin" })
    }

    next()
}
