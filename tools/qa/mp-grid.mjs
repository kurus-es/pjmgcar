// 目標を全部満たす値の組を総当たりで探す(QA 追記 5)。node tools/qa/mp-grid.mjs
import { loadSong, simulate, bots, SPEC } from './spec-model.mjs';
const song = await loadSong('test');
const seeds = Array.from({ length: 8 }, (_, i) => i + 1);
const MASH = [6, 7, 8, 10, 12, 15];
const base = { ...SPEC, nearestOnly: true, accentLockMs: 250, mergeMs: 15, mpGood: 0, mpAccent: 4 };
const av = (P, mk, ss) => { const xs = ss.map((s) => simulate(song, mk(s), P)); return { mp: xs.reduce((a, x) => a + (x.mpAtCharge[0] ?? 0), 0) / xs.length, dmg: xs.reduce((a, x) => a + x.dmg, 0) / xs.length }; };
const out = [];
for (const mpBeatCap of [0, 65]) for (const mpBeat of [1, 0.75]) for (const mpOff of [-1, -3, -5]) for (const mpRegen of [0, 0.5]) for (const offPenaltyN of [1, 2, 'A']) for (const sOff of ['half', 'zero']) for (const [Gmax, sFull] of [[1.5, 16], [2, 32], [3, 16]]) for (const accentLockMs of [250, 350]) {
  const P = { ...base, mpBeatCap, mpBeat, mpOff, mpRegen, offPenaltyN: offPenaltyN === 'A' ? 1 : offPenaltyN, offBeatMode: offPenaltyN === 'A' ? 'A' : 'B', sOff, Gmax, sFull, accentLockMs };
  const acc = av(P, (s) => bots.accurate(song, 20, s), seeds), acc35 = av(P, (s) => bots.accurate(song, 35, s), seeds), grid = av(P, (s) => bots.gridOnly(song, 20, s), seeds), idle = av(P, () => [], [1]);
  const mash = MASH.map((hz) => ({ hz, ...av(P, (s) => bots.mash(song, hz, s), seeds) }));
  const mb = mash.reduce((a, b) => (b.dmg > a.dmg ? b : a)), mmp = Math.max(...mash.map((m) => m.mp));
  const m8 = mash.filter((m) => m.hz >= 8), mb8 = m8.reduce((a, b) => (b.dmg > a.dmg ? b : a)), mmp8 = Math.max(...m8.map((m) => m.mp));
  const r = { P: { mpBeatCap, mpBeat, mpOff, mpRegen, offPenaltyN, sOff, Gmax, sFull, accentLockMs }, accMp: acc.mp, acc35Mp: acc35.mp, gridMp: grid.mp, mashMp: mmp, idleMp: idle.mp, accR: acc.dmg / mb.dmg, gridR: grid.dmg / mb.dmg, mbHz: mb.hz, acc35R: acc35.dmg / mb.dmg, gridR8: grid.dmg / mb8.dmg, mashMp8: mmp8 };
  r.pass = r.accMp >= 90 && r.gridMp >= 60 && r.gridMp <= 70 && r.mashMp <= 30 && r.idleMp <= 15 && r.accR >= 1.5 && r.gridR >= 1.3;
  out.push(r);
}
const f = (x) => (typeof x === 'number' ? (Math.abs(x) < 10 ? x.toFixed(2) : Math.round(x)) : x);
const show = (r) => console.log(Object.entries(r.P).map(([k, v]) => `${k}=${v}`).join(' '), '|', ['accMp', 'acc35Mp', 'gridMp', 'mashMp', 'idleMp', 'accR', 'acc35R', 'gridR', 'mbHz', 'gridR8', 'mashMp8'].map((k) => `${k} ${f(r[k])}`).join(' '));
const pass = out.filter((r) => r.pass);
console.log(`全部満たす組 ${pass.length} / ${out.length}`);
pass.sort((a, b) => b.gridR - a.gridR).slice(0, 25).forEach(show);
console.log('\n刻みだけ ÷ 連打 の上位(MP を問わない)');
out.sort((a, b) => b.gridR - a.gridR).slice(0, 8).forEach(show);
