// 曲ごとのボットの確かめ(版 0.0.2、作業 V002-4。設計書 work/V002-design.md の 6 章)
//   node tools/song-qa.mjs <曲>-<BPM>      … 6.3 の表の行を全部(例 kawari-140。test も可。曲の名前だけは速さがランダムなので止める)
// NG が 1 つでもあれば 1 で終わる(版 0.0.8、N-8)。曲は組の名前でもよい(例 jazz-140。サビの区切りは速さの尾 -140 を除いた名前で引く)
//   node tools/song-qa.mjs <曲>-<BPM> --quick … seed を減らして先に数件だけ(落ち方を見る。quality.md「テストの流し方」1)
// tools/qa/harness.mjs を読むだけで使う(書き換えない)。?song=<曲>&mute=1 で本物の src/main.js を動かし、
// ボス HP は songs/<曲>/attacks.json から読む。行の中身は tools/qa/cr-check.mjs・c1-check.mjs の行を写した物(決め方は D239・D242〜D246)
import { readFileSync } from 'node:fs';
import { createHarness } from './qa/harness.mjs';

const song = process.argv[2] || 'test';
if (['kawari', 'jazz', 'chip'].includes(song)) { console.error(`曲は <曲>-<BPM> で書く(例 ${song}-140)。${song} だけでは速さがランダムになり、HP と合わない`); process.exit(1); }
const quick = process.argv.includes('--quick');
const t0 = Date.now();
const boss = JSON.parse(readFileSync(new URL(`../songs/${song}/attacks.json`, import.meta.url), 'utf8')).boss;
const h = await createHarness({ search: `?song=${song}&mute=1` });
// harness は譜面が読めた所で返る。音(WAV)が多い曲は attacks.json などの読み込みがまだ途中のことがあるので、タイトル画面になるまで待つ(上限 20 秒)
for (let i = 0; i < 2000 && h.M.phase !== 'title'; i++) await new Promise((r) => setTimeout(r, 10));
if (h.M.phase !== 'title') throw new Error(`songs/${song} の読み込みが 20 秒で終わらない(phase ${h.M.phase})`);
const M = h.M, chart = M.chart, tm = chart.tempo;
const S8 = quick ? [1, 2] : [1, 2, 3, 4, 5, 6, 7, 8], S16 = quick ? [1, 2, 3, 4] : Array.from({ length: 16 }, (_, i) => i + 1);
const avg = (xs, f) => xs.reduce((a, x) => a + f(x), 0) / xs.length;
const ok = (c) => (c ? 'OK' : '**NG**');
const pct = (x) => `${(100 * x).toFixed(1)} %`;
const rows = [];
const row = (a, b, c, d) => { rows.push([a, b, c, d]); console.log(`| ${a} | ${b} | ${c} | ${d === null ? '記録' : d === undefined ? '—' : ok(d)} |`); };
const time = () => `${((Date.now() - t0) / 1000).toFixed(0)} 秒`;

// サビの区切り:test は チャンス区間(cr-check と同じ)。kawari はチャンス区間が A・B メロにもある(15〜16・31〜32)ので、小節で決める(設計書 5.3:サビ 49〜80)
const SABI_BARS = { kawari: [49, 81], jazz: [49, 81], chip: [49, 81] }, sabi = SABI_BARS[song.replace(/-\d+$/, '')];
const secs = sabi ? [{ startTime: tm.beatToTime(chart.measureStart[sabi[0]]), endTime: tm.beatToTime(chart.measureStart[sabi[1]]) }] : (chart.sections || []);
const inSec = (t) => secs.some((s) => t >= s.startTime - 1e-6 && t < s.endTime);
const turns = chart.turns || [];
const songEnd = (() => { M.reset?.(); return M.S?.songEnd ?? chart.endTime; })();

console.log(`# song-qa ${song}${quick ? '(--quick:seed を減らした下見)' : ''}`);
console.log(`曲の長さ ${songEnd.toFixed(2)} 秒・番の切り替え ${turns.length} 回(敵 ${turns.filter((x) => x.kind === 'enemy').length}・こちら ${turns.filter((x) => x.kind === 'player').length})・ボス HP ${boss.hp} / ${boss.hpEasy} / ${boss.hpVeryEasy}(Normal / Easy / VeryEasy)・seed ${S8.length} / ${S16.length}`);
console.log('\n| 行 | 目安 | 結果 | 合否 |\n| --- | --- | --- | --- |');

