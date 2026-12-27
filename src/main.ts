import { emojiReady } from "./emoji";
import themeCss from "../theme.css?inline";

import { registerRoute, setFallback, startRouter, navigate, innerGame, toUrl } from "./router";
import { collectionOf } from "./games-list";
import { renderHub } from "../components/hub/hub-view";
import { mountGameHost, type GameBuilder } from "./game-shell";
import { buildBehindLoader, cancelPendingBuild } from "./game-loading";
import { initSideMenu } from "../components/menu/side-menu";
import { initAccountPanel } from "../components/account/account";
import { initChatPanel } from "../components/chat/chat";
import { initAppCardPill } from "../components/app-card/app-card";
import { PARTNER_GAMES, PARTNER_GAMES_LIVE, partnerPath, mountPartnerGame } from "./partner-games";
import { initLeaderboardPanel } from "../components/leaderboard/leaderboard";
import { initAchievementsPanel } from "../components/achievements/achievements";
import { initAchievements } from "./achievements";
import { initFeedbackPanel } from "../components/feedback/feedback";
import { initLeaderboards } from "./leaderboards";
import { initSocial } from "./social";
import { initInstallBanner } from "../components/install-banner/install-banner";
import { recordRecentGame } from "../shared/recent-games";
import { recordPlay, flushPendingViews } from "./global-views";
import { initGlobalClickSound } from "../shared/sound";
import { initGameDataSync } from "./game-data-sync";
import { restoreSession } from "./auth";
import { initAccessibility } from "./accessibility";
import { initA11yMenu } from "../components/menu/a11y-menu";

import snakeCss from "../games/snake/snake.css?inline";
import { mount as mountSnake } from "../games/snake/snake";

import matchingCss from "../games/matching/matching.css?inline";
import { mount as mountMatching } from "../games/matching/matching";

import connectFourCss from "../games/connect-four/connect-four.css?inline";
import { mount as mountConnectFour } from "../games/connect-four/connect-four";

import twoZeroFourEightCss from "../games/2048/2048.css?inline";
import { mount as mount2048 } from "../games/2048/2048";

import tetrisCss from "../games/tetris/tetris.css?inline";
import { mount as mountTetris } from "../games/tetris/tetris";

import skyDodgerCss from "../games/sky-dodger/sky-dodger.css?inline";
import { mount as mountSkyDodger } from "../games/sky-dodger/sky-dodger";

import minesweeperCss from "../games/minesweeper/minesweeper.css?inline";
import { mount as mountMinesweeper } from "../games/minesweeper/minesweeper";

import lightsOutCss from "../games/lights-out/lights-out.css?inline";
import { mount as mountLightsOut } from "../games/lights-out/lights-out";

import jigsawCss from "../games/jigsaw/jigsaw.css?inline";
import { mount as mountJigsaw } from "../games/jigsaw/jigsaw";
import slidingPuzzleCss from "../games/sliding-puzzle/sliding-puzzle.css?inline";
import { mount as mountSlidingPuzzle } from "../games/sliding-puzzle/sliding-puzzle";

import pongCss from "../games/pong/pong.css?inline";
import { mount as mountPong } from "../games/pong/pong";

import roadHopperCss from "../games/road-hopper/road-hopper.css?inline";
import { mount as mountRoadHopper } from "../games/road-hopper/road-hopper";

import wordleCss from "../games/wordle/wordle.css?inline";
import { mount as mountWordle } from "../games/wordle/wordle";

import sudokuCss from "../games/sudoku/sudoku.css?inline";
import crossmathCss from "../games/crossmath/crossmath.css?inline";
import { mount as mountCrossmath } from "../games/crossmath/crossmath";
import { mount as mountSudoku } from "../games/sudoku/sudoku";

import solitaireCss from "../games/solitaire/solitaire.css?inline";
import { mount as mountSolitaire } from "../games/solitaire/solitaire";

import rockBlasterCss from "../games/rock-blaster/rock-blaster.css?inline";
import { mount as mountRockBlaster } from "../games/rock-blaster/rock-blaster";

import reversiCss from "../games/reversi/reversi.css?inline";
import { mount as mountReversi } from "../games/reversi/reversi";

