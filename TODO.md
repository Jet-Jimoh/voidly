# Voidly to-do checklist

Tick each item once it is built, `npm run build` passes, and it has been tested in the browser.

## Requested 2026-12-21
- [x] Arrow Brawl: bots aim worse, and their accuracy never improves as the waves go up
- [x] Crowd Rush: 3D look (track running into the distance, like the crowd-runner genre)
- [x] Crowd Rush: more depth with upgrades (bought between runs)
- [x] Crowd Rush: no limit on how big your crowd can get
- [x] Retro Football: better player graphics and more complexity (same treatment Retro Soccer got)
- [x] Arrow Brawl: the standard arrow takes up one arrow slot
- [x] Arrow Brawl: armour upgrades
- [x] Arrow Brawl: stamina refills slower and is used up slower
- [x] Arrow Brawl: new upgrade for stamina refill speed
- [x] Arrow Brawl: apples fly slower
- [x] Retro Football: laterals (pitch the ball to a teammate during a run)
- [x] Retro Football: move the QB back (and around) in the pocket yourself
- [x] Retro Football: defenders covering receivers stay on their man (no leaving him to sack the QB or chase a QB run too early)
- [x] Airline Captain (pilot game): add a trash can

## Still owed from the earlier batch
- [x] Snowboard Down (arcade): endless slope, trees and rocks, ramps with tricks, slalom flags, chasing avalanche
- [x] Traffic Jam (inside Puzzlemania): sliding-car 6×6 puzzles, graded by a solver
- [x] Word Search (inside Puzzlemania)
- [x] Harbour Master (long game, keeps progress)
- [x] Zoo Keeper (long game, keeps progress)

Each new game also needs: an entry in `src/games-list.ts`, a route in `src/main.ts` (unless it lives inside a collection), a thumbnail in `public/thumbs/`, a look theme, and a progress-reset entry if it keeps progress.

## Done
- [x] Retro Soccer: new player sprites, fouls, cards, penalties, headers, lofted passes, tactics
- [x] Pixel Peak: 12 new levels (Frost Peaks +2, Ember Peaks world), all verified solvable
- [x] Rough Ride: 12 short gimmick levels with odd vehicles and contraptions
- [x] Pixel Peak: Cloud Kingdom world (10 levels after The End: clouds, pastel one-way ledges), all verified solvable with 3/3 gems
- [x] Rough Ride: Jungle Run world (10 levels: Vine Valley to Lost Temple, palms and ferns), all finished by the test bot
- [x] Reload safety: every game now carries on after a reload (28 more games via `shared/auto-save.ts`; leaving to the homepage still starts fresh)
- [x] GitHub Pages: auto-deploy workflow, site works under /Voidly/
- [x] Retro Football: you play defense on AWAY drives (coverage calls Man / Cover 2 / Cover 3 / Blitz, control a defender, switch, dive tackle, or sim the drive)
- [x] Retro Football: bot offense (QB reads + accuracy by difficulty, pocket movement, throwaways, carrier lane-finding and jukes, play calls that adapt to your coverages, 4th-down decisions)
- [x] Retro Football: working run blocking (drive blocks, pulling guard on the counter), throw on the run behind the line, scramble drill, edge contain, deep zones stay on top, holding + pass interference flags
- [x] Better thumbnails for every game (depth shadows, lighting, sheen on all 76; redrew Retro Football, Pong, Zoo Keeper, Harbour Master, Night Survivors, Arrow Brawl, Knife Flip, Grapple Swing)
- [x] Games reshape to fit the device: canvas games with room to stretch pick their own width/height ratio (Snake, Rock Blaster, Galaxy Swarm, Sky Dodger, Stack Tower, Snowboard Down, Road Hopper, Space Dino, Void Runner, Paper Plane, Sky Ace, Night Survivors, Corsair Tides, Creature Catcher, Farm Life, Dig & Build); short landscape screens put the controls beside the board
- [x] World Guesser: name the mystery country from unlocking clues (where, flag colours, language, known for, name blanks, capital); wrong guesses show distance, direction and warmth; 5 rounds
- [x] Globe Glow: find the hidden country on a spinnable 3D globe; guesses glow blue (far) to red (close), measured border to border; continent hint, give up, best per difficulty; globe beside the guesses on landscape screens
- [x] Backend hosted: Render (voidly-api.onrender.com) + MongoDB Atlas; site calls it via the API_URL repo variable
- [x] Chat room: one shared room from the chat button in the corner card; your username when signed in, "Anonymous" when not (name set by the server); rate limit, 300-char cap, rude words starred out; opening it pauses the game
- [x] Arrow Brawl bosses toned down: their arrows no longer knock you down (just a small shove); less health, one helmet block (two from wave 15), breastplate only from wave 10 and softer, weaker and wider volleys, slower reload
- [x] Chat and Leaderboards are in the side menu (unread chat count shows on the menu button); the corner card keeps just menu + account
- [x] Leaderboards: every high score goes on an online board; "Fastest finish" (play time to reach the ending) for 19 games with an ending: Corsair Tides, Dig & Build, Red Colony, Creature Catcher, Night Survivors, Tower Defense, Turbo Karts, Rough Ride, Domination Front (match time), Pixel Peak, Grapple Swing, Star Clicker, Retro Soccer, and max-every-upgrade for Arrow Brawl, Ball Blast, Deep Cast, Void Runner, Sky Ace, Tank Duel
- [x] Account saves merge item by item (newest change wins, high scores keep the better number); nothing is uploaded until the account's copy has loaded; a different account on the same device gets its own save
- [x] Chat controls: delete your own message, report (3 reports hide it), hide a person, admins (ADMIN_USERNAMES on Render) delete anything and mute for a day/week
- [x] Friends: add by username, accept/decline, online dot; invite to Connect Four or Reversi (against each other) or Sudoku (together); moves checked every 1.5 s, survives a reload, rematch

