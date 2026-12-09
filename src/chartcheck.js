// 譜面チェック(docs/spec/chart.md 3〜5 章)。
// normalizeSongJson(json) … attacks.json を読みそろえる(キーを大文字、aim の既定、壊れた攻撃を除く)
// checkChart(chart, json, opts) … { errors, warnings, attacks, grid } を返す。
//   errors   = 開始できない問題。warnings = そのまま遊べる問題(level 'warn')とお知らせ(level 'info')
//   各項目 { code, measure, beat, where, msg }。measure / beat は分かるときだけ
// opts: { missingWavs: [ファイル名], leadIn: 秒, endTime: 曲の終わり(秒、grid の刻みノートの範囲) }
// ノーツの一覧と N もここで作る(buildNotes。chart.tapNotes / notes / noteCount)
import { BEAT_EPS } from './bms.js';

export const POS = { boss: [600, 160], tank: [600, 360] }; // フィールド内の座標(main.js と同じ。フィールド 1200×1250、camera 1 章、D156)
export const FIELD = { w: 1200, h: 1250 };
// 固定の形の中か(R1 の逃げる距離の計算用。player を狙う形は使わない)
function insideFixed(d, x, y) {
  const P = (v) => (Array.isArray(v) ? { x: v[0], y: v[1] } : { x: POS[v][0], y: POS[v][1] });
  switch (d.shape) {
    case 'rect': { const [rx, ry, rw, rh] = d.rect; return x >= rx && x <= rx + rw && y >= ry && y <= ry + rh; }
    case 'cross': { const c = P(d.at), w = d.width / 2, L = d.length ?? 1000, dx = Math.abs(x - c.x), dy = Math.abs(y - c.y); return (dy <= w && dx <= L) || (dx <= w && dy <= L); }
    case 'circle': { const c = P(d.at); return Math.hypot(x - c.x, y - c.y) <= d.radius; }
    case 'safezone': return !d.safe.some(([cx, cy, r]) => Math.hypot(x - cx, y - cy) <= r);
    case 'seq': return d.parts.some((pt) => insideFixed(pt, x, y)); // 部分を全部合わせた範囲(追い立て)
    case 'line': { const o = P(d.from), ang = (typeof d.angleDeg === 'number' ? d.angleDeg : 90) * Math.PI / 180, ux = Math.cos(ang), uy = Math.sin(ang), vx = x - o.x, vy = y - o.y; const al = vx * ux + vy * uy, pe = Math.abs(vx * uy - vy * ux); return al >= 0 && al <= d.length && pe <= d.width / 2; }
  }
  return false;
}
// 逃げる距離(フィールドの中で、範囲の中の一番深い点から範囲の外まで。10 px の格子の距離変換、D157)
const escCache = new Map();
function escapeDistance(d) {
  const key = JSON.stringify(d);
  if (escCache.has(key)) return escCache.get(key);
  const st = 10, nx = Math.floor(FIELD.w / st) + 1, ny = Math.floor(FIELD.h / st) + 1, INF = 1e9;
  const dist = new Float64Array(nx * ny);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) dist[j * nx + i] = insideFixed(d, i * st, j * st) ? INF : 0;
  const a = st, b = st * Math.SQRT2; // 2 回なめる距離変換(近似)
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const k = j * nx + i; if (!dist[k]) continue; let v = dist[k]; if (i > 0) v = Math.min(v, dist[k - 1] + a); if (j > 0) { v = Math.min(v, dist[k - nx] + a); if (i > 0) v = Math.min(v, dist[k - nx - 1] + b); if (i < nx - 1) v = Math.min(v, dist[k - nx + 1] + b); } dist[k] = v; }
  for (let j = ny - 1; j >= 0; j--) for (let i = nx - 1; i >= 0; i--) { const k = j * nx + i; if (!dist[k]) continue; let v = dist[k]; if (i < nx - 1) v = Math.min(v, dist[k + 1] + a); if (j < ny - 1) { v = Math.min(v, dist[k + nx] + a); if (i < nx - 1) v = Math.min(v, dist[k + nx + 1] + b); if (i > 0) v = Math.min(v, dist[k + nx - 1] + b); } dist[k] = v; }
  let m = 0; for (const v of dist) if (v < INF && v > m) m = v;
  escCache.set(key, m);
  return m;
}

const SHAPES = {
  cross: ['at', 'width'], // 十字(縦と横の帯)。length は既定 1000(D151)
  safezone: ['safe'], // 安全な円 [x, y, 半径] の外が全部当たる(大移動の攻撃、D160)
  seq: ['parts'], // 順番に爆発する床(D151)
  circle: ['at', 'radius'],
  donut: ['at', 'inner', 'outer'],
  line: ['from', 'width', 'length'],
  fan: ['from', 'angle', 'radius'],
  rect: ['rect'],
  tankshadow: ['length', 'width'],
};
const GRIDS = { '4-8': 0.5, '2-4': 1 };
const NOTE_SOURCES = ['auto', 'grid', 'chart'];

// 決まり(R1〜R11)の数値。仮の値は spec に合わせる
export const RULES = {
  maxPlayerTurnImpacts: 1, // R16 こちらの番の中の着弾(仮、callresponse 4 章)
  holdMinBeats: 1, holdMaxBeats: 2, // R15 長押しの長さ(拍、仮)
  decoMax: 3, accentMaxTurn: 2, accentMaxChance: 4, // R18(仮、D139)
  minTelegraph: 2, // R1(拍)
  teleBaseSec: 0.5, // R1:予兆の秒の下限 = teleBaseSec + 逃げる距離 ÷ escapeSpeed
  escapeSpeed: 230, // R1(px/s、プレイヤーの速さ)
  otherEscapeSec: 0.7, // R1:circle・line・donut 以外の形の「逃げる距離」の秒
  heavyDamage: 20, // R1:damage がこれ以上なら
  heavyMinSec: 0.9, // R1:さらに 0.9 秒以上
  maxConcurrent: 3, // R2
  minImpactGap: 0.4, // R3(秒)
  shadowLead: 2, // R4(拍)
  shadowLeadSec: 3.0, // R4:下限(D152)。実際は 0.6 秒 + フィールドで一番遠い所から安全帯まで ÷ 230(D157)
  shadowNoticeSec: 0.6,
  shadowClearBeats: 2, // R4:フェーズ開始の前 2 拍にはほかの着弾を置かない(D152)
  bigMovePx: 400, bigMin: 0.05, bigMax: 0.15, bigMinPlaces: 20, // R21:逃げる距離が 400 px を超える = 大移動。着弾の 5〜15 %(D160)
  aimMaxRatio: 0.15, aimMaxPerTurn: 1, // R19:狙う攻撃は曲全体の 15 % まで・1 つの番に 1 つまで(Q28 ③、D151)
  accentGap: 0.050, // R5(秒)= アクセントの窓
  releaseGap: 1, // R7(拍)
  releaseGapSec: 0.28, // R7(秒)= リリースの窓 ±140 ms が重ならない間
  fastBpm: 150, // R11
};

const isPos = (v) => v === 'player' || v === 'boss' || v === 'tank' || (Array.isArray(v) && v.length === 2 && v.every((x) => typeof x === 'number'));
// 固定の点なら座標、プレイヤーなら 'player'
const fixedPoint = (v) => (v === 'player' ? 'player' : Array.isArray(v) ? v : POS[v]);
function samePoint(a, b) {
  const pa = fixedPoint(a), pb = fixedPoint(b);
  if (pa === 'player' || pb === 'player') return pa === pb;
  return pa[0] === pb[0] && pa[1] === pb[1];
}

