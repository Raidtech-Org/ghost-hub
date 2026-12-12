const ALLOWED_TAGS = new Set([
        "P", "BR", "STRONG", "B", "EM", "I",
        "UL", "OL", "LI", "A", "H2", "H3",
        "BLOCKQUOTE", "CODE", "PRE", "HR", "IMG"
])

const DEFAULT_ROADMAP_ORIGIN = "https://roadmap.raidtech.xyz"
const ROADMAP_RELEASE_STATE_KEY = "raidtech.roadmap.release-state"
const ROADMAP_RELEASE_PENDING_KEY = "raidtech.roadmap.release-pending"

export default class Roadmap {
        constructor() {
                this.events = []
                this.filter = "Released"
                // Origine des images autorisées ; remplacée par celle renvoyée par /api/roadmap
                this.roadmapOrigin = DEFAULT_ROADMAP_ORIGIN
                this.container = document.querySelector("#roadmap-events")
                this.refreshButton = document.querySelector("#roadmap-refresh")
                this.filters = document.querySelector("#roadmap-filters")
                this.init()
        }

        init() {
                if (!this.container) return

                this.refreshButton?.addEventListener("click", () => {
                        const icon = this.refreshButton.querySelector("i")

                        if (icon) {
                                this.refreshButton.classList.remove("clicked")
                                void icon.offsetWidth
                                this.refreshButton.classList.add("clicked")
                        }

                        this.load(true)
                })

                this.filters?.querySelectorAll("button").forEach(button => {
                        button.addEventListener("click", () => {
                                this.filter = button.dataset.status
                                this.filters.querySelectorAll("button").forEach(item => {
                                        item.classList.toggle("active", item === button)
                                })
                                this.render()
                        })
                })

                this.load()

                this.notificationTimer = setInterval(() => {
                        this.checkReleaseUpdates()
                }, 60_000)
        }

        async checkReleaseUpdates() {
                try {
                        const response = await fetch("/api/roadmap", {
                                method: "GET",
                                headers: { Accept: "application/json" },
                                credentials: "same-origin",
                                cache: "no-store"
                        })

                        if (!response.ok) return

                        const data = await response.json()
                        if (!Array.isArray(data.events)) return

                        const events = data.events.filter(event =>
                                event && event.is_public !== false &&
                                typeof event.title === "string"
                        )

                        this.updateReleaseNotifications(events)

                        if (document.querySelector('.page.current')?.getAttribute("p") === "roadmap") {
                                this.events = events
                                this.updateStats()
                                this.render()
                        }
                } catch (error) {
                        console.warn("Raidtech Roadmap notifications:", error)
                }
        }

        updateReleaseNotifications(events) {
                const current = Object.fromEntries(
                        events
                                .filter(event => event.id != null)
                                .map(event => [String(event.id), event.status])
                )

                let previous = localStorage.getItem(ROADMAP_RELEASE_STATE_KEY)

                if (previous === null) {
                        localStorage.setItem(ROADMAP_RELEASE_STATE_KEY, JSON.stringify(current))
                        return
                }

                try {
                        previous = JSON.parse(previous)
                } catch {
                        previous = {}
                }

                let pending = []

                try {
                        pending = JSON.parse(
                                localStorage.getItem(ROADMAP_RELEASE_PENDING_KEY) || "[]"
                        )
                } catch {
                        pending = []
                }

                const notifications = new Set(pending)

                for (const [id, status] of Object.entries(current)) {
                        if (status === "Released" && previous[id] !== "Released") {
                                notifications.add(id)
                        }
                }

                localStorage.setItem(ROADMAP_RELEASE_STATE_KEY, JSON.stringify(current))
                localStorage.setItem(ROADMAP_RELEASE_PENDING_KEY, JSON.stringify([...notifications]))

                document.querySelector('[t="roadmap"]')?.classList.toggle(
                        "has-notification",
                        notifications.size > 0
                )
        }

