import { io } from "socket.io-client"

function kumaInteger(name, fallback) {
    const raw = process.env[name]
    if (raw === undefined || raw === "") return fallback
    const value = Number(raw)
    if (!Number.isInteger(value)) {
        throw new Error(`Environment variable ${name} must be an integer`)
    }
    return value
}

// Uptime Kuma settings. The integration is enabled only when KUMA_URL,
// KUMA_USERNAME and KUMA_PASSWORD are all set.
export const kumaSettings = {
    enabled: Boolean(process.env.KUMA_URL && process.env.KUMA_USERNAME && process.env.KUMA_PASSWORD),
    // Optional ID of the "group" monitor that receives the monitors created
    // by the Hub. null: monitors are created at the top level.
    parentGroupId: kumaInteger("KUMA_PARENT_GROUP_ID", null),
    // Optional slug of the public status page kept in sync. null: no sync.
    statusPageSlug: process.env.KUMA_STATUS_PAGE_SLUG || null,
    // Name of the status page group where monitors are added
    statusPageGroup: process.env.KUMA_STATUS_PAGE_GROUP || "Services"
}

const partialKuma = ["KUMA_URL", "KUMA_USERNAME", "KUMA_PASSWORD"].filter(name => process.env[name])
if (!kumaSettings.enabled && partialKuma.length > 0) {
    console.warn(
        `Uptime Kuma disabled: set KUMA_URL, KUMA_USERNAME and KUMA_PASSWORD (only ${partialKuma.join(", ")} set).`
    )
}

export async function connectUptimeKuma() {
    const { KUMA_URL, KUMA_USERNAME, KUMA_PASSWORD } = process.env

    if (!KUMA_URL || !KUMA_USERNAME || !KUMA_PASSWORD) {
        throw new Error("Configuration Uptime Kuma incomplète.")
    }

    return new Promise((resolve, reject) => {
        const socket = io(KUMA_URL, {
            reconnection: false,
            timeout: 10000
        })

        let loginStarted = false
        let authenticated = false
        let monitors = null
        let finished = false

        const timer = setTimeout(() => {
            fail(new Error("Délai de connexion à Uptime Kuma dépassé."))
        }, 15000)

        function cleanup() {
            clearTimeout(timer)
        }

        function fail(error) {
            if (finished) return
            finished = true
            cleanup()
            socket.disconnect()
            reject(error)
        }

        function complete() {
            if (finished || !authenticated || monitors === null) return

            finished = true
            cleanup()

            resolve({
                socket,
                monitors
            })
        }

        socket.on("connect_error", error => {
            fail(new Error(`Connexion Uptime Kuma : ${error.message}`))
        })

        socket.on("info", () => {
            if (loginStarted) return
            loginStarted = true

            socket.emit(
                "login",
                {
                    username: KUMA_USERNAME,
                    password: KUMA_PASSWORD,
                    token: ""
                },
                result => {
                    if (!result?.ok) {
                        fail(new Error("Authentification Uptime Kuma refusée."))
                        return
                    }

                    authenticated = true
                    complete()
                }
            )
        })

        socket.on("monitorList", list => {
            monitors = list || {}
            complete()
        })
    })
}

export function disconnectUptimeKuma(socket) {
    socket?.disconnect()
}

// Create an HTTP monitor in Uptime Kuma
export async function addUptimeKumaMonitor(connection, { name, url }) {
    if (!connection?.socket?.connected) {
        throw new Error("Uptime Kuma n'est pas connecté.")
    }

    if (!name || !url) {
        throw new Error("Nom ou URL du monitor manquant.")
    }

    const monitor = {
        type: "http",
        name,
        ...(kumaSettings.parentGroupId !== null ? { parent: kumaSettings.parentGroupId } : {}),
        url,
        method: "GET",
        interval: 60,
        retryInterval: 60,
        resendInterval: 0,
        maxretries: 0,
        timeout: 48,
        active: true,
        ignoreTls: false,
        upsideDown: false,
        expiryNotification: false,
        domainExpiryNotification: true,
        maxredirects: 10,
        accepted_statuscodes: ["200-299"],
        notificationIDList: {},
        conditions: []
    }

    return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
            reject(
                new Error(
                    "Délai dépassé lors de la création du monitor. Vérification nécessaire avant toute nouvelle tentative."
                )
            )
        }, 15000)

        connection.socket.emit("add", monitor, result => {
            clearTimeout(timer)

            if (!result?.ok) {
                reject(new Error(result?.msg || "Uptime Kuma a refusé la création du monitor."))
                return
            }
            const createdMonitor = {
                ...monitor,
                id: result.monitorID
            }

            connection.monitors[result.monitorID] = createdMonitor

            resolve({
                monitorId: result.monitorID
            })
        })
    })
}

