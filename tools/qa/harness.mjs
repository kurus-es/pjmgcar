// QA ハーネス:本物の src/main.js を Node 上で動かす(ブラウザの API はスタブ、時計は偽物)。
// ゲームのコードは書き換えない。入力は window の keydown / keyup リスナーに偽のイベントを渡し、
// 状態は main.js が出している window.__mock から読む。
//
// 使い方: const h = await createHarness({ search: '?offbeat=a' }); const r = await h.run(plan);
import { readFile } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

// ---------- 偽の時計 ----------
const clock = { ms: 0 };

// ---------- 描画のスタブ ----------
function makeCtx() {
  const noop = () => {};
  const grad = { addColorStop: noop };
  return new Proxy({}, {
    get(t, k) {
      if (k in t) return t[k];
      if (k === 'createRadialGradient' || k === 'createLinearGradient') return () => grad;
      if (k === 'measureText') return () => ({ width: 10 });
      if (k === 'getImageData') return () => ({ data: new Uint8ClampedArray(4) });
      if (k === 'canvas') return { width: 1000, height: 700 };
      return noop;
    },
    set(t, k, v) { t[k] = v; return true; },
  });
}
function makeCanvas() {
  const listeners = {};
  return {
    width: 1000, height: 700, style: {},
    getContext: () => makeCtx(),
    addEventListener: (type, fn) => { (listeners[type] ??= []).push(fn); },
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 1000, height: 700 }),
    _listeners: listeners,
  };
}

// ---------- 音のスタブ(時刻 = 偽の時計) ----------
class FakeNode {
  constructor() { this.gain = { value: 1, setValueAtTime() {}, exponentialRampToValueAtTime() {}, linearRampToValueAtTime() {} }; this.frequency = this.gain; this.playbackRate = this.gain; }
  connect(n) { return n || this; } disconnect() {} start() {} stop() {}
}
class FakeAudioContext {
  constructor() { this.destination = new FakeNode(); this.state = 'running'; this.outputLatency = 0; this.baseLatency = 0; this.scheduled = []; }
  get currentTime() { return clock.ms / 1000; }
  getOutputTimestamp() { return { contextTime: clock.ms / 1000, performanceTime: clock.ms }; }
  createGain() { return new FakeNode(); }
  createOscillator() { return new FakeNode(); }
  createBiquadFilter() { return new FakeNode(); }
  createBuffer(ch, len, rate) { return { duration: len / rate, getChannelData: () => new Float32Array(len), numberOfChannels: ch, length: len, sampleRate: rate }; }
  createBufferSource() {
    const ctx = this; const n = new FakeNode();
    n.start = (when = 0, offset = 0) => { ctx.scheduled.push({ when, offset, buffer: n.buffer, at: ctx.currentTime }); };
    return n;
  }
  async decodeAudioData(buf) {
    // WAV のヘッダーから長さだけ出す(data チャンクの大きさ / バイトレート)
    const dv = new DataView(buf instanceof ArrayBuffer ? buf : buf.buffer);
    let byteRate = 88200, dataLen = dv.byteLength;
    try { byteRate = dv.getUint32(28, true); for (let p = 12; p < dv.byteLength - 8;) { const id = String.fromCharCode(dv.getUint8(p), dv.getUint8(p + 1), dv.getUint8(p + 2), dv.getUint8(p + 3)); const sz = dv.getUint32(p + 4, true); if (id === 'data') { dataLen = sz; break; } p += 8 + sz; } } catch {}
    return { duration: dataLen / byteRate, numberOfChannels: 1, sampleRate: 44100, length: 1, getChannelData: () => new Float32Array(1) };
  }
  resume() { return Promise.resolve(); } suspend() { return Promise.resolve(); } close() { return Promise.resolve(); }
}

