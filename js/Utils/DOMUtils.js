export function showPage(target) {
    target = target.replaceAll("#", "")
    // Unknown page (empty hash, disabled integration...): go home.
    if (!target.length || !document.querySelector(`.page[p="${CSS.escape(target)}"]`)) target = "home"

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
