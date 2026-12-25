import { $ } from "../../src/dom";

const DISMISS_KEY = "ai-games:install-banner-dismissed";

// Non-standard event Chromium/Android browsers fire before showing their
// own install UI; not in lib.dom.d.ts.
interface BeforeInstallPromptEvent extends Event {
    prompt: () => Promise<void>;
    userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
}

function isDismissed(): boolean {
    try {
        return localStorage.getItem(DISMISS_KEY) === "1";
    } catch {
        return false;
    }
}

function markDismissed(): void {
    try {
        localStorage.setItem(DISMISS_KEY, "1");
    } catch {
        // localStorage unavailable — banner may just reappear next visit
    }
}

function isStandalone(): boolean {
    return window.matchMedia("(display-mode: standalone)").matches
        || (navigator as Navigator & { standalone?: boolean }).standalone === true;
}

export function initInstallBanner(): void {
    const banner = $<HTMLDivElement>(document, "#installBanner");
    const installBtn = $<HTMLButtonElement>(document, "#installBtn");
    const dismissBtn = $<HTMLButtonElement>(document, "#installDismissBtn");

    let deferredPrompt: BeforeInstallPromptEvent | null = null;

    function showBanner(): void {
        if (isDismissed() || isStandalone()) return;
        banner.classList.add("visible");
    }

    function hideBanner(): void {
        banner.classList.remove("visible");
    }

    window.addEventListener("beforeinstallprompt", (event) => {
        event.preventDefault();
        deferredPrompt = event as BeforeInstallPromptEvent;
        showBanner();
    });

    window.addEventListener("appinstalled", () => {
        deferredPrompt = null;
        hideBanner();
        markDismissed();
    });

    installBtn.addEventListener("click", () => {
        if (!deferredPrompt) return;
        const prompt = deferredPrompt;
        deferredPrompt = null;
        hideBanner();
        void prompt.prompt();
    });

    dismissBtn.addEventListener("click", () => {
        markDismissed();
        hideBanner();
    });
}
