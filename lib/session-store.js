// Stockage des sessions dans SQLite (module node:sqlite intégré à Node.js).
// Contrairement au MemoryStore par défaut, les sessions survivent aux
// redémarrages et les sessions expirées sont purgées régulièrement.

import fs from "node:fs"
import path from "node:path"
import { DatabaseSync } from "node:sqlite"
import session from "express-session"

const DEFAULT_TTL = 24 * 60 * 60 * 1000
const PRUNE_INTERVAL = 15 * 60 * 1000

export class SqliteSessionStore extends session.Store {
    constructor({ file }) {
        super()

        fs.mkdirSync(path.dirname(file), { recursive: true })

        this.db = new DatabaseSync(file)
        this.db.exec(`
            PRAGMA journal_mode = WAL;
            CREATE TABLE IF NOT EXISTS sessions (
                sid TEXT PRIMARY KEY,
                data TEXT NOT NULL,
                expires INTEGER NOT NULL
            );
            CREATE INDEX IF NOT EXISTS sessions_expires ON sessions (expires);
        `)

        this.statements = {
            get: this.db.prepare("SELECT data FROM sessions WHERE sid = ? AND expires > ?"),
            set: this.db.prepare(
                "INSERT INTO sessions (sid, data, expires) VALUES (?, ?, ?) " +
                    "ON CONFLICT(sid) DO UPDATE SET data = excluded.data, expires = excluded.expires"
            ),
            touch: this.db.prepare("UPDATE sessions SET expires = ? WHERE sid = ?"),
            destroy: this.db.prepare("DELETE FROM sessions WHERE sid = ?"),
            prune: this.db.prepare("DELETE FROM sessions WHERE expires <= ?")
        }

        this.prune()
        this.pruneTimer = setInterval(() => this.prune(), PRUNE_INTERVAL)
        this.pruneTimer.unref()
    }

    expiresAt(sess) {
        const expires = sess?.cookie?.expires
        return expires ? new Date(expires).getTime() : Date.now() + DEFAULT_TTL
    }

    prune() {
        try {
            this.statements.prune.run(Date.now())
        } catch (error) {
            console.error("Session pruning failed:", error.message)
        }
    }

    get(sid, callback) {
        try {
            const row = this.statements.get.get(sid, Date.now())
            callback(null, row ? JSON.parse(row.data) : null)
        } catch (error) {
            callback(error)
        }
    }

    set(sid, sess, callback) {
        try {
            this.statements.set.run(sid, JSON.stringify(sess), this.expiresAt(sess))
            callback?.(null)
        } catch (error) {
            callback?.(error)
        }
    }

    touch(sid, sess, callback) {
        try {
            this.statements.touch.run(this.expiresAt(sess), sid)
            callback?.(null)
        } catch (error) {
            callback?.(error)
        }
    }

    destroy(sid, callback) {
        try {
            this.statements.destroy.run(sid)
            callback?.(null)
        } catch (error) {
            callback?.(error)
        }
    }
}
