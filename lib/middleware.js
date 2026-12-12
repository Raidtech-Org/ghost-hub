import { settings } from "./settings.js"

// Check admin rights on every write
export function requireAdmin(req, res, next) {
    const groups = req.session?.user?.groups

    if (!req.session?.user || !Array.isArray(groups) || !groups.includes(settings.adminGroup)) {
        return res.status(403).json({ error: "Administrator access required" })
    }

    next()
}

// CSRF protection: writes must come from the same origin
export function requireSameOrigin(req, res, next) {
    const origin = req.get("origin")
    const expectedOrigin = `${req.protocol}://${req.get("host")}`

    if (!origin || origin !== expectedOrigin) {
        return res.status(403).json({ error: "Invalid request origin" })
    }

    next()
}