// Update an existing monitor in Uptime Kuma
export async function updateUptimeKumaMonitor(connection, monitorId, changes) {
    if (!connection?.socket?.connected) {
        throw new Error("Uptime Kuma n'est pas connecté.")
    }

    const id = Number(monitorId)

    if (!Number.isInteger(id) || !connection.monitors[id]) {
        throw new Error(`Monitor Uptime Kuma ${monitorId} introuvable.`)
    }

    if (!changes || typeof changes.url !== "string" || !changes.url.trim()) {
        throw new Error("Nouvelle URL du monitor invalide.")
    }

    // Fetch the full monitor configuration
    const monitor = await new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
            reject(new Error(`Délai dépassé lors de la lecture du monitor ${id}.`))
        }, 10000)

        connection.socket.emit("getMonitor", id, result => {
            clearTimeout(timer)

            if (!result?.ok || !result.monitor) {
                reject(new Error(result?.msg || `Impossible de récupérer le monitor ${id}.`))
                return
            }

            resolve(result.monitor)
        })
    })

    if (monitor.type !== "http") {
        throw new Error("Seuls les monitors HTTP peuvent être modifiés par Honey.")
    }

    const updatedMonitor = {
        ...monitor,
        name: changes.name?.trim() || monitor.name,
        url: changes.url.trim()
    }

    // Edit the monitor without deleting it
    return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
            reject(new Error(`Délai dépassé lors de la modification du monitor ${id}.`))
        }, 15000)

        connection.socket.emit("editMonitor", updatedMonitor, result => {
            clearTimeout(timer)

            if (!result?.ok) {
                reject(new Error(result?.msg || `Uptime Kuma a refusé la modification du monitor ${id}.`))
                return
            }

            connection.monitors[id] = updatedMonitor

            resolve({
                monitorId: id,
                url: updatedMonitor.url,
                updated: true
            })
        })
    })
}

// Delete a Honey-managed monitor in Uptime Kuma
export async function deleteUptimeKumaMonitor(connection, monitorId) {
    if (!connection?.socket?.connected) {
        throw new Error("Uptime Kuma n'est pas connecté.")
    }

    if (!Number.isInteger(Number(monitorId))) {
        throw new Error("Identifiant du monitor invalide.")
    }

    const id = Number(monitorId)

    if (!connection.monitors[id]) {
        throw new Error(`Monitor Uptime Kuma ${id} introuvable.`)
    }

    return new Promise((resolve, reject) => {
        let finished = false

        const timer = setTimeout(() => {
            if (finished) return
            finished = true
            reject(
                new Error(
                    `Délai dépassé lors de la suppression du monitor ${id}. Vérification nécessaire avant une nouvelle tentative.`
                )
            )
        }, 15000)

        connection.socket.emit("deleteMonitor", id, false, result => {
            if (finished) return
            finished = true
            clearTimeout(timer)

            if (!result?.ok) {
                reject(new Error(result?.msg || `Uptime Kuma a refusé la suppression du monitor ${id}.`))
                return
            }

            delete connection.monitors[id]

            resolve({ monitorId: id })
        })
    })
}

