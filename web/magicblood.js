// Magic Blood page glue. Everything the game decides (rules, screens, layout, what to draw) happens
// in magicblood.wasm, which Blood builds. This file only does what a page must:
//   1. load the module (it has no imports),
//   2. pass touches and the screen size in,
//   3. paint the draw list the module writes each frame (format in game/draw.blood),
//   4. play the sounds the draw list asks for. Blood makes the samples (game/sound.blood).

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d', { alpha: false });
const FONT = '-apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif';
const CAPACITY = 1 << 18; // draw list bytes per frame
// The build id: CI writes the commit id here when it publishes. A local copy says "dev".
const BUILD_ID = '__BUILD__';
const BUILD = BUILD_ID.startsWith('__') ? 'dev' : BUILD_ID;

function fail(message) {
  const box = document.getElementById('error');
  box.textContent = message;
  box.style.display = 'block';
}

async function load() {
  const response = await fetch(`magicblood.wasm?v=${BUILD}`, { cache: 'no-cache' });
  if (!response.ok) throw new Error(`magicblood.wasm: HTTP ${response.status}`);
  try {
    return (await WebAssembly.instantiateStreaming(response.clone(), {})).instance;
  } catch {
    return (await WebAssembly.instantiate(await response.arrayBuffer(), {})).instance;
  }
}

// Art files, by the id Blood's IMAGE command names (see `IMAGE_*` in game/arena.blood).
const IMAGES = ['', 'art/joystick_circle_pad_a.svg', 'art/joystick_circle_nub_a.svg'];
const pictures = IMAGES.map((src) => {
  if (!src || typeof Image === 'undefined') return null;
  const img = new Image();
  img.src = `${src}?v=${BUILD}`;
  return img;
});

const colors = new Map();
function css(c) {
  let s = colors.get(c);
  if (!s) {
    s = `rgba(${c >>> 24},${(c >>> 16) & 255},${(c >>> 8) & 255},${(c & 255) / 255})`;
    colors.set(c, s);
  }
  return s;
}

function roundRect(x, y, w, h, r) {
  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(x, y, w, h, r);
  else ctx.rect(x, y, w, h);
}

const decoder = new TextDecoder();

// Sound ids the latest frame asked for; played after painting.
const sounds = [];
// Number fields the latest frame asked for: [row, x, y, w, h, text].
const fieldOps = [];
// Values the latest frame asked to save on the device: [key, text].
const saves = [];
let reloadAsked = false;

// Loads the page again from the server under a fresh address, so no cached page, script or
// module is reused.
function reloadFresh() {
  location.replace(`${location.pathname}?fresh=${Date.now()}`);
}