// ---------- ボス HP(6.2)----------
M.applyDifficulty('normal');
const run = (kind, opts = {}, ss = S8) => ss.map((seed) => M.runBot(kind, { seed, ...opts }));
const ex = run('exact', { sigma: 0.02, diff: 'normal' });
const hpN = avg(ex, (x) => x.dmg) * 0.65;
row('ボス HP Normal = 動かない正確 σ20 × 0.65(D243)', `${boss.hp} と 2 % 以内`, `${Math.round(avg(ex, (x) => x.dmg))} × 0.65 = ${Math.round(hpN)}(差 ${pct((hpN - boss.hp) / boss.hp)})`, Math.abs(hpN - boss.hp) / boss.hp < 0.02);
const missed = Math.max(...ex.map((x) => x.counter.missed));
row('正確 σ20(動かない)のカウンター', '押さない 0', `大成功 ${avg(ex, (x) => x.counter.great).toFixed(1)}・成功 ${avg(ex, (x) => x.counter.ok).toFixed(1)}・押さない ${avg(ex, (x) => x.counter.missed).toFixed(1)} / ${ex[0].counter.total}(押さないの最大 ${missed})`, missed === 0);

M.applyDifficulty('easy');
const nvE = S16.map((seed) => M.runNovice({ seed, diff: 'easy', react: 0.6 }));
const ndE = avg(nvE, (x) => x.dmg), killE = nvE.filter((x) => x.killAt != null).length;
// 版 0.0.8:初心者ボットは 16 の種とも同じ所を動くので、被弾が全員 0 回か全員 1 回のどちらかになり、0 回だとコンボが続いて値が約 25 % 跳ねる。人が強くなるわけではないので、
// HP は被弾 1 回の値で決め(設計書 0.0.8 の 1.4)、この行は「決め方の値より高すぎない、かつ倒せる」だけを見る
row('ボス HP Easy ≤ 初心者 × 0.9 の 1.02 倍・倒す数(D242・D244、版 0.0.8)', `${boss.hpEasy} が 1.02 倍以下・12 / 16 以上`, `初心者 ${Math.round(ndE)} × 0.9 = ${Math.round(ndE * 0.9)}(差 ${pct((ndE * 0.9 - boss.hpEasy) / boss.hpEasy)})・倒す ${killE} / ${S16.length}`, boss.hpEasy <= ndE * 0.9 * 1.02 && killE >= Math.ceil(S16.length * 0.75));
// Easy の HP を 12 / 16 で倒せるよう下げる時の候補(決め方の「届かなければ 12 回になるまで下げる」)
const dsE = nvE.map((x) => Math.round(x.dmg)).sort((a, b) => a - b);

M.applyDifficulty('veryeasy');
const nvV = S16.map((seed) => M.runNovice({ seed, diff: 'veryeasy', react: 0.6 }));
const killV = nvV.filter((x) => x.killAt != null).length, dsV = nvV.map((x) => Math.round(x.dmg)).sort((a, b) => a - b);
const k5 = Math.floor(S16.length / 4); // 16 回なら少ない方から 5 番目(添え字 4)
row('ボス HP VeryEasy = 初心者が 12 / 16 倒す(少ない方から 5 番目)', `${boss.hpVeryEasy}・12 / 16 以上`, `倒す ${killV} / ${S16.length}・少ない方から ${k5 + 1} 番目 ${dsV[k5]}`, killV >= Math.ceil(S16.length * 0.75));
console.log(`\n(ボス HP の決め方どおりの値:Normal ${Math.round(hpN)}・Easy ${Math.round(ndE * 0.9)}(初心者の少ない方から ${k5 + 1} 番目 ${dsE[k5]})・VeryEasy ${dsV[k5]}。${time()})\n`);
console.log('| 行 | 目安 | 結果 | 合否 |\n| --- | --- | --- | --- |');
M.applyDifficulty('normal');

