
import App from "../../App";
import PingService from "../../Utils/PingService";

export default class Drawer {
    constructor() {
        this.app = new App();
        this.config = this.app.config;
        this.dragState = null;
        this.init();
    }

    init() {
        this.importApps();
    }

    importApps() {
        const apps = this.config.getServices();
        const enablePingDots =
            this.config.get("ping_dots") &&
            this.config.get("ping_dots_setting_available");
        const openNewTab = this.config.get("open_new_tab");
        const applist = document.querySelector("#app-list");

        if (!applist) return;

        applist.innerHTML = "";

        apps.forEach(app => {
            const a = document.createElement("a");
            a.classList.add("box");
            a.href = app.href;
            a.dataset.serviceId = app.id ?? "";

            if (openNewTab) a.setAttribute("target", "_blank");

            // Construction DOM sans innerHTML : les champs du service
            // ne sont jamais interprétés comme du HTML.
            const icon = document.createElement("img");
            icon.src = app.icon;
            icon.alt = "";

            const text = document.createElement("div");
            const name = document.createElement("div");
            name.className = "name";
            name.textContent = app.name;
            const desc = document.createElement("div");
            desc.className = "desc";
            desc.textContent = app.desc;
            text.append(name, desc);

            a.append(icon, text);

            if (enablePingDots) {
                a.classList.add("pingdot");

                PingService(app.href, status => {
                    if (!status) return;

                    let resp = "down";
                    if (status >= 200 && status < 400) resp = "up";
                    else if (status >= 400) resp = "error";

                    a.classList.add(resp);
                });
            }

            if (this.app.admin?.editMode) {
                a.classList.add("admin-editable");

                a.addEventListener("click", event => {
                    event.preventDefault();
                });

                a.addEventListener("pointerdown", event => {
                    if (event.button !== 0) return;
                    if (event.target.closest(".admin-service-controls")) return;

                    event.preventDefault();
                    this.startDrag(event, a, applist);
                });
                
                const controls = document.createElement("div");
                controls.classList.add("admin-service-controls");

                const editButton = document.createElement("button");
                editButton.type = "button";
                editButton.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 17.25V21h3.75L17.81 9.94l-3.75-3.75L3 17.25zm17.71-10.04a1 1 0 0 0 0-1.41l-2.51-2.51a1 1 0 0 0-1.41 0l-1.83 1.83 3.75 3.75 2-1.66z"/></svg>';
                editButton.title = "Modifier ce service";

                editButton.addEventListener("click", event => {
                    event.preventDefault();
                    event.stopPropagation();
                    this.app.admin.editService(a.dataset.serviceId);
                });

                const deleteButton = document.createElement("button");
                deleteButton.type = "button";
                deleteButton.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 19c0 1.1.9 2 2 2h8c1.1 0 2-.9 2-2V7H6v12zM19 4h-3.5l-1-1h-5l-1 1H5v2h14V4z"/></svg>';
                deleteButton.title = "Supprimer ce service";

                deleteButton.addEventListener("click", event => {
                    event.preventDefault();
                    event.stopPropagation();
                    this.app.admin.deleteService(a.dataset.serviceId);
                });

                controls.append(editButton, deleteButton);
                a.appendChild(controls);
            }

            applist.appendChild(a);
        });
    }


    startDrag(event, card, applist) {
        if (this.dragState) return;

        const cards = [...applist.querySelectorAll(".admin-editable")];
        const rect = card.getBoundingClientRect();

        const ghost = card.cloneNode(true);
        ghost.classList.remove("admin-editable");
        ghost.classList.add("admin-dragging");
        ghost.setAttribute("aria-hidden", "true");

        Object.assign(ghost.style, {
            position: "fixed",
            left: `${rect.left}px`,
            top: `${rect.top}px`,
            width: `${rect.width}px`,
            height: `${rect.height}px`,
            margin: "0",
            pointerEvents: "none",
            zIndex: "10000",
            boxSizing: "border-box"
        });

        document.body.appendChild(ghost);

        card.classList.add("admin-sort-placeholder");

        const state = {
            card,
            ghost,
            applist,
            cards,
            originalOrder: cards.map(item => item.dataset.serviceId),
            pointerId: event.pointerId,
            offsetX: event.clientX - rect.left,
            offsetY: event.clientY - rect.top,
            startX: event.clientX,
            startY: event.clientY,
            moved: false,
            lockedRect: null
        };

        this.dragState = state;

        const move = e => this.moveDrag(e);
        const up = e => this.endDrag(e);
        const cancel = e => this.cancelDrag(e);

        state.moveHandler = move;
        state.upHandler = up;
        state.cancelHandler = cancel;

        window.addEventListener("pointermove", move);
        window.addEventListener("pointerup", up);
        window.addEventListener("pointercancel", cancel);

        this.moveDrag(event);
    }

