// 連打ボットと正確ボットを本物の main.js で走らせて比べる。
//   node tools/qa/bots.mjs            … 既定の組み合わせ
//   node tools/qa/bots.mjs --query "?offbeat=a"   … URL パラメータを付けて動かす
//   node tools/qa/bots.mjs --json out.json
// 前提:main.js が window.__mock { S, chart, CONFIG, startGame, audio } を出していること。
import { createHarness } from './harness.mjs';
import { writeFile } from 'node:fs/promises';

const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const query = opt('--query', '');
const jsonOut = opt('--json', null);

// 再現できる乱数
import { rng } from './spec-model.mjs';
function gauss(r) { const u = Math.max(1e-9, r()), v = r(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); }

const h = await createHarness({ search: query });
const { M } = h;
const chart = M.chart;
const tempo = chart.tempo;
const endT = chart.endTime;
const accentCh = (M.CHANNELS && M.CHANNELS.accent) || '11';
const accents = chart.notes1P.filter((n) => n.ch === '11').map((n) => n.time);
const releases = chart.notes1P.filter((n) => n.ch === '12').map((n) => n.time);
const grid = [];
for (let b = 0; tempo.beatToTime(b) <= endT + 1e-6; b += 0.5) grid.push(tempo.beatToTime(b));

const ATK = ['KeyZ', 'KeyJ'];
function pressesAt(times) { return times.map((t, i) => ({ t, code: ATK[i % 2] })); }

const bots = {
  idle: () => [],
  // 4分・8分とアクセントをずれ sigma ms で押す
  accurate: (sigma = 0, seed = 1) => {
    const r = rng(seed);
    const ts = [...grid, ...accents].sort((a, b) => a - b).map((t) => t + (sigma ? gauss(r) * sigma / 1000 : 0));
    return pressesAt(ts);
  },
  // 4分・8分だけ(アクセントを狙わない)
  gridOnly: (sigma = 0, seed = 1) => { const r = rng(seed); return pressesAt(grid.map((t) => t + (sigma ? gauss(r) * sigma / 1000 : 0))); },
  // 一定間隔の連打(拍を見ない)
  mash: (hz, seed = 1) => {
    const r = rng(seed); const ts = []; const dt = 1 / hz;
    for (let t = r() * dt; t <= endT; t += dt) ts.push(t);
    return pressesAt(ts);
  },
  // 人の連打(間隔に ±15% のゆらぎ)
  mashHuman: (hz, seed = 1) => {
    const r = rng(seed); const ts = []; const dt = 1 / hz;
    for (let t = r() * dt; t <= endT; t += dt * (0.85 + 0.3 * r())) ts.push(t);
    return pressesAt(ts);
  },
};
// アビリティ:指定拍の 1 拍前に押し、指定拍で離す
function withAbility(ev) {
  const out = [...ev];
  for (const rt of releases) {
    const b = tempo.timeToBeat(rt);
    out.push({ t: tempo.beatToTime(b - 1), code: 'KeyX', type: 'keydown' });
    out.push({ t: rt, code: 'KeyX', type: 'keyup' });
  }
  return out;
}

async function play(name, events, { attacks = false, ability = false } = {}) {
  const chargeMp = [];
  let wasCharge = false;
  const r = await h.run({
    events: ability ? withAbility(events) : events,
    setup(M) {
      M.S.boss.hp = M.S.boss.maxHp = 1e9; M.S.boss.trail = 1e9; // 最後まで通して総ダメージを測る
      if (!attacks) M.S.attacks.length = 0;
    },
    onFrame(M) {
      const S = M.S; if (!S) return;
      const inChg = (S.charges || []).some((c) => S.t >= c.startTime && S.t < c.endTime);
      if (inChg && !wasCharge) chargeMp.push(Math.round(S.mp));
      wasCharge = inChg;
    },
  });
  const S = r.S;
  return { name, presses: events.length, dmg: S.stats.dmg, maxCombo: S.maxCombo, stats: { ...S.stats }, mpAtCharge: chargeMp, hp: S.player.hp, result: S.result && S.result.text };
}

const runs = [];
const add = async (...a) => { const x = await play(...a); runs.push(x); return x; };
await add('idle', bots.idle());
await add('accurate σ0', bots.accurate(0));
await add('accurate σ10', bots.accurate(10, 2));
await add('accurate σ20', bots.accurate(20, 3));
await add('accurate σ35', bots.accurate(35, 4));
await add('gridOnly σ0', bots.gridOnly(0));
for (const hz of [8, 12, 15]) for (const seed of [1, 2, 3]) await add(`mash ${hz}/s #${seed}`, bots.mash(hz, seed));
for (const hz of [12, 15]) await add(`mashHuman ${hz}/s`, bots.mashHuman(hz, 7));
await add('accurate σ0 +ability', bots.accurate(0), { ability: true });
await add('mash 12/s +ability', bots.mash(12, 1), { ability: true });

const ref = runs.find((r) => r.name === 'accurate σ0').dmg;
const pad = (s, n) => String(s).padEnd(n);
console.log(`query="${query}" 曲の長さ ${endT.toFixed(2)}s グリッド ${grid.length} アクセント ${accents.length} 指定拍 ${releases.length}`);
console.log(pad('bot', 24) + pad('押下', 6) + pad('与ダメ', 8) + pad('正確比', 8) + pad('最大コンボ', 10) + 'stats / 貯め開始時MP');
for (const r of runs) console.log(pad(r.name, 24) + pad(r.presses, 6) + pad(r.dmg, 8) + pad((r.dmg / ref).toFixed(2), 8) + pad(r.maxCombo, 10) + JSON.stringify(r.stats) + ' ' + JSON.stringify(r.mpAtCharge));
const m12 = runs.filter((r) => r.name.startsWith('mash 12/s #'));
const avg12 = m12.reduce((a, r) => a + r.dmg, 0) / m12.length;
console.log(`\n合格の目安(正確 ÷ 連打12/s ≥ 1.5): ${(ref / avg12).toFixed(2)}  → ${ref / avg12 >= 1.5 ? '合格' : '不合格'}`);
if (jsonOut) await writeFile(jsonOut, JSON.stringify({ query, runs }, null, 1));
globalThis.__qaRestoreConsole();
process.exit(0);