        async load(force = false) {
                this.container.innerHTML = '<div class="roadmap-message">Chargement de la Roadmap...</div>'
                this.refreshButton?.classList.add("loading")

                try {
                        const response = await fetch("/api/roadmap", {
                                method: "GET",
                                headers: { Accept: "application/json" },
                                credentials: "same-origin",
                                cache: force ? "no-store" : "default"
                        })

                        const data = await response.json()

                        if (!response.ok && !Array.isArray(data.events)) {
                                throw new Error(data.error || `Erreur HTTP ${response.status}`)
                        }

                        if (!Array.isArray(data.events)) {
                                throw new Error("Réponse Roadmap invalide")
                        }

                        if (typeof data.origin === "string") {
                                this.roadmapOrigin = data.origin
                        }

                        this.events = data.events.filter(event =>
                                event && event.is_public !== false &&
                                typeof event.title === "string"
                        )

                        this.updateReleaseNotifications(this.events)
                        this.updateStats()
                        this.updateTimestamp(data.updatedAt, data.stale)
                        this.render()
                } catch (error) {
                        console.error("Raidtech Roadmap:", error)
                        this.container.innerHTML = ""

                        const message = document.createElement("div")
                        message.className = "roadmap-message roadmap-error"
                        message.textContent = "Impossible de charger la Roadmap. Vérifiez votre connexion et réessayez."

                        const retry = document.createElement("button")
                        retry.type = "button"
                        retry.className = "roadmap-retry"
                        retry.textContent = "Réessayer"
                        retry.addEventListener("click", () => this.load(true))

                        message.appendChild(document.createElement("br"))
                        message.appendChild(retry)
                        this.container.appendChild(message)
                } finally {
                        this.refreshButton?.classList.remove("loading")
                }
        }

        updateStats() {
                const counts = {
                        Released: 0,
                        "Feedback Status": 0,
                        Upcoming: 0
                }

                this.events.forEach(event => {
                        if (Object.hasOwn(counts, event.status)) {
                                counts[event.status]++
                        }
                })

                document.querySelector("#roadmap-count-released").textContent = counts.Released
                document.querySelector("#roadmap-count-feedback").textContent = counts["Feedback Status"]
                document.querySelector("#roadmap-count-upcoming").textContent = counts.Upcoming
        }

        updateTimestamp(timestamp, stale) {
                const target = document.querySelector("#roadmap-updated")
                if (!target) return

                if (!timestamp) {
                        target.textContent = stale ? "Données potentiellement anciennes" : ""
                        return
                }

                const date = new Date(timestamp)
                if (Number.isNaN(date.getTime())) {
                        target.textContent = ""
                        return
                }

                target.textContent = `Données mises en cache le ${date.toLocaleString("fr-FR")}${stale ? " · Données précédentes" : ""}`
        }

        render() {
                this.container.innerHTML = ""

                let events = [...this.events]

                if (this.filter !== "all") {
                        events = events.filter(event => event.status === this.filter)
                }

                events.sort((a, b) => {
                        const dateA = Date.parse(a.date || a.updated_at || a.created_at || "") || 0
                        const dateB = Date.parse(b.date || b.updated_at || b.created_at || "") || 0
                        return dateB - dateA
                })

                if (!events.length) {
                        const empty = document.createElement("div")
                        empty.className = "roadmap-message"
                        empty.textContent = this.events.length
                                ? "Aucun événement dans cette catégorie."
                                : "Aucun événement public pour le moment."
                        this.container.appendChild(empty)
                        return
                }

                events.forEach(event => this.container.appendChild(this.createCard(event)))
        }

        isNewRelease(event) {
                if (event.status !== "Released" || event.id == null) return false

                try {
                        const pending = JSON.parse(
                                localStorage.getItem(ROADMAP_RELEASE_PENDING_KEY) || "[]"
                        )
                        return pending.includes(String(event.id))
                } catch {
                        return false
                }
        }