// ---------- c1-check の行(rules=notes)----------
const runC = (kind, opts, ss = S8) => ss.map((seed) => { const r = M.runBot(kind, { seed, ...opts, rules: 'notes' }); r.cDmg = (M.S?.stats?.counterDmg || []).reduce((a, x) => a + x.dmg, 0); return r; }); // c1-check と同じ
const B = {
  exact: runC('exact', { sigma: 0.02 }), beat: runC('beat', { sigma: 0.02 }),
  m8: runC('mash', { rate: 8 }), m12: runC('mash', { rate: 12 }), m15: runC('mash', { rate: 15 }),
  quarter: runC('quarter', {}), half: runC('half', {}), bar: runC('bar', {}),
  idle: [M.runBot('idle', { rules: 'notes' })], idleEasy: [M.runBot('idle', { rules: 'notes', diff: 'easy' })],
  exactB: runC('exact', { sigma: 0.02, bonus: true }), beatB: runC('beat', { sigma: 0.02, bonus: true }),
};
const A = Object.fromEntries(Object.entries(B).map(([k, xs]) => [k, {
  dmg: avg(xs, (x) => x.dmg), zone: avg(xs, (x) => x.stock?.zoneDmg ?? 0), outNC: avg(xs, (x) => x.dmg - (x.stock?.zoneDmg ?? 0) - (x.cDmg ?? 0) - (x.green?.dmg ?? 0)),
  mp: avg(xs, (x) => x.mpAtCharge ?? 0), acc: avg(xs, (x) => x.accentRate), killAt: xs.filter((x) => x.killAt != null).map((x) => x.killAt),
}]));
const mk = ['m8', 'm12', 'm15'], best = mk.reduce((a, b) => (A[b].dmg > A[a].dmg ? b : a)), MB = A[best], f2 = (x) => x.toFixed(2);
const r1 = A.exact.dmg / MB.dmg, r2 = A.beat.dmg / MB.dmg, r3 = A.quarter.dmg / MB.dmg, r4 = A.half.dmg / MB.dmg;
row(`正確 ÷ 連打・刻みだけ ÷ 連打・4 分 ÷ 連打・2 分 ÷ 連打(一番強い連打 ${best.slice(1)}/秒)`, '≥ 1.5・≥ 1.3・≥ 1.3・≥ 1.0', `${f2(r1)}・${f2(r2)}・${f2(r3)}・${f2(r4)}`, r1 >= 1.5 && r2 >= 1.3 && r3 >= 1.3 && r4 >= 1.0);
const accMash = Math.max(...mk.map((k) => A[k].acc));
row('連打のアクセント取得率(8・12・15/秒)', '≤ 40 %', mk.map((k) => A[k].acc.toFixed(0) + ' %').join(' / '), accMash <= 40);
const order = [['exact', 'beat'], ['beat', 'quarter'], ['quarter', 'half'], ['half', 'bar']];
row('押す数の順(区域とカウンター・緑を除いた与ダメ、D246。差 2 % 以内は同じ、D242)', '正確 > 刻み ≒ 4 分 > 2 分 > 小節', ['exact', 'beat', 'quarter', 'half', 'bar'].map((k) => Math.round(A[k].outNC)).join(' > '), order.every(([x, y]) => A[x].outNC >= A[y].outNC * 0.98));
row('何もしない Normal・Easy(D222・D242)', `≤ 30 %(${Math.round(boss.hp * 0.3)})・≤ 36 %(${Math.round(boss.hpEasy * 0.36)})`, `${Math.round(A.idle.dmg)}(${pct(A.idle.dmg / boss.hp)})・${Math.round(A.idleEasy.dmg)}(${pct(A.idleEasy.dmg / boss.hpEasy)})`, A.idle.dmg <= boss.hp * 0.3 && A.idleEasy.dmg <= boss.hpEasy * 0.36);
const zr = (k) => A[k].zone / Math.max(1, A[k].dmg);
row('区域のダメージの割合(正確・刻み・4 分、D240・D249)', '14.5〜45 %', ['exact', 'beat', 'quarter'].map((k) => `${{ exact: '正確', beat: '刻み', quarter: '4 分' }[k]} ${pct(zr(k))}`).join('・'), ['exact', 'beat', 'quarter'].every((k) => zr(k) >= 0.145 && zr(k) <= 0.45));
console.log(`(c1 の行まで ${time()})`);

