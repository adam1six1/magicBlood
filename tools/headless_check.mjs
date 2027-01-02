// Headless check: runs web/magicblood.js and web/magicblood.wasm in Node with a fake page and a
// canvas that records what it is asked to draw, then plays a short scripted session through the
// same pointer events a phone sends. It catches load errors, traps and broken draw lists; it can't
// tell you how the game feels. Run: node tools/headless_check.mjs
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const web = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'web');
const W = 390, H = 844;

const calls = [];
const ctx = new Proxy({}, {
  get(target, key) {
    if (key in target) return target[key];
    return (...args) => { calls.push([key, ...args]); };
  },
  set(target, key, value) { target[key] = value; return true; },
});
const listeners = {};
const on = (scope) => (type, fn) => { (listeners[`${scope}:${type}`] ||= []).push(fn); };
const canvas = {
  clientWidth: W, clientHeight: H, width: 0, height: 0,
  getContext: () => ctx,
  getBoundingClientRect: () => ({ left: 0, top: 0 }),
  setPointerCapture() {},
  addEventListener: on('canvas'),
};
let errorText = '';
const errorBox = { style: {}, set textContent(v) { errorText = v; } };
const inputs = [];
globalThis.document = {
  getElementById: (id) => (id === 'game' ? canvas : errorBox),
  addEventListener: on('document'),
  hidden: false,
  activeElement: null,
  createElement(tag) {
    if (tag === 'canvas') {
      const drawn = [];
      const pc = new Proxy({}, { get: (t, k) => (k in t ? t[k] : (...args) => drawn.push([k, ...args])), set: (t, k, v) => { t[k] = v; return true; } });
      return { width: 0, height: 0, drawn, getContext: () => pc, toBlob(cb) { cb({ type: 'image/png', size: this.width * this.height }); } };
    }
    const handlers = {};
    const el = {
      tagName: 'INPUT', style: {}, value: '',
      addEventListener(type, fn) { (handlers[type] ||= []).push(fn); },
      fire(type) { for (const fn of handlers[type] || []) fn({ key: '' }); },
      blur() { if (document.activeElement === el) { document.activeElement = null; el.fire('change'); } },
      select() {},
    };
    return el;
  },
  body: { appendChild(el) { inputs.push(el); } },
};
let soundsPlayed = 0;   // pops
let clicksPlayed = 0;
let thudsPlayed = 0;
let soundSamples = null;
class FakeAudioContext {
  constructor() { this.state = 'suspended'; this.sampleRate = 48000; this.destination = {}; }
  resume() { this.state = 'running'; return Promise.resolve(); }
  createBuffer(channels, length, rate) {
    const data = new Float32Array(length);
    return { length, sampleRate: rate, getChannelData: () => data };
  }
  createBufferSource() {
    return {
      playbackRate: { value: 1 }, connect() {},
      start() {
        const data = this.buffer.getChannelData(0);
        if (data.length < 2000) clicksPlayed++;
        else if (data.length < 6000) { soundsPlayed++; soundSamples = data; }
        else thudsPlayed++;
      },
    };
  }
}
Math.random = () => 0.37; // the page seeds the game from this; keep runs the same
const storage = new Map();
// Values saved on an earlier visit, under the keys the game has always used.
storage.set('magicblood.debug', 'Gravity: 6\n');
storage.set('magicblood.best', '2');
globalThis.localStorage = { getItem: (k) => storage.get(k) ?? null, setItem: (k, v) => storage.set(k, String(v)) };
let clipboardText = null;
let clipboardImage = null;
globalThis.ClipboardItem = class { constructor(items) { this.items = items; } };
Object.defineProperty(globalThis, 'navigator', { value: { clipboard: {
  writeText: async (t) => { clipboardText = t; },
  readText: async () => clipboardText || '',
  write: async (list) => { clipboardImage = await list[0].items['image/png']; },
} }, configurable: true });
globalThis.window = { devicePixelRatio: 3, addEventListener: on('window'), AudioContext: FakeAudioContext };
const loadedArt = [];
globalThis.Image = class { set src(v) { this._src = v; loadedArt.push(v); this.complete = true; this.naturalWidth = 64; } get src() { return this._src; } };
let frames = [];
globalThis.requestAnimationFrame = (fn) => { frames.push(fn); };
globalThis.fetch = async () => {
  const bytes = fs.readFileSync(path.join(web, 'magicblood.wasm'));
  return { ok: true, clone() { return this; }, arrayBuffer: async () => bytes };
};

