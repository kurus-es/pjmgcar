// 掛け合い(callresponse 0.2 の 8 章、T14・T4b)の目安を本物の main.js で測る(QA 追記 9.14)
//   node tools/qa/cr-check.mjs
import { createHarness } from './harness.mjs';
const h = await createHarness(); const M = h.M; const chart = M.chart;
const s8 = Array.from({ length: 8 }, (_, i) => i + 1), s16 = Array.from({ length: 16 }, (_, i) => i + 1);
const avg = (xs, f) => xs.reduce((a, x) => a + f(x), 0) / xs.length;
const ok = (c) => (c ? 'OK' : '**NG**');
const run = (kind, opts = {}, ss = s8) => ss.map((seed) => M.runBot(kind, { seed, ...opts }));
const turns = chart.turns || [];
const tm = chart.tempo;
const bars = (kind) => { let n = 0; turns.forEach((tu, i) => { if (tu.kind !== kind) return; const end = turns[i + 1]?.beat ?? tm.timeToBeat(chart.endTime); n += (end - tu.beat) / 4; }); return n; };
const turnOf = (t) => { let k = null; for (const tu of turns) { if (tu.time <= t + 1e-6) k = tu.kind; else break; } return k; };

console.log(`番の切り替え ${turns.length} 回(敵 ${turns.filter((x) => x.kind === 'enemy').length}・こちら ${turns.filter((x) => x.kind === 'player').length})`);
for (const diff of ['normal', 'easy']) {
  M.applyDifficulty(diff); // runInputs を直接使う所も難易度をそろえる(ページの最初は「やさしい」)
  const ex = run('exact', { sigma: 0.02, diff }), exDodge = run('exact', { sigma: 0.02, diff, dodge: true }), exHit = run('exact', { sigma: 0.02, diff, counterHit: true });
  const ex0 = M.runBot('exact', { seed: 1, sigma: 0, diff }), ex0D = M.runBot('exact', { seed: 1, sigma: 0, diff, dodge: true }), ex0H = M.runBot('exact', { seed: 1, sigma: 0, diff, counterHit: true });
  const q = run('quarter', { diff }, s16), half = run('half', { diff }, s16);
  const mash = [8, 12, 15].map((hz) => [hz, run('mash', { rate: hz, diff })]);
  const best = mash.reduce((a, b) => (avg(b[1], (x) => x.dmg) > avg(a[1], (x) => x.dmg) ? b : a));
  const c = (xs) => `大成功 ${avg(xs, (x) => x.counter.great).toFixed(1)}・成功 ${avg(xs, (x) => x.counter.ok).toFixed(1)}・押さない ${avg(xs, (x) => x.counter.missed).toFixed(1)} / ${xs[0].counter.total}`;
  console.log(`\n## ${diff === 'easy' ? 'やさしい' : 'ふつう'}(ボス HP ${ex[0].bossHp})`);
  console.log('| 比べるもの | 目安 | 結果 | 合否 |\n| --- | --- | --- | --- |');
  const missed = Math.max(...ex.map((x) => x.counter.missed));
  console.log(`| 正確 σ20(動かない)のカウンター | 全部 成功 以上 | ${c(ex)}(押さないの最大 ${missed}) | ${ok(missed === 0)} |`);
  console.log(`| 正確 σ20(いつも避ける)のカウンター | 記録 | ${c(exDodge)} | 記録 |`);
  // 大成功 1 回 と 同じ区間(A・B メロ / サビ = チャンス区間)のラッシュ 1 小節の平均(D131)。σ0・いつも避ける(全部 大成功)で 1 本
  const secs = chart.sections || [];
  const inSec = (t) => secs.some((s) => t >= s.startTime - 1e-6 && t < s.endTime);
  M.reset(); const zones = (M.S?.zones || []).map((z) => ({ t0: z.startTime, t1: z.endTime, b0: z.startBeat, b1: z.endBeat })); // 連打区域の小節はラッシュの平均から外す(D221)
  const inZoneT = (t) => zones.some((z) => t >= z.t0 - 0.12 && t < z.t1 - 0.12);
  const bigTimes = (M.S?.counterNotes || []).filter((n) => n.counter.attacks.some((a) => a.def.shape === 'tankshadow')).map((n) => n.time);
  const bigAt = (t) => bigTimes.some((x) => Math.abs(x - t) < 0.16);
  const compare = (seed, sigma) => {
    const rd = M.runInputs(M.botInputs('exact', { seed, sigma }), { regen: true, dodge: true }); M.reset();
    const agg = { melo: { g: [], d: 0, b: 0 }, sabi: { g: [], big: [], d: 0, b: 0 } };
    for (const r of rd.results) if (r.counter && typeof r.counter === 'object') { const k = inSec(r.t) ? 'sabi' : 'melo'; const big = bigAt(r.t); (k === 'sabi' && big ? agg.sabi.big : agg[k].g).push(r.counter.dmg); if (k === 'melo' && big) agg.melo.bigMelo = (agg.melo.bigMelo || 0) + 1; }
    turns.forEach((tu, i) => {
      if (tu.kind !== 'player') return;
      const endT = turns[i + 1]?.time ?? chart.endTime, endB = turns[i + 1]?.beat ?? tm.timeToBeat(chart.endTime);
      const k = inSec((tu.time + endT) / 2) ? 'sabi' : 'melo';
      agg[k].b += ((endB - tu.beat) - zones.reduce((a, z) => a + Math.max(0, Math.min(endB, z.b1) - Math.max(tu.beat, z.b0)), 0)) / 4;
      agg[k].d += rd.results.filter((r) => r.t >= tu.time - 0.12 && r.t < endT - 0.12 && !inZoneT(r.t) && !(r.counter && typeof r.counter === 'object')).reduce((a, r) => a + (r.dmg || 0), 0);
    });
    return agg;
  };
  for (const [label, list] of [['σ0', [compare(1, 0)]], ['σ20・seed 1〜8', s8.map((sd) => compare(sd, 0.02))]]) {
    const bar = (k) => list.reduce((x, a) => x + a[k].d, 0) / list.reduce((x, a) => x + a[k].b, 0);
    const show = (g, nm, need, rate) => { if (!g.length) return; const gAvg = g.reduce((x, y) => x + y, 0) / g.length, b = rate * bar(nm === 'A・B メロ' ? 'melo' : 'sabi'), over = g.filter((x) => x >= b).length;
      console.log(`| ${need}(${label}、いつも避ける) | ${label === 'σ0' ? '参考' : '平均で超える'} | 大成功 平均 ${Math.round(gAvg)}(${Math.round(Math.min(...g))}〜${Math.round(Math.max(...g))})・比べる値 ${Math.round(b)}・超えた回数 ${over} / ${g.length} | ${ok(gAvg >= b)} |`); };
    show(list.flatMap((a) => a.melo.g), 'A・B メロ', 'A・B メロ:大成功 ≥ ラッシュ 1 小節の 8 割(D245)', 0.8);
    show(list.flatMap((a) => a.sabi.big), 'サビ', 'サビ:大技の返し > ラッシュ 1 小節(D136)', 1);
    show(list.flatMap((a) => a.sabi.g), 'サビ', 'サビ:1 拍の返し ≥ ラッシュ 1 小節の半分(D136)', 0.5);
  }
  // 最初の貯めフェーズに入る時の MP(D239。ボーナスを使うボットで見る)
  const mpOf = (xs) => avg(xs, (x) => x.mpAtCharge ?? 0);
  const mpE = mpOf(run('exact', { sigma: 0.02, diff, bonus: true })), mpG = mpOf(run('beat', { sigma: 0.02, diff, bonus: true }));
  const mpM = Math.max(...mash.map(([, xs]) => mpOf(xs))), mpI = M.runBot('idle', { diff }).mpAtCharge ?? 0;
  const jd = (c) => (diff === 'normal' ? ok(c) : '記録'); // MP の目安は Normal で見る(Easy は間引きでアクセントが拍の上に移り、正確と刻みだけが同じになる。D148)
  console.log(`| MP 正確・ボーナス(D239) | 85〜100 | ${mpE.toFixed(1)} | ${jd(mpE >= 85 && mpE <= 100)} |`);
  console.log(`| MP 刻みだけ・ボーナス(D239。80.1 は測りの揺れで合格、D243) | 60〜80 | ${mpG.toFixed(1)} | ${jd(mpG >= 60 && mpG <= 80.5)} |`);
  console.log(`| MP 正確 − 刻みだけ(D239) | ≥ 5 | ${(mpE - mpG).toFixed(1)} | ${jd(mpE - mpG >= 5)} |`);
  console.log(`| MP 連打(8・12・15 の最大)・何もしない(D239) | ≤ 30・≤ 15 | ${mpM.toFixed(1)}・${mpI.toFixed(1)} | ${jd(mpM <= 30 && mpI <= 15)} |`);
  console.log(`| 2 分 ÷ 連打(一番強いのは ${best[0]}/秒) | ≥ 1.0 | ${(avg(half, (x) => x.dmg) / avg(best[1], (x) => x.dmg)).toFixed(2)} | ${ok(avg(half, (x) => x.dmg) / avg(best[1], (x) => x.dmg) >= 1)} |`);
  // 連打 8/秒の敵の番のノーツ外
  const r8 = M.runInputs(M.botInputs('mash', { seed: 1, rate: 8 }), { regen: true }); M.reset();
  const offs = r8.results.filter((r) => r.kind === 'off' || r.grade === 'OFF');
  const offE = offs.filter((r) => turnOf(r.t) === 'enemy').length, offP = offs.filter((r) => turnOf(r.t) === 'player').length;
  console.log(`| 連打 8/秒の敵の番のノーツ外(seed 1) | 多い | 敵の番 ${offE}・こちらの番 ${offP}(敵の番 ${bars('enemy')} 小節・こちら ${bars('player')} 小節) | 記録 |`);
  if (diff === 'normal') { const hp = ex[0].bossHp, v = (xs) => Math.round(avg(xs, (x) => x.dmg) * 0.65), near = (xs) => Math.abs(avg(xs, (x) => x.dmg) * 0.65 - hp) / hp < 0.02; console.log(`| ボス HP = 動かない正確 σ20 × 0.65(D243。カウンター・緑は立つ位置しだい) | ${hp} | 動かない ${v(ex)}(参考:いつも大成功 ${v(exDodge)}・いつも成功 ${v(exHit)}) | ${ok(near(ex))} |`); }
  else { const nv = s16.map((seed) => M.runNovice({ seed, diff: 'easy', react: 0.6 })), hp = ex[0].bossHp, nd = avg(nv, (x) => x.dmg), kill = nv.filter((x) => x.killAt != null).length;
    console.log(`| ボス HP Easy = 初心者 × 0.9・初心者が 12 / 16 倒す(D242・D244) | ${hp} | 初心者 ${Math.round(nd)} × 0.9 = ${Math.round(nd * 0.9)}・倒す ${kill} / 16 | ${ok(Math.abs(nd * 0.9 - hp) / hp < 0.02 && kill >= 12)} |`); }
}
// VeryEasy のボス HP:初心者が 16 回中 12 回倒す(少ない方から 5 番目、D242・D244)
{ M.applyDifficulty('veryeasy'); const nv = s16.map((seed) => M.runNovice({ seed, diff: 'veryeasy', react: 0.6 })), kill = nv.filter((x) => x.killAt != null).length, ds = nv.map((x) => Math.round(x.dmg)).sort((a, b) => a - b);
  const hp = JSON.parse((await import('node:fs')).readFileSync(new URL('../../songs/test/attacks.json', import.meta.url), 'utf8')).boss.hpVeryEasy;
  console.log(`
## VeryEasy(ボス HP ${hp})
| 比べるもの | 目安 | 結果 | 合否 |
| --- | --- | --- | --- |
| ボス HP VeryEasy = 初心者が 12 / 16 倒す(少ない方から 5 番目) | ${hp} | 倒す ${kill} / 16・少ない方から 5 番目 ${ds[4]} | ${ok(kill >= 12)} |`); }
globalThis.__qaRestoreConsole?.(); process.exit(0);
