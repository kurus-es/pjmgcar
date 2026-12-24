// 読み込みの道具(版 0.0.9、設計書 1.3)。通信と音の変換に「待つ上限」と「同時の数」を付け、読み込みが止まったままにならないようにする。
//  秒はどれも、画面が隠れている間は数えない
export const LOAD = {
  net: 84, decode: 6, // 同時の数(全部の組で合わせて)。通信は 1 組ぶん:公開の所は HTTP/2 で、絞ると往復を待つ分だけ遅くなる(6 本で 5〜10 割)
  quietMs: 8000, againMs: 3000, tries: 3, // 通信:これだけ何も来なければやめて、同じ名前で読み直す(初めの 1 回 + 2 回)。同じ組のほかの物が届いている間は待つ(遅い回線で、順番待ちの物を止まったと見ないため)
  decodeMs: 5000, // 音の変換 1 本
  stuckMs: 10000, // これだけ何も進まなければ「もう一度読む」を出す
};

// ---------- 時計(隠れている間は進まない)----------
const subs = new Set();
let timer = null, last = 0, hideNo = 0;
document.addEventListener('visibilitychange', () => { if (document.hidden) hideNo++; });
function beat() {
  const n = performance.now(), dt = document.hidden ? 0 : Math.max(0, Math.min(1000, n - last)); // 止められていた間(端末が眠るなど)をまとめて数えない
  last = n;
  for (const f of [...subs]) f(dt);
}
// 0.25 秒ごとに f(進んだ ms)。返り値を呼ぶとやめる
function onBeat(f) {
  subs.add(f);
  if (timer === null) { last = performance.now(); timer = setInterval(beat, 250); }
  return () => { subs.delete(f); if (!subs.size && timer !== null) { clearInterval(timer); timer = null; } };
}
// p を ms まで待つ。過ぎたら late の付いたエラー(p の結果は捨てる)
export function limit(p, ms) {
  return new Promise((res, rej) => {
    let left = ms;
    const off = onBeat((dt) => { left -= dt; if (left <= 0) { off(); rej(Object.assign(new Error(`${ms / 1000} 秒待っても返らない`), { late: true })); } });
    p.then((v) => { off(); res(v); }, (e) => { off(); rej(e); });
  });
}
const wait = (ms) => limit(new Promise(() => {}), ms).catch(() => {});
const shown = () => new Promise((r) => { const f = () => { if (!document.hidden) { document.removeEventListener('visibilitychange', f); r(); } }; document.addEventListener('visibilitychange', f); f(); });

// ---------- 同時の数 ----------
class Pool {
  constructor(n) { this.n = n; this.busy = 0; this.queue = []; }
  // 順番が来たら fn() を始める。待つ間に signal が止まった物は始めない
  run(signal, fn) { return new Promise((res, rej) => { this.queue.push({ signal, fn, res, rej }); this.pump(); }); }
  pump() {
    while (this.busy < this.n && this.queue.length) {
      const q = this.queue.shift();
      if (q.signal.aborted) { q.rej(new Error('やめた')); continue; }
      this.busy++;
      q.fn().then(q.res, q.rej).finally(() => { this.busy--; this.pump(); });
    }
  }
}
const NET = new Pool(LOAD.net);
export const DECODE = new Pool(LOAD.decode);

