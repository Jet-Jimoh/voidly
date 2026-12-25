// Themed word lists and the grid builder for Word Search.

export const THEMES: Record<string, string[]> = {
    Animals: ["TIGER", "ZEBRA", "OTTER", "PANDA", "EAGLE", "SHARK", "LLAMA", "CAMEL", "MOOSE", "BEAVER", "RABBIT", "MONKEY", "TURTLE", "GIRAFFE", "DOLPHIN", "PENGUIN", "HAMSTER", "LEOPARD", "BADGER", "WALRUS", "FALCON", "GECKO", "BISON", "HERON", "KOALA"],
    Fruit: ["APPLE", "MANGO", "GRAPE", "LEMON", "PEACH", "MELON", "CHERRY", "BANANA", "ORANGE", "PAPAYA", "KIWI", "LIME", "PLUM", "PEAR", "GUAVA", "APRICOT", "COCONUT", "LYCHEE", "FIG", "DATE", "QUINCE", "TANGERINE", "RAISIN", "BERRY"],
    Space: ["COMET", "ORBIT", "PLANET", "GALAXY", "NEBULA", "ROCKET", "METEOR", "SATURN", "JUPITER", "MARS", "VENUS", "MOON", "STAR", "COSMOS", "ECLIPSE", "ASTEROID", "PULSAR", "QUASAR", "GRAVITY", "SHUTTLE", "CRATER", "LUNAR", "SOLAR", "PROBE"],
    Ocean: ["WAVE", "CORAL", "REEF", "TIDE", "SQUID", "WHALE", "OYSTER", "SHELL", "ANCHOR", "LAGOON", "HARBOR", "ISLAND", "SEAWEED", "CURRENT", "STARFISH", "JELLYFISH", "CRAB", "LOBSTER", "SAILOR", "BUOY", "SURF", "DEPTHS", "PEARL", "KELP"],
    Sports: ["SOCCER", "TENNIS", "HOCKEY", "RUGBY", "GOLF", "BOXING", "KARATE", "CRICKET", "CYCLING", "ROWING", "SKIING", "SURFING", "ARCHERY", "FENCING", "DARTS", "BOWLING", "RELAY", "SPRINT", "JUDO", "POLO", "SKATING", "DIVING", "NETBALL", "SQUASH"],
    Weather: ["RAIN", "SNOW", "HAIL", "STORM", "CLOUD", "THUNDER", "SUNNY", "BREEZE", "FROST", "FOGGY", "DRIZZLE", "TORNADO", "RAINBOW", "MONSOON", "BLIZZARD", "CYCLONE", "HUMID", "SLEET", "GUST", "MIST", "DROUGHT", "LIGHTNING", "CLIMATE", "SHOWER"],
    Kitchen: ["SPOON", "FORK", "KNIFE", "LADLE", "WHISK", "KETTLE", "TOASTER", "OVEN", "PLATE", "BOWL", "SKILLET", "GRATER", "BLENDER", "FRIDGE", "APRON", "TEAPOT", "STRAINER", "SPATULA", "MUG", "JUG", "PANTRY", "SINK", "TONGS", "COLANDER"],
    Music: ["PIANO", "GUITAR", "VIOLIN", "DRUMS", "FLUTE", "TRUMPET", "CELLO", "HARP", "MELODY", "RHYTHM", "CHORD", "TEMPO", "BANJO", "TUBA", "OBOE", "CHOIR", "LYRICS", "BALLAD", "OPERA", "SONATA", "BASS", "TRIANGLE", "CYMBAL", "UKULELE"],
    Garden: ["ROSE", "TULIP", "DAISY", "LILY", "ORCHID", "SHOVEL", "RAKE", "HOSE", "SEEDS", "SOIL", "COMPOST", "HEDGE", "LAWN", "BLOSSOM", "SPROUT", "WEEDS", "POTTING", "FERN", "IVY", "SUNFLOWER", "LAVENDER", "BEETLE", "WORM", "BULB"],
    Travel: ["TICKET", "PASSPORT", "LUGGAGE", "AIRPORT", "HOTEL", "MAP", "COMPASS", "CRUISE", "TRAIN", "JOURNEY", "BEACH", "HOSTEL", "SUITCASE", "VISA", "TOURIST", "GUIDE", "SOUVENIR", "VOYAGE", "CAMERA", "FERRY", "BORDER", "ROUTE", "CABIN", "SUNSET"],
};

