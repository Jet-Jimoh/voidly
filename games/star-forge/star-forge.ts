import { $ } from "../../src/dom";
import { playPop, playSuccess } from "../../shared/sound";
import { markComplete } from "../../src/completion";

// Idle clicker. Tap the star core to forge stardust, spend it on
// generators that forge it for you, and on upgrades that multiply
// everything. Owning 25/50/100/200 of a generator doubles its output.
// Comets drift by now and then: catch one for a bonus. With enough lifetime
// stardust you can go Supernova: start over with permanent singularities
// (+5% production each). Progress saves locally and keeps forging (at half
// speed, up to 8 hours) while you're away.

const SAVE_KEY = "voidly-progress:star-forge"; // not "ai-games:" (that prefix is synced as high scores)
const COST_GROWTH = 1.15;
const MILESTONES = [25, 50, 100, 200, 400];
const OFFLINE_RATE = 0.5;
const OFFLINE_CAP_S = 8 * 3600;
const PRESTIGE_UNIT = 1e6;
const SINGULARITY_BONUS = 0.05;

interface GenDef { id: string; name: string; icon: string; baseCost: number; rate: number }

export const GENERATORS: GenDef[] = [
    { id: "drone", name: "Dust Drone", icon: "🛸", baseCost: 15, rate: 0.1 },
    { id: "comet", name: "Comet Catcher", icon: "🧲", baseCost: 100, rate: 1 },
    { id: "miner", name: "Asteroid Miner", icon: "⛏️", baseCost: 1100, rate: 8 },
    { id: "pump", name: "Nebula Pump", icon: "🌫️", baseCost: 12000, rate: 47 },
    { id: "furnace", name: "Star Furnace", icon: "🔥", baseCost: 130000, rate: 260 },
    { id: "pulsar", name: "Pulsar Engine", icon: "💫", baseCost: 1.4e6, rate: 1400 },
    { id: "press", name: "Black Hole Press", icon: "🕳️", baseCost: 2e7, rate: 7800 },
    { id: "loom", name: "Galaxy Loom", icon: "🌌", baseCost: 3.3e8, rate: 44000 },
];

type Effect =
    | { kind: "clickMul"; x: number }
    | { kind: "clickPct"; x: number } // clicks also give x × (stardust/sec)
    | { kind: "genMul"; gen: string; x: number }
    | { kind: "allMul"; x: number };

interface UpgDef { id: string; name: string; desc: string; cost: number; unlock: (s: State) => boolean; effect: Effect }

export interface State {
    dust: number;
    lifetime: number; // stardust forged this Supernova cycle
    lifetimeAll: number; // across all cycles (drives singularities)
    clicks: number;
    owned: Record<string, number>;
    upgrades: string[];
    singularities: number;
    lastSave: number;
}

const ownedOf = (s: State, id: string): number => s.owned[id] ?? 0;

