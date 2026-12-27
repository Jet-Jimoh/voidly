export interface GameEntry {
    /** Route; the hub picture is public/thumbs<path>.svg. */
    path: string;
    label: string;
    // Default featured tile size. Actual hub sizes are ranked by how often
    // each game is opened (shared/game-views.ts: top 2 → 3x3, next 6 → 2x2,
    // rest 1x1); this only breaks ties, e.g. on a fresh install.
    size?: "md" | "lg";
    /** The collection this game is played from. It has no address, hub tile, search result or side tile of its own: it opens inside the collection's page. */
    collection?: "/game-night" | "/puzzlemania";
    /** What it's like, in single words: used by search and to suggest similar games. */
    tags: string;
}

export const GAMES: GameEntry[] = [
    { path: "/game-night", label: "Game Night", size: "lg", tags: "board cards two" },
    { path: "/puzzlemania", label: "Puzzlemania", size: "lg", tags: "puzzle word number" },
    { path: "/jigsaw", label: "Jigsaw", size: "lg", tags: "puzzle pictures relax photo" },
    { path: "/chess", label: "Chess", size: "lg", tags: "board strategy two" },
    { path: "/shuffle-soccer", label: "Shuffle Soccer", size: "lg", tags: "soccer sports ball two" },
    { path: "/bounce-soccer", label: "Bounce Soccer", size: "md", tags: "soccer sports ball two" },
    { path: "/bowling", label: "Bowling", size: "md", tags: "sports ball aim" },
    { path: "/ring-out", label: "Ring Out", size: "lg", tags: "fight two arcade" },
    { path: "/retro-soccer", label: "Retro Soccer", size: "lg", tags: "soccer sports ball two retro" },
    { path: "/airline-captain", label: "Airline Captain", size: "lg", tags: "plane money manage time story" },
    { path: "/creature-catcher", label: "Creature Catcher", size: "lg", tags: "explore collect story" },
    { path: "/farm-life", label: "Farm Life", size: "lg", tags: "farm build money story explore" },
    { path: "/dig-build", label: "Dig & Build", size: "lg", tags: "build explore survive" },
    { path: "/domination-front", label: "Domination Front", size: "lg", tags: "war strategy build" },
    { path: "/tower-defense", label: "Tower Defense", size: "lg", tags: "strategy war build aim" },
    { path: "/red-colony", label: "Red Colony", size: "lg", tags: "build manage space strategy" },
    { path: "/iron-rails", label: "Iron Rails", size: "lg", tags: "build money manage trains map strategy" },
    { path: "/corsair-tides", label: "Corsair Tides", size: "lg", tags: "sea explore war money" },
    { path: "/rough-ride", label: "Rough Ride", size: "md", tags: "drive jump physics" },
    { path: "/grapple-swing", label: "Grapple Swing", tags: "jump physics runner" },
    { path: "/crowd-rush", label: "Crowd Rush", tags: "runner number war" },
    { path: "/pool", label: "Pool", tags: "board ball aim two" },
    { path: "/sky-ace", label: "Sky Ace", tags: "plane war shoot" },
    { path: "/star-clicker", label: "Star Clicker", tags: "clicker space money" },
    { path: "/fairway", label: "Fairway", tags: "golf sports ball aim" },
    { path: "/deep-cast", label: "Deep Cast", tags: "sea fishing collect money" },
    { path: "/turbo-karts", label: "Turbo Karts", tags: "drive race" },
    { path: "/night-survivors", label: "Night Survivors", tags: "shoot survive war" },
    { path: "/retro-football", label: "Retro Football", tags: "sports ball retro two" },
    { path: "/arrow-brawl", label: "Arrow Brawl", tags: "fight aim shoot physics upgrades" },
    { path: "/pixel-peak", label: "Pixel Peak", tags: "jump platform retro" },
    { path: "/bullseye", label: "Bullseye", tags: "aim sports two" },
    { path: "/orb-merge", label: "Orb Merge", size: "md", tags: "merge puzzle score" },
    { path: "/void-runner", label: "Void Runner", size: "md", tags: "runner space score" },
    { path: "/space-dino", label: "Space Dino", tags: "runner jump retro space" },
    { path: "/tank-duel", label: "Tank Duel", size: "md", tags: "war two aim shoot" },
    { path: "/mini-golf", label: "Mini Golf", tags: "golf sports ball aim" },
    { path: "/basketball", label: "Basketball", tags: "sports ball aim two" },
    { path: "/snake", label: "Snake", tags: "retro arcade score" },
    { path: "/tetris", label: "Tetris", size: "md", tags: "blocks puzzle retro score" },
    { path: "/rock-blaster", label: "Rock Blaster", size: "md", tags: "shoot space retro score" },
    { path: "/sky-dodger", label: "Sky Dodger", tags: "plane arcade score" },
    { path: "/pong", label: "Pong", size: "md", tags: "retro ball two sports" },
    { path: "/road-hopper", label: "Road Hopper", tags: "arcade retro score jump" },
    { path: "/galaxy-swarm", label: "Galaxy Swarm", tags: "shoot space retro score" },
    { path: "/air-hockey", label: "Air Hockey", size: "md", tags: "sports two ball arcade" },
    { path: "/ball-blast", label: "Ball Blast", size: "md", tags: "shoot aim number score" },
    { path: "/flop-hoops", label: "Flop Hoops", tags: "sports ball two physics" },
    { path: "/zoo-keeper", label: "Zoo Keeper", size: "lg", tags: "manage animals build career" },
    { path: "/world-guesser", label: "World Guesser", size: "md", tags: "quiz map geography word puzzle" },
    { path: "/globe-glow", label: "Globe Glow", size: "md", tags: "quiz map geography globe 3d puzzle" },
    { path: "/border-hop", label: "Border Hop", size: "md", tags: "quiz map geography country countries neighbours globe travel word puzzle" },
    { path: "/harbour-master", label: "Harbour Master", size: "lg", tags: "manage boats strategy career" },
    { path: "/snowboard-down", label: "Snowboard Down", size: "md", tags: "winter sport skill score arcade" },
    { path: "/paper-plane", label: "Paper Plane", size: "md", tags: "flying physics skill score" },
    { path: "/rail-rush", label: "Rail Rush", size: "md", tags: "trains puzzle reflex levels" },
    { path: "/knife-flip", label: "Knife Flip", size: "md", tags: "aim physics skill score" },
    { path: "/stack-tower", label: "Stack Tower", tags: "blocks tap skill score" },
    { path: "/bottle-flip", label: "Bottle Flip", size: "md", tags: "aim physics skill score" },

    // Game Night
    { path: "/connect-four", label: "Connect Four", collection: "/game-night", tags: "board strategy two" },
    { path: "/reversi", label: "Reversi", collection: "/game-night", tags: "board strategy two" },
    { path: "/battleship", label: "Battleship", collection: "/game-night", tags: "board war sea two" },
    { path: "/uno", label: "Uno", collection: "/game-night", tags: "cards" },
    { path: "/blackjack", label: "Blackjack", collection: "/game-night", tags: "cards number" },
    { path: "/solitaire", label: "Solitaire", collection: "/game-night", tags: "cards puzzle" },

    // Puzzlemania
    { path: "/sudoku", label: "Sudoku", collection: "/puzzlemania", tags: "puzzle number" },
    { path: "/crossmath", label: "Crossmath", collection: "/puzzlemania", tags: "puzzle number" },
    { path: "/wordle", label: "Wordle", collection: "/puzzlemania", tags: "puzzle word" },
    { path: "/hangman", label: "Hangman", collection: "/puzzlemania", tags: "puzzle word" },
    { path: "/2048", label: "2048", collection: "/puzzlemania", tags: "puzzle number merge blocks" },
    { path: "/mastermind", label: "Mastermind", collection: "/puzzlemania", tags: "puzzle logic" },
    { path: "/minesweeper", label: "Minesweeper", collection: "/puzzlemania", tags: "puzzle logic retro" },
    { path: "/sliding-puzzle", label: "Sliding Puzzle", collection: "/puzzlemania", tags: "puzzle blocks" },
    { path: "/lights-out", label: "Lights Out", collection: "/puzzlemania", tags: "puzzle logic" },
    { path: "/matching", label: "Matching Game", collection: "/puzzlemania", tags: "puzzle cards" },
    { path: "/block-fit", label: "Block Fit", collection: "/puzzlemania", tags: "puzzle blocks score" },
    { path: "/traffic-jam", label: "Traffic Jam", collection: "/puzzlemania", tags: "puzzle logic cars" },
    { path: "/word-search", label: "Word Search", collection: "/puzzlemania", tags: "puzzle words letters find" },
    { path: "/color-sort", label: "Color Sort", collection: "/puzzlemania", tags: "puzzle logic" },
];

