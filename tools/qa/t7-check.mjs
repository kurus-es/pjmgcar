// T7(ノーツ外方式)の境目の確認。node tools/qa/t7-check.mjs
import { createHarness } from './harness.mjs';
const h = await createHarness(); const M = h.M;
const acc = M.chart.notes1P.filter((n) => n.ch === '11').map((n) => n.time).sort((a, b) => a - b);
const rows = []; const chk = (name, exp, act, ok) => rows.push(`| ${name} | ${exp} | ${act} | ${ok ? 'OK' : '**NG**'} |`);
// アクセント 2 つ → 窓の外で 1 回
let S = M.reset();
const r1 = M.judgeAttack(acc[0]), r2 = M.judgeAttack(acc[1]);
const before = { combo: S.combo, n: S.n, m: S.m, mult: M.mult };
const notesT = [...S.tapNotes.map((x) => x.t ?? x.time), ...acc]; let tOff = acc[1]; while (notesT.some((x) => Math.abs(x - tOff) <= 0.1)) tOff += 0.005; const r3 = M.judgeAttack(tOff);
chk('アクセント 2 → ノーツ外', 'コンボ 0・n 0・m 1', `前 コンボ ${before.combo}・n ${before.n} → 後 コンボ ${S.combo}・n ${S.n}・m ${S.m}(${r3.kind ?? r3.grade})`, S.combo === 0 && S.n === 0 && S.m === 1);
// 使用済みのアクセントをもう一度
S = M.reset(); M.judgeAttack(acc[0]); const r4 = M.judgeAttack(acc[0] + 0.02);
chk('同じアクセントを 20 ms 後にもう一度', 'ノーツ外(m 1)', `m ${S.m}`, S.m === 1);
// 猶予 √N を超えると倍率が下がる
S = M.reset(); const N = S.noteCount, g = Math.sqrt(N);
const offT = []; for (let i = 0; i < 40; i++) offT.push(acc[acc.length - 1] + 1 + i * 0.5 + 0.16);
let firstPen = null; for (const t of offT) { M.judgeAttack(t); if (firstPen === null && M.offPenalty > 0) firstPen = S.m; }
chk('罰が始まる m', `√N(${g.toFixed(1)})を超えたとき = ${Math.floor(g) + 1}`, `${firstPen}`, firstPen === Math.floor(g) + 1);
chk('m 40 の罰 p', `0.15 × √(40 − ${g.toFixed(1)}) = ${(0.15 * Math.sqrt(40 - g)).toFixed(3)}`, M.offPenalty.toFixed(3), Math.abs(M.offPenalty - 0.15 * Math.sqrt(40 - g)) < 1e-6);
// 下限
S = M.reset(); for (let i = 0; i < 3000; i++) M.judgeAttack(-0.5 + 1000 + i * 0.001);
chk('m がとても多いときの倍率', '下限 0.1', `m ${S.m}・倍率 ${M.mult.toFixed(3)}`, Math.abs(M.mult - 0.1) < 1e-9);
console.log('| 項目 | 期待 | 実際 | OK |\n| --- | --- | --- | --- |\n' + rows.join('\n'));
globalThis.__qaRestoreConsole?.(); process.exit(0);
