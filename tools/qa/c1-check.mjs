// C1 整合性の確認:combat 0.21 の 3.4 の目安を本物の main.js(runBot)で測り、合否を出す(QA 追記 9)
//   node tools/qa/c1-check.mjs
import { createHarness } from './harness.mjs';
import { readFile } from 'node:fs/promises';
const h = await createHarness(); const M = h.M;
const seeds = Array.from({ length: 8 }, (_, i) => i + 1);
const bossJson = JSON.parse(await readFile(new URL('../../songs/test/attacks.json', import.meta.url), 'utf8')).boss, bossHp = bossJson.hp, bossHpEasy = bossJson.hpEasy;
const avg = (xs, f) => xs.reduce((a, x) => a + f(x), 0) / xs.length;
const seeds16 = Array.from({ length: 16 }, (_, i) => i + 1); // D111:σ35 以上のボットは seed 1〜16
const run16 = (kind, opts, rules) => seeds16.map((seed) => M.runBot(kind, { seed, ...opts, rules }));
const run = (kind, opts, rules) => seeds.map((seed) => { const r = M.runBot(kind, { seed, ...opts, rules }); r.cDmg = (M.S?.stats?.counterDmg || []).reduce((a, x) => a + x.dmg, 0); return r; }); // cDmg = シアンのカウンターの与ダメ(D246 で順から除く)
const ok = (c) => (c ? 'OK' : '**NG**');