- [x] Corner card during games: a tile-sized square in the first left slot when side games show; on phones a small pill (back + controller; the controller opens the full card)
- [x] Pixel Peak reshapes to fit (narrower view on tall phones, bigger tiles); the phone pill can be dragged up and down (remembered)
- [x] "More games from other creators" section under the main games: Reaction, SillySnake, Super Bounce Ball Maze, Sky Jumper (idev.games) and Happy Glass, Obby: Skateboard Race, Dummy Archers, Chess Online, Super Realistic Ragdoll, Snake 2048, Obby: Draw and Jump, Obby: Parkour with Ragdoll, Escape Chase, Skyblock 3D: Survival, Brawl Online, Moto X3M, 2 Minute Football QB Legend, Rivals FPS, Eat Blobs Simulator, Bridge Builder, Geometry Vibes 3D, Basket Random, Doodles Alive!, Ants: Color Puzzle, The MachinEGG, Car Destruction King, Voxplode, DeepMine, Trench Tycoon, Click Click Clicker, Ragdoll Soccer, Robby: Escape The Rooms (Playgama, links carry the partner clid), each credited to its developer or site and marked as not made by Voidly (list in src/partner-games.ts). Swapped in for the Gamezop games, whose frames said demo-only, no public use. Ends with "Want a game? …" linking widgets.playgama.com, idev.games/games and opening Feedback.
- [x] Feedback: 💡 Feedback in the menu. Anyone can send (5 an hour each). Admins (ADMIN_USERNAMES on Render) see the inbox in the same panel, with Done / Delete and a count badge. Server: feedback collection, GET/POST /api/feedback, /feedback/mark, /feedback/delete.
- [ ] Set ADMIN_USERNAMES in Render to your Voidly username so you can read feedback and moderate chat.
- [x] Stay signed in until you sign out: fixed the server treating every request as signed out once a token was over a day old (server/lib/session.ts refresh path never set the user). The startup check now signs out only on a clear 401 or a deleted account, not on server trouble.
- [x] Airline Captain: scenery blends from the home city's look to the destination's (colours, grass to snow, storm tint); cities sink behind the horizon after takeoff and rise into view before landing; scenery no longer jumps when the landing starts. Flying into the ground (cruise, or well short of the runway) crashes: "Too low! Pull up!" warning ~2 s ahead, autopilot/co-pilot keep clear, crash on the way = refunds + flown back home.
- [x] Iron Rails: zoom in up to 8× (was 2.2×); coastlines and borders smooth out when zoomed in close.
- [x] Profiles: display name (2–24 letters, can't copy someone else's username or name), picture + colour, an about-you line, favourite game. Shown on leaderboards, chat and friends; tap a name to open their card (friends, fastest finishes, member since, add friend). Server: player_profiles collection, GET/POST /api/profile/me, GET /api/profile?u=, GET /api/players/search?q=.
- [x] Friend search: suggestions show up after 3 letters, matching usernames and display names, with typo matching (arrow keys + Enter work).
- [x] Emoji look the same on every device: bundled Twemoji colour font (public/fonts/twemoji.woff2, 493 KB, cached offline) used on pages and canvases (src/emoji.ts); chess pieces, card suits and arrows stay as text. Credit in the menu (CC-BY 4.0).
- [x] Jigsaw (new game, /jigsaw): real jigsaw pieces with tabs, 12 original painted pictures (games/jigsaw/pictures.ts) or your own photo (kept on the device only), sizes 3×3 to 12×12. Pieces lock into the frame and snap to their neighbours on the table; pan, pinch/scroll zoom, Picture (faint guide), Edges only, Tidy. Survives a reload; fastest time per size goes on the leaderboards (jigsaw:best-time-sec:N); finished pictures get a tick.
- [x] Accessibility (menu → Accessibility, saved with your account): text size A / A+ / A++, reduce motion (no CSS animation, no screen shake in Arrow Brawl, Crowd Rush, Knife Flip, Ring Out, Retro Soccer, Rough Ride, Airline Captain), more contrast, easy-read font, colour help for red–green or blue–yellow colour blindness (src/accessibility.ts). Starts from the device's own reduce-motion / more-contrast settings.
- [x] Removed Café Tycoon.
- [x] Phone pill: tapping either half (‹ or the controller) goes home; it no longer opens the big menu card.
- [x] Lobby pictures (Game Night, Puzzlemania) load on GitHub Pages: they left out the site's base path.
- [x] Achievements: 45 across the site (src/achievements.ts), read from what games already save, so past progress counts. Menu → Achievements, a message when you earn one, badges on profile cards. Each is saved as voidly-progress:ach:<id> and survives a game reset; the server sends them with GET /api/profile.
- [x] Turbo Karts: 8 named tracks in two cups (Turbo, Storm), Mystery Cup keeps the random tracks, and Time Trial saves a best time per track with bronze/silver/gold medals (also on the leaderboards).
- [x] Night Survivors: 4 new weapons (Falling Stars, Moon Glaive, Spirit Wisps, Rune Traps) and 6 heroes to unlock, each with a starting weapon and strengths. Frost Shards now aim at the nearest monster.
- [x] Deep Cast: buy a boat (800 coins) to fish the ocean, 10 new kinds of fish and 6 legendary fish that visit for a short while; the journal is split into Lake and Ocean.
- [x] Iron Rails: 370 more cities in the empty parts of the map (about 140 in Canada, also Russia, Australia, Mongolia, Alaska, Greenland and more; real places from Natural Earth). Ferry lines between ports in 3 sizes, so far-off islands can join up. Maglev (500 km/h) after high-speed, from 80 regions. 4 new goals. Laying track on a big railway is about twice as fast.
- [x] Level builders for Rough Ride and Pixel Peak: private levels (saved with your account) or public ones (list, likes, reports, share links)
- [x] Online with friends: Chess, Battleship, Uno, Pool, Bowling, Bullseye, Shuffle Soccer, Tank Duel, Mini Golf and Fairway as well as Connect Four, Reversi and Sudoku. Moves, invites and messages arrive as they happen (the server holds the question open) instead of on a timer
- [x] Private chats: a Private tab in the chat for people with accounts; add people by username, take out, leave, delete, report; 💬 beside each friend
- [x] Orb Merge: squishy orbs that roll off each other instead of sticking. Jigsaw: an unfinished puzzle is kept until you finish it
- [x] Iron Rails: vacuum train after maglev (1,000 km/h, from 140 regions) and hydrofoil after the fast ferry (130 km/h, from 60 regions), with a goal for each
- [x] Iron Rails: the map goes round and round sideways, so Alaska and Russia are next to each other and lines can cross between them
- [x] Border Hop: travel over land between two countries by naming a neighbour each hop; hearts, hints, longer journeys as the run goes on, best score per difficulty, saved on reload
- [x] Account panel in two tabs (Friends, Profile) with sign out at the bottom, and a clear sign-in / create-account switch when signed out
- [ ] Gamepad support for action games (not started).
