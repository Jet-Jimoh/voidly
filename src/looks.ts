// How each game's page looks: its colours, what its buttons are made of, its
// lettering and the pattern behind it. theme.css still sets the sizes and
// spacing; this repaints it. A game that styles itself completely (Airline
// Captain) has no entry here.
//
// Only a few colours are picked by hand. Text colours are worked out from
// them, so words stay readable on every background.

type Material = "pixel" | "wood" | "paper" | "neon" | "steel" | "toy" | "felt" | "scroll" | "sport" | "cosy";
type Pattern = "" | "stripes" | "grid" | "dots" | "stars" | "planks" | "checks" | "waves" | "scan" | "hazard";
/** Material, background top and bottom, pattern, panel, main colour, second colour, colour of the "start" button. */
type Look = [Material, string, string, Pattern, string, string, string, string];

const LOOKS: Record<string, Look> = {
    "game-night": ["felt", "#4a1d24", "#240d14", "dots", "#35141b", "#c9973f", "#8c2f39", "#c9973f"],
    "puzzlemania": ["toy", "#fff3d6", "#ffd9ec", "dots", "#fffdf7", "#7c4fe0", "#0f9f97", "#ef4f7a"],
    "jigsaw": ["wood", "#5b3a24", "#2e1c10", "planks", "#3a2616", "#f3d9a8", "#7fd1b0", "#e0794a"],
    "chess": ["wood", "#3b2a1e", "#1c130d", "planks", "#2b1e15", "#b98249", "#7d8f58", "#b98249"],

    "shuffle-soccer": ["sport", "#1f7a3f", "#145c2e", "stripes", "#0f4623", "#ffffff", "#ffd23f", "#ffd23f"],
    "bounce-soccer": ["toy", "#8fdcff", "#d5f5c4", "", "#f7fdff", "#1677d2", "#f2a900", "#e8403a"],
    "retro-soccer": ["pixel", "#1c6b34", "#0e4220", "stripes", "#0b3419", "#f5f5e8", "#ffe14d", "#e63946"],
    "retro-football": ["pixel", "#6b3f1f", "#2f4d1f", "stripes", "#24170c", "#f0c9a0", "#f7e9c9", "#d9532c"],
    "bowling": ["sport", "#5a2a6b", "#241038", "planks", "#2c1340", "#ff8fc7", "#5fe0e6", "#ff5c8a"],
    "ring-out": ["toy", "#ff9a5c", "#c2304f", "", "#4b1230", "#ffd23f", "#59c8ff", "#ff5a4f"],
    "creature-catcher": ["cosy", "#c9efb0", "#7fcf9a", "dots", "#f6fdeb", "#2f8f4e", "#e58a1f", "#d9483b"],
    "farm-life": ["cosy", "#bfe6f5", "#cfe3a0", "", "#fff8e6", "#8a5a2b", "#5f9c36", "#5f9c36"],
    "dig-build": ["pixel", "#79b8e6", "#6a4a2f", "", "#3a2a1c", "#8fce5a", "#d9b382", "#5fae3a"],
    "domination-front": ["steel", "#2c3f36", "#141f1b", "grid", "#1c2a25", "#9cc27a", "#d8b45a", "#c8543c"],
    "tower-defense": ["steel", "#5d7b4c", "#2d4028", "", "#22301f", "#e0b84c", "#8fb7d9", "#d2603a"],
    "red-colony": ["steel", "#b5532f", "#4a1c14", "dots", "#331611", "#ffb27a", "#7fd6d0", "#f07b3f"],
    "corsair-tides": ["scroll", "#1f6f8b", "#0d3547", "waves", "#f3e4c0", "#8a4b1f", "#1b6a80", "#a52f2a"],
    "rough-ride": ["steel", "#e0a458", "#8a4f2a", "hazard", "#2c2018", "#ffc93c", "#8fd3e8", "#e8502f"],
    "grapple-swing": ["neon", "#2a1b4a", "#c4506a", "", "#1d1338", "#ffb35c", "#7be0ff", "#ff6b81"],
    "crowd-rush": ["toy", "#bfe9ff", "#fff1c9", "", "#ffffff", "#2a86ff", "#ff9d1e", "#ff4d5e"],
    "pool": ["wood", "#0f5a3c", "#07301f", "", "#3a2114", "#d9a45b", "#3fae78", "#c23a2e"],
    "sky-ace": ["steel", "#8cc4e0", "#e8d5a8", "", "#33424f", "#f0c96a", "#a9d3ea", "#d5492f"],
    "star-clicker": ["neon", "#1b1038", "#070312", "stars", "#170d30", "#ffcf4d", "#c08bff", "#ff8a3d"],
    "fairway": ["sport", "#a9ddf5", "#7cc26a", "", "#f9fff3", "#1f7a45", "#2c7fb8", "#d9483b"],
    "deep-cast": ["cosy", "#a7dcea", "#1f6d8c", "waves", "#0f4258", "#ffd27a", "#8fe3d8", "#ff7f5c"],
    "turbo-karts": ["sport", "#ff9e4a", "#d13c5c", "checks", "#2a1230", "#ffe14d", "#58d4ff", "#ff3f4f"],
    "night-survivors": ["scroll", "#16202b", "#06090d", "", "#111a22", "#ffb84d", "#7fa8b8", "#c2452d"],
    "arrow-brawl": ["wood", "#7fc7a4", "#2f5a48", "", "#2b2117", "#e8c07a", "#9fd6b4", "#c9452f"],
    "pixel-peak": ["pixel", "#7ec8f0", "#3f6fb5", "", "#1b2a4a", "#ffd84d", "#8be0a0", "#ff5d73"],
    "bullseye": ["wood", "#dcecc0", "#8fb56a", "", "#fbf4e2", "#a2341f", "#2f6f9f", "#a2341f"],
    "orb-merge": ["neon", "#14204a", "#050817", "stars", "#0f1838", "#7fb0ff", "#ffb86b", "#c77dff"],
    "void-runner": ["neon", "#200a3a", "#06020f", "scan", "#16082a", "#ff5fd2", "#4de8ff", "#ff5fd2"],
    "space-dino": ["pixel", "#2b2350", "#0f0b22", "stars", "#1a1538", "#8ff0a4", "#ffd166", "#6fdc8c"],
    "tank-duel": ["steel", "#a9a878", "#5c6040", "", "#2d3122", "#d3cf8a", "#e89a4a", "#c9512f"],
    "mini-golf": ["toy", "#baf0c0", "#7fd6b8", "checks", "#f8fff6", "#138a56", "#e0457b", "#f26b3a"],
    "basketball": ["sport", "#d98841", "#8f4a1c", "planks", "#3a1c0d", "#ffb066", "#fff0dc", "#ef5a24"],
    "snake": ["pixel", "#2c4a1a", "#13240c", "grid", "#1b3010", "#a6d94a", "#e8e06a", "#e2553d"],
    "tetris": ["pixel", "#12183a", "#05070f", "grid", "#0b0f26", "#38d6e8", "#ffd23f", "#ef476f"],
    "rock-blaster": ["pixel", "#0a0a0f", "#000000", "stars", "#0c0c12", "#f0f0f0", "#8f9bff", "#ffffff"],
    "sky-dodger": ["toy", "#7cc9ff", "#e6f6ff", "", "#ffffff", "#1a6fc4", "#e58a00", "#f0564a"],
    "pong": ["pixel", "#111111", "#000000", "scan", "#0d0d0d", "#f2f2f2", "#9adf9a", "#f2f2f2"],
    "road-hopper": ["pixel", "#8ed081", "#4f9c55", "", "#24332a", "#ffe066", "#8fd8ff", "#ff6b4a"],
    "galaxy-swarm": ["pixel", "#0a0620", "#000005", "stars", "#0f0a2a", "#7dff7a", "#ff6bd6", "#ffd23f"],
    "air-hockey": ["neon", "#0c2a4a", "#04101f", "grid", "#0a1f38", "#5fd8ff", "#ff6b7a", "#ff4d5e"],
    "bottle-flip": ["cosy", "#fde8c8", "#f2c48f", "", "#fffaf0", "#2563eb", "#ef4444", "#2563eb"],
    "stack-tower": ["toy", "#ffd6e8", "#b9d7ff", "", "#ffffff", "#7c4fe0", "#ff6f91", "#ff6f91"],
    "knife-flip": ["cosy", "#e3f2f1", "#b9dcd8", "", "#f7fbfa", "#0f766e", "#e53935", "#0f766e"],
    "rail-rush": ["toy", "#bde8a5", "#7cc35f", "", "#fbfff7", "#1e293b", "#ef4444", "#16a34a"],
    "paper-plane": ["cosy", "#d6efff", "#a5d8f7", "", "#f8fcff", "#0369a1", "#f97316", "#0369a1"],
    "snowboard-down": ["cosy", "#e0f2fe", "#f8fafc", "", "#ffffff", "#0369a1", "#f97316", "#2563eb"],
    "traffic-jam": ["toy", "#e2e8f0", "#cbd5e1", "", "#ffffff", "#e11d48", "#2563eb", "#475569"],
    "word-search": ["cosy", "#fef3c7", "#fde68a", "", "#fffdf5", "#f43f5e", "#3b82f6", "#78350f"],
    "harbour-master": ["wood", "#bfe6f7", "#7cc4e6", "", "#fffaf0", "#1e3a5f", "#e2483d", "#14a39a"],
    "zoo-keeper": ["cosy", "#d9f2c4", "#f2e2b8", "dots", "#fffbef", "#3f9a3a", "#e8a33a", "#7a5230"],
    "world-guesser": ["steel", "#1d4e6e", "#0d2236", "grid", "#13283a", "#5fc4f0", "#7ed98a", "#ef5a3c"],
    "globe-glow": ["neon", "#141a4a", "#05060f", "stars", "#0f1433", "#6fa8ff", "#ffb347", "#ff5a4f"],
    "border-hop": ["steel", "#0f4c5c", "#071521", "grid", "#0f2a38", "#22d3ee", "#fbbf24", "#fb7185"],
    "flop-hoops": ["toy", "#ffcf8f", "#9fd3ff", "", "#fffaf2", "#2563eb", "#ea580c", "#7c2d12"],
    "ball-blast": ["toy", "#2f2a72", "#e8688f", "", "#201c52", "#ffcf3f", "#6be0ff", "#ff5470"],

    "connect-four": ["toy", "#dbeaff", "#a9c9ff", "dots", "#ffffff", "#1f56d8", "#d99a00", "#e23a3a"],
    "reversi": ["wood", "#1f5a3a", "#0d2e1d", "", "#14402a", "#e8dcc0", "#8fcf9f", "#e8dcc0"],
    "battleship": ["steel", "#3c6f8f", "#12304a", "waves", "#14314a", "#9fd3f0", "#f0b45a", "#d8503c"],
    "uno": ["toy", "#d8232f", "#7f0f1f", "", "#4a0a14", "#ffd21f", "#4fc3ff", "#2fa84f"],
    "blackjack": ["felt", "#0f5a3a", "#052a1b", "", "#0a3d28", "#e2be6a", "#c23a3a", "#e2be6a"],
    "solitaire": ["felt", "#1a6b48", "#0a3a27", "", "#0d4a32", "#f0e0b0", "#d2544a", "#f0e0b0"],

    "sudoku": ["paper", "#f4f1e6", "#e6e0cc", "grid", "#fffef8", "#2b4c8c", "#a8552c", "#2b4c8c"],
    "crossmath": ["paper", "#eaf4ea", "#d2e6d8", "grid", "#fcfffb", "#1f7a5a", "#b0672a", "#1f7a5a"],
    "wordle": ["paper", "#ffffff", "#eceff1", "", "#ffffff", "#4d8a48", "#a88a1c", "#30383d"],
    "hangman": ["scroll", "#27443a", "#14271f", "", "#1d362d", "#f4f1de", "#f2cc8f", "#e07a5f"],
    "2048": ["paper", "#faf8ef", "#efe6d6", "", "#f3eadd", "#8f7a66", "#c9711f", "#e06a2b"],
    "mastermind": ["wood", "#4a2f22", "#1f130d", "planks", "#301e15", "#e0a860", "#7fc8b0", "#c9502f"],
    "minesweeper": ["pixel", "#c4c8cc", "#9aa3aa", "", "#e4e6e8", "#2456b0", "#2f7d3a", "#c62828"],
    "sliding-puzzle": ["wood", "#f0dcb8", "#cfa770", "planks", "#fbefd6", "#8a4f22", "#3f7d6a", "#8a4f22"],
    "lights-out": ["neon", "#1c1a10", "#050503", "", "#15130b", "#ffd84d", "#ff9f43", "#ffd84d"],
    "matching": ["toy", "#d9f5f0", "#ffe3d3", "dots", "#fffefb", "#0f8f86", "#e0567a", "#f07a3a"],
    "block-fit": ["toy", "#23305c", "#131a38", "grid", "#1a2348", "#ffb23f", "#67d0ff", "#ff6b6b"],
    "color-sort": ["cosy", "#efe6ff", "#d6ecff", "", "#ffffff", "#6a4fd0", "#d64f8c", "#1f9f8a"],
};

