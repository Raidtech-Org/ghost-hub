// "Personnaliser le Hub" dialog: title, subtitle, logo, favicon, wallpapers.
// Every change is saved at once and applied to the open page.

import { openDialog, element, statusLine, api } from "./dialog"

const IMAGES = [
    { asset: "logo", key: "icon", label: "Logo central", hint: "Carré de préférence, 512 px ou plus." },
    {
        asset: "favicon",
        key: "favicon",
        label: "Favicon",
        hint: "Icône de l'onglet : carrée, 64 px ou plus."
    },
    { asset: "wallpaper", key: "wallpaper", label: "Fond d'écran clair", hint: "Utilisé en thème clair." },
    {
        asset: "wallpaper_dark",
        key: "wallpaper_dark",
        label: "Fond d'écran sombre",
        hint: "Utilisé en thème sombre."
    }
]

const ACCEPT = "image/png,image/jpeg,image/webp,image/gif,image/avif,image/svg+xml,image/x-icon,.ico,.svg"

export default class Branding {
    constructor(app) {
        this.app = app
    }

    get ui() {
        return this.app.config.config.ui
    }

    // Apply a ui value to the open page without reloading it.
    apply(key, value) {
        this.ui[key] = value

        if (key === "name") {
            document.querySelector(".appname").innerText = value
            document.title = value
        } else if (key === "desc") {
            document.querySelector(".appdesc").innerText = value
        } else if (key === "icon") {
            document.querySelector(".appicon").src = value
            if (!this.ui.favicon) this.setFavicon(value)
        } else if (key === "favicon") {
            this.setFavicon(value)
        } else if (key === "wallpaper") {
            document.querySelector("#background .wallpaper-light").src = value
        } else if (key === "wallpaper_dark") {
            document.querySelector("#background .wallpaper-dark").src = value
        }
    }

    setFavicon(value) {
        document.querySelector("#favicon").href = value
        document.querySelector("#apple-touch-icon").href = value
    }

    open() {
        const { body } = openDialog("Personnaliser le Hub", "admin-branding-dialog")
        body.append(this.textsForm(), ...IMAGES.map(image => this.imageRow(image)))
    }

    textsForm() {
        const name = element("input", {
            name: "name",
            required: true,
            maxLength: 80,
            value: this.ui.name || ""
        })
        const desc = element("input", { name: "desc", maxLength: 200, value: this.ui.desc || "" })
        const status = statusLine()
        const save = element("button", { type: "submit", text: "Enregistrer les textes" })

        const form = element("form", { class: "admin-branding-texts" }, [
            element("label", { text: "Titre" }, [name]),
            element("label", { text: "Sous-titre" }, [desc]),
            status.node,
            element("div", { class: "admin-dialog-actions" }, [save])
        ])

        form.addEventListener("submit", async event => {
            event.preventDefault()
            save.disabled = true
            status.show("Enregistrement…")

            try {
                const { ui } = await api("/api/branding", {
                    method: "PUT",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ name: name.value, desc: desc.value })
                })
                this.apply("name", ui.name)
                this.apply("desc", ui.desc)
                status.show("Textes enregistrés.", "success")
            } catch (error) {
                status.show(error.message, "error")
            } finally {
                save.disabled = false
            }
        })

        return form
    }

    imageRow({ asset, key, label, hint }) {
        const isWallpaper = asset.startsWith("wallpaper")
        const preview = element("img", {
            class: `admin-branding-preview${isWallpaper ? " wide" : ""}`,
            alt: "",
            width: isWallpaper ? 96 : 56,
            height: 56,
            src: this.ui[key] || (key === "favicon" ? this.ui.icon : "")
        })

        const status = statusLine()
        const input = element("input", { type: "file", accept: ACCEPT, class: "admin-file-input" })
        const pick = element("label", { class: "admin-button", text: "Remplacer" }, [input])
        const reset = element("button", { type: "button", class: "admin-button subtle", text: "Par défaut" })

        const update = (url, message) => {
            preview.src = url
            this.apply(key, url)
            status.show(message, "success")
        }

        input.addEventListener("change", async () => {
            const file = input.files[0]
            input.value = ""
            if (!file) return

            if (file.size > 15 * 1024 * 1024) {
                status.show("Image trop lourde : 15 Mo au maximum.", "error")
                return
            }

            status.show(`Envoi de ${file.name}…`)
            try {
                const { url } = await api(`/api/branding/${asset}`, {
                    method: "PUT",
                    headers: { "Content-Type": "application/octet-stream" },
                    body: file
                })
                update(url, "Image remplacée.")
            } catch (error) {
                status.show(error.message, "error")
            }
        })

        reset.addEventListener("click", async () => {
            reset.disabled = true
            try {
                const { url } = await api(`/api/branding/${asset}`, { method: "DELETE" })
                update(url, "Image par défaut rétablie.")
            } catch (error) {
                status.show(error.message, "error")
            } finally {
                reset.disabled = false
            }
        })

        return element("section", { class: "admin-branding-image" }, [
            preview,
            element("div", { class: "admin-branding-info" }, [
                element("strong", { text: label }),
                element("span", { text: hint }),
                status.node
            ]),
            element("div", { class: "admin-branding-buttons" }, [pick, reset])
        ])
    }
}