export type Level = "easy" | "medium" | "hard";
export const LEVELS: Record<Level, { size: number; words: number; dirs: [number, number][]; label: string }> = {
    easy: { size: 8, words: 6, dirs: [[0, 1], [1, 0]], label: "Easy" },
    medium: { size: 10, words: 9, dirs: [[0, 1], [1, 0], [1, 1], [-1, 1]], label: "Medium" },
    hard: { size: 12, words: 12, dirs: [[0, 1], [1, 0], [1, 1], [-1, 1], [0, -1], [-1, 0], [-1, -1], [1, -1]], label: "Hard" },
};

export interface Placed { word: string; r: number; c: number; dr: number; dc: number }
export interface Puzzle { theme: string; level: Level; size: number; grid: string[]; words: Placed[] }

// Common letters turn up more in the filler, so words don't stand out.
const FILL = "EEEEEEAAAAARRRRIIIIOOOOTTTTNNNNSSSSLLLCCCUUUDDDPPMMHHGGBBFYWKVXZJQ";

export function makePuzzle(level: Level, rand: () => number = Math.random): Puzzle {
    const { size, words: count, dirs } = LEVELS[level];
    const names = Object.keys(THEMES);
    for (;;) {
        const theme = names[Math.floor(rand() * names.length)];
        const pool = THEMES[theme].filter((w) => w.length <= size).sort(() => rand() - 0.5).slice(0, count + 6);
        const grid: string[] = Array(size * size).fill("");
        const placed: Placed[] = [];
        for (const word of pool.sort((a, b) => b.length - a.length)) {
            if (placed.length >= count) break;
            for (let tries = 0; tries < 120; tries++) {
                const [dr, dc] = dirs[Math.floor(rand() * dirs.length)];
                const r = Math.floor(rand() * size), c = Math.floor(rand() * size);
                const er = r + dr * (word.length - 1), ec = c + dc * (word.length - 1);
                if (er < 0 || er >= size || ec < 0 || ec >= size) continue;
                let ok = true;
                for (let k = 0; k < word.length && ok; k++) {
                    const cell = grid[(r + dr * k) * size + c + dc * k];
                    if (cell && cell !== word[k]) ok = false;
                }
                if (!ok) continue;
                for (let k = 0; k < word.length; k++) grid[(r + dr * k) * size + c + dc * k] = word[k];
                placed.push({ word, r, c, dr, dc });
                break;
            }
        }
        if (placed.length < count) continue;
        for (let i = 0; i < grid.length; i++) if (!grid[i]) grid[i] = FILL[Math.floor(rand() * FILL.length)];
        // A word that by chance also appears a second time would be confusing: try again.
        const text = (r: number, c: number, dr: number, dc: number, n: number): string => {
            let s = "";
            for (let k = 0; k < n; k++) { const rr = r + dr * k, cc = c + dc * k; if (rr < 0 || rr >= size || cc < 0 || cc >= size) return ""; s += grid[rr * size + cc]; }
            return s;
        };
        let dupes = false;
        for (const p of placed) {
            let seen = 0;
            for (let r = 0; r < size && !dupes; r++) for (let c = 0; c < size; c++) for (const [dr, dc] of LEVELS.hard.dirs) {
                if (text(r, c, dr, dc, p.word.length) === p.word) seen++;
            }
            // Palindromes are found twice (both ways) from the same cells.
            if (seen > (p.word === [...p.word].reverse().join("") ? 2 : 1)) dupes = true;
        }
        if (dupes) continue;
        return { theme, level, size, grid, words: placed.sort((a, b) => a.word.localeCompare(b.word)) };
    }
}
