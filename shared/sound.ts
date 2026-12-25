// Small sound-effect engine. Most UI sounds are synthesized on the fly (Web
// Audio oscillators — no files to fetch/bundle), but the button click uses a
// real recorded clip (public/sounds/button-pop.mp3) for a crisper, more
// tactile pop; it's decoded into an AudioBuffer once and replayed via a new
// BufferSource per click so rapid clicks can overlap instead of cutting each
// other off. Games can import playSuccess/playFail/playPop directly for
// game-specific moments, and initGlobalClickSound() gives every <button> on
// the site a click sound for free, including inside each game's Shadow DOM
// (via composedPath).

const MUTE_KEY = "ai-games:muted";
const CLICK_SOUND_URL = `${import.meta.env.BASE_URL}sounds/button-pop.mp3`;
const CLICK_SOUND_GAIN = 0.7;

let audioCtx: AudioContext | null = null;
let muted = loadMuted();
let clickBuffer: AudioBuffer | null = null;
let clickBufferPromise: Promise<AudioBuffer | null> | null = null;

function loadMuted(): boolean {
    try {
        return localStorage.getItem(MUTE_KEY) === "1";
    } catch {
        return false;
    }
}

function ensureContext(): AudioContext | null {
    const Ctor = window.AudioContext ?? (window as typeof window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return null;
    if (!audioCtx) audioCtx = new Ctor();
    if (audioCtx.state === "suspended") void audioCtx.resume();
    return audioCtx;
}

function loadClickBuffer(ctx: AudioContext): Promise<AudioBuffer | null> {
    if (clickBuffer) return Promise.resolve(clickBuffer);
    if (clickBufferPromise) return clickBufferPromise;

    clickBufferPromise = fetch(CLICK_SOUND_URL)
        .then((res) => res.arrayBuffer())
        .then((data) => ctx.decodeAudioData(data))
        .then((buffer) => {
            clickBuffer = buffer;
            return buffer;
        })
        .catch(() => null);

    return clickBufferPromise;
}

function playBuffer(ctx: AudioContext, buffer: AudioBuffer, gain: number): void {
    const source = ctx.createBufferSource();
    const gainNode = ctx.createGain();
    gainNode.gain.value = gain;
    source.buffer = buffer;
    source.connect(gainNode);
    gainNode.connect(ctx.destination);
    source.start();
}

export function isMuted(): boolean {
    return muted;
}

export function setMuted(value: boolean): void {
    muted = value;
    try {
        localStorage.setItem(MUTE_KEY, value ? "1" : "0");
    } catch {
        // localStorage unavailable — mute preference just won't persist
    }
}

export function toggleMuted(): boolean {
    setMuted(!muted);
    return muted;
}

interface Tone {
    freq: number;
    duration: number;
    type?: OscillatorType;
    delay?: number;
    gain?: number;
}

function playTones(tones: Tone[]): void {
    if (muted) return;
    const ctx = ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    for (const tone of tones) {
        const osc = ctx.createOscillator();
        const gainNode = ctx.createGain();
        osc.type = tone.type ?? "sine";
        osc.frequency.value = tone.freq;

        const start = now + (tone.delay ?? 0);
        const end = start + tone.duration;
        const peak = tone.gain ?? 0.1;

        gainNode.gain.setValueAtTime(0, start);
        gainNode.gain.linearRampToValueAtTime(peak, start + 0.01);
        gainNode.gain.exponentialRampToValueAtTime(0.001, end);

        osc.connect(gainNode);
        gainNode.connect(ctx.destination);
        osc.start(start);
        osc.stop(end + 0.02);
    }
}

export function playClick(): void {
    if (muted) return;
    const ctx = ensureContext();
    if (!ctx) return;

    if (clickBuffer) {
        playBuffer(ctx, clickBuffer, CLICK_SOUND_GAIN);
        return;
    }

    // First click(s) before the fetch/decode finishes — kick the load off
    // (or just wait on it if already in flight) and use the synthesized
    // tone as a stand-in this time so the click still feels responsive.
    void loadClickBuffer(ctx);
    playTones([{ freq: 520, duration: 0.06, type: "triangle", gain: 0.07 }]);
}

export function playPop(): void {
    playTones([{ freq: 880, duration: 0.08, type: "square", gain: 0.05 }]);
}

export function playSuccess(): void {
    playTones([
        { freq: 523.25, duration: 0.12, type: "triangle" },
        { freq: 659.25, duration: 0.12, delay: 0.09, type: "triangle" },
        { freq: 783.99, duration: 0.18, delay: 0.18, type: "triangle" },
    ]);
}

export function playFail(): void {
    playTones([
        { freq: 220, duration: 0.18, type: "sawtooth", gain: 0.08 },
        { freq: 164.81, duration: 0.24, delay: 0.12, type: "sawtooth", gain: 0.08 },
    ]);
}

/** Explosion: a low rumble. */
export function playBoom(): void {
    playTones([
        { freq: 90, duration: 0.35, type: "sawtooth", gain: 0.14 },
        { freq: 55, duration: 0.5, delay: 0.04, type: "square", gain: 0.1 },
    ]);
}

/** A dull knock, e.g. something breaking. */
export function playThud(): void {
    playTones([{ freq: 130, duration: 0.09, type: "triangle", gain: 0.12 }]);
}

/** A springy bounce. */
export function playBoing(): void {
    playTones([
        { freq: 260, duration: 0.1, type: "sine", gain: 0.12 },
        { freq: 420, duration: 0.1, delay: 0.06, type: "sine", gain: 0.12 },
        { freq: 640, duration: 0.14, delay: 0.12, type: "sine", gain: 0.1 },
    ]);
}

/** Plays a click for any <button> press anywhere on the page, including inside a game's Shadow DOM — composedPath() sees through the shadow boundary even though event.target itself would be retargeted to the shadow host. */
export function initGlobalClickSound(): void {
    // Kick off the click sound's fetch/decode immediately so it's ready by
    // the time the user's first click actually happens. Constructing/decoding
    // doesn't need a user gesture — only starting playback does.
    const ctx = ensureContext();
    if (ctx) void loadClickBuffer(ctx);

    document.addEventListener("click", (event) => {
        const origin = event.composedPath()[0];
        if (origin instanceof HTMLButtonElement) playClick();
    });
}
