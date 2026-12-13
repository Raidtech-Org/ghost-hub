// Recognize an uploaded image from its first bytes, never from its name
// or the Content-Type sent by the browser.

const startsWith = (buffer, bytes, offset = 0) =>
    bytes.every((byte, index) => buffer[offset + index] === byte)

const ascii = text => [...text].map(char => char.charCodeAt(0))

function looksLikeSvg(buffer) {
    // Skip a UTF-8 BOM and leading whitespace, then expect XML or <svg.
    const head = buffer
        .subarray(0, 4096)
        .toString("utf8")
        .replace(/^\uFEFF/, "")
        .trimStart()
    if (!head.startsWith("<?xml") && !head.startsWith("<svg") && !head.startsWith("<!--")) return false
    return /<svg[\s>]/i.test(buffer.toString("utf8"))
}

// Returns the file extension to store the image under, or null.
export function detectImageType(buffer) {
    if (!buffer || buffer.length < 4) return null

    if (startsWith(buffer, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return "png"
    if (startsWith(buffer, [0xff, 0xd8, 0xff])) return "jpg"
    if (startsWith(buffer, ascii("GIF87a")) || startsWith(buffer, ascii("GIF89a"))) return "gif"
    if (startsWith(buffer, ascii("RIFF")) && startsWith(buffer, ascii("WEBP"), 8)) return "webp"
    if (startsWith(buffer, [0x00, 0x00, 0x01, 0x00])) return "ico"
    // AVIF: ISO BMFF "ftyp" box with an avif/avis brand
    if (startsWith(buffer, ascii("ftyp"), 4) && /^avi[fs]$/.test(buffer.subarray(8, 12).toString("latin1"))) {
        return "avif"
    }
    if (looksLikeSvg(buffer)) return "svg"

    return null
}
