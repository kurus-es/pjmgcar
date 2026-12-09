// 仕様 v0.4(docs/spec/combat.md 3 章)の攻撃の判定を、ゲームとは別に書いたモデル。
// 実装が終わる前に「連打がどれだけ強いか」を見積もるのと、実装後に本物と突き合わせるために使う。
//   node tools/qa/spec-model.mjs            … 標準の値で、ボットを比べる
//   node tools/qa/spec-model.mjs --sweep    … 調整値を振って 1.5 倍の目安を満たすか見る
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { parseBMS } from '../../src/bms.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

export const SPEC = {
  W: 0.100, accentW: 0.050, perfect: 0.025, great: 0.050,
  coef: { PERFECT: 1.0, GREAT: 0.8, GOOD: 0.5 },
  base: 10, a: 0.5, offRate: 0.05, sectionRate: 2.0,
  offBeatMode: 'B', // B: n−1・コンボ維持 / A: コンボと n を 0
  offPenaltyN: 1,   // モード B で拍外のとき減らす n
  mpBeatCap: 0, // 刻みで貯められる MP の上限(0 = なし。T1b の mpBeatCap)
  mpBeat: 2, mpAccent: 4, mpRegen: 3, mpMax: 100,
  gridStep: 0.5,    // 4-8
  mergeMs: 0,
  accentLockMs: 0, // 拍外のあとこの ms はアクセントを取れない(researcher 案 accentLockAfterOff)
  mpGood: null,     // GOOD の刻み・アクセントの MP(null = 通常どおり)
  mpOff: 0,         // 拍外の MP(負なら減らす。0 未満にしない)
  Gmax: 0, sFull: 16, sOff: 'half', // sOff:拍外で s を 'half'(半分)か 'zero'(0)に // ノリ G(combat 0.10 3.3):倍率に + Gmax × min(1, s/sFull)。s は刻み・アクセントで +1、拍外で半分(切り捨て)
  // ノーツ外方式(combat 0.14 3.3、D91):rules 'notes' で、拍外 = ノーツ外。m +1・コンボと n 0・ダメージは基礎 × 倍率。
  // 倍率 = max(multMin, 1 + a√n − offPenaltyK × √max(0, m − 猶予))。猶予 offGrace は 'sqrtN' か数
  rules: 'old', notesNOff: 'zero', offPenaltyK: 0.1, // notesNOff:ノーツ外で n を 'zero' か 'half'(比べる用)
  offGrace: 'sqrtN', multMin: 0.1,
  nearestOnly: false, // v0.9 3.2:使用済みかを見ずに一番近い目標 1 つ。使用済みなら拍外
  // mergeMs:直前の入力からこの ms 以内の入力を 1 回にまとめる
};