    moveDrag(event) {
        const state = this.dragState;
        if (!state || event.pointerId !== state.pointerId) return;

        event.preventDefault();

        const dx = event.clientX - state.startX;
        const dy = event.clientY - state.startY;

        if (Math.hypot(dx, dy) > 4) {
            state.moved = true;
        }

        state.ghost.style.left = `${event.clientX - state.offsetX}px`;
        state.ghost.style.top = `${event.clientY - state.offsetY}px`;

        if (!state.moved) return;

        // Évite plusieurs échanges pendant que le curseur
        // reste dans la même case après un déplacement.
        if (state.lockedRect) {
            const r = state.lockedRect;

            const stillInside =
                event.clientX >= r.left &&
                event.clientX <= r.right &&
                event.clientY >= r.top &&
                event.clientY <= r.bottom;

            if (stillInside) return;

            state.lockedRect = null;
        }

        const target = document
            .elementFromPoint(event.clientX, event.clientY)
            ?.closest("#app-list > .admin-editable");

        if (!target || target === state.card) return;

        this.swapCards(state, target);
    }

    swapCards(state, target) {
        const source = state.card;
        const parent = state.applist;

        if (target.parentNode !== parent) return;

        const before = state.cards.map(card => ({
            card,
            rect: card.getBoundingClientRect()
        }));

        // Mémorise la case survolée pour éviter
        // les échanges successifs au même endroit.
        state.lockedRect = target.getBoundingClientRect();

        // Échange réel des deux éléments dans la grille.
        const sourceNext = source.nextSibling;
        const targetNext = target.nextSibling;

        if (sourceNext === target) {
            parent.insertBefore(target, source);
        } else if (targetNext === source) {
            parent.insertBefore(source, target);
        } else {
            parent.insertBefore(source, targetNext);
            parent.insertBefore(target, sourceNext);
        }

        // Animation FLIP des cartes qui ont changé de place.
        state.cards.forEach(card => {
            if (card === source) return;

            const previous = before.find(item => item.card === card);
            if (!previous) return;

            const current = card.getBoundingClientRect();
            const dx = previous.rect.left - current.left;
            const dy = previous.rect.top - current.top;

            if (Math.abs(dx) < 1 && Math.abs(dy) < 1) return;

            card.classList.add("admin-sort-animating");
            card.style.transform = `translate(${dx}px, ${dy}px)`;

            requestAnimationFrame(() => {
                card.style.transform = "";
            });

            card.addEventListener("transitionend", () => {
                card.classList.remove("admin-sort-animating");
            }, { once: true });
        });
    }

    async endDrag(event) {
        const state = this.dragState;
        if (!state || event.pointerId !== state.pointerId) return;

        this.cleanupDrag(state);

        state.ghost.remove();
        state.card.classList.remove("admin-sort-placeholder");

        const order = [...state.applist.querySelectorAll(".admin-editable")]
            .map(card => card.dataset.serviceId);

        const changed = order.some(
            (id, position) => id !== state.originalOrder[position]
        );

        this.dragState = null;

        if (changed && state.moved) {
            await this.app.admin.saveServiceOrder(order);
        }
    }

    cancelDrag(event) {
        const state = this.dragState;
        if (!state || event.pointerId !== state.pointerId) return;

        this.cleanupDrag(state);

        state.ghost.remove();
        state.card.classList.remove("admin-sort-placeholder");

        // Restaure exactement l'ordre initial.
        const originalCards = new Map(
            state.cards.map(card => [card.dataset.serviceId, card])
        );

        state.originalOrder.forEach(id => {
            const card = originalCards.get(id);
            if (card) state.applist.appendChild(card);
        });

        state.cards.forEach(card => {
            card.style.transform = "";
            card.classList.remove("admin-sort-animating");
        });

        this.dragState = null;
    }

    cleanupDrag(state) {
        window.removeEventListener("pointermove", state.moveHandler);
        window.removeEventListener("pointerup", state.upHandler);
        window.removeEventListener("pointercancel", state.cancelHandler);
    }
}
