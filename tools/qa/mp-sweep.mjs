// MP の値とノリ G を仕様モデルで比べる(director・spec-writer・spec-needs の依頼 2026-11-08、QA 追記 5)
//   node tools/qa/mp-sweep.mjs            … 各案の表
//   node tools/qa/mp-sweep.mjs --sweep    … 刻みの MP・Gmax・sFull を振る
// 決まりは v0.10:一番近い目標 1 つ(使用済みなら拍外)・拍外の後 250 ms アクセント不可・15 ms まとめ。被弾なし、MP は 0 から。
import { loadSong, simulate, bots, SPEC } from './spec-model.mjs';
const song = await loadSong('test');
const seeds = Array.from({ length: 16 }, (_, i) => i + 1);
const v10 = { ...SPEC, nearestOnly: true, accentLockMs: 250, mergeMs: 15, Gmax: 1.5, sFull: 16, mpGood: 0 };

const MASH = [6, 7, 8, 10, 12, 15];
const cases = [
  ['正確 σ0', () => bots.accurate(song, 0), [1]],
  ['正確 σ20', (s) => bots.accurate(song, 20, s), seeds],
  ['正確 σ35', (s) => bots.accurate(song, 35, s), seeds],
  ['8分だけ σ0', () => bots.gridOnly(song, 0), [1]],
  ['8分だけ σ20', (s) => bots.gridOnly(song, 20, s), seeds],
  ...MASH.map((hz) => [`連打 ${hz}/秒`, (s) => bots.mash(song, hz, s), seeds]),
  ['何もしない', () => [], [1]],
];
function measure(P) {
  const r = {};
  for (const [name, mk, ss] of cases) {
    const xs = ss.map((s) => simulate(song, mk(s), P));
    const av = (f) => xs.reduce((a, x) => a + f(x), 0) / xs.length;
    r[name] = { mp: av((x) => x.mpAtCharge[0] ?? 0), dmg: av((x) => x.dmg), acc: av((x) => x.accent) / song.accents.length };
  }
  const mashBest = MASH.map((hz) => [hz, r[`連打 ${hz}/秒`]]).sort((a, b) => b[1].dmg - a[1].dmg)[0];
  const mashMpMax = Math.max(...MASH.map((hz) => r[`連打 ${hz}/秒`].mp));
  const mb8 = MASH.filter((hz) => hz >= 8).map((hz) => r[`連打 ${hz}/秒`]).sort((a, b) => b.dmg - a.dmg)[0];
  return { r, mashBest, mashMpMax, mb8 };
}
const ok = (v, lo, hi) => (v >= lo && v <= hi ? `**${Math.round(v)}**` : `${Math.round(v)} ✗`);
const okR = (v, th) => (v >= th ? `**${v.toFixed(2)}**` : `${v.toFixed(2)} ✗`);
function row(name, P) {
  const { r, mashBest, mashMpMax, mb8 } = measure(P);
  const [hz, mb] = mashBest;
  return `| ${name} | ${ok(r['正確 σ0'].mp, 90, 100)} / ${ok(r['正確 σ20'].mp, 90, 100)} | ${ok(r['8分だけ σ0'].mp, 60, 70)} / ${ok(r['8分だけ σ20'].mp, 60, 70)} | ${ok(mashMpMax, 0, 30)} | ${ok(r['何もしない'].mp, 0, 15)} | ${okR(r['正確 σ20'].dmg / mb.dmg, 1.5)} | ${okR(r['8分だけ σ20'].dmg / mb.dmg, 1.3)}(σ0 ${(r['8分だけ σ0'].dmg / mb.dmg).toFixed(2)}) | ${hz}/秒 ${Math.round(mb.dmg)} | ${Math.round(r['正確 σ20'].dmg)} / ${Math.round(r['8分だけ σ20'].dmg)} | ${(r['連打 12/秒'].acc * 100).toFixed(0)}% / ${(r['連打 8/秒'].acc * 100).toFixed(0)}% / ${(r['連打 6/秒'].acc * 100).toFixed(0)}% | ${(r['8分だけ σ20'].dmg / mb8.dmg).toFixed(2)} | ${Math.round(r['連打 6/秒'].mp)} / ${Math.round(r['連打 7/秒'].mp)} / ${Math.round(r['連打 8/秒'].mp)} | ${Math.round(r['正確 σ35'].mp)} |`;
}
const head = '| 案 | MP 正確 σ0 / σ20(90〜100) | MP 8分だけ σ0 / σ20(60〜70) | MP 連打 6〜15 の最大(≤30) | MP 何もしない(≤15) | 与ダメ 正確σ20 ÷ 一番強い連打(≥1.5) | 与ダメ 8分σ20 ÷ 一番強い連打(≥1.3) | 一番強い連打 | 与ダメ 正確σ20 / 8分σ20 | 連打12 のアクセント |\n| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |';

