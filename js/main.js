import App from "./App"
import { showPage } from "./Utils/DOMUtils"

// Enabled features (authentication mode, who may host pages).
async function loadFeatures() {
    try {
        const response = await fetch("/api/features", { credentials: "same-origin" })
        if (response.ok) return await response.json()
    } catch (error) {
        console.error("Unable to load the enabled features:", error)
    }
    return { auth: "oidc", setupRequired: false, sitesAccess: "admins" }
}

window.addEventListener("DOMContentLoaded", async () => {
    const [config, features] = await Promise.all([
        // no-cache: the administrator may have changed the branding since the last visit.
        fetch("/config/config.json", { cache: "no-cache" }).then(response => response.json()),
        loadFeatures()
    ])
    window.app = new App(config, features)
})

window.addEventListener("hashchange", () => {
    showPage(window.location.hash)
})
