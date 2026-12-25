// On-screen joystick + action buttons, overlaid semi-transparently on a
// game's canvas. Shown only on touch screens (coarse pointer, or as soon as
// the player touches the screen) so mouse/keyboard players get an
// unobstructed view.
//
// Layout: each side ("left"/"right") can hold a joystick in its bottom
// corner and buttons fanning inward from it. One-player games usually put
// the stick on the left and the buttons on the right; two-player games give
// each player a side with both.

export interface PadButton {
    label: string;
    aria: string;
    onDown?: () => void;
    onUp?: () => void;
    /** "main" is the big primary button (jump/fire); "small" for secondary. */
    size?: "main" | "small";
}

export interface PadSide {
    stick?: {
        /** x, y in -1..1 (up is negative y), with a small dead zone. */
        onMove: (x: number, y: number) => void;
        axes?: "x" | "y" | "xy";
    };
    buttons?: PadButton[];
}

export interface TouchPad {
    destroy: () => void;
}

/** Thresholded directions from a stick vector, for games that think in arrow keys. */
export function stickDirs(x: number, y: number, t = 0.35): { left: boolean; right: boolean; up: boolean; down: boolean } {
    return { left: x < -t, right: x > t, up: y < -t, down: y > t };
}

const DEAD_ZONE = 0.18;

const PAD_CSS = `
.tpad {
    position: absolute;
    inset: 0;
    pointer-events: none;
    z-index: 1; /* under the game's menu screens (z-index 2) */
    display: none;
}
.tpad.show { display: block; }
.tpad-stick, .tpad-btn {
    position: absolute;
    pointer-events: auto;
    touch-action: none;
    user-select: none;
    -webkit-user-select: none;
    -webkit-tap-highlight-color: transparent;
}
.tpad-stick {
    width: clamp(86px, 21cqw, 136px);
    aspect-ratio: 1;
    bottom: 5%;
    border-radius: 50%;
    background: radial-gradient(circle, rgba(255, 255, 255, 0.10), rgba(255, 255, 255, 0.04));
    border: 2px solid rgba(255, 255, 255, 0.35);
    opacity: 0.6;
}
.tpad-stick.active { opacity: 0.85; }
.tpad-knob {
    position: absolute;
    left: 50%;
    top: 50%;
    width: 44%;
    aspect-ratio: 1;
    margin: -22% 0 0 -22%;
    border-radius: 50%;
    background: radial-gradient(circle at 35% 35%, rgba(255, 255, 255, 0.85), rgba(167, 139, 250, 0.75));
    box-shadow: 0 2px 8px rgba(0, 0, 0, 0.4);
    pointer-events: none;
}
.tpad-btn {
    display: flex;
    align-items: center;
    justify-content: center;
    width: clamp(54px, 12cqw, 84px);
    aspect-ratio: 1;
    margin: 0;
    padding: 0;
    min-height: 0;
    border-radius: 50%;
    border: 2px solid rgba(255, 255, 255, 0.45);
    background: rgba(139, 92, 246, 0.45);
    color: #fff;
    font: 700 clamp(0.8rem, 2.6cqw, 1.2rem) "Fredoka", "Segoe UI", sans-serif;
    text-shadow: 0 1px 3px rgba(0, 0, 0, 0.6);
    box-shadow: none;
    opacity: 0.6;
}
.tpad-btn.main {
    width: clamp(68px, 15cqw, 104px);
    background: rgba(52, 229, 176, 0.45);
}
.tpad-btn.pressed {
    opacity: 0.9;
    transform: scale(0.94);
}
`;

/** Builds the overlay inside `host` (the game's .canvas-wrap). */
export function createTouchPad(shadow: ShadowRoot, host: HTMLElement, sides: { left?: PadSide; right?: PadSide }): TouchPad {
    if (!shadow.querySelector("style[data-tpad]")) {
        const style = document.createElement("style");
        style.dataset.tpad = "";
        style.textContent = PAD_CSS;
        shadow.appendChild(style);
    }
    if (getComputedStyle(host).position === "static") host.style.position = "relative";
    const root = document.createElement("div");
    root.className = "tpad";
    host.appendChild(root);
    const cleanups: (() => void)[] = [];

    for (const side of ["left", "right"] as const) {
        const spec = sides[side];
        if (!spec) continue;
        if (spec.stick) addStick(root, side, spec.stick, cleanups);
        spec.buttons?.forEach((b, i) => addButton(root, side, b, i, !!spec.stick, cleanups));
    }

    // Only on touch screens: right away for coarse pointers, or on first touch.
    const coarse = typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches;
    if (coarse) root.classList.add("show");
    const onFirstTouch = (e: PointerEvent): void => {
        if (e.pointerType === "touch") root.classList.add("show");
    };
    window.addEventListener("pointerdown", onFirstTouch, true);

    return {
        destroy: () => {
            window.removeEventListener("pointerdown", onFirstTouch, true);
            cleanups.forEach((c) => c());
            root.remove();
        },
    };
}