let reloadedTo = null;
globalThis.location = { pathname: '/magicBlood/', search: '', replace(url) { reloadedTo = url; } };
let now = 0;
function runFrames(seconds) {
  const end = now + seconds * 1000;
  while (now < end) {
    now += 1000 / 60;
    const batch = frames; frames = [];
    for (const f of batch) f(now);
    if (errorText) throw new Error(errorText);
  }
}
function fire(type, x, y, pointerId = 1) {
  for (const fn of listeners[`canvas:${type}`] || []) {
    fn({ pointerId, clientX: x, clientY: y, preventDefault() {} });
  }
}
function tap(x, y) { fire('pointerdown', x, y); fire('pointerup', x, y); runFrames(0.05); }
function draw(points) {
  fire('pointerdown', ...points[0]);
  for (const p of points.slice(1)) fire('pointermove', ...p);
  fire('pointerup', ...points[points.length - 1]);
  runFrames(0.05);
}
function lastFrameTexts() {
  const texts = [];
  for (let i = calls.length - 1; i >= 0; i--) {
    if (calls[i][0] === 'fillRect') break; // CLEAR starts a frame
    if (calls[i][0] === 'fillText') texts.unshift(calls[i][1]);
  }
  return texts;
}
function expectText(label, want) {
  const got = lastFrameTexts();
  if (!got.includes(want)) throw new Error(`${label}: expected "${want}" on screen, saw ${JSON.stringify(got)}`);
  console.log(`ok  ${label}: ${JSON.stringify(got)}`);
}
function lerp(a, b, steps) {
  const out = [];
  for (let i = 0; i <= steps; i++) out.push([a[0] + (b[0] - a[0]) * i / steps, a[1] + (b[1] - a[1]) * i / steps]);
  return out;
}

const t0 = performance.now();
await import(pathToFileURL(path.join(web, 'magicblood.js')).href);
// Wait for the page to finish loading the module and ask for its first frame.
for (let waited = 0; frames.length === 0 && !errorText; waited += 10) {
  if (waited > 10000) throw new Error('the page never asked for a frame');
  await new Promise((r) => setTimeout(r, 10));
}
if (errorText) throw new Error(errorText);
console.log(`ok  loaded in ${(performance.now() - t0).toFixed(1)} ms`);

runFrames(0.1);
expectText('home screen title', 'Mad Games');
expectText('home screen', 'Play');
expectText('home screen', 'Refresh');
expectText('version label', 'Version 0.2.2 (dev)');
tap(W / 2, H * 0.45 + 29);
expectText('game list', 'Magic Blood');
expectText('game list', 'Glyph Arena');
tap(W / 2, H * 0.3 + 29);
runFrames(2);
const discs = () => {
  let n = 0;
  for (let i = calls.length - 1; i >= 0 && calls[i][0] !== 'fillRect'; i--) if (calls[i][0] === 'arc') n++;
  return n;
};
console.log(`ok  playing, shapes on screen: ${discs()}`);
runFrames(2);
// Draw all four symbols; at least one balloon should pop.
draw(lerp([40, 700], [350, 705], 20));
draw(lerp([200, 300], [205, 600], 20));
draw([...lerp([60, 500], [195, 650], 10), ...lerp([195, 650], [330, 500], 10).slice(1)]);
draw([...lerp([60, 650], [195, 500], 10), ...lerp([195, 500], [330, 650], 10).slice(1)]);
runFrames(3);
if (soundsPlayed < 1) throw new Error('no balloon popped after drawing all four symbols');
const peak = soundSamples.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
if (!(soundSamples.length > 4000 && peak > 0.1 && peak <= 1)) throw new Error(`pop sound looks wrong: ${soundSamples.length} samples, peak ${peak}`);
const score = Number(lastFrameTexts().find((t) => /^\d+$/.test(t)));
console.log(`ok  ${soundsPlayed} pops, ${thudsPlayed} landing thuds, score ${score}`);
const lines = calls.filter((c) => c[0] === 'moveTo').length;
if (!lines) throw new Error('no ceiling or floor lines drawn');

