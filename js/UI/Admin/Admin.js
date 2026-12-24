import { showPage } from "../../Utils/DOMUtils"
import Branding from "./Branding"
import Sites from "./Sites"

export default class Admin {
    constructor(app) {
        this.app = app
        this.user = null
        this.isAdmin = false
        this.editMode = false
        this.branding = new Branding(app)
        this.sites = new Sites(app)
    }

    // Hosting pages: every signed-in user, or administrators only (SITES_ACCESS).
    get canHostSites() {
        if (!this.user) return false
        return this.isAdmin || this.app.features.sitesAccess === "users"
    }

    async init() {
        try {
            const response = await fetch("/api/auth/me", {
                credentials: "same-origin"
            })

            if (!response.ok) return

            const data = await response.json()

            this.user = data.user || null
            this.isAdmin = data.authenticated === true && data.isAdmin === true

            this.updateProfileButton()

            if (this.isAdmin) {
                // Reload the services from the API to get their ids
                // before any change.
                await this.refreshServices()
                this.addServicesEditButton()
            }
        } catch (error) {
            console.error("Admin initialization failed:", error)
        }
    }

    addServicesEditButton() {
        const back = document.querySelector('.page[p="services"] .back')

        if (!back || document.querySelector("#admin-edit-toggle")) return

        const button = document.createElement("button")
        button.id = "admin-edit-toggle"
        button.className = "admin-edit-button"
        button.type = "button"
        button.title = "Activer le mode édition"
        button.setAttribute("aria-label", "Activer le mode édition")
        button.innerHTML = '<i class="admin-edit-icon">edit</i>'

        button.addEventListener("click", event => {
            event.preventDefault()
            event.stopPropagation()

            this.editMode = !this.editMode

            const icon = button.querySelector(".admin-edit-icon")
            icon.textContent = this.editMode ? "close" : "edit"

            button.title = this.editMode ? "Quitter le mode édition" : "Activer le mode édition"

            button.setAttribute("aria-label", button.title)

            document.body.classList.toggle("admin-edit-mode", this.editMode)

            this.app.drawer.importApps()
            this.updateAddButton()
        })

        back.appendChild(button)
    }

    updateAddButton() {
        let button = document.querySelector("#admin-add-service")

        if (!this.editMode) {
            button?.remove()
            return
        }

        if (button) return

        const applist = document.querySelector("#app-list")
        if (!applist) return

        button = document.createElement("button")
        button.id = "admin-add-service"
        button.type = "button"
        button.textContent = "+ Ajouter un service"

        button.addEventListener("click", () => this.editService())

        applist.insertAdjacentElement("afterend", button)
    }

    async saveServiceOrder(order) {
        if (!this.isAdmin || !this.editMode) return false

        try {
            const response = await fetch("/api/services/reorder", {
                method: "PUT",
                credentials: "same-origin",
                headers: {
                    "Content-Type": "application/json"
                },
                body: JSON.stringify({ order })
            })

            const result = await response.json()

            if (!response.ok) {
                throw new Error(result.error || "Impossible de réorganiser les services")
            }

            await this.refreshServices()
            return true
        } catch (error) {
            console.error("Service reorder failed:", error)
            alert(error.message || "Impossible de sauvegarder le nouvel ordre.")
            await this.refreshServices()
            return false
        }
    }

    async refreshServices() {
        try {
            const response = await fetch("/api/services", {
                credentials: "same-origin"
            })

            if (!response.ok) {
                throw new Error("Impossible de récupérer les services")
            }

            const services = await response.json()

            this.app.config.config.services = services

            this.app.drawer.importApps()

            this.updateAddButton()

            this.app.more.overview.initPrivacyBoxes()

            return true
        } catch (error) {
            console.error("Service refresh failed:", error)
            alert("Impossible d'actualiser les services.")
            return false
        }
    }

    findService(id) {
        return this.app.config.getServices().find(service => service.id === id)
    }

    async saveService(service, id = null) {
        try {
            const isNew = id === null

            const response = await fetch(
                isNew ? "/api/services" : `/api/services/${encodeURIComponent(id)}`,
                {
                    method: isNew ? "POST" : "PUT",
                    credentials: "same-origin",
                    headers: {
                        "Content-Type": "application/json"
                    },
                    body: JSON.stringify(service)
                }
            )

            const result = await response.json()

            if (!response.ok) {
                throw new Error(result.error || "Erreur de sauvegarde")
            }

            await this.refreshServices()

            return true
        } catch (error) {
            console.error("Service save failed:", error)
            alert(error.message || "Impossible de sauvegarder le service.")
            return false
        }
    }

