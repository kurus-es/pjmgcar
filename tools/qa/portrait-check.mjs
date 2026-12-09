// スマホの縦向き(portrait 0.1 の 6 章、T24)の目安を本物の main.js で測る(QA 追記 14・15)
//   node tools/qa/portrait-check.mjs
// 配置の計算(portraitGeom)・初心者ボット(runNovice)を、カメラ固定・PC・横向きのスマホ・縦で比べる。やさしいのボス HP(D149)も
import { createHarness } from './harness.mjs';
import { readFile } from 'node:fs/promises';
const h = await createHarness(); const M = h.M;
const boss = JSON.parse(await readFile(new URL('../../songs/test/attacks.json', import.meta.url), 'utf8')).boss;
const s16 = Array.from({ length: 16 }, (_, i) => i + 1);
const avg = (xs, f) => xs.reduce((a, x) => a + f(x), 0) / xs.length;
const ok = (c) => (c ? 'OK' : '**NG**');
const P = M.PORTRAIT;

// 1. 配置(CSS px)。目安:390×844 で窓 約 400・帯 28・レーン 72・タッチ 約 260(2 章)
console.log('## 配置(portraitGeom)\n| 画面(余白 上・下) | 窓 | 窓の面積 | 映る広さ(ズーム 1) | HP/MP | レーン | タッチの帯 | 合計 = 使える高さ |\n| --- | --- | --- | --- | --- | --- | --- | --- |');
for (const [w, hh, t, b] of [[390, 844, 47, 34], [360, 780, 47, 34], [360, 780, 24, 16], [820, 1180, 47, 34], [820, 1180, 24, 20], [375, 667, 20, 0], [320, 568, 20, 0]]) {
  const G = M.portraitGeom(w, hh, { l: 0, r: 0, t, b });
  const sum = G.F.h + G.hp.h + G.lane.h + G.band.h, gap = G.hp.y - (G.F.y + G.F.h);
  console.log(`| ${w}×${hh}(${t}・${b}) | ${G.F.w}×${Math.round(G.F.h)} | ${(100 * G.F.w * G.F.h / (w * hh)).toFixed(1)}% | ${G.view.w}×${Math.round(G.view.h)}(横 ${(100 * G.view.w / 1200).toFixed(0)}%・縦 ${(100 * G.view.h / 1250).toFixed(0)}%) | ${G.hp.h} | ${G.lane.h} | ${Math.round(G.band.h)}(上 ${Math.round(G.band.y)}) | ${Math.round(sum)} = ${hh - t - b}${Math.abs(sum - (hh - t - b)) > 1 || gap < -0.5 ? ' **ずれ**' : ''} |`);
}