// Debug: the button beside pause opens the menu with four typed fields.
tap(276, 36);
expectText('debug menu', 'Tools');
expectText('debug menu tools', 'Invincible');
// Drag the list up to the Spawning and Falling values.
fire('pointerdown', 100, 760);
for (let k = 1; k <= 44; k++) fire('pointermove', 100, 760 - k * 20);
fire('pointerup', 100, -120);
runFrames(0.05);
expectText('debug menu scrolled', 'Base Fall Time');
const field = (row) => inputs.find((i) => i.name === `field${row}`);
const shownFields = inputs.filter((i) => i.style.display === 'block');
console.log(`ok  debug fields in view: ${shownFields.map((i) => `${i.name}=${i.value}`).join(', ')}`);
if (!field(1) || field(1).value !== '6') throw new Error(`saved Gravity did not load: ${field(1) && field(1).value}`);
console.log('ok  debug values saved on an earlier visit came back');
const fall = field(0); // Base Fall Time
if (!fall || fall.style.display !== 'block') throw new Error('Base Fall Time field not shown after scrolling');
document.activeElement = fall; fall.value = '12.5'; fall.blur();
runFrames(0.05);
if (fall.value !== '12.5') throw new Error(`typed Fall Time did not stick: ${fall.value}`);
document.activeElement = fall; fall.value = 'oops'; fall.blur();
runFrames(0.05);
if (fall.value !== '12.5') throw new Error(`bad text should keep the old value, field shows ${fall.value}`);
document.activeElement = fall; fall.value = '7.5'; fall.blur();
runFrames(0.05);
console.log('ok  typing a value applies it and bad text is ignored');
if (!(storage.get('magicblood.debug') || '').includes('Base Fall Time: 7.5')) throw new Error(`settings not saved: ${storage.get('magicblood.debug')}`);
console.log('ok  debug values saved on the device');
tap(W / 2, 36);
if (!clipboardText || !clipboardText.includes('Base Fall Time: 7.5')) throw new Error(`Copy did not copy: ${clipboardText}`);
console.log(`ok  Copy copied ${JSON.stringify(clipboardText)}`);
expectText('copy feedback', 'Copied');
// The Spawn Cap block editor: back to the top of the list, a short scroll, then its link.
fire('pointerdown', 100, 100);
for (let k = 1; k <= 40; k++) fire('pointermove', 100, 100 + k * 40);
fire('pointerup', 100, 1700);
fire('pointerdown', 100, 760);
for (let k = 1; k <= 20; k++) fire('pointermove', 100, 760 - k * 12);
fire('pointerup', 100, 520);
runFrames(0.05);
tap(195, 688);
expectText('spawn cap editor', 'Spawn Cap');
expectText('spawn cap editor starts at 999', '999');
const startField = field(10000);
if (!startField || startField.style.display !== 'block' || startField.value !== '999') throw new Error(`Start block field missing: ${startField && startField.value}`);
document.activeElement = startField; startField.value = '4'; startField.blur();
runFrames(0.05);
if (!(storage.get('magicblood.debug') || '').includes('Spawn Cap: 4\n')) throw new Error(`edited stack not saved: ${storage.get('magicblood.debug')}`);
console.log('ok  typing in a block saves the stack');
// Its X (right end of the first row) empties the stack.
tap(W - 16 - 22, 64 + 104 + 20);
expectText('X deletes the block', 'No blocks yet');
// Start sits last in the palette (second row, fifth place) and brings back a block.
const palW = (W - 32 - 32) / 5;
tap(16 + 4 * (palW + 8) + palW / 2, H - 100 + 46 + 20);
if (!field(10000) || field(10000).value !== '5') throw new Error(`Start did not add a block: ${field(10000) && field(10000).value}`);
console.log('ok  Start adds a block with the plain number');
// Copy and Paste in the editor's bar: Back, Copy, Paste, Reset.
const barW = (W - 50) / 4;
tap(10 + barW + 10 + barW / 2, 36);
if (clipboardText !== '5') throw new Error(`editor Copy did not copy the equation: ${clipboardText}`);
clipboardText = '2 | × (Time | + -1';
tap(10 + 2 * (barW + 10) + barW / 2, 36);
await new Promise((r) => setTimeout(r, 0));
runFrames(0.05);
if (!(storage.get('magicblood.debug') || '').includes('Spawn Cap: 2 | × (Time | + -1)\n')) throw new Error(`Paste did not set the stack: ${storage.get('magicblood.debug')}`);
expectText('paste note', 'Pasted. A group had no end, so it closes at the bottom');
const minus = field(10000 + 3 * 2);
if (!minus || minus.type !== 'number' || minus.value !== '-1') throw new Error(`negative field wrong: ${minus && minus.type} ${minus && minus.value}`);
console.log('ok  editor Copy and Paste, and number slots take a minus sign');
tap(68, 36);
expectText('editor Back returns to the debug menu', 'Spawn now');
tap(68, 36);
if (inputs.some((i) => i.style.display !== 'none')) throw new Error('debug fields still showing after Back');
console.log('ok  Back closes the debug menu');

