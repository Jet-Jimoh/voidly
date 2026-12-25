// Openings to learn, with the reason for each of your moves in {braces}.

import { applyMove, fromSan, initialState, type Color, type Move } from "./rules";

export interface OpeningLine { id: string; name: string; text: string }
export interface Opening { name: string; side: Color; about: string; lines: OpeningLine[] }

const E5 = "e4 {Take the centre and open lines for the bishop and queen.} e5 Nf3 {Bring out a knight and attack the e5 pawn.}";
const SIC = "e4 c5 {Fight for d4 from the side. The game becomes unbalanced straight away.} Nf3 d6 {Guard e5 and let the light bishop out.} d4 cxd4 {Trade a side pawn for a centre pawn.} Nxd4 Nf6 {Develop and attack e4.} Nc3";
const QG = "d4 {A centre pawn the queen already guards.} d5 c4 {The gambit: offer a side pawn to pull Black's pawn out of the centre.}";
const IND = "d4 Nf6 {Stop White from playing e4 too easily.} c4";

export const OPENINGS: Opening[] = [
    { name: "Italian Game", side: "w", about: "Quick, natural moves aimed at f7. The best first opening.", lines: [
        { id: "it1", name: "Quiet line", text: `${E5} Nc6 Bc4 {Aim at f7, which only the king guards.} Bc5 c3 {Prepare to push d4 later with a pawn behind it.} Nf6 d3 {Hold e4 and open the other bishop.} d6 O-O {King safe. Now you can plan.} O-O` },
        { id: "it2", name: "Knight attack", text: `${E5} Nc6 Bc4 {Aim at f7.} Nf6 Ng5 {Attack f7 twice. Black must react right now.} d5 exd5 {Take, and hit the knight.} Na5 Bb5+ {Move the bishop with check.} c6 dxc6 {Take another pawn.} bxc6 Be2 {Step back. You're a pawn up, and Black has the faster pieces.}` },
    ] },
    { name: "Ruy Lopez", side: "w", about: "Slow pressure on the knight that holds e5.", lines: [
        { id: "ruy1", name: "Main line", text: `${E5} Nc6 Bb5 {Press on the knight that guards e5.} a6 Ba4 {Keep the pressure.} Nf6 O-O {Castle. If Black takes e4, you win it back on the open file.} Be7 Re1 {Guard e4.} b5 Bb3 {Back to a good diagonal.} d6 c3 {Give the bishop a hole, and get ready for d4.} O-O` },
        { id: "ruy2", name: "Exchange", text: `${E5} Nc6 Bb5 {Press on the knight.} a6 Bxc6 {Trade, and leave Black with doubled pawns.} dxc6 O-O {Castle first. The e5 pawn isn't really free yet.} f6 d4 {Open the centre, where you have the healthier pawns.}` },
    ] },
    { name: "Scotch Game", side: "w", about: "Open the centre on move three.", lines: [
        { id: "sc1", name: "Trade knights", text: `${E5} Nc6 d4 {Break the centre open at once.} exd4 Nxd4 {A strong knight in the middle.} Nf6 Nxc6 {Trade before Black gets comfortable.} bxc6 e5 {Chase the other knight.}` },
        { id: "sc2", name: "Bishop line", text: `${E5} Nc6 d4 {Break the centre open.} exd4 Nxd4 {Centre knight.} Bc5 Be3 {Guard the knight and offer a trade.} Qf6 c3 {Guard it once more.}` },
    ] },
    { name: "King's Gambit", side: "w", about: "Give a pawn on move two and attack. Wild.", lines: [
        { id: "kg1", name: "Accepted", text: "e4 {Take the centre.} e5 f4 {Offer a pawn to pull Black away from the centre.} exf4 Nf3 {Develop and stop the queen check on h4.} g5 h4 {Break up Black's pawns before they settle.} g4 Ne5 {Jump forward: the knight eyes f7 and g4.}" },
    ] },
    { name: "Queen's Gambit", side: "w", about: "Offer a side pawn for control of the centre.", lines: [
        { id: "qg1", name: "Declined", text: `${QG} e6 Nc3 {Add pressure on d5.} Nf6 Bg5 {Pin the knight to the queen.} Be7 e3 {Build a solid base and let the bishop out.} O-O Nf3 {Nearly ready to castle.}` },
        { id: "qg2", name: "Accepted", text: `${QG} dxc4 Nf3 {No rush: the pawn can't be kept. Stop e5 first.} Nf6 e3 {Now the bishop attacks c4.} e6 Bxc4 {Pawn regained, with a better centre.} c5 O-O {Safe and ahead.}` },
        { id: "qg3", name: "Slav", text: `${QG} c6 Nf3 {Develop and watch e5.} Nf6 Nc3 {Pressure on d5.} dxc4 a4 {Stop Black holding the pawn with b5.} Bf5 e3 {Open the bishop's path to c4.}` },
    ] },
    { name: "London System", side: "w", about: "The same safe setup against almost anything.", lines: [
        { id: "lo1", name: "Main setup", text: "d4 {Solid centre pawn.} d5 Bf4 {Get this bishop out before the pawns shut it in.} Nf6 e3 {Support d4 and free the other bishop.} c5 c3 {A pyramid of pawns.} Nc6 Nd2 {Leave f3 for the other knight.} e6 Ngf3 {Both knights out.} Bd6 Bg3 {Keep the good bishop. If Black takes, your h-file opens.}" },
    ] },
    { name: "English Opening", side: "w", about: "Fight for the centre from the side.", lines: [
        { id: "en1", name: "Four knights", text: "c4 {Control d5 without showing your plan.} e5 Nc3 {More control of d5.} Nf6 Nf3 {Attack e5.} Nc6 g3 {The bishop will go to g2 and rule the long diagonal.} d5 cxd5 {Trade a side pawn for a centre pawn.} Nxd5 Bg2 {Aim right across the board.}" },
    ] },
    { name: "Sicilian Defence", side: "b", about: "The fighting answer to e4.", lines: [
        { id: "si1", name: "Najdorf", text: `${SIC} a6 {Keep White's pieces off b5 and get ready for b5 yourself.} Be2 e5 {Take space and push the knight away.} Nb3 Be7 {Ready to castle.}` },
        { id: "si2", name: "Dragon", text: `${SIC} g6 {The bishop will breathe fire down the long diagonal.} Be3 Bg7 {There it is. It aims all the way to b2.} f3 O-O {Safe behind the bishop.}` },
    ] },
    { name: "French Defence", side: "b", about: "Solid, then hit back at White's centre.", lines: [
        { id: "fr1", name: "Classical", text: "e4 e6 {Prepare d5 with support.} d4 d5 {Challenge the centre.} Nc3 Nf6 {Attack e4 again.} Bg5 Be7 {Break the pin.} e5 Nfd7 {Step back. Next you hit the centre with c5.}" },
        { id: "fr2", name: "Advance", text: "e4 e6 {Prepare d5.} d4 d5 {Challenge the centre.} e5 c5 {Hit the bottom of the pawn chain.} c3 Nc6 {More pressure on d4.} Nf3 Qb6 {Attack d4 and b2 at once.}" },
    ] },
    { name: "Caro-Kann", side: "b", about: "Like the French, but your bishop gets out.", lines: [
        { id: "ck1", name: "Classical", text: "e4 c6 {Prepare d5 without blocking the bishop.} d4 d5 {Challenge the centre.} Nc3 dxe4 {Take before White pushes past.} Nxe4 Bf5 {Bishop out, attacking the knight.} Ng3 Bg6 {Keep it.} h4 h6 {Give the bishop a hole.} Nf3 Nd7 {Stop the knight from jumping to e5.}" },
        { id: "ck2", name: "Advance", text: "e4 c6 {Prepare d5.} d4 d5 {Challenge the centre.} e5 Bf5 {Bishop out before e6 shuts it in.} Nf3 e6 {Solid.} Be2 c5 {Now hit White's centre.}" },
    ] },
    { name: "Scandinavian", side: "b", about: "Hit e4 straight away. Little to memorise.", lines: [
        { id: "sd1", name: "Queen to a5", text: "e4 d5 {Challenge the centre on move one.} exd5 Qxd5 {Take back.} Nc3 Qa5 {Move the queen somewhere safe, pinning ideas in hand.} d4 Nf6 {Develop.} Nf3 c6 {Give the queen a way home.}" },
    ] },
    { name: "King's Indian", side: "b", about: "Let White build a centre, then blow it up.", lines: [
        { id: "ki1", name: "Main line", text: `${IND} g6 {Prepare the long diagonal.} Nc3 Bg7 {The key piece of this opening.} e4 d6 {Hold back the e5 push.} Nf3 O-O {King first.} Be2 e5 {Now strike at the centre.} O-O Nc6 {Force White to decide in the middle.}` },
    ] },
    { name: "Nimzo-Indian", side: "b", about: "Pin the knight and control e4 with pieces.", lines: [
        { id: "ni1", name: "Main line", text: `${IND} e6 {Open the bishop's path.} Nc3 Bb4 {Pin the knight, so White can't get e4 in.} e3 O-O {Castle quickly.} Bd3 d5 {Now take your share of the centre.} Nf3 c5 {Strike from the other side too.}` },
        { id: "ni2", name: "Queen's Indian", text: `${IND} e6 {Open the bishop's path.} Nf3 b6 {No knight to pin, so aim at e4 from b7 or a6.} g3 Ba6 {Attack c4 right away.}` },
    ] },
];

