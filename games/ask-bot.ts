// Asks a bot for its move without freezing the page: the thinking happens in a
// background worker. If the browser won't start one, it thinks here instead.

import type { BrainName, Questions } from "./bot-brains";
import BotWorker from "./bot.worker?worker";

export interface BotLine {
    /** `done` gets the answer, at least `minMs` from now. */
    ask<K extends BrainName>(name: K, q: Questions[K][0], minMs: number, done: (a: Questions[K][1]) => void): void;
    /** Forget the question being thought about. */
    cancel(): void;
    close(): void;
}

export function openBotLine(): BotLine {
    let worker: Worker | null = null, id = 0, timer = 0;
    let waiting: ((a: unknown) => void) | null = null;

    const cancel = (): void => {
        id++;
        window.clearTimeout(timer);
        // A search can't be interrupted by message, so drop the whole worker.
        if (waiting) { worker?.terminate(); worker = null; }
        waiting = null;
    };
    return {
        ask(name, q, minMs, done) {
            cancel();
            const mine = id, from = performance.now();
            const finish = (a: unknown): void => {
                if (mine !== id) return;
                waiting = null;
                timer = window.setTimeout(() => { if (mine === id) done(a as never); }, Math.max(0, minMs - (performance.now() - from)));
            };
            const here = (): void => {
                worker = null;
                void import("./bot-brains").then((m) => { if (mine === id) finish(m.answer(name, q)); });
            };
            waiting = finish;
            try {
                worker ??= new BotWorker();
                worker.onmessage = (e: MessageEvent<{ id: number; a: unknown }>) => { if (e.data.id === id) finish(e.data.a); };
                worker.onerror = here;
                worker.postMessage({ id: mine, name, q });
            } catch {
                here();
            }
        },
        cancel,
        close() { cancel(); worker?.terminate(); worker = null; },
    };
}
