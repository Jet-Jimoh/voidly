// The lessons, from how a pawn moves to winning with a king and rook. Each is
// a few short steps: something to read, stars to collect with one piece, a
// move (or a few) to find, or an ending to play out against the computer.
//
// Positions are FEN; moves are written "e2e4".

export type Step = { fen: string; say: string } & (
    | { kind: "read"; arrows?: string; marks?: string }
    /** Move only the piece on `who`, onto every star. Black doesn't move. */
    | { kind: "stars"; who: string; stars: string; par: number }
    /** Your moves and the replies, alternately. `alts` also count as the first move; `says` is shown before each later move of yours. */
    | { kind: "line"; line: string; alts?: string; says?: string[]; done: string; wrong?: string }
    | { kind: "play"; goal: "mate" | "queen"; done: string }
);

export interface Lesson { id: string; title: string; icon: string; steps: Step[] }
export interface LessonGroup { title: string; lessons: Lesson[] }

const read = (fen: string, say: string, arrows?: string, marks?: string): Step => ({ kind: "read", fen, say, arrows, marks });
const stars = (fen: string, who: string, list: string, par: number, say: string): Step => ({ kind: "stars", fen, who, stars: list, par, say });
const find = (fen: string, line: string, say: string, done: string, more: { alts?: string; says?: string[]; wrong?: string } = {}): Step => ({ kind: "line", fen, line, say, done, ...more });
const play = (fen: string, goal: "mate" | "queen", say: string, done: string): Step => ({ kind: "play", fen, goal, say, done });

const START = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq -";