export interface BookMove { san: string; note?: string; move: Move }

/** A line's moves, with the notes on them. */
export function readLine(line: OpeningLine): BookMove[] {
    const out: BookMove[] = [];
    let s = initialState();
    for (const [, san, note] of line.text.matchAll(/([^\s{}]+)(?:\s*\{([^}]*)\})?/g)) {
        const move = fromSan(s, san);
        if (!move) throw new Error(`${line.id}: ${san}`);
        out.push({ san, note, move });
        s = applyMove(s, move);
    }
    return out;
}

const NAMES: [string, string][] = [
    ["e4 e5", "Open Game"], ["e4 e5 Nf3 Nf6", "Petrov Defence"], ["e4 e5 Nc3", "Vienna Game"], ["e4 e5 Nf3 d6", "Philidor Defence"], ["e4 e5 Bc4", "Bishop's Opening"],
    ["e4 e5 Nf3 Nc6 Nc3 Nf6", "Four Knights Game"], ["e4 e5 Nf3 Nc6 Bc4", "Italian Game"], ["e4 e5 Nf3 Nc6 Bc4 Nf6", "Two Knights Defence"], ["e4 e5 Nf3 Nc6 Bb5", "Ruy Lopez"], ["e4 e5 Nf3 Nc6 d4", "Scotch Game"], ["e4 e5 f4", "King's Gambit"],
    ["e4 c5", "Sicilian Defence"], ["e4 e6", "French Defence"], ["e4 c6", "Caro-Kann Defence"], ["e4 d5", "Scandinavian Defence"], ["e4 Nf6", "Alekhine's Defence"], ["e4 d6", "Pirc Defence"], ["e4 g6", "Modern Defence"], ["e4 Nc6", "Nimzowitsch Defence"], ["e4 b6", "Owen's Defence"],
    ["d4 d5", "Queen's Pawn Game"], ["d4 d5 c4", "Queen's Gambit"], ["d4 d5 c4 e6", "Queen's Gambit Declined"], ["d4 d5 c4 dxc4", "Queen's Gambit Accepted"], ["d4 d5 c4 c6", "Slav Defence"], ["d4 d5 Bf4", "London System"], ["d4 Nf6 Bf4", "London System"],
    ["d4 Nf6", "Indian Defence"], ["d4 Nf6 c4 g6", "King's Indian Defence"], ["d4 Nf6 c4 g6 Nc3 d5", "Grünfeld Defence"], ["d4 Nf6 c4 e6 Nc3 Bb4", "Nimzo-Indian Defence"], ["d4 Nf6 c4 e6 Nf3 b6", "Queen's Indian Defence"], ["d4 Nf6 c4 c5", "Benoni Defence"], ["d4 f5", "Dutch Defence"],
    ["c4", "English Opening"], ["Nf3", "Réti Opening"], ["b3", "Larsen's Opening"], ["f4", "Bird's Opening"], ["g3", "Hungarian Opening"],
];

/** The name of the opening these moves began with, and how many of them are known theory here. */
export function openingOf(sans: string[]): { name: string; book: number } {
    const said = `${sans.join(" ")} `;
    let name = "", book = 0;
    for (const [line, n] of NAMES) if (said.startsWith(`${line} `) && line.split(" ").length >= book) { name = n; book = line.split(" ").length; }
    for (const o of OPENINGS) for (const l of o.lines) {
        const moves = l.text.replace(/\{[^}]*\}/g, "").trim().split(/\s+/);
        let i = 0;
        while (i < moves.length && moves[i] === sans[i]) i++;
        book = Math.max(book, i);
    }
    return { name, book };
}
