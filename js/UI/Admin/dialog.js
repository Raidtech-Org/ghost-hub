// Small helpers shared by the administration dialogs.

// Modal dialog with a title; removed from the page when closed.
export function openDialog(titleText, className = "") {
    const dialog = document.createElement("dialog")
    dialog.className = `admin-service-dialog ${className}`.trim()

    const header = document.createElement("div")
    header.className = "admin-dialog-header"

    const title = document.createElement("h2")
    title.textContent = titleText

    const close = document.createElement("button")
    close.type = "button"
    close.className = "admin-dialog-close"
    close.title = "Fermer"
    close.setAttribute("aria-label", "Fermer")
    close.innerHTML = "<i>close</i>"
    close.addEventListener("click", () => dialog.close())

    header.append(title, close)

    const body = document.createElement("div")
    body.className = "admin-dialog-body"

    dialog.append(header, body)
    document.body.appendChild(dialog)
    dialog.addEventListener("close", () => dialog.remove(), { once: true })
    dialog.showModal()

    return { dialog, body }
}

export function element(tag, props = {}, children = []) {
    const node = document.createElement(tag)
    for (const [key, value] of Object.entries(props)) {
        if (value === undefined || value === null) continue
        if (key === "class") node.className = value
        else if (key === "text") node.textContent = value
        else if (key in node && typeof value !== "string") node[key] = value
        else node.setAttribute(key, value)
    }
    node.append(...children)
    return node
}

// Status line under a form: "error", "success" or plain progress text.
export function statusLine() {
    const line = element("p", { class: "admin-dialog-status", role: "status", "aria-live": "polite" })
    line.hidden = true
    return {
        node: line,
        show(message, kind = "") {
            line.textContent = message
            line.dataset.kind = kind
            line.hidden = false
        },
        clear() {
            line.hidden = true
            line.textContent = ""
        }
    }
}

// fetch wrapper: JSON answer, server error message thrown as an Error.
export async function api(url, options = {}) {
    let response
    try {
        response = await fetch(url, { credentials: "same-origin", ...options })
    } catch {
        throw new Error("Le serveur ne répond pas. Vérifiez votre connexion.")
    }

    const result = await response.json().catch(() => ({}))
    if (!response.ok) {
        throw new Error(result.error || `Erreur ${response.status}`)
    }
    return result
}

export function formatSize(bytes) {
    if (bytes < 1024) return `${bytes} o`
    if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} Ko`
    return `${(bytes / 1024 / 1024).toFixed(1).replace(".", ",")} Mo`
}
