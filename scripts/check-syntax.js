// Vérifie la syntaxe des fichiers JavaScript du serveur (node --check).
// Usage : npm run check

import { spawnSync } from "node:child_process"
import { readdirSync } from "node:fs"

const files = [
    "server.js",
    ...["lib", "routes", "scripts"].flatMap(dir =>
        readdirSync(dir)
            .filter(file => file.endsWith(".js"))
            .map(file => `${dir}/${file}`)
    )
]

let failed = false

for (const file of files) {
    const result = spawnSync(process.execPath, ["--check", file], { stdio: "inherit" })
    if (result.status !== 0) failed = true
}

console.log(failed ? "Syntax check failed" : `Syntax OK (${files.length} files)`)
process.exit(failed ? 1 : 0)