        createCard(event) {
                const card = document.createElement("article")
                card.className = "roadmap-card"
                card.tabIndex = 0
                card.setAttribute("role", "button")
                card.setAttribute("aria-label", `Voir les détails : ${event.title}`)

                card.addEventListener("click", (e) => {
                        if (e.target.closest("a")) return
                        this.openDetails(event)
                })

                card.addEventListener("keydown", (e) => {
                        if (e.target !== card) return
                        if (e.key === "Enter" || e.key === " ") {
                                e.preventDefault()
                                this.openDetails(event)
                        }
                })

                const top = document.createElement("div")
                top.className = "roadmap-card-top"

                const status = document.createElement("span")
                status.className = `roadmap-status ${this.statusClass(event.status)}`
                status.textContent = event.status || "Statut inconnu"
                top.appendChild(status)

                if (this.isNewRelease(event)) {
                        const badge = document.createElement("span")
                        badge.className = "roadmap-new-badge"
                        badge.textContent = "NEW"
                        top.appendChild(badge)
                }

                const dateValue = event.date || event.updated_at || event.created_at
                if (dateValue) {
                        const date = new Date(dateValue)
                        if (!Number.isNaN(date.getTime())) {
                                const dateElement = document.createElement("time")
                                dateElement.className = "roadmap-date"
                                dateElement.dateTime = date.toISOString()
                                dateElement.textContent = date.toLocaleDateString("fr-FR", {
                                        day: "numeric",
                                        month: "short",
                                        year: "numeric"
                                })
                                top.appendChild(dateElement)
                        }
                }

                const title = document.createElement("h2")
                title.className = "roadmap-card-title"
                title.textContent = event.title

                card.appendChild(top)
                card.appendChild(title)

                if (Array.isArray(event.tags) && event.tags.length) {
                        const tags = document.createElement("div")
                        tags.className = "roadmap-tags"

                        event.tags.forEach(tag => {
                                if (!tag || typeof tag.name !== "string") return

                                const element = document.createElement("span")
                                element.className = "roadmap-tag"
                                element.textContent = tag.name

                                if (typeof tag.color === "string" && /^#[0-9a-fA-F]{3,8}$/.test(tag.color)) {
                                        element.style.borderColor = tag.color
                                }

                                tags.appendChild(element)
                        })

                        if (tags.childElementCount) card.appendChild(tags)
                }

                if (typeof event.content === "string" && event.content.trim()) {
                        const content = document.createElement("div")
                        content.className = "roadmap-card-content"
                        content.appendChild(this.sanitizeHTML(event.content))
                        card.appendChild(content)
                }

                const footer = document.createElement("div")
                footer.className = "roadmap-card-footer"

                if (Number.isFinite(Number(event.votes)) && event.votes !== null) {
                        const votes = document.createElement("span")
                        votes.textContent = `▲ ${Number(event.votes)} vote(s)`
                        footer.appendChild(votes)
                }

                if (footer.childElementCount) card.appendChild(footer)

                return card
        }