tap(W - 36, 36);
expectText('pause screen', 'Paused');
tap(W / 2, H * 0.42 + 29);
runFrames(0.2);
const t1 = performance.now();
runFrames(12);
const per = (performance.now() - t1) / (12 * 60);
expectText('game over after circles reach the bottom', 'Game over');
console.log(`ok  average frame (wasm + fake canvas) ${per.toFixed(3)} ms`);
expectText('best score on game over (2 was saved on an earlier visit)', `Best ${Math.max(2, score)}`);
tap(W / 2, H * 0.55 + 29);
runFrames(0.2);
tap(W - 36, 36);
tap(W / 2, H * 0.42 + 74 * 2 + 29);
expectText('quit to home', 'Play');
expectText('quit to home', 'Refresh');
tap(W / 2, H * 0.45 + 74 + 29);
if (!(storage.get('magicblood.debug') || '').includes('Base Fall Time: 7\n')) throw new Error(`Refresh did not reset saved values: ${storage.get('magicblood.debug')}`);
console.log('ok  Refresh reset the saved debug values');
if (!reloadedTo || !reloadedTo.startsWith('/magicBlood/?fresh=')) throw new Error(`Refresh did not reload: ${reloadedTo}`);
console.log(`ok  Refresh reloads ${reloadedTo}`);
if (clicksPlayed < 6) throw new Error(`expected a click for each button press, heard ${clicksPlayed}`);
console.log(`ok  ${clicksPlayed} button clicks`);

// A game's own link opens straight to its start screen. Node keeps one copy of a script per file,
// so a fresh copy of the page runs from a second file.
frames = [];
reloadedTo = null;
location.search = '?game=magic-blood';
const second = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'magicblood-')), 'magicblood.js');
fs.copyFileSync(path.join(web, 'magicblood.js'), second);
await import(pathToFileURL(second).href);
for (let waited = 0; frames.length === 0 && !errorText; waited += 10) {
  if (waited > 10000) throw new Error(`the linked page never asked for a frame (${errorText})`);
  await new Promise((r) => setTimeout(r, 10));
}
runFrames(0.1);
expectText('game link starts Magic Blood', 'Debug');

