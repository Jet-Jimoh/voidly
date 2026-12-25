// Shared canvas drawing helpers so every canvas-based game (Snake, Tetris,
// Pong, Sky Dodger, Road Hopper, Rock Blaster, Star Defender, Hangman) draws
// its entities the same way the site's buttons look — rounded corners, a
// thick dark border, a flat gradient fill — instead of flat, borderless
// fillRect/arc shapes.

export const CANVAS_COLORS = {
    void: "#0a0817",
    panel: "#1a1633",
    panelAlt: "#221c42",
    borderSoft: "#362c60",
    purple: "#8b5cf6",
    purpleDim: "#6d4fd1",
    purpleLight: "#b794f6",
    blue: "#3b82f6",
    blueLight: "#60a5fa",
    cyan: "#22d3ee",
    pink: "#ec4899",
    textPrimary: "#f2f0fb",
    success: "#34e5b0",
    warning: "#fbbf24",
    danger: "#f4436e",
    // Matches button.css's `border: var(--border-width) solid rgba(8, 6, 20, 0.55)`.
    outline: "rgba(8, 6, 20, 0.55)",
} as const;

export const CANVAS_FONT_FAMILY = `"Fredoka", "Segoe UI", Arial, sans-serif`;

export function canvasFont(size: number, weight: number = 700): string {
    return `${weight} ${size}px ${CANVAS_FONT_FAMILY}`;
}

export interface ResponsiveCanvas {
    ctx: CanvasRenderingContext2D;
    destroy: () => void;
    /** Current logical size (changes only for flexible-shape canvases). */
    size: { w: number; h: number };
}

/**
 * A canvas whose shape can change to suit the screen: the page fitter
 * (src/fit-game.ts) picks a width/height ratio between `min` and `max`
 * that best fills the space, and the logical size follows. `keep` is the
 * side that stays fixed in logical units ("h": a taller-or-wider view of
 * the same height, typical for side-on games; "w": same width, more or
 * less height, typical for top-down/vertical games). `onShape` runs with
 * the new logical size before the next render.
 */
export interface FlexShape {
    min: number;
    max: number;
    keep: "w" | "h" | "area";
    /** Round the changing side to a multiple of this (e.g. a grid cell). "area" keeps the
     *  original amount of space and reshapes it (arenas, wrap-around fields). */
    step?: number;
    onShape?: (w: number, h: number) => void;
}

/** Event the page fitter sends a flexible canvas with the chosen ratio. */
export const SHAPE_EVENT = "voidly-shape";

/**
 * These canvases are sized responsively by CSS (width: 100%, aspect-ratio,
 * a max-width), but a canvas's backing pixel buffer defaults to its HTML
 * width/height attributes — a fixed, low resolution that the browser then
 * has to blurrily upscale to fill the CSS box, worse on high-DPI/scaled
 * displays. This matches the backing buffer to the canvas's actual on-screen
 * size times devicePixelRatio so drawing stays crisp, while game code keeps
 * working in a fixed logical coordinate space (logicalWidth x logicalHeight)
 * via a scaled context transform. Re-syncs on window resize.
 */
export function setupResponsiveCanvas(
    canvas: HTMLCanvasElement,
    logicalWidth: number,
    logicalHeight: number,
    onResize?: () => void,
    flex?: FlexShape
): ResponsiveCanvas {
    const ctx = canvas.getContext("2d")!;
    const size = { w: logicalWidth, h: logicalHeight };
    const baseW = logicalWidth, baseH = logicalHeight;

    function resize(): void {
        const rect = canvas.getBoundingClientRect();
        const dpr = window.devicePixelRatio || 1;
        const displayWidth = rect.width || logicalWidth;
        const displayHeight = rect.height || logicalHeight;
        canvas.width = Math.max(1, Math.round(displayWidth * dpr));
        canvas.height = Math.max(1, Math.round(displayHeight * dpr));
        ctx.setTransform(canvas.width / logicalWidth, 0, 0, canvas.height / logicalHeight, 0, 0);
    }

    function onShapeEvent(e: Event): void {
        if (!flex) return;
        const ratio = Math.min(flex.max, Math.max(flex.min, (e as CustomEvent<number>).detail));
        const st = flex.step ?? 1;
        let w: number, h: number;
        if (flex.keep === "area") {
            // Same amount of play space, reshaped.
            const area = baseW * baseH;
            w = Math.round(Math.sqrt(area * ratio) / st) * st;
            h = Math.round(w / ratio / st) * st;
        } else {
            w = flex.keep === "h" ? Math.round((size.h * ratio) / st) * st : size.w;
            h = flex.keep === "w" ? Math.round(size.w / ratio / st) * st : size.h;
        }
        if (w === size.w && h === size.h) return;
        size.w = logicalWidth = w;
        size.h = logicalHeight = h;
        flex.onShape?.(w, h);
        resize();
        onResize?.();
    }
    if (flex) {
        canvas.dataset.flex = `${flex.min} ${flex.max}`;
        canvas.addEventListener(SHAPE_EVENT, onShapeEvent);
    }

    // Size the backing buffer immediately, but don't invoke onResize yet —
    // game state (score, entities, etc.) isn't initialized this early in
    // mount(), so the caller's own first render() call handles the first paint.
    resize();

    function handleWindowResize(): void {
        resize();
        onResize?.();
    }

    window.addEventListener("resize", handleWindowResize);

    // Late layout changes (the fitter resizing the canvas) also need a crisp
    // buffer. Resizing clears the canvas, so only games that repaint on
    // resize opt in (and only when the size really changed).
    const ro = new ResizeObserver(() => {
        if (!onResize) return;
        const r = canvas.getBoundingClientRect(), dpr = window.devicePixelRatio || 1;
        if (Math.abs(r.width * dpr - canvas.width) < 2 && Math.abs(r.height * dpr - canvas.height) < 2) return;
        resize();
        try { onResize(); } catch { /* game not fully set up yet */ }
    });
    ro.observe(canvas);

    return {
        ctx,
        size,
        destroy: () => {
            window.removeEventListener("resize", handleWindowResize);
            canvas.removeEventListener(SHAPE_EVENT, onShapeEvent);
            ro.disconnect();
        },
    };
}