        openDetails(event) {
                const dialog = document.createElement("dialog")
                dialog.className = "roadmap-detail-dialog"
                const panel = document.createElement("div")
                panel.className = "roadmap-detail-panel"
                const header = document.createElement("div")
                header.className = "roadmap-detail-header"
                const heading = document.createElement("div")
                heading.className = "roadmap-detail-heading"

                const status = document.createElement("span")
                status.className = `roadmap-status ${this.statusClass(event.status)}`
                status.textContent = event.status || "Statut inconnu"
                const title = document.createElement("h2")
                title.textContent = event.title
                heading.append(status, title)

                const close = document.createElement("button")
                close.type = "button"
                close.className = "roadmap-refresh roadmap-detail-close"
                const closeIcon = document.createElement("i")
                closeIcon.textContent = "close"
                close.appendChild(closeIcon)
                close.setAttribute("aria-label", "Fermer")
                const closeDialog = () => {
                        if (dialog.classList.contains("closing")) return
                        dialog.classList.add("closing")
                        close.disabled = true
                }
                close.addEventListener("click", closeDialog)
                dialog.addEventListener("cancel", e => {
                        e.preventDefault()
                        closeDialog()
                })
                header.append(heading, close)

                const body = document.createElement("div")
                body.className = "roadmap-detail-body"

                if (Array.isArray(event.tags) && event.tags.length) {
                        const tags = document.createElement("div")
                        tags.className = "roadmap-tags"
                        event.tags.forEach(tag => {
                                if (!tag || typeof tag.name !== "string") return
                                const element = document.createElement("span")
                                element.className = "roadmap-tag"
                                element.textContent = tag.name
                                if (typeof tag.color === "string" && /^#[0-9a-fA-F]{3,8}$/.test(tag.color)) {
                                        element.style.borderColor = tag.color
                                }
                                tags.appendChild(element)
                        })
                        if (tags.childElementCount) body.appendChild(tags)
                }

                if (typeof event.content === "string" && event.content.trim()) {
                        const content = document.createElement("div")
                        content.className = "roadmap-card-content roadmap-detail-content"
                        content.appendChild(this.sanitizeHTML(event.content))
                        body.appendChild(content)
                }

                const metadata = document.createElement("div")
                metadata.className = "roadmap-detail-metadata"
                const addDate = (label, value) => {
                        if (!value) return

                        const dateOnly = /^\d{4}-\d{2}-\d{2}$/.test(value)
                        const date = new Date(
                                dateOnly ? `${value}T00:00:00` : value
                        )

                        if (Number.isNaN(date.getTime())) return

                        const item = document.createElement("div")
                        item.className = "roadmap-detail-meta-item"

                        const name = document.createElement("span")
                        name.textContent = label

                        const dateText = document.createElement("strong")
                        const options = {
                                day: "numeric",
                                month: "long",
                                year: "numeric"
                        }

                        if (!dateOnly) {
                                options.hour = "2-digit"
                                options.minute = "2-digit"
                        }

                        dateText.textContent = date.toLocaleString("fr-FR", options)

                        item.append(name, dateText)
                        metadata.appendChild(item)
                }
                addDate("Date de publication", event.date || event.created_at)
                addDate("Dernière modification", event.updated_at)
                if (metadata.childElementCount) body.appendChild(metadata)

                const isFeedback = event.status === "Feedback Status"

                const footer = document.createElement("div")
                footer.className = "roadmap-detail-footer"
                if (isFeedback && event.votes !== null && event.votes !== undefined && Number.isFinite(Number(event.votes))) {
                        const votes = document.createElement("span")
                        votes.textContent = `▲ ${Number(event.votes)} vote(s)`
                        footer.appendChild(votes)
                }
                if (footer.childElementCount) body.appendChild(footer)

                const interactions = document.createElement("section")
                interactions.className = "roadmap-interactions"
                const interactionTitle = document.createElement("h3")
                interactionTitle.className = "roadmap-interactions-title"
                interactionTitle.textContent = "Donnez votre avis"
                interactions.appendChild(interactionTitle)

                const voteButton = document.createElement("button")
                voteButton.type = "button"
                voteButton.className = "roadmap-vote-button"
                voteButton.setAttribute("aria-pressed", "false")

                const reactionGrid = document.createElement("div")
                reactionGrid.className = "roadmap-reaction-grid"
                const reactionTypes = [
                        { type: "thumbs_up", emoji: "👍", label: "J'aime" },
                        { type: "heart", emoji: "❤️", label: "J'adore" },
                        { type: "fire", emoji: "🔥", label: "Prioritaire" },
                        { type: "party", emoji: "🎉", label: "Impatient" },
                        { type: "eyes", emoji: "👀", label: "À suivre" },
                        { type: "lightbulb", emoji: "💡", label: "Bonne idée" },
                        { type: "thinking", emoji: "🤔", label: "À discuter" },
                        { type: "thumbs_down", emoji: "👎", label: "Pas convaincu" }
                ]

                let voted = false
                let userReactions = new Set()
                const reactionCounts = new Map(
                        (Array.isArray(event.reaction_summary?.reactions)
                                ? event.reaction_summary.reactions : [])
                                .map(item => [item.reaction_type, Number(item.count) || 0])
                )

                const renderVote = () => {
                        const count = Number(event.votes) || 0
                        voteButton.textContent = `${voted ? "✓" : "▲"} ${count} vote(s)${voted ? " · Vous avez voté" : ""}`
                        voteButton.classList.toggle("active", voted)
                        voteButton.setAttribute("aria-pressed", String(voted))
                }

                const renderReactions = () => {
                        reactionGrid.innerHTML = ""
                        reactionTypes.forEach(item => {
                                const count = reactionCounts.get(item.type) || 0
                                const selected = userReactions.has(item.type)
                                const button = document.createElement("button")
                                button.type = "button"
                                button.className = "roadmap-reaction-button"
                                button.classList.toggle("active", selected)
                                button.setAttribute("aria-pressed", String(selected))
                                button.setAttribute("aria-label", `${item.label}: ${count}`)
                                button.title = item.label
                                const emoji = document.createElement("span")
                                emoji.className = "roadmap-reaction-emoji"
                                emoji.textContent = item.emoji
                                const number = document.createElement("span")
                                number.className = "roadmap-reaction-count"
                                number.textContent = String(count)
                                button.append(emoji, number)

                                button.addEventListener("click", async e => {
                                        e.stopPropagation()
                                        button.disabled = true
                                        interactionError.textContent = ""
                                        try {
                                                const result = await requestJSON(
                                                        `/api/roadmap/${encodeURIComponent(event.id)}/reactions`,
                                                        {
                                                                method: "POST",
                                                                headers: { "Content-Type": "application/json" },
                                                                body: JSON.stringify({ reaction_type: item.type })
                                                        }
                                                )
                                                if (result.summary) applyReactionSummary(result.summary)
                                        } catch (error) {
                                                console.error("Raidtech Roadmap reaction:", error)
                                                showInteractionError(error)
                                        } finally {
                                                button.disabled = false
                                        }
                                })
                                reactionGrid.appendChild(button)
                        })
                }

                const applyReactionSummary = summary => {
                        if (!summary || !Array.isArray(summary.reactions)) return
                        event.reaction_summary = summary
                        reactionCounts.clear()
                        summary.reactions.forEach(item => reactionCounts.set(item.reaction_type, Number(item.count) || 0))
                        userReactions = new Set(Array.isArray(summary.user_reactions) ? summary.user_reactions : [])
                        renderReactions()
                }

                const interactionError = document.createElement("p")
                interactionError.className = "roadmap-interaction-error"
                interactionError.setAttribute("role", "status")
                const showInteractionError = error => {
                        interactionError.textContent = error?.message || "Action impossible pour le moment."
                }

                const requestJSON = async (url, options = {}) => {
                        const response = await fetch(url, {
                                ...options,
                                credentials: "same-origin",
                                headers: { Accept: "application/json", ...(options.headers || {}) }
                        })
                        const data = await response.json().catch(() => ({}))
                        if (!response.ok) throw new Error(data.error || `Erreur HTTP ${response.status}`)
                        return data
                }

                voteButton.addEventListener("click", async e => {
                        e.stopPropagation()
                        voteButton.disabled = true
                        interactionError.textContent = ""
                        try {
                                const result = await requestJSON(
                                        `/api/roadmap/${encodeURIComponent(event.id)}/vote`,
                                        { method: "POST" }
                                )
                                voted = result.voted === true
                                if (Number.isFinite(Number(result.votes))) event.votes = Number(result.votes)
                                renderVote()
                        } catch (error) {
                                console.error("Raidtech Roadmap vote:", error)
                                showInteractionError(error)
                        } finally {
                                voteButton.disabled = false
                        }
                })

                if (isFeedback) {
                        renderVote()
                        interactions.appendChild(voteButton)
                } else {
                        renderReactions()
                        interactions.appendChild(reactionGrid)
                }
                interactions.appendChild(interactionError)
                body.appendChild(interactions)

                panel.append(header, body)
                dialog.appendChild(panel)
                document.body.appendChild(dialog)
                dialog.addEventListener("click", e => {
                        if (e.target === dialog) closeDialog()
                })
                dialog.addEventListener("animationend", e => {
                        if (e.target === dialog && e.animationName === "roadmap-dialog-exit") dialog.close()
                })
                dialog.addEventListener("close", () => dialog.remove(), { once: true })
                dialog.showModal()

                if (event.id !== undefined && event.id !== null) {
                        requestJSON(`/api/roadmap/${encodeURIComponent(event.id)}/state`)
                                .then(state => {
                                        if (!dialog.isConnected) return
                                        if (isFeedback) {
                                                voted = state.voted === true
                                                if (state.votes !== null && state.votes !== undefined &&
                                                        Number.isFinite(Number(state.votes))) event.votes = Number(state.votes)
                                                renderVote()
                                        } else {
                                                userReactions = new Set(Array.isArray(state.reactions) ? state.reactions : [])
                                                renderReactions()
                                        }
                                })
                                .catch(error => {
                                        if (dialog.isConnected) showInteractionError(error)
                                        console.warn("Raidtech Roadmap state:", error)
                                })
                } else {
                        voteButton.disabled = true
                        reactionGrid.querySelectorAll("button").forEach(button => button.disabled = true)
                        showInteractionError(new Error("Identifiant d'événement manquant."))
                }
        }