import bounceSoccerCss from "../games/bounce-soccer/bounce-soccer.css?inline";
import { mount as mountBounceSoccer } from "../games/bounce-soccer/bounce-soccer";
import bowlingCss from "../games/bowling/bowling.css?inline";
import { mount as mountBowling } from "../games/bowling/bowling";
import ringOutCss from "../games/ring-out/ring-out.css?inline";
import { mount as mountRingOut } from "../games/ring-out/ring-out";
import spaceDinoCss from "../games/space-dino/space-dino.css?inline";
import { mount as mountSpaceDino } from "../games/space-dino/space-dino";
import dominionCss from "../games/dominion/dominion.css?inline";
import { mount as mountDominion } from "../games/dominion/dominion";
import bastionLineCss from "../games/bastion-line/bastion-line.css?inline";
import { mount as mountBastionLine } from "../games/bastion-line/bastion-line";
import redHavenCss from "../games/red-haven/red-haven.css?inline";
import { mount as mountRedHaven } from "../games/red-haven/red-haven";
import ironRailsCss from "../games/iron-rails/iron-rails.css?inline";
import { mount as mountIronRails } from "../games/iron-rails/iron-rails";
import corsairTidesCss from "../games/corsair-tides/corsair-tides.css?inline";
import { mount as mountCorsairTides } from "../games/corsair-tides/corsair-tides";

import retroSoccerCss from "../games/retro-soccer/retro-soccer.css?inline";
import { mount as mountRetroSoccer } from "../games/retro-soccer/retro-soccer";
import creatureCatcherCss from "../games/creature-catcher/creature-catcher.css?inline";
import { mount as mountCreatureCatcher } from "../games/creature-catcher/creature-catcher";
import farmLifeCss from "../games/farm-life/farm-life.css?inline";
import { mount as mountFarmLife } from "../games/farm-life/farm-life";
import digBuildCss from "../games/dig-build/dig-build.css?inline";
import { mount as mountDigBuild } from "../games/dig-build/dig-build";
import colorSortCss from "../games/color-sort/color-sort.css?inline";
import { mount as mountColorSort } from "../games/color-sort/color-sort";
import lobbyCss from "../games/lobby/lobby.css?inline";
import { mountGameNight, mountPuzzlemania } from "../games/lobby/lobby";
import unoCss from "../games/uno/uno.css?inline";
import { mount as mountUno } from "../games/uno/uno";
import blackjackCss from "../games/blackjack/blackjack.css?inline";
import { mount as mountBlackjack } from "../games/blackjack/blackjack";
import miniGolfCss from "../games/mini-golf/mini-golf.css?inline";
import { mount as mountMiniGolf } from "../games/mini-golf/mini-golf";

import endlessRunnerCss from "../games/endless-runner/endless-runner.css?inline";
import { mount as mountEndlessRunner } from "../games/endless-runner/endless-runner";


import basketballCss from "../games/basketball/basketball.css?inline";
import { mount as mountBasketball } from "../games/basketball/basketball";

import tankDuelCss from "../games/tank-duel/tank-duel.css?inline";
import { mount as mountTankDuel } from "../games/tank-duel/tank-duel";

import blockFitCss from "../games/block-fit/block-fit.css?inline";
import { mount as mountBlockFit } from "../games/block-fit/block-fit";

import orbMergeCss from "../games/orb-merge/orb-merge.css?inline";
import { mount as mountOrbMerge } from "../games/orb-merge/orb-merge";

import roughRideCss from "../games/rough-ride/rough-ride.css?inline";
import { mount as mountRoughRide } from "../games/rough-ride/rough-ride";

import grappleSwingCss from "../games/grapple-swing/grapple-swing.css?inline";
import { mount as mountGrappleSwing } from "../games/grapple-swing/grapple-swing";

import crowdRushCss from "../games/crowd-rush/crowd-rush.css?inline";
import { mount as mountCrowdRush } from "../games/crowd-rush/crowd-rush";
import poolCss from "../games/pool/pool.css?inline";
import { mount as mountPool } from "../games/pool/pool";
import skyAceCss from "../games/sky-ace/sky-ace.css?inline";
import { mount as mountSkyAce } from "../games/sky-ace/sky-ace";
import starForgeCss from "../games/star-forge/star-forge.css?inline";
import { mount as mountStarForge } from "../games/star-forge/star-forge";
import fairwayCss from "../games/fairway/fairway.css?inline";
import { mount as mountFairway } from "../games/fairway/fairway";
import deepCastCss from "../games/deep-cast/deep-cast.css?inline";
import { mount as mountDeepCast } from "../games/deep-cast/deep-cast";
import turboKartsCss from "../games/turbo-karts/turbo-karts.css?inline";
import { mount as mountTurboKarts } from "../games/turbo-karts/turbo-karts";
import lastLightCss from "../games/last-light/last-light.css?inline";
import { mount as mountLastLight } from "../games/last-light/last-light";