/** What the hub shows: everything that isn't inside a collection. */
export const HUB_GAMES: GameEntry[] = GAMES.filter((g) => !g.collection);

export const gamesIn = (collection: string): GameEntry[] => GAMES.filter((g) => g.collection === collection);

/** Every other game, the most similar first. */
export function similarGames(path: string): GameEntry[] {
    const here = GAMES.find((g) => g.path === path);
    if (!here) return [];
    const words = here.tags.split(" ");
    // A rare word in common ("golf") says more than a common one ("score").
    const weight = (w: string): number => 1 / Math.sqrt(GAMES.filter((g) => g.tags.split(" ").includes(w)).length);
    const score = (g: GameEntry): number => {
        const theirs = g.tags.split(" ");
        return words.filter((w) => theirs.includes(w)).reduce((a, w) => a + weight(w), 0) + (here.collection && here.collection === g.collection ? 0.3 : 0);
    };
    return HUB_GAMES.filter((g) => g !== here && g.path !== here.collection).map((g) => ({ g, s: score(g) })).sort((a, b) => b.s - a.s).map((x) => x.g);
}

/** Games whose name matches, then ones that fit the word in another way ("cards", "space"). */
export function searchGames(query: string): GameEntry[] {
    const q = query.trim().toLowerCase();
    const named = HUB_GAMES.filter((g) => g.label.toLowerCase().includes(q));
    named.sort((a, b) => Number(b.label.toLowerCase().startsWith(q)) - Number(a.label.toLowerCase().startsWith(q)));
    return q.length < 3 ? named : [...named, ...HUB_GAMES.filter((g) => !named.includes(g) && g.tags.split(" ").some((t) => t.startsWith(q)))];
}

/** The collection a game is played inside, if any. */
export const collectionOf = (path: string): string | undefined => GAMES.find((g) => g.path === path)?.collection;