export async function loadSong(id = 'test') {
  const buf = await readFile(path.join(ROOT, `songs/${id}/${id}.bms`));
  let text; try { text = new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch { text = new TextDecoder('shift_jis').decode(buf); }
  const chart = parseBMS(text);
  const sections = []; let open = null;
  for (const e of chart.extra['31'] || []) { if (e.obj === '01' && !open) open = e; else if (e.obj === '02' && open) { sections.push([open.time, e.time]); open = null; } }
  if (open) sections.push([open.time, chart.endTime]);
  const accents = chart.notes1P.filter((n) => n.ch === '11').map((n) => n.time).sort((a, b) => a - b);
  const charges = chart.longs1P.map((l) => [l.startTime, l.endTime]);
  return { chart, sections, accents, charges };
}

export function gridTimes(song, step = 0.5) {
  const out = []; const tm = song.chart.tempo;
  for (let b = 0; tm.beatToTime(b) <= song.chart.endTime + 1e-9; b += step) out.push(tm.beatToTime(b));
  return out;
}

// 時刻順の配列から [lo, hi] に入る範囲を二分探索で返す
function win(arr, lo, hi) { let a = 0, b = arr.length; while (a < b) { const m = (a + b) >> 1; if (arr[m].t < lo) a = m + 1; else b = m; } const out = []; for (let i = a; i < arr.length && arr[i].t <= hi; i++) out.push(arr[i]); return out; }

/** 入力の時刻(曲の時刻・秒)の列を判定して集計する */
export function simulate(song, inputs, P = SPEC) {
  let grid = gridTimes(song, P.gridStep).map((t) => ({ t, used: false, kind: 'grid' }));
  const notesRule = P.rules === 'notes';
  if (notesRule) grid = grid.filter((g) => !song.accents.some((a) => Math.abs(a - g.t) < 1e-6)); // D90:アクセントと同じ時刻の刻みノートは無い
  const N = grid.filter((g) => g.t >= 0).length + song.accents.length;
  const grace = P.offGrace === 'sqrtN' ? Math.sqrt(N) : P.offGrace;
  let m = 0, multSum = 0, multCnt = 0;
  const mult = () => Math.max(P.multMin, 1 + P.a * Math.sqrt(st.n) - P.offPenaltyK * Math.sqrt(Math.max(0, m - grace)));
  const acc = song.accents.map((t) => ({ t, used: false, kind: 'accent' }));
  const inSec = (t) => song.sections.some(([a, b]) => t >= a && t < b);
  const st = { combo: 0, maxCombo: 0, n: 0, maxN: 0, mp: 0, dmg: 0, PERFECT: 0, GREAT: 0, GOOD: 0, OFF: 0, OFF_used: 0, accent: 0, grid: 0, merged: 0 };
  const mpAtCharge = song.charges.map(([s]) => null);
  let lastT = -1e9, lastIn = -1e9, lastOff = -1e9, sG = 0;
  const ts = [...inputs].sort((a, b) => a - b);
  const advanceMp = (t) => { // 時間回復(被弾なしの前提)
    const from = Math.max(lastT, 0), to = Math.max(t, 0);
    song.charges.forEach(([s], i) => { if (mpAtCharge[i] === null && s <= to && s > lastT) mpAtCharge[i] = Math.min(P.mpMax, st.mp + P.mpRegen * Math.max(0, s - from)); });
    st.mp = Math.min(P.mpMax, st.mp + P.mpRegen * Math.max(0, to - from)); lastT = t;
  };
  for (const t of ts) {
    advanceMp(t);
    if (t < 0) continue; // リードイン中は無視
    if (P.mergeMs && (t - lastIn) * 1000 <= P.mergeMs) { st.merged++; lastIn = t; continue; }
    lastIn = t;
    let best = null, usedNear = false;
    const accLocked = P.accentLockMs && (t - lastOff) * 1000 < P.accentLockMs;
    if (P.nearestOnly) { // 使用済みでも一番近いものを採り、使用済みなら拍外
      let near = null;
      if (!accLocked) for (const c of win(acc, t - P.accentW - 1e-9, t + P.accentW + 1e-9)) { const d = Math.abs(c.t - t); if (d <= P.accentW && (!near || d < near.d)) near = { c, d }; }
      for (const c of win(grid, t - P.W - 1e-9, t + P.W + 1e-9)) { const d = Math.abs(c.t - t); if (d <= P.W && (!near || d < near.d)) near = { c, d }; }
      if (near && near.c.used) { usedNear = true; near = null; }
      best = near;
    } else {
    for (const c of win(acc, t - P.accentW - 1e-9, t + P.accentW + 1e-9)) { const d = Math.abs(c.t - t); if (d <= P.accentW && !accLocked) { if (c.used) usedNear = true; else if (!best || d < best.d || (d === best.d && c.kind === 'accent')) best = { c, d }; } }
    for (const c of win(grid, t - P.W - 1e-9, t + P.W + 1e-9)) { const d = Math.abs(c.t - t); if (d <= P.W) { if (c.used) usedNear = true; else if (!best || d < best.d) best = { c, d }; } }
    }
    if (best) {
      best.c.used = true;
      const grade = best.d <= P.perfect ? 'PERFECT' : best.d <= P.great ? 'GREAT' : 'GOOD';
      st[grade]++; st.combo++; st.maxCombo = Math.max(st.maxCombo, st.combo);
      const gain = grade === 'GOOD' && P.mpGood !== null ? P.mpGood : best.c.kind === 'accent' ? P.mpAccent : P.mpBeat;
      if (best.c.kind === 'accent') { st.n++; st.accent++; } else st.grid++;
      if (best.c.kind !== 'accent' && P.mpBeatCap) { if (st.mp < P.mpBeatCap) st.mp = Math.min(P.mpBeatCap, st.mp + gain); } else st.mp = Math.min(P.mpMax, st.mp + gain);
      st.maxN = Math.max(st.maxN, st.n);
      sG++;
      const k = notesRule ? mult() : 1 + P.a * Math.sqrt(st.n) + (P.Gmax ? P.Gmax * Math.min(1, sG / P.sFull) : 0);
      multSum += k; multCnt++;
      st.dmg += P.base * P.coef[grade] * k * (inSec(t) ? P.sectionRate : 1);
      if (P.log) P.log.push({ t, kind: best.c.kind, d: best.d, grade, beatT: best.c.t });
    } else {
      st.OFF++; if (usedNear) st.OFF_used++;
      if (notesRule) { st.combo = 0; st.n = P.notesNOff === 'half' ? Math.floor(st.n / 2) : 0; m++; const k = mult(); multSum += k; multCnt++; st.dmg += P.base * k * (inSec(t) ? P.sectionRate : 1); }
      else {
      if (P.offBeatMode === 'A') { st.combo = 0; st.n = 0; } else st.n = P.offPenaltyN === 'half' ? Math.floor(st.n / 2) : Math.max(0, st.n - P.offPenaltyN);
      st.dmg += P.base * P.offRate;
      }
      lastOff = t; sG = P.sOff === 'zero' ? 0 : Math.floor(sG / 2); st.mp = Math.max(0, st.mp + P.mpOff);
      if (P.log) P.log.push({ t, kind: 'OFF', usedNear });
    }
  }
  advanceMp(song.chart.endTime);
  st.dmg = Math.round(st.dmg);
  st.m = m; st.N = N; st.grace = grace; st.pEnd = P.offPenaltyK * Math.sqrt(Math.max(0, m - grace)); st.multAvg = multCnt ? multSum / multCnt : 0;
  st.mpAtCharge = mpAtCharge.map((v) => (v === null ? null : Math.round(v)));
  return st;
}

// ---------- ボット ----------
export function rng(seed) { let s = Math.imul(seed + 1, 2654435761) >>> 0; const f = () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 2 ** 32; }; for (let i = 0; i < 8; i++) f(); return f; }
const gauss = (r) => Math.sqrt(-2 * Math.log(Math.max(1e-9, r()))) * Math.cos(2 * Math.PI * r());
export const bots = {
  accurate: (song, sigma = 0, seed = 1) => { const r = rng(seed); return [...gridTimes(song), ...song.accents].map((t) => t + gauss(r) * sigma / 1000); },
  gridOnly: (song, sigma = 0, seed = 1) => { const r = rng(seed); return gridTimes(song).map((t) => t + gauss(r) * sigma / 1000); },
  mash: (song, hz, seed = 1) => { const r = rng(seed), dt = 1 / hz, out = []; for (let t = r() * dt; t <= song.chart.endTime; t += dt) out.push(t); return out; },
  mashHuman: (song, hz, seed = 1) => { const r = rng(seed), dt = 1 / hz, out = []; for (let t = r() * dt; t <= song.chart.endTime; t += dt * (0.85 + 0.3 * r())) out.push(t); return out; },
  // 8 分を σ でゆるく刻みつつ、アクセントの周りだけ 3 連打する(ずる賢い人)
  sloppyRoll: (song, sigma = 30, seed = 1) => { const r = rng(seed); const out = gridTimes(song).map((t) => t + gauss(r) * sigma / 1000); for (const a of song.accents) for (const o of [-0.035, 0, 0.035]) out.push(a + o); return out; },
};

