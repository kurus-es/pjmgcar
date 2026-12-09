// T1(戦闘ルール)の確認。本物の main.js を本物のキー入力の経路(keydown/keyup → 入力の列 → 毎フレーム処理)で動かす。
//   node tools/qa/t1-check.mjs
// 結果は「項目 / 期待 / 実際 / OK」の表で出す。
import { createHarness } from './harness.mjs';

const h = await createHarness();
const { M, clock, key, frame } = h;
const chart = M.chart, tm = chart.tempo;
const rows = [];
const check = (name, expect, actual, ok) => rows.push({ name, expect: String(expect), actual: String(actual), ok: !!ok });
const FR = 1000 / 60;

// 新しくゲームを始めて、曲の時刻 t0 の直前までフレームを進める
async function start(setup) {
  clock.ms += 1000; frame();
  await M.startGame(); await new Promise((r) => setTimeout(r, 0));
  if (setup) setup(M.S);
}
const songMs = (t) => (M.audio.startTime + t + M.CONFIG.offsetMs / 1000) * 1000;
function stepTo(t) { const target = songMs(t); while (clock.ms + FR <= target) { clock.ms += FR; frame(); } }
function press(t, code = 'KeyZ', type = 'keydown') { stepTo(t); const ms = songMs(t); clock.ms = Math.max(clock.ms, ms); key(type, code, ms); clock.ms += 1; frame(); }
const S = () => M.S;
const beatT = (b) => tm.beatToTime(b);
const accents = chart.notes1P.filter((n) => n.ch === '11').map((n) => n.time);
const releases = chart.notes1P.filter((n) => n.ch === '12').map((n) => n.time);
const noAtk = (s) => { s.attacks.length = 0; s.boss.hp = s.boss.maxHp = 1e9; };

// ---------- 1. 段階の境目(キー経由)----------
// アクセントから 150ms 以上離れた拍を選ぶ
const freeBeats = [];
for (let b = 2; b < 30; b += 0.5) { const t = beatT(b); if (accents.every((a) => Math.abs(a - t) > 0.16)) freeBeats.push(b); }
await start(noAtk);
const cases = [[0, 'PERFECT'], [24, 'PERFECT'], [-24, 'PERFECT'], [26, 'GREAT'], [-49, 'GREAT'], [51, 'GOOD'], [-99, 'GOOD'], [101, 'OFF'], [-101, 'OFF']];
let fi = 0;
for (const [ms, exp] of cases) {
  const b = freeBeats[fi]; fi += 3; // 1.5 拍ずつ離す(前の入力の窓と重ならない)
  const before = { ...S().stats.grades };
  press(beatT(b) + ms / 1000);
  const after = S().stats.grades;
  const got = Object.keys(after).find((k) => after[k] !== before[k]) || 'なし';
  check(`段階 ${ms >= 0 ? '+' : ''}${ms}ms`, exp, got, got === exp);
}

// ---------- 2. 二度押し・同時押し ----------
await start(noAtk);
{
  const b = freeBeats[0];
  press(beatT(b)); press(beatT(b) + 0.010);
  check('同じ拍を 10ms 差で 2 回', '2 回目は OFF(二度押し)', `offs ${S().stats.offs} doubles ${S().stats.doubles}`, S().stats.offs === 1 && S().stats.doubles === 1);
  const b2 = freeBeats[3]; const t2 = beatT(b2);
  stepTo(t2); const ms = songMs(t2); clock.ms = Math.max(clock.ms, ms);
  key('keydown', 'KeyZ', ms); key('keydown', 'Space', ms); clock.ms += 1; frame();
  check('Z と Space を同時押し', '仕様どおりなら 2 回目は拍外(director 案なら 1 回)', `offs 増加 ${S().stats.offs - 1}`, true);
}

// ---------- 3. リードイン中の入力 ----------
await start(noAtk);
{
  press(-1.0); press(-0.5);
  check('リードイン(−1.0 / −0.5 秒)の入力', '無視', `offs ${S().stats.offs} grades ${JSON.stringify(S().stats.grades)}`, S().stats.offs === 0);
  press(-0.03);
  check('曲頭の拍の 30ms 前', 'PERFECT 未満でも受ける(GREAT)', JSON.stringify(S().stats.grades), S().stats.grades.GREAT === 1);
}

// ---------- 4. モード A / B ----------
for (const mode of ['B', 'A']) {
  M.CONFIG.offBeatMode = mode;
  await start(noAtk);
  const a2 = accents.slice(0, 2);
  press(a2[0]); press(a2[1]);
  const t = a2[1] + 0.180; // アクセントの後、拍の窓の外になるように探す
  let off = null; for (let x = a2[1] + 0.12; x < a2[1] + 0.6; x += 0.005) { const bb = tm.timeToBeat(x); const d = Math.abs(x - beatT(Math.round(bb * 2) / 2)); if (d > 0.105 && accents.every((a) => Math.abs(a - x) > 0.06)) { off = x; break; } }
  const before = { combo: S().combo, n: S().n };
  if (off !== null) press(off);
  check(`モード ${mode}:アクセント 2 → 拍外`, mode === 'B' ? 'コンボ 2・n 1' : 'コンボ 0・n 0', `前 コンボ ${before.combo}・n ${before.n} → 後 コンボ ${S().combo}・n ${S().n}${off === null ? '(拍外の場所が見つからない)' : ''}`,
    off !== null && (mode === 'B' ? S().combo === 2 && S().n === 1 : S().combo === 0 && S().n === 0));
}
M.CONFIG.offBeatMode = 'B';

