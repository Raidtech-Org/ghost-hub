import Admin from "./UI/Admin/Admin"
import Drawer from "./UI/Drawer/Drawer"
import Home from "./UI/Home/Home"
import Main from "./UI/Main/Main"
import More from "./UI/More/More"
import Roadmap from "./UI/Roadmap/Roadmap"
import Config from "./Utils/Config"
import { showPage } from "./Utils/DOMUtils"
import { initRoadmapImageViewer } from "./UI/Roadmap/ImageViewer"

export default class App {
    static instance

    constructor(config, features) {
        if (App.instance) return App.instance
        App.instance = this
        this.config = new Config(config)
        this.features = features
        this.init()
    }

    init() {
        if (!this.features.roadmap) {
            // Roadmap disabled: remove its button and page.
            document.querySelector('.buttons [t="roadmap"]')?.remove()
            document.querySelector('.page[p="roadmap"]')?.remove()
        }

        this.main = new Main()
        this.home = new Home()
        this.drawer = new Drawer()
        this.more = new More()

        if (this.features.roadmap) {
            this.roadmap = new Roadmap()
            initRoadmapImageViewer()
        }

        this.admin = new Admin(this)
        this.admin.init()

        showPage(window.location.hash)
        setTimeout(() => {
            document.body.classList.add("loaded")
        }, 100)
    }
}
