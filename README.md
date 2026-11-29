# SPROUTHEIM

[![make.fun](https://make.fun/badge/make-minecraft-01.svg)](https://make.fun)
[![rank](https://make.fun/badge/make-minecraft-01/ehzugzvn/minecraft-sproutheim/rank.svg)](https://make.fun)
[![reward](https://make.fun/badge/make-minecraft-01/ehzugzvn/minecraft-sproutheim/reward.svg)](https://make.fun)

A small voxel island where **every block is alive**. Plant a seed and it grows
into real blocks in seconds — a crystal tree, a mushroom bridge, a bloom tower.
Living blocks spread: moss creeps outward from your garden and can swallow the
homestead. Rain grows everything fast; drought stalls growth and drains the
garden's vigor. Harvest **10 crystal fruit** to win.

- three.js voxel sandbox, vendored under `game/vendor/`, no build step, fully offline
- title screen, HUD (fruit, weather cycle, garden vigor, overgrowth), win and lose screens, R to restart
- `game/index.html` opens directly in desktop Chrome; serve the folder with any static server to play

## Controls

`WASD` move · `Space` jump · mouse look (click to lock)
Left click break / harvest · right click plant seed or place soil
`1` soil · `2` crystal seed · `3` mushroom seed · `4` bloom seed · `R` restart

## Screenshots

`1-cover.jpg` is the gameplay cover (crystal trees, mushroom bridge, moss front,
HUD). `2-title.jpg`, `3-drought.jpg`, `4-win.jpg` show the title, a drought and
the win screen. All four are real Chromium renders at 1280×720, captured with
`tools/shots.mjs` from the game's own `?shot=` modes.

## Hand-in

`main.ts` copies `game/` and `screenshots/` to `/output` and writes
`dossier.json` via the vendored `vendor/makefun-game.ts`. Run locally with:

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
```

MIT licensed. No Minecraft names, art or assets.
