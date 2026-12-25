// Sizes each game's main play area to the screen:
//   - wider than tall (laptops, landscape phones): fit to the window's
//     height (leaving room for the title and controls), width follows the
//     game's own aspect ratio;
//   - taller than wide (phones in portrait): fill the available width,
//     height follows.
//
// The play area is found automatically: the largest element with a fixed
// aspect-ratio (a game canvas or board), widened to the wrapper that holds
// it (e.g. .canvas-wrap, so popups and overlays inside it scale too).

const MIN_WIDTH = 220;
const BOTTOM_GAP = 16;
// Everything below the board (buttons, panels, the reset button) counts
// toward the fit, so the whole page fits the window without scrolling —
// but the board never gets squeezed below this share of the window height.
const MIN_BOARD_SHARE = 0.45;
// Short landscape screens (phones on their side): the board takes the full
// height on the left and everything else moves into a column beside it.
const SIDE_MAX_HEIGHT = 640;
const SIDE_COL = 230;
const SIDE_GAP = 14;
const SIDE_CSS = `
.page-shell.fit-side {
    display: grid;
    grid-template-columns: minmax(0, 1fr) ${SIDE_COL}px;
    grid-auto-flow: row dense;
    column-gap: ${SIDE_GAP}px;
    align-items: start;
    align-content: start;
    width: 100%;
}
.page-shell.fit-side > * { grid-column: 2; margin-top: 0; margin-bottom: 6px; max-width: 100%; min-width: 0; overflow-wrap: anywhere; }
.page-shell.fit-side > :not([data-fit-main]) { flex-wrap: wrap; }
.page-shell.fit-side > [data-fit-main] { grid-column: 1; grid-row: 1 / span 40; margin: 0; justify-self: end; align-self: start; }
.page-shell.fit-side > h1 { font-size: 1.25rem; margin: 2px 0 4px; text-align: center; }
.page-shell.fit-side > p { font-size: 0.78rem; text-align: center; }
.page-shell.fit-side > .controls-row, .page-shell.fit-side > div { justify-content: center; }
`;

/** Shape-changing canvas inside the play area (see FlexShape in shared/canvas-theme.ts). */
function flexCanvas(target: HTMLElement): { el: HTMLCanvasElement; min: number; max: number } | null {
    const el = target.matches("canvas[data-flex]") ? (target as HTMLCanvasElement) : target.querySelector<HTMLCanvasElement>("canvas[data-flex]");
    if (!el) return null;
    const [min, max] = (el.dataset.flex ?? "").split(" ").map(Number);
    return min > 0 && max > 0 ? { el, min, max } : null;
}

function hasAspect(el: Element): boolean {
    const ar = getComputedStyle(el).aspectRatio;
    return !!ar && ar !== "auto";
}

/** The element to size, or null when the page has no single main board. */
function findPlayArea(shadow: ShadowRoot): HTMLElement | null {
    const shell = shadow.querySelector<HTMLElement>(".page-shell");
    if (!shell || shell.hasAttribute("data-no-fit")) return null;
    const candidates = [...shell.querySelectorAll<HTMLElement>("*")].filter((el) => {
        if (!hasAspect(el)) return false;
        const r = el.getBoundingClientRect();
        return r.width > 60 && r.height > 60;
    });
    if (!candidates.length) return null;
    const area = (el: HTMLElement): number => el.offsetWidth * el.offsetHeight;
    candidates.sort((a, b) => area(b) - area(a));
    const main = candidates[0];
    // Two boards of about the same size side by side (e.g. Battleship):
    // leave that layout alone.
    const second = candidates.find((c) => c !== main && !main.contains(c) && !c.contains(main));
    if (second && area(second) > area(main) * 0.6) return null;
    // Widen to the wrapper that's exactly as wide as the board.
    let target = main;
    while (target.parentElement && target.parentElement !== shell && Math.abs(target.parentElement.offsetWidth - target.offsetWidth) < 3) {
        target = target.parentElement;
    }
    return target;
}

