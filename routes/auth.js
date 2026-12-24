import { Router } from "express"
import * as oidc from "openid-client"
import { settings } from "../lib/settings.js"
import { requireOidc } from "../lib/oidc.js"
import { requireSameOrigin } from "../lib/middleware.js"
import {
    adminExists,
    ensureSetupCode,
    checkSetupCode,
    clearSetupCode,
    validateCredentials,
    createAdmin,
    checkAdmin,
    retryAfterSeconds,
    recordFailure,
    reserveAttempt,
    withCheckSlot,
    clearFailures
} from "../lib/local-auth.js"

export const SESSION_COOKIE = "ghost.hub.sid"

function saveSession(req) {
    return new Promise((resolve, reject) => {
        req.session.save(error => (error ? reject(error) : resolve()))
    })
}

function regenerateSession(req) {
    return new Promise((resolve, reject) => {
        req.session.regenerate(error => (error ? reject(error) : resolve()))
    })
}

async function openLocalSession(req, username) {
    await regenerateSession(req)

    req.session.user = {
        sub: `local:${username}`,
        username,
        name: username,
        email: null,
        groups: []
    }
    req.session.isAdmin = true

    await saveSession(req)
}

function oidcRoutes(router) {
    const redirectUri = settings.oidc.redirectUri

    // OIDC provider login
    router.get("/auth/login", async (req, res, next) => {
        try {
            const oidcConfig = await requireOidc(res)
            if (!oidcConfig) return

            const state = oidc.randomState()
            const nonce = oidc.randomNonce()
            const codeVerifier = oidc.randomPKCECodeVerifier()
            const codeChallenge = await oidc.calculatePKCECodeChallenge(codeVerifier)

            req.session.oidc = { state, nonce, codeVerifier }
            await saveSession(req)

            const authorizationUrl = oidc.buildAuthorizationUrl(oidcConfig, {
                redirect_uri: redirectUri.href,
                response_type: "code",
                scope: "openid profile email",
                state,
                nonce,
                code_challenge: codeChallenge,
                code_challenge_method: "S256"
            })

            res.redirect(authorizationUrl.href)
        } catch (error) {
            next(error)
        }
    })

    // OIDC provider callback
    router.get("/auth/callback", async (req, res) => {
        try {
            const pending = req.session.oidc

            if (!pending?.state || !pending?.nonce || !pending?.codeVerifier) {
                return res.status(400).send("OIDC session missing. Please restart login.")
            }

            const oidcConfig = await requireOidc(res)
            if (!oidcConfig) return

            const currentUrl = new URL(req.originalUrl, redirectUri)

            const tokens = await oidc.authorizationCodeGrant(oidcConfig, currentUrl, {
                expectedState: pending.state,
                expectedNonce: pending.nonce,
                pkceCodeVerifier: pending.codeVerifier
            })

            const idTokenClaims = tokens.claims()

            if (!idTokenClaims?.sub) {
                return res.status(401).send("Invalid identity token")
            }

            const userInfo = await oidc.fetchUserInfo(oidcConfig, tokens.access_token, idTokenClaims.sub)

            await regenerateSession(req)

            const groups = Array.isArray(userInfo.groups)
                ? userInfo.groups
                : Array.isArray(idTokenClaims.groups)
                  ? idTokenClaims.groups
                  : []

            req.session.user = {
                sub: idTokenClaims.sub,
                username: userInfo.preferred_username || idTokenClaims.preferred_username || null,
                name: userInfo.name || idTokenClaims.name || null,
                email: userInfo.email || idTokenClaims.email || null,
                groups
            }

            req.session.isAdmin = groups.includes(settings.adminGroup)

            await saveSession(req)

            console.log("OIDC login successful")
            res.redirect("/")
        } catch (error) {
            console.error("OIDC callback failed:", error.message)
            res.status(401).send("Login failed. Check server logs.")
        }
    })
}

