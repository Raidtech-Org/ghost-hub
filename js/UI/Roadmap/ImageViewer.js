export function initRoadmapImageViewer() {
    if (document.getElementById("roadmap-image-viewer")) return

    const viewer = document.createElement("dialog")
    viewer.id = "roadmap-image-viewer"
    viewer.className = "roadmap-image-viewer"

    const image = document.createElement("img")
    image.alt = "Image agrandie de la Roadmap"

    const close = document.createElement("button")
    close.type = "button"
    close.className = "roadmap-refresh roadmap-image-viewer-close"
    close.setAttribute("aria-label", "Fermer")

    const icon = document.createElement("i")
    icon.textContent = "close"
    close.appendChild(icon)

    viewer.append(image, close)
    document.body.appendChild(viewer)

    const closeViewer = () => {
        if (viewer.open) viewer.close()
    }

    close.addEventListener("click", closeViewer)

    viewer.addEventListener("click", event => {
        if (event.target === viewer) closeViewer()
    })

    viewer.addEventListener("close", () => {
        image.removeAttribute("src")
    })

    document.addEventListener(
        "click",
        event => {
            const target = event.target

            if (!(target instanceof HTMLImageElement)) return
            if (!target.closest(".roadmap-card-content")) return

            event.preventDefault()
            event.stopPropagation()

            image.src = target.src
            image.alt = target.alt || "Image agrandie de la Roadmap"

            if (!viewer.open) viewer.showModal()
        },
        true
    )
}