// --- Colours -----------------------------------------------------------------

type Rgb = [number, number, number];
const rgb = (hex: string): Rgb => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as Rgb;
const hexOf = (c: Rgb): string => `#${c.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("")}`;
const mix = (a: string, b: string, t: number): string => { const x = rgb(a), y = rgb(b); return hexOf(x.map((v, i) => v + (y[i] - v) * t) as Rgb); };
const light = (hex: string): number => {
    const [r, g, b] = rgb(hex).map((v) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: string, b: string): number => { const x = light(a), y = light(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
/** Moves `color` towards white or black until it can be read on all of `on`. */
function readable(color: string, on: string[], least = 4.6): string {
    const worst = (c: string): number => Math.min(...on.map((o) => contrast(c, o)));
    const goal = worst("#ffffff") > worst("#101010") ? "#ffffff" : "#101010";
    for (let t = 0; t < 1; t += 0.08) { const c = mix(color, goal, t); if (worst(c) >= least) return c; }
    return goal;
}

// --- Materials and patterns ----------------------------------------------------

const PIXEL_FONT = `"Voidly Emoji", ui-monospace, "Cascadia Mono", Consolas, "Roboto Mono", Menlo, monospace`, SERIF = `"Voidly Emoji", Georgia, "Iowan Old Style", "Times New Roman", serif`;
const CSS: Record<Material, { font?: string; radius: string; edge: string; css: string }> = {
    pixel: { font: PIXEL_FONT, radius: "0px", edge: "3px", css: `
        BTN { border: 3px solid var(--k-edge); box-shadow: inset -3px -3px 0 rgba(0,0,0,.28), inset 3px 3px 0 rgba(255,255,255,.35); font-size: clamp(0.8rem, 0.72rem + 0.35vw, 0.98rem); letter-spacing: -0.02em; font-weight: 700; }
        BTN:active { transform: none; box-shadow: inset 3px 3px 0 rgba(0,0,0,.3); }
        h1 { text-transform: uppercase; letter-spacing: 0.06em; font-size: clamp(1.2rem, 0.9rem + 1.5vw, 1.9rem); text-shadow: 3px 3px 0 var(--k-shade); }
        p { font-size: clamp(0.78rem, 0.7rem + 0.35vw, 0.92rem); }` },
    wood: { font: SERIF, radius: "8px", edge: "3px", css: `
        BTN { border: 2px solid rgba(0,0,0,.45); border-radius: 8px; background-image: repeating-linear-gradient(96deg, rgba(0,0,0,.07) 0 2px, transparent 2px 9px), linear-gradient(rgba(255,255,255,.22), rgba(0,0,0,.12)); box-shadow: inset 0 1px 0 rgba(255,255,255,.35), 0 3px 5px rgba(0,0,0,.4); font-weight: 700; }
        BTN:active { transform: translateY(2px); box-shadow: inset 0 2px 5px rgba(0,0,0,.4); }
        h1 { letter-spacing: 0; }` },
    paper: { radius: "4px", edge: "2px", css: `
        BTN { border: 2px solid currentColor; border-radius: 4px; box-shadow: none; }
        BTN:active { transform: none; box-shadow: none; filter: brightness(.92); }
        h1 { font-family: ${SERIF}; letter-spacing: 0; }` },
    neon: { radius: "14px", edge: "2px", css: `
        BTN { border: 2px solid var(--b); border-radius: 999px; background: color-mix(in srgb, var(--b) 16%, var(--bg-panel)); color: var(--b-text); box-shadow: 0 0 14px color-mix(in srgb, var(--b) 45%, transparent), inset 0 0 10px color-mix(in srgb, var(--b) 25%, transparent); }
        BTN:active { transform: scale(.97); box-shadow: 0 0 5px var(--b); }
        h1 { text-shadow: 0 0 18px var(--k-glow); font-weight: 600; }` },
    steel: { radius: "3px", edge: "3px", css: `
        BTN { border: 2px solid rgba(0,0,0,.5); border-radius: 0; clip-path: polygon(9px 0, 100% 0, 100% calc(100% - 9px), calc(100% - 9px) 100%, 0 100%, 0 9px); box-shadow: none; background-image: linear-gradient(rgba(255,255,255,.22), transparent 45%, rgba(0,0,0,.2)); font-weight: 700; }
        BTN:active { transform: none; box-shadow: none; filter: brightness(.85); }
        h1 { text-transform: uppercase; letter-spacing: 0.08em; font-size: clamp(1.3rem, 0.95rem + 1.6vw, 2rem); }` },
    toy: { radius: "22px", edge: "3px", css: `
        BTN { border: 0; border-radius: 18px; box-shadow: 0 5px 0 color-mix(in srgb, var(--b) 62%, #000), inset 0 -3px 0 rgba(0,0,0,.08), inset 0 4px 0 rgba(255,255,255,.3); }
        BTN:active { transform: translateY(5px); box-shadow: 0 0 0 transparent, inset 0 4px 0 rgba(255,255,255,.2); }
        h1 { font-weight: 700; }` },
    felt: { font: SERIF, radius: "10px", edge: "2px", css: `
        BTN { border: 1.5px solid rgba(255,240,200,.55); border-radius: 999px; box-shadow: 0 3px 8px rgba(0,0,0,.4); background-image: linear-gradient(rgba(255,255,255,.2), rgba(0,0,0,.14)); font-weight: 700; }
        BTN:active { transform: translateY(1px); box-shadow: 0 1px 3px rgba(0,0,0,.4); }
        h1 { letter-spacing: 0.02em; }` },
    scroll: { font: SERIF, radius: "4px", edge: "3px", css: `
        BTN { border: 2px solid var(--k-edge); border-radius: 3px 9px 4px 10px; box-shadow: 2px 3px 0 rgba(0,0,0,.3); font-weight: 700; }
        BTN:active { transform: translate(1px, 2px); box-shadow: 1px 1px 0 rgba(0,0,0,.3); }
        h1 { font-style: italic; letter-spacing: 0; }` },
    sport: { radius: "6px", edge: "3px", css: `
        BTN { border: 0; border-radius: 4px; border-bottom: 4px solid color-mix(in srgb, var(--b) 60%, #000); box-shadow: none; font-weight: 700; font-style: italic; }
        BTN:active { transform: translateY(2px); box-shadow: none; }
        h1 { font-style: italic; font-weight: 700; text-transform: uppercase; letter-spacing: 0.01em; }` },
    cosy: { radius: "18px", edge: "2px", css: `
        BTN { border: 2px solid color-mix(in srgb, var(--b) 72%, #000); border-radius: 14px; box-shadow: 0 2px 0 color-mix(in srgb, var(--b) 72%, #000); }
        BTN:active { transform: translateY(2px); box-shadow: none; }
        h1 { font-weight: 600; letter-spacing: 0; }` },
};

/** Buttons that are controls, not squares on a board or pictures: only these get the material's shape. */
const CONTROLS = ":is(button:not([class]), .btn-danger, .btn-secondary, .mode-btn, .panel-btn, .progress-reset-btn, .lb-side button, .controls-row > button)";

const pattern = (p: Pattern, line: string): string => ({
    "": "",
    stripes: `repeating-linear-gradient(90deg, ${line} 0 90px, transparent 90px 180px)`,
    grid: `repeating-linear-gradient(0deg, ${line} 0 1px, transparent 1px 34px), repeating-linear-gradient(90deg, ${line} 0 1px, transparent 1px 34px)`,
    dots: `radial-gradient(${line} 3px, transparent 3.6px) 0 0 / 38px 38px`,
    stars: `radial-gradient(rgba(255,255,255,.75) 1px, transparent 1.6px) 0 0 / 97px 83px, radial-gradient(rgba(255,255,255,.45) 1px, transparent 1.6px) 31px 47px / 61px 71px, radial-gradient(rgba(255,255,255,.6) 1.4px, transparent 2px) 11px 19px / 173px 149px`,
    planks: `repeating-linear-gradient(0deg, rgba(0,0,0,.2) 0 2px, transparent 2px 74px), repeating-linear-gradient(2deg, ${line} 0 1px, transparent 1px 11px)`,
    checks: `repeating-conic-gradient(${line} 0 25%, transparent 0 50%) 0 0 / 76px 76px`,
    waves: `radial-gradient(circle at 50% 135%, transparent 41px, ${line} 42px 45px, transparent 46px) 0 0 / 74px 34px`,
    scan: `repeating-linear-gradient(0deg, ${line} 0 1px, transparent 1px 4px)`,
    hazard: `linear-gradient(transparent, transparent calc(100% - 18px), rgba(0,0,0,.55) calc(100% - 18px)), repeating-linear-gradient(135deg, rgba(0,0,0,.14) 0 26px, transparent 26px 52px)`,
})[p];

/** The style sheet that dresses a game's page, or nothing if it dresses itself. */
export function lookCss(path: string): string {
    const look = LOOKS[path.slice(1)];
    if (!look) return "";
    const [material, top, bottom, back, panel, main, second, go] = look, m = CSS[material], dark = light(panel) < 0.2;
    const alt = mix(panel, dark ? "#ffffff" : "#000000", dark ? 0.08 : 0.06), ink = readable(dark ? "#fbf7ef" : "#231c17", [panel, alt], 7);
    const pageInk = readable(light(mix(top, bottom, 0.3)) < 0.25 ? "#ffffff" : "#1b1714", [top, mix(top, bottom, 0.45)], 4.6);
    const faces = [panel, alt];
    const on = (fill: string): string => (contrast("#ffffff", fill) >= 3.4 ? "#ffffff" : "#17130f");
    const btn = (fill: string): string => `--b: ${fill}; --b-text: ${readable(fill, [mix(panel, fill, 0.16)])}; background-color: ${fill}; color: ${on(fill)};`;
    const line = pattern(back, light(top) < 0.25 ? "rgba(255,255,255,.055)" : "rgba(0,0,0,.05)");
    // A neutral button behind the bright one, made from the main colour.
    const plain = material === "neon" ? main : dark ? mix(main, panel, 0.42) : mix(main, "#ffffff", 0.08);
    return `
    :host {
        --bg-void: ${mix(panel, dark ? "#000000" : "#6b5c4a", dark ? 0.35 : 0.14)}; --bg-deep: ${mix(panel, dark ? "#000000" : "#6b5c4a", dark ? 0.18 : 0.07)}; --bg-panel: ${panel}; --bg-panel-alt: ${alt};
        --border-soft: ${mix(panel, ink, 0.22)};
        --accent-purple: ${main}; --accent-purple-dim: ${dark ? mix(main, panel, 0.45) : main}; --accent-purple-light: ${readable(main, faces)};
        --accent-blue: ${second}; --accent-blue-light: ${readable(second, faces)}; --accent-cyan: ${readable(second, faces)}; --accent-pink: ${go};
        --text-primary: ${ink}; --text-secondary: ${readable(mix(ink, panel, 0.3), faces)}; --text-dim: ${readable(mix(ink, panel, 0.45), faces, 3.6)};
        --success: ${readable("#2fae6b", faces)}; --warning: ${readable("#e2a21a", faces)}; --danger: ${readable("#e5484d", faces)};
        --shadow-glow: ${material === "neon" ? `0 0 22px color-mix(in srgb, ${main} 45%, transparent)` : "0 8px 22px rgba(0,0,0,.28)"}; --press-shadow: rgba(0,0,0,.35);
        --k-edge: ${dark ? "#000000" : "#2b2118"}; --k-shade: ${mix(top, "#000000", 0.55)}; --k-glow: ${main};
        ${m.font ? `--font-main: ${m.font};` : ""}
        font-family: var(--font-main);
        color: ${ink};
        background: ${line ? `${line}, ` : ""}linear-gradient(${top}, ${bottom});
    }
    .page-shell { --radius: ${m.radius}; --border-width: ${m.edge}; }
    /* Words straight on the page, not on a panel. */
    .page-shell > :is(h1, p, div:not([class]), .high-score), .page-shell > .controls-row > :is(p, span), .page-shell > .hud > :is(p, span, div:not([class])) { color: ${pageInk}; }
    h1 { background: none; color: ${pageInk}; -webkit-text-stroke: 0; }
    button { ${btn(plain)} background-image: none; }
    button.btn-danger { ${btn(go)} background-image: none; }
    button.btn-secondary { ${btn(material === "neon" ? second : dark ? mix(second, panel, 0.25) : second)} background-image: none; }
    ${m.css.replace(/BTN/g, CONTROLS)}
    .lb-game { color: ${ink}; }
    .game-popup { background: linear-gradient(color-mix(in srgb, ${main} 12%, ${panel}), ${panel}); }
    `;
}
