// Emoji look the same on every device: the app ships its own emoji font
// ("Voidly Emoji", Twemoji artwork, declared in theme.css with a unicode-range
// so it's only ever used for emoji). Pages and games pick it up from their
// font lists; this file covers the two places CSS can't reach:
//  - text drawn on canvases, whose fonts are set in code (`ctx.font = ...`), and
//  - having the font ready before the first game draws, since a canvas that
//    draws an emoji before the font has loaded keeps the device's own emoji.

const FAMILY = '"Voidly Emoji"';
// "[style weight] size[/line-height] families": everything up to the size, then the families.
const SHORTHAND = /^(.*?\d*\.?\d+(?:px|pt|pc|em|rem|ex|ch|vw|vh|vmin|vmax|%|cm|mm|in|q)(?:\s*\/\s*\S+)?\s+)(.+)$/i;

/** Puts the emoji font at the front of a canvas font string. */
export function withEmoji(font: string): string {
    if (font.includes("Voidly Emoji")) return font;
    const m = SHORTHAND.exec(font.trim());
    return m ? `${m[1]}${FAMILY}, ${m[2]}` : font;
}

function patch(proto: { font: string } | undefined): void {
    if (!proto) return;
    const d = Object.getOwnPropertyDescriptor(proto, "font");
    if (!d?.set || !d.get) return;
    const set = d.set, get = d.get;
    Object.defineProperty(proto, "font", {
        configurable: true,
        enumerable: d.enumerable,
        get() { return get.call(this); },
        set(value: string) { set.call(this, typeof value === "string" ? withEmoji(value) : value); },
    });
}

// Runs as soon as this file loads (it's the first thing main.ts imports), so
// even games that prepare drawings when they load get the emoji font.
patch(window.CanvasRenderingContext2D?.prototype);
if (typeof OffscreenCanvasRenderingContext2D !== "undefined") patch(OffscreenCanvasRenderingContext2D.prototype);

/** Resolves when the emoji font is ready (or after a short wait). */
export const emojiReady: Promise<void> = !document.fonts?.load
    ? Promise.resolve()
    : Promise.race([
        document.fonts.load(`16px ${FAMILY}`, "\u{1F600}").then(() => undefined, () => undefined),
        // Usually instant (it's cached after the first visit); don't hold the app up for long if not.
        new Promise<void>((r) => setTimeout(r, 1500)),
    ]);