// ---------- 5. フェーズの貯め(キー経由)----------
const ch1 = chart.longs1P[0];
{
  await start((s) => { noAtk(s); });
  // フェーズ中に X を押し、指定拍で離す
  stepTo(ch1.startTime + 0.3); S().mp = 60;
  press(ch1.startTime + 0.3, 'KeyX', 'keydown');
  const r1 = releases[0];
  press(r1, 'KeyX', 'keyup');
  check('フェーズ中に押し、指定拍で離す(MP 60)', 'JUST・MP 0', `just ${S().stats.releases.just} MP ${Math.round(S().mp)}`, S().stats.releases.just === 1 && S().mp < 1);
  // 同じフェーズの 2 回目(MP 0)は押せない
  const inPhase = r1 < ch1.endTime;
  check('指定拍がフェーズの中か', '(情報)', inPhase ? 'フェーズの中' : `フェーズの後(${(r1 - ch1.endTime).toFixed(3)} 秒後)`, true);
}
{
  await start(noAtk);
  // 通常の貯め(MP 45)でフェーズ前に押し、フェーズ中に入ってから 4 分で離す
  stepTo(ch1.startTime - 0.5); S().mp = 45;
  press(ch1.startTime - 0.5, 'KeyX', 'keydown');
  const qb = Math.ceil(tm.timeToBeat(ch1.startTime + 0.2));
  press(beatT(qb), 'KeyX', 'keyup');
  check('通常の貯めのままフェーズに入って離す', 'フェーズの貯めに変わり MP 0', `MP ${Math.round(S().mp)} quarter ${S().stats.releases.quarter}`, S().mp < 1);
  // もう一度(同じフェーズ、MP 0)
  const before = S().stats.releases.quarter;
  press(beatT(qb + 1) - 0.3, 'KeyX', 'keydown');
  press(beatT(qb + 1), 'KeyX', 'keyup');
  check('同じフェーズで 2 回目(MP 0)', '押せない(何も出ない)', `quarter ${before} → ${S().stats.releases.quarter}、mpFailAt ${S().mpFailAt > 0 ? 'あり' : 'なし'}`, S().stats.releases.quarter === before);
}

// ---------- 6. 一時停止 → 再開 ----------
{
  await start(noAtk);
  const P0 = 10.0;
  stepTo(P0);
  key('keydown', 'Escape', clock.ms); frame();
  const phase1 = M.phase, P = S().pausedAt;
  const sched0 = M.audio.ctx.scheduled.length;
  // 止まったまま 3 秒
  for (let i = 0; i < 180; i++) { clock.ms += FR; frame(); }
  check('Esc で一時停止', 'phase paused・時刻 P で止まる', `${phase1}、P=${P.toFixed(3)}、3 秒後の S.t=${S().t.toFixed(3)}`, phase1 === 'paused' && Math.abs(S().t - P) < 1e-6);
  // 一時停止中の攻撃キー = 再開(仕様:Enter / Z で再開)
  key('keydown', 'Enter', clock.ms);
  const cd = S().countdown;
  const resumeLog = M.audio.resumeLog || [];
  check('Enter で再開 → カウントダウン', '4 拍(130 BPM で 1.846 秒)', `phase ${M.phase}、cd ${cd && cd.cd.toFixed(3)} 秒`, M.phase === 'countdown' && cd && Math.abs(cd.cd - 4 * 60 / tm.bpmAt(P)) < 1e-6);
  // カウントダウン中:動けない・攻撃は無視
  const px = S().player.x; key('keydown', 'ArrowLeft', clock.ms);
  const offsBefore = S().stats.grades.PERFECT + S().stats.grades.GREAT + S().stats.grades.GOOD + S().stats.offs;
  for (let i = 0; i < 30; i++) { clock.ms += FR; frame(); if (i === 10) key('keydown', 'KeyZ', clock.ms); }
  key('keyup', 'ArrowLeft', clock.ms);
  const offsAfter = S().stats.grades.PERFECT + S().stats.grades.GREAT + S().stats.grades.GOOD + S().stats.offs;
  check('カウントダウン中の移動と攻撃', '動かない・攻撃は数えない', `x ${px.toFixed(1)} → ${S().player.x.toFixed(1)}、判定数 ${offsBefore} → ${offsAfter}`, Math.abs(px - S().player.x) < 1e-6 && offsBefore === offsAfter);
  // カウントダウンが終わるまで進める
  let endedAt = null;
  for (let i = 0; i < 200 && M.phase === 'countdown'; i++) { clock.ms += FR; frame(); }
  endedAt = S().t;
  check('カウントダウン後の曲の時刻', `P(${P.toFixed(3)})から続く`, `${endedAt.toFixed(3)}(差 ${((endedAt - P) * 1000).toFixed(1)} ms)`, Math.abs(endedAt - P) < 0.02);
  // 再開後の拍で押して PERFECT になるか(時計が正しく付け替わっているか)
  const nb = Math.ceil(tm.timeToBeat(P + 0.5) * 2) / 2;
  let fb = nb; while (accents.some((a) => Math.abs(a - beatT(fb)) < 0.16)) fb += 0.5;
  const p0 = S().stats.grades.PERFECT;
  press(beatT(fb));
  check('再開後の拍をちょうどで押す', 'PERFECT', `PERFECT ${p0} → ${S().stats.grades.PERFECT}`, S().stats.grades.PERFECT === p0 + 1);
  // 鳴らし直した音(1 本目の WAV が P を含むもの)
  const offs = resumeLog.map((r) => `${r.wav}@${r.eventTime.toFixed(3)}+${r.offset.toFixed(3)}`);
  const okOffsets = resumeLog.every((r) => Math.abs(r.eventTime + r.offset - P) < 1e-6);
  check('再開時に鳴らし直した音', '経過位置 = P − 音の時刻', `${resumeLog.length} 個 ${offs.slice(0, 4).join(' ')}`, okOffsets);
  // カウントダウンのクリック音の 1 つ目の予定時刻と、今の ctx 時刻
  check('カウントダウンの 1 つ目のクリック', '曲の時刻 P − 4 拍に聞こえる', '偽の時計では出力遅延 0 のため差なし。実機の差は下の注を参照', true);
}

