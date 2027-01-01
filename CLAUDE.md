# Magic Blood (magicBlood)

Mobile-browser game in the Blood language (pre-alpha, pinned to **0.0.26**). Portrait, touch first, played in Safari on iPhone. Goal: tiny, very fast browser games written in Blood with no engine.

## Rules for working here

- Discuss design ideas and write them down before building. Build only after Adam says yes. Don't add features beyond what he asked for.
- Keep game logic in Blood. `web/magicblood.js` stays a thin host: load the module, forward input and size, paint the draw list. If the JS starts making game decisions, move them into Blood.
- Original game only: no names, art, sound or text from other games.

## Install Blood

Linux x86-64 (needs Clang 16+ and `wasm-ld`; on Ubuntu `apt install clang lld`) or Apple Silicon macOS 15+ (`brew install llvm lld` for `wasm-ld`). Windows is experimental: use the Mac or the cloud.

```sh
curl -fsSL https://raw.githubusercontent.com/anomalyco/blood/v0.0.26/tools/install/install.sh -o /tmp/blood-install.sh
sh /tmp/blood-install.sh --version 0.0.26
export PATH="$HOME/.blood/bin:$PATH"
blood --version
```

`curl -fsSL https://blood-lang.org/install.sh | sh` is the same installer, but blood-lang.org is blocked in Claude's cloud sandbox; the GitHub copy works there. Pass `--version` (the installer's "latest" lookup can also be blocked). The agent skill is at `~/.blood/toolchains/v0.0.26/share/skill/SKILL.md`; read it before writing Blood. `blood guide ffi` covers the wasm export rules used here.

## Build, test, check

```sh
blood check .            # types and ownership
blood test .             # game/*_tests.blood
blood lint .
blood build magicblood.root --emit cdylib --target wasm32-unknown -o web/magicblood.wasm
node tools/headless_check.mjs   # runs the real page glue + wasm in Node with a fake canvas
python3 -m http.server -d web 8000   # play at http://localhost:8000
```

The headless check catches load errors, traps and broken draw lists. It can't judge feel; that needs a phone playtest.

## Deploy

`.github/workflows/pages.yml` checks, tests, builds the wasm and runs the headless check on every push, and deploys `web/` to GitHub Pages on pushes to `main`. Pages must be enabled in the repo settings with Source set to "GitHub Actions". A private repo can use Pages only on a paid GitHub plan. `web/magicblood.wasm` is built by CI and not committed. CI stamps the short commit id over `__BUILD__` in `index.html` and `magicblood.js`; the home screen shows it as "Build <id>" ("Build dev" locally), and the wasm and script are fetched with `?v=<id>`. The home screen's Refresh button makes Blood emit a RELOAD command, and the page reloads under a fresh `?fresh=<time>` address so an iPhone home-screen app picks up the newest build.

## Layout