// Fetch a full status page without changing it
export async function getUptimeKumaStatusPage(connection, slug = kumaSettings.statusPageSlug) {
    if (!connection?.socket?.connected) {
        throw new Error("Uptime Kuma n'est pas connecté.")
    }

    const { KUMA_URL } = process.env

    if (!KUMA_URL) {
        throw new Error("URL Uptime Kuma manquante.")
    }

    // Full configuration, including domainNameList
    const config = await new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
            reject(new Error("Délai dépassé lors de la récupération de la configuration Status Page."))
        }, 10000)

        connection.socket.emit("getStatusPage", slug, result => {
            clearTimeout(timer)

            if (!result?.ok || !result.config) {
                reject(new Error(result?.msg || "Impossible de récupérer la configuration Status Page."))
                return
            }

            resolve(result.config)
        })
    })

    // Currently published groups and monitors
    const url = new URL(`/api/status-page/${encodeURIComponent(slug)}`, KUMA_URL)

    const response = await fetch(url)

    if (!response.ok) {
        throw new Error(`Lecture Status Page impossible : HTTP ${response.status}.`)
    }

    const data = await response.json()

    if (!Array.isArray(data.publicGroupList)) {
        throw new Error("Liste des groupes publics invalide.")
    }

    return {
        config,
        publicGroupList: data.publicGroupList
    }
}

// Save a full Uptime Kuma status page
async function saveUptimeKumaStatusPage(connection, page) {
    return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
            reject(new Error("Délai dépassé lors de la sauvegarde de la Status Page."))
        }, 15000)

        connection.socket.emit(
            "saveStatusPage",
            page.config.slug,
            page.config,
            page.config.icon || "/icon.svg",
            page.publicGroupList,
            result => {
                clearTimeout(timer)

                if (!result?.ok) {
                    reject(new Error(result?.msg || "Uptime Kuma a refusé la sauvegarde de la Status Page."))
                    return
                }

                resolve(result)
            }
        )
    })
}

// Add a monitor to the Raidtech status page
export async function addMonitorToRaidtechStatusPage(connection, monitorId) {
    const id = Number(monitorId)
    if (!kumaSettings.statusPageSlug) return { monitorId: id, skipped: true }

    const monitor = connection.monitors[id]

    if (!monitor || monitor.type !== "http") {
        throw new Error(`Monitor HTTP ${id} introuvable.`)
    }

    const page = await getUptimeKumaStatusPage(connection)

    const group = page.publicGroupList.find(item => item.name === kumaSettings.statusPageGroup)

    if (!group) {
        throw new Error(`Groupe public "${kumaSettings.statusPageGroup}" introuvable sur la Status Page.`)
    }

    if (group.monitorList.some(item => Number(item.id) === id)) {
        return { monitorId: id, alreadyPresent: true }
    }

    group.monitorList.push({
        id,
        name: monitor.name,
        sendUrl: 1,
        type: "http",
        url: monitor.url,
        ...(page.config.showTags ? { tags: [] } : {})
    })

    await saveUptimeKumaStatusPage(connection, page)

    return { monitorId: id, added: true }
}

// Update a monitor on the Raidtech status page
export async function updateMonitorOnRaidtechStatusPage(connection, monitorId) {
    const id = Number(monitorId)
    if (!kumaSettings.statusPageSlug) return { monitorId: id, skipped: true }

    const monitor = connection.monitors[id]

    if (!monitor || monitor.type !== "http") {
        throw new Error(`Monitor HTTP ${id} introuvable.`)
    }

    const page = await getUptimeKumaStatusPage(connection)

    let updated = false

    for (const group of page.publicGroupList) {
        const entry = group.monitorList.find(item => Number(item.id) === id)

        if (!entry) continue

        if (entry.name !== monitor.name || entry.url !== monitor.url) {
            entry.name = monitor.name
            entry.url = monitor.url
            updated = true
        }
    }

    if (!updated) {
        return { monitorId: id, unchanged: true }
    }

    await saveUptimeKumaStatusPage(connection, page)

    return { monitorId: id, updated: true }
}

// Remove a monitor from the Raidtech status page
export async function removeMonitorFromRaidtechStatusPage(connection, monitorId) {
    const id = Number(monitorId)
    if (!kumaSettings.statusPageSlug) return { monitorId: id, skipped: true }

    const page = await getUptimeKumaStatusPage(connection)

    let removed = false

    for (const group of page.publicGroupList) {
        const previousLength = group.monitorList.length

        group.monitorList = group.monitorList.filter(item => Number(item.id) !== id)

        if (group.monitorList.length !== previousLength) {
            removed = true
        }
    }

    if (!removed) {
        return { monitorId: id, alreadyAbsent: true }
    }

    await saveUptimeKumaStatusPage(connection, page)

    return { monitorId: id, removed: true }
}
