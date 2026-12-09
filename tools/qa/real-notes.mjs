// T7(ノーツ外方式)の本物の main.js で、3.4 の目安を測り、前の方式(rules=groove)・仕様モデルと並べる(QA 追記 8)
//   node tools/qa/real-notes.mjs
import { createHarness } from './harness.mjs';
import { loadSong, simulate, bots, SPEC } from './spec-model.mjs';
const h = await createHarness(); const M = h.M; const C = M.CONFIG;
const song = await loadSong('test');
const seeds = Array.from({ length: 8 }, (_, i) => i + 1);
const MASH = [8, 12, 15];
const cases = [
  ['正確 σ0', () => bots.accurate(song, 0), [1]], ['正確 σ20', (s) => bots.accurate(song, 20, s), seeds], ['正確 σ35', (s) => bots.accurate(song, 35, s), seeds],
  ['刻みだけ σ20', (s) => bots.gridOnly(song, 20, s), seeds], ['刻みだけ σ35', (s) => bots.gridOnly(song, 35, s), seeds],
  ['連打 6/秒(参考)', (s) => bots.mash(song, 6, s), seeds], ...MASH.map((hz) => [`連打 ${hz}/秒`, (s) => bots.mash(song, hz, s), seeds]), ['何もしない', () => [], [1]],
];
const snapshot = { ...C };
const modelOf = () => ({
  ...SPEC, nearestOnly: true, mergeMs: C.mergeMs, mpBeat: C.mpPerBeat, mpGood: C.mpPerGood, mpAccent: C.mpPerAccent, mpOff: C.mpPerOff, mpRegen: C.mpRegenPerSec, mpBeatCap: C.mpBeatCap,
  ...(C.offBeatMode === 'notes' ? { rules: 'notes', offPenaltyK: C.offPenaltyK, offGrace: C.offGrace, multMin: C.multMin } : { rules: 'old', accentLockMs: C.accentLockMs, Gmax: C.grooveMax, sFull: C.grooveFull, offBeatMode: C.offBeatMode, offPenaltyN: 1 }),
});
const accu = (g) => { const t = g.PERFECT + g.GREAT + g.GOOD + g.OFF; return t ? (g.PERFECT + 0.8 * g.GREAT + 0.5 * g.GOOD) / t : 0; };
for (const rules of ['notes', 'groove']) {
  Object.assign(C, snapshot); M.applyPreset(rules);
  const P = modelOf();
  console.log(`\n## rules=${rules}(offBeatMode ${C.offBeatMode}・offPenaltyK ${C.offPenaltyK}・accentLockMs ${C.accentLockMs}・G ${C.grooveMax}・MP 刻み ${C.mpPerBeat} アクセント ${C.mpPerAccent} 拍外 ${C.mpPerOff} 時間 ${C.mpRegenPerSec} 上限 ${C.mpBeatCap})`);
  console.log('| ボット | 与ダメ(本物 / モデル) | 最初の貯めの MP(本物 / モデル) | アクセント取得率 | 精度 | m(平均 / 最大) | 曲の終わりの p | √N |\n| --- | --- | --- | --- | --- | --- | --- | --- |');
  const R = {};
  for (const [name, mk, ss] of cases) {
    const xs = ss.map((s) => { const r = M.runInputs(mk(s).filter((t) => t >= 0).map((t) => ({ t, type: 'attack' })), { regen: true }); const st = r.stats; const o = { dmg: st.dmg, mp: r.mpAtCharge ?? 0, acc: st.accentTotal ? st.accents / st.accentTotal : 0, accu: accu(st.grades), m: r.m ?? 0, p: r.p ?? 0, sqrtN: r.sqrtN }; M.reset(); return o; });
    const ms = ss.map((s) => simulate(song, mk(s), P));
    const av = (a, f) => a.reduce((x, y) => x + f(y), 0) / a.length;
    R[name] = { dmg: av(xs, (x) => x.dmg), mp: av(xs, (x) => x.mp), acc: av(xs, (x) => x.acc), accu: av(xs, (x) => x.accu) };
    console.log(`| ${name} | ${Math.round(R[name].dmg)} / ${Math.round(av(ms, (x) => x.dmg))} | ${Math.round(R[name].mp)} / ${Math.round(av(ms, (x) => x.mpAtCharge[0] ?? 0))} | ${(R[name].acc * 100).toFixed(0)}% | ${(R[name].accu * 100).toFixed(0)}% | ${av(xs, (x) => x.m).toFixed(1)} / ${Math.max(...xs.map((x) => x.m))} | ${av(xs, (x) => x.p).toFixed(2)} | ${(xs[0].sqrtN ?? 0).toFixed(1)} |`);
  }
  const best = MASH.map((hz) => `連打 ${hz}/秒`).reduce((a, b) => (R[b].dmg > R[a].dmg ? b : a));
  const mpMash = Math.max(...MASH.map((hz) => R[`連打 ${hz}/秒`].mp));
  const ex = R['正確 σ20'], gr = R['刻みだけ σ20'];
  const ok = (c) => (c ? '' : ' ✗');
  console.log(`\n目安(${rules}):正確 ÷ 連打 ${(ex.dmg / R[best].dmg).toFixed(2)}${ok(ex.dmg / R[best].dmg >= 1.5)}・刻みだけ ÷ 連打 ${(gr.dmg / R[best].dmg).toFixed(2)}${ok(gr.dmg / R[best].dmg >= 1.3)}・正確 ÷ 刻みだけ ${(ex.dmg / gr.dmg).toFixed(2)}${ok(ex.dmg / gr.dmg >= 1.3)}・正確 ÷ 連打 6/秒 ${(ex.dmg / R['連打 6/秒(参考)'].dmg).toFixed(2)}・MP 正確 ${Math.round(ex.mp)}${ok(ex.mp >= 90)} / 刻みだけ ${Math.round(gr.mp)}${ok(gr.mp >= 60 && gr.mp <= 70)} / 連打の最大 ${Math.round(mpMash)}${ok(mpMash <= 30)} / 無操作 ${Math.round(R['何もしない'].mp)}${ok(R['何もしない'].mp <= 15)}・刻みだけ ÷ 連打の MP ${(gr.mp / Math.max(1, mpMash)).toFixed(2)}${ok(gr.mp / Math.max(1, mpMash) >= 1.3)}・連打のアクセント ${MASH.map((hz) => (R[`連打 ${hz}/秒`].acc * 100).toFixed(0) + '%').join(' / ')}${ok(Math.max(...MASH.map((hz) => R[`連打 ${hz}/秒`].acc)) <= 0.3)}・精度の差 ${((ex.accu - R['連打 12/秒'].accu) * 100).toFixed(0)} pt${ok(ex.accu - R['連打 12/秒'].accu >= 0.3)}・一番強い連打 ${best}`);
}
Object.assign(C, snapshot);
globalThis.__qaRestoreConsole?.(); process.exit(0);