// ---------- グローバルの用意 ----------
let rafCb = [];
const winListeners = {};
const docListeners = {};
let installed = false;
function install(search) {
  const canvas = makeCanvas();
  const g = globalThis;
  g.window = g;
  g.location = { search, href: 'http://localhost:8123/' + search };
  g.__qaCanvas = canvas;
  g.document = {
    getElementById: () => canvas,
    createElement: () => makeCanvas(),
    addEventListener: (type, fn) => { (docListeners[type] ??= []).push(fn); },
    hidden: false, visibilityState: 'visible', body: { appendChild: () => {} },
    hasFocus: () => true,
  };
  g.innerWidth = 1000; g.innerHeight = 700; g.devicePixelRatio = 1;
  if (!g.navigator) Object.defineProperty(g, 'navigator', { value: { maxTouchPoints: 0 }, configurable: true });
  g.matchMedia = () => ({ matches: false, addEventListener: () => {} });
  g.addEventListener = (type, fn) => { (winListeners[type] ??= []).push(fn); };
  g.removeEventListener = () => {};
  Object.defineProperty(g, 'performance', { value: { now: () => clock.ms }, configurable: true, writable: true });
  g.requestAnimationFrame = (cb) => { rafCb.push(cb); return rafCb.length; };
  g.cancelAnimationFrame = () => {};
  const store = {};
  g.localStorage = { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; } };
  g.AudioContext = FakeAudioContext; g.webkitAudioContext = FakeAudioContext;
  g.Image = class { set src(v) { this._src = v; setTimeout(() => this.onerror && this.onerror(), 0); } get src() { return this._src; } };
  g.fetch = async (url) => {
    const rel = decodeURIComponent(String(url).replace(/^https?:\/\/[^/]+\//, '').replace(/^\.?\//, '').split('?')[0]);
    try {
      const buf = await readFile(path.join(ROOT, rel));
      return { ok: true, status: 200, arrayBuffer: async () => buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), json: async () => JSON.parse(buf.toString('utf8')), text: async () => buf.toString('utf8') };
    } catch { return { ok: false, status: 404, arrayBuffer: async () => new ArrayBuffer(0), json: async () => { throw new Error('404'); }, text: async () => '' }; }
  };
  g.__qaWarnings = [];
  const ow = console.warn, oe = console.error;
  console.warn = (...a) => { g.__qaWarnings.push(['warn', a.map(String).join(' ')]); };
  console.error = (...a) => { g.__qaWarnings.push(['error', a.map(String).join(' ')]); };
  g.__qaRestoreConsole = () => { console.warn = ow; console.error = oe; };
  installed = true;
}

function key(type, code, timeStampMs) {
  const ev = { type, code, key: code, timeStamp: timeStampMs, repeat: false, preventDefault() {}, stopPropagation() {} };
  for (const fn of winListeners[type] || []) fn(ev);
  for (const fn of docListeners[type] || []) fn(ev);
}
function frame() {
  const cbs = rafCb; rafCb = [];
  for (const cb of cbs) cb(clock.ms);
}
const tick = () => new Promise((r) => setTimeout(r, 0));

export async function createHarness({ search = '' } = {}) {
  if (!installed) install(search);
  await import(pathToFileURL(path.join(ROOT, 'src/main.js')).href + '?qa=' + Date.now());
  for (let i = 0; i < 400 && !(globalThis.__mock && globalThis.__mock.chart && globalThis.__mock.audio && globalThis.__mock.check); i++) await tick();
  for (let i = 0; i < 20; i++) await tick(); // 読み込みの後の処理(譜面チェックなど)を待つ
  const M = globalThis.__mock;
  if (!M || !M.chart) throw new Error('main.js が読み込めない(__mock.chart が無い)');

  const api = {
    M, clock, key, frame,
    // song time(秒)→ 偽の時計(ms)。leadIn 後に曲頭。startTime は audio から読む
    songToClockMs(t) { const st = M.audio.startTime; return (st + t + (M.CONFIG.offsetMs || 0) / 1000) * 1000; },
    /**
     * 1 回通す。
     * plan: { presses: [{t, code, up?}] (曲の時刻・秒), fps=60, setup(M), onFrame(M, t), until }
     * 戻り値: 最後の S と、フレームごとの記録
     */
    async run({ events = [], fps = 60, setup, onFrame, maxSec = 120 } = {}) {
      clock.ms += 1000;
      frame();
      await M.startGame();
      await tick();
      if (setup) setup(M);
      const evs = [...events].sort((a, b) => a.t - b.t);
      let ei = 0;
      const dtMs = 1000 / fps;
      const t0 = clock.ms;
      const log = { impacts: [], frames: 0 };
      while (clock.ms - t0 < maxSec * 1000) {
        const next = clock.ms + dtMs;
        while (ei < evs.length && api.songToClockMs(evs[ei].t) <= next) {
          const e = evs[ei++];
          const ms = api.songToClockMs(e.t);
          // イベントはその時刻のタイムスタンプで、次のフレームの前に届く
          clock.ms = Math.max(clock.ms, ms);
          key(e.type || 'keydown', e.code, ms);
        }
        clock.ms = next;
        frame();
        log.frames++;
        const S = M.S;
        if (onFrame) onFrame(M, S && S.t, log);
        // 結果が出てから 0.5 秒で終える
        if (S && S.result) { log.resultAt ??= S.t; if (S.t - log.resultAt > 0.5) break; }
      }
      return { S: M.S, log, warnings: globalThis.__qaWarnings.splice(0) };
    },
  };
  return api;
}