// ---------- cr-check の行:A・B メロの大成功・サビの大技の返し(σ20・seed 1〜8、いつも避ける)----------
M.reset(); const zones = (M.S?.zones || []).map((z) => ({ t0: z.startTime, t1: z.endTime, b0: z.startBeat, b1: z.endBeat }));
const inZoneT = (t) => zones.some((z) => t >= z.t0 - 0.12 && t < z.t1 - 0.12);
const bigTimes = (M.S?.counterNotes || []).filter((n) => n.counter.attacks.some((a) => a.def.shape === 'tankshadow')).map((n) => n.time);
const bigAt = (t) => bigTimes.some((x) => Math.abs(x - t) < 0.16);
const compare = (seed, sigma) => {
  const rd = M.runInputs(M.botInputs('exact', { seed, sigma }), { regen: true, dodge: true }); M.reset();
  const agg = { melo: { g: [], d: 0, b: 0 }, sabi: { g: [], big: [], d: 0, b: 0 } };
  for (const r of rd.results) if (r.counter && typeof r.counter === 'object') { const k = inSec(r.t) ? 'sabi' : 'melo'; (k === 'sabi' && bigAt(r.t) ? agg.sabi.big : agg[k].g).push(r.counter.dmg); }
  turns.forEach((tu, i) => {
    if (tu.kind !== 'player') return;
    const endT = turns[i + 1]?.time ?? chart.endTime, endB = turns[i + 1]?.beat ?? tm.timeToBeat(chart.endTime);
    const k = inSec((tu.time + endT) / 2) ? 'sabi' : 'melo';
    agg[k].b += ((endB - tu.beat) - zones.reduce((a, z) => a + Math.max(0, Math.min(endB, z.b1) - Math.max(tu.beat, z.b0)), 0)) / 4;
    agg[k].d += rd.results.filter((r) => r.t >= tu.time - 0.12 && r.t < endT - 0.12 && !inZoneT(r.t) && !(r.counter && typeof r.counter === 'object')).reduce((a, r) => a + (r.dmg || 0), 0);
  });
  return agg;
};
{
  const list = S8.map((sd) => compare(sd, 0.02));
  const bar = (k) => list.reduce((x, a) => x + a[k].d, 0) / list.reduce((x, a) => x + a[k].b, 0);
  const g = list.flatMap((a) => a.melo.g), big = list.flatMap((a) => a.sabi.big);
  const gA = avg(g, (x) => x), bigA = big.length ? avg(big, (x) => x) : 0, bm = bar('melo'), bs = bar('sabi');
  row('A・B(・C)メロの大成功 ≥ ラッシュ 1 小節の 8 割(D245)', '平均で超える', `大成功 平均 ${Math.round(gA)}・比べる値 ${Math.round(bm * 0.8)}(1 小節 ${Math.round(bm)})・超えた回数 ${g.filter((x) => x >= bm * 0.8).length} / ${g.length}`, gA >= bm * 0.8);
  row('サビの大技の返し > ラッシュ 1 小節(D136)', '平均で超える', `大技の返し 平均 ${Math.round(bigA)}・ラッシュ 1 小節 ${Math.round(bs)}(${big.length} 回)`, big.length > 0 && bigA > bs);
}

// ---------- 記録の行 ----------
const hurts = (xs) => { const c = {}; for (const x of xs) c[x.hurt] = (c[x.hurt] || 0) + 1; return Object.entries(c).map(([k, n]) => `${k} 回 × ${n}`).join('・'); };
row('初心者ボットの被弾の回数(Easy・VeryEasy、種ごと)', '記録', `${hurts(nvE)} / ${hurts(nvV)}`, null);
const mpM = Math.max(...mk.map((k) => A[k].mp));
row('最初の貯めフェーズに入る時の MP(正確・刻み・連打・何もしない。ボーナスを使う。版の管理の決め:新しい曲では記録だけ)', '記録', `${A.exactB.mp.toFixed(1)}・${A.beatB.mp.toFixed(1)}・${mpM.toFixed(1)}・${A.idle.mp.toFixed(1)}(貯めの始まり ${(M.reset(), M.S?.charges?.[0]?.startTime ?? NaN).toFixed(1)} 秒)`, null);
const kE = ex.filter((x) => x.killAt != null).map((x) => x.killAt), kN = nvE.filter((x) => x.killAt != null).map((x) => x.killAt), kV = nvV.filter((x) => x.killAt != null).map((x) => x.killAt);
const kill = (ks) => (ks.length ? `${avg(ks, (x) => x).toFixed(1)} 秒(${pct(avg(ks, (x) => x) / songEnd)})` : '倒さない');
row('倒した時刻と曲の長さの割合(正確 σ20 Normal・初心者 Easy・初心者 VeryEasy)', '記録', `${kill(kE)}・${kill(kN)}・${kill(kV)}(曲 ${songEnd.toFixed(1)} 秒)`, null);
const ngs = rows.filter((r) => r[3] === false).length;
console.log(`\nNG ${ngs} 件(${time()})`);
globalThis.__qaRestoreConsole?.(); process.exit(ngs ? 1 : 0);
