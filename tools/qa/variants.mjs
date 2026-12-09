// 仕様の候補を仕様モデルで比べる(spec-needs の依頼 2026-11-08)
//   node tools/qa/variants.mjs
import { loadSong, simulate, bots, SPEC, gridTimes } from './spec-model.mjs';
const song = await loadSong('test');
const seeds = Array.from({ length: 32 }, (_, i) => i + 1);
const mean = (P, mk, ss = seeds) => {
  const xs = ss.map((s) => simulate(song, mk(s), P));
  const avg = (f) => xs.reduce((a, x) => a + f(x), 0) / xs.length;
  return { dmg: avg((x) => x.dmg), acc: avg((x) => x.accent) / song.accents.length, mp: [0, 1].map((i) => avg((x) => x.mpAtCharge[i] ?? 0)) };
};
const variants = [
  ['v0.4(基準)', { ...SPEC }],
  ['① 拍外で n −2', { ...SPEC, offPenaltyN: 2 }],
  ['② 拍外のあと 250ms アクセント不可', { ...SPEC, accentLockMs: 250 }],
  ['③ ①+GOOD は MP 0・拍外は MP −1', { ...SPEC, offPenaltyN: 2, mpGood: 0, mpOff: -1 }],
  ['(参考)③+時間回復 0', { ...SPEC, offPenaltyN: 2, mpGood: 0, mpOff: -1, mpRegen: 0 }],
];
if (!process.argv.includes('--mp')) console.log('| 案 | 8分だけ÷連打12 | 8分だけ÷連打8 | 正確σ25÷連打12 | 正確σ0÷連打12 | 連打12 / 8 のアクセント | 貯め開始 MP(1回目/2回目):正確σ0 | 正確σ25 | 8分だけ | 連打12 | 何もしない |');
if (!process.argv.includes('--mp')) console.log('| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |');
if (!process.argv.includes('--mp')) for (const [name, P] of variants) {
  const acc0 = mean(P, () => bots.accurate(song, 0), [1]);
  const acc25 = mean(P, (s) => bots.accurate(song, 25, s));
  const grid = mean(P, () => bots.gridOnly(song, 0), [1]);
  const grid25 = mean(P, (s) => bots.gridOnly(song, 25, s));
  const m12 = mean(P, (s) => bots.mash(song, 12, s));
  const m8 = mean(P, (s) => bots.mash(song, 8, s));
  const idle = mean(P, () => [], [1]);
  const f = (x) => x.toFixed(2), mp = (x) => x.mp.map((v) => Math.round(v)).join(' / ');
  const pass = (v, th) => (v >= th ? `**${f(v)}**` : f(v));
  console.log(`| ${name} | ${pass(grid.dmg / m12.dmg, 1.2)}(σ25 ${f(grid25.dmg / m12.dmg)}) | ${pass(grid.dmg / m8.dmg, 1.2)}(σ25 ${f(grid25.dmg / m8.dmg)}) | ${pass(acc25.dmg / m12.dmg, 2)} | ${f(acc0.dmg / m12.dmg)} | ${(m12.acc * 100).toFixed(0)}% / ${(m8.acc * 100).toFixed(0)}% | ${mp(acc0)} | ${mp(acc25)} | ${mp(grid)} | ${mp(m12)} | ${mp(idle)} |`);
  console.log(`|  (与ダメ) | 8分 ${Math.round(grid.dmg)} / 連打12 ${Math.round(m12.dmg)} / 連打8 ${Math.round(m8.dmg)} / 正確σ25 ${Math.round(acc25.dmg)} / 正確σ0 ${Math.round(acc0.dmg)} | | | | | | | | | |`);
}

// ---------- MP の値の比較(director の依頼 2026-11-08、QA 追記 5)----------
//   node tools/qa/variants.mjs --mp
// 決まりは v0.9(一番近い目標 1 つ・拍外の後 250ms アクセント不可・15ms まとめ)。被弾なし、MP は 0 から。
if (process.argv.includes('--mp')) {
  const v09 = { ...SPEC, nearestOnly: true, accentLockMs: 250, mergeMs: 15 };
  const mpVariants = [
    ['v0.9(tasks T1b:刻み +1・GOOD 0・アクセント +4・拍外 −1・時間 0.5/秒)', { ...v09, mpBeat: 1, mpGood: 0, mpAccent: 4, mpOff: -1, mpRegen: 0.5 }],
    ['A(刻み +1・GOOD 0・アクセント +3・拍外 −2・時間 0)', { ...v09, mpBeat: 1, mpGood: 0, mpAccent: 3, mpOff: -2, mpRegen: 0 }],
    ['B(A + 時間 0.5/秒)', { ...v09, mpBeat: 1, mpGood: 0, mpAccent: 3, mpOff: -2, mpRegen: 0.5 }],
  ];
  const cases = [
    ['正確 σ0', () => bots.accurate(song, 0), [1], [90, 100]],
    ['正確 σ20', (s) => bots.accurate(song, 20, s), seeds, [90, 100]],
    ['8分だけ σ0', () => bots.gridOnly(song, 0), [1], [60, 70]],
    ['8分だけ σ20', (s) => bots.gridOnly(song, 20, s), seeds, [60, 70]],
    ['連打 8/秒', (s) => bots.mash(song, 8, s), seeds, [0, 30]],
    ['連打 12/秒', (s) => bots.mash(song, 12, s), seeds, [0, 30]],
    ['連打 15/秒', (s) => bots.mash(song, 15, s), seeds, [0, 30]],
    ['何もしない', () => [], [1], [0, 15]],
  ];
  console.log(`\n最初の貯めフェーズの開始 t=${song.charges[0][0].toFixed(2)} 秒(グリッド ${gridTimes(song).filter((t) => t >= 0 && t < song.charges[0][0]).length} 拍・アクセント ${song.accents.filter((t) => t < song.charges[0][0]).length} 個がそれより前)`);
  console.log('\n| 案 | ' + cases.map((c) => `${c[0]}(目標 ${c[3][0]}〜${c[3][1]})`).join(' | ') + ' | 連打12 のアクセント | 正確σ20÷連打12 与ダメ | 8分σ20÷連打12 与ダメ |');
  console.log('| --- |' + ' --- |'.repeat(cases.length + 3));
  for (const [name, P] of mpVariants) {
    const r = cases.map(([, mk, ss, [lo, hi]]) => { const xs = ss.map((s) => simulate(song, mk(s), P)); const mps = xs.map((x) => x.mpAtCharge[0] ?? 0); const avg = mps.reduce((a, b) => a + b, 0) / mps.length; const ok = avg >= lo && avg <= hi; return { avg, min: Math.min(...mps), max: Math.max(...mps), ok, dmg: xs.reduce((a, x) => a + x.dmg, 0) / xs.length, acc: xs.reduce((a, x) => a + x.accent, 0) / xs.length }; });
    const cell = (x) => `${x.ok ? '**' : ''}${Math.round(x.avg)}${x.ok ? '**' : ''}${x.min !== x.max ? `(${x.min}〜${x.max})` : ''}${x.ok ? '' : ' ✗'}`;
    console.log(`| ${name} | ${r.map(cell).join(' | ')} | ${(r[5].acc / song.accents.length * 100).toFixed(0)}% | ${(r[1].dmg / r[5].dmg).toFixed(2)} | ${(r[3].dmg / r[5].dmg).toFixed(2)} |`);
  }
}
