# Magic Blood

A small endless game for phone browsers, written in [Blood](https://github.com/anomalyco/blood) and compiled to WebAssembly.

Circles slide down from behind the ceiling, each showing a symbol: a horizontal line, a vertical line, a V or an upside-down V. Draw that symbol anywhere on the screen (a line has to match the direction shown) and every circle showing it that has come below the ceiling stops, then pops one at a time, lowest first, with a pop sound. If a circle reaches the floor, the run is over. Your score is how many circles you popped. The play area has the same shape on every phone, so a circle always takes the same time to fall.

- **Main menu:** Play.
- **Pause** (top-right button): Resume, Retry, Quit to menu.
- **Game over:** your score, Retry, Quit to menu.

## How it's built

All the game's rules, input handling, layout and drawing decisions are Blood code in `game/`. Blood builds them into `web/magicblood.wasm` (about 45 KB, 18 KB gzipped), a module with no imports. The page's JavaScript (`web/magicblood.js`) only passes touches in and paints the list of shapes the module writes each frame onto a canvas.

## Build and play locally

See [CLAUDE.md](CLAUDE.md) for installing Blood. Then:

```sh
blood test .
blood build magicblood.root --emit cdylib --target wasm32-unknown -o web/magicblood.wasm
node tools/headless_check.mjs     # optional: plays a scripted session in Node
python3 -m http.server -d web 8000
```

Open http://localhost:8000. Every push to `main` publishes `web/` to GitHub Pages.
