import { Router } from "express"
import * as oidc from "openid-client"
import { settings } from "../lib/settings.js"
import { requireOidc } from "../lib/oidc.js"

export const SESSION_COOKIE = "raidtech.hub.sid"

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

export function authRouter({ cookieOptions }) {
    const router = Router()
    const redirectUri = settings.oidc.redirectUri

    // Connexion Authentik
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

    // Retour Authentik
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
            res.status(401).send("Authentik login failed. Check server logs.")
        }
    })

    // Informations de session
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

    // Déconnexion locale
    router.get("/auth/logout", (req, res, next) => {
        req.session.destroy(error => {
            if (error) return next(error)

            res.clearCookie(SESSION_COOKIE, {
                ...cookieOptions,
                secure: cookieOptions.secure === "auto" ? req.secure : cookieOptions.secure
            })
            res.redirect("/")
        })
    })

    return router
}
