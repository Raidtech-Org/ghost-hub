// Diagnostic et association Uptime Kuma (administrateurs uniquement)

import { Router } from "express"
import { withConfigLock, readConfigWithIds, writeConfig } from "../lib/config-store.js"
import { requireAdmin, requireSameOrigin } from "../lib/middleware.js"
import { getUptimeKuma, findExistingKumaMonitor } from "../lib/kuma.js"

export function kumaRouter() {
    const router = Router()

    router.get("/api/uptime-kuma/status", requireAdmin, async (req, res) => {
        try {
            const connection = await getUptimeKuma()
            const monitors = Object.values(connection.monitors)

            res.json({
                connected: true,
                count: monitors.length,
                monitors: monitors.map(monitor => ({
                    id: monitor.id,
                    name: monitor.name,
                    url: monitor.url,
                    type: monitor.type
                }))
            })
        } catch (error) {
            console.error("Uptime Kuma status failed:", error.message)
            res.status(503).json({ connected: false, error: "Uptime Kuma unavailable" })
        }
    })

    // Association des monitors Kuma déjà existants
    router.post("/api/uptime-kuma/associate-existing", requireSameOrigin, requireAdmin, async (req, res) => {
        try {
            const result = await withConfigLock(async () => {
                const config = await readConfigWithIds()
                const associations = []
                const conflicts = []

                for (const service of config.services) {
                    const match = await findExistingKumaMonitor(service.href)

                    if (match.status === "multiple_matches") {
                        conflicts.push({ service: service.name, reason: "multiple_matches" })
                        continue
                    }

                    if (match.status !== "found") {
                        continue
                    }

                    const existingId = service.uptimeKuma?.monitorId

                    if (existingId != null && existingId !== match.monitor.id) {
                        conflicts.push({ service: service.name, reason: "existing_association_conflict" })
                        continue
                    }

                    associations.push({ service, monitor: match.monitor })
                }

                if (conflicts.length > 0) {
                    return { conflicts }
                }

                for (const association of associations) {
                    association.service.uptimeKuma = {
                        enabled: true,
                        monitorId: association.monitor.id,
                        managedByHoney: false
                    }
                }

                if (associations.length > 0) {
                    await writeConfig(config)
                }

                return { associations }
            })

            if (result.conflicts) {
                return res.status(409).json({
                    success: false,
                    error: "Association conflicts detected",
                    conflicts: result.conflicts
                })
            }

            res.json({
                success: true,
                associated: result.associations.length,
                services: result.associations.map(item => ({
                    name: item.service.name,
                    monitorId: item.monitor.id,
                    monitorName: item.monitor.name
                }))
            })
        } catch (error) {
            console.error("Kuma association failed:", error.message)
            res.status(503).json({ success: false, error: "Unable to associate existing monitors" })
        }
    })

    // Diagnostic des correspondances Honey / Uptime Kuma
    router.get("/api/uptime-kuma/matches", requireAdmin, async (req, res) => {
        try {
            const config = await withConfigLock(readConfigWithIds)
            const results = []

            for (const service of config.services) {
                const match = await findExistingKumaMonitor(service.href)

                results.push({
                    service: service.name,
                    url: service.href,
                    status: match.status,
                    monitor: match.monitor,
                    count: match.count || 0
                })
            }

            res.json({
                total: results.length,
                matches: results.filter(item => item.status === "found").length,
                notFound: results.filter(item => item.status === "not_found").length,
                conflicts: results.filter(item => item.status === "multiple_matches").length,
                services: results
            })
        } catch (error) {
            console.error("Uptime Kuma matching failed:", error.message)
            res.status(503).json({ error: "Unable to compare services with Uptime Kuma" })
        }
    })

    return router
}
