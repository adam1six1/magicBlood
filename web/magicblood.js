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
// Text the latest frame asked to save on the device, if any.
let saveText = null;
const SAVE_KEY = 'magicblood.debug';
let reloadAsked = false;

// Loads the page again from the server under a fresh address, so no cached page, script or
// module is reused.
function reloadFresh() {
  location.replace(`${location.pathname}?fresh=${Date.now()}`);
}

function paint(memory, ptr, bytes) {
  sounds.length = 0;
  fieldOps.length = 0;
  saveText = null;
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
      case 11: { // SAVE length bytes
        const len = q[i + 1];
        const start = (i + 2) * 4;
        saveText = decoder.decode(u8.subarray(start, start + len));
        i += 2 + ((len + 3) >> 2); break;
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
  for (const [row, x, y, w, h, text] of fieldOps) {
    let input = inputs.get(row);
    if (!input) {
      input = document.createElement('input');
      input.type = 'text';
      input.inputMode = 'decimal';
      input.enterKeyHint = 'done';
      input.autocomplete = 'off';
      input.className = 'field';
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
      input.addEventListener('focus', () => input.select && input.select());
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

function saveSettings() {
  if (saveText === null) return;
  try { localStorage.setItem(SAVE_KEY, saveText); } catch { /* private mode: not saved */ }
}

function loadSettings(e, game) {
  let text = null;
  try { text = localStorage.getItem(SAVE_KEY); } catch { /* private mode */ }
  if (!text) return;
  const bytes = new TextEncoder().encode(text);
  const ptr = e.blood_alloc(bytes.length, 1) >>> 0;
  if (!ptr) return;
  new Uint8Array(e.memory.buffer, ptr, bytes.length).set(bytes);
  e.mb_load_settings(game, ptr, bytes.length);
  e.blood_free(ptr, bytes.length);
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
  {
    const label = new TextEncoder().encode(BUILD);
    const ptr = e.blood_alloc(label.length, 1) >>> 0;
    if (ptr) {
      new Uint8Array(e.memory.buffer, ptr, label.length).set(label);
      e.mb_set_build(game, ptr, label.length);
      e.blood_free(ptr, label.length);
    }
  }
  loadSettings(e, game);

  window.addEventListener('resize', () => { fit(); e.mb_resize(game, width, height); });
  document.addEventListener('visibilitychange', () => { if (document.hidden) e.mb_hidden(game); });

  // One finger at a time draws; extra fingers are ignored.
  let active = null;
  function at(ev) {
    const r = canvas.getBoundingClientRect();
    return [ev.clientX - r.left, ev.clientY - r.top];
  }
  canvas.addEventListener('pointerdown', (ev) => {
    if (active !== null) return;
    active = ev.pointerId;
    canvas.setPointerCapture(ev.pointerId);
    e.mb_pointer(game, 0, ...at(ev));
    ev.preventDefault();
  });
  canvas.addEventListener('pointermove', (ev) => {
    if (ev.pointerId !== active) return;
    const list = ev.getCoalescedEvents ? ev.getCoalescedEvents() : [ev];
    for (const p of (list.length ? list : [ev])) e.mb_pointer(game, 1, ...at(p));
    ev.preventDefault();
  });
  const end = (kind) => (ev) => {
    if (ev.pointerId !== active) return;
    active = null;
    if (kind === 2) unlockAudio();
    e.mb_pointer(game, kind, ...at(ev));
    if (kind === 2) copyPending(e, game);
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
      saveSettings();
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
