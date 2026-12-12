# Copycat Crew

**You drive for 30 seconds. A small neural net learns how you drive, inside your browser tab. Then four copies of you run the getaway, bad habits included.**

▶ **Play:** https://realcdh.github.io/copycat-crew/ (keyboard or gamepad; Chrome, Edge, Firefox or Safari; no login, no download, nothing to pay)

![Cover: a heist in progress and the mirror check](assets/cover.jpg)

## How a run goes

1. **Audition (30 s).** Drive the dotted route out of the garage with the arrow keys or WASD (gamepad: stick or d-pad steers, RT gas, LT brake). Every third frame is recorded: what your car "sees" and which keys you are holding.
2. **Copying you (about 0.3 s of compute, shown as a live chart).** A 16 → 24 → 24 → 2 network (1,058 weights) trains on your frames. Then comes the **mirror check**: the freshly trained clone drives your audition route for as long as you did, and its average speed, top speed, route covered and wall contact sit next to yours with a style-match percentage. Those are the net's own numbers, measured on its own drive.
3. **Heist (70 s).** Four clones leave the bank for four safehouses while police close in. All four drive with **your** network. Press 1–4 to pick a clone and steer to **grab its wheel**. When you let go, the frames you just drove are added and the crew retrains on them over the next few frames (5 ms slices, so the heist never stalls). The other three clones drive differently from then on.
4. **One more run.** The crew you trained comes back for the next job with more heat on the streets. Press **R** to throw it away and audition a new crew. Your crew is saved in the browser, and **C** on the title screen brings it back.

Your crew drives the way you drive. If you clip corners, they clip corners, and the fix is to take the wheel and drive that corner better.

## How we used AI

The game uses AI in two places: in the build pipeline and inside the game.

### In the game: the clones are trained on you

| Piece | What it does | Where |
|---|---|---|
| Behaviour cloning | A 2-hidden-layer MLP maps 16 sensor values (7 distance rays, speed, near and far route direction, lane offset, nearest police car) to steer and gas. It trains on your 30-second lap with hand-written Adam, with no library and no download. | `src/mlp.js`, `src/clone.js` |
| Left–right flip | Each recorded frame is also stored flipped left↔right, so a lap with only left turns still teaches right turns. | `mirrorFeatures` in `src/clone.js` |
| DAgger-style corrections | When you grab a clone's wheel, the states that clone reached are labelled with your keys. Plain behaviour cloning never sees these states. | `stepHeist` in `src/game.js` |
| Habit replacement | A correction removes the nearest old frame of your audition (in feature space, within a fixed radius). So your new "brake here" replaces your old "floor it here" instead of being averaged with it. | `push` in `src/clone.js` |

Nothing here calls a server. Training and inference run on the player's CPU, so nobody gets billed per call.

The police are **not** learned. They are plain scripted pursuers (`src/police.js`), on purpose: the only thing in the game that learns is your crew.

### In the pipeline

| Tool / model | What it did |
|---|---|
| Claude Code (Claude Opus 5.5) | Wrote the code with the developer: simulation, network and training loop, renderer, synth audio, tests, the experiment harness and this README. |
| Claude Fable | Came up with six game concepts. Copycat Crew was one of them. |
| Claude Opus 5.5 (separate session, blind) | Scored the six concepts for novelty, fun and how visible the AI is; Copycat Crew ranked first. This picked the idea; it is not evidence that the game is good. |
| Scripted bots + headless Chrome | Played the game for the tests, the experiment and the trailer capture (see below). |

Everything else in the game, art and sound included, is drawn or synthesised by code at run time. There are no image files in the game and no audio files.

## Does the clone drive like you? (measured)

There was no panel of human testers. Three **scripted keyboard drivers** stood in for players (`src/pilots.js`): *Careful*, *Hothead* and *Sloppy*. Each one presses only on/off keys, like a person on arrow keys. For each driver and each of 8 seeds we recorded a 30-second lap, trained a clone, and tested both on 8 routes in a city the clone had never seen. `npm run experiment` reproduces every number below; it is deterministic.

| Stand-in player | Teacher finishes | Clone finishes | Teacher speed | Clone speed | Teacher hard crashes / route | Clone hard crashes / route |
|---|---|---|---|---|---|---|
| Careful | 100% | 100% | 114 | 115 | 0.00 | 0.00 |
| Hothead | 55% | 64% | 164 | 169 | 0.44 | 0.89 |
| Sloppy | 81% | 63% | 144 | 130 | 0.03 | 0.00 |