function buildUpgrades(): UpgDef[] {
    const list: UpgDef[] = [
        { id: "c1", name: "Reinforced Gloves", desc: "Clicks ×2", cost: 100, unlock: (s) => s.clicks >= 10, effect: { kind: "clickMul", x: 2 } },
        { id: "c2", name: "Plasma Tap", desc: "Clicks also give 2% of your /sec", cost: 5000, unlock: (s) => rateOf(s) >= 10, effect: { kind: "clickPct", x: 0.02 } },
        { id: "c3", name: "Gravity Gauntlet", desc: "Clicks ×3", cost: 50000, unlock: (s) => s.clicks >= 300, effect: { kind: "clickMul", x: 3 } },
        { id: "c4", name: "Quantum Finger", desc: "Clicks also give 5% of your /sec", cost: 2e6, unlock: (s) => rateOf(s) >= 2000, effect: { kind: "clickPct", x: 0.05 } },
        { id: "c5", name: "Singularity Touch", desc: "Clicks ×5", cost: 5e7, unlock: (s) => s.clicks >= 1500, effect: { kind: "clickMul", x: 5 } },
        { id: "g1", name: "Cosmic Harmony", desc: "All production ×1.5", cost: 1e6, unlock: (s) => s.lifetime >= 3e5, effect: { kind: "allMul", x: 1.5 } },
        { id: "g2", name: "Stellar Choir", desc: "All production ×2", cost: 1e9, unlock: (s) => s.lifetime >= 3e8, effect: { kind: "allMul", x: 2 } },
        { id: "g3", name: "Universe Engine", desc: "All production ×3", cost: 1e12, unlock: (s) => s.lifetime >= 3e11, effect: { kind: "allMul", x: 3 } },
    ];
    for (const g of GENERATORS) {
        list.push(
            { id: `${g.id}-1`, name: `${g.name} Tuning`, desc: `${g.name}s ×2`, cost: g.baseCost * 10, unlock: (s) => ownedOf(s, g.id) >= 1, effect: { kind: "genMul", gen: g.id, x: 2 } },
            { id: `${g.id}-2`, name: `${g.name} Overdrive`, desc: `${g.name}s ×2`, cost: g.baseCost * 120, unlock: (s) => ownedOf(s, g.id) >= 10, effect: { kind: "genMul", gen: g.id, x: 2 } },
            { id: `${g.id}-3`, name: `${g.name} Mastery`, desc: `${g.name}s ×3`, cost: g.baseCost * 2500, unlock: (s) => ownedOf(s, g.id) >= 50, effect: { kind: "genMul", gen: g.id, x: 3 } },
        );
    }
    return list;
}

export const UPGRADES: UpgDef[] = buildUpgrades();
const UPG_BY_ID = new Map(UPGRADES.map((u) => [u.id, u]));

export function freshState(): State {
    return { dust: 0, lifetime: 0, lifetimeAll: 0, clicks: 0, owned: {}, upgrades: [], singularities: 0, lastSave: Date.now() };
}

function effects(s: State): Effect[] {
    return s.upgrades.map((id) => UPG_BY_ID.get(id)?.effect).filter((e): e is Effect => !!e);
}

export function genOutput(s: State, g: GenDef): number {
    const n = ownedOf(s, g.id);
    if (!n) return 0;
    let mul = Math.pow(2, MILESTONES.filter((m) => n >= m).length);
    for (const e of effects(s)) if (e.kind === "genMul" && e.gen === g.id) mul *= e.x;
    return n * g.rate * mul;
}

export function globalMul(s: State): number {
    let m = 1 + s.singularities * SINGULARITY_BONUS;
    for (const e of effects(s)) if (e.kind === "allMul") m *= e.x;
    return m;
}

/** Stardust per second (without temporary comet boosts). */
export function rateOf(s: State): number {
    return GENERATORS.reduce((sum, g) => sum + genOutput(s, g), 0) * globalMul(s);
}

export function clickValue(s: State): number {
    let mul = 1, pct = 0;
    for (const e of effects(s)) {
        if (e.kind === "clickMul") mul *= e.x;
        else if (e.kind === "clickPct") pct += e.x;
    }
    return mul * (1 + s.singularities * SINGULARITY_BONUS) + rateOf(s) * pct;
}

/** Cost of buying `n` more of a generator. */
export function bulkCost(g: GenDef, owned: number, n: number): number {
    return (g.baseCost * Math.pow(COST_GROWTH, owned) * (Math.pow(COST_GROWTH, n) - 1)) / (COST_GROWTH - 1);
}

/** How many of a generator the current stardust can buy (for "Max"). */
export function maxAffordable(g: GenDef, owned: number, dust: number): number {
    const first = g.baseCost * Math.pow(COST_GROWTH, owned);
    if (dust < first) return 0;
    return Math.floor(Math.log((dust * (COST_GROWTH - 1)) / first + 1) / Math.log(COST_GROWTH));
}

/** Singularities a Supernova would grant now. */
export function prestigeGain(s: State): number {
    const total = Math.floor(Math.sqrt((s.lifetimeAll + s.lifetime) / PRESTIGE_UNIT));
    return Math.max(0, total - s.singularities);
}