export function normalizeSongJson(json) {
  const warnings = [];
  const w = (code, msg) => warnings.push({ code, level: 'warn', msg });
  const attacks = {};
  // ボスを倒した後の姿(chart 3 章、D175)。表に無い値は broken として扱う
  const bl = json?.boss?.breakLook;
  if (bl != null && !['broken', 'rage', 'shadow'].includes(bl)) w('breakLook', `boss.breakLook「${bl}」は知らない値。broken(壊れた姿)として扱う(broken / rage / shadow)`);
  // 前のフィールド(800×500)で書いた曲は song.fieldScale(既定 1.0)で座標を広げる(camera 1 章)
  // fieldScale は 1 つの数(縦横同じ)か [横, 縦](前の 800×500 の曲は [1.5, 2.5]、D156)
  const fsRaw = json?.song?.fieldScale, fsx = Array.isArray(fsRaw) ? Number(fsRaw[0]) || 1 : Number(fsRaw) || 1, fsy = Array.isArray(fsRaw) ? Number(fsRaw[1]) || 1 : fsx;
  const fs = fsx !== 1 || fsy !== 1 ? 2 : 1; // 2 = 広げる
  const sp = (v) => (Array.isArray(v) && v.length === 2 && v.every((x) => typeof x === 'number') ? [v[0] * fsx, v[1] * fsy] : v);
  const scaleDef = (d) => { const q = { ...d }; for (const k of ['at', 'from', 'aim']) if (q[k] !== undefined) q[k] = sp(q[k]); if (Array.isArray(q.rect)) q.rect = [q.rect[0] * fsx, q.rect[1] * fsy, q.rect[2] * fsx, q.rect[3] * fsy]; if (Array.isArray(q.parts)) q.parts = q.parts.map(scaleDef); return q; };
  for (const [rawKey, def00] of Object.entries(json?.attacks || {})) {
    const def0 = fs !== 1 ? scaleDef(def00) : def00;
    const key = rawKey.toUpperCase();
    const where = `attacks["${rawKey}"]`;
    if (!/^[0-9A-Z]{2}$/.test(key)) { w('atkKey', `${where}:キーは 2 文字(01〜ZZ)にする。この攻撃は無視`); continue; }
    if (attacks[key]) { w('atkKey', `${where}:大文字にそろえると "${key}" が重なる。後の方を無視`); continue; }
    const def = { ...def0 };
    const need = SHAPES[def.shape];
    if (!need) { w('atkShape', `${where}:知らない shape「${def.shape}」。この攻撃は無視`); continue; }
    const missing = [...need, 'telegraph', 'damage'].filter((k) => def[k] === undefined || def[k] === null);
    if (missing.length) { w('atkMissing', `${where}(${def.shape}):${missing.join('・')} が無い。この攻撃は無視`); continue; }
    const badPos = ['at', 'from', 'aim'].filter((k) => def[k] !== undefined && !isPos(def[k]));
    if (badPos.length) { w('atkMissing', `${where}:${badPos.join('・')} の位置が読めない。この攻撃は無視`); continue; }
    if (def.shape === 'rect' && !(Array.isArray(def.rect) && def.rect.length === 4)) { w('atkMissing', `${where}:rect は [x, y, w, h]。この攻撃は無視`); continue; }
    if (def.shape === 'cross') def.length ??= 1000;
    if (def.shape === 'safezone') {
      const ok = Array.isArray(def.safe) && def.safe.length >= 1 && def.safe.length <= 2 && def.safe.every((c) => Array.isArray(c) && c.length === 3 && c.every((v) => typeof v === 'number'));
      if (!ok) { w('atkMissing', `${where}(safezone):safe は [x, y, 半径] を 1〜2 個。この攻撃は無視`); continue; }
      if (fs !== 1) def.safe = def.safe.map(([x, y, r]) => [x * fsx, y * fsy, r]);
    }
    if (def.shape === 'seq') {
      // 部分は circle / rect / line を固定の位置で。damage が無い部分は seq の damage
      def.stepBeats ??= 1;
      const parts = Array.isArray(def.parts) ? def.parts : [];
      const ok = parts.length > 0 && parts.every((pt) => ['circle', 'rect', 'line'].includes(pt?.shape)
        && SHAPES[pt.shape].every((k) => pt[k] !== undefined) && (pt.shape !== 'rect' || (Array.isArray(pt.rect) && pt.rect.length === 4))
        && ['at', 'from', 'aim'].every((k) => pt[k] === undefined || (isPos(pt[k]) && pt[k] !== 'player')));
      if (!ok) { w('atkMissing', `${where}(seq):parts は circle / rect / line を固定の位置(player は使えない)で並べる。この攻撃は無視`); continue; }
      def.parts = parts.map((pt) => { const q = { ...pt, damage: pt.damage ?? def.damage }; if (q.shape === 'line' && typeof q.angleDeg !== 'number' && q.aim === undefined) q.angleDeg = 90; return q; });
    }
    if (def.shape === 'line' || def.shape === 'fan') {
      if (def.aim === undefined) def.aim = 'player';
      if (typeof def.angleDeg !== 'number' && samePoint(def.from, def.aim)) {
        w('atkSamePoint', `${where}:from と aim が同じ点なので向きが決まらない。下向き(90 度)で出す`);
        def.angleDeg = 90;
      }
    }
    // 逃げる距離(R1)と大移動(R21)。seq は部分を全部合わせた範囲。固定の形だけ(player を狙う形は含めない)
    if (['safezone', 'seq', 'rect', 'cross'].includes(def.shape)) { def.escapePx = escapeDistance(def); def.bigMove = def.escapePx > RULES.bigMovePx; }
    attacks[key] = def;
  }
  let grid = json?.song?.grid ?? '4-8';
  if (!GRIDS[grid]) { w('grid', `song.grid「${grid}」は "4-8" か "2-4"。"4-8" として扱う`); grid = '4-8'; }
  let notes = json?.song?.notes ?? 'auto';
  if (!NOTE_SOURCES.includes(notes)) { w('songNotes', `song.notes「${notes}」は "auto" / "grid" / "chart"。"auto" として扱う`); notes = 'auto'; }
  return { attacks, grid, gridStep: GRIDS[grid], notes, warnings };
}

