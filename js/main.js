import App from "./App"
import { showPage } from "./Utils/DOMUtils"

// Enabled features (authentication mode, Roadmap, Uptime Kuma).
// If the API cannot be reached, the optional integrations stay hidden.
async function loadFeatures() {
    try {
        const response = await fetch("/api/features", { credentials: "same-origin" })
        if (response.ok) return await response.json()
    } catch (error) {
        console.error("Unable to load the enabled features:", error)
    }
    return { auth: "oidc", setupRequired: false, roadmap: false, uptimeKuma: false }
}

window.addEventListener("DOMContentLoaded", async () => {
    const [config, features] = await Promise.all([
        fetch("config/config.json").then(response => response.json()),
        loadFeatures()
    ])
    window.app = new App(config, features)
})

window.addEventListener("hashchange", () => {
    showPage(window.location.hash)
})
