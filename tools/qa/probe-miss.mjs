// 正確ボット(ずれ σ)で MISS・同じ拍になった入力を一覧にする
import { createHarness } from './harness.mjs';
const sigma = Number(process.argv[2] ?? 10);
const h = await createHarness();
const { M } = h; const tempo = M.chart.tempo;
const acc = M.chart.notes1P.filter((n) => n.ch === '11').map((n) => ({ t: n.time, k: 'acc' }));
const grid = []; for (let b = 0; tempo.beatToTime(b) <= M.chart.endTime; b += 0.5) grid.push({ t: tempo.beatToTime(b), k: 'grid' });
let s = 12345; const r = () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 2 ** 32;
const g = () => Math.sqrt(-2 * Math.log(Math.max(1e-9, r()))) * Math.cos(2 * Math.PI * r());
const evs = [...grid, ...acc].map((e, i) => ({ ...e, t0: e.t, t: e.t + g() * sigma / 1000, code: i % 2 ? 'KeyZ' : 'KeyJ' }));
let last = null; const bad = [];
await h.run({ events: evs, setup(M) { M.S.attacks.length = 0; M.S.boss.hp = 1e9; },
  onFrame(M) { const j = M.S.judge; if (j && j !== last) { last = j; if (/MISS|同じ/.test(j.text)) bad.push({ t: j.at.toFixed(3), beat: tempo.timeToBeat(j.at).toFixed(3), bpm: tempo.bpmAt(j.at), text: j.text }); } } });
console.log(bad);
process.exit(0);
