// "Reduce motion" (menu → Accessibility, or the device's own setting): games
// skip screen shake when this is on. CSS animations are turned off for them.

export function lessMotion(): boolean {
    return document.documentElement.classList.contains("a11y-motion");
}
