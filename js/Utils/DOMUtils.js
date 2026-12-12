export function showPage(target) {
    target = target.replaceAll("#", "")
    // Unknown page (empty hash, disabled integration...): go home.
    if (!target.length || !document.querySelector(`.page[p="${CSS.escape(target)}"]`)) target = "home"

    const currentPage = document.querySelector(".page.current")?.getAttribute("p")

    if (currentPage === "roadmap" && target !== "roadmap") {
        localStorage.setItem("raidtech.roadmap.release-pending", "[]")
        document.querySelector('[t="roadmap"]')?.classList.remove("has-notification")
        document.querySelectorAll('.page[p="roadmap"] .roadmap-new-badge').forEach(badge => badge.remove())
    }

    let pageChanged = document.querySelector(".page.current")?.getAttribute("p") != target

    let bg = document.querySelector("#background").classList
    target == "home" ? bg.add("scaled") : bg.remove("scaled")
    window.location.hash = target == "home" ? "" : target

    let pages = document.querySelectorAll(".page")
    for (let page of pages) {
        let p = page.getAttribute("p")
        if (p == target) page.classList.add("current")
        else page.classList.remove("current")
    }

    if (pageChanged && window.matchMedia("(pointer: coarse)").matches) {
        window.scrollTo(0, 0)
    }
}
