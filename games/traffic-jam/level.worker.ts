// Builds Traffic Jam levels off the main thread: a hard level can take a few
// seconds of searching, and the page shouldn't freeze while it does.
import { makeLevel } from "./puzzle";

self.onmessage = (e: MessageEvent<{ n: number }>) => {
    const { n } = e.data;
    const level = makeLevel(n, 6000);
    (self as unknown as Worker).postMessage({ n, ...level });
};
