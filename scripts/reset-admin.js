// Delete the local administrator account, so that a new one can be created.
// Usage, on the server: docker exec <container> node scripts/reset-admin.js
//
// The Hub then prints a new setup code in its logs; open the Hub and click
// the profile button to create the account again.

import fs from "node:fs"
import path from "node:path"
import { openAuthDatabase } from "../lib/local-auth.js"
import { settings } from "../lib/settings.js"

if (settings.authMode !== "local") {
    console.error("This Hub uses an OIDC provider: there is no local account to reset.")
    process.exit(1)
}

const db = openAuthDatabase(settings.dataDir)
const { changes } = db.prepare("DELETE FROM admins").run()
db.close()

// docker exec runs as root by default: give the database files back to the
// owner of the data folder, so the Hub can still write them.
if (process.getuid?.() === 0) {
    const { uid, gid } = fs.statSync(settings.dataDir)
    for (const name of ["hub.db", "hub.db-wal", "hub.db-shm"]) {
        const file = path.join(settings.dataDir, name)
        if (fs.existsSync(file)) fs.chownSync(file, uid, gid)
    }
}

console.log(
    changes > 0
        ? "Administrator account deleted. Reload the Hub: a new setup code is printed in the container logs."
        : "No administrator account to delete. The setup code is printed in the container logs."
)
