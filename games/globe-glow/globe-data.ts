// World map for Globe Glow: Natural Earth 1:110m countries (public domain),
// via the world-atlas package, decoded from TopoJSON into rings of 3D unit
// vectors so the globe can be rotated and projected cheaply every frame.
import world from "world-atlas/countries-110m.json";
import { COUNTRIES as FACTS } from "../world-guesser/countries";

export type Vec = [number, number, number];

export interface Land {
    name: string; // friendly display name
    rings: Vec[][]; // outer rings and holes, as unit vectors
    centre: Vec;
    continent: string;
    tier: 1 | 2 | 3;
    target: boolean; // can be the mystery country
}

// Map names → friendly names.
const RENAME: Record<string, string> = {
    "Bosnia and Herz.": "Bosnia and Herzegovina",
    "Central African Rep.": "Central African Republic",
    "Dem. Rep. Congo": "DR Congo",
    "Dominican Rep.": "Dominican Republic",
    "Eq. Guinea": "Equatorial Guinea",
    "S. Sudan": "South Sudan",
    "Solomon Is.": "Solomon Islands",
    "United States of America": "United States",
    "eSwatini": "Eswatini",
    "Macedonia": "North Macedonia",
    "Côte d'Ivoire": "Ivory Coast",
    "Congo": "Republic of the Congo",
    "Falkland Is.": "Falkland Islands",
    "Fr. S. Antarctic Lands": "French Southern Lands",
    "N. Cyprus": "Northern Cyprus",
    "W. Sahara": "Western Sahara",
};

// Shown on the map and guessable, but never the mystery country.
const NOT_TARGET = new Set(["Antarctica", "French Southern Lands", "Falkland Islands", "Northern Cyprus", "Somaliland", "Western Sahara", "Puerto Rico", "New Caledonia", "Greenland", "Palestine", "Kosovo"]);

const ALIASES: Record<string, string> = {
    usa: "United States", us: "United States", america: "United States", "united states of america": "United States",
    uk: "United Kingdom", britain: "United Kingdom", "great britain": "United Kingdom", england: "United Kingdom", scotland: "United Kingdom", wales: "United Kingdom",
    holland: "Netherlands", "the netherlands": "Netherlands",
    drc: "DR Congo", "democratic republic of the congo": "DR Congo", "congo kinshasa": "DR Congo", zaire: "DR Congo",
    "congo brazzaville": "Republic of the Congo", congo: "Republic of the Congo",
    "czech republic": "Czechia", uae: "United Arab Emirates", emirates: "United Arab Emirates",
    "cote divoire": "Ivory Coast", burma: "Myanmar", swaziland: "Eswatini", "east timor": "Timor-Leste",
    turkiye: "Turkey", persia: "Iran", macedonia: "North Macedonia", bosnia: "Bosnia and Herzegovina",
    "south korea": "South Korea", korea: "South Korea", "north korea": "North Korea", "the bahamas": "Bahamas",
    "car": "Central African Republic", "png": "Papua New Guinea",
};

// Continents for map countries the quiz data doesn't cover.
const EXTRA_CONTINENT: Record<string, string> = {
    Benin: "Africa", Burundi: "Africa", "Central African Republic": "Africa", "Republic of the Congo": "Africa", "Equatorial Guinea": "Africa",
    Gambia: "Africa", Guinea: "Africa", "Guinea-Bissau": "Africa", Somaliland: "Africa", Togo: "Africa", "Western Sahara": "Africa", Eswatini: "Africa",
    Greenland: "North America", "Puerto Rico": "North America", "Falkland Islands": "South America", Kosovo: "Europe", "Northern Cyprus": "Europe",
    Palestine: "Asia", "Timor-Leste": "Asia", "New Caledonia": "Oceania", Vanuatu: "Oceania", "Solomon Islands": "Oceania",
    Antarctica: "Antarctica", "French Southern Lands": "Antarctica",
};

export const norm = (s: string): string => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z ]/g, "").replace(/\s+/g, " ").trim();

