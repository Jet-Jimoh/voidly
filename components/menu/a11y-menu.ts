// The Accessibility settings inside the side menu (see src/accessibility.ts).

import { getA11y, setA11y, onA11yChange, type A11y } from "../../src/accessibility";

export function initA11yMenu(): void {
    const toggle = document.getElementById("a11yToggle");
    const panel = document.getElementById("a11yPanel");
    if (!toggle || !panel) return;

    toggle.addEventListener("click", () => {
        const open = panel.classList.toggle("menu-hidden") === false;
        toggle.setAttribute("aria-expanded", String(open));
    });

    const choice = <K extends keyof A11y>(label: string, key: K, options: [A11y[K], string, string?][]): HTMLElement => {
        const row = document.createElement("div");
        row.className = "a11y-row";
        row.setAttribute("role", "group");
        row.setAttribute("aria-label", label);
        const name = document.createElement("span");
        name.className = "a11y-label";
        name.textContent = label;
        const btns = document.createElement("div");
        btns.className = "a11y-choices";
        for (const [value, text, title] of options) {
            const b = document.createElement("button");
            b.type = "button";
            b.className = "a11y-choice";
            b.textContent = text;
            if (title) b.title = title;
            b.dataset.key = key;
            b.dataset.value = JSON.stringify(value);
            b.addEventListener("click", () => setA11y({ [key]: value } as Partial<A11y>));
            btns.append(b);
        }
        row.append(name, btns);
        return row;
    };

    const onOff = (label: string, key: "motion" | "contrast" | "plain", hint: string): HTMLElement => {
        const row = choice(label, key, [[false, "Off"], [true, "On"]]);
        const small = document.createElement("small");
        small.className = "a11y-hint";
        small.textContent = hint;
        row.append(small);
        return row;
    };

    panel.append(
        choice("Text size", "text", [[1, "A", "Normal"], [1.15, "A+", "Large"], [1.3, "A++", "Extra large"]]),
        onOff("Reduce motion", "motion", "No screen shake or moving effects"),
        onOff("More contrast", "contrast", "Stronger colours and edges"),
        onOff("Easy-read font", "plain", "A plainer, wider font"),
        choice("Colour help", "colors", [["", "Off"], ["rg", "Red–green", "For red–green colour blindness"], ["by", "Blue–yellow", "For blue–yellow colour blindness"]]),
    );

    const show = (): void => {
        const now = getA11y();
        for (const b of panel.querySelectorAll<HTMLButtonElement>(".a11y-choice")) {
            const on = JSON.stringify(now[b.dataset.key as keyof A11y]) === b.dataset.value;
            b.classList.toggle("on", on);
            b.setAttribute("aria-pressed", String(on));
        }
    };
    onA11yChange(show);
    show();
}