export function fitGameArea(shadow: ShadowRoot): () => void {
    let target: HTMLElement | null = null;
    let ratio = 1;
    let lastWidth = -1;
    let frame = 0;
    let mainChild: HTMLElement | null = null;
    let shapeSent = 0;
    let sideFailed = false;
    if (!shadow.querySelector("style[data-fit-side]")) {
        const st = document.createElement("style");
        st.dataset.fitSide = "";
        st.textContent = SIDE_CSS;
        shadow.appendChild(st);
    }

    function locate(): void {
        target = findPlayArea(shadow);
        if (!target) return;
        const shell = shadow.querySelector<HTMLElement>(".page-shell");
        mainChild?.removeAttribute("data-fit-main");
        mainChild = target;
        while (mainChild.parentElement && mainChild.parentElement !== shell) mainChild = mainChild.parentElement;
        if (mainChild.parentElement !== shell) mainChild = null;
        // Measure the natural shape before we touch it.
        target.style.removeProperty("width");
        target.style.removeProperty("max-width");
        const r = target.getBoundingClientRect();
        ratio = r.width / Math.max(1, r.height);
    }

    function apply(): void {
        frame = 0;
        const shell = shadow.querySelector<HTMLElement>(".page-shell");
        if (!shell) return;
        // Measure at full size, then (re)apply the whole-page fallback at the end.
        shell.style.removeProperty("zoom");
        if (!target || !target.isConnected) locate();
        const side = !sideFailed && !!target && !!mainChild && window.innerWidth > window.innerHeight && window.innerHeight < SIDE_MAX_HEIGHT && window.innerWidth >= 520;
        layout(shell, side);
        // The side column didn't fit (too many controls, or too wide): go back
        // to the stacked layout for this game until the window changes.
        if (side && overflowing(shell)) {
            sideFailed = true;
            shell.style.removeProperty("zoom");
            lastWidth = -1;
            layout(shell, false);
        }
    }

    function layout(shell: HTMLElement, side: boolean): void {
        shell.classList.toggle("fit-side", side);
        if (mainChild) mainChild.toggleAttribute("data-fit-main", side);
        if (target) fitBoard(shell, target, side);
        fitPage(shell);
    }

    function overflowing(shell: HTMLElement): boolean {
        const host = (shell.getRootNode() as ShadowRoot).host as HTMLElement | undefined;
        return !!host && (host.scrollHeight > host.clientHeight + 2 || host.scrollWidth > host.clientWidth + 2);
    }

    /**
     * Last resort so you never have to scroll: if the page is still taller
     * than the window (lots of controls, or a game with no single board),
     * scale the whole page down to fit — but not below 60%.
     */
    function fitPage(shell: HTMLElement): void {
        const sr = shell.getBoundingClientRect();
        const avail = window.innerHeight - (sr.top + window.scrollY) - BOTTOM_GAP;
        if (sr.height <= avail + 1) return;
        let zoom = Math.max(0.5, avail / sr.height);
        shell.style.zoom = String(zoom);
        // Pictures that follow the page's width grow a little as it's scaled,
        // so check, and take off whatever is still sticking out.
        const host = (shell.getRootNode() as ShadowRoot).host;
        for (let i = 0; i < 5 && zoom > 0.5 && host && host.scrollHeight > host.clientHeight + 1; i++) {
            zoom = Math.max(0.5, zoom * Math.min(0.98, host.clientHeight / host.scrollHeight));
            shell.style.zoom = String(zoom);
        }
    }

    function fitBoard(shell: HTMLElement, target: HTMLElement, side: boolean): void {
        const container = target.parentElement;
        if (!container) return;
        const cs = getComputedStyle(container);
        let containerWidth = container.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
        if (side && container === shell) containerWidth -= SIDE_COL + SIDE_GAP;
        const landscape = window.innerWidth > window.innerHeight;
        // Room left for the play area: the window minus everything above and below it
        // (beside it, in the side layout, nothing is above or below).
        const tr = target.getBoundingClientRect(), sr = shell.getBoundingClientRect();
        const above = side ? sr.top + window.scrollY : tr.top + window.scrollY;
        const below = side ? 0 : Math.max(0, sr.bottom - tr.bottom);
        const availHeight = Math.max(window.innerHeight * MIN_BOARD_SHARE, window.innerHeight - above - below - BOTTOM_GAP);
        // A shape-changing canvas takes whatever shape fills the space best.
        const fc = flexCanvas(target);
        if (fc) {
            const extra = Math.max(0, tr.height - fc.el.getBoundingClientRect().height); // anything else in the wrapper
            const want = Math.min(fc.max, Math.max(fc.min, containerWidth / Math.max(100, availHeight - extra)));
            if (Math.abs(want - shapeSent) > 0.01) {
                shapeSent = want;
                fc.el.style.aspectRatio = String(want);
                fc.el.dispatchEvent(new CustomEvent("voidly-shape", { detail: want }));
            }
            ratio = containerWidth / Math.max(1, containerWidth / want + extra);
        }
        let width: number;
        if (landscape) {
            // Fit to the height; width follows the game's shape.
            width = Math.min(containerWidth, availHeight * ratio);
        } else {
            // Fit to the width; height follows (unless that would run off the screen).
            width = Math.min(containerWidth, Math.max(availHeight, MIN_WIDTH / ratio) * ratio);
        }
        width = Math.max(Math.min(MIN_WIDTH, containerWidth), Math.floor(width));
        if (Math.abs(width - lastWidth) < 1 && target.style.width) return;
        lastWidth = width;
        target.style.maxWidth = "none";
        target.style.width = `${width}px`;
    }

    const schedule = (): void => {
        if (!frame) frame = requestAnimationFrame(apply);
    };
    const onResize = (): void => {
        lastWidth = -1;
        sideFailed = false;
        schedule();
    };

    // Let the game's first layout (and fonts) settle before measuring.
    requestAnimationFrame(() => requestAnimationFrame(() => {
        locate();
        apply();
    }));
    window.addEventListener("resize", onResize);
    // Content above/below the board can change height (messages, panels).
    const shell = shadow.querySelector<HTMLElement>(".page-shell");
    const ro = new ResizeObserver(schedule);
    if (shell) ro.observe(shell);

    return () => {
        if (frame) cancelAnimationFrame(frame);
        window.removeEventListener("resize", onResize);
        ro.disconnect();
    };
}