// ノーツの一覧と N(combat 3.3、D91・D94)。判定・画面・ボットは全部これを使う
//  刻みノートの出どころ:song.notes = "chart" → ch13 / "grid" → grid の拍 / "auto" → ch13 があれば ch13、無ければ grid
//  grid の拍は拍 0 から曲の終わり(opts.endTime、無ければ最後のノート)まで。アクセントと同じ時刻の刻みノートは除く(D90)
//  chart.tapNotes(刻みノート { beat, time })、chart.notes({ type: 'accent' | 'tap', beat, time })、chart.noteCount = N、chart.tapSource = 'ch13' | 'grid'
// ボーナスノーツ(callresponse 4 章・chart 2 章、D189):こちらの番ごとに 1 つ。ch62(#LNTYPE 1。2P 側の LN の 2 番目)。
// 番に ch62 が無ければ、番の最後の小節の 1 拍目で押し 3 拍目で離す(その小節が番の始まり = シアンのカウンターの拍なら 2 → 4 拍目)
// 自動で作った時は、押し始めの 150 ms 前から ◎ まで(両端を含む)の刻みノート・アクセントを消す(D195。書いた時は消さず、R23 で知らせる)
export const BONUS_CLEAR_BEFORE = 0.150;
//  自動の置き場所に着弾(シアンのカウンターなど)が入る時は、2 → 4 拍目にずらす。どちらにも入る時は 1 → 3 拍目のまま(T28 の実装で決めた。spec-writer に報告)
export function buildBonus(chart, atkDefs = {}) {
  const tm = chart.tempo, ms = chart.measureStart, turns = chart.turns || [], E = BEAT_EPS;
  const impacts = [];
  for (const n of chart.notes2P || []) { const d = atkDefs[String(n.obj).toUpperCase()]; if (d?.shape === 'seq') d.parts.forEach((_, i) => impacts.push(n.beat + i * d.stepBeats)); else impacts.push(n.beat); }
  const hasImpact = (a, b) => impacts.some((x) => x >= a - E && x <= b + E);
  const written = (chart.longs2P || []).filter((l) => l.lane === 2);
  const slots = [];
  turns.forEach((tu, i) => {
    if (tu.kind !== 'player') return;
    const end = turns[i + 1]?.beat ?? chart.endBeat;
    const w = written.filter((l) => l.startBeat >= tu.beat - E && l.startBeat < end - E);
    if (w.length) { for (const l of w) slots.push({ startBeat: l.startBeat, endBeat: l.endBeat, startTime: l.startTime, endTime: l.endTime, obj: l.obj, auto: false, turnBeat: tu.beat }); return; }
    let last = -1;
    for (let m = 0; m < ms.length - 1; m++) if (ms[m] >= tu.beat - E && ms[m] < end - E) last = m;
    if (last < 0) return;
    // 連打区域の小節には置かず、その前の小節に(D211)。前の小節も区域か、番の外なら置かない
    const zoneIn = (m) => (chart.zones || []).some((z) => z.startBeat < ms[m + 1] - E && z.endBeat > ms[m] + E);
    if (zoneIn(last)) { last--; if (last < 0 || ms[last] < tu.beat - E || zoneIn(last)) return; }
    const first = Math.abs(ms[last] - tu.beat) < E;
    let sb = ms[last] + (first ? 1 : 0), eb = ms[last] + (first ? 3 : 2), moved = false;
    if (!first && hasImpact(sb, eb) && !hasImpact(ms[last] + 1, ms[last] + 3)) { sb = ms[last] + 1; eb = ms[last] + 3; moved = true; }
    if (eb > end + E || eb > ms[last + 1] + E) return; // 番・小節に収まらない
    slots.push({ startBeat: sb, endBeat: eb, startTime: tm.beatToTime(sb), endTime: tm.beatToTime(eb), obj: '01', auto: true, turnBeat: tu.beat, moved, impactInside: hasImpact(sb, eb) });
  });
  chart.bonusSlots = slots;
  return slots;
}

// Normal のノーツを減らす(stock.md 6 章、D209)。こちらの番(番の無い曲も)だけ。拍の頭は触らない
//  8 分の裏:1 小節に 2 つまで(1.5 拍目・3.5 拍目を先に、次は早い順)。飾り(8 分の格子に乗らない 16 分・3 連符):2 小節に 1 か所(小節ごとにまとめて残す)まで
export function reduceNormal(chart, taps) {
  const ms = chart.measureStart, E = BEAT_EPS;
  const mOf = (b) => { let m = 0; for (let i = 0; i < ms.length - 1; i++) if (ms[i] <= b + E) m = i; return m; };
  const turnOf = (b) => { let k = null; for (const tu of chart.turns || []) { if (tu.beat <= b + E) k = tu.kind; else break; } return k; };
  const inBar = (b) => b - ms[mOf(b)], isInt = (x) => Math.abs(x - Math.round(x)) < E;
  const drop = new Set(), byM = new Map();
  for (const x of taps) {
    if (turnOf(x.beat) === 'enemy' || x.hold) continue;
    const ib = inBar(x.beat);
    if (isInt(ib)) continue;
    const m = mOf(x.beat); if (!byM.has(m)) byM.set(m, { offs: [], orn: [] });
    (isInt(ib * 2) ? byM.get(m).offs : byM.get(m).orn).push(x);
  }
  const pri = (x) => { const ib = inBar(x.beat); return Math.abs(ib - 1.5) < E || Math.abs(ib - 3.5) < E ? 0 : 1; };
  let lastOrn = -99;
  for (const m of [...byM.keys()].sort((a, b) => a - b)) {
    const { offs, orn } = byM.get(m);
    offs.sort((a, b) => pri(a) - pri(b) || a.beat - b.beat).slice(2).forEach((x) => drop.add(x));
    if (orn.length) { if (m - lastOrn >= 2) lastOrn = m; else orn.forEach((x) => drop.add(x)); }
  }
  return taps.filter((x) => !drop.has(x));
}