const SUFFIXES = ["", "K", "M", "B", "T", "Qa", "Qi", "Sx", "Sp", "Oc", "No", "Dc"];
export function fmt(n: number): string {
    if (!Number.isFinite(n)) return "∞";
    if (n < 1000) return n < 10 && n % 1 !== 0 ? n.toFixed(1) : String(Math.floor(n));
    const tier = Math.min(SUFFIXES.length - 1, Math.floor(Math.log10(n) / 3));
    const v = n / Math.pow(1000, tier);
    return `${v >= 100 ? v.toFixed(0) : v >= 10 ? v.toFixed(1) : v.toFixed(2)}${SUFFIXES[tier]}`;
}

function loadState(): State {
    try {
        const raw = localStorage.getItem(SAVE_KEY);
        if (raw) return { ...freshState(), ...(JSON.parse(raw) as Partial<State>) };
    } catch {
        // corrupt or unavailable: fresh start
    }
    return freshState();
}

const TEMPLATE = `
<div class="page-shell forge" data-no-fit>
    <h1>Star Clicker</h1>
    <div class="forge-totals">
        <div class="dust-total"><span id="dust">0</span> <span class="unit">stardust</span></div>
        <div id="rate" class="rate">0 per second</div>
    </div>
    <div class="forge-main">
        <section class="core-area" id="coreArea">
            <button id="core" class="core" aria-label="Forge stardust"><span class="core-ring"></span></button>
            <p id="clickInfo" class="click-info">+1 per tap</p>
            <p id="buffLine" class="buff-line"></p>
            <button id="cometBtn" class="comet hidden" aria-label="Catch the comet">☄️</button>
            <div id="floaters" class="floaters"></div>
            <div class="prestige">
                <p id="singLine" class="sing-line"></p>
                <button id="prestigeBtn" class="btn-danger hidden">Supernova</button>
            </div>
        </section>
        <section class="shop-area">
            <div class="tabs">
                <button class="tab active" data-tab="gen">Generators</button>
                <button class="tab" data-tab="upg">Upgrades <span id="upgCount"></span></button>
            </div>
            <div class="buy-amounts" id="buyAmounts">
                <span>Buy:</span>
                <button class="amt active" data-amt="1">×1</button>
                <button class="amt" data-amt="10">×10</button>
                <button class="amt" data-amt="100">×100</button>
                <button class="amt" data-amt="max">Max</button>
            </div>
            <div id="genList" class="list"></div>
            <div id="upgList" class="list hidden"></div>
        </section>
    </div>
    <p id="toast" class="toast hidden"></p>
</div>
`;

