// Local account: first account creation and login throttling under
// parallel requests, logout protection.

import test from "node:test"
import assert from "node:assert/strict"
import path from "node:path"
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
