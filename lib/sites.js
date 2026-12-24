// Web pages hosted by the Hub, served at /p/<slug>/.
// Files live in settings.sitesDir/<slug>/; the list of pages and their
// owners lives in settings.dataDir/sites.json. Every change goes through
// withSitesLock so two uploads never write the same page at once.

import fs from "node:fs/promises"
import path from "node:path"
import { randomUUID } from "node:crypto"
import { unzipSync } from "fflate"
import { settings } from "./settings.js"
import { HttpError } from "./http-error.js"

// Outside sitesDir: that folder is served publicly at /p/.
const INDEX_FILE = path.join(settings.dataDir, "sites.json")

export const SLUG_PATTERN = /^[a-z0-9](?:[a-z0-9-]{0,46}[a-z0-9])?$/

let queue = Promise.resolve()

export function withSitesLock(task) {
    const run = queue.then(task, task)
    queue = run.catch(() => {})
    return run
}

export async function readSites() {
    try {
        const sites = JSON.parse(await fs.readFile(INDEX_FILE, "utf8"))
        return Array.isArray(sites) ? sites : []
    } catch (error) {
        if (error.code === "ENOENT") return []
        throw error
    }
}

async function writeSites(sites) {
    await fs.mkdir(settings.dataDir, { recursive: true })
    const tempFile = path.join(settings.dataDir, `.sites.${randomUUID()}.tmp`)
    await fs.writeFile(tempFile, JSON.stringify(sites, null, 2) + "\n")
    await fs.rename(tempFile, INDEX_FILE)
}

// --- Upload parsing ---------------------------------------------------------

const isZip = buffer =>
    buffer.length >= 4 && buffer[0] === 0x50 && buffer[1] === 0x4b && [3, 5].includes(buffer[2])

// Clean an archive entry name. Returns null for entries to skip
// (folders, macOS metadata, hidden files) and throws for unsafe paths.
function safeEntryPath(name) {
    const normalized = name.replaceAll("\\", "/")

    if (normalized.endsWith("/")) return null
    if (normalized.includes("\0") || normalized.startsWith("/") || /^[a-zA-Z]:/.test(normalized)) {
        throw new HttpError(400, `Chemin interdit dans l'archive : ${name}`)
    }

    const parts = normalized.split("/").filter(part => part !== "" && part !== ".")
    if (parts.some(part => part === "..")) {
        throw new HttpError(400, `Chemin interdit dans l'archive : ${name}`)
    }
    if (parts.length === 0 || parts[0] === "__MACOSX" || parts.some(part => part.startsWith("."))) {
        return null
    }

    return parts.join("/")
}

// Returns a Map path -> bytes of the files making up the page.
export function extractUpload(buffer) {
    if (!buffer?.length) throw new HttpError(400, "Fichier vide")

    if (!isZip(buffer)) {
        // A single HTML page
        if (buffer.includes(0)) {
            throw new HttpError(400, "Envoyez une page HTML ou une archive ZIP")
        }
        return new Map([["index.html", buffer]])
    }

    const maxTotal = settings.siteMaxUploadBytes * 4
    let count = 0
    let total = 0
    let entries
    const declared = new Map()

    try {
        entries = unzipSync(new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.length), {
            filter(file) {
                if (file.name.endsWith("/")) return false
                count++
                // The sizes come from the archive itself and can lie: a "stored"
                // entry is copied with its compressed size whatever originalSize
                // says, so count the larger of the two.
                total += Math.max(file.size, file.originalSize)
                declared.set(file.name, file.originalSize)
                if (count > settings.siteMaxFiles) {
                    throw new HttpError(
                        400,
                        `Trop de fichiers dans l'archive (maximum ${settings.siteMaxFiles})`
                    )
                }
                if (total > maxTotal) {
                    throw new HttpError(400, "Archive trop volumineuse une fois décompressée")
                }
                return true
            }
        })
    } catch (error) {
        if (error instanceof HttpError) throw error
        throw new HttpError(400, "Archive ZIP illisible")
    }

    // Every entry must have the size it declares, and the real total must
    // stay under the ceiling: refuse archives whose headers were tampered with.
    let extracted = 0
    for (const [name, data] of Object.entries(entries)) {
        extracted += data.length
        if (data.length !== declared.get(name)) {
            throw new HttpError(400, "Archive ZIP incohérente : taille de fichier incorrecte")
        }
    }
    if (extracted > maxTotal) {
        throw new HttpError(400, "Archive trop volumineuse une fois décompressée")
    }

    const files = new Map()
    for (const [name, data] of Object.entries(entries)) {
        const clean = safeEntryPath(name)
        if (clean) files.set(clean, Buffer.from(data.buffer, data.byteOffset, data.length))
    }

    // Archive made from a folder ("my-site/index.html"...): drop that folder.
    if (!files.has("index.html")) {
        const tops = new Set([...files.keys()].map(file => file.split("/")[0]))
        const [top] = tops
        if (tops.size === 1 && files.has(`${top}/index.html`)) {
            const stripped = new Map()
            for (const [file, data] of files) stripped.set(file.slice(top.length + 1), data)
            return requireIndex(stripped)
        }
    }

    return requireIndex(files)
}

