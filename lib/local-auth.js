// Local administrator account, used when no OIDC provider is configured.
//
// The account is stored in DATA_DIR/hub.db with a scrypt password hash.
// While no account exists, the Hub prints a one-time setup code in its
// logs: creating the first account requires that code, so only someone
// with access to the container logs can claim the Hub.

import fs from "node:fs"
import path from "node:path"
import { DatabaseSync } from "node:sqlite"
import { randomBytes, scrypt, timingSafeEqual } from "node:crypto"
import { promisify } from "node:util"
import { settings } from "./settings.js"

const scryptAsync = promisify(scrypt)

// OWASP's recommended cost: 128 MiB of memory per check (128 * N * r).
const SCRYPT = { N: 2 ** 17, r: 8, p: 1 }
const KEY_LENGTH = 64
// Node refuses to use more than 32 MiB by default.
const SCRYPT_MAX_MEMORY = 160 * 1024 * 1024

export const USERNAME_MAX = 64
export const PASSWORD_MIN = 10
export const PASSWORD_MAX = 256

export function openAuthDatabase(dataDir = settings.dataDir) {
    fs.mkdirSync(dataDir, { recursive: true })

    const db = new DatabaseSync(path.join(dataDir, "hub.db"))
    db.exec(`
        PRAGMA journal_mode = WAL;
        CREATE TABLE IF NOT EXISTS admins (
            username TEXT PRIMARY KEY COLLATE NOCASE,
            password_hash TEXT NOT NULL,
            created_at TEXT NOT NULL
        );
    `)
    return db
}

let database = null

function db() {
    database ??= openAuthDatabase()
    return database
}

export function adminExists() {
    return db().prepare("SELECT 1 FROM admins LIMIT 1").get() !== undefined
}

async function hashPassword(password) {
    const salt = randomBytes(16)
    const hash = await scryptAsync(password, salt, KEY_LENGTH, {
        ...SCRYPT,
        maxmem: SCRYPT_MAX_MEMORY
    })
    return formatHash(salt, hash)
}

function formatHash(salt, hash) {
    return ["scrypt", SCRYPT.N, SCRYPT.r, SCRYPT.p, salt.toString("base64"), hash.toString("base64")].join(
        "$"
    )
}

// True if the hash was made with other scrypt parameters than the current ones.
function isOutdated(stored) {
    const [, N, r, p] = stored.split("$").map(Number)
    return N !== SCRYPT.N || r !== SCRYPT.r || p !== SCRYPT.p
}

async function verifyPassword(password, stored) {
    const [algorithm, N, r, p, salt, hash] = stored.split("$")
    if (algorithm !== "scrypt") return false

    const expected = Buffer.from(hash, "base64")
    const actual = await scryptAsync(password, Buffer.from(salt, "base64"), expected.length, {
        N: Number(N),
        r: Number(r),
        p: Number(p),
        maxmem: SCRYPT_MAX_MEMORY
    })
    return timingSafeEqual(actual, expected)
}

// A random hash that matches no password, checked when the username is
// unknown, so that a wrong username takes as long to reject as a wrong password.
const dummyHash = formatHash(randomBytes(16), randomBytes(KEY_LENGTH))

export function validateCredentials(username, password) {
    if (typeof username !== "string" || typeof password !== "string") {
        return "Nom d'utilisateur ou mot de passe manquant."
    }
    const name = username.trim()
    if (!name || name.length > USERNAME_MAX || /[\u0000-\u001f]/.test(name)) {
        return `Le nom d'utilisateur doit faire entre 1 et ${USERNAME_MAX} caractères.`
    }
    if (password.length < PASSWORD_MIN || password.length > PASSWORD_MAX) {
        return `Le mot de passe doit faire entre ${PASSWORD_MIN} et ${PASSWORD_MAX} caractères.`
    }
    return null
}

// Create the first administrator. Returns false if an administrator exists
// already: the check and the insert are one statement, so two setup
// requests running at once can never both succeed.
export async function createAdmin(username, password) {
    const passwordHash = await hashPassword(password)
    const result = db()
        .prepare(
            "INSERT INTO admins (username, password_hash, created_at) " +
                "SELECT ?, ?, ? WHERE NOT EXISTS (SELECT 1 FROM admins)"
        )
        .run(username.trim(), passwordHash, new Date().toISOString())
    return result.changes === 1
}

