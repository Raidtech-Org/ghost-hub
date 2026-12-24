// Hand-built ZIP archives for the tests, including archives that lie about
// their sizes (which zip libraries never produce).

import { deflateSync } from "fflate"

function u16(value) {
    const buffer = Buffer.alloc(2)
    buffer.writeUInt16LE(value)
    return buffer
}

function u32(value) {
    const buffer = Buffer.alloc(4)
    buffer.writeUInt32LE(value >>> 0)
    return buffer
}

// entries: [{ name, data, method: 0 | 8, declaredSize?, shareWith? }]
// - declaredSize overrides the uncompressed size written in the central directory.
// - shareWith: name of an earlier entry whose local header and data this entry reuses
//   (several central records pointing at the same bytes).
export function buildZip(entries) {
    const locals = []
    const central = []
    const offsets = new Map()
    let offset = 0

    for (const entry of entries) {
        const name = Buffer.from(entry.name)
        const method = entry.method ?? 0
        const compressed = method === 8 ? Buffer.from(deflateSync(entry.data)) : entry.data
        const declared = entry.declaredSize ?? entry.data.length

        let localOffset
        if (entry.shareWith) {
            localOffset = offsets.get(entry.shareWith)
        } else {
            localOffset = offset
            const local = Buffer.concat([
                u32(0x04034b50),
                u16(20),
                u16(0),
                u16(method),
                u16(0),
                u16(0),
                u32(0),
                u32(compressed.length),
                u32(declared),
                u16(name.length),
                u16(0),
                name,
                compressed
            ])
            locals.push(local)
            offsets.set(entry.name, localOffset)
            offset += local.length
        }

        central.push(
            Buffer.concat([
                u32(0x02014b50),
                u16(20),
                u16(20),
                u16(0),
                u16(method),
                u16(0),
                u16(0),
                u32(0),
                u32(compressed.length),
                u32(declared),
                u16(name.length),
                u16(0),
                u16(0),
                u16(0),
                u16(0),
                u32(0),
                u32(localOffset),
                name
            ])
        )
    }

    const centralBuffer = Buffer.concat(central)
    const end = Buffer.concat([
        u32(0x06054b50),
        u16(0),
        u16(0),
        u16(central.length),
        u16(central.length),
        u32(centralBuffer.length),
        u32(offset),
        u16(0)
    ])

    return Buffer.concat([...locals, centralBuffer, end])
}
