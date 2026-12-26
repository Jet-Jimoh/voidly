// Airline Captain: run a small airline between flights, and do everything on
// board during them. Your airline is kept; a flight you leave is not.

import { loadKeep, storeKeep } from "../../shared/keep-save";
import { createPause } from "../../shared/pause";
import { clearGame, loadGame, saveGame } from "../../shared/saved-game";
import { playBoom, playFail, playPop, playSuccess } from "../../shared/sound";
import {
    CROWDS, JOBS, MAX_UPGRADE, PARTS, PLANES, UPGRADES, WEATHER, cityOf, fuelFor, money, newAirline, newCrew, newOffers, partPrice, planeOf, signFee, tankPrice, upgradePrice, wageOf,
    type Airline, type Crew, type Part,
} from "./data";
import { draw, pick, type Camera } from "./draw";
import { ITEMS, goTo, leaveSeat, newFlight, rating, settle, step, type Flight, type Input, type Note } from "./flight";

const KEEP = "airline-captain", SAVE = "airline-captain-flight";
const TABS = [["fly", "Departures"], ["hangar", "Hangar"], ["crew", "Crew"], ["shop", "Shop"]] as const;
type Tab = (typeof TABS)[number][0];
const stars = (n: number): string => `<span class="ac-stars" style="--n:${(Math.max(0, Math.min(5, n)) / 5) * 100}%" role="img" aria-label="${n.toFixed(1)} of 5 stars">★★★★★</span>`;

