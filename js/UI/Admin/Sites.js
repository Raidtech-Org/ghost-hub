// "Pages web" dialog: publish an HTML page or a static site (.zip)
// served by the Hub at /p/<address>/.

import { openDialog, element, statusLine, api, formatSize } from "./dialog"

const SLUG_PATTERN = "[a-z0-9](?:[a-z0-9\\-]{0,46}[a-z0-9])?"

// "Mon Portfolio 2026.zip" -> "mon-portfolio-2026"
function slugify(text) {
    return text
        .replace(/\.(zip|html?)$/i, "")
        .normalize("NFD")
        .replace(/[̀-ͯ]/g, "")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "")
        .slice(0, 48)
        .replace(/-+$/, "")
}

const dateFormat = new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium", timeStyle: "short" })

export default class Sites {
    constructor(app) {
        this.app = app
        this.maxUploadBytes = 50 * 1024 * 1024
    }

    open() {
        const { body } = openDialog("Pages web", "admin-sites-dialog")

        this.list = element("div", { class: "admin-sites-list", "aria-live": "polite" })
        body.append(
            element("p", {
                class: "admin-dialog-hint",
                text:
                    "Publiez une page HTML, ou un site statique dans une archive .zip contenant un index.html. " +
                    `Elle sera en ligne à l'adresse ${location.origin}/p/<adresse>/.`
            }),
            this.createForm(),
            element("h3", { text: "Pages publiées" }),
            this.list
        )

        this.load()
    }

    async load() {
        this.list.replaceChildren(element("p", { class: "admin-sites-empty", text: "Chargement des pages…" }))

        try {
            const { sites, maxUploadBytes } = await api("/api/sites")
            this.maxUploadBytes = maxUploadBytes
            this.render(sites)
        } catch (error) {
            const retry = element("button", { type: "button", class: "admin-button", text: "Réessayer" })
            retry.addEventListener("click", () => this.load())
            this.list.replaceChildren(
                element("p", { class: "admin-dialog-status", "data-kind": "error", text: error.message }),
                retry
            )
        }
    }

    render(sites) {
        if (sites.length === 0) {
            this.list.replaceChildren(
                element("p", {
                    class: "admin-sites-empty",
                    text: "Aucune page publiée pour l'instant. Utilisez le formulaire ci-dessus pour en ajouter une."
                })
            )
            return
        }

        sites.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
        this.list.replaceChildren(...sites.map(site => this.siteRow(site)))
    }

    checkFile(file) {
        if (!/\.(zip|html?)$/i.test(file.name)) {
            throw new Error("Choisissez un fichier .html ou une archive .zip.")
        }
        if (file.size > this.maxUploadBytes) {
            throw new Error(`Fichier trop lourd : ${formatSize(this.maxUploadBytes)} au maximum.`)
        }
    }