export const LESSONS: LessonGroup[] = [
    {
        title: "How the pieces move", lessons: [
            { id: "pawn", title: "The pawn", icon: "p", steps: [
                read("8/8/8/8/8/8/4P3/8 w - -", "Pawns only go forward, one square at a time. On its very first move, a pawn may go two.", "e2e3 e2e4"),
                stars("8/8/8/8/8/8/4P3/8 w - -", "e2", "e4 e7", 4, "Walk the pawn up to both stars. Use its two-square first move."),
                find("8/8/8/3p4/4P3/8/8/8 w - -", "e4d5", "Pawns take diagonally, one square forward. Take the black pawn.", "Straight to move, diagonal to take."),
                find("8/8/8/3pn3/4P3/8/8/8 w - -", "e4d5", "This pawn is stuck: it can't take the knight in front of it. Find what it can do.", "A pawn can never take the piece straight ahead."),
            ] },
            { id: "rook", title: "The rook", icon: "r", steps: [
                stars("8/8/8/8/8/8/8/R7 w - -", "a1", "a7 g7 g2", 3, "Rooks go in straight lines, as far as they like. Collect the stars in 3 moves."),
                stars("8/8/2P5/8/8/2R2P2/8/8 w - -", "c3", "c5 h5 h3", 3, "Rooks can't jump. Find a way around your own pawns."),
                stars("8/8/8/2p2p2/8/2R5/8/8 w - -", "c3", "c5 f5", 2, "You take a piece by landing on it. Take both pawns."),
            ] },
            { id: "bishop", title: "The bishop", icon: "b", steps: [
                stars("8/8/8/8/8/8/8/2B5 w - -", "c1", "h6 f8 a3", 3, "Bishops go diagonally, as far as they like."),
                stars("8/1p3p2/8/3B4/8/1p3p2/8/8 w - -", "d5", "b7 f7 b3 f3", 5, "A bishop stays on one colour all game. All four pawns are on its colour, so take them all."),
            ] },
            { id: "queen", title: "The queen", icon: "q", steps: [
                stars("8/8/8/8/8/8/8/3Q4 w - -", "d1", "d8 h4 a4", 3, "The queen moves like a rook and a bishop put together. She is your strongest piece."),
                stars("3p4/8/8/p6p/8/8/8/3Q4 w - -", "d1", "d8 a5 h5", 3, "Take all three pawns in 3 moves."),
            ] },
            { id: "knight", title: "The knight", icon: "n", steps: [
                read("8/8/8/8/3N4/8/8/8 w - -", "A knight moves in an L: two squares one way, then one to the side. It's the only piece that can jump over others.", "d4b3 d4b5 d4c2 d4c6 d4e2 d4e6 d4f3 d4f5"),
                stars("8/8/8/8/8/8/8/1N6 w - -", "b1", "c3 d5 f6", 3, "Hop to the three stars."),
                stars("8/8/3p4/1p6/3N4/5p2/8/8 w - -", "d4", "f3 b5 d6", 4, "Take the three pawns. One of them needs a hop back first."),
            ] },
            { id: "king", title: "The king", icon: "k", steps: [
                stars("8/8/8/8/8/8/8/4K3 w - -", "e1", "e2 f3 g4", 3, "The king goes one square in any direction. If he's trapped, you lose, so he is worth more than everything else."),
                find("8/8/8/8/8/8/3r4/4K3 w - -", "e1d2", "The king can take pieces too. This rook has nobody guarding it.", "Taken for free."),
                find("8/8/8/b7/8/8/3r4/4K3 w - -", "e1f1", "Now a bishop guards the rook. A king may never step where he could be taken. Find his only safe square.", "The rook covers e2, f2 and d1, and the bishop covers the rook."),
            ] },
            { id: "worth", title: "What pieces are worth", icon: "q", steps: [
                read(START, "Count a pawn as 1, a knight or bishop as 3, a rook as 5 and the queen as 9. Before you trade, check that you get at least as much as you give."),
                find("6k1/8/8/1b2R2q/8/8/8/6K1 w - -", "e5h5", "Your rook can take the bishop or the queen. Take the one worth more.", "9 points instead of 3."),
                find("6k1/8/3p4/4p3/8/2n5/1P2Q3/6K1 w - -", "b2c3", "Your queen could take the e5 pawn, but another pawn would take her back. Find the piece you can win for nothing.", "A free knight, and your queen is no longer under attack.", { wrong: "Look for a black piece that nothing defends." }),
                find("6k1/pp3ppp/2n5/8/3r4/2B5/PP3PPP/6K1 w - -", "c3d4", "The rook is guarded by a knight. Is it still worth taking with your bishop?", "Yes: you give 3 and get 5."),
            ] },
        ],
    },
    {
        title: "Rules to know", lessons: [
            { id: "check", title: "Check", icon: "k", steps: [
                find("6k1/8/4r3/8/8/1B6/8/4K3 w - -", "b3e6", "Your king is attacked: that's check, and you must deal with it now. One way is to take the attacker.", "Taking the attacker is usually the best answer.", { wrong: "That gets out of check, but you can win the rook instead." }),
                find("4r1k1/8/8/8/8/8/3P1P2/3QKB2 w - -", "f1e2", "Another way is to put a piece in between. Block with the piece worth less.", "The bishop shields the king, and the queen guards the bishop.", { wrong: "That blocks too, but it offers a queen for a rook. Use the bishop." }),
                find("6k1/4r3/8/8/8/8/3P4/3RK3 w - -", "e1f2", "The last way is to step aside. Move the king off the rook's line.", "Take, block or move. If none of the three is possible, it's checkmate.", { alts: "e1f1" }),
            ] },
            { id: "mate", title: "Checkmate", icon: "k", steps: [
                find("6k1/5ppp/8/8/8/8/5PPP/3R2K1 w - -", "d1d8", "Checkmate is a check with no way out, and it wins the game. Black's king is boxed in by his own pawns. Finish it.", "The rook covers the whole back row."),
                find("7k/8/6K1/8/8/8/8/1Q6 w - -", "b1b8", "Your king already covers the squares in front of Black's king. Give the check that ends it.", "King and queen work together."),
                find("6k1/5ppp/8/8/3B2Q1/8/5PPP/6K1 w - -", "g4g7", "The queen can land right next to the king, as long as something guards her.", "The bishop guards the queen, so the king can't take her."),
            ] },
            { id: "stalemate", title: "Stalemate and draws", icon: "k", steps: [
                read("7k/5Q2/6K1/8/8/8/8/8 b - -", "It's Black's move. He isn't in check, but every square is covered, so he has no legal move. That's stalemate, and it's a draw, even though White has a whole queen.", "", "g8 g7 h7"),
                find("7k/8/6K1/8/8/8/5Q2/8 w - -", "f2f8", "Don't fall for it. Win at once instead of trapping the king without a check.", "Checkmate, not stalemate.", { wrong: "Careful: look for a check that ends the game." }),
                read("8/8/4k3/8/8/3NK3/8/8 w - -", "Three more ways to draw: the same position comes up three times, 50 moves pass with no pawn move or capture, or neither side has enough left to give mate, like here."),
            ] },
            { id: "castle", title: "Castling", icon: "r", steps: [
                find("4k3/8/8/8/8/8/5PPP/4K2R w K -", "e1g1", "Once a game, the king can go two squares towards a rook, and the rook hops to his other side. Move the king to g1.", "The king is tucked away and the rook is in play."),
                find("4k3/8/8/8/8/8/PPP5/R3K3 w Q -", "e1c1", "It works on the other side too. Castle towards the a1 rook.", "Neither piece may have moved before, and the squares between must be empty."),
                find("4kr2/8/8/8/8/8/PPP3PP/R3K2R w KQ -", "e1c1", "You can't castle out of check, through an attacked square, or into check. Black's rook covers f1. Which side still works?", "Kingside would pass through f1. Queenside is fine."),
            ] },
            { id: "passant", title: "En passant", icon: "p", steps: [
                read("4k3/3p4/8/4P3/8/8/8/4K3 b - -", "Black is about to push his pawn two squares, right past yours.", "d7d5"),
                find("4k3/8/8/3pP3/8/8/8/4K3 w - d6", "e5d6", "When a pawn jumps two squares and lands beside yours, you may take it as if it had only gone one. Do it now: you only get the very next move.", "Your pawn lands behind it, and the black pawn comes off."),
            ] },
            { id: "promote", title: "Promotion", icon: "q", steps: [
                find("8/4P3/8/8/8/8/k7/6K1 w - -", "e7e8q", "A pawn that reaches the far end becomes any piece you like. Make a queen.", "Yes, you can have two queens."),
                find("3r2k1/4P3/8/8/8/8/8/6K1 w - -", "e7d8q", "Pawns can take and promote in the same move.", "A rook gone, a queen gained, and check."),
                find("8/2q1P1k1/8/8/8/8/PP6/6K1 w - -", "e7e8n", "Very rarely, something other than a queen is better. Which piece checks the king and attacks the queen at once?", "The knight takes the queen next.", { wrong: "Think of the piece that moves in an L." }),
            ] },
        ],
    },
    {
        title: "Tactics", lessons: [
            { id: "free", title: "Free pieces", icon: "n", steps: [
                find("6k1/pp3ppp/2p5/n3b3/8/2N2NP1/PP3P1P/6K1 w - -", "f3e5", "Most games are lost by leaving a piece unguarded. After every move, look for one. Black has left one here.", "Before each move, ask: what can be taken?"),
                find("6k1/1p3ppp/p7/3r4/8/1B6/PP3PPP/6K1 w - -", "b3d5", "Spot it?", "Bishops hit from far away, so they're easy to miss."),
            ] },
            { id: "fork", title: "The fork", icon: "n", steps: [
                find("r3k3/ppp2ppp/8/3N4/8/8/PPP2PPP/4K3 w q -", "d5c7 e8d7 c7a8", "A fork attacks two things with one piece. Black can only save one. Find the knight's fork.", "The king had to move, so the rook was yours.", { says: ["Now collect."] }),
                find("6k1/pp3ppp/8/2n1b3/8/2P5/PP1P1PPP/6K1 w - -", "d2d4 e5d6 d4c5", "Pawns make great forks: they're cheap, so nobody wants to trade with them.", "A pawn won a whole knight.", { says: ["The bishop ran. Take the other one."] }),
                find("6k1/pp3pp1/7p/8/7r/8/PP3PPP/3Q2K1 w - -", "d1d8 g8h7 d8h4", "The queen forks in every direction. Check the king and hit the rook.", "Look for checks first: the other side has to answer them.", { says: ["Take the rook."] }),
            ] },
            { id: "pin", title: "The pin", icon: "b", steps: [
                find("4k3/pp3ppp/8/4q3/8/8/PPN2PPP/5RK1 w - -", "f1e1 e5e1 c2e1", "A pinned piece can't move without exposing something behind it. The queen and king are on one line. Pin her.", "A queen for a rook.", { says: ["She took your rook, but it was guarded."] }),
                find("r3k3/pp4pp/5p2/4n3/8/8/PP3PPP/4R1K1 w q -", "f2f4 e8d7 f4e5", "This knight is already pinned to the king, but it's guarded. Attack it again, with something small.", "Pile up on pinned pieces: they can't run away.", { says: ["Take it."] }),
            ] },
            { id: "skewer", title: "The skewer", icon: "r", steps: [
                find("4q3/8/8/4k3/8/8/1P4PP/R5K1 w - -", "a1e1 e5d6 e1e8", "A skewer is a pin turned around: the bigger piece is in front and has to move, and you take what's behind.", "The king stepped aside and the queen fell.", { says: ["Take what was hiding behind him."] }),
                find("8/1p4r1/8/8/3k4/8/PP3PP1/4B1K1 w - -", "e1c3 d4d5 c3g7", "Bishops do it on diagonals. King in front, rook behind.", "And the bishop was guarded by the b-pawn the whole time.", { says: ["The way is clear."] }),
            ] },
            { id: "discover", title: "Discovered attack", icon: "b", steps: [
                read("4k3/pp3ppp/8/8/q3N3/2P5/PP3PPP/4R1K1 w - -", "Move the knight and the rook behind it gives check. So the knight gets a free move, wherever it goes.", "e1e8"),
                find("4k3/pp3ppp/8/8/q3N3/2P5/PP3PPP/4R1K1 w - -", "e4c5 e8f8 c5a4", "Where should the knight go to win the most?", "Two attacks in one move, and Black could only answer the check.", { says: ["Black dealt with the check. Now take the queen."], wrong: "That gives check too, but another square also attacks the queen." }),
            ] },
            { id: "guard", title: "Remove the guard", icon: "n", steps: [
                find("6k1/pp3ppp/2n5/1B6/3b4/5N2/PP3PPP/6K1 w - -", "b5c6 b7c6 f3d4", "Black's bishop is only safe because the knight guards it. Get rid of the guard.", "When a piece is guarded once, look at the guard.", { says: ["Nothing protects the bishop now."] }),
            ] },
            { id: "backrank", title: "Back-row mates", icon: "r", steps: [
                find("r2r2k1/5ppp/8/8/8/8/3Q1PPP/3R2K1 w - -", "d2d8 a8d8 d1d8", "Black's king has no air, and only the a8 rook guards the back row. Give up something big to break through.", "A queen is a small price for checkmate.", { says: ["Now finish it."] }),
                find("3r2k1/pp3ppp/8/8/8/8/PPR2PPP/6K1 w - -", "h2h3", "Now it's your king with no air: Black threatens mate on d1. Give him a way out.", "One quiet pawn move, and that whole problem is gone for good.", { alts: "g2g3 h2h4 g2g4 f2f3 f2f4 g1f1 c2c1", wrong: "Black still mates on d1. Give your king a square to run to." }),
            ] },
            { id: "smother", title: "Smothered mate", icon: "n", steps: [
                find("6rk/6pp/8/6N1/8/8/8/6K1 w - -", "g5f7", "A king surrounded by his own pieces can be mated by a lone knight, because nothing can block a jump.", "Smothered by his own army."),
                find("5r1k/6pp/7N/8/2Q5/8/6PP/6K1 w - -", "c4g8 f8g8 h6f7", "Make it happen yourself: force a black piece onto g8.", "One of the oldest tricks in chess.", { says: ["Now the king is smothered."] }),
            ] },
        ],
    },
    {
        title: "Starting well", lessons: [
            { id: "centre", title: "Take the centre", icon: "p", steps: [
                read(START, "These four squares matter most. Pieces near them reach the whole board, and pieces on the edge don't.", "", "d4 e4 d5 e5"),
                find(START, "e2e4", "Put a pawn in the middle, two squares forward.", "It also opens a door for your bishop and queen.", { alts: "d2d4", wrong: "Try the king's pawn or the queen's pawn, two squares." }),
            ] },
            { id: "develop", title: "Get everyone out", icon: "n", steps: [
                find("rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq -", "g1f3 b8c6 f1c4 f8c5 e1g1", "Knights first. Bring the king's knight out so it attacks the e5 pawn.", "Three moves, and two pieces are out and the king is safe. That's a good opening, whatever it's called.", {
                    says: ["Now the king's bishop: to c4, looking at Black's weakest square, f7.", "The way is clear, so castle."], wrong: "Good openings use each move to bring out something new. Try the move described.",
                }),
            ] },
            { id: "scholar", title: "The four-move mate", icon: "q", steps: [
                find("r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq -", "h5f7", "Beginners often lose like this. The queen and bishop both aim at f7. Finish it.", "Now learn to stop it."),
                find("r1bqkbnr/pppp1ppp/2n5/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR b KQkq -", "g7g6", "You're Black, and White threatens mate on f7. Push the queen away.", "She has to move again, and you got a useful move for free.", { alts: "d8e7", wrong: "White still takes on f7. Block the queen's path or guard the pawn." }),
                find("r1bqkbnr/pppp1p1p/2n3p1/4p3/2B1P3/5Q2/PPPP1PPP/RNB1K1NR b KQkq -", "g8f6", "She's aiming at f7 again. Block her and bring out a piece in one move.", "Black is already doing better: White's queen came out too early."),
            ] },
        ],
    },
    {
        title: "Finishing the game", lessons: [
            { id: "ladder", title: "Two rooks: the ladder", icon: "r", steps: [
                find("8/8/8/8/k7/7R/6R1/6K1 w - -", "g2g4 a4b5 h3h5 b5c6 g4g6 c6d7 h5h7 d7e8 g6g8", "One rook guards a row, the other gives check on the next, and the king is pushed up the board. The h3 rook already guards the third row, so check with the other.", "Step by step, like climbing a ladder.", {
                    says: ["The g4 rook guards the row now. Check with the other.", "Same again.", "And again.", "Last step."], wrong: "Leave the rook that's guarding the row. Give check with the other one, on the king's row.",
                }),
                play("8/8/8/4k3/8/8/8/RR4K1 w - -", "mate", "Now on your own, against a king that fights back. If he comes too close to a rook, slide it to the far side.", "You'll never miss this win again."),
            ] },
            { id: "kq", title: "King and queen", icon: "q", steps: [
                read("8/8/8/4k3/8/2Q5/8/4K3 b - -", "Shrink the king's box with the queen, a knight's move away from him. When he's on the edge, bring your own king up to help. Don't leave him without a move, or it's stalemate."),
                play("8/8/8/4k3/8/8/8/3QK3 w - -", "mate", "Drive him to the edge, bring your king, and mate.", "This ending comes up all the time, because pawns become queens."),
            ] },
            { id: "kr", title: "King and rook", icon: "r", steps: [
                find("4k3/8/4K3/8/8/8/8/7R w - -", "h1h8", "When the kings face each other, a check from the side is mate.", "That's the picture to aim for."),
                play("8/8/8/4k3/8/8/8/4K2R w - -", "mate", "Harder: your king has to help. Cut the king off with the rook, walk yours up to face his, and check when they're lined up. Waiting moves with the rook are fine.", "That's a real skill. Plenty of players can't do this."),
            ] },
            { id: "race", title: "Run, pawn, run", icon: "p", steps: [
                read("8/8/8/1P3k2/8/8/8/6K1 w - -", "Can the king catch the pawn? Draw a square from the pawn to the far end. It's your move, so the king needs to be able to step inside it after you push. He can't.", "b5b8", "b5 c5 d5 e5 b8 c8 d8 e8"),
                find("8/8/8/1P3k2/8/8/8/6K1 w - -", "b5b6 f5e6 b6b7 e6d7 b7b8q", "Run.", "No counting move by move: just look at the square.", { says: ["Keep going.", "One more."] }),
            ] },
            { id: "opposition", title: "King and pawn", icon: "k", steps: [
                find("8/4k3/8/4K3/8/4P3/8/8 w - -", "e3e4", "The kings face each other, and whoever has to move gives way. Use your pawn to make it Black's turn.", "Now Black's king must step aside and yours gets through.", { wrong: "That can still win, but there's a simpler way: spend a move with the pawn, so Black has to give way." }),
                play("4k3/8/4K3/4P3/8/8/8/8 w - -", "queen", "Get the pawn home. The king goes first, and the pawn follows.", "King in front of the pawn: that's how these are won."),
            ] },
        ],
    },
];

export const ALL_LESSONS: Lesson[] = LESSONS.flatMap((g) => g.lessons);
