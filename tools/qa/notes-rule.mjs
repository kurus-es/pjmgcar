// ノーツ外方式(combat 0.14 3.3、D91)を仕様モデルで試算し、前の方式(?rules=groove)と並べる(spec-writer の依頼、QA 追記 7)
//   node tools/qa/notes-rule.mjs            … 標準の値で 2 方式を並べる
//   node tools/qa/notes-rule.mjs --sweep    … offPenaltyK・猶予・下限を振る(3.4 の「届かなければ」の順)
import { loadSong, simulate, bots, SPEC } from './spec-model.mjs';
const song = await loadSong('test');
const seeds = Array.from({ length: 16 }, (_, i) => i + 1);
const MP = { mpBeat: 1, mpGood: 0, mpAccent: 4, mpOff: -1, mpRegen: 0.5, mpBeatCap: 65 }; // 5 章(D89)
export const NOTES = { ...SPEC, ...MP, rules: 'notes', nearestOnly: true, mergeMs: 15, offPenaltyK: 0.1, offGrace: 'sqrtN', multMin: 0.1 };
export const GROOVE = { ...SPEC, ...MP, rules: 'old', nearestOnly: true, mergeMs: 15, accentLockMs: 350, Gmax: 1.5, sFull: 16, offBeatMode: 'B', offPenaltyN: 1 };

const cases = [
  ['正確 σ0', () => bots.accurate(song, 0), [1]],
  ['正確 σ20', (s) => bots.accurate(song, 20, s), seeds],
  ['正確 σ35', (s) => bots.accurate(song, 35, s), seeds],
  ['刻みだけ σ20', (s) => bots.gridOnly(song, 20, s), seeds],
  ['刻みだけ σ35', (s) => bots.gridOnly(song, 35, s), seeds],
  ['連打 6/秒(参考)', (s) => bots.mash(song, 6, s), seeds],
  ['連打 8/秒', (s) => bots.mash(song, 8, s), seeds],
  ['連打 12/秒', (s) => bots.mash(song, 12, s), seeds],
  ['連打 15/秒', (s) => bots.mash(song, 15, s), seeds],
  ['何もしない', () => [], [1]],
];
function measure(P) {
  const r = {};
  for (const [name, mk, ss] of cases) {
    const xs = ss.map((s) => simulate(song, mk(s), P));
    const av = (f) => xs.reduce((a, x) => a + f(x), 0) / xs.length;
    const accu = (x) => { const t = x.PERFECT + x.GREAT + x.GOOD + x.OFF; return t ? (x.PERFECT + 0.8 * x.GREAT + 0.5 * x.GOOD) / t : 0; };
    r[name] = { dmg: av((x) => x.dmg), mp: av((x) => x.mpAtCharge[0] ?? 0), acc: av((x) => x.accent) / song.accents.length, accu: av(accu), m: av((x) => x.m ?? 0), mMax: Math.max(...xs.map((x) => x.m ?? 0)), p: av((x) => x.pEnd ?? 0), mult: av((x) => x.multAvg ?? 0), N: xs[0].N, grace: xs[0].grace };
  }
  const mashes = ['連打 8/秒', '連打 12/秒', '連打 15/秒'];
  const best = mashes.reduce((a, b) => (r[b].dmg > r[a].dmg ? b : a));
  return { r, best };
}
const f2 = (x) => x.toFixed(2);
const pass = (v, th) => (v >= th ? `**${f2(v)}**` : `${f2(v)} ✗`);
const inR = (v, lo, hi) => (v >= lo && v <= hi ? `**${Math.round(v)}**` : `${Math.round(v)} ✗`);
function summary(name, P) {
  const { r, best } = measure(P);
  const ex = r['正確 σ20'], gr = r['刻みだけ σ20'], mb = r[best], m12 = r['連打 12/秒'];
  return `| ${name} | ${pass(ex.dmg / mb.dmg, 1.5)} | ${pass(gr.dmg / mb.dmg, 1.3)} | ${pass(ex.dmg / gr.dmg, 1.3)} | ${pass(ex.dmg / r['連打 6/秒(参考)'].dmg, 1.5)} | ${inR(ex.mp, 90, 100)} / ${inR(gr.mp, 60, 70)} / ${inR(Math.max(...['連打 8/秒', '連打 12/秒', '連打 15/秒'].map((k) => r[k].mp)), 0, 30)} / ${inR(r['何もしない'].mp, 0, 15)} | ${pass(gr.mp / Math.max(1, ...['連打 8/秒', '連打 12/秒', '連打 15/秒'].map((k) => r[k].mp)), 1.3)} | ${['連打 8/秒', '連打 12/秒', '連打 15/秒'].map((k) => (r[k].acc * 100).toFixed(0) + '%').join(' / ')}${Math.max(...['連打 8/秒', '連打 12/秒', '連打 15/秒'].map((k) => r[k].acc)) <= 0.3 ? '' : ' ✗'} | ${((ex.accu - m12.accu) * 100).toFixed(0)} pt${ex.accu - m12.accu >= 0.3 ? '' : ' ✗'} | ${best.replace('連打 ', '')} |`;
}
const sumHead = '| 方式 | 正確 ÷ 連打(≥1.5) | 刻みだけ ÷ 連打(≥1.3) | 正確 ÷ 刻みだけ(≥1.3) | 正確 ÷ 連打 6/秒(参考 ≥1.5) | MP 正確 / 刻み / 連打 / 無操作 | 刻みだけ ÷ 連打 の MP(≥1.3) | 連打のアクセント 8 / 12 / 15(≤30%) | 精度の差(≥30) | 一番強い連打 |\n| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |';

