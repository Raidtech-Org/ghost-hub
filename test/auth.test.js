// Local account: first account creation and login throttling under
// parallel requests, logout protection.

import test from "node:test"
import assert from "node:assert/strict"
import path from "node:path"
import { randomBytes, scryptSync } from "node:crypto"
import { DatabaseSync } from "node:sqlite"
import { startServer, client } from "./helpers/server.js"

const password = "correct-horse-battery"

test("two parallel setups create a single administrator", async t => {
    const server = await startServer()
    t.after(() => server.stop())

    const responses = await Promise.all(
        ["alice", "bob"].map(username =>
            client(server.base).request("/api/auth/setup", {
                method: "POST",
                json: { code: server.setupCode, username, password }
            })
        )
    )

    assert.deepEqual(responses.map(r => r.status).sort(), [201, 409])
    const db = new DatabaseSync(path.join(server.dir, "data", "hub.db"))
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM admins").get().n, 1)
    db.close()
})

test("parallel wrong logins cannot exceed the attempt limit", async t => {
    const server = await startServer()
    t.after(() => server.stop())

    const setup = await client(server.base).request("/api/auth/setup", {
        method: "POST",
        json: { code: server.setupCode, username: "alice", password }
    })
    assert.equal(setup.status, 201)

    const responses = await Promise.all(
        Array.from({ length: 10 }, () =>
            client(server.base).request("/api/auth/login", {
                method: "POST",
                json: { username: "alice", password: "wrong-password" }
            })
        )
    )
    const statuses = responses.map(r => r.status)

    assert.ok(statuses.filter(s => s === 401).length <= 5, `statuses: ${statuses}`)
    assert.ok(
        statuses.every(s => [401, 429, 503].includes(s)),
        `statuses: ${statuses}`
    )

    // Keep trying one at a time: in total, at most 5 wrong passwords are checked.
    let checked = statuses.filter(s => s === 401).length
    for (let i = 0; i < 10; i++) {
        const response = await client(server.base).request("/api/auth/login", {
            method: "POST",
            json: { username: "alice", password: "wrong-password" }
        })
        if (response.status === 401) checked++
        else assert.equal(response.status, 429)
    }
    assert.ok(checked <= 5, `${checked} wrong passwords checked`)

    // Once the limit is reached, even the right password is refused.
    const after = await client(server.base).request("/api/auth/login", {
        method: "POST",
        json: { username: "alice", password }
    })
    assert.equal(after.status, 429)
})

test("a successful login resets the attempt counter", async t => {
    const server = await startServer()
    t.after(() => server.stop())

    const hub = client(server.base)
    await hub.request("/api/auth/setup", {
        method: "POST",
        json: { code: server.setupCode, username: "alice", password }
    })
    const login = pass =>
        hub.request("/api/auth/login", { method: "POST", json: { username: "alice", password: pass } })

    for (let i = 0; i < 4; i++) assert.equal((await login("wrong-password")).status, 401)
    assert.equal((await login(password)).status, 200)
    for (let i = 0; i < 4; i++) assert.equal((await login("wrong-password")).status, 401)
})

test("a password hashed with the former scrypt cost still works and is upgraded at login", async t => {
    const server = await startServer()

    const db = new DatabaseSync(path.join(server.dir, "data", "hub.db"))
    t.after(() => {
        db.close()
        return server.stop()
    })
    const storedHash = () => db.prepare("SELECT password_hash AS h FROM admins").get().h

    const salt = randomBytes(16)
    const hash = scryptSync(password, salt, 64, { N: 16384, r: 8, p: 1 })
    const oldHash = `scrypt$16384$8$1$${salt.toString("base64")}$${hash.toString("base64")}`
    db.prepare("INSERT INTO admins (username, password_hash, created_at) VALUES (?, ?, ?)").run(
        "alice",
        oldHash,
        new Date().toISOString()
    )

    const login = async pass =>
        (
            await client(server.base).request("/api/auth/login", {
                method: "POST",
                json: { username: "alice", password: pass }
            })
        ).status

    assert.equal(await login("wrong-password"), 401)
    assert.equal(storedHash(), oldHash)

    assert.equal(await login(password), 200)
    const upgraded = storedHash()
    assert.match(upgraded, /^scrypt\$131072\$8\$1\$/)

    // The upgraded hash works, and is not written again.
    assert.equal(await login(password), 200)
    assert.equal(storedHash(), upgraded)
    assert.equal(await login("wrong-password"), 401)
})

test("publishing pages is reserved for administrators by default", async t => {
    const server = await startServer({ SITES_ACCESS: "" })
    t.after(() => server.stop())

    const features = await (await client(server.base).request("/api/features")).json()
    assert.equal(features.sitesAccess, "admins")
})

test("logout needs a POST from the Hub itself", async t => {
    const server = await startServer()
    t.after(() => server.stop())

    const hub = client(server.base)
    await hub.request("/api/auth/setup", {
        method: "POST",
        json: { code: server.setupCode, username: "alice", password }
    })
    const signedIn = async () => (await (await hub.request("/api/auth/me")).json()).authenticated

    // A link on another site (top-level GET) no longer signs out.
    await hub.request("/auth/logout", { origin: "https://evil.example" })
    assert.equal(await signedIn(), true)

    // A cross-site POST is refused.
    const crossSite = await hub.request("/auth/logout", { method: "POST", origin: "https://evil.example" })
    assert.equal(crossSite.status, 403)
    assert.equal(await signedIn(), true)

    const own = await hub.request("/auth/logout", { method: "POST" })
    assert.equal(own.status, 200)
    assert.equal(await signedIn(), false)
})
