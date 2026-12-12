// Lecture et écriture de config.json.
// Toutes les modifications passent par withConfigLock : deux requêtes
// d'administration ne peuvent plus lire puis réécrire le fichier en même
// temps et s'écraser mutuellement.

import fs from "node:fs/promises"
import { randomUUID } from "node:crypto"
import { settings } from "./settings.js"

let queue = Promise.resolve()

export function withConfigLock(task) {
    const run = queue.then(task, task)
    queue = run.catch(() => {})
    return run
}

export async function readConfig() {
    const raw = await fs.readFile(settings.configFile, "utf8")
    const config = JSON.parse(raw)
    config.services = Array.isArray(config.services) ? config.services : []
    return config
}

// Écriture atomique : fichier temporaire puis renommage.
export async function writeConfig(config) {
    const currentStat = await fs.stat(settings.configFile)
    const tempFile = `${settings.configFile}.${randomUUID()}.tmp`

    try {
        await fs.writeFile(tempFile, JSON.stringify(config, null, 2) + "\n", {
            mode: currentStat.mode & 0o777
        })
        await fs.rename(tempFile, settings.configFile)
    } catch (error) {
        await fs.rm(tempFile, { force: true }).catch(() => {})
        throw error
    }
}

// Attribue un identifiant stable aux services qui n'en ont pas encore
// (anciennes configurations, ajouts manuels dans config.json).
export function assignMissingIds(config) {
    let changed = false
    const seen = new Set()

    for (const service of config.services) {
        if (typeof service.id !== "string" || !service.id || seen.has(service.id)) {
            service.id = randomUUID()
            changed = true
        }
        seen.add(service.id)
    }

    return changed
}

// Lit la configuration en garantissant que chaque service a un id.
// À appeler à l'intérieur de withConfigLock.
export async function readConfigWithIds() {
    const config = await readConfig()
    if (assignMissingIds(config)) {
        await writeConfig(config)
    }
    return config
}