function toVec(lon: number, lat: number): Vec {
    const l = (lon * Math.PI) / 180, p = (lat * Math.PI) / 180;
    return [Math.cos(p) * Math.sin(l), Math.sin(p), Math.cos(p) * Math.cos(l)];
}

interface Topo {
    transform: { scale: [number, number]; translate: [number, number] };
    arcs: number[][][];
    objects: { countries: { geometries: { type: string; arcs: number[][] | number[][][]; properties: { name: string } }[] } };
}

function decode(): Land[] {
    const topo = world as unknown as Topo;
    const [sx, sy] = topo.transform.scale, [tx, ty] = topo.transform.translate;
    // Delta-decoded arcs in lon/lat.
    const arcs = topo.arcs.map((arc) => {
        let x = 0, y = 0;
        return arc.map(([dx, dy]) => {
            x += dx;
            y += dy;
            return [x * sx + tx, y * sy + ty] as [number, number];
        });
    });
    const ring = (ids: number[]): Vec[] => {
        const pts: [number, number][] = [];
        for (const id of ids) {
            const a = id >= 0 ? arcs[id] : [...arcs[~id]].reverse();
            pts.push(...(pts.length ? a.slice(1) : a));
        }
        return pts.map(([lon, lat]) => toVec(lon, lat));
    };
    const facts = new Map(FACTS.map((c) => [c.name, c]));
    const lands: Land[] = [];
    for (const g of topo.objects.countries.geometries) {
        if (!g.arcs) continue;
        const polys = (g.type === "Polygon" ? [g.arcs] : g.arcs) as number[][][];
        const rings = polys.flatMap((poly) => poly.map(ring));
        const name = RENAME[g.properties.name] ?? g.properties.name;
        // Centre: average of the outer ring of the biggest polygon (good enough to aim the camera).
        const main = polys.map((p) => ring(p[0])).sort((a, b) => b.length - a.length)[0];
        const c = main.reduce<Vec>((s, v) => [s[0] + v[0], s[1] + v[1], s[2] + v[2]], [0, 0, 0]);
        const len = Math.hypot(...c) || 1;
        const f = facts.get(name);
        lands.push({
            name, rings,
            centre: [c[0] / len, c[1] / len, c[2] / len],
            continent: f?.continent ?? EXTRA_CONTINENT[name] ?? "",
            tier: f?.tier ?? 3,
            target: !NOT_TARGET.has(name),
        });
    }
    return lands.sort((a, b) => a.name.localeCompare(b.name));
}

export const LANDS: Land[] = decode();

export function findLand(text: string): Land | null {
    const t = norm(text);
    if (!t) return null;
    const alias = ALIASES[t];
    return LANDS.find((l) => norm(l.name) === t || (alias && l.name === alias)) ?? null;
}

export function suggestLands(text: string, limit = 6): Land[] {
    const t = norm(text);
    if (!t) return [];
    const aliasHits = Object.entries(ALIASES).filter(([k]) => k.startsWith(t)).map(([, v]) => v);
    const starts = LANDS.filter((l) => norm(l.name).startsWith(t) || aliasHits.includes(l.name));
    const has = LANDS.filter((l) => !starts.includes(l) && norm(l.name).includes(t));
    return [...starts, ...has].slice(0, limit);
}

const EARTH = 6371;
const angle = (a: Vec, b: Vec): number => Math.acos(Math.max(-1, Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2])));

/**
 * Border-to-border distance (km) between two countries: the closest pair of
 * outline points. Neighbours come out at (about) zero.
 */
export function borderKm(a: Land, b: Land): number {
    if (a === b) return 0;
    let best = Math.PI;
    // Thin out big outlines a little; it's plenty accurate for warmth.
    const pa = a.rings.flat().filter((_, i, arr) => arr.length < 400 || i % 2 === 0);
    const pb = b.rings.flat().filter((_, i, arr) => arr.length < 400 || i % 2 === 0);
    for (const p of pa) for (const q of pb) {
        const d = angle(p, q);
        if (d < best) best = d;
    }
    return best * EARTH;
}