import bullseyeCss from "../games/bullseye/bullseye.css?inline";
import { mount as mountBullseye } from "../games/bullseye/bullseye";

import pixelPeakCss from "../games/pixel-peak/pixel-peak.css?inline";
import { mount as mountPixelPeak } from "../games/pixel-peak/pixel-peak";

import gridironDriveCss from "../games/gridiron-drive/gridiron-drive.css?inline";
import { mount as mountGridironDrive } from "../games/gridiron-drive/gridiron-drive";

import arrowBrawlCss from "../games/arrow-brawl/arrow-brawl.css?inline";
import { mount as mountArrowBrawl } from "../games/arrow-brawl/arrow-brawl";

import airlineCaptainCss from "../games/airline-captain/airline-captain.css?inline";
import { mount as mountAirlineCaptain } from "../games/airline-captain/airline-captain";

import chessCss from "../games/chess/chess.css?inline";
import { mount as mountChess } from "../games/chess/chess";

import battleshipCss from "../games/battleship/battleship.css?inline";
import { mount as mountBattleship } from "../games/battleship/battleship";

import hangmanCss from "../games/hangman/hangman.css?inline";
import { mount as mountHangman } from "../games/hangman/hangman";

import mastermindCss from "../games/mastermind/mastermind.css?inline";
import { mount as mountMastermind } from "../games/mastermind/mastermind";

import galaxySwarmCss from "../games/galaxy-swarm/galaxy-swarm.css?inline";
import { mount as mountGalaxySwarm } from "../games/galaxy-swarm/galaxy-swarm";

import shuffleSoccerCss from "../games/shuffle-soccer/shuffle-soccer.css?inline";
import { mount as mountShuffleSoccer } from "../games/shuffle-soccer/shuffle-soccer";

import airHockeyCss from "../games/air-hockey/air-hockey.css?inline";
import { mount as mountAirHockey } from "../games/air-hockey/air-hockey";

import ballBlastCss from "../games/ball-blast/ball-blast.css?inline";
import { mount as mountBallBlast } from "../games/ball-blast/ball-blast";
import bottleFlipCss from "../games/bottle-flip/bottle-flip.css?inline";
import { mount as mountBottleFlip } from "../games/bottle-flip/bottle-flip";
import stackTowerCss from "../games/stack-tower/stack-tower.css?inline";
import { mount as mountStackTower } from "../games/stack-tower/stack-tower";
import knifeFlipCss from "../games/knife-flip/knife-flip.css?inline";
import { mount as mountKnifeFlip } from "../games/knife-flip/knife-flip";
import railRushCss from "../games/rail-rush/rail-rush.css?inline";
import { mount as mountRailRush } from "../games/rail-rush/rail-rush";
import paperPlaneCss from "../games/paper-plane/paper-plane.css?inline";
import { mount as mountPaperPlane } from "../games/paper-plane/paper-plane";
import snowboardDownCss from "../games/snowboard-down/snowboard-down.css?inline";
import { mount as mountSnowboardDown } from "../games/snowboard-down/snowboard-down";
import trafficJamCss from "../games/traffic-jam/traffic-jam.css?inline";
import { mount as mountTrafficJam } from "../games/traffic-jam/traffic-jam";
import wordSearchCss from "../games/word-search/word-search.css?inline";
import { mount as mountWordSearch } from "../games/word-search/word-search";
import harbourMasterCss from "../games/harbour-master/harbour-master.css?inline";
import { mount as mountHarbourMaster } from "../games/harbour-master/harbour-master";
import zooKeeperCss from "../games/zoo-keeper/zoo-keeper.css?inline";
import worldGuesserCss from "../games/world-guesser/world-guesser.css?inline";
import { mount as mountWorldGuesser } from "../games/world-guesser/world-guesser";
import globeGlowCss from "../games/globe-glow/globe-glow.css?inline";
import { mount as mountGlobeGlow } from "../games/globe-glow/globe-glow";
import borderHopCss from "../games/border-hop/border-hop.css?inline";
import { mount as mountBorderHop } from "../games/border-hop/border-hop";
import { mount as mountZooKeeper } from "../games/zoo-keeper/zoo-keeper";
import flopHoopsCss from "../games/flop-hoops/flop-hoops.css?inline";
import { mount as mountFlopHoops } from "../games/flop-hoops/flop-hoops";

const app = document.getElementById("app")!;
let currentCleanup: (() => void) | null = null;

