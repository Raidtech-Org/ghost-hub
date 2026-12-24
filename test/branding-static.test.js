// Uploaded branding images are only served through the branding route,
// with its sandbox CSP, never by the generic static handler.

import test from "node:test"
import assert from "node:assert/strict"
import { startServer, client } from "./helpers/server.js"

test("branding SVG cannot be reached without its sandbox CSP", async t => {
    const server = await startServer()
    t.after(() => server.stop())

    const admin = client(server.base)
    const setup = await admin.request("/api/auth/setup", {
        method: "POST",
        json: { code: server.setupCode, username: "alice", password: "correct-horse-battery" }
    })
    assert.equal(setup.status, 201)

    const svg = '<svg xmlns="http://www.w3.org/2000/svg"><script href="/p/x/x.js"/></svg>'
    const upload = await admin.request("/api/branding/logo", { method: "PUT", body: svg })
    assert.equal(upload.status, 200)
    const { url } = await upload.json()
    const name = url.split("/").pop()

    const canonical = await fetch(server.base + url)
    assert.equal(canonical.status, 200)
    assert.match(canonical.headers.get("content-security-policy"), /sandbox/)

    for (const variant of [
        `/config//branding/${name}`,
        `/config/%62randing/${name}`,
        `/config/./branding/${name}`,
        `/CONFIG/branding/${name}`,
        `/config%2Fbranding%2F${name}`
    ]) {
        const response = await fetch(server.base + variant)
        const csp = response.headers.get("content-security-policy") || ""
        assert.ok(
            response.status === 404 || (response.status === 200 && csp.includes("sandbox")),
            `${variant}: ${response.status} ${csp}`
        )
    }

    // config.json is still served.
    assert.equal((await fetch(server.base + "/config/config.json")).status, 200)
})
