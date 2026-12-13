// Service management. Each service is addressed by a stable id (UUID)
// instead of its position in the list: an edit or a deletion
// always targets the right service, even if the list changed
// in the meantime. Every write goes through withConfigLock.

import { Router } from "express"
import { randomUUID } from "node:crypto"
import { withConfigLock, readConfigWithIds, writeConfig } from "../lib/config-store.js"
import { requireAdmin, requireSameOrigin } from "../lib/middleware.js"
import { HttpError, sendError } from "../lib/http-error.js"

// Validate an http(s) URL, or a path on the Hub itself (/p/my-page/),
// and return its normalized form. Storing the normalized form ensures
// that no raw special character (quotes, angle brackets...) reaches config.json.
export function normalizeServiceUrl(value) {
    if (/^\/(?!\/)/.test(value)) {
        try {
            const url = new URL(value, "http://hub.invalid")
            return url.origin === "http://hub.invalid" ? url.pathname + url.search + url.hash : null
        } catch {
            return null
        }
    }

    try {
        const url = new URL(value)
        return ["http:", "https:"].includes(url.protocol) ? url.href : null
    } catch {
        return null
    }
}

// Service format validation
function validateService(body) {
    if (!body || typeof body !== "object" || Array.isArray(body)) {
        return null
    }

    const { name, desc, href, icon } = body

    if (
        typeof name !== "string" ||
        !name.trim() ||
        name.length > 100 ||
        typeof desc !== "string" ||
        desc.length > 500 ||
        typeof href !== "string" ||
        !href.trim() ||
        href.length > 2048 ||
        typeof icon !== "string" ||
        !icon.trim() ||
        icon.length > 2048
    ) {
        return null
    }

    const serviceUrl = normalizeServiceUrl(href.trim())
    const iconUrl = normalizeServiceUrl(icon.trim())

    if (!serviceUrl || !iconUrl) return null

    return {
        name: name.trim(),
        desc: desc.trim(),
        href: serviceUrl,
        icon: iconUrl
    }
}

function findServiceIndex(config, id) {
    const index = config.services.findIndex(service => service.id === id)
    if (index === -1) {
        throw new HttpError(404, "Service not found")
    }
    return index
}

export function servicesRouter() {
    const router = Router()
    const writeGuards = [requireSameOrigin, requireAdmin]

    // Public read of the services
    router.get("/api/services", async (req, res) => {
        try {
            const config = await withConfigLock(readConfigWithIds)
            res.json(config.services)
        } catch (error) {
            console.error("Failed to read services:", error)
            res.status(500).json({ error: "Unable to load services" })
        }
    })

    // IMPORTANT: this route must come before /api/services/:id
    // Reorder: "order" is the full list of ids.
    router.put("/api/services/reorder", ...writeGuards, async (req, res) => {
        try {
            const services = await withConfigLock(async () => {
                const config = await readConfigWithIds()
                const order = req.body?.order
                const byId = new Map(config.services.map(service => [service.id, service]))

                if (
                    !Array.isArray(order) ||
                    order.length !== config.services.length ||
                    new Set(order).size !== order.length ||
                    !order.every(id => byId.has(id))
                ) {
                    throw new HttpError(400, "Invalid service order")
                }

                config.services = order.map(id => byId.get(id))
                await writeConfig(config)
                return config.services
            })

            res.json({ success: true, services })
        } catch (error) {
            sendError(res, error, "Unable to reorder services")
        }
    })

    // Add a service
    router.post("/api/services", ...writeGuards, async (req, res) => {
        const service = validateService(req.body)

        if (!service) {
            return res.status(400).json({ error: "Invalid service data" })
        }

        try {
            await withConfigLock(async () => {
                const config = await readConfigWithIds()
                service.id = randomUUID()
                config.services.push(service)
                await writeConfig(config)
            })

            res.status(201).json({ success: true, service })
        } catch (error) {
            sendError(res, error, "Unable to add service")
        }
    })

    // Edit a service
    router.put("/api/services/:id", ...writeGuards, async (req, res) => {
        const service = validateService(req.body)

        if (!service) {
            return res.status(400).json({ error: "Invalid service data" })
        }

        try {
            await withConfigLock(async () => {
                const config = await readConfigWithIds()
                const index = findServiceIndex(config, req.params.id)
                service.id = req.params.id
                config.services[index] = service
                await writeConfig(config)
            })

            res.json({ success: true, service })
        } catch (error) {
            sendError(res, error, "Unable to update service")
        }
    })

    // Delete a service
    router.delete("/api/services/:id", ...writeGuards, async (req, res) => {
        try {
            await withConfigLock(async () => {
                const config = await readConfigWithIds()
                const index = findServiceIndex(config, req.params.id)
                config.services.splice(index, 1)
                await writeConfig(config)
            })

            res.json({ success: true })
        } catch (error) {
            sendError(res, error, "Unable to delete service")
        }
    })

    return router
}
