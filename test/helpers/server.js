// Start a real Ghost Hub server on temporary folders, laid out like the
// Docker image (the config volume inside distDir).

import { spawn } from "node:child_process"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { fileURLToPath } from "node:url"

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..")

export async function startServer(env = {}) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ghost-hub-test-"))
    const distDir = path.join(dir, "dist")
    const configDir = path.join(distDir, "config")
    fs.mkdirSync(configDir, { recursive: true })
    fs.writeFileSync(path.join(distDir, "index.html"), "<!doctype html><title>Hub</title>")
    fs.copyFileSync(path.join(root, "public/config/config.json"), path.join(configDir, "config.json"))

    const port = 20000 + Math.floor(Math.random() * 20000)
    const child = spawn(process.execPath, [path.join(root, "server.js")], {
        cwd: root,
        env: {
            ...process.env,
            SESSION_SECRET: "test-secret-0123456789",
            PORT: String(port),
            DIST_DIR: distDir,
            CONFIG_FILE: path.join(configDir, "config.json"),
            DATA_DIR: path.join(dir, "data"),
            COOKIE_SECURE: "false",
            TRUST_PROXY: "false",
            ...env
        },
        stdio: ["ignore", "pipe", "pipe"]
    })

    let output = ""
    const ready = new Promise((resolve, reject) => {
        const onData = chunk => {
            output += chunk
            if (output.includes("listening on port")) resolve()
        }
        child.stdout.on("data", onData)
        child.stderr.on("data", onData)
        child.on("exit", code => reject(new Error(`Server exited (${code}):\n${output}`)))
    })
    await ready

    const base = `http://127.0.0.1:${port}`

    return {
        base,
        dir,
        get setupCode() {
            return output.match(/Setup code: ([0-9A-F]+)/)?.[1]
        },
        async stop() {
            child.kill()
            await new Promise(resolve => child.once("exit", resolve))
            fs.rmSync(dir, { recursive: true, force: true })
        }
    }
}

// fetch with the Hub's own Origin and an optional session cookie.
export function client(base) {
    let cookie = ""
    return {
        get cookie() {
            return cookie
        },
        async request(pathname, { method = "GET", json, body, headers = {}, origin = base } = {}) {
            const response = await fetch(base + pathname, {
                method,
                redirect: "manual",
                headers: {
                    ...(origin ? { Origin: origin } : {}),
                    ...(cookie ? { Cookie: cookie } : {}),
                    ...(json ? { "Content-Type": "application/json" } : {}),
                    ...headers
                },
                body: json ? JSON.stringify(json) : body
            })
            const setCookie = response.headers.get("set-cookie")
            if (setCookie) cookie = setCookie.split(";")[0]
            return response
        }
    }
}
