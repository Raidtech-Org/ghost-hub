import Admin from "./UI/Admin/Admin"
import Drawer from "./UI/Drawer/Drawer"
import Home from "./UI/Home/Home"
import Main from "./UI/Main/Main"
import More from "./UI/More/More"
import Config from "./Utils/Config"
import { showPage } from "./Utils/DOMUtils"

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
        this.main = new Main()
        this.home = new Home()
        this.drawer = new Drawer()
        this.more = new More()

        this.admin = new Admin(this)
        this.admin.init()

        showPage(window.location.hash)
        setTimeout(() => {
            document.body.classList.add("loaded")
        }, 100)
    }
}
