# Magic Blood

A small collection of games for phone browsers, written in [Blood](https://github.com/anomalyco/blood) and compiled to WebAssembly. Magic Blood, a small endless game, is the only one so far.

- **Home screen:** Play (opens the list of games) and Refresh.
- **Game link:** `?game=magic-blood` opens Magic Blood's start screen directly.

## Magic Blood

Enemies are squares hanging from balloons, sliding down from behind the ceiling. Each balloon shows a symbol: a horizontal line, a vertical line, a V or an upside-down V. Draw a symbol anywhere on the screen (a line has to match the direction shown) and every balloon showing it pops, one at a time, lowest first. A square with no balloons left drops and dies when it lands. If a square reaches the floor with a balloon still attached, the run is over. Grey enemies carry 1 to 3 balloons and yellow ones one of every symbol, and no enemy shows the same symbol twice. Your score is how many enemies you killed, and each stroke fills the meter under the floor by the number of enemies it killed, squared.

- **Start screen:** Play, Home, and your best score.
- **Pause** (top-right button): Resume, Retry, Quit to home.
- **Game over:** your score and best, Retry, Quit to home.

## How it's built

All the game's rules, input handling, layout and drawing decisions are Blood code in `game/`. Blood builds them into `web/magicblood.wasm`, a module with no imports. The page's JavaScript (`web/magicblood.js`) only passes touches in and paints the list of shapes the module writes each frame onto a canvas.

## Build and play locally

See [CLAUDE.md](CLAUDE.md) for installing Blood. Then:

```sh
blood test .
blood build magicblood.root --emit cdylib --target wasm32-unknown -o web/magicblood.wasm
node tools/headless_check.mjs     # optional: plays a scripted session in Node
python3 -m http.server -d web 8000
```

Open http://localhost:8000. Every push to `main` publishes `web/` to GitHub Pages.