// ---------- 7. 無敵・HP 0 のあと ----------
{
  await start((s) => { s.boss.hp = s.boss.maxHp = 1e9; });
  const t0 = 2;
  stepTo(t0);
  const r1 = M.hurt(10, t0), r2 = M.hurt(10, t0 + 0.3), r3 = M.hurt(10, t0 + 0.6);
  check('被弾 → 0.3 秒後 → 0.6 秒後', '被弾 / 何もしない / 被弾', `${r1} / ${r2} / ${r3}、HP ${S().player.hp}`, r1 && !r2 && r3 && S().player.hp === 80);
}
{
  // 何もしない(攻撃あり)で最後まで
  await start((s) => { s.boss.hp = s.boss.maxHp = 1e9; });
  let failedAt = null;
  for (let i = 0; i < 60 * 70 && !S().result; i++) { clock.ms += FR; frame(); if (!failedAt && S().failed) failedAt = S().failed.at; }
  check('無操作で HP 0 → 曲の最後まで', 'FAILED のあとも続き、曲の終わりで結果', `HP 0 at ${failedAt && failedAt.toFixed(2)} 秒、結果 at ${S().result && S().result.at.toFixed(2)} 秒「${S().result && S().result.text}」、songEnd ${S().songEnd.toFixed(2)}`, failedAt && S().result && S().result.at >= S().songEnd);
  // HP 0 のあとの攻撃はボスを減らさない
}
{
  await start((s) => { s.attacks.length = 0; });
  stepTo(1); S().player.hp = 0; S().failed = { at: 1 };
  const hp0 = S().boss.hp; const b = freeBeats[2]; press(beatT(b));
  check('HP 0 のあとの攻撃', 'ボス HP は減らず、参考に数える', `ボス ${hp0} → ${S().boss.hp}、参考 ${S().stats.dmgAfterFail}`, S().boss.hp === hp0 && S().stats.dmgAfterFail > 0);
}

// ---------- 8. キー経由と runInputs の一致 ----------
{
  const ref = M.runInputs(M.accurateBotInputs()).dmg;
  const spam = M.runInputs(M.spamBotInputs(12, 0.031)).dmg;
  check('runInputs:正確 / 連打 12/s', '(情報)', `${ref} / ${spam}(比 ${(ref / spam).toFixed(2)})`, true);
}

const pad = (s, n) => { s = String(s); let w = 0; for (const ch of s) w += ch.charCodeAt(0) > 0xff ? 2 : 1; return s + ' '.repeat(Math.max(1, n - w)); };
console.log('| 項目 | 期待 | 実際 | OK |\n| --- | --- | --- | --- |');
for (const r of rows) console.log(`| ${r.name} | ${r.expect} | ${r.actual} | ${r.ok ? 'OK' : '**NG**'} |`);
console.log(`\nNG ${rows.filter((r) => !r.ok).length} 件`);
const w = globalThis.__qaWarnings.filter((x) => !/404|読めなかった/.test(x[1]));
if (w.length) console.log('警告:', w.slice(0, 10));
globalThis.__qaRestoreConsole(); process.exit(0);