const first = song.charges[0][0];
console.log(`曲 songs/test:最初の貯めフェーズ t=${first.toFixed(2)} 秒、それより前の 8 分 ${Math.round(first / (song.chart.tempo.beatToTime(0.5) - song.chart.tempo.beatToTime(0)))} 個前後・アクセント ${song.accents.filter((t) => t < first).length} 個。ボット ${seeds.length} 通りの平均\n`);
if (!process.argv.includes('--sweep')) {
  console.log(head);
  const list = [
    ['spec-writer v0.10(刻み +1・GOOD 0・アクセント +4・拍外 −1・時間 0.5・G 1.5/16)', { ...v10, mpBeat: 1, mpAccent: 4, mpOff: -1, mpRegen: 0.5 }],
    ['director A(刻み +1・GOOD 0・アクセント +3・拍外 −2・時間 0)+G', { ...v10, mpBeat: 1, mpAccent: 3, mpOff: -2, mpRegen: 0 }],
    ['director B(A + 時間 0.5)+G', { ...v10, mpBeat: 1, mpAccent: 3, mpOff: -2, mpRegen: 0.5 }],
    ['spec-needs(刻み +1・GOOD 0・アクセント +4・拍外 −1・時間 0・まとめ 40ms)+G', { ...v10, mpBeat: 1, mpAccent: 4, mpOff: -1, mpRegen: 0, mergeMs: 40 }],
    ['T1b の今の値(刻み +1・上限 65・アクセント +4・拍外 −1・時間 0.5・n −1・s 半分・G 1.5/16・禁止 350)', { ...v10, accentLockMs: 350, mpBeatCap: 65, mpBeat: 1, mpAccent: 4, mpOff: -1, mpRegen: 0.5 }],
    ['**QA おすすめ**(T1b + 拍外 MP −4・拍外で n −2・拍外で s を 0・G 2/32)', { ...v10, accentLockMs: 350, mpBeatCap: 65, mpBeat: 1, mpAccent: 4, mpOff: -4, mpRegen: 0.5, offPenaltyN: 2, sOff: 'zero', Gmax: 2, sFull: 32 }],
    ['(別案)おすすめでモード A(拍外で n とコンボ 0)', { ...v10, accentLockMs: 350, mpBeatCap: 65, mpBeat: 1, mpAccent: 4, mpOff: -4, mpRegen: 0.5, offBeatMode: 'A', sOff: 'zero', Gmax: 2, sFull: 32 }],
    ['(参考)おすすめで s は半分のまま', { ...v10, accentLockMs: 350, mpBeatCap: 65, mpBeat: 1, mpAccent: 4, mpOff: -3, mpRegen: 0.5, offPenaltyN: 2, Gmax: 2, sFull: 32 }],
    ['(参考)おすすめで G は 1.5/16 のまま', { ...v10, accentLockMs: 350, mpBeatCap: 65, mpBeat: 1, mpAccent: 4, mpOff: -3, mpRegen: 0.5, offPenaltyN: 2, sOff: 'zero' }],
    ['(参考)v0.10 で G なし', { ...v10, Gmax: 0, mpBeat: 1, mpAccent: 4, mpOff: -1, mpRegen: 0.5 }],
  ];
  for (const [n, P] of list) console.log(row(n, P));
} else {
  console.log(head);
  for (const b of [1, 0.8, 0.75]) for (const r of [0, 0.5]) {
    const P = { ...v10, mpBeat: b, mpAccent: 4, mpOff: -1, mpRegen: r };
    console.log(row(`刻み +${b}・アクセント +4・拍外 −1・時間 ${r}`, P));
  }
  for (const [g, sf] of [[1, 16], [2, 16], [1.5, 8], [1.5, 32], [2, 32], [3, 32]]) {
    const P = { ...v10, Gmax: g, sFull: sf, mpBeat: 0.75, mpAccent: 4, mpOff: -1, mpRegen: 0.5 };
    console.log(row(`G ${g}/${sf}(MP は刻み 0.75・時間 0.5)`, P));
  }
}

