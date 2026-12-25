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
        return r.width > 120 && r.height > 80;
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

    function locate(): void {
        target = findPlayArea(shadow);
        if (!target) return;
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
        if (target) fitBoard(shell, target);
        fitPage(shell);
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

    function fitBoard(shell: HTMLElement, target: HTMLElement): void {
        const container = target.parentElement;
        if (!container) return;
        const cs = getComputedStyle(container);
        const containerWidth = container.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
        const landscape = window.innerWidth > window.innerHeight;
        // Room left for the play area: the window minus everything above and below it.
        const tr = target.getBoundingClientRect(), sr = shell.getBoundingClientRect();
        const above = tr.top + window.scrollY;
        const below = Math.max(0, sr.bottom - tr.bottom);
        const availHeight = Math.max(window.innerHeight * MIN_BOARD_SHARE, window.innerHeight - above - below - BOTTOM_GAP);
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