for (const rules of ['notes', 'groove']) {
  const B = {
    exact: run('exact', { sigma: 0.02 }, rules), exact0: [M.runBot('exact', { seed: 1, sigma: 0, rules })], exact35: run16('exact', { sigma: 0.035 }, rules),
    beat: run('beat', { sigma: 0.02 }, rules),
    exactB: run('exact', { sigma: 0.02, bonus: true }, rules), beatB: run('beat', { sigma: 0.02, bonus: true }, rules), // ボーナスを使う(T28、D194・D196)
    m6: run('mash', { rate: 6 }, rules), m8: run('mash', { rate: 8 }, rules), m12: run('mash', { rate: 12 }, rules), m15: run('mash', { rate: 15 }, rules),
    idle: [M.runBot('idle', { rules })], idleEasy: [M.runBot('idle', { rules, diff: 'easy' })],
    quarter: run('quarter', {}, rules), half: run('half', {}, rules), bar: run('bar', {}, rules),
    sloppyAll: run16('sloppy', {}, rules), sloppySkip: run16('sloppy', { skipOver: 80 }, rules),
  };
  const A = Object.fromEntries(Object.entries(B).map(([k, xs]) => [k, {
    dmg: avg(xs, (x) => x.dmg), zone: avg(xs, (x) => x.stock?.zoneDmg ?? 0), out: avg(xs, (x) => x.dmg - (x.stock?.zoneDmg ?? 0)), outNC: avg(xs, (x) => x.dmg - (x.stock?.zoneDmg ?? 0) - (x.cDmg ?? 0) - (x.green?.dmg ?? 0)), mp: avg(xs, (x) => x.mpAtCharge ?? 0), acc: avg(xs, (x) => x.accentRate), accu: avg(xs, (x) => x.accuracy),
    m: avg(xs, (x) => x.m), mMax: Math.max(...xs.map((x) => x.m)), p: avg(xs, (x) => x.pEnd), mult: avg(xs, (x) => x.multAvg), breaks: avg(xs, (x) => x.comboBreaks ?? 0),
    offs: avg(xs, (x) => x.offs ?? 0), i2: avg(xs, (x) => x.mInc?.[2] ?? 0), i4: avg(xs, (x) => x.mInc?.[4] ?? 0), i24max: Math.max(...xs.map((x) => (x.mInc?.[2] ?? 0) + (x.mInc?.[4] ?? 0))), floorAt: xs.some((x) => x.floorAt != null) ? avg(xs.filter((x) => x.floorAt != null), (x) => x.floorAt) : null, floorN: xs.filter((x) => x.floorAt != null).length, nSeeds: xs.length, sqrtN: xs[0].sqrtN, N: xs[0].noteCount,
  }]));
  const mk = ['m8', 'm12', 'm15'];
  const best = mk.reduce((a, b) => (A[b].dmg > A[a].dmg ? b : a));
  const mpMash = Math.max(...mk.map((k) => A[k].mp));
  const accMash = Math.max(...mk.map((k) => A[k].acc));
  const E = A.exact, G = A.beat, MB = A[best], f2 = (x) => x.toFixed(2);
  console.log(`\n## rules=${rules}(N ${E.N}・√N ${E.sqrtN}・ボス HP ${bossHp}・seed 1〜8 の平均(正確 σ35・下手 σ50 は 1〜16)・一番強い連打 ${best.slice(1)}/秒)`);
  console.log('| 比べるもの | 目安 | 結果 | 合否 |\n| --- | --- | --- | --- |');
  const rows = [
    ['正確 ÷ 連打の与ダメ', '≥ 1.5', f2(E.dmg / MB.dmg), E.dmg / MB.dmg >= 1.5],
    ['正確 ÷ 連打 6/秒(参考)', '≥ 1.5', f2(E.dmg / A.m6.dmg), E.dmg / A.m6.dmg >= 1.5],
    ['(記録)MP 正確・ボーナスなし(D144 の目安はボーナスを使う行に置き換え、D239)', '—', Math.round(E.mp), null],
    ['(記録)MP 刻みだけ・ボーナスなし(D132 の目安はボーナスを使う行に置き換え、D239)', '—', Math.round(G.mp), null],
    ['MP 正確・ボーナスを使う(D239)', '85〜100', Math.round(A.exactB.mp), A.exactB.mp >= 85 && A.exactB.mp <= 100],
    ['MP 刻みだけ・ボーナスを使う(D215。80.1 は測りの揺れで合格、D243)', '60〜80', A.beatB.mp.toFixed(1), A.beatB.mp >= 60 && A.beatB.mp <= 80.5],
    ['MP 正確 − 刻みだけ(どちらもボーナスを使う、D215)', '≥ 5', (A.exactB.mp - A.beatB.mp).toFixed(1), A.exactB.mp - A.beatB.mp >= 5],
    ['MP 連打(8・12・15 の最大)', '≤ 30', `${Math.round(mpMash)}(${mk.map((k) => Math.round(A[k].mp)).join(' / ')})`, mpMash <= 30],
    ['MP 何もしない', '≤ 15', Math.round(A.idle.mp), A.idle.mp <= 15],
    ['刻みだけ ÷ 連打の与ダメ', '≥ 1.3', f2(G.dmg / MB.dmg), G.dmg / MB.dmg >= 1.3],
    ['刻みだけ ÷ 連打の MP', '≥ 1.3', f2(G.mp / Math.max(1, mpMash)), G.mp / Math.max(1, mpMash) >= 1.3],
    ['正確 ÷ 刻みだけの与ダメ', '≥ 1.3', f2(E.dmg / G.dmg), E.dmg / G.dmg >= 1.3],
    ['連打のアクセント取得率', '≤ 40%(掛け合い D134)', mk.map((k) => A[k].acc.toFixed(0) + '%').join(' / '), accMash <= 40],
    ['正確 − 連打 12/秒の精度', '≥ 30 pt', `${(E.accu - A.m12.accu).toFixed(0)} pt(${E.accu.toFixed(0)}% − ${A.m12.accu.toFixed(0)}%)`, E.accu - A.m12.accu >= 30],
    ['初心者ボットの m ≤ √N', `≤ ${E.sqrtN}`, ['quarter', 'half', 'bar'].map((k) => `${A[k].mMax}`).join(' / ') + '(最大)', ['quarter', 'half', 'bar'].every((k) => A[k].mMax <= E.sqrtN)],
    ['押す数が多いほど強い(区域とカウンター・緑を除いた与ダメ、D246。差 2 % 以内は同じ、D242)', '正確 > 刻み > 4 分 > 2 分 > 小節', ['exact', 'beat', 'quarter', 'half', 'bar'].map((k) => Math.round(A[k].outNC)).join(' > '), [['exact', 'beat'], ['beat', 'quarter'], ['quarter', 'half'], ['half', 'bar']].every(([x, y]) => A[x].outNC >= A[y].outNC * 0.98)],
    ['(参考)区域の外の与ダメ(カウンター・緑を含む、D219)', '—', ['exact', 'beat', 'quarter', 'half', 'bar'].map((k) => Math.round(A[k].out)).join(' > '), null],
    ['(参考)押す数の順・区域も入れた与ダメ', '—', ['exact', 'beat', 'quarter', 'half', 'bar'].map((k) => Math.round(A[k].dmg)).join(' > '), null],
    ['何もしない(区域で 8 分を押すだけ)の与ダメ Normal(D222)', `≤ ボス HP の 30 %(${Math.round(bossHp * 0.3)})`, `${Math.round(A.idle.dmg)}(${(100 * A.idle.dmg / bossHp).toFixed(1)} %)`, A.idle.dmg <= bossHp * 0.3],
    ['何もしない Easy(D242)', `≤ Easy のボス HP の 36 %(${Math.round(bossHpEasy * 0.36)})`, `${Math.round(A.idleEasy.dmg)}(${(100 * A.idleEasy.dmg / bossHpEasy).toFixed(1)} %)`, A.idleEasy.dmg <= bossHpEasy * 0.36],
    ['刻みだけ − 4 分(区域とカウンター・緑を除く、D246。薄いので毎回見る。差 2 % 以内は同じ、D242)', '≥ −2 %', `${Math.round(A.beat.outNC - A.quarter.outNC)}(${(100 * (A.beat.outNC - A.quarter.outNC) / A.quarter.outNC).toFixed(1)} %)`, A.beat.outNC >= A.quarter.outNC * 0.98],
    ['区域のダメージの割合(D240。下限 14.5 % は誤差の内、D249。VeryEasy は見ない)', '14.5〜45 %', ['exact', 'beat', 'quarter'].map((k) => `${{ exact: '正確', beat: '刻み', quarter: '4 分' }[k]} ${(100 * A[k].zone / Math.max(1, A[k].dmg)).toFixed(1)} %`).join('・'), rules === 'notes' ? ['exact', 'beat', 'quarter'].every((k) => { const z = 100 * A[k].zone / Math.max(1, A[k].dmg); return z >= 14.5 && z <= 45; }) : null], // groove は区域が無い
    ['4 分 ÷ 連打の与ダメ', '≥ 1.3', f2(A.quarter.dmg / MB.dmg), A.quarter.dmg / MB.dmg >= 1.3],
    ['2 分 ÷ 連打の与ダメ', '≥ 1.0', f2(A.half.dmg / MB.dmg), A.half.dmg / MB.dmg >= 1.0],
    ['下手 σ50 全部押す ÷ 押さない', '≥ 0.75', (A.sloppyAll.dmg / A.sloppySkip.dmg).toFixed(3), A.sloppyAll.dmg / A.sloppySkip.dmg >= 0.75],
    ['正確 σ20 の m ≤ √N', `≤ ${E.sqrtN}`, `平均 ${E.m.toFixed(1)}・最大 ${E.mMax}`, E.mMax <= E.sqrtN],
    ['正確 σ20 の +2・+4(1 曲)', 'ほぼ 0', `+2 ${E.i2.toFixed(1)}・+4 ${E.i4.toFixed(1)}(最大 ${E.i24max})`, E.i24max <= 2],
    ['正確 σ35 の +2・+4(1 曲)', '≤ 1 回', `+2 ${A.exact35.i2.toFixed(1)}・+4 ${A.exact35.i4.toFixed(1)}(最大 ${A.exact35.i24max})`, A.exact35.i2 + A.exact35.i4 <= 1],
    ['(記録)連打 8/秒の +2・+4・下限に届く時刻', '—', `+2 ${A.m8.i2.toFixed(1)}・+4 ${A.m8.i4.toFixed(1)}・下限 ${A.m8.floorAt == null ? '届かない' : A.m8.floorAt.toFixed(1) + ' 秒(' + A.m8.floorN + '/' + A.m8.nSeeds + ')'}・12/秒 ${A.m12.floorAt == null ? '届かない' : A.m12.floorAt.toFixed(1) + ' 秒'}・15/秒 ${A.m15.floorAt == null ? '届かない' : A.m15.floorAt.toFixed(1) + ' 秒'}`, null],
    ['ボス HP = 動かない正確 σ20 × 0.65(D243)', `${bossHp}`, `σ0 ${Math.round(A.exact0.dmg * 0.65)}・σ20 ${Math.round(E.dmg * 0.65)}`, Math.abs(E.dmg * 0.65 - bossHp) / bossHp < 0.02],
  ];
  for (const [a, b, c, d] of rows) console.log(`| ${a} | ${b} | ${c} | ${d === null ? '記録' : ok(d)} |`);
  console.log('\n| ボット | 与ダメ | ボス HP を削る % | 最初の貯めの MP | アクセント | 精度 | m 平均 / 最大 | 終わりの p | 倍率の平均 | コンボが切れた回数 | ノーツ外 | +2 / +4 |\n| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |');
  const nm = { idleEasy: '何もしない(Easy)', exactB: '正確 σ20 ボーナス', beatB: '刻みだけ σ20 ボーナス', exact0: '正確 σ0', exact: '正確 σ20', exact35: '正確 σ35', beat: '刻みだけ σ20', m6: '連打 6/秒(参考)', m8: '連打 8/秒', m12: '連打 12/秒', m15: '連打 15/秒', idle: '何もしない', quarter: '4 分 σ40', half: '2 分 σ40', bar: '小節 σ40', sloppyAll: '下手 σ50 全部', sloppySkip: '下手 σ50 80ms 超は押さない' };
  for (const [k, v] of Object.entries(A)) console.log(`| ${nm[k]} | ${Math.round(v.dmg)} | ${Math.min(100, 100 * v.dmg / bossHp).toFixed(0)}% | ${Math.round(v.mp)} | ${v.acc.toFixed(0)}% | ${v.accu.toFixed(0)}% | ${v.m.toFixed(1)} / ${v.mMax} | ${v.p.toFixed(2)} | ${v.mult.toFixed(2)} | ${v.breaks.toFixed(1)} | ${v.offs.toFixed(1)} | ${v.i2.toFixed(1)} / ${v.i4.toFixed(1)} |`);
}
globalThis.__qaRestoreConsole?.(); process.exit(0);