export function mount(shadow: ShadowRoot): () => void {
    const shell = document.createElement("div");
    shell.className = "page-shell ac-app";
    shell.dataset.noFit = "";
    shell.innerHTML = `<div class="ac-screen"></div>`;
    shadow.appendChild(shell);
    const root = shell.querySelector<HTMLElement>(".ac-screen")!;

    const a: Airline = { ...newAirline(), ...loadKeep<Airline>(KEEP) };
    const keep = (): void => { storeKeep(KEEP, a); };
    let tab: Tab = "fly", chosen = 0, frame = 0, stopFlight: (() => void) | null = null;
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)");

    // --- At the airport ------------------------------------------------------

    function airport(): void {
        stopFlight?.();
        stopFlight = null;
        shell.dataset.screen = "airport";
        shell.dataset.tab = tab;
        const worst = PARTS.reduce((x, p) => (a.parts[p.id] < a.parts[x.id] ? p : x));
        const wages = a.crew.reduce((s, c) => s + c.wage, 0);
        root.innerHTML = `
            <header class="ac-top"><h1>Airline Captain</h1><div class="ac-facts"><span class="${a.money < 0 ? "bad" : ""}"><small>Money</small><b>${money(a.money)}</b></span><span><small>Reputation</small>${stars(a.rep)}</span><span><small>You're in</small><b>${cityOf(a.at).name}</b></span></div></header>
            <nav class="ac-tabs">${TABS.map(([id, name]) => `<button type="button" data-tab="${id}" class="${id === tab ? "on" : ""}">${name}${id === "hangar" && a.parts[worst.id] < 45 ? " ⚠️" : ""}</button>`).join("")}</nav>
            <section class="ac-page ac-${tab}">${{ fly: flyPage, hangar: hangarPage, crew: crewPage, shop: shopPage }[tab](wages)}</section>`;
    }

    function flyPage(wages: number): string {
        chosen = Math.min(chosen, a.offers.length - 1);
        const o = a.offers[chosen], need = fuelFor(a, o.km), seats = planeOf(a.plane).seats, short = need > a.fuel + 0.001, worst = PARTS.reduce((x, p) => (a.parts[p.id] < a.parts[x.id] ? p : x));
        return `
            <div class="ac-board"><div class="ac-row head"><span>To</span><span>Flight</span><span>Weather</span><span>Distance</span><span>Pays</span></div>
            ${a.offers.map((x, i) => `<button type="button" class="ac-row ${i === chosen ? "on" : ""}" data-offer="${i}"><span><b>${cityOf(x.to).name}</b>${a.seen.includes(x.to) ? "" : "<em>new</em>"}</span><span>${CROWDS[x.crowd].name}</span><span>${WEATHER[x.weather].icon}<i> ${WEATHER[x.weather].name}</i></span><span>${x.km.toLocaleString("en-US")} km</span><span>${money(x.fare * seats)}</span></button>`).join("")}</div>
            <div class="ac-pass">
                <div class="ac-route"><div><small>${cityOf(a.at).name}</small><b>${a.at}</b></div><i>✈︎</i><div><small>${cityOf(o.to).name}</small><b>${o.to}</b></div></div>
                <dl><div><dt>Plane</dt><dd>${planeOf(a.plane).name}, ${seats} seats</dd></div><div><dt>Passengers</dt><dd>${CROWDS[o.crowd].about}</dd></div><div><dt>Crew pay</dt><dd>${wages ? money(wages) : "Just you"}</dd></div>
                <div><dt>Fuel</dt><dd class="${short ? "bad" : ""}">Needs ${Math.round(need * 100)}%, you have ${Math.round(a.fuel * 100)}%</dd></div></dl>
                <div class="ac-go">${a.fuel < 0.99 ? `<button type="button" class="${short ? "main" : "plain"}" data-do="fuel">Fill up ${money((1 - a.fuel) * tankPrice(a))}</button>` : ""}<button type="button" class="main" data-do="fly" ${short ? "disabled" : ""}>Board and fly</button></div>
                <p>${a.parts[worst.id] < 45 ? `Your ${worst.name.toLowerCase()} ${worst.id === "cabin" ? "is" : "are"} worn. Visit the hangar first.` : a.flights ? `${a.flights} flight${a.flights === 1 ? "" : "s"} flown, ${a.people} people carried` : "Your first flight. Fly the plane, then get up and look after everyone."}</p>
            </div>`;
    }
    function hangarPage(): string {
        return `<p class="ac-lead">Worn parts break in the air. Fix them yourself for the price of the parts, or pay to have it done.</p><div class="ac-cards four">${PARTS.map((p) => {
            const v = Math.round(a.parts[p.id]), full = Math.round((100 - v) * partPrice(a));
            return `<div class="ac-card"><span class="ac-icon">${p.icon}</span><b>${p.name}</b><small>${p.about}</small><div class="ac-meter ${v < 45 ? "low" : v < 70 ? "mid" : ""}"><i style="width:${v}%"></i></div><span class="ac-num">${v}%</span>${v >= 98 ? `<span class="ac-ok">Like new</span>` : `<button type="button" class="main" data-fix="${p.id}">Fix it yourself ${money(full * 0.35)}</button><button type="button" class="plain" data-pay="${p.id}" ${full > a.money ? "disabled" : ""}>Have it fixed ${money(full)}</button>`}</div>`;
        }).join("")}</div>`;
    }
    const face = (c: Crew): string => `<span class="ac-face" style="--skin:${c.skin};--hair:${c.hair}"></span>`;
    const skill = (n: number): string => `<span class="ac-skill">${"●".repeat(n)}${"○".repeat(3 - n)}</span>`;
    function crewPage(wages: number): string {
        const room = (c: Crew): boolean => a.crew.filter((x) => x.job === c.job).length < JOBS[c.job].max;
        return `<div class="ac-half"><h2>Your crew <small>${wages ? `${money(wages)} a flight` : ""}</small></h2><div class="ac-people">${a.crew.length ? a.crew.map((c) => `<div class="ac-person">${face(c)}<div><b>${c.name}</b>${skill(c.skill)}<small>${JOBS[c.job].name} · ${money(c.wage)} a flight</small></div><button type="button" class="plain" data-fire="${c.id}">Let go</button></div>`).join("") : `<p>Nobody yet. A flight attendant is a good first hire.</p>`}</div></div>
            <div class="ac-half"><h2>Looking for work</h2><div class="ac-people">${a.pool.map((c) => `<div class="ac-person">${face(c)}<div><b>${c.name}</b>${skill(c.skill)}<small>${JOBS[c.job].name} · ${JOBS[c.job].about}</small></div><button type="button" class="main" data-hire="${c.id}" ${signFee(c) > a.money || !room(c) ? "disabled" : ""}>${room(c) ? `Hire ${money(signFee(c))}` : "No room"}</button></div>`).join("")}</div></div>`;
    }
    function shopPage(): string {
        return `<div class="ac-cards four">${PLANES.map((p) => {
            const own = a.owned.includes(p.id), now = a.plane === p.id;
            return `<div class="ac-card plane ${now ? "now" : ""}"><svg viewBox="0 0 120 50" aria-hidden="true"><path d="M14 8l-8-7h9l13 11z" fill="${p.stripe}" stroke="#1d2b45" stroke-width="2"/><path d="M12 14Q24 10 34 10H92Q110 12 116 24Q112 34 92 34H40Q22 32 12 14Z" fill="${p.body}" stroke="#1d2b45" stroke-width="2"/><path d="M20 28H112" stroke="${p.stripe}" stroke-width="3"/><path d="M72 28L46 44H38L54 28Z" fill="#dfe6f0" stroke="#1d2b45" stroke-width="2"/>${Array.from({ length: Math.min(9, p.seats / 2) }, (_, i) => `<circle cx="${38 + i * 6.4}" cy="19" r="1.9" fill="#4aa8dc"/>`).join("")}</svg><b>${p.name}</b><small>${p.seats} seats · ${p.range.toLocaleString("en-US")} km range</small><small>${p.about}</small>${now ? `<span class="ac-ok">Flying this one</span>` : own ? `<button type="button" class="plain" data-use="${p.id}">Use this one</button>` : `<button type="button" class="main" data-buy="${p.id}" ${p.price > a.money ? "disabled" : ""}>Buy ${money(p.price)}</button>`}</div>`;
        }).join("")}</div><div class="ac-cards five">${UPGRADES.map((u) => {
            const n = a.up[u.id], cost = upgradePrice(u.id, n);
            return `<div class="ac-card small"><span class="ac-icon">${u.icon}</span><b>${u.name}</b><small>${u.about}</small>${skill(n)}${n >= MAX_UPGRADE ? `<span class="ac-ok">Best there is</span>` : `<button type="button" class="main" data-up="${u.id}" ${cost > a.money ? "disabled" : ""}>${money(cost)}</button>`}</div>`;
        }).join("")}</div>`;
    }

    root.addEventListener("click", (e) => {
        const b = (e.target as HTMLElement).closest<HTMLElement>("button");
        if (!b || shell.dataset.screen !== "airport") return;
        const d = b.dataset;
        if (d.tab) tab = d.tab as Tab;
        else if (d.offer) chosen = Number(d.offer);
        else if (d.do === "fuel") { a.money -= Math.round((1 - a.fuel) * tankPrice(a)); a.fuel = 1; }
        else if (d.do === "fly") return fly(newFlight(a, a.offers[chosen]));
        else if (d.pay) { a.money -= Math.round((100 - Math.round(a.parts[d.pay as Part])) * partPrice(a)); a.parts[d.pay as Part] = 100; playSuccess(); }
        else if (d.fix) return workshop(d.fix as Part);
        else if (d.hire) { const c = a.pool.find((x) => x.id === Number(d.hire))!; a.money -= signFee(c); a.pool = a.pool.filter((x) => x !== c); a.crew.push(c); }
        else if (d.fire) {
            if (!d.sure) { d.sure = "1"; b.textContent = "Sure?"; return; }
            a.crew = a.crew.filter((x) => x.id !== Number(d.fire));
        } else if (d.buy) { a.money -= planeOf(d.buy).price; a.owned.push(d.buy); use(d.buy); a.parts = { engine: 100, wings: 100, wheels: 100, cabin: 100 }; a.fuel = 1; playSuccess(); }
        else if (d.use) use(d.use);
        else if (d.up) { const u = d.up as keyof Airline["up"]; a.money -= upgradePrice(u, a.up[u]); a.up[u]++; playSuccess(); }
        else return;
        keep();
        airport();
    });
    function use(id: string): void {
        a.plane = id;
        a.offers = newOffers(a);
        chosen = 0;
    }

    // --- Fixing a part yourself: stop the wrench on the green, three times -----

    function workshop(part: Part): void {
        const p = PARTS.find((x) => x.id === part)!, price = Math.round((100 - Math.round(a.parts[part])) * partPrice(a) * 0.35);
        const box = document.createElement("div");
        box.className = "ac-over";
        box.innerHTML = `<div class="ac-job"><b>${p.icon} ${p.name}</b><p>Tighten three bolts. Press when the wrench is on the green.</p><div class="ac-gauge"><i></i><u></u></div><div class="ac-bolts"><span></span><span></span><span></span></div><button type="button" class="main">Tighten</button></div>`;
        root.appendChild(box);
        const green = box.querySelector<HTMLElement>(".ac-gauge i")!, needle = box.querySelector<HTMLElement>(".ac-gauge u")!, bolts = box.querySelectorAll<HTMLElement>(".ac-bolts span"), press = box.querySelector("button")!, text = box.querySelector("p")!;
        let n = 0, hits = 0, at = 0.5, width = 0.24, from = performance.now(), pos = 0;
        const place = (): void => { width = 0.24 - n * 0.05; at = 0.12 + Math.random() * (0.76 - width); green.style.left = `${at * 100}%`; green.style.width = `${width * 100}%`; };
        const swing = (t: number): void => {
            pos = 0.5 - Math.cos(((t - from) / 1000) * (2.6 + n * 0.7)) / 2;
            needle.style.left = `${pos * 100}%`;
            frame = requestAnimationFrame(swing);
        };
        place();
        cancelAnimationFrame(frame);
        frame = requestAnimationFrame(swing);
        press.addEventListener("click", (e) => {
            e.stopPropagation();
            if (n >= 3) { airport(); return; }
            const ok = pos >= at - 0.012 && pos <= at + width + 0.012;
            bolts[n].className = ok ? "ok" : "no";
            bolts[n].textContent = ok ? "✓" : "✕";
            if (ok) { hits++; playPop(); } else playFail();
            n++;
            from = performance.now();
            if (n < 3) { place(); return; }
            cancelAnimationFrame(frame);
            a.money -= price;
            a.parts[part] = Math.min(100, a.parts[part] + (100 - a.parts[part]) * (0.25 + hits * 0.25));
            keep();
            if (hits === 3) playSuccess();
            text.textContent = `${["Not your best work", "One good bolt", "Nearly perfect", "Perfect job"][hits]}. ${p.name} now at ${Math.round(a.parts[part])}%, for ${money(price)}.`;
            press.textContent = "Done";
        });
        press.focus();
    }

    // --- In the air ------------------------------------------------------------

    function fly(f: Flight): void {
        cancelAnimationFrame(frame);
        shell.dataset.screen = "flight";
        root.innerHTML = `
            <div class="ac-sky"><canvas aria-label="Your plane"></canvas>
                <div class="ac-hud"><b>${f.from}</b><div class="ac-way"><i></i><span>✈︎</span></div><b>${f.offer.to}</b><span class="ac-mood"></span><span class="ac-tips"></span></div>
                <div class="ac-notes" role="status"></div>
                <div class="ac-start"><b>${cityOf(f.from).name} to ${cityOf(f.offer.to).name}</b><p>Speed builds up by itself. When the needle reaches the green, hold <kbd>▲</kbd> to lift off.</p><button type="button" class="main">Start the engines</button></div>
                <div class="ac-stick"><button type="button" data-hold="up" aria-label="Up">▲</button><button type="button" data-hold="down" aria-label="Down">▼</button></div>
                <div class="ac-bar"><div class="ac-hands"></div><button type="button" class="ac-belts"></button><button type="button" class="ac-seat"></button></div>
            </div>`;
        const sky = root.querySelector<HTMLElement>(".ac-sky")!, canvas = root.querySelector("canvas")!, c = canvas.getContext("2d")!, notes = root.querySelector<HTMLElement>(".ac-notes")!;
        const way = root.querySelector<HTMLElement>(".ac-way")!, mood = root.querySelector<HTMLElement>(".ac-mood")!, tips = root.querySelector<HTMLElement>(".ac-tips")!, hands = root.querySelector<HTMLElement>(".ac-hands")!, belts = root.querySelector<HTMLButtonElement>(".ac-belts")!, seat = root.querySelector<HTMLButtonElement>(".ac-seat")!, start = root.querySelector<HTMLElement>(".ac-start")!;
        const input: Input = { up: false, down: false, left: false, right: false, act: false };
        const cam: Camera = { z: f.phase === "cruise" && !f.seated ? 1 : 0, ox: 0, oy: 0, s: 1 };
        let W = 1, H = 1, ratio = 1, last = performance.now(), saved = 0, seen = "";
        const pause = createPause(shadow, sky, { isActive: () => f.phase !== "ready" && f.phase !== "over" && root.contains(sky) });

        const note = (n: Note): void => {
            const el = document.createElement("span");
            el.className = n.tone;
            el.textContent = n.text;
            notes.appendChild(el);
            while (notes.children.length > 3) notes.firstElementChild!.remove();
            window.setTimeout(() => el.remove(), 3200);
            if (n.sound === "good" || n.sound === "ding") playSuccess();
            else if (n.sound === "bad") playFail();
            else if (n.sound === "boom") playBoom();
            else if (n.sound) playPop();
        };
        const size = (): void => {
            ratio = Math.min(2, window.devicePixelRatio || 1);
            W = sky.clientWidth;
            H = sky.clientHeight;
            canvas.width = Math.round(W * ratio);
            canvas.height = Math.round(H * ratio);
        };
        const ro = new ResizeObserver(size);
        ro.observe(sky);
        size();

        const getUp = (): void => {
            if (f.phase !== "cruise") return;
            if (f.seated) leaveSeat(f);
            else goTo(f, { kind: "sit" });
        };
        const hud = (): void => {
            const air = f.phase === "cruise", key = `${Math.round((f.done / f.total) * 200)} ${rating(f).toFixed(1)} ${f.tips} ${f.carry} ${f.belts} ${f.seated} ${f.phase}`;
            if (key === seen) return;
            seen = key;
            way.style.setProperty("--p", `${Math.min(100, (f.done / f.total) * 100)}%`);
            mood.innerHTML = stars(rating(f));
            tips.textContent = `Tips ${money(f.tips)}`;
            hands.innerHTML = f.seated || !air ? "" : Array.from({ length: f.room }, (_, i) => (f.carry[i] ? `<button type="button" data-drop="${i}" aria-label="Put back the ${ITEMS[f.carry[i]].name}">${ITEMS[f.carry[i]].icon}</button>` : `<span></span>`)).join("");
            belts.textContent = f.belts ? "Belts on" : "Belts off";
            belts.classList.toggle("on", f.belts);
            belts.disabled = seat.disabled = !air;
            seat.textContent = f.seated ? "Go to the cabin" : "Take the controls";
            sky.classList.toggle("steering", f.phase === "roll" || f.phase === "land" || (air && f.seated));
            start.hidden = f.phase !== "ready";
        };

        const loop = (now: number): void => {
            if (pause.paused) { last = now; frame = requestAnimationFrame(loop); return; }
            const dt = Math.min(0.05, (now - last) / 1000);
            last = now;
            // Small steps keep taps and landings exact on slow screens.
            for (let left = dt; left > 0; left -= 1 / 60) step(f, Math.min(left, 1 / 60), input, note);
            input.act = false;
            c.setTransform(ratio, 0, 0, ratio, 0, 0);
            draw(c, W, H, f, cam, dt, calm.matches);
            hud();
            if (now - saved > 1500 && f.phase !== "ready") { saved = now; saveGame(SAVE, f); }
            if (f.phase === "over") return arrive(f, sky);
            frame = requestAnimationFrame(loop);
        };

        const key = (e: KeyboardEvent, down: boolean): void => {
            const k = e.key?.toLowerCase();
            const which = ({ arrowup: "up", w: "up", arrowdown: "down", s: "down", arrowleft: "left", a: "left", arrowright: "right", d: "right" } as Record<string, keyof Input>)[k];
            if (which) input[which] = down;
            else if (down && !e.repeat && (k === " " || k === "e" || k === "enter")) {
                if (e.composedPath()[0] instanceof HTMLButtonElement && k !== "e") return;
                e.preventDefault();
                if (f.phase === "cruise" && f.seated) leaveSeat(f);
                else input.act = true;
            } else if (down && !e.repeat && k === "c") getUp();
            else if (down && !e.repeat && k === "b") toggleBelts();
        };
        const onDown = (e: KeyboardEvent): void => key(e, true), onUp = (e: KeyboardEvent): void => key(e, false);
        const letGo = (): void => { input.up = input.down = input.left = input.right = false; };
        const toggleBelts = (): void => { if (f.phase === "cruise") { f.belts = !f.belts; playPop(); } };
        window.addEventListener("keydown", onDown);
        window.addEventListener("keyup", onUp);
        window.addEventListener("blur", letGo);
        window.addEventListener("pointerup", letGo);
        window.addEventListener("pointercancel", letGo);
        root.querySelectorAll<HTMLElement>("[data-hold]").forEach((b) => b.addEventListener("pointerdown", (e) => { e.preventDefault(); input[b.dataset.hold as "up" | "down"] = true; }));
        canvas.addEventListener("pointerdown", (e) => {
            const r = canvas.getBoundingClientRect(), x = ((e.clientX - r.left) / r.width) * W, y = ((e.clientY - r.top) / r.height) * H;
            if (f.phase !== "cruise" || f.seated) { input[y < H / 2 ? "up" : "down"] = true; return; }
            const hit = pick(f, cam, x, y);
            if (typeof hit === "number") { f.goal = null; f.walk = hit; }
            else if (hit) goTo(f, hit);
        });
        start.querySelector("button")!.addEventListener("click", () => { input.act = true; });
        belts.addEventListener("click", toggleBelts);
        seat.addEventListener("click", getUp);
        hands.addEventListener("pointerdown", (e) => { const b = (e.target as HTMLElement).closest<HTMLElement>("[data-drop]"); if (b) {
            // Rubbish can't just be put down anywhere: it goes in the bin by the galley.
            if (f.carry[Number(b.dataset.drop)] === "rubbish") { playFail(); return; }
            f.carry.splice(Number(b.dataset.drop), 1); playPop();
        } });
        stopFlight = () => {
            pause.destroy();
            ro.disconnect();
            window.removeEventListener("keydown", onDown);
            window.removeEventListener("keyup", onUp);
            window.removeEventListener("blur", letGo);
            window.removeEventListener("pointerup", letGo);
            window.removeEventListener("pointercancel", letGo);
        };
        frame = requestAnimationFrame(loop);
    }

    function arrive(f: Flight, sky: HTMLElement): void {
        clearGame(SAVE);
        // A crash on the way means a trip back to where you set off from.
        const reached = f.crashed !== 1, end = reached ? f.offer.to : f.from;
        const bill = settle(f), wages = a.crew.reduce((s, c) => s + c.wage, 0), before = a.rep, first = reached && !a.seen.includes(f.offer.to);
        const rows: [string, number][] = [...bill.rows, ...(wages ? [["Crew pay", -wages] as [string, number]] : [])], total = bill.total - wages;
        a.money += total;
        a.fuel = Math.max(0, a.fuel - Math.round(fuelFor(a, f.offer.km) * (reached ? 1 : Math.min(1, f.done / f.total))));
        a.parts = { engine: Math.max(5, f.parts.engine - 6), wings: Math.max(5, f.parts.wings - 4), wheels: Math.max(5, f.parts.wheels - 4), cabin: Math.max(5, f.parts.cabin - 7) };
        a.at = end;
        a.flights++;
        a.people += f.seats;
        a.best = Math.max(a.best, total);
        // Reputation drifts towards how your flights go, quicker at the start.
        a.rep = Math.max(0, Math.min(5, a.rep + (bill.stars - a.rep) * (a.flights < 6 ? 0.3 : 0.2)));
        if (first) a.seen.push(f.offer.to);
        const better: string[] = [];
        for (const c of a.crew) { c.flights++; if (c.skill < 3 && c.flights >= c.skill * 7) { c.skill++; c.flights = 0; c.wage = Math.round(wageOf(c.job, c.skill) * 0.9); better.push(c.name); } }
        a.pool = [newCrew(a.rep, a.crew.length < 1 ? "attendant" : undefined), newCrew(a.rep), newCrew(a.rep), newCrew(a.rep)];
        a.offers = newOffers(a);
        chosen = 0;
        keep();
        const box = document.createElement("div");
        box.className = "ac-over";
        box.innerHTML = `<div class="ac-ticket"><div class="ac-route"><div><b>${f.from}</b></div><i>✈︎</i><div><b>${f.offer.to}</b></div></div><h2>${f.crashed ? (reached ? `Crashed outside ${cityOf(end).name}` : `Crashed! Flown back to ${cityOf(end).name}`) : `Welcome to ${cityOf(f.offer.to).name}`}</h2>${stars(bill.stars)}<p>${bill.landing}. ${f.served} request${f.served === 1 ? "" : "s"} seen to${f.missed ? `, ${f.missed} missed` : ""}.</p>
            <dl>${rows.map(([n, v]) => `<div><dt>${n}</dt><dd class="${v < 0 ? "bad" : ""}">${v < 0 ? "" : "+"}${money(v)}</dd></div>`).join("")}<div class="sum"><dt>You made</dt><dd>${money(total)}</dd></div></dl>
            <p>Reputation ${before.toFixed(1)} → <b>${a.rep.toFixed(1)}</b>${better.length ? `. ${better.join(" and ")} got better at the job` : ""}</p><button type="button" class="main">Into the airport</button></div>`;
        sky.appendChild(box);
        box.querySelector("button")!.addEventListener("click", (e) => { e.stopPropagation(); tab = "fly"; airport(); });
        if (bill.stars >= 3) playSuccess();
    }

    const flying = loadGame<Flight>(SAVE);
    if (flying?.v === 1 && flying.phase !== "over") fly(flying);
    else airport();

    return () => {
        cancelAnimationFrame(frame);
        stopFlight?.();
        keep();
    };
}