- **The style carries over.** We took each clone's speed, crash rate and steering changes and asked which teacher they sat closest to. The clone matched its own teacher in **19 of 24 cases (79%)**, where chance is 33%. All five misses were Hothead or Sloppy clones that landed closer to the Careful driver.
- **The style-match % on screen means something.** After training, the game shows a style match: the mean of three ratios, each `1 − |you − clone| / max(you, clone)`, for average speed, top speed and route covered in the same seconds (`styleMatch` in `src/game.js`). All three stand-in drivers recorded on the same audition route, so we scored every clone against all three. Its own teacher came out on top in **21 of 24** cases, 87% on average against 69% for the other two drivers.
- **How clones fail.** No route ran out of time. Every unfinished route, teacher or clone, ended with the car stopped against a wall for 3 s. The Hothead clone hits walls hard more often than its teacher (0.89 vs 0.44 per route) yet gets wedged on fewer routes (23 vs 29 of 64): it keeps the throttle on and slides off. The Sloppy clone almost never crashes hard but gets wedged twice as often as its teacher (24 vs 12), creeping into walls at low speed. That is the main thing the game's backing-up reflex and your corrections fix.
- **Baseline.** A hand-tuned waypoint follower finishes 100% of the same routes, but it drives the same way for everyone. It tells us the routes are drivable; it cannot copy anyone's style.
- **Grabbing the wheel works.** We gave reckless Hothead crews 20 s of corrections from the Careful driver (399 frames), using the game's rule: each time the corrector lets go, the crew retrains for 8 passes (13 hand-backs on average). Hard crashes per route fell from **0.89 to 0.05**, the finish rate rose from **64% to 92%**, and speed dropped from 169 to 131. Every one of the 8 seeds ended between 75% and 100%.
- **Habit replacement matters.** The same corrections without replacement reached 83% and 0.28 hard crashes per route: old fast frames and new careful ones get averaged.
- **It is cheap.** 60 training passes on a 30-second lap took a median **323 ms** in Node on one thread. Each hand-back retrain (8 passes) took under 0.1 s in Node; in the browser it runs in 5 ms slices across the next frames.
- **One more run.** `npm run runs` plays five heists in a row with 24 scripted crews (3 drivers × 8 seeds). Hands-off crews deliver about 2.0 of 4 cars at every heat. Crews whose wheel a scripted rescuer grabs when a cop closes in start lower (1.8 in run 1, grabbing costs time) and deliver 2.1–2.5 in runs 3–5 (`results/runs.json`).
- **Prior work.** Drivatar in Forza Motorsport 5 (2013) learns players' driving on servers to fill other people's races. Here the copy trains in your tab in a third of a second, drives for you, and you correct it live.

**Limits.** A Sloppy clone finishes fewer routes than its teacher (63% vs 81%). Corrected Hothead crews still miss 8% of routes, and in the five-run test grabbing the wheel first costs deliveries before it pays off. The stand-in players are bots: we have not yet measured how well clones copy real human players. Full per-seed numbers are in `results/experiment.json`.

## Technical execution (measured in a real browser)

`node tools/browser_check.mjs` opens the game in headless Chrome. A scripted player drives the audition through the same key hooks a human uses, then plays two heists, one of them with wheel grabs. The script records the timings and screenshots (`results/browser_check.json`, `results/shots/`):

- first frame drawn **0.1–0.4 s** after navigation (varies with machine load), playable straight away (no loading screen, total page weight under 0.7 MB)
- frame time median 16.7 ms and p99 16.8 ms at 60 Hz in every run (5,000–7,000 frames each). Single slow frames of 0.1–0.2 s appeared only while the same machine was rendering video. No console errors from the game
- a fixed 60 Hz simulation step, so physics and training do not change with the frame rate

`npm test` runs 12 Node tests:
- every city seed is connected
- routes stay on roads and never U-turn
- cars cannot pass through walls
- the MLP learns XOR and survives a JSON round trip
- the mirror is its own inverse
- a correction replaces the contradicted frame
- features stay bounded
- training lowers the loss
- a full audition → heist → results → heist loop is deterministic
- grabbing a wheel records corrections and retrains on hand-back
- the mirror check reports finite numbers and a held key cannot skip the results
- a corrupt saved crew is dropped with an event instead of crashing

## Architecture and code

```
index.html            canvas + font, loads src/main.js as an ES module (no build step, no bundler)
src/rng.js            seeded PRNG; one seed + one key log replays a run exactly
src/city.js           procedural coastal street grid, merged blocks, connectivity-checked, routes over intersections
src/car.js            one arcade car model for player, clones, police and bots; per-axis wall collision
src/sensors.js        route tracker + the 16 features every driver sees
src/mlp.js            tiny MLP, tanh, hand-written backprop + Adam, JSON save/load
src/clone.js          the crew brain: samples, mirror, habit replacement, training, acting, save/load
src/police.js         scripted pursuit (re-plans a street route every second), bust timer
src/pilots.js         scripted stand-in players + the waypoint-follower baseline (tests and experiment only)
src/game.js           the state machine (title → audition → training → heist → results), pure logic, no DOM
src/render.js         Canvas 2D: city painted once offscreen, cars, lights, particles, HUD, live net diagram
src/audio.js          WebAudio synthwave loop, engine, sirens, blips; zero audio files
src/main.js           keys or gamepad → fixed-step loop → renderer; localStorage crew save
src/drive.js          headless single-car loop for tests and the experiment
tests/                node:test suite
eval/experiment.mjs   the measurement above → results/experiment.{json,md}
eval/runs.mjs         five runs in a row → results/runs.json
tools/                static server, headless autoplay, real-browser check, video capture, cover
```

The rule we followed: **logic never touches the DOM**. `game.js` takes a key state and returns a new game state. The browser, the tests and the experiment all drive that one function, so whatever the numbers measure is the same thing a player plays.

## Run it locally

```bash
npm install            # only playwright-core, for the browser check
npm test               # 12 tests, about 2 s
npm run experiment     # the clone measurement, about 1 min
npm run runs           # five runs in a row, about 1 min
node tools/serve.mjs   # then open http://127.0.0.1:8137/
```

`node tools/browser_check.mjs` needs a local Chrome; set `CHROME=/path/to/chrome` if it is not at the default macOS path.

Static hosting (GitHub Pages) serves the folder as it is.

## Reused, assets and licences

- **New for this hackathon** (built 2026-12-13): all code and all in-game art and sound.
- **Reused:** the Geologica typeface (SIL Open Font License 1.1, `assets/fonts/OFL-Geologica.txt`) and `playwright-core` (Apache-2.0, dev only, for testing).
- **AI asset log:** no AI-generated image or audio ships with the game. `assets/cover.jpg` is built from two game screenshots by `tools/cover.py`.
- Nothing in the game comes from any other game: no characters, art, maps, music or code. The city, cars and sounds are generated by our code.
- Code licence: MIT (`LICENSE`).