    async editService(id = null) {
        if (!this.isAdmin || !this.editMode) return

        const service = id === null ? { name: "", desc: "", href: "", icon: "" } : this.findService(id)

        if (!service) return

        const dialog = document.createElement("dialog")
        dialog.className = "admin-service-dialog"

        const title = document.createElement("h2")
        title.textContent = id === null ? "Ajouter un service" : "Modifier le service"

        const form = document.createElement("form")
        form.method = "dialog"

        const fields = [
            { name: "name", label: "Nom", value: service.name, required: true },
            { name: "desc", label: "Description", value: service.desc, required: true },
            { name: "href", label: "Adresse URL", value: service.href, required: true },
            { name: "icon", label: "URL de l'icône", value: service.icon, required: true }
        ]

        for (const field of fields) {
            const label = document.createElement("label")
            label.textContent = field.label

            const input = document.createElement("input")
            input.name = field.name
            input.value = field.value || ""
            input.required = field.required
            input.type = field.name === "href" || field.name === "icon" ? "url" : "text"

            label.appendChild(input)
            form.appendChild(label)
        }

        const actions = document.createElement("div")
        actions.className = "admin-dialog-actions"

        const cancel = document.createElement("button")
        cancel.type = "button"
        cancel.textContent = "Annuler"
        cancel.addEventListener("click", () => dialog.close())

        const save = document.createElement("button")
        save.type = "submit"
        save.textContent = "Enregistrer"

        actions.append(cancel, save)
        form.appendChild(actions)

        form.addEventListener("submit", async event => {
            event.preventDefault()

            const data = Object.fromEntries(new FormData(form))

            save.disabled = true
            save.textContent = "Enregistrement..."

            const success = await this.saveService(data, id)

            if (success) {
                dialog.close()
            } else {
                save.disabled = false
                save.textContent = "Enregistrer"
            }
        })

        dialog.append(title, form)
        document.body.appendChild(dialog)

        dialog.addEventListener("close", () => dialog.remove(), { once: true })

        dialog.showModal()
    }

    async deleteService(id) {
        if (!this.isAdmin || !this.editMode) return

        const service = this.findService(id)
        if (!service) return

        if (!confirm(`Voulez-vous vraiment supprimer "${service.name}" ?`)) {
            return
        }

        try {
            const response = await fetch(`/api/services/${encodeURIComponent(id)}`, {
                method: "DELETE",
                credentials: "same-origin"
            })

            const result = await response.json()

            if (!response.ok) {
                throw new Error(result.error || "Erreur de suppression")
            }

            await this.refreshServices()
        } catch (error) {
            console.error("Service deletion failed:", error)
            alert(error.message || "Impossible de supprimer le service.")
        }
    }

    updateProfileButton() {
        const button = document.querySelector("#profile-button")
        if (!button) return

        const icon = button.querySelector("i")
        if (!icon) return

        icon.textContent = this.isAdmin ? "admin_panel_settings" : "person"
        button.title = this.isAdmin
            ? "Profil administrateur"
            : this.user
              ? "Profil utilisateur"
              : this.app.features.setupRequired
                ? "Créer le compte administrateur"
                : "Connexion administrateur"

        button.setAttribute("aria-label", button.title)

        button.onclick = () => {
            if (!this.user) {
                if (this.app.features.auth === "local") {
                    this.showLocalLogin()
                } else {
                    window.location.href = "/auth/login"
                }
                return
            }

            this.toggleProfileMenu()
        }
    }