interface ShapeOptions {
    fill: string | CanvasGradient;
    radius?: number;
    lineWidth?: number;
    outline?: string;
}

/** Filled rounded rect with a thick dark border — the button look (theme.css `button`), applied to a canvas shape. */
export function bubblyRect(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    w: number,
    h: number,
    opts: ShapeOptions
): void {
    const radius = Math.min(opts.radius ?? Math.min(w, h) * 0.3, Math.min(w, h) / 2);
    const lineWidth = opts.lineWidth ?? Math.min(4, Math.max(1.5, Math.min(w, h) * 0.1));

    ctx.save();
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, radius);
    ctx.fillStyle = opts.fill;
    ctx.fill();
    ctx.lineWidth = lineWidth;
    ctx.strokeStyle = opts.outline ?? CANVAS_COLORS.outline;
    ctx.stroke();
    ctx.restore();
}

/** Filled circle with a thick dark border, same button look as bubblyRect. */
export function bubblyCircle(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    r: number,
    opts: ShapeOptions
): void {
    const lineWidth = opts.lineWidth ?? Math.min(4, Math.max(1.5, r * 0.18));

    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fillStyle = opts.fill;
    ctx.fill();
    ctx.lineWidth = lineWidth;
    ctx.strokeStyle = opts.outline ?? CANVAS_COLORS.outline;
    ctx.stroke();
    ctx.restore();
}

/** Traces a custom path (e.g. ship/triangle) that the caller has already begun, filling + stroking it with the same button-style border. Caller must build the path first, then this closes+fills+strokes. */
export function bubblyPath(
    ctx: CanvasRenderingContext2D,
    opts: ShapeOptions & { close?: boolean }
): void {
    const lineWidth = opts.lineWidth ?? 3;
    if (opts.close !== false) ctx.closePath();
    ctx.fillStyle = opts.fill;
    ctx.fill();
    ctx.lineWidth = lineWidth;
    ctx.lineJoin = "round";
    ctx.strokeStyle = opts.outline ?? CANVAS_COLORS.outline;
    ctx.stroke();
}

/** Two-stop diagonal gradient (matches the 135deg linear-gradients used on buttons/discs throughout the CSS theme). */
export function diagonalGradient(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    w: number,
    h: number,
    colorLight: string,
    colorDark: string
): CanvasGradient {
    const g = ctx.createLinearGradient(x, y, x + w, y + h);
    g.addColorStop(0, colorLight);
    g.addColorStop(1, colorDark);
    return g;
}

/** Radial gradient useful for circular pieces (ball, apple, bullets, planets). */
export function radialGradient(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    r: number,
    colorLight: string,
    colorDark: string
): CanvasGradient {
    const g = ctx.createRadialGradient(cx - r * 0.3, cy - r * 0.3, r * 0.1, cx, cy, r);
    g.addColorStop(0, colorLight);
    g.addColorStop(1, colorDark);
    return g;
}

/** Lightens (positive percent) or darkens (negative percent) a hex color — handy for deriving a gradient pair from a single base color. */
export function shade(hex: string, percent: number): string {
    const num = parseInt(hex.replace("#", ""), 16);
    let r = (num >> 16) & 0xff;
    let g = (num >> 8) & 0xff;
    let b = num & 0xff;
    const target = percent < 0 ? 0 : 255;
    const p = Math.min(Math.abs(percent), 100) / 100;
    r = Math.round((target - r) * p) + r;
    g = Math.round((target - g) * p) + g;
    b = Math.round((target - b) * p) + b;
    return `#${((1 << 24) + (r << 16) + (g << 8) + b).toString(16).slice(1)}`;
}

/** Rounded-rect panel background (score bars, board backing, etc.), matching .game-popup-card. */
export function bubblyPanel(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    w: number,
    h: number,
    opts?: { fill?: string; outline?: string; radius?: number; lineWidth?: number }
): void {
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, opts?.radius ?? 10);
    ctx.fillStyle = opts?.fill ?? "rgba(26, 22, 51, 0.85)";
    ctx.fill();
    ctx.lineWidth = opts?.lineWidth ?? 2.5;
    ctx.strokeStyle = opts?.outline ?? CANVAS_COLORS.purple;
    ctx.stroke();
    ctx.restore();
}
