# Magic Blood

Mad Games: a small collection of games for phone browsers, written in [Blood](https://github.com/anomalyco/blood) and compiled to WebAssembly. So far: Magic Blood, Glyph Arena and Glyph Maker.

- **Home screen:** Play (opens the list of games) and Refresh.
- **Game list:** tapping a game starts it straight away.
- **Game links:** `?game=magic-blood`, `?game=glyph-arena` and `?game=glyph-maker` open an entry directly.
- **Debug menu:** the Debug button beside pause opens every tuning value plus tools (time scale, invincible, pause spawning, spawn on demand, clear, hitboxes, stats), an Enemies page with each enemy kind's values, and a block editor for each game's difficulty (spawn cap, base speed, spawn gap): a vertical stack of blocks with a live graph.
- **Special enemy:** in both games, a rare enemy shows the special glyph (two loops joined by a bar, drawn in one stroke); no other enemy ever shows it.

## Magic Blood

Enemies are squares hanging from balloons, sliding down from behind the ceiling. Each balloon shows a symbol: a horizontal line, a vertical line, a V, an upside-down V, or a loop at the bottom or top with two arms crossing out of it. Draw a symbol anywhere on the screen (a line has to match the direction shown) and every balloon showing it pops, one at a time, lowest first. A square with no balloons left drops and dies when it lands. If a square reaches the floor with a balloon still attached, the run is over. Grey enemies carry 1 to 3 balloons and yellow ones one of every symbol, and no enemy shows the same symbol twice. Enemies fall in three lanes; while a special enemy is high in its lane, nothing else spawns there. Your score is how many enemies you killed, and each stroke fills the meter under the floor by the number of enemies it killed, squared.

- **Pause** (top-right button): Resume, Retry, Quit to home.
- **Game over:** your score and best, Retry, Quit to home.

## Glyph Arena

A top-down round arena. Steer your circle with the joystick under the arena. Circles with symbols come out from under the border and chase you. Draw a symbol with another finger to pop every circle showing it; if one touches you, the run is over. Settings on the pause screen moves the joystick: bottom left, center or right, or floating (it appears wherever your thumb lands under the arena).

The joystick art is from Kenney's Mobile Controls (www.kenney.nl), CC0; see `web/art/License.txt`.

## Glyph Maker

Not a game: a pad to draw glyphs on. It shows what the games would read your latest stroke as and how closely it matches each symbol, and Copy image puts a PNG of your drawing on the clipboard.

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