function paint(memory, ptr, bytes) {
  sounds.length = 0;
  fieldOps.length = 0;
  saves.length = 0;
  const q = new Int32Array(memory.buffer, ptr, bytes >> 2);
  const u8 = new Uint8Array(memory.buffer, ptr, bytes);
  const n = q.length;
  let i = 0;
  while (i < n) {
    switch (q[i]) {
      case 1: // CLEAR color
        ctx.fillStyle = css(q[i + 1] >>> 0);
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        i += 2; break;
      case 2: // DISC x y r color
        ctx.fillStyle = css(q[i + 4] >>> 0);
        ctx.beginPath();
        ctx.arc(q[i + 1] / 4, q[i + 2] / 4, q[i + 3] / 4, 0, Math.PI * 2);
        ctx.fill();
        i += 5; break;
      case 3: // RING x y r width color
        ctx.strokeStyle = css(q[i + 5] >>> 0);
        ctx.lineWidth = q[i + 4] / 4;
        ctx.beginPath();
        ctx.arc(q[i + 1] / 4, q[i + 2] / 4, q[i + 3] / 4, 0, Math.PI * 2);
        ctx.stroke();
        i += 6; break;
      case 4: { // POLYLINE width color count points
        const count = q[i + 3];
        ctx.strokeStyle = css(q[i + 2] >>> 0);
        ctx.lineWidth = q[i + 1] / 4;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.beginPath();
        ctx.moveTo(q[i + 4] / 4, q[i + 5] / 4);
        for (let k = 1; k < count; k++) ctx.lineTo(q[i + 4 + 2 * k] / 4, q[i + 5 + 2 * k] / 4);
        ctx.stroke();
        i += 4 + 2 * count; break;
      }
      case 5: // BOX x y w h radius color
        ctx.fillStyle = css(q[i + 6] >>> 0);
        roundRect(q[i + 1] / 4, q[i + 2] / 4, q[i + 3] / 4, q[i + 4] / 4, q[i + 5] / 4);
        ctx.fill();
        i += 7; break;
      case 6: { // TEXT x y size color align length bytes
        const len = q[i + 6];
        const start = (i + 7) * 4;
        ctx.fillStyle = css(q[i + 4] >>> 0);
        ctx.font = `600 ${q[i + 3] / 4}px ${FONT}`;
        ctx.textAlign = ['center', 'left', 'right'][q[i + 5]] || 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(decoder.decode(u8.subarray(start, start + len)), q[i + 1] / 4, q[i + 2] / 4);
        i += 7 + ((len + 3) >> 2); break;
      }
      case 7: // BOX_OUTLINE x y w h radius width color
        ctx.strokeStyle = css(q[i + 7] >>> 0);
        ctx.lineWidth = q[i + 6] / 4;
        roundRect(q[i + 1] / 4, q[i + 2] / 4, q[i + 3] / 4, q[i + 4] / 4, q[i + 5] / 4);
        ctx.stroke();
        i += 8; break;
      case 8: // SOUND id pitch
        sounds.push([q[i + 1], q[i + 2] / 1000]);
        i += 3; break;
      case 9: // RELOAD
        reloadAsked = true;
        i += 1; break;
      case 11: { // SAVE key_length key_bytes text_length text_bytes
        const klen = q[i + 1];
        const kstart = (i + 2) * 4;
        const v = i + 2 + ((klen + 3) >> 2);
        const vlen = q[v];
        const vstart = (v + 1) * 4;
        saves.push([decoder.decode(u8.subarray(kstart, kstart + klen)),
          decoder.decode(u8.subarray(vstart, vstart + vlen))]);
        i = v + 1 + ((vlen + 3) >> 2); break;
      }
      case 12: { // IMAGE id x y w h
        const img = pictures[q[i + 1]];
        if (img && img.complete && img.naturalWidth) {
          ctx.drawImage(img, q[i + 2] / 4, q[i + 3] / 4, q[i + 4] / 4, q[i + 5] / 4);
        }
        i += 6; break;
      }
      case 10: { // FIELD row x y w h length bytes
        const len = q[i + 6];
        const start = (i + 7) * 4;
        fieldOps.push([q[i + 1], q[i + 2] / 4, q[i + 3] / 4, q[i + 4] / 4, q[i + 5] / 4,
          decoder.decode(u8.subarray(start, start + len))]);
        i += 7 + ((len + 3) >> 2); break;
      }
      default:
        return; // unknown opcode: stop rather than misread the rest
    }
  }
}

// Real text fields for the debug menu, placed where Blood asks, so the phone's number keyboard
// comes up. What the player types goes back to Blood, which decides whether it's valid.
const inputs = new Map();

function placeFields(e, game) {
  const shown = new Set();
  for (const [word, x, y, w, h, text] of fieldOps) {
    // Blood marks fields that take negative numbers; iPhones' decimal keypad has no minus sign, so
    // those get the number keyboard that does.
    const signed = (word & 0x40000000) !== 0;
    const row = word & 0x3fffffff;
    let input = inputs.get(row);
    if (!input) {
      input = document.createElement('input');
      input.type = signed ? 'number' : 'text';
      if (signed) input.step = 'any'; else input.inputMode = 'decimal';
      input.enterKeyHint = 'done';
      input.autocomplete = 'off';
      input.className = 'field';
      input.name = `field${row}`;
      const send = () => {
        const bytes = new TextEncoder().encode(input.value);
        const ptr = e.blood_alloc(Math.max(bytes.length, 1), 1) >>> 0;
        if (!ptr) return;
        new Uint8Array(e.memory.buffer, ptr, bytes.length).set(bytes);
        e.mb_type(game, row, ptr, bytes.length);
        e.blood_free(ptr, Math.max(bytes.length, 1));
      };
      input.addEventListener('change', send);
      input.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') input.blur(); });
      input.addEventListener('focus', () => { try { input.select && input.select(); } catch { /* not every field can */ } });
      document.body.appendChild(input);
      inputs.set(row, input);
    }
    Object.assign(input.style, { display: 'block', left: `${x}px`, top: `${y}px`, width: `${w}px`, height: `${h}px` });
    if (document.activeElement !== input) input.value = text;
    shown.add(row);
  }
  for (const [row, input] of inputs) {
    if (shown.has(row)) continue;
    if (document.activeElement === input) input.blur();
    input.style.display = 'none';
  }
}

// Web Audio. iPhones only allow sound after a tap, so the first tap (Play) switches it on.
let audio = null;
const soundBuffers = new Map();

function unlockAudio() {
  const Ctx = window.AudioContext || window.webkitAudioContext;
  if (!Ctx) return;
  if (!audio) audio = new Ctx();
  if (audio.state !== 'running') audio.resume();
}