function addStick(root: HTMLElement, side: "left" | "right", stick: NonNullable<PadSide["stick"]>, cleanups: (() => void)[]): void {
    const base = document.createElement("div");
    base.className = "tpad-stick";
    base.setAttribute("role", "slider");
    base.setAttribute("aria-label", "Joystick");
    base.style[side] = "3%";
    const knob = document.createElement("div");
    knob.className = "tpad-knob";
    base.appendChild(knob);
    root.appendChild(base);

    let pointerId: number | null = null;
    const axes = stick.axes ?? "xy";

    const update = (e: PointerEvent): void => {
        const r = base.getBoundingClientRect();
        const radius = r.width / 2;
        let dx = (e.clientX - (r.left + radius)) / radius;
        let dy = (e.clientY - (r.top + radius)) / radius;
        if (axes === "x") dy = 0;
        if (axes === "y") dx = 0;
        const len = Math.hypot(dx, dy);
        if (len > 1) { dx /= len; dy /= len; }
        knob.style.transform = `translate(${dx * radius * 0.62}px, ${dy * radius * 0.62}px)`;
        const out = (v: number): number => (Math.abs(v) < DEAD_ZONE ? 0 : v);
        stick.onMove(out(dx), out(dy));
    };
    const release = (): void => {
        pointerId = null;
        base.classList.remove("active");
        knob.style.transform = "";
        stick.onMove(0, 0);
    };
    base.addEventListener("pointerdown", (e) => {
        e.preventDefault();
        e.stopPropagation();
        pointerId = e.pointerId;
        base.setPointerCapture(e.pointerId);
        base.classList.add("active");
        update(e);
    });
    base.addEventListener("pointermove", (e) => { if (e.pointerId === pointerId) update(e); });
    base.addEventListener("pointerup", (e) => { if (e.pointerId === pointerId) release(); });
    base.addEventListener("pointercancel", (e) => { if (e.pointerId === pointerId) release(); });
    base.addEventListener("lostpointercapture", (e) => { if (e.pointerId === pointerId) release(); });
    cleanups.push(() => { if (pointerId !== null) release(); });
}

function addButton(root: HTMLElement, side: "left" | "right", b: PadButton, index: number, besideStick: boolean, cleanups: (() => void)[]): void {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `tpad-btn${b.size === "small" ? "" : index === 0 ? " main" : ""}`;
    btn.textContent = b.label;
    btn.setAttribute("aria-label", b.aria);
    // Buttons fan inward from the corner (or from beside the stick) in a gentle arc.
    const start = besideStick ? "3% + clamp(86px, 21cqw, 136px) + 10px" : "3%";
    btn.style[side] = `calc(${start} + ${index} * clamp(60px, 13.5cqw, 92px))`;
    btn.style.bottom = `calc(5% + ${besideStick ? 0 : index} * clamp(18px, 4cqw, 30px))`;
    root.appendChild(btn);

    let down = false;
    const press = (e: PointerEvent): void => {
        e.preventDefault();
        e.stopPropagation();
        btn.setPointerCapture(e.pointerId);
        if (down) return;
        down = true;
        btn.classList.add("pressed");
        b.onDown?.();
    };
    const release = (): void => {
        if (!down) return;
        down = false;
        btn.classList.remove("pressed");
        b.onUp?.();
    };
    btn.addEventListener("pointerdown", press);
    btn.addEventListener("pointerup", release);
    btn.addEventListener("pointercancel", release);
    btn.addEventListener("lostpointercapture", release);
    btn.addEventListener("contextmenu", (e) => e.preventDefault());
    cleanups.push(release);
}
