// 避けるボットで本物の main.js を通し、どこで被弾するかと、譜面の決まり(R2・R3・R4)を調べる。
//   node tools/qa/dodge-bot.mjs [--react 0.25]
// ボットは毎フレーム、予兆の中に入らない一番近い点へ最高速度で動く(予兆が出てから react 秒は気付かない)。
// 位置を直接動かすので、速さはゲームと同じ playerSpeed に合わせる。
import { createHarness } from './harness.mjs';

const args = process.argv.slice(2);
const react = Number(args[args.indexOf('--react') + 1] || 0.25);
const press = args.includes('--press'); // 正確ボット(σ0)の押し方で攻撃も押す(カウンターの大成功の割合を見る)
const h = await createHarness({ search: '?diff=normal&mute=1' }); // ページの最初は「やさしい」なので、ふつうに決める
const { M } = h;
const chart = M.chart, tm = chart.tempo;

// ---------- 譜面の静的チェック ----------
const defs = await (await fetch('songs/test/attacks.json')).json();
const atks = chart.notes2P.map((n) => { const d = defs.attacks[n.obj]; const tb = n.beat - d.telegraph; return { id: n.obj, name: d.name, shape: d.shape, beat: n.beat, t: n.time, teleT: tm.beatToTime(tb), teleBeat: tb }; }).sort((a, b) => a.t - b.t);
const mOf = (beat) => { let m = 0; chart.measureStart.forEach((s, i) => { if (beat >= s - 1e-9) m = i; }); return m; };
const issues = [];
for (const a of atks) { const live = atks.filter((b) => b.teleT <= a.t && a.t < b.t); if (live.length + 1 >= 4) issues.push(`R2 同時の予兆 ${live.length + 1} 個: 小節 ${mOf(a.beat)} 拍 ${(a.beat - chart.measureStart[mOf(a.beat)]).toFixed(2)} (${a.name} 着弾時、${live.map((x) => x.name).join('・')} が予兆中)`); }
const times = [...new Set(atks.map((a) => a.t.toFixed(4)))].map(Number);
for (let i = 1; i < times.length; i++) if (times[i] - times[i - 1] < 0.4) issues.push(`R3 着弾の間 ${((times[i] - times[i - 1]) * 1000).toFixed(0)} ms: t=${times[i - 1].toFixed(2)} → ${times[i].toFixed(2)}`);
const charges = chart.longs1P;
for (const a of atks.filter((x) => x.shape === 'tankshadow')) {
  const c = charges.find((c) => a.t >= c.startTime && a.t <= c.endTime);
  if (!c) issues.push(`R4 大技 t=${a.t.toFixed(2)} が貯めフェーズの外`);
  else issues.push(`R4 大技 t=${a.t.toFixed(2)}:予兆の出始め ${a.teleBeat} 拍 / フェーズ開始 ${c.startBeat} 拍 → 動ける時間 ${(c.startTime - a.teleT).toFixed(2)} 秒(${c.startBeat - a.teleBeat} 拍)${c.startBeat - a.teleBeat < 2 ? ' ← R4 違反' : ''}`);
}
// 着弾と次の予兆の出始めが同じ時刻(同じフレーム)
const sameFrame = [];
for (const a of atks) for (const b of atks) if (a !== b && Math.abs(a.t - b.teleT) < 0.02) sameFrame.push(`${a.name} 着弾 = ${b.name} 予兆開始 (t=${a.t.toFixed(2)}, 小節 ${mOf(a.beat)})`);

// ---------- 避けるボット ----------
const AW = 800, AH = 500, R = M.CONFIG.playerRadius, SPD = M.CONFIG.playerSpeed;
const cand = []; for (let x = 20; x <= AW - 20; x += 20) for (let y = 20; y <= AH - 20; y += 20) if (Math.hypot(x - 400, y - 120) > 60 && Math.hypot(x - 400, y - 230) > 36) cand.push([x, y]); // ボスとタンクに重なる点は除く
const hits = []; let prevHurt = 0; let lastT = null;
const bi = press ? M.botInputs('exact', { seed: 1, sigma: 0 }) : [];
// 長押し(T16)は押し始めから離す拍まで Space を押し続ける。ほかは Z を 30 ms で離す
const holds = M.chart.tapNotes.filter((n) => n.hold);
const events = bi.flatMap((x) => { const hn = holds.find((n) => Math.abs(n.time - x.t) < 0.16); return hn ? [{ t: x.t, code: 'Space', type: 'keydown' }, { t: hn.hold.endTime, code: 'Space', type: 'keyup' }] : [{ t: x.t, code: 'KeyZ', type: 'keydown' }, { t: x.t + 0.03, code: 'KeyZ', type: 'keyup' }]; });
const r = await h.run({
  events,
  setup(M) { M.S.player.hp = 1e6; M.S.boss.hp = M.S.boss.maxHp = 1e9; },
  onFrame(M) {
    const S = M.S; if (!S) return; const t = S.t; const dt = lastT === null ? 0 : t - lastT; lastT = t;
    if (S.stats.hurt > prevHurt) { const a = S.attacks.filter((a) => a.done && Math.abs(a.impactTime - t) < 0.05); hits.push({ t: +t.toFixed(2), m: mOf(tm.timeToBeat(t)), by: a.map((x) => x.def.name).join('+'), pos: [Math.round(S.player.x), Math.round(S.player.y)] }); prevHurt = S.stats.hurt; }
    if (S.charges.some((c) => t >= c.startTime && t < c.endTime)) return; // 貯めフェーズ中は動けない
    const live = S.attacks.filter((a) => a.geo && !a.done && t - a.teleTime >= react);
    if (!live.length) return;
    const p = S.player;
    let best = null, bc = Infinity;
    for (const [x, y] of cand) {
      let c = Math.hypot(x - p.x, y - p.y) * 0.01;
      for (const a of live) if (M.inside(a, x, y)) {
        // 大技は貯めフェーズが始まるまでに入る必要がある
        const due = a.def.shape === 'tankshadow' ? Math.min(a.impactTime, (S.charges.find((c) => c.endTime >= a.impactTime) || { startTime: a.impactTime }).startTime) : a.impactTime;
        c += 1000 / Math.max(0.05, due - t + 0.2);
      }
      // 大技は貯めフェーズ開始までに入る必要がある
      if (c < bc) { bc = c; best = [x, y]; }
    }
    const dx = best[0] - p.x, dy = best[1] - p.y, d = Math.hypot(dx, dy), step = Math.min(d, SPD * dt);
    if (d > 0) { p.x += dx / d * step; p.y += dy / d * step; }
  },
});
console.log('## 譜面の決まり'); issues.forEach((s) => console.log('- ' + s));
console.log('## 着弾と予兆の出始めが同時'); sameFrame.forEach((s) => console.log('- ' + s));
console.log(`## 避けるボット(気付くまで ${react} 秒)被弾 ${hits.length} 回 / 攻撃 ${atks.length}`);
hits.forEach((x) => console.log(`- t=${x.t} 小節 ${x.m} ${x.by} 位置 ${x.pos}`));
if (press) { const c = r.S.stats.counter; if (press && r.S.stats.hold) console.log(`## 長押し:${JSON.stringify(r.S.stats.hold)}`);
  console.log(`## カウンター(攻撃も押す):大成功 ${c.great}・成功 ${c.ok}・押さない ${c.total - c.great - c.ok} / ${c.total}(大成功 ${(100 * c.great / c.total).toFixed(0)}%)`); }
globalThis.__qaRestoreConsole(); process.exit(0);