function soundBuffer(e, id) {
  let buffer = soundBuffers.get(id);
  if (buffer) return buffer;
  const rate = audio.sampleRate;
  const count = e.mb_sound_len(id, rate);
  if (!count) return null;
  const ptr = e.blood_alloc(count * 4, 16) >>> 0;
  if (!ptr) return null;
  const written = e.mb_sound(id, rate, ptr, count);
  buffer = audio.createBuffer(1, Math.max(written, 1), rate);
  buffer.getChannelData(0).set(new Float32Array(e.memory.buffer, ptr, written));
  e.blood_free(ptr, count * 4);
  soundBuffers.set(id, buffer);
  return buffer;
}

function playSounds(e) {
  // A context still waking up (the first tap) queues the sound and plays it once it's running.
  if (!audio) return;
  for (const [id, pitch] of sounds) {
    const buffer = soundBuffer(e, id);
    if (!buffer) continue;
    const source = audio.createBufferSource();
    source.buffer = buffer;
    source.playbackRate.value = pitch;
    source.connect(audio.destination);
    source.start();
  }
}

function saveValues() {
  for (const [key, text] of saves) {
    try { localStorage.setItem(key, text); } catch { /* private mode: not saved */ }
  }
}

// Hands `text` to a Blood export that takes (handle, ..., bytes, length) as its last arguments.
function withText(e, text, call) {
  const bytes = new TextEncoder().encode(text);
  const size = Math.max(bytes.length, 1);
  const ptr = e.blood_alloc(size, 1) >>> 0;
  if (!ptr) return;
  new Uint8Array(e.memory.buffer, ptr, bytes.length).set(bytes);
  call(ptr, bytes.length);
  e.blood_free(ptr, size);
}

// Blood names the keys its games save under; each saved value goes back to it.
function loadValues(e, game) {
  const ptr = e.blood_alloc(1024, 1) >>> 0;
  if (!ptr) return;
  const n = e.mb_storage_keys(ptr, 1024);
  const keys = decoder.decode(new Uint8Array(e.memory.buffer, ptr, n).slice()).split('\n');
  e.blood_free(ptr, 1024);
  for (const key of keys) {
    if (!key) continue;
    let text = null;
    try { text = localStorage.getItem(key); } catch { /* private mode */ }
    if (text === null) continue;
    withText(e, key, (kp, kl) => withText(e, text, (vp, vl) => e.mb_load(game, kp, kl, vp, vl)));
  }
}

// Copies text Blood left for the clipboard. Called inside the tap's own handler, since browsers
// only allow copying as part of a tap.
const CLIP_CAPACITY = 4096;
function copyPending(e, game) {
  const ptr = e.blood_alloc(CLIP_CAPACITY, 1) >>> 0;
  if (!ptr) return;
  const n = e.mb_take_clipboard(game, ptr, CLIP_CAPACITY);
  const text = n ? decoder.decode(new Uint8Array(e.memory.buffer, ptr, n).slice()) : '';
  e.blood_free(ptr, CLIP_CAPACITY);
  if (!text) return;
  const fallback = () => {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    try { document.execCommand('copy'); } catch { /* nothing more to try */ }
    area.remove();
  };
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(text).catch(fallback);
  } else {
    fallback();
  }
}

// The block editor's Paste: right after a tap, asks Blood whether Paste was pressed, then reads
// the clipboard (the phone may ask the player to allow it) and hands the text back to Blood.
function pastePending(e, game) {
  if (!e.mb_take_paste(game)) return;
  const give = (text, ok) => withText(e, text, (p, l) => e.mb_paste(game, p, l, ok));
  if (navigator.clipboard && navigator.clipboard.readText) {
    navigator.clipboard.readText().then((text) => give(text, 1), () => give('', 0));
  } else {
    give('', 0);
  }
}