// 2. 初心者ボット(やさしい・ふつう、seed 1〜16)を配置ごとに
const cases = [
  ['カメラ固定', { camera: 'off' }], ['PC のカメラ', {}], ['横向きのスマホ', { mobile: true }],
  ['縦 390×844', { portrait: true }], ['縦 390×844 ボス寄せ 0.3', { portrait: true, bossK: 0.3 }],
  ['縦 360×780(47・34)', { portrait: [360, 780, 47, 34] }], ['縦 360×780(24・16)', { portrait: [360, 780, 24, 16] }],
  ['縦 820×1180(47・34)', { portrait: [820, 1180, 47, 34] }], ['縦 820×1180(24・20)', { portrait: [820, 1180, 24, 20] }],
];
const R = {};
for (const diff of ['easy', 'normal']) for (const react of [0.6, 0.25]) {
  const key = `${diff}/${react}`;
  console.log(`\n## 初心者ボット ${diff === 'easy' ? 'やさしい' : 'ふつう'}・気付くまで ${react} 秒(seed 1〜16)\n| 配置 | 被弾 平均(最大) | HP 0 | 見えない予兆 | 1 フレームの動き 最大 | ボスが外 全体 / ふだん | 与ダメ | 倒す |\n| --- | --- | --- | --- | --- | --- | --- | --- |`);
  for (const [nm, o] of cases) {
    const xs = s16.map((seed) => M.runNovice({ seed, diff, react, ...o }));
    const r = { hurt: avg(xs, (x) => x.hits.length), hurtMax: Math.max(...xs.map((x) => x.hits.length)), fail: xs.filter((x) => x.failedAt != null).length, unseen: xs.reduce((a, x) => a + x.unseen.length, 0),
      step: Math.max(...xs.map((x) => x.camMaxStepPct)), stepPx: Math.max(...xs.map((x) => x.camMaxStep)), out: avg(xs, (x) => x.bossOutPct), outN: avg(xs, (x) => x.bossOutNormalPct), dmg: avg(xs, (x) => x.dmg), kills: xs.filter((x) => x.killAt != null).length, view: `${xs[0].viewW}×${xs[0].viewH}`,
      ring: xs[0].ring ? { over: xs.reduce((a, x) => a + x.ring.over, 0), min: Math.min(...xs.map((x) => x.ring.minGapPx)), bigPct: avg(xs, (x) => x.ring.bigOverPct), bigMin: Math.min(...xs.map((x) => x.ring.bigMinGapPx ?? 1e9)) } : null };
    (R[key] ??= {})[nm] = r;
    console.log(`| ${nm}(映す ${r.view}) | ${r.hurt.toFixed(2)}(${r.hurtMax}) | ${r.fail} | ${r.unseen} | ${r.stepPx} px(${r.step}%) | ${r.out.toFixed(1)}% / ${r.outN.toFixed(1)}% | ${r.ring ? `${r.ring.over} 回(${r.ring.min} px)/ ${r.ring.bigPct.toFixed(1)}%(${r.ring.bigMin} px)` : '—'} | ${Math.round(r.dmg)} | ${r.kills} / 16 |`);
  }
}

// 3. 合否
console.log('\n## 合否(portrait 6 章)\n| 目安 | 結果 | 合否 |\n| --- | --- | --- |');
for (const key of Object.keys(R)) {
  const base = R[key]['カメラ固定'], land = R[key]['横向きのスマホ'];
  const por = Object.entries(R[key]).filter(([nm]) => nm.startsWith('縦') && !nm.includes('0.3'));
  const worst = por.reduce((a, b) => (b[1].hurt > a[1].hurt ? b : a));
  console.log(`| ${key}:被弾がカメラ固定より増えない | 固定 ${base.hurt.toFixed(2)}・縦で一番多い ${worst[0]} ${worst[1].hurt.toFixed(2)} | ${ok(por.every(([, r]) => r.hurt <= base.hurt + 1e-9))} |`);
  console.log(`| ${key}:見えない予兆 0 | ${por.map(([, r]) => r.unseen).join(' / ')} | ${ok(por.every(([, r]) => r.unseen === 0))} |`);
  console.log(`| ${key}:1 フレームの動き ≤ 窓の幅の 2% | 最大 ${Math.max(...por.map(([, r]) => r.step))}% | ${ok(por.every(([, r]) => r.step <= 2))} |`);
  console.log(`| ${key}:(記録)大きな輪が窓の下の縁で切れた回数・一番深い所(D182 で切れてよい。前の T24b の目安は廃止) | ${por.map(([n, r]) => `${n.replace('縦 ', '')} ${r.ring?.over}(${r.ring?.min} px)`).join('・')} | 記録 |`);
  const p390 = R[key]['縦 390×844'];
  console.log(`| ${key}:ボスが外(390×844)≤ 横向きのスマホ | 縦 ${p390.out.toFixed(1)}% / ${p390.outN.toFixed(1)}%・横 ${land.out.toFixed(1)}% / ${land.outN.toFixed(1)}% | ${ok(p390.out <= land.out && p390.outN <= land.outN)} |`);
}
// やさしいのボス HP = 初心者ボット(PC の配置)× 0.9(D149)
const nov = R['easy/0.6']['PC のカメラ'];
console.log(`| やさしいのボス HP = 初心者ボット × 0.9(D149) | ${boss.hpEasy}・初心者 ${Math.round(nov.dmg)} × 0.9 = ${Math.round(nov.dmg * 0.9)}・倒す ${nov.kills} / 16 | ${ok(Math.abs(nov.dmg * 0.9 - boss.hpEasy) / boss.hpEasy < 0.03)} |`);
globalThis.__qaRestoreConsole?.(); process.exit(0);