function requireIndex(files) {
    if (!files.has("index.html")) {
        throw new HttpError(400, "L'archive doit contenir un fichier index.html à sa racine")
    }
    return files
}

// --- Writing pages ---------------------------------------------------------

// Write the files in a hidden temporary folder (express.static ignores
// dotfiles), then swap it with the live folder.
async function publishFiles(slug, files) {
    await fs.mkdir(settings.sitesDir, { recursive: true })
    const target = path.join(settings.sitesDir, slug)
    const temp = path.join(settings.sitesDir, `.upload-${randomUUID()}`)
    const old = path.join(settings.sitesDir, `.old-${randomUUID()}`)

    try {
        for (const [file, data] of files) {
            const destination = path.join(temp, ...file.split("/"))
            // Defense in depth: the resolved path must stay inside the temporary folder.
            if (!destination.startsWith(temp + path.sep)) {
                throw new HttpError(400, `Chemin interdit dans l'archive : ${file}`)
            }
            await fs.mkdir(path.dirname(destination), { recursive: true })
            await fs.writeFile(destination, data)
        }

        const exists = await fs.stat(target).then(
            () => true,
            () => false
        )
        if (exists) await fs.rename(target, old)
        await fs.rename(temp, target)
        if (exists) await fs.rm(old, { recursive: true, force: true })
    } catch (error) {
        await fs.rm(temp, { recursive: true, force: true }).catch(() => {})
        throw error
    }
}

function totalSize(files) {
    let size = 0
    for (const data of files.values()) size += data.length
    return size
}

export function canManage(site, session) {
    return session.isAdmin === true || site.owner?.sub === session.user?.sub
}

function ownerOf(session) {
    const user = session.user
    return { sub: user.sub, name: user.name || user.username || user.email || "Utilisateur" }
}

export async function createSite(session, { slug, title }, buffer) {
    const files = extractUpload(buffer)

    return withSitesLock(async () => {
        const sites = await readSites()

        if (sites.some(site => site.slug === slug)) {
            throw new HttpError(409, "Cette adresse est déjà utilisée")
        }

        const owned = sites.filter(site => site.owner?.sub === session.user.sub).length
        if (session.isAdmin !== true && owned >= settings.siteMaxPerUser) {
            throw new HttpError(403, `Limite de ${settings.siteMaxPerUser} pages atteinte`)
        }

        await publishFiles(slug, files)

        const now = new Date().toISOString()
        const site = {
            slug,
            title,
            owner: ownerOf(session),
            files: files.size,
            size: totalSize(files),
            createdAt: now,
            updatedAt: now
        }

        sites.push(site)
        await writeSites(sites)
        return site
    })
}

export async function updateSite(session, slug, { title }, buffer) {
    const files = buffer?.length ? extractUpload(buffer) : null

    return withSitesLock(async () => {
        const sites = await readSites()
        const site = sites.find(item => item.slug === slug)

        if (!site) throw new HttpError(404, "Page introuvable")
        if (!canManage(site, session))
            throw new HttpError(403, "Cette page appartient à un autre utilisateur")

        if (files) {
            await publishFiles(slug, files)
            site.files = files.size
            site.size = totalSize(files)
        }
        if (title !== undefined) site.title = title
        site.updatedAt = new Date().toISOString()

        await writeSites(sites)
        return site
    })
}

export async function deleteSite(session, slug) {
    return withSitesLock(async () => {
        const sites = await readSites()
        const index = sites.findIndex(item => item.slug === slug)

        if (index === -1) throw new HttpError(404, "Page introuvable")
        if (!canManage(sites[index], session)) {
            throw new HttpError(403, "Cette page appartient à un autre utilisateur")
        }

        sites.splice(index, 1)
        await writeSites(sites)
        await fs.rm(path.join(settings.sitesDir, slug), { recursive: true, force: true })
    })
}
