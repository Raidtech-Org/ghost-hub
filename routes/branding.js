// Hub customization by the administrator: title, subtitle, central logo,
// favicon and the light and dark wallpapers.
// Texts and image paths live in the "ui" section of config.json;
// uploaded images are stored in settings.brandingDir (config volume)
// and served at /config/branding/.

import express, { Router } from "express"
import fs from "node:fs/promises"
import path from "node:path"
import { randomBytes } from "node:crypto"
import { settings } from "../lib/settings.js"
import { withConfigLock, readConfigWithIds, writeConfig } from "../lib/config-store.js"
import { requireAdmin, requireSameOrigin } from "../lib/middleware.js"
import { HttpError, sendError } from "../lib/http-error.js"
import { detectImageType } from "../lib/images.js"

export const BRANDING_URL = "/config/branding"
const MAX_IMAGE_BYTES = 15 * 1024 * 1024

// Asset name in the API -> key in config.ui, and its default value.
export const ASSETS = {
    logo: { key: "icon", fallback: "/img/icon.svg" },
    favicon: { key: "favicon", fallback: "/img/icon.svg" },
    wallpaper: { key: "wallpaper", fallback: "/img/background.jpg" },
    wallpaper_dark: { key: "wallpaper_dark", fallback: "/img/background-dark.jpg" }
}

// Remove a previously uploaded image. Paths outside the branding
// folder (defaults, external URLs) are left alone.
async function removeUploaded(value) {
    if (typeof value !== "string" || !value.startsWith(`${BRANDING_URL}/`)) return

    const name = value.slice(BRANDING_URL.length + 1)
    if (!/^[a-z_]+-[0-9a-f]{16}\.[a-z]+$/.test(name)) return

    await fs.rm(path.join(settings.brandingDir, name), { force: true }).catch(error => {
        console.warn(`Unable to remove ${name}:`, error.message)
    })
}

function asset(req) {
    const entry = ASSETS[req.params.asset]
    if (!entry) throw new HttpError(404, "Unknown image")
    return entry
}

function validText(value, max) {
    return typeof value === "string" && value.length <= max && !/[\u0000-\u001f]/.test(value)
}

export function brandingRouter() {
    const router = Router()
    const writeGuards = [requireSameOrigin, requireAdmin]

    // Uploaded images: strict headers, an SVG can never run a script.
    router.use(
        BRANDING_URL,
        (req, res, next) => {
            res.set("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; sandbox")
            res.set("X-Content-Type-Options", "nosniff")
            next()
        },
        express.static(settings.brandingDir, { fallthrough: false, maxAge: "30d", immutable: true })
    )

    // Title and subtitle
    router.put("/api/branding", ...writeGuards, async (req, res) => {
        const { name, desc } = req.body || {}

        if (!validText(name, 80) || !name.trim() || !validText(desc, 200)) {
            return res.status(400).json({ error: "Titre ou sous-titre invalide" })
        }

        try {
            const ui = await withConfigLock(async () => {
                const config = await readConfigWithIds()
                config.ui = { ...config.ui, name: name.trim(), desc: desc.trim() }
                await writeConfig(config)
                return config.ui
            })
            res.json({ success: true, ui })
        } catch (error) {
            sendError(res, error, "Unable to save the branding")
        }
    })

    // Replace an image: the body is the raw file.
    router.put(
        "/api/branding/:asset",
        ...writeGuards,
        express.raw({ type: () => true, limit: MAX_IMAGE_BYTES }),
        async (req, res) => {
            try {
                const { key } = asset(req)
                const body = Buffer.isBuffer(req.body) ? req.body : null
                const extension = detectImageType(body)

                if (!extension) {
                    throw new HttpError(
                        400,
                        "Format non pris en charge : PNG, JPEG, WebP, GIF, AVIF, SVG ou ICO"
                    )
                }

                const fileName = `${req.params.asset}-${randomBytes(8).toString("hex")}.${extension}`
                await fs.mkdir(settings.brandingDir, { recursive: true })
                await fs.writeFile(path.join(settings.brandingDir, fileName), body)

                const url = `${BRANDING_URL}/${fileName}`
                let previous

                try {
                    await withConfigLock(async () => {
                        const config = await readConfigWithIds()
                        previous = config.ui?.[key]
                        config.ui = { ...config.ui, [key]: url }
                        await writeConfig(config)
                    })
                } catch (error) {
                    await fs.rm(path.join(settings.brandingDir, fileName), { force: true })
                    throw error
                }

                await removeUploaded(previous)
                res.json({ success: true, url })
            } catch (error) {
                sendError(res, error, "Unable to save the image")
            }
        }
    )

    // Back to the default image
    router.delete("/api/branding/:asset", ...writeGuards, async (req, res) => {
        try {
            const { key, fallback } = asset(req)
            let previous

            await withConfigLock(async () => {
                const config = await readConfigWithIds()
                previous = config.ui?.[key]
                config.ui = { ...config.ui, [key]: fallback }
                await writeConfig(config)
            })

            await removeUploaded(previous)
            res.json({ success: true, url: fallback })
        } catch (error) {
            sendError(res, error, "Unable to reset the image")
        }
    })

    return router
}