export function buildNotes(chart, json, opts = {}) {
  const { gridStep, notes: mode } = normalizeSongJson(json);
  const tm = chart.tempo;
  // ボーナスノーツの置き場所。自動で作った所の刻みノート(ch13)・アクセント(ch11)を消す(D189)
  // 連打区域(D208。ボーナスの置き場所が区域を避けるので先に作る、D211):チャンス区間に ch33 が 1 つも無ければ、チャンス区間の最後の 1 小節を区域に(R24)
  chart.zones = (chart.zones || []).filter((z) => !z.auto);
  for (const sec of chart.sections || []) {
    if (chart.zones.some((z) => z.startBeat < sec.endBeat - BEAT_EPS && z.endBeat > sec.startBeat + BEAT_EPS)) continue;
    const ms = chart.measureStart; let last = -1;
    const turnOfB = (b) => { let k = null; for (const tu of chart.turns || []) { if (tu.beat <= b + BEAT_EPS) k = tu.kind; else break; } return k; };
    const playerOnly = !opts.tempoOld && (chart.turns || []).length; // D237:1 小節で交代する時、区域が敵の番に入らないように
    for (let m = 0; m < ms.length - 1; m++) if (ms[m] >= sec.startBeat - BEAT_EPS && ms[m] < sec.endBeat - BEAT_EPS && (!playerOnly || turnOfB(ms[m]) === 'player')) last = m;
    if (last < 0) continue;
    const sb = ms[last], eb = Math.min(sec.endBeat, ms[last + 1]);
    chart.zones.push({ startBeat: sb, endBeat: eb, startTime: tm.beatToTime(sb), endTime: tm.beatToTime(eb), auto: true });
  }
  chart.zones.sort((a, b) => a.startTime - b.startTime);
  const slots = opts.noBonus ? (chart.bonusSlots = []) : buildBonus(chart, normalizeSongJson(json).attacks || {}); // opts.noBonus = ?bonus=off(比べる用)
  const inAuto = (tt) => slots.some((x) => x.auto && tt >= x.startTime - BONUS_CLEAR_BEFORE - 1e-6 && tt <= x.endTime + 1e-6); // 時刻(秒)で見る
  const n1Before = chart.notes1P.filter((n) => n.ch === '11' || n.ch === '13').length;
  // D207(T30):アビリティを押している間の右ノーツは自動で取れるので、ボーナスの所のノーツを消すのはやめた(opts.clearBonus で前の作り)
  if (opts.clearBonus && slots.some((x) => x.auto)) { chart.notes1P = chart.notes1P.filter((n) => !((n.ch === '11' || n.ch === '13') && inAuto(n.time))); if (chart.ch13) chart.ch13 = chart.ch13.filter((n) => !inAuto(n.time)); }
  const removedAcc = n1Before - chart.notes1P.filter((n) => n.ch === '11' || n.ch === '13').length;
  const accents = chart.notes1P.filter((n) => n.ch === '11');
  const ch13 = chart.ch13 || chart.notes1P.filter((n) => n.ch === '13');
  const source = mode === 'grid' ? 'grid' : mode === 'chart' ? 'ch13' : ch13.length ? 'ch13' : 'grid';
  let taps;
  if (source === 'ch13') taps = ch13.map((n) => ({ beat: n.beat, time: n.time, obj: n.obj })); // obj = 向きの番号(chart 2 章、D179)
  else {
    const endBeat = opts.endTime != null ? tm.timeToBeat(opts.endTime) : chart.endBeat;
    taps = [];
    for (let k = 0; k * gridStep <= endBeat + BEAT_EPS; k++) taps.push({ beat: k * gridStep, time: tm.beatToTime(k * gridStep) });
  }
  // 長押し(ch61):押し始めを刻みノートにし、離す拍を hold に持つ(同じ拍の ch13・グリッドの拍は長押しに置き換える)
  const holds = chart.holds || [];
  for (const h of holds) {
    taps = taps.filter((x) => Math.abs(x.beat - h.startBeat) >= BEAT_EPS);
    taps.push({ beat: h.startBeat, time: h.startTime, obj: h.obj, hold: { endBeat: h.endBeat, endTime: h.endTime } });
  }
  const tapsBefore = taps.length;
  if (opts.clearBonus) taps = taps.filter((x) => !inAuto(x.time) && !(x.hold && inAuto(x.hold.endTime))); // グリッドの拍・長押しもボーナスの所は消す(前の作り)
  chart.bonusRemoved = { ch11ch13: removedAcc, taps: tapsBefore - taps.length }; // 消えた数(確かめ用。ch13 の曲では taps は ch13 を消した後の数なので 0)
  taps = taps.filter((x) => !accents.some((a) => Math.abs(a.beat - x.beat) < BEAT_EPS)).sort((a, b) => a.time - b.time);
  // ノーツを少し減らす(stock.md 6 章、D209。Normal):こちらの番の 8 分の裏は 1 小節に 2 つまで、16 分・3 連符の飾りは 2 小節に 1 か所まで
  chart.tapsBeforeReduce = taps.length;
  if (opts.reduce !== false) taps = reduceNormal(chart, taps);
  chart.tapNotes = taps;
  chart.tapSource = source;
  chart.notes = [...accents.map((a) => ({ type: 'accent', beat: a.beat, time: a.time })), ...taps.map((x) => ({ type: 'tap', ...x })),
    ...taps.filter((x) => x.hold).map((x) => ({ type: 'holdEnd', beat: x.hold.endBeat, time: x.hold.endTime }))].sort((a, b) => a.time - b.time); // 長押しはノーツ 2 つ
  chart.noteCount = chart.notes.length;
  return chart;
}

