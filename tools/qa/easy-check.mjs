// 難易度「やさしい」(combat 10 章、T12)の目安を本物の main.js で測る(QA 追記 9.10)
//   node tools/qa/easy-check.mjs
import { createHarness } from './harness.mjs';
import { readFile } from 'node:fs/promises';
const h = await createHarness(); const M = h.M;
const boss = JSON.parse(await readFile(new URL('../../songs/test/attacks.json', import.meta.url), 'utf8')).boss;
const s16 = Array.from({ length: 16 }, (_, i) => i + 1), s8 = s16.slice(0, 8);
const avg = (xs, f) => xs.reduce((a, x) => a + f(x), 0) / xs.length;
const ok = (c) => (c ? 'OK' : '**NG**');
for (const diff of ['easy', 'normal']) {
  const run = (kind, opts = {}, ss = s8) => ss.map((seed) => M.runBot(kind, { seed, diff, ...opts }));
  const B = {
    exact: run('exact', { sigma: 0.02 }), beat: run('beat', { sigma: 0.02 }),
    quarter: run('quarter', {}, s16), half: run('half', {}, s16), bar: run('bar', {}, s16),
    m6: run('mash', { rate: 6 }), m8: run('mash', { rate: 8 }), m12: run('mash', { rate: 12 }), m15: run('mash', { rate: 15 }),
  };
  const A = Object.fromEntries(Object.entries(B).map(([k, xs]) => [k, { dmg: avg(xs, (x) => x.dmg), acc: avg(xs, (x) => x.accentRate), left: avg(xs, (x) => x.bossLeft), kills: xs.filter((x) => x.killAt != null).length, n: xs.length, killAt: xs.filter((x) => x.killAt != null).map((x) => x.killAt), hp: xs[0].bossHp }]));
  const best = ['m8', 'm12', 'm15'].reduce((a, b) => (A[b].dmg > A[a].dmg ? b : a));
  const MB = A[best], idle = M.idleHurt(diff);
  console.log(`\n## ${diff === 'easy' ? 'やさしい' : 'ふつう'}(ボス HP ${A.exact.hp}。4 分・2 分・小節は seed 1〜16、ほかは 1〜8。一番強い連打 ${best.slice(1)}/秒)`);
  console.log('| 比べるもの | 目安 | 結果 | 合否 |\n| --- | --- | --- | --- |');
  if (diff === 'easy') {
    console.log(`| ボス HP = 2 分 σ40 ÷ 0.6(D122) | ${boss.hpEasy} | ${Math.round(A.half.dmg / 0.6)}(2 分の与ダメ ${Math.round(A.half.dmg)}) | ${ok(Math.abs(A.half.dmg / 0.6 - boss.hpEasy) / boss.hpEasy < 0.03)} |`);
    console.log(`| 4 分ボットが倒す | 16 回の半分以上 | ${A.quarter.kills} / ${A.quarter.n}(倒した時刻 ${A.quarter.killAt.join(' ') || 'なし'} 秒)・残り平均 ${A.quarter.left.toFixed(1)}% | ${ok(A.quarter.kills >= 8)} |`);
    console.log(`| 2 分ボットのボス HP の残り | 平均 40% 以下 | ${A.half.left.toFixed(1)}%(倒す ${A.half.kills} / 16) | ${ok(A.half.left <= 40)} |`);
    console.log(`| 小節ボット(記録) | — | 残り ${A.bar.left.toFixed(1)}%(倒す ${A.bar.kills} / 16) | 記録 |`);
  }
  console.log(`| 正確 ÷ 連打 | ≥ 1.5 | ${(A.exact.dmg / MB.dmg).toFixed(2)} | ${ok(A.exact.dmg / MB.dmg >= 1.5)} |`);
  console.log(`| 4 分 ÷ 連打 | ≥ 1.3 | ${(A.quarter.dmg / MB.dmg).toFixed(2)} | ${ok(A.quarter.dmg / MB.dmg >= 1.3)} |`);
  console.log(`| 2 分 ÷ 連打 | ≥ 1.0 | ${(A.half.dmg / MB.dmg).toFixed(2)} | ${ok(A.half.dmg / MB.dmg >= 1.0)} |`);
  const accMax = Math.max(A.m8.acc, A.m12.acc, A.m15.acc);
  console.log(`| 連打のアクセント取得率(8 / 12 / 15) | ≤ ${diff === 'easy' ? 40 : 35}%(D121) | ${[A.m8, A.m12, A.m15].map((x) => x.acc.toFixed(1) + '%').join(' / ')} | ${ok(accMax <= (diff === 'easy' ? 40 : 35))} |`);
  console.log(`| 動かないボットの被弾(記録) | — | ${idle.hits} 回・HP 0 になる時刻 ${idle.zeroAt == null ? 'ならない' : idle.zeroAt + ' 秒(曲の ' + idle.zeroPct + '%)'}・曲の終わりの HP ${idle.hpEnd} | 記録 |`);
  console.log('\n| ボット | 与ダメ | ボス HP の残り | 倒した回数 | アクセント |\n| --- | --- | --- | --- | --- |');
  const nm = { exact: '正確 σ20', beat: '刻みだけ σ20', quarter: '4 分 σ40', half: '2 分 σ40', bar: '小節 σ40', m6: '連打 6/秒(参考)', m8: '連打 8/秒', m12: '連打 12/秒', m15: '連打 15/秒' };
  for (const [k, v] of Object.entries(A)) console.log(`| ${nm[k]} | ${Math.round(v.dmg)} | ${v.left.toFixed(1)}% | ${v.kills} / ${v.n} | ${v.acc.toFixed(1)}% |`);
}
globalThis.__qaRestoreConsole?.(); process.exit(0);