function avg(song, mk, seeds, P) { const xs = seeds.map((s) => simulate(song, mk(s), P)); const keys = Object.keys(xs[0]).filter((k) => typeof xs[0][k] === 'number'); const o = {}; for (const k of keys) o[k] = Math.round(xs.reduce((a, x) => a + x[k], 0) / xs.length * 10) / 10; o.mpAtCharge = xs[0].mpAtCharge; return o; }

export function compare(song, P = SPEC) {
  const seeds = [1, 2, 3, 4, 5, 6, 7, 8];
  const rows = {
    'idle': avg(song, () => [], [1], P),
    'accurate σ0': avg(song, () => bots.accurate(song, 0), [1], P),
    'accurate σ15': avg(song, (s) => bots.accurate(song, 15, s), seeds, P),
    'accurate σ25': avg(song, (s) => bots.accurate(song, 25, s), seeds, P),
    'accurate σ40': avg(song, (s) => bots.accurate(song, 40, s), seeds, P),
    'gridOnly σ0': avg(song, () => bots.gridOnly(song, 0), [1], P),
    'gridOnly σ25': avg(song, (s) => bots.gridOnly(song, 25, s), seeds, P),
    'mash 8/s': avg(song, (s) => bots.mash(song, 8, s), seeds, P),
    'mash 12/s': avg(song, (s) => bots.mash(song, 12, s), seeds, P),
    'mash 15/s': avg(song, (s) => bots.mash(song, 15, s), seeds, P),
    'mash 20/s': avg(song, (s) => bots.mash(song, 20, s), seeds, P),
    'mashHuman 12/s': avg(song, (s) => bots.mashHuman(song, 12, s), seeds, P),
    'sloppyRoll σ30': avg(song, (s) => bots.sloppyRoll(song, 30, s), seeds, P),
  };
  return rows;
}