function localRoutes(router) {
    function tooManyAttempts(res, retryAfter) {
        res.set("Retry-After", String(retryAfter))
        res.status(429).json({ error: "Trop de tentatives. Réessayez plus tard.", retryAfter })
    }

    // Refuse the request while the IP address has too many failures.
    function throttled(req, res) {
        const retryAfter = retryAfterSeconds(req.ip)
        if (retryAfter > 0) {
            tooManyAttempts(res, retryAfter)
            return true
        }
        return false
    }

    // Create the first administrator account with the setup code
    router.post("/api/auth/setup", requireSameOrigin, async (req, res, next) => {
        try {
            if (throttled(req, res)) return

            if (adminExists()) {
                return res.status(409).json({ error: "Un compte administrateur existe déjà." })
            }

            const { code, username, password } = req.body || {}

            if (!checkSetupCode(code)) {
                recordFailure(req.ip)
                return res.status(403).json({ error: "Code d'installation invalide." })
            }

            const invalid = validateCredentials(username, password)
            if (invalid) {
                return res.status(400).json({ error: invalid })
            }

            // createAdmin inserts only while no administrator exists, in one
            // statement: of two setup requests running at once, one gets 409.
            if (!(await createAdmin(username, password))) {
                return res.status(409).json({ error: "Un compte administrateur existe déjà." })
            }
            clearSetupCode()
            clearFailures(req.ip)
            console.log("Local administrator account created")

            await openLocalSession(req, username.trim())
            res.status(201).json({ success: true })
        } catch (error) {
            next(error)
        }
    })

    router.post("/api/auth/login", requireSameOrigin, async (req, res, next) => {
        try {
            const { username, password } = req.body || {}

            // The attempt is counted before the password check (reserveAttempt is
            // synchronous), so parallel requests cannot all pass the limit. The
            // concurrency check comes first: a "busy" answer does not use an attempt.
            const result = await withCheckSlot(async () => {
                const retryAfter = reserveAttempt(req.ip)
                if (retryAfter > 0) return { retryAfter }
                return { storedUsername: await checkAdmin(username, password) }
            })

            if (result === undefined) {
                res.set("Retry-After", "1")
                return res.status(503).json({ error: "Serveur occupé, réessayez dans un instant." })
            }
            if (result.retryAfter) return tooManyAttempts(res, result.retryAfter)

            const { storedUsername } = result
            if (!storedUsername) {
                return res.status(401).json({ error: "Nom d'utilisateur ou mot de passe incorrect." })
            }

            clearFailures(req.ip)
            await openLocalSession(req, storedUsername)
            res.json({ success: true })
        } catch (error) {
            next(error)
        }
    })

    // Bookmarked OIDC login URL: go back to the Hub, which shows the form.
    router.get("/auth/login", (req, res) => res.redirect("/"))
}

export function authRouter({ cookieOptions }) {
    const router = Router()

    if (settings.authMode === "oidc") {
        oidcRoutes(router)
    } else {
        localRoutes(router)
    }

    // Enabled features, for the front-end
    router.get("/api/features", (req, res) => {
        res.json({
            auth: settings.authMode,
            setupRequired: settings.authMode === "local" && ensureSetupCode() !== null,
            sitesAccess: settings.sitesAccess
        })
    })

    // Session information
    router.get("/api/auth/me", (req, res) => {
        if (!req.session.user) {
            return res.json({ authenticated: false, isAdmin: false })
        }

        res.json({
            authenticated: true,
            user: req.session.user,
            isAdmin: req.session.isAdmin === true,
            groupClaimPresent: req.session.user.groups.length > 0
        })
    })

    // Local logout. POST from the Hub only: a link or an image on another
    // site cannot sign the user out.
    router.post("/auth/logout", requireSameOrigin, (req, res, next) => {
        req.session.destroy(error => {
            if (error) return next(error)

            res.clearCookie(SESSION_COOKIE, {
                ...cookieOptions,
                secure: cookieOptions.secure === "auto" ? req.secure : cookieOptions.secure
            })
            res.json({ success: true })
        })
    })

    // Former logout link: back to the Hub, without signing out.
    router.get("/auth/logout", (req, res) => res.redirect("/"))

    return router
}