export function mount(shadow: ShadowRoot): () => void {
    shadow.innerHTML += TEMPLATE;

    const dustEl = $<HTMLSpanElement>(shadow, "#dust");
    const rateEl = $<HTMLDivElement>(shadow, "#rate");
    const coreEl = $<HTMLButtonElement>(shadow, "#core");
    const coreArea = $<HTMLElement>(shadow, "#coreArea");
    const clickInfoEl = $<HTMLParagraphElement>(shadow, "#clickInfo");
    const buffLineEl = $<HTMLParagraphElement>(shadow, "#buffLine");
    const cometBtn = $<HTMLButtonElement>(shadow, "#cometBtn");
    const floatersEl = $<HTMLDivElement>(shadow, "#floaters");
    const singLineEl = $<HTMLParagraphElement>(shadow, "#singLine");
    const prestigeBtn = $<HTMLButtonElement>(shadow, "#prestigeBtn");
    const genListEl = $<HTMLDivElement>(shadow, "#genList");
    const upgListEl = $<HTMLDivElement>(shadow, "#upgList");
    const upgCountEl = $<HTMLSpanElement>(shadow, "#upgCount");
    const buyAmountsEl = $<HTMLDivElement>(shadow, "#buyAmounts");
    const toastEl = $<HTMLParagraphElement>(shadow, "#toast");

    let state = loadState();
    let buyAmt: number | "max" = 1;
    let frenzyUntil = 0; // comet boost: production ×7
    let nextCometAt = Date.now() + 45000 + Math.random() * 45000;
    let cometTimer: number | null = null;
    let prestigeArmed = 0;
    let rafId: number | null = null;
    let lastTick = performance.now();
    let lastUi = 0;
    let lastSaveAt = Date.now();
    let listSig = "";
    let toastTimer: number | null = null;

    const frenzy = (): number => (Date.now() < frenzyUntil ? 7 : 1);
    const liveRate = (): number => rateOf(state) * frenzy();

    function save(): void {
        state.lastSave = Date.now();
        try {
            localStorage.setItem(SAVE_KEY, JSON.stringify(state));
        } catch {
            // storage unavailable: progress won't persist
        }
        lastSaveAt = Date.now();
    }

    function earn(n: number): void {
        state.dust += n;
        state.lifetime += n;
    }

    function toast(text: string): void {
        toastEl.textContent = text;
        toastEl.classList.remove("hidden");
        if (toastTimer !== null) clearTimeout(toastTimer);
        toastTimer = window.setTimeout(() => toastEl.classList.add("hidden"), 4500);
    }

    // Offline earnings since the last save.
    {
        const away = Math.min(OFFLINE_CAP_S, (Date.now() - state.lastSave) / 1000);
        const gain = rateOf(state) * away * OFFLINE_RATE;
        if (away > 10 && gain >= 1) {
            earn(gain);
            toast(`While you were away, your forge made ${fmt(gain)} stardust.`);
        }
    }

    function floater(text: string, x: number, y: number, cls = ""): void {
        const el = document.createElement("span");
        el.className = `floater ${cls}`;
        el.textContent = text;
        el.style.left = `${x}px`;
        el.style.top = `${y}px`;
        floatersEl.appendChild(el);
        window.setTimeout(() => el.remove(), 1000);
    }

    coreEl.addEventListener("click", (e) => {
        const v = clickValue(state) * frenzy();
        earn(v);
        state.clicks++;
        const area = coreArea.getBoundingClientRect();
        // Keyboard "clicks" have no pointer position: use the core's center.
        const core = coreEl.getBoundingClientRect();
        const x = e.clientX ? e.clientX - area.left : core.left + core.width / 2 - area.left;
        const y = e.clientY ? e.clientY - area.top : core.top + core.height / 2 - area.top;
        floater(`+${fmt(v)}`, x + (Math.random() - 0.5) * 20, y - 10);
        coreEl.classList.remove("pulse");
        void coreEl.offsetWidth; // restart the animation
        coreEl.classList.add("pulse");
        if (state.clicks % 4 === 0) playPop();
        updateUi(true);
    });

    // --- Comets -------------------------------------------------------------

    function launchComet(): void {
        const area = coreArea.getBoundingClientRect();
        const top = 20 + Math.random() * Math.max(40, area.height - 120);
        cometBtn.style.top = `${top}px`;
        cometBtn.classList.remove("hidden", "fly");
        void cometBtn.offsetWidth;
        cometBtn.classList.add("fly");
        if (cometTimer !== null) clearTimeout(cometTimer);
        cometTimer = window.setTimeout(() => cometBtn.classList.add("hidden"), 9000);
    }

    cometBtn.addEventListener("click", () => {
        cometBtn.classList.add("hidden");
        playSuccess();
        if (Math.random() < 0.5 && rateOf(state) > 0) {
            frenzyUntil = Date.now() + 20000;
            toast("Comet frenzy! Production ×7 for 20 seconds.");
        } else {
            const gain = Math.max(25, rateOf(state) * 600, state.dust * 0.1 > 0 ? Math.min(state.dust * 0.1, rateOf(state) * 900) : 0);
            earn(gain);
            toast(`Lucky comet! +${fmt(gain)} stardust.`);
        }
        updateUi(true);
    });

    // --- Shop -----------------------------------------------------------------

    function amountFor(g: GenDef): number {
        const owned = ownedOf(state, g.id);
        if (buyAmt === "max") return Math.max(1, maxAffordable(g, owned, state.dust));
        return buyAmt;
    }

    function buildLists(): void {
        genListEl.innerHTML = "";
        GENERATORS.forEach((g, i) => {
            // Hide generators far beyond reach so the list unfolds as you grow.
            const prevOwned = i === 0 || ownedOf(state, GENERATORS[i - 1].id) > 0 || ownedOf(state, g.id) > 0;
            const row = document.createElement("button");
            row.className = "gen-row";
            row.dataset.gen = g.id;
            if (!prevOwned) {
                row.classList.add("locked");
                row.disabled = true;
                row.innerHTML = `<span class="gen-icon">❔</span><span class="gen-text"><span class="gen-name">???</span><span class="gen-sub">Buy a ${GENERATORS[i - 1].name} to reveal</span></span>`;
            } else {
                row.innerHTML = `<span class="gen-icon">${g.icon}</span><span class="gen-text"><span class="gen-name">${g.name}</span><span class="gen-sub"></span></span><span class="gen-right"><span class="gen-owned"></span><span class="gen-cost"></span></span>`;
                row.addEventListener("click", () => buyGen(g));
            }
            genListEl.appendChild(row);
        });

        upgListEl.innerHTML = "";
        const available = UPGRADES.filter((u) => !state.upgrades.includes(u.id) && u.unlock(state)).sort((a, b) => a.cost - b.cost);
        upgCountEl.textContent = available.length ? `(${available.length})` : "";
        if (!available.length) {
            upgListEl.innerHTML = `<p class="empty">No upgrades yet. Keep forging! (${state.upgrades.length} bought)</p>`;
        }
        for (const u of available) {
            const row = document.createElement("button");
            row.className = "upg-row-btn";
            row.dataset.upg = u.id;
            row.innerHTML = `<span class="gen-text"><span class="gen-name">${u.name}</span><span class="gen-sub">${u.desc}</span></span><span class="gen-cost">${fmt(u.cost)}</span>`;
            row.addEventListener("click", () => buyUpg(u));
            upgListEl.appendChild(row);
        }
    }

    function buyGen(g: GenDef): void {
        const owned = ownedOf(state, g.id);
        const n = amountFor(g);
        const cost = bulkCost(g, owned, n);
        if (state.dust < cost) return;
        state.dust -= cost;
        state.owned[g.id] = owned + n;
        if (MILESTONES.some((m) => owned < m && owned + n >= m)) {
            toast(`${g.name}s reached ${MILESTONES.filter((m) => owned + n >= m).pop()}: output doubled!`);
            playSuccess();
        } else playPop();
        updateUi(true);
    }

    function buyUpg(u: UpgDef): void {
        if (state.dust < u.cost || state.upgrades.includes(u.id)) return;
        state.dust -= u.cost;
        state.upgrades.push(u.id);
        playSuccess();
        updateUi(true);
    }

    function updateUi(force = false): void {
        const now = performance.now();
        if (!force && now - lastUi < 100) return;
        lastUi = now;
        // Rebuild the lists only when what's shown changes.
        const sig = JSON.stringify([state.owned, state.upgrades, UPGRADES.filter((u) => u.unlock(state)).length, buyAmt]);
        if (sig !== listSig) {
            listSig = sig;
            buildLists();
        }
        dustEl.textContent = fmt(state.dust);
        const r = liveRate();
        rateEl.textContent = `${fmt(r)} per second${frenzy() > 1 ? " (×7 frenzy!)" : ""}`;
        clickInfoEl.textContent = `+${fmt(clickValue(state) * frenzy())} per tap`;
        buffLineEl.textContent = frenzy() > 1 ? `☄️ Frenzy: ${Math.ceil((frenzyUntil - Date.now()) / 1000)}s` : "";

        for (const row of genListEl.querySelectorAll<HTMLButtonElement>(".gen-row:not(.locked)")) {
            const g = GENERATORS.find((x) => x.id === row.dataset.gen)!;
            const owned = ownedOf(state, g.id);
            const n = amountFor(g);
            const cost = bulkCost(g, owned, n);
            row.disabled = state.dust < cost;
            const each = owned ? genOutput(state, g) / owned : g.rate;
            const next = MILESTONES.find((m) => m > owned);
            row.querySelector(".gen-sub")!.textContent = `${fmt(each * globalMul(state))}/s each${owned ? ` · ${fmt(genOutput(state, g) * globalMul(state))}/s total` : ""}${next ? ` · ×2 at ${next}` : ""}`;
            row.querySelector(".gen-owned")!.textContent = String(owned);
            row.querySelector(".gen-cost")!.textContent = `${n > 1 ? `×${n} ` : ""}${fmt(cost)}`;
        }
        for (const row of upgListEl.querySelectorAll<HTMLButtonElement>(".upg-row-btn")) {
            const u = UPG_BY_ID.get(row.dataset.upg!)!;
            row.disabled = state.dust < u.cost;
        }

        const gain = prestigeGain(state);
        singLineEl.textContent = state.singularities
            ? `✦ ${state.singularities} singularit${state.singularities === 1 ? "y" : "ies"}: +${Math.round(state.singularities * SINGULARITY_BONUS * 100)}% production`
            : "";
        prestigeBtn.classList.toggle("hidden", gain < 1);
        if (gain >= 1 && Date.now() > prestigeArmed) prestigeBtn.textContent = `Supernova: +${gain} singularit${gain === 1 ? "y" : "ies"}`;
    }

    prestigeBtn.addEventListener("click", () => {
        const gain = prestigeGain(state);
        if (gain < 1) return;
        if (Date.now() > prestigeArmed) {
            // Two taps: this resets stardust, generators and upgrades.
            prestigeArmed = Date.now() + 3000;
            prestigeBtn.textContent = "Reset everything for singularities? Tap again";
            return;
        }
        const keep = { singularities: state.singularities + gain, lifetimeAll: state.lifetimeAll + state.lifetime, clicks: state.clicks };
        state = { ...freshState(), ...keep };
        prestigeArmed = 0;
        frenzyUntil = 0;
        playSuccess();
        markComplete();
        toast(`Supernova! You now have ${state.singularities} singularities (+${Math.round(state.singularities * SINGULARITY_BONUS * 100)}% production).`);
        save();
        listSig = "";
        updateUi(true);
    });

    shadow.querySelectorAll<HTMLButtonElement>(".tab").forEach((tab) => {
        tab.addEventListener("click", () => {
            shadow.querySelectorAll(".tab").forEach((t) => t.classList.toggle("active", t === tab));
            const gen = tab.dataset.tab === "gen";
            genListEl.classList.toggle("hidden", !gen);
            buyAmountsEl.classList.toggle("hidden", !gen);
            upgListEl.classList.toggle("hidden", gen);
        });
    });
    shadow.querySelectorAll<HTMLButtonElement>(".amt").forEach((btn) => {
        btn.addEventListener("click", () => {
            buyAmt = btn.dataset.amt === "max" ? "max" : Number(btn.dataset.amt);
            shadow.querySelectorAll(".amt").forEach((b) => b.classList.toggle("active", b === btn));
            updateUi(true);
        });
    });

    function tick(now: number): void {
        const dt = Math.min(1, (now - lastTick) / 1000);
        lastTick = now;
        earn(liveRate() * dt);
        if (Date.now() >= nextCometAt) {
            nextCometAt = Date.now() + 60000 + Math.random() * 90000;
            launchComet();
        }
        if (Date.now() - lastSaveAt > 5000) save();
        updateUi();
        rafId = requestAnimationFrame(tick);
    }

    // Keep forging while the tab is hidden (rAF pauses): settle on return.
    let hiddenAt = 0;
    function onVisibility(): void {
        if (document.hidden) {
            hiddenAt = Date.now();
            save();
        } else if (hiddenAt) {
            const away = Math.min(OFFLINE_CAP_S, (Date.now() - hiddenAt) / 1000);
            if (away > 1) earn(rateOf(state) * away);
            hiddenAt = 0;
            lastTick = performance.now();
        }
    }
    document.addEventListener("visibilitychange", onVisibility);

    updateUi(true);
    rafId = requestAnimationFrame(tick);

    return () => {
        if (rafId !== null) cancelAnimationFrame(rafId);
        if (cometTimer !== null) clearTimeout(cometTimer);
        if (toastTimer !== null) clearTimeout(toastTimer);
        document.removeEventListener("visibilitychange", onVisibility);
        save();
    };
}
