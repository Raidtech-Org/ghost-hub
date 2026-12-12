// Check admin rights on every write. isAdmin is set at login: from the
// OIDC groups (ADMIN_GROUP), or always for the local administrator.
export function requireAdmin(req, res, next) {
    if (!req.session?.user || req.session.isAdmin !== true) {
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
