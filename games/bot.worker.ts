import { answer, type BrainName, type Questions } from "./bot-brains";

self.onmessage = (e: MessageEvent<{ id: number; name: BrainName; q: Questions[BrainName][0] }>) => {
    const { id, name, q } = e.data;
    (self as unknown as { postMessage(m: unknown): void }).postMessage({ id, a: answer(name, q) });
};