// ---------- CLI ----------
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const song = await loadSong(process.argv.includes('--song') ? process.argv[process.argv.indexOf('--song') + 1] : 'test');
  const pad = (s, n) => String(s).padEnd(n);
  const show = (title, P) => {
    const rows = compare(song, P); const ref = rows['accurate σ0'].dmg;
    console.log(`\n## ${title}`);
    console.log(pad('bot', 18) + pad('与ダメ', 8) + pad('正確比', 7) + pad('最大C', 7) + pad('最大n', 7) + pad('P/G/GOOD/OFF', 22) + pad('アクセント', 10) + '貯め開始MP');
    for (const [k, r] of Object.entries(rows)) console.log(pad(k, 18) + pad(r.dmg, 8) + pad((r.dmg / ref).toFixed(2), 7) + pad(r.maxCombo, 7) + pad(r.maxN, 7) + pad(`${r.PERFECT}/${r.GREAT}/${r.GOOD}/${r.OFF}`, 22) + pad(`${r.accent}/${song.accents.length}`, 10) + JSON.stringify(r.mpAtCharge));
    const ratio = ref / rows['mash 12/s'].dmg;
    console.log(`正確 σ0 ÷ 連打12/s = ${ratio.toFixed(2)}(目安 1.5)  正確 σ25 ÷ 連打12/s = ${(rows['accurate σ25'].dmg / rows['mash 12/s'].dmg).toFixed(2)}`);
    return ratio;
  };
  show('仕様 v0.4 そのまま(モード B、二度押し = 拍外)', SPEC);
  if (process.argv.includes('--sweep')) {
    show('モード A(拍外でコンボと n を 0)', { ...SPEC, offBeatMode: 'A' });
    show('モード B、拍外で n −2', { ...SPEC, offPenaltyN: 2 });
    show('モード B、拍外で n −3', { ...SPEC, offPenaltyN: 3 });
    show('GOOD の係数 0.3', { ...SPEC, coef: { PERFECT: 1, GREAT: 0.8, GOOD: 0.3 } });
    show('W ±80 ms', { ...SPEC, W: 0.080 });
    show('拍外で n を半分(切り捨て)', { ...SPEC, offPenaltyN: 'half' });
    show('グリッド 2-4(1 拍ごと)', { ...SPEC, gridStep: 1 });
    show('director 案:40 ms 以内の入力をまとめる', { ...SPEC, mergeMs: 40 });
  }
  // 時間のうち、どれかの窓の中にいる割合(BPM ごと)
  console.log('\n## 窓の被覆率(4-8 グリッド ±W の窓が時間の何 % を覆うか)');
  for (const bpm of [130, 150, 160]) { const step = 60 / bpm / 2; for (const w of [0.07, 0.08, 0.1]) console.log(`${bpm} BPM 8分間隔 ${(step * 1000).toFixed(0)}ms  W ±${w * 1000}ms → ${Math.min(100, 2 * w / step * 100).toFixed(0)}%`); }
}
