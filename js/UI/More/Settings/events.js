import App from "../../../App"

const CL = document.body.classList

// Switch between light & dark themes
var onThemeChange_SystemListener = false

function applyBackgroundTheme(isDark) {
    const backgrounds = document.querySelectorAll("#background img")

    backgrounds.forEach((img, index) => {
        const shouldDisplay = isDark ? index === 1 : index === 0

        img.style.opacity = shouldDisplay ? "1" : "0"
        img.style.visibility = shouldDisplay ? "visible" : "hidden"
    })
}

export function onThemeChange(config) {
    const value = config.get("dark_mode")
    const mm = window.matchMedia("(prefers-color-scheme: dark)")

    const isDark = value === "Auto" ? mm.matches : value === "On"

    CL.toggle("dark", isDark)
    applyBackgroundTheme(isDark)

    if (!onThemeChange_SystemListener) {
        onThemeChange_SystemListener = true

        mm.addEventListener("change", event => {
            if (config.get("dark_mode") === "Auto") {
                CL.toggle("dark", event.matches)
                applyBackgroundTheme(event.matches)
            }
        })
    }
}

// Open apps in new tab
export function onNewTabChange(config) {
    let openNewTab = config.get("open_new_tab")
    let appList = document.querySelector("#app-list").children

    for (let app of appList) {
        if (openNewTab) app.setAttribute("target", "_blank")
        else app.removeAttribute("target")
    }
}

// Enable/disable ping dots
export function onPingDotsChange(config) {
    let app = new App()
    app.drawer.importApps()
}

// Enable/disable background blur
export function onBlurChange(config) {
    let blur = config.get("blur")
    blur ? CL.remove("noblur") : CL.add("noblur")
}

// Enable/disable animations
export function onAnimationChange(config) {
    let animations = config.get("animations")
    animations ? CL.remove("noanim") : CL.add("noanim")
}
