# Harbor Cup — Lantern League Soccer

[![make.fun · best-soccer-game-20261207-1600](https://make.fun/badge/best-soccer-game-20261207-1600.svg)](https://make.fun/bounty/best-soccer-game-20261207-1600?utm_source=github&utm_medium=readme&utm_campaign=best-soccer-game-20261207-1600)
[![rank](https://make.fun/badge/best-soccer-game-20261207-1600/5nkx2zwdbh-beep/best-soccer-game-20261207-1600/rank.svg)](https://make.fun/bounty/best-soccer-game-20261207-1600/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-soccer-game-20261207-1600)
[![reward](https://make.fun/badge/best-soccer-game-20261207-1600/5nkx2zwdbh-beep/best-soccer-game-20261207-1600/reward.svg)](https://make.fun/bounty/best-soccer-game-20261207-1600?utm_source=github&utm_medium=readme&utm_campaign=best-soccer-game-20261207-1600)

An original 5-a-side soccer game under harbor floodlights, built for the
make.fun "Make the best soccer game" bounty. Harbor Teal (you) attack
right against Ember Orange in a 90-minute cup final that runs in about
two and a half real minutes.

## Play

Open `game/index.html` in a desktop browser (or `node serve.ts`, then
http://localhost:8080). No network, no build step, no dependencies —
one canvas, hand-drawn kits, synthesized whistle/kick/cheer sounds.

- **WASD / arrow keys** — move the ringed Harbor player (control switches
  to whoever is nearest the ball)
- **Shift** — sprint
- **Space / mouse click** — shoot (aims at the mouse in the attacking
  half, otherwise picks a corner)
- **X** — pass to the best-placed teammate
- **Enter / click** — kick off, and rematch after full time

Teammates hold a formation that shifts with the ball and lay the ball off
when they win it; Ember chase, dribble and shoot; both goalkeepers track
the ball and clear their lines. Goals trigger a confetti celebration and
a kickoff for the side that conceded. The scoreboard clock runs to 90:00,
then full time lifts (or loses) the Lantern Cup.

## Layout

- `game/` — the static game (`index.html` + `src/main.js`)
- `screenshots/` — four real renders: cover, open play, goal, full time
- `main.ts` — hand-in program: copies `game/` + `screenshots/` to the
  output directory and writes `dossier.json` via `vendor/makefun-game.ts`
- `serve.ts` — tiny local static server