// Glyph Arena, opened from its own link: one finger holds the joystick while another draws.
async function openPage(search) {
  frames = [];
  location.search = search;
  const copy = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'magicblood-')), 'magicblood.js');
  fs.copyFileSync(path.join(web, 'magicblood.js'), copy);
  await import(pathToFileURL(copy).href);
  for (let waited = 0; frames.length === 0 && !errorText; waited += 10) {
    if (waited > 10000) throw new Error(`the page for ${search} never asked for a frame (${errorText})`);
    await new Promise((r) => setTimeout(r, 10));
  }
  runFrames(0.1);
}
await openPage('?game=glyph-arena');
expectText('game link starts Glyph Arena', 'Debug');
// Pause, Settings: pick a joystick place, see it saved, then go back to the middle.
tap(W - 36, 36);
expectText('Glyph Arena pause has Settings', 'Settings');
tap(W / 2, H * 0.42 + 2 * 74 + 29);
expectText('Settings screen', 'Joystick');
tap(W / 2, H * 0.3 + 29);
if (storage.get('glypharena.settings') !== 'Joystick: Bottom left\n') throw new Error(`joystick place not saved: ${storage.get('glypharena.settings')}`);
tap(W / 2, H * 0.3 + 74 + 29);
console.log(`ok  joystick place saved: ${JSON.stringify(storage.get('glypharena.settings'))}`);
tap(W / 2, H * 0.3 + 4 * 74 + 29);
expectText('Settings Back returns to pause', 'Paused');
tap(W / 2, H * 0.42 + 29);
const popsBefore = soundsPlayed;
// The joystick sits centered under the arena (see arena_circle and stick_center in arena.blood).
const arenaR = Math.min((W - 24) / 2, (H - 72 - 210) / 2);
const arenaBottom = 72 + Math.max(H - 72 - 210, 2 * arenaR) / 2 + arenaR;
const stick = [W / 2, arenaBottom + Math.max(H - arenaBottom, 116) / 2];
fire('pointerdown', stick[0], stick[1], 2);
fire('pointermove', stick[0] + 40, stick[1], 2);
runFrames(0.5);
for (let round = 0; round < 6; round++) {
  const strokes = [
    lerp([40, 200], [350, 205], 20),
    lerp([200, 120], [205, 480], 20),
    [...lerp([60, 250], [195, 400], 10), ...lerp([195, 400], [330, 250], 10).slice(1)],
    [...lerp([60, 400], [195, 250], 10), ...lerp([195, 250], [330, 400], 10).slice(1)],
  ];
  for (const s of strokes) {
    fire('pointerdown', ...s[0], 3);
    for (const p of s.slice(1)) fire('pointermove', ...p, 3);
    fire('pointerup', ...s[s.length - 1], 3);
    fire('pointermove', stick[0] + (round % 2 ? -40 : 40), stick[1] + 20, 2);
    runFrames(0.3);
  }
}
fire('pointerup', stick[0], stick[1], 2);
if (soundsPlayed <= popsBefore) throw new Error('no circle popped in Glyph Arena');
const drawn = calls.filter((c) => c[0] === 'drawImage').map((c) => c[1].src.split('?')[0]);
if (!drawn.includes('art/joystick_circle_pad_a.svg') || !drawn.includes('art/joystick_circle_nub_a.svg')) throw new Error(`joystick pictures not drawn: ${[...new Set(drawn)]}`);
console.log('ok  joystick drawn with the pad and knob pictures');
for (const f of ['joystick_circle_pad_a.svg', 'joystick_circle_nub_a.svg', 'License.txt']) {
  if (!fs.existsSync(path.join(web, 'art', f))) throw new Error(`missing web/art/${f}`);
}
console.log(`ok  Glyph Arena: ${soundsPlayed - popsBefore} pops while steering, screen ${JSON.stringify(lastFrameTexts())}`);
runFrames(20);
expectText('Glyph Arena ends when a circle reaches the player', 'Game over');
if (!storage.get('glypharena.best')) throw new Error('Glyph Arena best score not saved');
console.log(`ok  Glyph Arena best saved: ${storage.get('glypharena.best')}`);

// Glyph Maker: draw a V on the pad, see it read, and copy its picture.
await openPage('?game=glyph-maker');
expectText('game link starts Glyph Maker', 'Draw a glyph');
const padTop = 72 + 96, padSide = Math.min(W - 24, H - padTop - 100), padLeft = (W - padSide) / 2;
const vStroke = [...lerp([padLeft + 60, padTop + 80], [padLeft + padSide / 2, padTop + 260], 12), ...lerp([padLeft + padSide / 2, padTop + 260], [padLeft + padSide - 60, padTop + 80], 12).slice(1)];
draw(vStroke);
expectText('Glyph Maker reads the stroke', 'Reads as V');
expectText('Glyph Maker closest shape', 'Closest shape: V, 96%');
const buttonsY = padTop + padSide + 16 + 26;
const buttonW = (padSide - 20) / 3;
tap(padLeft + 2 * (buttonW + 10) + buttonW / 2, buttonsY);
await new Promise((r) => setTimeout(r, 10));
if (!clipboardImage || clipboardImage.type !== 'image/png' || !(clipboardImage.size > 0)) throw new Error(`Copy image did not copy a PNG: ${JSON.stringify(clipboardImage)}`);
console.log(`ok  Copy image put a PNG on the clipboard`);
expectText('Copy image feedback', 'Copied');
tap(padLeft + buttonW / 2, buttonsY); // Undo
expectText('Undo empties the pad', 'Draw a glyph');
console.log('all headless checks passed');