function mountRoute(run: () => (() => void) | void): void {
    cancelPendingBuild();
    if (currentCleanup) {
        currentCleanup();
        currentCleanup = null;
    }
    const cleanup = run();
    if (typeof cleanup === "function") currentCleanup = cleanup;
}

/** Like mountRoute, but shows a loading screen first so the page never just sits frozen while a game builds. */
function mountGameRoute(path: string, run: () => () => void): void {
    if (currentCleanup) {
        currentCleanup();
        currentCleanup = null;
    }
    buildBehindLoader(app, path, () => { currentCleanup = run(); });
}

/** Games played inside a collection (Game Night, Puzzlemania): no address of their own. */
const INSIDE = new Map<string, { css: string; builder: GameBuilder }>();

function registerGameRoute(path: string, css: string, builder: GameBuilder): void {
    if (collectionOf(path)) {
        INSIDE.set(path, { css, builder });
        return;
    }
    registerRoute(path, () => {
        recordRecentGame(path);
        recordPlay(path);
        // A collection shows its lobby, or the game opened inside it.
        const inner = innerGame();
        const game = inner && collectionOf(inner) === path ? INSIDE.get(inner) : undefined;
        if (inner && game) mountGameRoute(inner, () => mountGameHost(app, themeCss, game.css, game.builder, inner));
        else mountGameRoute(path, () => mountGameHost(app, themeCss, css, builder, path));
    });
}

registerRoute("/", () => mountRoute(() => renderHub(app)));
// Games by other creators (embedded from idev.games).
if (PARTNER_GAMES_LIVE) for (const g of PARTNER_GAMES) registerRoute(partnerPath(g), () => mountRoute(() => mountPartnerGame(app, g)));

