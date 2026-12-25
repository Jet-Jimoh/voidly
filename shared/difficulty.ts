export type Difficulty = "easy" | "medium" | "hard";

/** Wires click handlers for a set of Easy/Medium/Hard buttons and returns a
 * function that updates which one shows as active — the same small pattern
 * every bot-opponent game repeats for its difficulty picker. */
export function wireDifficultyButtons<D extends string = Difficulty>(
    buttons: Record<D, HTMLButtonElement>,
    onSelect: (difficulty: D) => void
): (current: D) => void {
    (Object.keys(buttons) as D[]).forEach((difficulty) => {
        buttons[difficulty].addEventListener("click", () => onSelect(difficulty));
    });

    return (current: D) => {
        (Object.keys(buttons) as D[]).forEach((difficulty) => {
            buttons[difficulty].classList.toggle("active", difficulty === current);
        });
    };
}
