// Accessibility settings (menu → Accessibility): bigger text, less motion,
// more contrast, an easy-read font, and colour help for colour blindness.
// Saved with your other progress, so they follow your account.
//
// Text size scales the root font size (everything, games included, is sized
// in rem). The rest is a stylesheet added to the page and to every game's
// shadow root (page styles can't reach inside those), plus a colour filter
// over the whole page, canvases included.

const KEY = "voidly-progress:a11y";

export interface A11y {
    text: 1 | 1.15 | 1.3;
    motion: boolean;
    contrast: boolean;
    plain: boolean;
    colors: "" | "rg" | "by";
}

const DEFAULTS = (): A11y => ({
    text: 1,
    motion: window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false,
    contrast: window.matchMedia?.("(prefers-contrast: more)").matches ?? false,
    plain: false,
    colors: "",
});

let settings: A11y = DEFAULTS();
const shadows = new Set<ShadowRoot>();
const listeners: (() => void)[] = [];

export function getA11y(): A11y {
    return { ...settings };
}

function load(): A11y {
    try {
        const raw = localStorage.getItem(KEY);
        if (raw) return { ...DEFAULTS(), ...(JSON.parse(raw) as Partial<A11y>) };
    } catch {
        // corrupt: defaults
    }
    return DEFAULTS();
}

/** Daltonisation-style matrices: move the colour differences you can't see into ones you can. */
const MATRICES: Record<"rg" | "by", string> = {
    rg: "1 0 0 0 0  -0.4375 1.4375 0 0 0  0.2625 -0.5625 1.3 0 0  0 0 0 1 0",
    by: "1.05 -0.3825 0.3325 0 0  0 1.2345 -0.2345 0 0  0 0 1 0 0  0 0 0 1 0",
};

function css(): string {
    const out: string[] = [];
    if (settings.motion) {
        out.push(`*, *::before, *::after { animation-duration: 0.01ms !important; animation-iteration-count: 1 !important; animation-delay: 0s !important; transition-duration: 0.01ms !important; transition-delay: 0s !important; scroll-behavior: auto !important; }`);
    }
    if (settings.plain) {
        out.push(`*:not(svg):not(svg *) { font-family: "Voidly Emoji", Verdana, Tahoma, "Segoe UI", Arial, sans-serif !important; letter-spacing: 0.01em; }`);
    }
    return out.join("\n");
}

function apply(): void {
    const root = document.documentElement;
    root.style.setProperty("--a11y-text", String(settings.text));
    root.classList.toggle("a11y-motion", settings.motion);
    root.classList.toggle("a11y-contrast", settings.contrast);
    root.classList.toggle("a11y-plain", settings.plain);
    const filters: string[] = [];
    if (settings.colors) filters.push(`url(#a11y-${settings.colors})`);
    if (settings.contrast) filters.push("contrast(1.25) saturate(1.15)");
    root.style.filter = filters.join(" ");
    const text = css();
    let style = document.getElementById("a11yStyle");
    if (!style) {
        style = document.createElement("style");
        style.id = "a11yStyle";
        document.head.appendChild(style);
    }
    style.textContent = text;
    for (const s of shadows) {
        if (!s.host.isConnected) { shadows.delete(s); continue; }
        styleIn(s).textContent = text;
    }
    for (const fn of listeners) fn();
}

function styleIn(shadow: ShadowRoot): HTMLStyleElement {
    let el = shadow.querySelector<HTMLStyleElement>("style[data-a11y]");
    if (!el) {
        el = document.createElement("style");
        el.dataset.a11y = "";
        shadow.appendChild(el);
    }
    return el;
}

/** Called for each game's shadow root when it mounts. */
export function a11yForShadow(shadow: ShadowRoot): void {
    shadows.add(shadow);
    styleIn(shadow).textContent = css();
}

export function setA11y(change: Partial<A11y>): void {
    settings = { ...settings, ...change };
    try {
        localStorage.setItem(KEY, JSON.stringify(settings));
    } catch {
        // storage unavailable: still applies for now
    }
    apply();
}

export function onA11yChange(fn: () => void): void {
    listeners.push(fn);
}

export function initAccessibility(): void {
    // The colour filters, referenced by url(#a11y-rg) / url(#a11y-by).
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("aria-hidden", "true");
    svg.setAttribute("style", "position:absolute;width:0;height:0;overflow:hidden");
    svg.innerHTML = (Object.keys(MATRICES) as ("rg" | "by")[]).map((k) => `<filter id="a11y-${k}" color-interpolation-filters="sRGB"><feColorMatrix type="matrix" values="${MATRICES[k]}"/></filter>`).join("");
    document.body.appendChild(svg);
    settings = load();
    apply();
    // Changed on another device (account sync) or another tab.
    window.addEventListener("storage", (e) => {
        if (e.key === KEY) { settings = load(); apply(); }
    });
}
