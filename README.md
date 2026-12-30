# Glyphfall

A small endless game for phone browsers, written in [Blood](https://github.com/anomalyco/blood) and compiled to WebAssembly.

Circles fall from the top of the screen, each showing a symbol: a line or a V. Draw that symbol anywhere on the screen and every circle showing it pops. If one circle reaches the bottom, the run is over. Your score is how many circles you popped.

- **Main menu:** Play.
- **Pause** (top-right button): Resume, Retry, Quit to menu.
- **Game over:** your score, Retry, Quit to menu.

Glyphfall is a working title.

## How it's built

All the game's rules, input handling, layout and drawing decisions are Blood code in `game/`. Blood builds them into `web/glyphfall.wasm` (about 45 KB, 18 KB gzipped), a module with no imports. The page's JavaScript (`web/glyphfall.js`) only passes touches in and paints the list of shapes the module writes each frame onto a canvas.

## Build and play locally

See [CLAUDE.md](CLAUDE.md) for installing Blood. Then:

```sh
blood test .
blood build glyphfall.root --emit cdylib --target wasm32-unknown -o web/glyphfall.wasm
node tools/headless_check.mjs     # optional: plays a scripted session in Node
python3 -m http.server -d web 8000
```

Open http://localhost:8000. Every push to `main` publishes `web/` to GitHub Pages.
