// Archive size limits (lib/sites.js extractUpload).

import test from "node:test"
import assert from "node:assert/strict"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { buildZip } from "./helpers/zip.js"

process.env.SESSION_SECRET ??= "test-secret"
process.env.SITE_MAX_UPLOAD_MB = "1" // ceiling: 4 MB once decompressed
process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "ghost-hub-zip-"))
const { extractUpload } = await import("../lib/sites.js")

const MB = Buffer.alloc(1024 * 1024, 0x41)
const html = { name: "index.html", data: Buffer.from("<p>x</p>") }

test("an honest archive is extracted", () => {
    const files = extractUpload(buildZip([html, { name: "a.css", data: Buffer.from("p{}"), method: 8 }]))
    assert.equal(files.get("a.css").toString(), "p{}")
})

test("an honest archive above the ceiling is refused", () => {
    const zip = buildZip([html, ...[0, 1, 2, 3, 4].map(i => ({ name: `f${i}`, data: MB }))])
    assert.throws(() => extractUpload(zip), { status: 400 })
})

test("stored entries declaring 0 bytes are counted at their real size", () => {
    // One 1 MB block shared by 20 central records that all declare 0 bytes:
    // 20 MB would be written from a 1 MB upload.
    const zip = buildZip([
        html,
        { name: "f0", data: MB, declaredSize: 0 },
        ...Array.from({ length: 19 }, (_, i) => ({
            name: `f${i + 1}`,
            data: MB,
            declaredSize: 0,
            shareWith: "f0"
        }))
    ])
    assert.throws(() => extractUpload(zip), { status: 400 })
})

test("a stored entry whose declared size is wrong is refused", () => {
    const zip = buildZip([html, { name: "f", data: Buffer.from("abc"), declaredSize: 0 }])
    assert.throws(() => extractUpload(zip), { status: 400, message: /incohérente/ })
})

test("deflate entries never write more than their declared size", () => {
    // fflate inflates into a buffer of the declared size: 20 x 1 MB of zeros
    // declaring 0 bytes yield empty files, not 20 MB.
    const zip = buildZip([
        html,
        ...Array.from({ length: 20 }, (_, i) => ({
            name: `z${i}`,
            data: Buffer.alloc(1024 * 1024),
            method: 8,
            declaredSize: 0
        }))
    ])
    const files = extractUpload(zip)
    let total = 0
    for (const data of files.values()) total += data.length
    assert.equal(total, html.data.length)
})