// Glyph Maker's Copy image: right after a tap, asks Blood whether the tap asked for a picture.
// Blood writes its width, height and draw commands (only CLEAR and POLYLINE); the page draws them
// on a spare canvas and puts the PNG on the clipboard. The clipboard write starts inside the tap,
// as iOS requires, with the picture handed over as a promise.
const IMAGE_CAPACITY = 1 << 16;
function copyImagePending(e, game) {
  const ptr = e.blood_alloc(IMAGE_CAPACITY, 16) >>> 0;
  if (!ptr) return;
  const bytes = e.mb_image(game, ptr, IMAGE_CAPACITY);
  const q = bytes ? new Int32Array(e.memory.buffer, ptr, bytes >> 2).slice() : null;
  e.blood_free(ptr, IMAGE_CAPACITY);
  if (!q || !navigator.clipboard || typeof ClipboardItem === 'undefined') return;
  const picture = document.createElement('canvas');
  picture.width = q[0];
  picture.height = q[1];
  const c = picture.getContext('2d');
  let i = 2;
  while (i < q.length) {
    if (q[i] === 1) { // CLEAR color
      c.fillStyle = css(q[i + 1] >>> 0);
      c.fillRect(0, 0, picture.width, picture.height);
      i += 2;
    } else if (q[i] === 4) { // POLYLINE width color count points
      const count = q[i + 3];
      c.strokeStyle = css(q[i + 2] >>> 0);
      c.lineWidth = q[i + 1] / 4;
      c.lineCap = 'round';
      c.lineJoin = 'round';
      c.beginPath();
      c.moveTo(q[i + 4] / 4, q[i + 5] / 4);
      for (let k = 1; k < count; k++) c.lineTo(q[i + 4 + 2 * k] / 4, q[i + 5 + 2 * k] / 4);
      c.stroke();
      i += 4 + 2 * count;
    } else {
      break;
    }
  }
  const png = new Promise((resolve, reject) => picture.toBlob((b) => (b ? resolve(b) : reject(new Error('no image'))), 'image/png'));
  navigator.clipboard.write([new ClipboardItem({ 'image/png': png })]).catch(() => { /* copying was refused */ });
}

async function main() {
  const { exports: e } = await load();
  if (e.__wasm_call_ctors) e.__wasm_call_ctors();

  let width = 0, height = 0;
  function fit() {
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    width = canvas.clientWidth;
    height = canvas.clientHeight;
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  fit();

  const game = e.mb_new(width, height, (Math.random() * 0xffffffff) >>> 0);
  if (!game) throw new Error('the game could not start');
  const out = e.blood_alloc(CAPACITY, 16) >>> 0;
  if (!out) throw new Error('out of memory');
  withText(e, BUILD, (ptr, len) => e.mb_set_build(game, ptr, len));
  loadValues(e, game);
  // A game's own link (?game=<name>) opens straight to that game.
  const link = new URLSearchParams(location.search).get('game');
  if (link) withText(e, link, (ptr, len) => e.mb_open(game, ptr, len));

  window.addEventListener('resize', () => { fit(); e.mb_resize(game, width, height); });
  document.addEventListener('visibilitychange', () => { if (document.hidden) e.mb_hidden(game); });

  // Every finger goes to Blood with its own id; Blood decides what each one does (draw, steer
  // the joystick, or nothing).
  const fingers = new Map(); // pointerId -> small id Blood sees
  let nextFinger = 1;
  function at(ev) {
    const r = canvas.getBoundingClientRect();
    return [ev.clientX - r.left, ev.clientY - r.top];
  }
  canvas.addEventListener('pointerdown', (ev) => {
    if (fingers.has(ev.pointerId)) return;
    const id = nextFinger;
    nextFinger = nextFinger % 1000000 + 1;
    fingers.set(ev.pointerId, id);
    try { canvas.setPointerCapture(ev.pointerId); } catch { /* not capturable: fine */ }
    e.mb_pointer(game, id, 0, ...at(ev));
    ev.preventDefault();
  });
  canvas.addEventListener('pointermove', (ev) => {
    const id = fingers.get(ev.pointerId);
    if (id === undefined) return;
    const list = ev.getCoalescedEvents ? ev.getCoalescedEvents() : [ev];
    for (const p of (list.length ? list : [ev])) e.mb_pointer(game, id, 1, ...at(p));
    ev.preventDefault();
  });
  const end = (kind) => (ev) => {
    const id = fingers.get(ev.pointerId);
    if (id === undefined) return;
    fingers.delete(ev.pointerId);
    if (kind === 2) unlockAudio();
    e.mb_pointer(game, id, kind, ...at(ev));
    if (kind === 2) { copyPending(e, game); copyImagePending(e, game); pastePending(e, game); }
  };
  canvas.addEventListener('pointerup', end(2));
  canvas.addEventListener('pointercancel', end(3));
  // Stop iOS from scrolling, zooming or opening menus on long presses.
  // Text fields keep their normal touch behavior so the keyboard can open.
  for (const type of ['touchstart', 'touchmove', 'gesturestart', 'contextmenu']) {
    document.addEventListener(type, (ev) => {
      if (ev.target && ev.target.tagName === 'INPUT') return;
      ev.preventDefault();
    }, { passive: false });
  }

  let last = performance.now();
  function frame(now) {
    const dt = Math.max(0, (now - last) / 1000);
    last = now;
    try {
      const bytes = e.mb_frame(game, dt, out, CAPACITY);
      paint(e.memory, out, bytes);
      playSounds(e);
      saveValues();
      placeFields(e, game);
      if (reloadAsked) { reloadFresh(); return; }
    } catch (err) {
      fail(`Magic Blood stopped: ${err.message}`);
      return;
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}

main().catch((err) => fail(`Magic Blood could not load: ${err.message}`));