- `package.blood`: package `magicblood`, sources in `game/`, entry `magicblood.root`, exports `mb_*`.
- `game/exports.blood`: the wasm entry points (`mb_new`, `mb_resize`, `mb_pointer`, `mb_set_build`, `mb_open`, `mb_type`, `mb_storage_keys`, `mb_load`, `mb_take_clipboard`, `mb_hidden`, `mb_frame`, `mb_sound_len`, `mb_sound`, `mb_root`). The `App` lives in a `std.hot` box behind a `u64` handle (Blood has no mutable globals); `mb_frame` uses `try_box_take`/`try_box_put` because a `try_with_box_mut` closure can't write to the caller's `mut [u8]`.
- The app is a collection of games (Adam, Dec 31: "a sandbox to try ideas and show people"); Entries: Magic Blood, Glyph Arena and Glyph Maker. Flow: home screen (title "Mad Games", Play, Refresh, build label) → Play opens the game list → tapping a game starts it straight away (Adam, Jan 1: no game menu in between). Pause has Resume / Retry / Quit to home; game over has Score, Best, Retry / Quit to home. Each game has its own link, `?game=<slug>` (`magic-blood`, `glyph-arena`, `glyph-maker`), which the page passes to `mb_open` to start that game.
- `game/shell.blood`: the shared base every game reuses: `App` (screens, the current game, the stroke and its fade, button clicks, debug menu return, build, reload, clipboard) plus each game's own state (`magic_blood`). Buttons and layout, screen flow, input, `tick`. The `game_*` and `debug_*` functions are the switch that sends the shared screens to the current game (rules, score, best, debug rows, saved keys); a new game adds its state field, a `GAME_*` id and a branch in each. `storage_keys`/`load` list and read back every key the games save.
- Touch: the page sends every finger to `mb_pointer` with its own id. On a game with a joystick (`game_has_stick`), a finger that lands on the joystick steers (`stick_id`); the first other finger draws (`draw_id`); any more are ignored. So the player can steer and draw at once.
- `game/arena.blood`: Glyph Arena (Adam, Jan 1): top-down round arena (radius 1 in arena units), the player is a circle steered by a fixed on-screen joystick under the arena, drawn with Kenney's Mobile Controls circle Style A (CC0; Adam picked it Jan 1). The two SVGs and `License.txt` are in `web/art/`; Blood sends an IMAGE command (op 12) with an id, and `IMAGES` in `magicblood.js` maps ids to files. Circles with one symbol each start hidden just outside the border at a random point and come out from under it (everything outside the border is painted over, then the border line drawn); they can be popped only once their center is inside. They chase the player, turning toward them at most Turn Rate degrees a second at a fixed speed (Cross Time), and leave if they get past 1.25 heading out. Drawing a symbol pops every circle showing it, nearest the player first, `STAGGER_SECONDS` apart, pitch rising; popping circles stop and can't hurt. Touching a circle ends the run. Score = circles popped. Debug rows: Spawn Interval 1.2, Cross Time 4 (seconds to cross the arena), Turn Rate 90 (degrees per second, 0 = straight), Player Speed 1 (radii per second). Pause has Resume / Retry / Settings / Quit to home; Settings picks the joystick's place: Bottom left, Bottom center (default), Bottom right or Floating (appears where the thumb lands under the arena, hidden otherwise). Saves under `glypharena.debug`, `glypharena.best` and `glypharena.settings` ("Joystick: <place>"; Refresh leaves it alone). Tests in `game/arena_tests.blood`.
- `game/magic_blood.blood`: Magic Blood's rules and tuning (`MagicBlood` struct: field, spawning, ramp, meter, score, best, `over`; spawn interval, fall times, stagger, colors). The play area (`field`) runs from the ceiling to the floor and keeps the shape `FIELD_RATIO` (height/width) on every screen, centered with margins; positions are play-area units (width 1), so drops take the same time on any phone. The area above the ceiling is painted over and the ceiling line draws on top, so enemies slide out from behind it. Saves under `magicblood.debug` (debug values, the key used before the collection, so old values carry over) and `magicblood.best` (best score).
- `game/enemy.blood`: enemies are a square hanging from balloons (`Enemy` + `Balloon`, linked by id). Grey: 1-3 balloons; yellow: `YELLOW_BALLOONS` (5), capped at the number of symbols (`all_glyphs`, 4 today), so 4 for now (`YELLOW_CHANCE` 15%). An enemy never shows the same symbol twice (`distinct_glyphs`). A stroke pops every matching balloon whose center is below the ceiling; matched balloons stop their enemy, then pop lowest first, `STAGGER_SECONDS` apart, pitch rising `CHAIN_PITCH_SEMITONES` per pop. When a balloon pops, the enemy's remaining balloons slide over (`SLIDE_SECONDS`) to close the gap and stay centered. An enemy with no balloons left is killed (score +1), drops under `GRAVITY` and dies on landing from any height (thud). A square reaching the floor with any balloon attached ends the run. Drawing order: all strings, then all squares, then all balloons, so balloons always sit over squares. Each kind falls in its own Fall Time (ceiling to floor).
- Colors: each symbol has one color (horizontal line teal, vertical line coral, V amber, upside-down V violet). The balloon takes it, the symbol on it is white, and a released stroke that matched a symbol turns that color and fades over `FADE_SECONDS`; a stroke that matched nothing fades in the trail color.
- Meter: `Game.meter`, 0 to `METER_MAX` (50), drawn as a bar under the floor with no number. One stroke that kills n enemies (leaves them with no balloons) adds `meter_gain(n)` = n² (1→1, 2→4, 3→9, 4→16), capped; empty at each run start. Nothing spends it yet (Adam plans an ability/power-up).
- `game/tune.blood`: how a debug value is described (`Tune`: section, name, unit, limits, default, number or on/off), shown, typed (`tune_parse`: bad text ignored, zero only where the lower limit is 0, values pulled inside the limits) and saved ("Name: value" lines). Also the rows every game shares (`shared_tune`, `SH_*`): Drawing (Line Tilt 25, Min Stroke 40, Line Wobble 12 %, V Corner Depth 45 %, V Arm Wobble 22 %, which feed `Recog` and `read_stroke_with`) and Tools (Time Scale 1, Invincible, Pause Spawning, Show Hitboxes, Show Stats).
- `game/debug.blood`: Magic Blood's values (`mb_tune`, ids `ROW_*`; the first five keep their old ids and names so saved text still loads; every old constant is now a value with the same default: spawning, ramp, Min Interval, Yellow Chance %, balloon counts, fall times, gravity, stagger, pitch step, slide time, Meter Max, Meter Power) and the shared debug menu screen (Adam, Jan 1: "extensive debug menu for both games"). The menu is a scrolling list (drag to scroll) under a fixed Back / Copy / Reset bar: Tools first, then "Spawn now" actions (Magic Blood: grey, yellow, Clear screen; Glyph Arena: one per symbol, Clear screen), then each section, then live Stats. Number rows get a FIELD only while fully in view; on/off rows and actions are buttons (`BUTTON_ITEM + row`). Reset puts only the current game's values back; Refresh resets every game's. While playing, Show Stats draws FPS and live numbers under the score, and Invincible, Pause Spawning and a Time Scale other than 1 show a small note. Time Scale runs the game in steps of at most 0.05 s. Values save per game under its `.debug` key; Copy puts the same text on the clipboard (read with `mb_take_clipboard` inside the tap, as iOS requires).
- `game/maker.blood`: Glyph Maker (Adam, Jan 1), not a game: a drawing pad (strokes kept in pad units) with Undo, Clear and Copy image; a read-out of the latest stroke ("Reads as" from the real recognizer with Glyph Maker's own Drawing values, plus the closest two symbol shapes by a 32-point resample-and-compare match percent); after lifting, the clean shape drawn faintly under the stroke with the compared points as dots. Copy image: Blood writes width, height and CLEAR/POLYLINE commands (`mb_image`, strokes white on the app background, cropped, 512 px on the long side); the page draws them on a spare canvas and writes the PNG with `navigator.clipboard.write` inside the tap. Nothing is saved on the device except its Drawing values (`glyphmaker.debug`). Pause has Resume / Quit to home; no score.
- `game/sound.blood`: the pop, the landing thud and the button click (every `press_button`), synthesized in Blood. The page asks for the samples once at its audio rate (`mb_sound`) and plays them when a frame's draw list has a SOUND command (one per pop, with a pitch: each pop in a staggered chain is `CHAIN_PITCH_SEMITONES` higher than the one before; the page applies it as playback rate). iPhones only allow audio after a tap, so the page switches audio on at the first tap (Play).
- `game/glyph.blood`: stroke recognition (horizontal line and vertical line within 25° of flat or upright, either direction; V and upside-down V (^) either direction, told apart by whether the corner dips or peaks; steeper diagonals match nothing).
- `game/render.blood` + `game/draw.blood`: game state to draw list; the word format is documented at the top of `draw.blood` and mirrored in `paint()` in `web/magicblood.js`.
- `web/`: `index.html`, `magicblood.js` (host glue), built `magicblood.wasm`, `manifest.webmanifest` and placeholder icons (`apple-touch-icon.png` 180, `icon-192.png`, `icon-512.png`) drawn by `tools/make_icons.py`. iPhones read the icon and name when Adam adds the page to his Home Screen, so a changed icon needs the old Home Screen icon removed and re-added.

## Blood gotchas met so far

- Integer overflow traps (shows up in JS as `unreachable`). Wrap hashing/RNG math in a function marked `@overflow(wrap)`.
- `u64` crosses to JS as `BigInt`; the game handle is one.
- Build from `magicblood.root` (the keep-alive export) so every export stays in the module.