export function checkChart(chart, json, opts = {}) {
  const leadIn = opts.leadIn ?? 1.5;
  const errors = [], warnings = [];
  const tm = chart.tempo;
  const measureOf = (beat) => {
    let m = 0;
    for (let i = 0; i < chart.measureStart.length - 1; i++) if (chart.measureStart[i] <= beat + 1e-9) m = i;
    return m;
  };
  const add = (list, level, code, beat, msg) => {
    const item = { code, level, msg };
    if (typeof beat === 'number' && isFinite(beat)) {
      item.beat = Math.round(beat * 1000) / 1000;
      item.measure = measureOf(beat);
      item.where = `${String(item.measure).padStart(3, '0')} 小節 ${Math.round((beat - chart.measureStart[item.measure]) * 100) / 100} 拍目`;
    }
    list.push(item);
  };
  const warn = (code, beat, msg) => add(warnings, 'warn', code, beat, msg);

  if (!json || typeof json !== 'object') { add(errors, 'error', 'json', null, 'attacks.json の中身が読めない'); return { errors, warnings, attacks: {}, grid: '4-8', gridStep: 0.5 }; }
  if (typeof json.boss?.hp !== 'number' || !(json.boss.hp > 0)) add(errors, 'error', 'bossHp', null, 'attacks.json に boss.hp(正の数)が無い');

  const norm = normalizeSongJson(json);
  for (const x of norm.warnings) warnings.push(x);
  buildNotes(chart, json, { endTime: opts.endTime, noBonus: opts.noBonus, reduce: opts.reduce, tempoOld: opts.tempoOld });
  const ch13 = chart.ch13 || [];
  if (norm.notes === 'chart' && !ch13.length) add(errors, 'error', 'songNotes', null, 'song.notes が "chart" なのに、譜面に ch13(刻みノート)が 1 つも無い');
  for (const x of chart.issues || []) {
    if (x.error) add(errors, 'error', x.code, x.beat, x.msg);
    else if (x.beat == null && x.measure != null) add(warnings, 'warn', x.code, chart.measureStart[x.measure], x.msg);
    else warn(x.code, x.beat, x.msg);
  }
  for (const f of opts.missingWavs || []) warn('wav', null, `音「${f}」が読めないので鳴らさない`);

  // 攻撃(2P のノート)
  const atks = [];
  for (const n of chart.notes2P) {
    const def = norm.attacks[n.obj.toUpperCase()];
    if (!def) { warn('atkUnknown', n.beat, `攻撃 ${n.obj} が attacks.json に無いので無視`); continue; }
    const teleBeat = n.beat - def.telegraph;
    if (def.shape === 'seq') { // 順番に爆発する床:予兆は全部いっしょ、着弾は stepBeats ずつ(部分ごとに 1 つの着弾)
      def.parts.forEach((pt, i) => { const b = n.beat + i * def.stepBeats; atks.push({ key: n.obj, def: { ...pt, name: def.name, telegraph: def.telegraph + i * def.stepBeats }, beat: b, time: tm.beatToTime(b), teleBeat, teleTime: tm.beatToTime(teleBeat), group: `${n.obj}@${n.beat}` }); });
      continue;
    }
    atks.push({ key: n.obj, def, beat: n.beat, time: n.time, teleBeat, teleTime: tm.beatToTime(teleBeat) });
  }
  for (const a of atks) if (a.teleTime < -leadIn) warn('teleEarly', a.beat, `攻撃 ${a.key} の予兆の出始めがゲーム開始より前。開始の時点から出す`);

  // R1 予兆は最短 2 拍
  for (const [k, d] of Object.entries(norm.attacks)) if (d.telegraph < RULES.minTelegraph) warn('R1', null, `R1:攻撃 ${k}「${d.name ?? ''}」の予兆が ${d.telegraph} 拍(${RULES.minTelegraph} 拍以上にする)`);
  // R1 予兆の秒の下限(0.5 秒 + 逃げる距離 ÷ 230、damage 20 以上は 0.9 秒以上)。譜面の中の 1 つ 1 つで見る
  for (const a of atks) {
    const d = a.def;
    // 逃げる距離:circle = 半径、line = 幅 ÷ 2、donut = 0。広い形(rect・cross・fan・固定の seq の部分)は計算する(D157)
    let escPx;
    if (d.shape === 'circle') escPx = d.radius;
    else if (d.shape === 'line') escPx = typeof d.angleDeg === 'number' || (d.aim && d.aim !== 'player') ? Math.min(d.width / 2, escapeDistance(d)) : d.width / 2;
    else if (d.shape === 'donut') escPx = 0;
    else if (d.shape === 'rect' || d.shape === 'cross' || d.shape === 'safezone') escPx = escapeDistance(d);
    else if (d.shape === 'fan') { // 扇:中心線の上、半径 r の点から外まで min(r × sin(開き/2), 半径 − r) の一番大きい所
      const h = (d.angle * Math.PI / 180) / 2; let m = 0; for (let r = 0; r <= d.radius; r += 5) m = Math.max(m, Math.min(r * Math.sin(Math.min(h, Math.PI / 2)), d.radius - r)); escPx = m;
    } else escPx = RULES.otherEscapeSec * RULES.escapeSpeed;
    const escSec = escPx / RULES.escapeSpeed;
    let need = RULES.teleBaseSec + escSec;
    if (d.damage >= RULES.heavyDamage) need = Math.max(need, RULES.heavyMinSec);
    const sec = a.time - a.teleTime;
    if (sec < need - 1e-6) warn('R1sec', a.beat, `R1:攻撃 ${a.key}「${d.name ?? ''}」の予兆が ${Math.round(sec * 1000)} ms(この形・ダメージでは ${Math.round(need * 1000)} ms 以上。拍数を増やす)`);
  }
  // R1(seq の追い立て):部分を全部合わせた範囲から逃げる距離を、最後の部分の着弾までの時間で見る
  for (const [k, d] of Object.entries(norm.attacks)) {
    if (d.shape !== 'seq' || !d.bigMove) continue;
    for (const n of chart.notes2P.filter((x) => x.obj.toUpperCase() === k)) {
      const tele = tm.beatToTime(n.beat - d.telegraph), last = tm.beatToTime(n.beat + (d.parts.length - 1) * d.stepBeats);
      const need = RULES.teleBaseSec + d.escapePx / RULES.escapeSpeed;
      if (last - tele < need - 1e-6) warn('R1sec', n.beat, `R1:攻撃 ${k}「${d.name ?? ''}」(追い立て)の予兆から最後の着弾まで ${Math.round((last - tele) * 1000)} ms(全部を合わせた範囲から逃げる距離 ${Math.round(d.escapePx)} px なので ${Math.round(need * 1000)} ms 以上)`);
    }
  }
  // R21 大移動の攻撃は着弾の 5〜15 %、敵の番だけ、予兆の間にほかの着弾なし(D160)。置いた数で数える(seq は 1 つ)
  {
    const places = chart.notes2P.filter((n) => norm.attacks[n.obj.toUpperCase()]).map((n) => ({ n, d: norm.attacks[n.obj.toUpperCase()] }));
    const bigs = places.filter((x) => x.d.bigMove);
    if (places.length >= RULES.bigMinPlaces) { // 攻撃が少ない短い曲(確かめ用など)では割合を見ない
      const r = bigs.length / places.length;
      if (r < RULES.bigMin - 1e-9 || r > RULES.bigMax + 1e-9) warn('R21', null, `R21:大移動の攻撃が ${bigs.length} / ${places.length}(${Math.round(100 * r)} %。5〜15 %)`);
    }
    const turnsL = chart.turns || [];
    const turnOfB = (b) => { let k2 = null; for (const tu of turnsL) { if (tu.beat <= b + BEAT_EPS) k2 = tu.kind; else break; } return k2; };
    for (const { n, d } of bigs) {
      if (turnsL.length && turnOfB(n.beat) !== 'enemy') warn('R21', n.beat, `R21:大移動の攻撃 ${n.obj} は敵の番だけに置く`);
      const b0 = n.beat - d.telegraph, b1 = n.beat + (d.shape === 'seq' ? (d.parts.length - 1) * d.stepBeats : 0);
      const others = atks.filter((a) => a.key !== n.obj && a.beat > b0 + BEAT_EPS && a.beat < b1 + BEAT_EPS && !(a.def.shape === 'tankshadow'));
      if (others.length) warn('R21', others[0].beat, `R21:大移動の攻撃 ${n.obj} の予兆の間に、ほかの着弾が ${others.length} つ`);
    }
  }
  // R2 同時に出す予兆は 3 個まで。数が増えるのは予兆の出始めなので、そこで数える
  {
    let lastFlag = -Infinity;
    for (const a of [...atks].sort((x, y) => x.teleTime - y.teleTime)) {
      const t = a.teleTime;
      const n = new Set(atks.filter((b) => b.teleTime <= t && t < b.time).map((b) => b.group || b)).size; // seq の部分はまとめて 1 つ
      if (n > RULES.maxConcurrent && t - lastFlag > 1) { warn('R2', a.teleBeat, `R2:予兆が同時に ${n} 個出ている(${RULES.maxConcurrent} 個まで)`); lastFlag = t; }
    }
  }
  // R3 続いた 2 つの着弾の間が 0.4 秒未満
  {
    const times = [...new Set(atks.map((a) => a.time))].sort((x, y) => x - y);
    for (let i = 1; i < times.length; i++) {
      const gap = times[i] - times[i - 1];
      if (gap < RULES.minImpactGap - 1e-6) warn('R3', tm.timeToBeat(times[i]), `R3:着弾の間が ${Math.round(gap * 1000)} ms(${RULES.minImpactGap * 1000} ms 以上を目安。避けられるかボットか手で確かめる)`);
    }
  }
  // R4 大技は貯めフェーズ内で着弾、予兆はフェーズ開始の 2 拍以上前から
  for (const a of atks) {
    if (a.def.shape !== 'tankshadow') continue;
    // フェーズの終わりの拍ちょうども中に数える(掛け合い:サビの頭 = 大技の着弾 = フェーズの終わり、callresponse 1 章)
    const ph = chart.charges.find((c) => a.beat >= c.startBeat && a.beat <= c.endBeat + BEAT_EPS);
    if (!ph) warn('R4', a.beat, `R4:大技 ${a.key} の着弾が貯めフェーズの外`);
    else if (a.teleBeat > ph.startBeat - RULES.shadowLead) warn('R4', a.beat, `R4:大技 ${a.key} の予兆の出始めがフェーズ開始の ${RULES.shadowLead} 拍前より遅い(${Math.round((ph.startBeat - a.teleBeat) * 100) / 100} 拍前)`);
    else {
      // 安全帯(タンクからボスと反対へ length、幅 width)まで、フィールドの四隅の一番遠い所から走る秒 + 気付く 0.6 秒(D157)
      const ang = Math.atan2(POS.tank[1] - POS.boss[1], POS.tank[0] - POS.boss[0]), ux = Math.cos(ang), uy = Math.sin(ang), w = a.def.width / 2, L = a.def.length;
      const toBand = (x, y) => { const vx = x - POS.tank[0], vy = y - POS.tank[1]; const al = Math.max(0, Math.min(L, vx * ux + vy * uy)), pe = vx * uy - vy * ux, pc = Math.max(-w, Math.min(w, pe)); const qx = POS.tank[0] + ux * al + uy * pc, qy = POS.tank[1] + uy * al - ux * pc; return Math.hypot(x - qx, y - qy); };
      // 安全帯の真ん中まで(帯のどこに入れるかは場所で変わるので、真ん中で数える。1200×1250・長さ 400 なら約 914 px → 4.57 秒、D157)
      const bc = { x: POS.tank[0] + ux * L / 2, y: POS.tank[1] + uy * L / 2 };
      const far = Math.max(...[[0, 0], [FIELD.w, 0], [0, FIELD.h], [FIELD.w, FIELD.h]].map(([x, y]) => Math.hypot(x - bc.x, y - bc.y)));
      const need = Math.max(RULES.shadowLeadSec, RULES.shadowNoticeSec + far / RULES.escapeSpeed);
      if (ph.startTime - a.teleTime < need - 1e-6) warn('R4', a.beat, `R4:大技 ${a.key} の予兆の出始めがフェーズ開始の ${Math.round((ph.startTime - a.teleTime) * 100) / 100} 秒前(一番遠い所から安全帯まで ${Math.round(far)} px なので ${Math.round(need * 100) / 100} 秒以上前から)`);
    }
    if (ph) {
      const b0 = ph.startBeat - RULES.shadowClearBeats;
      const other = atks.filter((x) => x !== a && x.beat > b0 + BEAT_EPS && x.beat < ph.startBeat - BEAT_EPS);
      if (other.length) warn('R4', other[0].beat, `R4:貯めフェーズ開始の前 ${RULES.shadowClearBeats} 拍に、ほかの着弾が ${other.length} つ(タンクの後ろへ行く邪魔になる)`);
    }
  }
  // R5 アクセント位置は、隣の刻みノートから 50 ms より大きく離す。ch13 の曲は一番近い ch13 から(D102)、ch13 の無い曲はグリッドの拍から
  const accents = chart.notes1P.filter((n) => n.ch === '11');
  const ch13list = chart.ch13 || [];
  for (const a of accents) {
    let d, what;
    if (chart.tapSource === 'ch13' && ch13list.length) {
      d = Math.min(...ch13list.map((n) => Math.abs(n.time - a.time))); what = '刻みノート(ch13)';
    } else {
      const k = Math.round(a.beat / norm.gridStep) * norm.gridStep;
      d = Math.min(...[k - norm.gridStep, k, k + norm.gridStep].map((b) => Math.abs(tm.beatToTime(b) - a.time))); what = 'グリッドの拍';
    }
    if (d <= RULES.accentGap + 1e-9) warn('R5', a.beat, `R5:アクセント位置が${what}から ${Math.round(d * 1000)} ms(${RULES.accentGap * 1000} ms より大きく離す)`);
  }
  // ch13(刻みノート)がアクセント位置と同じ時刻(chart 2 章。その刻みノートは無いものとして扱う)
  for (const n of chart.notes1P) if (n.ch === '13' && accents.some((a) => Math.abs(a.beat - n.beat) < BEAT_EPS)) warn('ch13accent', n.beat, 'ch13(刻みノート)がアクセント位置と同じ時刻にある。この刻みノートは無いものとして扱う');
  const rel = chart.notes1P.filter((n) => n.ch === '12');
  // R7 2 つのジャストの拍の差が 1 拍未満、または 280 ms 未満(速い曲で 1 拍が 280 ms より短いと、リリースの窓が重なる)
  for (let i = 1; i < rel.length; i++) {
    const db = rel[i].beat - rel[i - 1].beat, ds = rel[i].time - rel[i - 1].time;
    if (db < RULES.releaseGap - BEAT_EPS || ds < RULES.releaseGapSec - 1e-6) warn('R7', rel[i].beat, `R7:ジャストリリースの拍の間が ${Math.round(db * 100) / 100} 拍・${Math.round(ds * 1000)} ms(1 拍以上かつ 280 ms 以上離す)`);
  }
  // R12 プレイヤー狙いの同じ形を同じ拍に 2 つ
  {
    const aimsPlayer = (d) => d.at === 'player' || ((d.shape === 'line' || d.shape === 'fan') && typeof d.angleDeg !== 'number' && d.aim === 'player');
    const seen = new Map();
    for (const a of atks) {
      if (!aimsPlayer(a.def)) continue;
      const k = `${a.def.shape}@${Math.round(a.beat / BEAT_EPS)}`;
      seen.set(k, (seen.get(k) || []).concat(a));
    }
    for (const list of seen.values()) if (list.length > 1) warn('R12', list[0].beat, `R12:プレイヤー狙いの ${list[0].def.shape}(${list.map((a) => a.key).join('・')})が同じ拍に ${list.length} つ。着弾を 1 拍以上ずらす`);
  }
  // R13 ch13 を使う曲で、ノーツ(ch13・アクセント)の無い小節が 2 つ以上続き、その間に着弾か貯めフェーズがある(置き忘れの疑い)
  if (chart.tapSource === 'ch13') {
    const lastM = measureOf(chart.endBeat);
    const has = new Set(chart.notes.map((n) => measureOf(n.beat)));
    if (!opts.tempoOld && (chart.turns || []).length) { // 新しい流れの敵の番はノーツが無いのが普通(緑だけ、D230)。ノーツ無しで数えない
      const tl = chart.turns;
      for (let mm = 0; mm < chart.measureStart.length; mm++) { let k = null; for (const tu of tl) { if (tu.beat <= chart.measureStart[mm] + BEAT_EPS) k = tu.kind; else break; } if (k === 'enemy' || (k === null && mm === 0)) has.add(mm); }
    }
    let runStart = null;
    const flush = (endM) => { // [runStart, endM) の小節が空
      if (runStart === null || endM - runStart < 2) return;
      const b0 = chart.measureStart[runStart], b1 = chart.measureStart[endM];
      const busy = atks.some((a) => a.beat >= b0 - BEAT_EPS && a.beat < b1 - BEAT_EPS) || chart.charges.some((c) => c.startBeat < b1 - BEAT_EPS && c.endBeat > b0 + BEAT_EPS);
      if (busy) warn('R13', b0, `R13:${runStart}〜${endM - 1} 小節にノーツ(ch13・アクセント)が無いのに、着弾か貯めフェーズがある(ch13 の置き忘れ?)`);
    };
    for (let mm = 0; mm <= lastM; mm++) {
      if (!has.has(mm)) { if (runStart === null) runStart = mm; }
      else { flush(mm); runStart = null; }
    }
    flush(lastM + 1);
  }
  // 掛け合い(callresponse 5 章)R14〜R17。ch32 のある曲だけ
  const turns = chart.turns || [];
  if (turns.length) {
    const near = (x, b) => Math.abs(x - b) < BEAT_EPS;
    const counterBeats = [];
    turns.forEach((tu, i) => {
      const end = turns[i + 1]?.beat ?? Infinity;
      const inTurn = (b) => b >= tu.beat - BEAT_EPS && b < end - BEAT_EPS;
      if (tu.kind === 'player') {
        // R14 こちらの番の始まりの拍に着弾(カウンターの相手)
        if (!atks.some((a) => near(a.beat, tu.beat))) warn('R14', tu.beat, 'R14:こちらの番の始まりの拍に着弾が無い(カウンターの相手が要る)');
        else counterBeats.push(tu.beat);
        const inner = atks.filter((a) => a.beat > tu.beat + BEAT_EPS && a.beat < end - BEAT_EPS);
        if (!opts.tempoOld) {
          // R16(tempo 0 章、D233):こちらの番の始まりより後に着弾を置かない(ボスは撃たない。読まない)
          if (inner.length) warn('R16', inner[0].beat, `R16:こちらの番の始まりより後に着弾が ${inner.length} つ(こちらの番はボスが撃たないので読まない)`);
          for (const n of chart.tapNotes.filter((x) => inTurn(x.beat) && x.hold)) warn('R15', n.beat, 'R15:長押し(ch61)は使わない');
        } else {
          // R16 こちらの番の中(始まりの拍は除く)の着弾は 1 つまで、大技・半面は置かない
          if (inner.length > RULES.maxPlayerTurnImpacts) warn('R16', inner[RULES.maxPlayerTurnImpacts].beat, `R16:こちらの番に着弾が ${inner.length} つ(${RULES.maxPlayerTurnImpacts} つまで)`);
          for (const a of inner) {
            if (a.def.shape === 'tankshadow' || a.def.shape === 'rect') warn('R16', a.beat, `R16:こちらの番に ${a.def.shape}(${a.key})を置かない`);
            counterBeats.push(a.beat);
          }
          // 長押しは敵の番だけ(R15)
          for (const n of chart.tapNotes.filter((x) => inTurn(x.beat) && x.hold)) warn('R15', n.beat, 'R15:長押し(ch61)は敵の番だけに置く');
        }
        // R18 こちらの番の飾り(16 分・3 連符)は 1 小節に 1 か所・3 個まで、アクセントは 1 小節 2 個(チャンス区間 4 個)まで(D139、警告だけ)
        const m0 = measureOf(tu.beat), m1 = end === Infinity ? measureOf(chart.endBeat) : measureOf(end - BEAT_EPS);
        for (let mm = m0; mm <= m1; mm++) {
          const b0 = Math.max(chart.measureStart[mm], tu.beat), b1 = Math.min(chart.measureStart[mm + 1] ?? Infinity, end);
          const inM = (b) => b >= b0 - BEAT_EPS && b < b1 - BEAT_EPS;
          const deco = chart.tapNotes.filter((n) => inM(n.beat)).filter((n) => { const x = (n.beat - chart.measureStart[mm]) * 2; return Math.abs(x - Math.round(x)) > BEAT_EPS; });
          const groups = deco.reduce((gs, n) => { const last = gs[gs.length - 1]; if (last && n.beat - last[last.length - 1].beat <= 1 + BEAT_EPS) last.push(n); else gs.push([n]); return gs; }, []);
          if (groups.length > 1 || deco.length > RULES.decoMax) warn('R18', deco[0].beat, `R18:こちらの番の 16 分・3 連符の飾りが ${groups.length} か所・${deco.length} 個(1 小節に 1 か所・${RULES.decoMax} 個まで)`);
          const sect = chart.sections.some((s) => b0 >= s.startBeat - BEAT_EPS && b0 < s.endBeat - BEAT_EPS);
          const acc = accents.filter((a) => inM(a.beat)), maxA = sect ? RULES.accentMaxChance : RULES.accentMaxTurn;
          if (acc.length > maxA) warn('R18', acc[0].beat, `R18:こちらの番のアクセントが 1 小節に ${acc.length} 個(${sect ? 'チャンス区間' : 'Aメロ・Bメロ'}は ${maxA} 個まで)`);
        }
      } else if (!opts.tempoOld) {
        // R15(tempo 0 章、D230):敵の番に ch11・ch13・ch61 を置かない(緑だけ。警告して読まない)
        const tn = chart.tapNotes.filter((n) => inTurn(n.beat)), acc = accents.filter((a) => inTurn(a.beat)), ho = tn.filter((n) => n.hold).length;
        if (tn.length || acc.length) warn('R15', (tn[0] || acc[0]).beat, `R15:敵の番に 刻みノート ${tn.length - ho}・長押し ${ho}・アクセント ${acc.length}(敵の番は緑だけなので読まない)`);
      } else {
        // R15 敵の番のノーツは小節の頭・長押しだけ、1 小節に 1 つまで。アクセントは無し(D138・D142)
        const tn = chart.tapNotes.filter((n) => inTurn(n.beat));
        const bad = tn.filter((n) => !n.hold).filter((n) => !near(n.beat - chart.measureStart[measureOf(n.beat)], 0));
        if (bad.length) warn('R15', bad[0].beat, `R15:敵の番に小節の頭・長押しでないノーツが ${bad.length} 個(${chart.tapSource === 'ch13' ? 'ch13' : 'グリッドの拍'})`);
        const perM = new Map(); for (const n of tn) perM.set(measureOf(n.beat), (perM.get(measureOf(n.beat)) || []).concat(n));
        for (const [mm, list] of perM) if (list.length > 1) warn('R15', list[1].beat, `R15:敵の番の ${mm} 小節にノーツが ${list.length} 個(1 小節に 1 つまで)`);
        for (const n of chart.tapNotes.filter((x) => inTurn(x.beat) && x.hold)) {
          const len = n.hold.endBeat - n.beat;
          if (len < RULES.holdMinBeats - BEAT_EPS || len > RULES.holdMaxBeats + BEAT_EPS) warn('R15', n.beat, `R15:長押しの長さが ${Math.round(len * 100) / 100} 拍(${RULES.holdMinBeats}〜${RULES.holdMaxBeats} 拍)`);
          if (n.hold.endBeat > end + BEAT_EPS) warn('R15', n.beat, 'R15:長押しが敵の番の終わりをまたいでいる');
        }
        const acc = accents.filter((a) => inTurn(a.beat));
        if (acc.length) warn('R15', acc[0].beat, `R15:敵の番にアクセント(ch11)が ${acc.length} 個(敵の番には置かない)`);
      }
    });
    // R17 カウンターの拍に刻みノートがあり、アクセントが無い
    const seenB = [];
    for (const b of counterBeats) {
      if (seenB.some((x) => near(x, b))) continue;
      seenB.push(b);
      if (accents.some((a) => near(a.beat, b))) warn('R17', b, 'R17:カウンターの拍にアクセント(ch11)がある(1 つの押しに 2 つの特別を重ねない)');
      else if (!chart.tapNotes.some((n) => near(n.beat, b))) warn('R17', b, 'R17:カウンターの拍に刻みノートが無い');
    }
  }
  // R19 狙う攻撃は「たまに」:曲全体の着弾の 15 % まで、1 つの番(ch32 が無い曲は 4 小節ごと)に 1 つまで(Q28 ③、警告)
  {
    const aims = (d) => d.at === 'player' || ((d.shape === 'line' || d.shape === 'fan') && typeof d.angleDeg !== 'number' && (d.aim ?? 'player') === 'player');
    const spans = [];
    if (turns.length) turns.forEach((tu, i) => spans.push([tu.beat, turns[i + 1]?.beat ?? Infinity]));
    else for (let m = 0; m < chart.measureStart.length - 1; m += 4) spans.push([chart.measureStart[m], chart.measureStart[Math.min(m + 4, chart.measureStart.length - 1)]]);
    for (const [b0, b1] of spans) {
      const inS = atks.filter((a) => a.beat >= b0 - BEAT_EPS && a.beat < b1 - BEAT_EPS);
      const ai = inS.filter((a) => aims(a.def));
      if (ai.length > RULES.aimMaxPerTurn) warn('R19', ai[RULES.aimMaxPerTurn].beat, `R19:1 つの番に狙う攻撃が ${ai.length} つ(${RULES.aimMaxPerTurn} つまで。場所の決まった攻撃にする)`);
    }
    const all = atks.filter((a) => aims(a.def)).length;
    if (atks.length && all > atks.length * RULES.aimMaxRatio + 1e-9) warn('R19', null, `R19:狙う攻撃が曲全体で ${all} / ${atks.length}(${Math.round(100 * all / atks.length)} %。${Math.round(100 * RULES.aimMaxRatio)} % まで)`);
  }
  // R11 BPM 150 以上で 4-8 グリッド(お知らせ)
  if (norm.grid === '4-8') {
    const fast = tm.segs.find((s) => s.bpm >= RULES.fastBpm && s.beat <= chart.endBeat);
    if (fast) add(warnings, 'info', 'R11', fast.beat, `R11(お知らせ):BPM ${fast.bpm} の区間がある。grid "2-4" を勧める(4-8 のままだと拍外になる隙間が無い)`);
  }

  for (const x of [...errors, ...warnings]) console[x.level === 'error' ? 'error' : x.level === 'info' ? 'info' : 'warn'](`[譜面チェック] ${x.where ? x.where + ' ' : ''}${x.msg}`);
  // R22(警告):シアンのカウンター以外の着弾の拍に刻みノート(長押しの押し始めも)がある → 緑に変わり、押さなくてよくなる(callresponse 3b 章)
  // R23(警告):ボーナス(ch62)の押し始め〜◎ に刻みノート・アクセント・着弾がある / こちらの番に ch62 が 2 つ以上
  {
    const turnsL = chart.turns || [], E = BEAT_EPS;
    const turnOf = (b) => { let k = null; for (const tu of turnsL) { if (tu.beat <= b + E) k = tu.kind; else break; } return k; };
    const taps = chart.tapNotes || [], beats = [...new Set(atks.map((a) => Math.round(a.beat * 1e4) / 1e4))].sort((a, b) => a - b);
    if (opts.tempoOld) for (const b of beats) { // R22 は新しい流れではやめた(敵の番に刻みノートが無いため、D230)
      const tap = taps.find((x) => Math.abs(x.beat - b) < 1e-4);
      if (!tap || turnOf(b) === 'player') continue; // こちらの番の着弾の拍の刻みノートはシアンのカウンター
      warn('R22', b, `R22:着弾の拍の${tap.hold ? '長押しの押し始め' : '刻みノート'}は緑のノーツ(押さなくてよい)に変わる${tap.hold ? '。長押しは無くなる' : ''}`);
    }
    const slots = chart.bonusSlots || [], acc = chart.notes1P.filter((n) => n.ch === '11');
    for (const sl of slots.filter((x) => !x.auto)) {
      const inS = (tt) => tt >= sl.startTime - BONUS_CLEAR_BEFORE - 1e-6 && tt <= sl.endTime + 1e-6; // 押し始めの 150 ms 前〜◎(D195)
      const n1 = taps.filter((x) => inS(x.time)).length, n2 = acc.filter((x) => inS(x.time)).length, n3 = opts.tempoOld ? atks.filter((a) => inS(a.time)).length : 0; // 着弾の部分は新しい流れではやめた(こちらの番に着弾が無いため)
      if (n1 || n2 || n3) warn('R23', sl.startBeat, `R23:ボーナス(ch62)の押し始めの 150 ms 前〜◎ に 刻みノート ${n1}・アクセント ${n2}${opts.tempoOld ? `・着弾 ${n3}` : ''}`);
      if (turnOf(sl.startBeat) !== 'player') warn('R23', sl.startBeat, 'R23:ボーナス(ch62)は こちらの番に置く');
    }
    const perTurn = new Map(); for (const sl of slots.filter((x) => !x.auto)) perTurn.set(sl.turnBeat, (perTurn.get(sl.turnBeat) || 0) + 1);
    for (const [tb, n] of perTurn) if (n >= 2) warn('R23', tb, `R23:こちらの番に ボーナス(ch62)が ${n} つ(1 つにする)`);
  }
  // R26(警告、tempo 0 章、D235・D240。R24 は自動の連打区域のまま):番の長さが 1・2・4 小節のどれでもない(最後の番は曲の終わりまでなので見ない)
  // R25(警告、D237):敵の番の攻撃の予兆の出始めが、こちらの番の中にある(こちらの番に予兆を出さない)
  if (!opts.tempoOld && (chart.turns || []).length) {
    const tl = chart.turns, ms = chart.measureStart;
    tl.forEach((tu, i) => {
      const nx = tl[i + 1]; if (!nx) return;
      let n = 0; for (let m = 0; m < ms.length - 1; m++) if (ms[m] >= tu.beat - BEAT_EPS && ms[m] < nx.beat - BEAT_EPS) n++;
      if (![1, 2, 4].includes(n)) warn('R26', tu.beat, `R26:${tu.kind === 'enemy' ? '敵' : 'こちら'}の番の長さが ${n} 小節(1・2・4 小節のどれか)`);
    });
    // R27(警告、D248):曲の最後の番はこちらの番(攻め切って終わる。撃破の後も押せるように)
    const endB = opts.endTime != null ? chart.tempo.timeToBeat(opts.endTime) : chart.endBeat;
    const lastTu = tl.filter((tu) => tu.beat < endB - BEAT_EPS).pop() || tl[tl.length - 1]; // 最後のノートの所で始まる番(長さ 0)は数えない
    if (lastTu.kind !== 'player') warn('R27', lastTu.beat, 'R27:曲の最後の番が敵の番(最後はこちらの番にする)');
    const turnOfB = (b) => { let k = null; for (const tu of tl) { if (tu.beat <= b + BEAT_EPS) k = tu.kind; else break; } return k; };
    for (const a of atks) {
      const tb = a.teleBeat;
      if (turnOfB(a.beat) === 'player' && !tl.some((tu) => tu.kind === 'player' && Math.abs(tu.beat - a.beat) < BEAT_EPS)) continue; // こちらの番の中の着弾は R16(読まない)
      if (turnOfB(tb) === 'player' && !tl.some((tu) => Math.abs(tu.beat - tb) < BEAT_EPS && tu.kind === 'enemy')) warn('R25', tb, `R25:${a.key} の予兆の出始め(${Math.round(tb * 100) / 100} 拍)がこちらの番の中にある(敵の番の中で出し始める)`);
    }
  }
  // (ノーツの向きの番号の警告 noteDir は D206 でやめた。向きは種類で決まる)
  // R24(警告):チャンス区間に連打区域(ch33)が無いので、最後の 1 小節を自動で区域にした(stock.md 5 章)
  for (const z of chart.zones || []) if (z.auto) warn('R24', z.startBeat, `R24:チャンス区間に連打区域(ch33)が無いので、最後の${!opts.tempoOld && (chart.turns || []).length ? 'こちらの番の' : ' 1 '}小節を連打区域にした`);
  return { errors, warnings, attacks: norm.attacks, grid: norm.grid, gridStep: norm.gridStep };
}
// ノーツの向きの番号(chart 2 章、D179)
export const NOTE_DIR_OBJS = ['01', '02', '03'];
