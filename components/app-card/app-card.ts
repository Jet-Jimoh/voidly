// The corner card's small "pill" form on phones during a game: Back goes to
// all games; the controller opens the full card (logo, menu, account), and a
// tap anywhere else, or opening the menu or account, folds it away again.
// The pill can be dragged up and down out of the way (remembered per device).

import { navigate } from "../../src/router";

export function initAppCardPill(): void {
    const card = document.getElementById("appCard");
    const back = document.getElementById("cardBack");
    const expand = document.getElementById("cardExpand");
    if (!card || !back || !expand) return;
    const setOpen = (open: boolean): void => {
        card.classList.toggle("expanded", open);
        expand.setAttribute("aria-expanded", String(open));
    };
    // ---- dragging up and down ----
    const POS_KEY = "voidly-meta:pill-top";
    const place = (top: number): number => {
        const max = window.innerHeight - card.offsetHeight - 8;
        const t = Math.round(Math.max(8, Math.min(max, top)));
        document.documentElement.style.setProperty("--pill-top", `${t}px`);
        return t;
    };
    const saved = Number(localStorage.getItem(POS_KEY));
    if (saved) place(saved);
    window.addEventListener("resize", () => {
        const now = Number(localStorage.getItem(POS_KEY));
        if (now) place(now);
    });
    let drag: { id: number; startY: number; startTop: number; moved: boolean } | null = null;
    let justDragged = false;
    const isPill = (): boolean => document.body.classList.contains("game-open") && !document.body.classList.contains("side-tiles") && !card.classList.contains("in-grid") && !card.classList.contains("expanded");
    card.addEventListener("pointerdown", (e) => {
        if (!isPill()) return;
        drag = { id: e.pointerId, startY: e.clientY, startTop: card.getBoundingClientRect().top, moved: false };
    });
    window.addEventListener("pointermove", (e) => {
        if (!drag || e.pointerId !== drag.id) return;
        const dy = e.clientY - drag.startY;
        if (!drag.moved && Math.abs(dy) < 6) return;
        drag.moved = true;
        card.classList.add("dragging");
        place(drag.startTop + dy);
        e.preventDefault();
    }, { passive: false });
    const end = (e: PointerEvent): void => {
        if (!drag || e.pointerId !== drag.id) return;
        if (drag.moved) {
            justDragged = true;
            setTimeout(() => (justDragged = false), 50);
            try {
                localStorage.setItem(POS_KEY, String(place(card.getBoundingClientRect().top)));
            } catch { /* storage unavailable */ }
        }
        card.classList.remove("dragging");
        drag = null;
    };
    window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", end);
    // A drag isn't a tap: don't go back or open the card when you let go.
    card.addEventListener("click", (e) => {
        if (justDragged) {
            e.stopPropagation();
            e.preventDefault();
        }
    }, true);

    back.addEventListener("click", () => navigate("/"));
    expand.addEventListener("click", (e) => {
        e.stopPropagation();
        setOpen(!card.classList.contains("expanded"));
    });
    document.addEventListener("click", (e) => {
        if (card.classList.contains("expanded") && !card.contains(e.target as Node)) setOpen(false);
    });
    for (const id of ["menuToggle", "accountToggle", "appLogoLink"]) document.getElementById(id)?.addEventListener("click", () => setOpen(false));
}
