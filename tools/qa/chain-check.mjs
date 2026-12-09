// 連打の連鎖の決まり(D109・D110・D116 など)を変えた時の確かめ:seed 1〜16 で 4 つを測る(QA 追記 9.9〜)
//   node tools/qa/chain-check.mjs
//   下手 σ50 全部押す ÷ 押さない(≥ 0.75)/ 正確 σ35 の +2・+4(1 曲 ≤ 1 回)/ 2 分 ÷ 一番強い連打(≥ 1.0)/ 連打 8・12・15/秒の与ダメと下限に届く時刻
import { createHarness } from './harness.mjs';
const h = await createHarness(); const M = h.M;
const seeds = Array.from({ length: 16 }, (_, i) => i + 1);
const run = (kind, opts = {}) => seeds.map((seed) => M.runBot(kind, { seed, ...opts }));
const avg = (xs, f) => xs.reduce((a, x) => a + f(x), 0) / xs.length;
const dmg = (xs) => avg(xs, (x) => x.dmg);
const inc = (xs, k) => avg(xs, (x) => x.mInc?.[k] ?? 0);
const ok = (c) => (c ? 'OK' : '**NG**');

const sAll = run('sloppy'), sSkip = run('sloppy', { skipOver: 80 });
const e35 = run('exact', { sigma: 0.035 }), e20 = run('exact', { sigma: 0.02 });
const half = run('half'), quarter = run('quarter');
const mash = Object.fromEntries([6, 8, 12, 15].map((hz) => [hz, run('mash', { rate: hz })]));
const best = [8, 12, 15].reduce((a, b) => (dmg(mash[b]) > dmg(mash[a]) ? b : a));
const floor = (xs) => { const f = xs.filter((x) => x.floorAt != null); return f.length ? `${avg(f, (x) => x.floorAt).toFixed(1)} 秒(${f.length}/${xs.length})` : '届かない'; };

const rS = dmg(sAll) / dmg(sSkip), r2 = dmg(half) / dmg(mash[best]);
const e35c = inc(e35, 2) + inc(e35, 4);
console.log(`seed 1〜16 の平均。ボス HP の目安 = 正確 σ20(seed 1〜8、D111)× 0.65 = ${Math.round(dmg(e20.slice(0, 8)) * 0.65)}\n`);
console.log('| 比べるもの | 目安 | 結果 | 合否 |\n| --- | --- | --- | --- |');
console.log(`| 下手 σ50 全部押す ÷ 押さない | ≥ 0.75 | ${rS.toFixed(3)}(${Math.round(dmg(sAll))} / ${Math.round(dmg(sSkip))}。seed ごと ${sAll.map((x, i) => (x.dmg / sSkip[i].dmg).toFixed(2)).join(' ')}) | ${ok(rS >= 0.75)} |`);
console.log(`| 正確 σ35 の +2・+4(1 曲) | ≤ 1 回 | +2 ${inc(e35, 2).toFixed(1)}・+4 ${inc(e35, 4).toFixed(1)}(最大 ${Math.max(...e35.map((x) => (x.mInc?.[2] ?? 0) + (x.mInc?.[4] ?? 0)))}) | ${ok(e35c <= 1)} |`);
console.log(`| 2 分 ÷ 連打(一番強いのは ${best}/秒) | ≥ 1.0 | ${r2.toFixed(2)}(${Math.round(dmg(half))} / ${Math.round(dmg(mash[best]))}) | ${ok(r2 >= 1)} |`);
console.log(`| 4 分 ÷ 連打 | ≥ 1.3 | ${(dmg(quarter) / dmg(mash[best])).toFixed(2)} | ${ok(dmg(quarter) / dmg(mash[best]) >= 1.3)} |`);
console.log(`| 正確 σ20 の +2・+4(参考) | ほぼ 0 | +2 ${inc(e20, 2).toFixed(1)}・+4 ${inc(e20, 4).toFixed(1)} | ${ok(inc(e20, 2) + inc(e20, 4) <= 1)} |`);
console.log('\n| 連打 | 与ダメ | +2 / +4 | 下限に届く時刻 | m 平均 |\n| --- | --- | --- | --- | --- |');
for (const hz of [6, 8, 12, 15]) console.log(`| ${hz}/秒${hz === 6 ? '(参考)' : ''} | ${Math.round(dmg(mash[hz]))} | ${inc(mash[hz], 2).toFixed(1)} / ${inc(mash[hz], 4).toFixed(1)} | ${floor(mash[hz])} | ${avg(mash[hz], (x) => x.m).toFixed(0)} |`);
globalThis.__qaRestoreConsole?.(); process.exit(0);
