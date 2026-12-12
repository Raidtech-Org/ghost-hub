// Reading and writing config.json.
// Every change goes through withConfigLock: two admin requests
// can no longer read and rewrite the file at the same time
// and overwrite each other.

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

// Atomic write: temporary file, then rename.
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

// Give a stable id to services that do not have one yet
// (old configurations, manual edits of config.json).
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

// Rename the "managedByHoney" field of older configurations to "managedByHub".
export function migrateLegacyFields(config) {
    let changed = false

    for (const service of config.services) {
        const kuma = service.uptimeKuma
        if (kuma && typeof kuma === "object" && "managedByHoney" in kuma) {
            if (!("managedByHub" in kuma)) kuma.managedByHub = kuma.managedByHoney === true
            delete kuma.managedByHoney
            changed = true
        }
    }

    return changed
}

// Read the configuration, migrate older fields and make sure every service
// has an id. Call it inside withConfigLock.
export async function readConfigWithIds() {
    const config = await readConfig()
    const migrated = migrateLegacyFields(config)
    if (assignMissingIds(config) || migrated) {
        await writeConfig(config)
    }
    return config
}