if (!process.argv.includes('--sweep')) {
  console.log(`ノーツ N = ${measure(NOTES).r['正確 σ0'].N}、猶予 √N = ${measure(NOTES).r['正確 σ0'].grace.toFixed(1)}。ボット ${seeds.length} 通りの平均。正確・刻みだけの比は σ20、連打は 8・12・15 の一番強いもの\n`);
  console.log(sumHead);
  console.log(summary('ノーツ外(標準、D91)', NOTES));
  console.log(summary('前の方式(?rules=groove)', GROOVE));
  for (const [nm, P] of [['ノーツ外', NOTES], ['前の方式', GROOVE]]) {
    const { r } = measure(P);
    console.log(`\n### ${nm}:ボットごと\n| ボット | 与ダメ | 最初の貯めの MP | アクセント取得率 | 精度 | m(平均 / 最大) | 曲の終わりの p | 倍率の平均 |\n| --- | --- | --- | --- | --- | --- | --- | --- |`);
    for (const [k, v] of Object.entries(r)) console.log(`| ${k} | ${Math.round(v.dmg)} | ${Math.round(v.mp)} | ${(v.acc * 100).toFixed(0)}% | ${(v.accu * 100).toFixed(0)}% | ${v.m.toFixed(1)} / ${v.mMax} | ${f2(v.p)} | ${f2(v.mult)} |`);
  }
} else {
  console.log(sumHead);
  for (const k of [0.1, 0.2, 0.3, 0.5]) console.log(summary(`offPenaltyK ${k}`, { ...NOTES, offPenaltyK: k }));
  for (const g of [0, 10]) console.log(summary(`offPenaltyK 0.1・猶予 ${g}`, { ...NOTES, offGrace: g }));
  for (const mm of [0.05, 0]) console.log(summary(`offPenaltyK 0.1・下限 ${mm}`, { ...NOTES, multMin: mm }));
  for (const o of [-2, -3]) console.log(summary(`拍外の MP ${o}`, { ...NOTES, mpOff: o }));
  console.log(summary('offPenaltyK 0.2・拍外の MP −2', { ...NOTES, offPenaltyK: 0.2, mpOff: -2 }));
  console.log(summary('(参考)ノーツ外で n を半分(コンボは切れる)', { ...NOTES, notesNOff: 'half' }));
  console.log(summary('(参考)n を半分・offPenaltyK 0.2・拍外の MP −2', { ...NOTES, notesNOff: 'half', offPenaltyK: 0.2, mpOff: -2 }));
  // コンボが切れる罰の重さ:ずれ σ ごとの与ダメ(正確 σ0 を 100 として)
  console.log('\n### ずれ σ と与ダメ(正確ボット、正確 σ0 = 100)\n| σ | ノーツ外(標準) | n を半分 | 前の方式 | ノーツ外の m の平均 |\n| --- | --- | --- | --- | --- |');
  const base = (P) => simulate(song, bots.accurate(song, 0), P).dmg;
  const b1 = base(NOTES), b2 = base({ ...NOTES, notesNOff: 'half' }), b3 = base(GROOVE);
  for (const sg of [10, 15, 20, 25, 30, 35]) {
    const av = (P, f) => seeds.reduce((a, s) => a + f(simulate(song, bots.accurate(song, sg, s), P)), 0) / seeds.length;
    console.log(`| ${sg} ms | ${Math.round(100 * av(NOTES, (x) => x.dmg) / b1)} | ${Math.round(100 * av({ ...NOTES, notesNOff: 'half' }, (x) => x.dmg) / b2)} | ${Math.round(100 * av(GROOVE, (x) => x.dmg) / b3)} | ${av(NOTES, (x) => x.m).toFixed(1)} |`);
  }
}