        statusClass(status) {
                if (status === "Released") return "released"
                if (status === "Upcoming") return "upcoming"
                if (status === "Feedback Status") return "feedback"
                return "unknown"
        }

        sanitizeHTML(html) {
                const parsed = new DOMParser().parseFromString(html, "text/html")
                const fragment = document.createDocumentFragment()

                const copyNode = (node, parent) => {
                        if (node.nodeType === Node.TEXT_NODE) {
                                parent.appendChild(document.createTextNode(node.textContent))
                                return
                        }

                        if (node.nodeType !== Node.ELEMENT_NODE) return

                        if (!ALLOWED_TAGS.has(node.tagName)) {
                                node.childNodes.forEach(child => copyNode(child, parent))
                                return
                        }

                        const element = document.createElement(node.tagName.toLowerCase())

                        if (node.tagName === "A") {
                                const href = node.getAttribute("href")

                                if (href) {
                                        try {
                                                const url = new URL(href, window.location.origin)
                                                if (url.protocol === "https:" || url.protocol === "http:") {
                                                        element.href = url.href
                                                        element.target = "_blank"
                                                        element.rel = "noopener noreferrer"
                                                }
                                        } catch {
                                                // Lien invalide : le texte reste visible.
                                        }
                                }
                        }

                        if (node.tagName === "IMG") {
                                const src = node.getAttribute("src")

                                if (!src) return

                                try {
                                        const url = new URL(src, this.roadmapOrigin)

                                        if (
                                                url.origin !== this.roadmapOrigin ||
                                                !url.pathname.startsWith("/api/uploads/")
                                        ) return

                                        element.src = url.href
                                        element.alt = node.getAttribute("alt") || "Image de la Roadmap"
                                        element.loading = "lazy"
                                        element.decoding = "async"
                                        element.referrerPolicy = "no-referrer"
                                } catch {
                                        return
                                }

                                parent.appendChild(element)
                                return
                        }

                        node.childNodes.forEach(child => copyNode(child, element))
                        parent.appendChild(element)
                }

                parsed.body.childNodes.forEach(node => copyNode(node, fragment))
                return fragment
        }
}