// ---------- 1 つの組の読み込み ----------
export class Loading {
  constructor(signal) {
    this.signal = signal;
    this.total = 0; this.got = 0; this.done = 0; // 音の数・届いた数・変換できた数
    this.bytes = 0; // 届いた量(ファイルごとの一番多く届いた量の合計。読み直しても減らない)
    this.ms = 0; this.quiet = 0; this.silent = 0; // 始めてから・最後に進んでから・どれかの通信に最後に何か届いてから
    this.tries = new Set(); // 今している通信
    this.lost = new Set(); // 読み直しも尽きて「もう一度読む」を待つ物
    this.off = onBeat((dt) => { this.ms += dt; this.quiet += dt; this.silent += dt; });
  }
  end() { this.off(); }
  step() { this.quiet = 0; }
  // 「もう一度読む」を出すか:しばらく進まない時と、読み直しが尽きて、ほかに動いている通信も無い時
  get stuck() { return this.quiet >= LOAD.stuckMs || (this.lost.size > 0 && !this.tries.size); }
  // 「もう一度読む」:届いた物はそのまま、足りない物だけ読み直す。今まさに届いている途中の通信は止めない(遅い回線で、押すたびに頭からになるため)
  again() {
    this.quiet = 0;
    for (const go of [...this.lost]) go();
    for (const t of [...this.tries]) if (!t.size || t.idle >= LOAD.againMs) t.stop(Object.assign(new Error('もう一度読む'), { again: true }));
  }
  // 1 つのファイルを読む → { ok, status, buf }。止まった・切れた・5xx は読み直す。signal が止まった時だけ投げる
  async get(url) {
    const seen = { bytes: 0 }; // これまでに一番多く届いた量。読み直しで同じ所が届いても「進んだ」と数えない
    for (let n = 0, first = true; ; first = false) {
      if (!first && document.hidden) await shown();
      const h = hideNo;
      try {
        const r = await NET.run(this.signal, () => this.fetchOnce(url, first, seen));
        if (r.status >= 500) throw new Error(`HTTP ${r.status}`);
        return r;
      } catch (e) {
        if (this.signal.aborted) throw e;
        if (e.again) { n = 0; continue; }
        if (h !== hideNo || document.hidden) continue; // 隠れている間に切れた物は回数に入れない
        console.warn(`${url} を読み直す(${n + 1} 回目がだめ: ${e.message})`);
        if (++n < LOAD.tries) await wait(500 * n); else { await this.waitAgain(); n = 0; }
      }
    }
  }
  waitAgain() {
    return new Promise((res, rej) => {
      const go = () => { this.lost.delete(go); this.signal.removeEventListener('abort', bye); res(); };
      const bye = () => { this.lost.delete(go); rej(new Error('やめた')); };
      this.lost.add(go); this.signal.addEventListener('abort', bye, { once: true });
    });
  }
  async fetchOnce(url, first, seen) {
    const ac = new AbortController(), t = { idle: 0, size: 0, stop: null };
    const stopped = new Promise((_, rej) => { t.stop = rej; });
    const bye = () => t.stop(new Error('やめた'));
    this.signal.addEventListener('abort', bye, { once: true });
    const off = onBeat((dt) => { t.idle += dt; if (Math.min(t.idle, this.silent) >= LOAD.quietMs) t.stop(new Error(`${LOAD.quietMs / 1000} 秒何も届かない`)); });
    this.tries.add(t);
    const arrived = (bytes) => { t.idle = this.silent = 0; t.size = bytes; if (bytes > seen.bytes) { this.bytes += bytes - seen.bytes; seen.bytes = bytes; this.step(); } };
    const read = async () => {
      const res = await fetch(url, first ? { signal: ac.signal } : { signal: ac.signal, cache: 'reload' }); // 読み直しは、途中で切れた控えを使わない
      t.idle = this.silent = 0;
      if (!res.ok) return { ok: false, status: res.status, buf: null };
      if (!res.body?.getReader) { const buf = await res.arrayBuffer(); arrived(buf.byteLength); return { ok: true, status: res.status, buf }; }
      const parts = []; let size = 0;
      for (const rd = res.body.getReader(); ;) {
        const { done, value } = await rd.read();
        if (done) break;
        parts.push(value); size += value.byteLength; arrived(size);
      }
      const all = new Uint8Array(size); let p = 0;
      for (const v of parts) { all.set(v, p); p += v.byteLength; }
      return { ok: true, status: res.status, buf: all.buffer };
    };
    try { return await Promise.race([read(), stopped]); }
    finally { off(); this.tries.delete(t); this.signal.removeEventListener('abort', bye); ac.abort(); }
  }
}

// ---------- WAV を自分で読む(decodeAudioData が返らない・失敗した時だけ)----------
// PCM・モノラル・16 bit だけ。ほかの形・長さの足りない物は null(読めない音)
export function readWav(ctx, buf) {
  const v = new DataView(buf), id = (p) => String.fromCharCode(v.getUint8(p), v.getUint8(p + 1), v.getUint8(p + 2), v.getUint8(p + 3));
  if (buf.byteLength < 12 || id(0) !== 'RIFF' || id(8) !== 'WAVE') return null;
  let rate = 0;
  for (let p = 12; p + 8 <= buf.byteLength;) {
    const name = id(p), size = v.getUint32(p + 4, true), at = p + 8;
    if (at + size > buf.byteLength) return null;
    if (name === 'fmt ') {
      if (size < 16 || v.getUint16(at, true) !== 1 || v.getUint16(at + 2, true) !== 1 || v.getUint16(at + 14, true) !== 16) return null;
      rate = v.getUint32(at + 4, true);
    } else if (name === 'data') {
      const n = size >> 1;
      if (!rate || !n) return null;
      const out = ctx.createBuffer(1, n, rate), d = out.getChannelData(0);
      for (let i = 0; i < n; i++) d[i] = v.getInt16(at + i * 2, true) / 32768;
      return out;
    }
    p = at + size + (size & 1);
  }
  return null;
}