// ---------- D82(A 案を標準)の確認と、アクセント禁止がゆっくり連打に効くか(C11)----------
//   node tools/qa/mp-sweep.mjs --d82
if (process.argv.includes('--d82')) {
  const A = { ...v10, mpBeat: 1, mpAccent: 3, mpOff: -2, mpRegen: 0 };
  const B = { ...v10, mpBeat: 1, mpAccent: 4, mpOff: -1, mpRegen: 0.5 };
  console.log('\n### A・B 案(ノリ G 1.5/16・拍外で n −1・s 半分は v0.10 のまま)\n' + head);
  for (const lock of [250, 350]) for (const cap of [0, 65]) {
    console.log(row(`A 案・禁止 ${lock}・刻み上限 ${cap || 'なし'}`, { ...A, accentLockMs: lock, mpBeatCap: cap }));
    console.log(row(`B 案・禁止 ${lock}・刻み上限 ${cap || 'なし'}`, { ...B, accentLockMs: lock, mpBeatCap: cap }));
  }
  console.log('\n### A 案の手直し\n' + head);
  for (const [nm, P] of [['A 案 + アクセント +4・拍外 −3・刻み上限 65', { ...A, mpAccent: 4, mpOff: -3, mpBeatCap: 65, accentLockMs: 350 }], ['A 案 + アクセント +4・拍外 −4・刻み上限 65', { ...A, mpAccent: 4, mpOff: -4, mpBeatCap: 65, accentLockMs: 350 }], ['同上 + 拍外で s を 0・G 2/32・n −2(与ダメの対策)', { ...A, mpAccent: 4, mpOff: -4, mpBeatCap: 65, accentLockMs: 350, sOff: 'zero', Gmax: 2, sFull: 32, offPenaltyN: 2 }]]) console.log(row(nm, P));
  console.log('\n### アクセント禁止の長さと連打(A 案、上限なし)\n| 禁止 | 連打 6/秒 アクセント / 与ダメ | 7/秒 | 8/秒 | 12/秒 | 8分σ20 与ダメ | 正確σ20 / σ35 与ダメ |\n| --- | --- | --- | --- | --- | --- | --- |');
  for (const lock of [0, 250, 350, 500]) {
    const P = { ...A, accentLockMs: lock };
    const m = (mk, ss) => { const xs = ss.map((s) => simulate(song, mk(s), P)); return { acc: xs.reduce((a, x) => a + x.accent, 0) / xs.length / song.accents.length, dmg: xs.reduce((a, x) => a + x.dmg, 0) / xs.length }; };
    const c = (x) => `${(x.acc * 100).toFixed(0)}% / ${Math.round(x.dmg)}`;
    console.log(`| ${lock} ms | ${[6, 7, 8, 12].map((hz) => c(m((s) => bots.mash(song, hz, s), seeds))).join(' | ')} | ${Math.round(m((s) => bots.gridOnly(song, 20, s), seeds).dmg)} | ${Math.round(m((s) => bots.accurate(song, 20, s), seeds).dmg)} / ${Math.round(m((s) => bots.accurate(song, 35, s), seeds).dmg)} |`);
  }
}