    // Local account: first-run setup form, or login form.
    showLocalLogin() {
        const setup = this.app.features.setupRequired === true

        const dialog = document.createElement("dialog")
        dialog.className = "admin-service-dialog"

        const title = document.createElement("h2")
        title.textContent = setup ? "Créer le compte administrateur" : "Connexion administrateur"

        const form = document.createElement("form")
        form.method = "dialog"

        if (setup) {
            const hint = document.createElement("p")
            hint.className = "admin-dialog-hint"
            hint.textContent =
                "Le code d'installation s'affiche dans les logs du conteneur au démarrage du Hub."
            form.appendChild(hint)
        }

        const fields = [
            ...(setup ? [{ name: "code", label: "Code d'installation", autocomplete: "off" }] : []),
            { name: "username", label: "Nom d'utilisateur", autocomplete: "username" },
            {
                name: "password",
                label: "Mot de passe",
                type: "password",
                autocomplete: setup ? "new-password" : "current-password",
                minLength: setup ? 10 : undefined
            },
            ...(setup
                ? [
                      {
                          name: "confirm",
                          label: "Confirmer le mot de passe",
                          type: "password",
                          autocomplete: "new-password"
                      }
                  ]
                : [])
        ]

        for (const field of fields) {
            const label = document.createElement("label")
            label.textContent = field.label

            const input = document.createElement("input")
            input.name = field.name
            input.type = field.type || "text"
            input.required = true
            input.autocomplete = field.autocomplete
            if (field.minLength) input.minLength = field.minLength

            label.appendChild(input)
            form.appendChild(label)
        }

        const error = document.createElement("p")
        error.className = "admin-dialog-error"
        error.setAttribute("role", "alert")
        error.hidden = true
        form.appendChild(error)

        const actions = document.createElement("div")
        actions.className = "admin-dialog-actions"

        const cancel = document.createElement("button")
        cancel.type = "button"
        cancel.textContent = "Annuler"
        cancel.addEventListener("click", () => dialog.close())

        const submitLabel = setup ? "Créer le compte" : "Se connecter"
        const submit = document.createElement("button")
        submit.type = "submit"
        submit.textContent = submitLabel

        actions.append(cancel, submit)
        form.appendChild(actions)

        const showError = message => {
            error.textContent = message
            error.hidden = false
        }

        form.addEventListener("submit", async event => {
            event.preventDefault()
            error.hidden = true

            const data = Object.fromEntries(new FormData(form))

            if (setup && data.password !== data.confirm) {
                showError("Les deux mots de passe ne correspondent pas.")
                return
            }

            submit.disabled = true
            submit.textContent = setup ? "Création..." : "Connexion..."

            try {
                const response = await fetch(setup ? "/api/auth/setup" : "/api/auth/login", {
                    method: "POST",
                    credentials: "same-origin",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                        code: data.code,
                        username: data.username,
                        password: data.password
                    })
                })

                const result = await response.json().catch(() => ({}))

                if (!response.ok) {
                    throw new Error(result.error || "Connexion impossible.")
                }

                window.location.reload()
            } catch (requestError) {
                showError(requestError.message || "Connexion impossible. Réessayez.")
                submit.disabled = false
                submit.textContent = submitLabel
            }
        })

        dialog.append(title, form)
        document.body.appendChild(dialog)

        dialog.addEventListener("close", () => dialog.remove(), { once: true })

        dialog.showModal()
    }

    toggleProfileMenu() {
        const existing = document.querySelector("#profile-menu")

        if (existing) {
            existing.remove()
            return
        }

        const menu = document.createElement("div")
        menu.id = "profile-menu"

        const status = document.createElement("div")
        status.className = "profile-menu-status"
        status.textContent = this.isAdmin ? "Administrateur" : "Utilisateur"

        menu.appendChild(status)

        const addEntry = (icon, text, action) => {
            const button = document.createElement("button")
            button.type = "button"
            button.innerHTML = `<i aria-hidden="true">${icon}</i>`
            button.append(text)
            button.addEventListener("click", () => {
                menu.remove()
                action()
            })
            menu.appendChild(button)
        }

        if (this.isAdmin) {
            addEntry("apps", "Gestion des services", () => showPage("services"))
            addEntry("palette", "Personnaliser le Hub", () => this.branding.open())
        }

        if (this.canHostSites) {
            addEntry("web", this.isAdmin ? "Pages web" : "Mes pages web", () => this.sites.open())
        }

        addEntry("logout", "Se déconnecter", () => {
            fetch("/auth/logout", { method: "POST", credentials: "same-origin" })
                .catch(error => console.error("Logout failed:", error))
                .finally(() => window.location.reload())
        })

        document.body.appendChild(menu)

        const closeMenu = event => {
            if (
                !menu.contains(event.target) &&
                !document.querySelector("#profile-button")?.contains(event.target)
            ) {
                menu.remove()
                document.removeEventListener("click", closeMenu)
            }
        }

        setTimeout(() => document.addEventListener("click", closeMenu), 0)
    }
}