registerGameRoute("/snake", snakeCss, mountSnake);
registerGameRoute("/matching", matchingCss, mountMatching);
registerGameRoute("/connect-four", connectFourCss, mountConnectFour);
registerGameRoute("/2048", twoZeroFourEightCss, mount2048);
registerGameRoute("/tetris", tetrisCss, mountTetris);
registerGameRoute("/sky-dodger", skyDodgerCss, mountSkyDodger);
registerGameRoute("/minesweeper", minesweeperCss, mountMinesweeper);
registerGameRoute("/lights-out", lightsOutCss, mountLightsOut);
registerGameRoute("/jigsaw", jigsawCss, mountJigsaw);
registerGameRoute("/sliding-puzzle", slidingPuzzleCss, mountSlidingPuzzle);
registerGameRoute("/pong", pongCss, mountPong);
registerGameRoute("/road-hopper", roadHopperCss, mountRoadHopper);
registerGameRoute("/wordle", wordleCss, mountWordle);
registerGameRoute("/sudoku", sudokuCss, mountSudoku);
registerGameRoute("/crossmath", crossmathCss, mountCrossmath);
registerGameRoute("/solitaire", solitaireCss, mountSolitaire);
registerGameRoute("/rock-blaster", rockBlasterCss, mountRockBlaster);
registerGameRoute("/reversi", reversiCss, mountReversi);
registerGameRoute("/chess", chessCss, mountChess);
registerGameRoute("/airline-captain", airlineCaptainCss, mountAirlineCaptain);
registerGameRoute("/battleship", battleshipCss, mountBattleship);
registerGameRoute("/hangman", hangmanCss, mountHangman);
registerGameRoute("/mastermind", mastermindCss, mountMastermind);
registerGameRoute("/galaxy-swarm", galaxySwarmCss, mountGalaxySwarm);
registerGameRoute("/shuffle-soccer", shuffleSoccerCss, mountShuffleSoccer);
registerGameRoute("/bounce-soccer", bounceSoccerCss, mountBounceSoccer);
registerGameRoute("/bowling", bowlingCss, mountBowling);
registerGameRoute("/ring-out", ringOutCss, mountRingOut);
registerGameRoute("/space-dino", spaceDinoCss, mountSpaceDino);
registerGameRoute("/domination-front", dominionCss, mountDominion);
registerGameRoute("/tower-defense", bastionLineCss, mountBastionLine);
registerGameRoute("/red-colony", redHavenCss, mountRedHaven);
registerGameRoute("/iron-rails", ironRailsCss, mountIronRails);
registerGameRoute("/retro-soccer", retroSoccerCss, mountRetroSoccer);
registerGameRoute("/creature-catcher", creatureCatcherCss, mountCreatureCatcher);
registerGameRoute("/farm-life", farmLifeCss, mountFarmLife);
registerGameRoute("/dig-build", digBuildCss, mountDigBuild);
registerGameRoute("/color-sort", colorSortCss, mountColorSort);
registerGameRoute("/game-night", lobbyCss, mountGameNight);
registerGameRoute("/puzzlemania", lobbyCss, mountPuzzlemania);
registerGameRoute("/uno", unoCss, mountUno);
registerGameRoute("/blackjack", blackjackCss, mountBlackjack);
registerGameRoute("/corsair-tides", corsairTidesCss, mountCorsairTides);
registerGameRoute("/mini-golf", miniGolfCss, mountMiniGolf);
registerGameRoute("/void-runner", endlessRunnerCss, mountEndlessRunner);
registerGameRoute("/basketball", basketballCss, mountBasketball);
registerGameRoute("/tank-duel", tankDuelCss, mountTankDuel);
registerGameRoute("/block-fit", blockFitCss, mountBlockFit);
registerGameRoute("/orb-merge", orbMergeCss, mountOrbMerge);
registerGameRoute("/rough-ride", roughRideCss, mountRoughRide);
registerGameRoute("/grapple-swing", grappleSwingCss, mountGrappleSwing);
registerGameRoute("/crowd-rush", crowdRushCss, mountCrowdRush);
registerGameRoute("/pool", poolCss, mountPool);
registerGameRoute("/sky-ace", skyAceCss, mountSkyAce);
registerGameRoute("/star-clicker", starForgeCss, mountStarForge);
registerGameRoute("/fairway", fairwayCss, mountFairway);
registerGameRoute("/deep-cast", deepCastCss, mountDeepCast);
registerGameRoute("/turbo-karts", turboKartsCss, mountTurboKarts);
registerGameRoute("/night-survivors", lastLightCss, mountLastLight);
registerGameRoute("/bullseye", bullseyeCss, mountBullseye);
registerGameRoute("/pixel-peak", pixelPeakCss, mountPixelPeak);
registerGameRoute("/retro-football", gridironDriveCss, mountGridironDrive);
registerGameRoute("/arrow-brawl", arrowBrawlCss, mountArrowBrawl);
registerGameRoute("/air-hockey", airHockeyCss, mountAirHockey);
registerGameRoute("/ball-blast", ballBlastCss, mountBallBlast);
registerGameRoute("/flop-hoops", flopHoopsCss, mountFlopHoops);
registerGameRoute("/zoo-keeper", zooKeeperCss, mountZooKeeper);
registerGameRoute("/world-guesser", worldGuesserCss, mountWorldGuesser);
registerGameRoute("/globe-glow", globeGlowCss, mountGlobeGlow);
registerGameRoute("/border-hop", globeGlowCss + borderHopCss, mountBorderHop);
registerGameRoute("/harbour-master", harbourMasterCss, mountHarbourMaster);
registerGameRoute("/word-search", wordSearchCss, mountWordSearch);
registerGameRoute("/traffic-jam", trafficJamCss, mountTrafficJam);
registerGameRoute("/snowboard-down", snowboardDownCss, mountSnowboardDown);
registerGameRoute("/paper-plane", paperPlaneCss, mountPaperPlane);
registerGameRoute("/rail-rush", railRushCss, mountRailRush);
registerGameRoute("/knife-flip", knifeFlipCss, mountKnifeFlip);
registerGameRoute("/stack-tower", stackTowerCss, mountStackTower);
registerGameRoute("/bottle-flip", bottleFlipCss, mountBottleFlip);

setFallback(() => navigate("/", true));

document.getElementById("appLogoLink")?.setAttribute("href", toUrl("/"));
document.getElementById("appLogoLink")?.addEventListener("click", (event) => {
    event.preventDefault();
    navigate("/");
});

initAccessibility();
initSideMenu();
initA11yMenu();
initAppCardPill();
initAccountPanel();
initChatPanel();
initLeaderboardPanel();
initAchievementsPanel();
initFeedbackPanel();
initInstallBanner();
initGlobalClickSound();
initGameDataSync();
initLeaderboards();
initAchievements();
initSocial();

// Arrow keys control games, so they never scroll the page (typing in a text
// field still works normally).
document.addEventListener("keydown", (e) => {
    if (typeof e.key !== "string" || !e.key.startsWith("Arrow")) return; // autofill etc. fire key events without a key
    const el = e.composedPath()[0];
    if (el instanceof HTMLElement && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))) return;
    e.preventDefault();
}, { capture: true });
restoreSession();
// Plays made while offline are queued; send them when we can.
void flushPendingViews();
window.addEventListener("online", () => void flushPendingViews());
// Start once the emoji font is ready, so games draw with it from the first frame.
void emojiReady.then(startRouter);