    createForm() {
        const file = element("input", {
            type: "file",
            name: "file",
            accept: ".html,.htm,.zip",
            required: true
        })
        const slug = element("input", {
            name: "slug",
            required: true,
            pattern: SLUG_PATTERN,
            maxLength: 48,
            placeholder: "mon-site",
            autocomplete: "off",
            spellcheck: "false"
        })
        const title = element("input", { name: "title", maxLength: 100, placeholder: "Facultatif" })
        const status = statusLine()
        const publish = element("button", { type: "submit", text: "Publier" })

        // Suggest an address from the file name until the user types one.
        let slugEdited = false
        slug.addEventListener("input", () => {
            slugEdited = true
            slug.value = slug.value.toLowerCase()
        })
        file.addEventListener("change", () => {
            if (!slugEdited && file.files[0]) slug.value = slugify(file.files[0].name)
        })

        const form = element("form", { class: "admin-sites-form" }, [
            element("label", { text: "Fichier (.html ou .zip)" }, [file]),
            element("label", { text: "Adresse" }, [
                element("span", { class: "admin-slug-field" }, [element("span", { text: "/p/" }), slug])
            ]),
            element("label", { text: "Titre" }, [title]),
            status.node,
            element("div", { class: "admin-dialog-actions" }, [publish])
        ])

        slug.title = "Lettres minuscules, chiffres et tirets"

        form.addEventListener("submit", async event => {
            event.preventDefault()
            const upload = file.files[0]

            try {
                this.checkFile(upload)
            } catch (error) {
                status.show(error.message, "error")
                return
            }

            publish.disabled = true
            status.show("Publication en cours…")

            try {
                const query = new URLSearchParams({ slug: slug.value, title: title.value })
                const { site } = await api(`/api/sites?${query}`, {
                    method: "POST",
                    headers: { "Content-Type": "application/octet-stream" },
                    body: upload
                })
                form.reset()
                slugEdited = false
                status.show(`Page en ligne : ${location.origin}${site.url}`, "success")
                await this.load()
            } catch (error) {
                status.show(error.message, "error")
            } finally {
                publish.disabled = false
            }
        })

        return form
    }

    siteRow(site) {
        const status = statusLine()
        const own = site.owner?.sub === this.app.admin.user?.sub

        const meta = [
            `${site.files} fichier${site.files > 1 ? "s" : ""}`,
            formatSize(site.size),
            `mise à jour le ${dateFormat.format(new Date(site.updatedAt))}`
        ]
        if (!own) meta.unshift(`par ${site.owner?.name || "?"}`)

        const input = element("input", { type: "file", accept: ".html,.htm,.zip", class: "admin-file-input" })
        const replace = element("label", { class: "admin-button", text: "Remplacer" }, [input])
        const remove = element("button", { type: "button", class: "admin-button danger", text: "Supprimer" })
        const buttons = element("div", { class: "admin-branding-buttons" }, [replace])

        input.addEventListener("change", async () => {
            const upload = input.files[0]
            input.value = ""
            if (!upload) return

            try {
                this.checkFile(upload)
                status.show("Envoi…")
                await api(`/api/sites/${encodeURIComponent(site.slug)}`, {
                    method: "PUT",
                    headers: { "Content-Type": "application/octet-stream" },
                    body: upload
                })
                await this.load()
            } catch (error) {
                status.show(error.message, "error")
            }
        })

        remove.addEventListener("click", async () => {
            if (!confirm(`Supprimer définitivement la page "${site.title}" et tous ses fichiers ?`)) return
            remove.disabled = true
            try {
                await api(`/api/sites/${encodeURIComponent(site.slug)}`, { method: "DELETE" })
                await this.load()
            } catch (error) {
                status.show(error.message, "error")
                remove.disabled = false
            }
        })

        // Administrators can list the page among the Hub's services.
        if (this.app.admin.isAdmin) {
            const listed = this.app.config.getServices().some(service => service.href === site.url)
            const add = element("button", {
                type: "button",
                class: "admin-button subtle",
                text: listed ? "Dans les services" : "Ajouter aux services",
                disabled: listed
            })
            add.addEventListener("click", async () => {
                add.disabled = true
                const saved = await this.app.admin.saveService(
                    {
                        name: site.title,
                        desc: "Page hébergée sur le Hub",
                        href: site.url,
                        icon: this.app.config.config.ui.icon || "/img/icon.svg"
                    },
                    null
                )
                add.textContent = saved ? "Dans les services" : "Ajouter aux services"
                add.disabled = saved
            })
            buttons.append(add)
        }

        buttons.append(remove)

        return element("article", { class: "admin-site" }, [
            element("div", { class: "admin-branding-info" }, [
                element("strong", { text: site.title }),
                element("a", { href: site.url, target: "_blank", rel: "noopener", text: `/p/${site.slug}/` }),
                element("span", { text: meta.join(" · ") }),
                status.node
            ]),
            buttons
        ])
    }
}
