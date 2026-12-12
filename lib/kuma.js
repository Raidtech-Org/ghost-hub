// Shared Uptime Kuma connection and service-to-monitor association.

import {
    connectUptimeKuma,
    kumaSettings,
    addUptimeKumaMonitor,
    updateUptimeKumaMonitor,
    deleteUptimeKumaMonitor,
    addMonitorToRaidtechStatusPage,
    updateMonitorOnRaidtechStatusPage,
    removeMonitorFromRaidtechStatusPage
} from "./uptime-kuma.js"

let kumaConnection = null
let kumaConnectionPromise = null

export async function getUptimeKuma() {
    if (kumaConnection) {
        return kumaConnection
    }

    if (kumaConnectionPromise) {
        return kumaConnectionPromise
    }

    kumaConnectionPromise = (async () => {
        try {
            const connection = await connectUptimeKuma()
            kumaConnection = connection

            connection.socket.on("disconnect", () => {
                kumaConnection = null
                console.warn("Uptime Kuma disconnected")
            })

            console.log(`Uptime Kuma connected: ${Object.keys(connection.monitors).length} monitors`)

            return connection
        } finally {
            kumaConnectionPromise = null
        }
    })()

    return kumaConnectionPromise
}

// Normalize URLs to compare monitors
export function normalizeMonitorUrl(value) {
    try {
        const url = new URL(value)

        if (!["http:", "https:"].includes(url.protocol)) {
            return null
        }

        url.hash = ""
        url.search = ""

        return url.toString().replace(/\/+$/, "")
    } catch {
        return null
    }
}

// Find the Kuma monitor matching a service
export async function findExistingKumaMonitor(serviceUrl) {
    const targetUrl = normalizeMonitorUrl(serviceUrl)

    if (!targetUrl) {
        return { status: "invalid_url", monitor: null }
    }

    const connection = await getUptimeKuma()

    const matches = Object.values(connection.monitors).filter(monitor => {
        if (monitor.type !== "http" || !monitor.url) {
            return false
        }

        return normalizeMonitorUrl(monitor.url) === targetUrl
    })

    if (matches.length === 0) {
        return { status: "not_found", monitor: null }
    }

    if (matches.length > 1) {
        return { status: "multiple_matches", monitor: null, count: matches.length }
    }

    const [match] = matches

    return {
        status: "found",
        monitor: { id: match.id, name: match.name, url: match.url, type: match.type }
    }
}

// Safely associate or create an Uptime Kuma monitor
export async function ensureKumaAssociation(service) {
    if (service.uptimeKuma?.enabled !== true) {
        return {
            enabled: false,
            monitorId: service.uptimeKuma?.monitorId ?? null,
            managedByHoney: service.uptimeKuma?.managedByHoney === true
        }
    }

    const connection = await getUptimeKuma()

    if (kumaSettings.parentGroupId !== null) {
        const parentGroup = connection.monitors[kumaSettings.parentGroupId]

        if (!parentGroup || parentGroup.type !== "group") {
            throw new Error(
                `Groupe parent Uptime Kuma introuvable (KUMA_PARENT_GROUP_ID=${kumaSettings.parentGroupId}).`
            )
        }
    }

    const existingId = service.uptimeKuma?.monitorId ?? null

    if (existingId !== null) {
        const existingMonitor = connection.monitors[existingId]

        if (!existingMonitor) {
            throw new Error(`Le monitor Uptime Kuma associé (ID ${existingId}) est introuvable.`)
        }

        if (existingMonitor.type !== "http") {
            throw new Error("Le monitor associé n'est pas un monitor HTTP.")
        }

        const urlChanged = normalizeMonitorUrl(existingMonitor.url) !== normalizeMonitorUrl(service.href)
        const nameChanged = existingMonitor.name !== service.name

        if (urlChanged || nameChanged) {
            await updateUptimeKumaMonitor(connection, existingId, {
                name: service.name,
                url: service.href
            })

            await updateMonitorOnRaidtechStatusPage(connection, existingId)
        }

        return {
            enabled: true,
            monitorId: existingId,
            managedByHoney: service.uptimeKuma?.managedByHoney === true
        }
    }

    const match = await findExistingKumaMonitor(service.href)

    if (match.status === "multiple_matches") {
        throw new Error("Plusieurs monitors utilisent déjà cette URL dans Uptime Kuma.")
    }

    if (match.status === "invalid_url") {
        throw new Error("URL invalide pour la surveillance Uptime Kuma.")
    }

    if (match.status === "found") {
        return { enabled: true, monitorId: match.monitor.id, managedByHoney: false }
    }

    // Monitor created by Honey
    const created = await addUptimeKumaMonitor(connection, {
        name: service.name,
        url: service.href
    })

    // Add it to the status page
    try {
        await addMonitorToRaidtechStatusPage(connection, created.monitorId)
    } catch (error) {
        console.error("Status Page synchronization failed:", error.message)

        // Clean up if synchronization fails
        try {
            await removeMonitorFromRaidtechStatusPage(connection, created.monitorId)
        } catch (cleanupError) {
            console.error("Status Page cleanup failed:", cleanupError.message)
        }

        try {
            await deleteUptimeKumaMonitor(connection, created.monitorId)
        } catch (cleanupError) {
            console.error("Monitor cleanup failed:", cleanupError.message)
        }

        throw new Error(`Monitor créé, mais impossible de synchroniser la Status Page : ${error.message}`)
    }

    return { enabled: true, monitorId: created.monitorId, managedByHoney: true }
}

// Remove a Honey-managed monitor from the status page, then delete it.
// If the deletion fails, it is put back on the status page.
export async function removeManagedMonitor(monitorId) {
    const connection = await getUptimeKuma()

    await removeMonitorFromRaidtechStatusPage(connection, monitorId)

    try {
        await deleteUptimeKumaMonitor(connection, monitorId)
    } catch (error) {
        try {
            await addMonitorToRaidtechStatusPage(connection, monitorId)
        } catch (restoreError) {
            console.error("Status Page restoration failed:", restoreError.message)
        }

        throw error
    }
}

export function isManagedMonitor(kuma) {
    return (
        kuma?.enabled === true &&
        kuma.managedByHoney === true &&
        kuma.monitorId !== null &&
        kuma.monitorId !== undefined
    )
}
