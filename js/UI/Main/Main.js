import App from "../../App"

export default class Main {
    constructor() {
        this.app = new App()
        this.config = this.app.config
        this.init()
    }

    init() {
        document.title = this.config.get("name")
        const favicon = this.config.get("favicon") || this.config.get("icon")
        document.querySelector("#favicon").href = favicon
        document.querySelector("#apple-touch-icon").href = favicon
        // Load both wallpapers first: initBackgrounds relies on the first two children.
        this.initBackgrounds()
        // Add the particle canvas after the wallpapers so it renders above them.
        this.initSpaceParticles()
        this.initProfileButton()
    }

    initSpaceParticles() {
        const canvas = document.createElement("canvas")
        canvas.id = "space-particles"
        canvas.setAttribute("aria-hidden", "true")

        // Keep the canvas outside #background: the Hub uses its image children
        // and :last-child selectors to switch between the two wallpapers.
        document.body.appendChild(canvas)

        const ctx = canvas.getContext("2d", { alpha: true })
        if (!ctx) return

        const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)")
        let width = 0
        let height = 0
        let particles = []
        let frame = 0
        let running = false

        const isDark = () => document.body.classList.contains("dark") && !document.hidden

        const shouldAnimate = () => !document.body.classList.contains("noanim") && !reducedMotion.matches

        const resize = () => {
            const dpr = Math.min(window.devicePixelRatio || 1, 2)
            width = window.innerWidth
            height = window.innerHeight
            canvas.width = Math.round(width * dpr)
            canvas.height = Math.round(height * dpr)
            canvas.style.width = `${width}px`
            canvas.style.height = `${height}px`

            ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
            const baseCount = Math.max(24, Math.min(90, Math.round((width * height) / 26000)))

            const particleMode = this.config.get("particle_effect") || "Balanced"

            const multipliers = {
                Low: 0.5,
                Balanced: 1,
                High: 1.6
            }

            const count = Math.round(baseCount * (multipliers[particleMode] || 1))
            particles = Array.from({ length: count }, () => ({
                x: Math.random() * width,
                y: Math.random() * height,
                r: Math.random() * 1.25 + 0.45,
                speed: Math.random() * 0.16 + 0.035,
                drift: (Math.random() - 0.5) * 0.12,
                phase: Math.random() * Math.PI * 2,
                alpha: Math.random() * 0.38 + 0.2
            }))
            update()
        }

        const render = (move = false) => {
            ctx.clearRect(0, 0, width, height)
            const time = performance.now() * 0.00045

            for (const p of particles) {
                if (move) {
                    p.y -= p.speed
                    p.x += p.drift
                    if (p.y < -4) {
                        p.y = height + 4
                        p.x = Math.random() * width
                    }
                    if (p.x < -4) p.x = width + 4
                    if (p.x > width + 4) p.x = -4
                }

                const pulse = move ? 0.72 + Math.sin(time + p.phase) * 0.28 : 1
                ctx.beginPath()
                ctx.fillStyle = `rgba(174, 218, 255, ${p.alpha * pulse})`
                ctx.shadowColor = "rgba(105, 183, 255, 0.55)"
                ctx.shadowBlur = p.r > 1.1 ? 7 : 3
                ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2)
                ctx.fill()
            }
            ctx.shadowBlur = 0
        }

        const stop = () => {
            if (running) cancelAnimationFrame(frame)
            running = false
            if (!isDark()) {
                canvas.classList.remove("active")
                ctx.clearRect(0, 0, width, height)
            }
        }

        const animate = () => {
            if (!isDark() || !shouldAnimate()) {
                running = false
                render(false)
                return
            }
            render(true)
            frame = requestAnimationFrame(animate)
        }

        const update = () => {
            if (!isDark()) {
                stop()
                return
            }

            canvas.classList.add("active")
            if (shouldAnimate()) {
                if (!running) {
                    running = true
                    frame = requestAnimationFrame(animate)
                }
            } else {
                if (running) cancelAnimationFrame(frame)
                running = false
                render(false)
            }
        }

        const observer = new MutationObserver(update)
        observer.observe(document.body, { attributes: true, attributeFilter: ["class"] })
        window.addEventListener("resize", resize, { passive: true })
        window.addEventListener("hub-particle-settings-change", resize)
        document.addEventListener("visibilitychange", update)
        if (reducedMotion.addEventListener) reducedMotion.addEventListener("change", update)

        resize()
        update()
    }
    initBackgrounds() {
        this.backgrounds = document.querySelector("#background")
        for (let i = 0; i < 2; i++) {
            let img = document.createElement("img")
            img.classList.add("notloaded")
            img.classList.add(i === 0 ? "wallpaper-light" : "wallpaper-dark")
            img.addEventListener("load", () => {
                img.classList.remove("notloaded")
            })
            this.backgrounds.appendChild(img)
        }

        this.backgrounds = this.backgrounds.children
        this.backgrounds[0].src = this.config.get("wallpaper")
        this.backgrounds[1].src = this.config.get("wallpaper_dark")
    }

    initProfileButton() {
        if (document.querySelector("#profile-button")) return

        const button = document.createElement("button")
        button.id = "profile-button"
        button.type = "button"
        button.title = "Connexion administrateur"
        button.setAttribute("aria-label", "Connexion administrateur")
        button.innerHTML = "<i>person</i>"

        document.body.appendChild(button)
    }
}
