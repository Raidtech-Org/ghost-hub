// Hosted web pages: management API and the /p/<slug>/ pages themselves.
//
// The pages are served under the Hub's own domain, so they are isolated
// with the CSP "sandbox" directive (without allow-same-origin): the browser
// runs them in an opaque origin. A hosted page cannot read the Hub's cookies
// or storage, and its requests to /api carry "Origin: null", which
// requireSameOrigin refuses.

import express, { Router } from "express"
import { settings } from "../lib/settings.js"
import { requireSameOrigin } from "../lib/middleware.js"
import { HttpError, sendError } from "../lib/http-error.js"
import { SLUG_PATTERN, readSites, canManage, createSite, updateSite, deleteSite } from "../lib/sites.js"

export const SITES_PREFIX = "/p"

const SANDBOX_CSP = [
    "sandbox allow-scripts allow-forms allow-popups allow-popups-to-escape-sandbox allow-modals allow-downloads allow-presentation allow-pointer-lock",
    "default-src * data: blob: 'unsafe-inline' 'unsafe-eval'",
    "frame-ancestors 'self'"
].join("; ")

// Signed-in user allowed to host pages (SITES_ACCESS).
function requireSiteHost(req, res, next) {
    if (!req.session?.user) {
        return res.status(401).json({ error: "Connexion requise" })
    }
    if (settings.sitesAccess === "admins" && req.session.isAdmin !== true) {
        return res.status(403).json({ error: "L'hébergement de pages est réservé aux administrateurs" })
    }
    next()
}

function readTitle(value, slug) {
    if (value === undefined || value === null || value === "") return slug
    if (typeof value !== "string" || value.length > 100 || /[\u0000-\u001f]/.test(value)) {
        throw new HttpError(400, "Titre invalide")
    }
    return value.trim() || slug
}

function readSlug(value) {
    if (typeof value !== "string" || !SLUG_PATTERN.test(value)) {
        throw new HttpError(
            400,
            "Adresse invalide : lettres minuscules, chiffres et tirets, 48 caractères au plus"
        )
    }
    return value
}

function withUrl(site) {
    return { ...site, url: `${SITES_PREFIX}/${site.slug}/` }
}

// Static serving of the pages, mounted before Helmet: these headers replace its own.
export function sitesStatic() {
    const router = Router()

    router.use(
        SITES_PREFIX,
        (req, res, next) => {
            res.set({
                "Content-Security-Policy": SANDBOX_CSP,
                "X-Content-Type-Options": "nosniff",
                "Referrer-Policy": "strict-origin-when-cross-origin",
                // The sandboxed page has an opaque origin: it needs CORS
                // to load its own modules, fonts and JSON files.
                "Access-Control-Allow-Origin": "*",
                "Cross-Origin-Resource-Policy": "cross-origin"
            })
            next()
        },
        express.static(settings.sitesDir, { dotfiles: "ignore", index: ["index.html"], redirect: true }),
        (req, res) => {
            res.status(404).type("text/plain; charset=utf-8").send("Page introuvable")
        }
    )

    return router
}

export function sitesRouter() {
    const router = Router()
    const upload = express.raw({ type: () => true, limit: settings.siteMaxUploadBytes })

    // The user's pages (all of them for an administrator)
    router.get("/api/sites", requireSiteHost, async (req, res) => {
        try {
            const sites = await readSites()
            res.json({
                maxUploadBytes: settings.siteMaxUploadBytes,
                sites: sites.filter(site => canManage(site, req.session)).map(withUrl)
            })
        } catch (error) {
            sendError(res, error, "Unable to list the pages")
        }
    })

    // New page: POST /api/sites?slug=...&title=..., the body is the .html or .zip file.
    router.post("/api/sites", requireSameOrigin, requireSiteHost, upload, async (req, res) => {
        try {
            const slug = readSlug(req.query.slug)
            const title = readTitle(req.query.title, slug)
            const site = await createSite(req.session, { slug, title }, req.body)
            res.status(201).json({ success: true, site: withUrl(site) })
        } catch (error) {
            sendError(res, error, "Unable to publish the page")
        }
    })

    // Replace the files and/or rename. An empty body keeps the files.
    router.put("/api/sites/:slug", requireSameOrigin, requireSiteHost, upload, async (req, res) => {
        try {
            const slug = readSlug(req.params.slug)
            const title = req.query.title === undefined ? undefined : readTitle(req.query.title, slug)
            const body = Buffer.isBuffer(req.body) ? req.body : null
            const site = await updateSite(req.session, slug, { title }, body)
            res.json({ success: true, site: withUrl(site) })
        } catch (error) {
            sendError(res, error, "Unable to update the page")
        }
    })

    router.delete("/api/sites/:slug", requireSameOrigin, requireSiteHost, async (req, res) => {
        try {
            await deleteSite(req.session, readSlug(req.params.slug))
            res.json({ success: true })
        } catch (error) {
            sendError(res, error, "Unable to delete the page")
        }
    })

    return router
}
