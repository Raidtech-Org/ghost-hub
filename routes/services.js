// Gestion des services. Chaque service est désigné par un identifiant
// stable (UUID) et non plus par sa position dans la liste : une modification
// ou une suppression vise toujours le bon service, même si la liste a changé
// entre-temps. Toutes les écritures passent par withConfigLock.

import { Router } from "express"
import { randomUUID } from "node:crypto"
import { withConfigLock, readConfigWithIds, writeConfig } from "../lib/config-store.js"
import { requireAdmin, requireSameOrigin } from "../lib/middleware.js"
import { ensureKumaAssociation, removeManagedMonitor, isManagedMonitor } from "../lib/kuma.js"

// Valide une URL http(s) et renvoie sa forme normalisée (URL.href).
// Stocker la forme normalisée garantit qu'aucun caractère spécial brut
// (guillemets, chevrons...) n'atteint config.json.
function normalizeHttpUrl(value) {
    try {
        const url = new URL(value)
        return ["http:", "https:"].includes(url.protocol) ? url.href : null
    } catch {
        return null
    }
}

// Validation du format des services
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

    const serviceUrl = normalizeHttpUrl(href.trim())
    const iconUrl = normalizeHttpUrl(icon.trim())

    if (!serviceUrl || !iconUrl) return null

    const uptimeKuma = body.uptimeKuma

    if (
        uptimeKuma !== undefined &&
        (!uptimeKuma ||
            typeof uptimeKuma !== "object" ||
            Array.isArray(uptimeKuma) ||
            typeof uptimeKuma.enabled !== "boolean")
    ) {
        return null
    }

    return {
        name: name.trim(),
        desc: desc.trim(),
        href: serviceUrl,
        icon: iconUrl,
        uptimeKuma: {
            enabled: uptimeKuma?.enabled === true,
            monitorId: null,
            managedByHoney: false
        }
    }
}

class HttpError extends Error {
    constructor(status, message) {
        super(message)
        this.status = status
    }
}

function findServiceIndex(config, id) {
    const index = config.services.findIndex(service => service.id === id)
    if (index === -1) {
        throw new HttpError(404, "Service not found")
    }
    return index
}

function sendError(res, error, fallback, extra = {}) {
    if (error instanceof HttpError) {
        return res.status(error.status).json({ error: error.message })
    }

    console.error(`${fallback}:`, error)
    res.status(500).json({ error: error.message || fallback, ...extra })
}

export function servicesRouter() {
    const router = Router()
    const writeGuards = [requireSameOrigin, requireAdmin]

    // Lecture publique des services
    router.get("/api/services", async (req, res) => {
        try {
            const config = await withConfigLock(readConfigWithIds)
            res.json(config.services)
        } catch (error) {
            console.error("Failed to read services:", error)
            res.status(500).json({ error: "Unable to load services" })
        }
    })

    // IMPORTANT : cette route doit précéder /api/services/:id
    // Réorganisation : "order" est la liste complète des identifiants.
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

    // Ajouter un service
    router.post("/api/services", ...writeGuards, async (req, res) => {
        const service = validateService(req.body)

        if (!service) {
            return res.status(400).json({ error: "Invalid service data" })
        }

        let createdMonitorId = null

        try {
            await withConfigLock(async () => {
                const config = await readConfigWithIds()

                service.id = randomUUID()
                service.uptimeKuma = await ensureKumaAssociation(service)

                if (service.uptimeKuma.managedByHoney) {
                    createdMonitorId = service.uptimeKuma.monitorId
                }

                config.services.push(service)

                try {
                    await writeConfig(config)
                } catch (error) {
                    if (createdMonitorId !== null) {
                        console.error(
                            `Monitor Kuma ${createdMonitorId} created but Honey config save failed.`
                        )
                    }
                    throw error
                }
            })

            res.status(201).json({ success: true, service })
        } catch (error) {
            sendError(res, error, "Unable to add service", {
                monitorCreated: createdMonitorId !== null,
                monitorId: createdMonitorId
            })
        }
    })

    // Modifier un service
    router.put("/api/services/:id", ...writeGuards, async (req, res) => {
        const service = validateService(req.body)

        if (!service) {
            return res.status(400).json({ error: "Invalid service data" })
        }

        let createdMonitorId = null

        try {
            await withConfigLock(async () => {
                const config = await readConfigWithIds()
                const index = findServiceIndex(config, req.params.id)

                const existingKuma = config.services[index].uptimeKuma || {}

                service.id = req.params.id
                service.uptimeKuma = {
                    ...service.uptimeKuma,
                    monitorId: existingKuma.monitorId ?? null,
                    managedByHoney: existingKuma.managedByHoney === true
                }

                if (existingKuma.enabled === true && service.uptimeKuma.enabled !== true) {
                    // Désactivation de la surveillance
                    if (isManagedMonitor(existingKuma)) {
                        await removeManagedMonitor(existingKuma.monitorId)
                        service.uptimeKuma.monitorId = null
                        service.uptimeKuma.managedByHoney = false
                    }
                } else {
                    service.uptimeKuma = await ensureKumaAssociation(service)

                    if (
                        service.uptimeKuma.managedByHoney &&
                        service.uptimeKuma.monitorId !== existingKuma.monitorId
                    ) {
                        createdMonitorId = service.uptimeKuma.monitorId
                    }
                }

                config.services[index] = service

                try {
                    await writeConfig(config)
                } catch (error) {
                    if (createdMonitorId !== null) {
                        console.error(
                            `Monitor Kuma ${createdMonitorId} created but Honey config save failed.`
                        )
                    }
                    throw error
                }
            })

            res.json({ success: true, service })
        } catch (error) {
            sendError(res, error, "Unable to update service", {
                monitorCreated: createdMonitorId !== null,
                monitorId: createdMonitorId
            })
        }
    })

    // Supprimer un service et son monitor Uptime Kuma si Honey le gère
    router.delete("/api/services/:id", ...writeGuards, async (req, res) => {
        try {
            await withConfigLock(async () => {
                const config = await readConfigWithIds()
                const index = findServiceIndex(config, req.params.id)
                const kuma = config.services[index].uptimeKuma

                // Supprimer uniquement les monitors créés par Honey
                if (isManagedMonitor(kuma)) {
                    await removeManagedMonitor(kuma.monitorId)
                }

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
