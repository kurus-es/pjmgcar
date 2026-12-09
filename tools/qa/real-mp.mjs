// 本物の main.js(runInputs、T1b の決まり)で、ボットの与ダメージ・最初の貯めフェーズの MP・アクセント取得率を測る(QA 追記 5)
//   node tools/qa/real-mp.mjs [--model]   … --model で仕様モデル(同じ値)と並べる
// 値は src/config.js のまま。URL の値で変えたいときは createHarness({ search }) を使う。
import { createHarness } from './harness.mjs';
import { loadSong, simulate, bots, SPEC } from './spec-model.mjs';
const h = await createHarness(); const M = h.M; const C = M.CONFIG;
const song = await loadSong('test');
const seeds = Array.from({ length: 8 }, (_, i) => i + 1);
const MASH = [6, 7, 8, 10, 12, 15];
const cases = [
  ['正確 σ0', () => bots.accurate(song, 0), [1]], ['正確 σ20', (s) => bots.accurate(song, 20, s), seeds], ['正確 σ35', (s) => bots.accurate(song, 35, s), seeds],
  ['8分だけ σ0', () => bots.gridOnly(song, 0), [1]], ['8分だけ σ20', (s) => bots.gridOnly(song, 20, s), seeds],
  ...MASH.map((hz) => [`連打 ${hz}/秒`, (s) => bots.mash(song, hz, s), seeds]), ['何もしない', () => [], [1]],
];
const P = { ...SPEC, nearestOnly: true, accentLockMs: C.accentLockMs, mergeMs: C.mergeMs, Gmax: C.grooveMax, sFull: C.grooveFull, mpBeat: C.mpPerBeat, mpBeatCap: C.mpBeatCap, mpGood: C.mpPerGood, mpAccent: C.mpPerAccent, mpOff: C.mpPerOff, mpRegen: C.mpRegenPerSec, offBeatMode: C.offBeatMode === 'A' ? 'A' : 'B' };
console.log(`config: accentLockMs ${C.accentLockMs} / mergeMs ${C.mergeMs} / G ${C.grooveMax}/${C.grooveFull} / MP 刻み ${C.mpPerBeat}・GOOD ${C.mpPerGood}・アクセント ${C.mpPerAccent}・拍外 ${C.mpPerOff}・時間 ${C.mpRegenPerSec}/秒 / 拍外モード ${C.offBeatMode}`);
console.log('\n| ボット | 与ダメ(本物) | 与ダメ(モデル) | 最初の貯めの MP(本物 / モデル) | アクセント取得率 | 拍外 | アクセント禁止で外れた | まとめた |\n| --- | --- | --- | --- | --- | --- | --- | --- |');
const res = {};
for (const [name, mk, ss] of cases) {
  const xs = ss.map((s) => { const r = M.runInputs(mk(s).filter((t) => t >= 0).map((t) => ({ t, type: 'attack' })), { regen: true }); const st = r.stats; const o = { dmg: st.dmg, mp: r.mpAtCharge ?? 0, acc: st.accentTotal ? st.accents / st.accentTotal : 0, offs: st.offs, locked: st.locked ?? 0, merged: st.merged ?? 0 }; M.reset(); return o; });
  const ms = ss.map((s) => simulate(song, mk(s), P));
  const av = (a, f) => a.reduce((x, y) => x + f(y), 0) / a.length;
  res[name] = { dmg: av(xs, (x) => x.dmg), mp: av(xs, (x) => x.mp), acc: av(xs, (x) => x.acc) };
  console.log(`| ${name} | ${Math.round(res[name].dmg)} | ${Math.round(av(ms, (x) => x.dmg))} | ${Math.round(res[name].mp)} / ${Math.round(av(ms, (x) => x.mpAtCharge[0] ?? 0))} | ${(res[name].acc * 100).toFixed(0)}% | ${Math.round(av(xs, (x) => x.offs))} | ${Math.round(av(xs, (x) => x.locked))} | ${Math.round(av(xs, (x) => x.merged))} |`);
}
const mb = MASH.map((hz) => [hz, res[`連打 ${hz}/秒`]]).reduce((a, b) => (b[1].dmg > a[1].dmg ? b : a));
console.log(`\n一番強い連打 ${mb[0]}/秒。正確σ20 ÷ それ = ${(res['正確 σ20'].dmg / mb[1].dmg).toFixed(2)}(≥1.5)、正確σ35 ÷ それ = ${(res['正確 σ35'].dmg / mb[1].dmg).toFixed(2)}、8分σ20 ÷ それ = ${(res['8分だけ σ20'].dmg / mb[1].dmg).toFixed(2)}(≥1.3)`);
globalThis.__qaRestoreConsole?.(); process.exit(0);
