// 長押しだけの遊び方(攻撃のボタンは押さない)がどれだけ強いか(QA 追記 25、D216)
//   node tools/qa/hold-check.mjs
// こちらの番ごとに、始まりの 0.3 秒前にアビリティを押し、番の終わりの 0.05 秒前に離すだけ。正確ボット(σ20 seed 1)と比べる
import { createHarness } from './harness.mjs';
const h = await createHarness(); const M = h.M;
const rows = [];
for (const diff of ['normal', 'easy']) {
  const ex = M.runBot('exact', { seed: 1, sigma: 0.02, diff });
  M.applyDifficulty(diff); M.reset();
  const turns = M.chart.turns, end = M.S.songEnd, list = [];
  turns.forEach((tu, i) => { if (tu.kind !== 'player') return; const e = turns[i + 1]?.time ?? end; list.push({ t: Math.max(0, tu.time - 0.3), type: 'down' }, { t: e - 0.05, type: 'up' }); });
  const r = M.runInputs(list, { regen: true });
  const kinds = {}; r.results.filter((x) => x.type === 'down').forEach((x) => { kinds[x.kind] = (kinds[x.kind] || 0) + 1; });
  const big = r.results.filter((x) => x.type === 'up' && x.dmg).map((x) => `${x.t.toFixed(1)} 秒 ${x.dmg}(自動 ${x.auto ?? 0})`).join('・');
  rows.push(`| ${diff} | ${r.dmg} | ${ex.dmg} | ${(ex.dmg / r.dmg).toFixed(2)} | ${r.stats.stock.auto} / ${r.stats.stock.autoDmg} | ${JSON.stringify(kinds)} | ${big} |`);
}
globalThis.__qaRestoreConsole?.();
console.log('| 難易度 | 長押しだけ | 正確 σ20 seed 1 | 正確 ÷ 長押し | 自動で取った数 / 上乗せ | 押した時の種類 | 離した時のダメージ |\n| --- | --- | --- | --- | --- | --- | --- |');
console.log(rows.join('\n'));
process.exit(0);