// Return the stored username if the credentials are valid, otherwise null.
export async function checkAdmin(username, password) {
    if (typeof username !== "string" || typeof password !== "string") return null

    const row = db()
        .prepare("SELECT username, password_hash FROM admins WHERE username = ?")
        .get(username.trim())

    if (!row) {
        await verifyPassword(password, dummyHash)
        return null
    }

    if (!(await verifyPassword(password, row.password_hash))) return null

    if (isOutdated(row.password_hash)) await upgradeHash(row, password)
    return row.username
}

// Hash the password again with the current parameters. Only possible at login,
// the one moment the password is known. A failure must not block the login:
// the next one tries again.
async function upgradeHash(row, password) {
    try {
        const passwordHash = await hashPassword(password)
        // Only if the account has not been reset in the meantime.
        db()
            .prepare("UPDATE admins SET password_hash = ? WHERE username = ? AND password_hash = ?")
            .run(passwordHash, row.username, row.password_hash)
    } catch (error) {
        console.error("Unable to upgrade the password hash:", error.message)
    }
}

// --- One-time setup code ---

let setupCode = null

// Return the current setup code, creating and logging it if needed.
// Returns null once an administrator exists.
export function ensureSetupCode() {
    if (adminExists()) {
        setupCode = null
        return null
    }

    if (!setupCode) {
        setupCode = randomBytes(6).toString("hex").toUpperCase()
        console.log("")
        console.log("============================================================")
        console.log(" No administrator account yet.")
        console.log(` Setup code: ${setupCode}`)
        console.log(" Open the Hub and click the profile button to create it.")
        console.log("============================================================")
        console.log("")
    }

    return setupCode
}

export function checkSetupCode(code) {
    const current = ensureSetupCode()
    if (!current || typeof code !== "string") return false

    const expected = Buffer.from(current)
    const actual = Buffer.from(code.trim().toUpperCase())
    return actual.length === expected.length && timingSafeEqual(actual, expected)
}

export function clearSetupCode() {
    setupCode = null
}

// --- Brute-force protection: failed attempts per IP address ---

const FAILURE_WINDOW = 15 * 60 * 1000
const MAX_FAILURES = 5
const failures = new Map()

export function retryAfterSeconds(ip) {
    const entry = failures.get(ip)
    if (!entry) return 0

    const elapsed = Date.now() - entry.since
    if (elapsed >= FAILURE_WINDOW) {
        failures.delete(ip)
        return 0
    }

    return entry.count >= MAX_FAILURES ? Math.ceil((FAILURE_WINDOW - elapsed) / 1000) : 0
}

// Count a login attempt before checking the password. Returns the number of
// seconds to wait when the limit is reached (the attempt is then refused),
// otherwise 0. Synchronous: parallel requests cannot all slip past the limit.
// A successful login calls clearFailures.
export function reserveAttempt(ip) {
    const retryAfter = retryAfterSeconds(ip)
    if (retryAfter > 0) return retryAfter
    recordFailure(ip)
    return 0
}

// Password checks running at once. Each one uses 128 MiB: 256 MiB at most.
export const MAX_CONCURRENT_CHECKS = 2
let activeChecks = 0

// Run a password check, or return undefined if too many are running already.
export async function withCheckSlot(task) {
    if (activeChecks >= MAX_CONCURRENT_CHECKS) return undefined
    activeChecks++
    try {
        return await task()
    } finally {
        activeChecks--
    }
}

export function recordFailure(ip) {
    const now = Date.now()
    const entry = failures.get(ip)

    if (!entry || now - entry.since >= FAILURE_WINDOW) {
        failures.set(ip, { since: now, count: 1 })
    } else {
        entry.count++
    }

    if (failures.size > 5000) {
        for (const [key, value] of failures) {
            if (now - value.since >= FAILURE_WINDOW) failures.delete(key)
        }
    }
}

export function clearFailures(ip) {
    failures.delete(ip)
}
