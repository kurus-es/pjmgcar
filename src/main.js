import { parseBMS } from './bms.js';
import { AudioEngine } from './audio.js';
import { GAME_VERSION, CONFIG, phoneDpr, CHANNELS, KEYS, loadOffset, saveOffset, useOffsetOf, applyUrlParams, mpRegenRate, applyPreset, applyDifficulty, loadDifficulty, DIFF_PRESETS, DIFF_LABEL, DIFF_ORDER, isEasyLike, loadUnlock, saveUnlock, urlDifficulty } from './config.js';
import { Input } from './input.js';
import { Fx, glow, LIGHT_OP } from './fx.js';
import { drawSprite, drawFill } from './sprites.js';
import { checkChart, buildNotes, BONUS_CLEAR_BEFORE } from './chartcheck.js';
import { createBoss } from './chars/enemy/index.js'; // 版 0.0.2 のボス(ローポリの立体、設計書 2 章)
import { createAlly } from './chars/ally/index.js'; // 版 0.0.2 の自機・タンク(スプライトスタッキング、設計書 3 章)
import { Loading } from './loader.js'; // 読み込みの上限と読み直し(版 0.0.9)
import { SONGS, parseSong, parseBpm, pickBpm } from './songs.js'; // 遊ぶ曲と速さ(版 0.0.8)

// ---------- 画面レイアウト ----------
const canvas = document.getElementById('game');
let g = canvas.getContext('2d'); // 床の板(版 0.0.5、tiltBoard)に描く間だけ板の方へ替える
const W = 1000, H = 700;
const ARENA = { x: 180, y: 70, w: 800, h: 500 };
// カメラが映す広さ(論理 px)。横の配置は ARENA と同じ 800×500。スマホの縦は幅 640 × 窓の縦横比(portrait 2 章、D163)
const VIEW = { w: 800, h: 500 };
const LANE = { x: 180, y: 592, w: 800, h: 90 };
// フィールドは 1200×750(camera 1 章、D153)。画面に映るのは ARENA(800×500)ぶんで、カメラが追う
const FIELD = { w: 1200, h: 1250 }; // 横 1.5 倍・縦 2.5 倍(D156)
const BOSS_POS = { x: 600, y: 160 }, BOSS_R = 40;
// ボスの絵の大きさ(N-12、V004-design 1.1):絵だけ CONFIG.bossScale 倍。「画面の中か」の判定は絵の大きさの BOSS_R × 1.4 × k で見る
const bossK = () => CONFIG.bossScale || 1;
const bossBR = () => BOSS_R * 1.4 * bossK();
const bossInView = (v) => { const br = bossBR();
  if (v.tilt) { const q = tcProj(v.tilt, BOSS_POS.x, BOSS_POS.y); if (!q.ok) return false; const e = br * q.k; return q.x - e >= 0 && q.x + e <= VIEW.w && q.y - e * (1 + TILT_HK * v.tilt.d) >= 0 && q.y + e * 0.6 <= VIEW.h; } // 寝たカメラ:足元を写して、立つ絵の大きさで
  return BOSS_POS.x - br >= v.x0 && BOSS_POS.x + br <= v.x1 && BOSS_POS.y - br >= v.y0 && BOSS_POS.y + br <= v.y1; };
// ボスの絵のだいたいの範囲(フィールドの座標。上は足元 − 1.6 × R × k)
const bossArtBox = () => { const k = bossK(), b = BOSS_POS; return { x0: b.x - BOSS_R * k, x1: b.x + BOSS_R * k, y0: b.y - 1.6 * BOSS_R * k, y1: b.y + 0.9 * BOSS_R * k }; };
// 点 (x, y) を中心に k 倍する(絵だけを大きくする時)
function scaleAt(x, y, kx, ky = kx) { g.translate(x, y); g.scale(kx, ky); g.translate(-x, -y); }
const TANK_POS = { x: 600, y: 360 }, TANK_R = 18;
// キャラクターの部品(設計書 7.2 の 1)。1 回だけ作る。高さ Z は画面で Z × HEIGHT_K だけ上に描く(1.2)
const HEIGHT_K = 1.0;
// 視点を下げた時のキャラの背(1.4):画面での背 hv = 1 + 2d。縦に sy で縮んで描かれるので部品へは HEIGHT_K × hv / sy を渡す
const charHK = () => { const d = S && cameraOn() ? S.lowD || 0 : 0, e = S && S.tc && cameraOn() ? S.tc.d : 0; return HEIGHT_K * (1 + 2 * d) / (1 - d) * (1 + TILT_HK * e); };
// 寝たカメラ(版 0.0.5)ではキャラの背を伸ばす:傾き 1 で 1 + TILT_HK 倍(設計書 1.5。立て札は縦に縮まないので / sy は無い)
const TILT_HK = 1.5;
const ALLY_Q = (new URLSearchParams(location.search).get('ally') || '').toLowerCase(); // ?ally=old で 0.0.6 までの味方の絵(版 0.0.7、設計書 1.4)。ほかは平たいドット絵
const bossArt = createBoss({ r: BOSS_R }), playerArt = createAlly('player', ALLY_Q, () => CONFIG.allySize), tankArt = createAlly('tank', ALLY_Q, () => CONFIG.allySize);
let tankGuard = 0, tankGuardT = null; // タンクの構え(0.2 秒で寄せる、7.2 の 4)
// フィールドの 1 px が画面の何ドットか(7.2 の 7。Node の確かめ道具では getTransform が値を返さないので 1)
function artPx() { const m = g.getTransform?.(); return m ? Math.hypot(m.a, m.b) || 1 : 1; }
const START_POS = { x: 600, y: 540 };
const CAMERA_Q = (params => params.get('camera'))(new URLSearchParams(location.search)); // ?camera=off で固定

const params = new URLSearchParams(location.search);
const DEBUG = params.get('debug') === '1';
const JUDGE_MIN = params.get('judgetext') === 'min'; // 刻みの段階の文字を出さない(ui 3)
// キャラクターの周りのタイミング表示(ui 3、D158・D159):e 寄ってくる輪(標準)/ a 回る針/ b 満ちる弧 / c 広がる輪 / d 弾むキャラ / old 前の近づく輪 / off なし
const CUE_MODES = ['e', 'a', 'b', 'c', 'd'], CUE_NAMES = { e: '寄ってくる輪', a: '回る針', b: '満ちる弧', c: '広がる輪', d: '弾むキャラ', old: '近づく輪(前)', off: 'なし' };
const CUE_Q = (params.get('cue') || '').toLowerCase();
function cueMode() {
  if (CUE_NAMES[CUE_Q]) return CUE_Q;
  const v = lsGet('mockCue');
  return CUE_NAMES[v] ? v : 'e'; // 標準は E(D159)
}
const CUE_ON = CUE_Q !== 'off'; // (前の名前。?cue=off で消す)
const TURNFX_Q = params.get('turnfx') !== 'off'; // 番ごとの画面(callresponse 9 章、D141)。?turnfx=off で切る
const turnFx = () => TURNFX_Q && !!(chart?.turns?.length);
const LAYOUT_Q = (params.get('layout') || '').toLowerCase(); // ?layout=mobile / pc で配置を決め打ち(確かめ用)
const ANCHOR_Q = (() => { // ?anchor=0.5〜0.95:プレイヤーを映す高さ(窓の上からの割合)を決め打ち。決まりの外は警告して標準(camera 2 章・portrait 3 章、D182)
  const v = params.get('anchor'); if (v == null) return null;
  const x = Number(v); if (Number.isFinite(x) && x >= 0.5 && x <= 0.95) return x;
  console.warn(`?anchor=${v} は 0.5〜0.95 の外なので標準(縦 0.86・横 0.70)を使う`); return null;
})();
const BREAK_Q = (params.get('breaklook') || '').toLowerCase(); // ?breaklook=broken / rage / shadow で倒した後の姿を上書き(確かめ用、D175)
const ORIENT_Q = (params.get('orient') || '').toLowerCase(); // ?orient=portrait / landscape で向きを決め打ち(portrait 1 章)。portrait は PC でもスマホの縦の配置にする
const lsGet = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch {} };
let laneHintOn = false; // 曲の始め 4 小節の「◆が丸に重なったら押す」(最初に遊ぶ時だけ、ui 4)

let audio = null, chart = null, attackDefs = null, bossDef = null, songDef = {};
let gridStep = 0.5; // グリッドの間隔(拍)。"4-8" = 0.5、"2-4" = 1
let S = null; // ゲーム状態
let phase = 'loading'; // loading | title | playing | paused | countdown | result
const inputQueue = []; // このフレームで処理する入力 { t, order, type }

loadOffset();
applyUrlParams();
loadDifficulty(); // ?diff= > localStorage(開いている物)> VeryEasy(combat 10 章)。?unlock=all / reset もここ
// 難易度を順に開ける(combat 10 章、D227・D228)。?diff= で選んだ時は開く状態を変えない
const URL_DIFF = urlDifficulty();
let unlockN = loadUnlock(); // 開いた数 1〜3
let pendingUnlock = null; // クリアで開いた難易度(タイトルに戻った時に演出)
let unlockFx = null; // { id, at, done } タイトルの開く演出(1.5 秒、押せば飛ばす)
const UNLOCK_FX_SEC = 1.5;
const openDiffs = () => DIFF_ORDER.slice(0, unlockN);
const singleStart = () => !!URL_DIFF || unlockN <= 1; // START だけのタイトル(難易度の名前を出さない)
// 開いたのに演出を見ずに閉じた・読み込み直した時は、次のタイトルで出す(mockUnlockNew。qa 追記 30)
{ const n = lsGet('mockUnlockNew'); if (n && !URL_DIFF && openDiffs().includes(n)) { applyDifficulty(n, true); unlockFx = { id: n, at: null, done: false }; } lsSet('mockUnlockNew', ''); }
let fx = new Fx();
// 画像の素材(assets/img/)は使わなくなったので読みに行かない(N-2)。描く所は図形で描く


// ---------- 読み込み ----------
async function decodeText(buf) {
  try { return new TextDecoder('utf-8', { fatal: true }).decode(buf); }
  catch { return new TextDecoder('shift_jis').decode(buf); }
}
// 譜面チェックの結果(chart.md 5 章)。errors があると開始できない
let check = { errors: [], warnings: [] };
// 曲の組(譜面・音・攻撃・ボス・曲の情報)を別の入れ物に読み切ってから、applySet でまとめて差し替える(版 0.0.8 設計書 1.6)
//  want = 次に遊ぶ組 { song, bpm, id }(song が null = 確かめ用の曲)/ cur = 今入っている組 / job = 読んでいる組(番号つき。新しく読み始めたら古い方は捨てる)
const SONG_Q = parseSong(params.get('song') || globalThis.MOCK_DEFAULT_SONG || 'test'); // 最初の曲は index.html が決める(設計書 7.2 の 2。確かめ道具は test のまま)
const BPM_Q = parseBpm(params.get('bpm')); // ?bpm=130|140|150 で速さを決め打ち
const SONG_FREE = !SONG_Q.id; // 曲を選べる(?song=<組> と確かめ用の曲は決め打ち)
let want = null, cur = null, job = null, jobNo = 0, lastPlayed = null;
function wantSong(song) { const bpm = pickBpm(song, lastPlayed, BPM_Q); want = { song, bpm, id: `${song}-${bpm}` }; }
function ensureAudio() { if (!audio) { audio = new AudioEngine(); setMute(CONFIG.mute); } return audio; } // ?mute=1:音を出さない(音の予定・時刻・判定は普段どおり)
async function loadSet(id, isSong, load) {
  const signal = load.signal;
  const base = `songs/${id}/`, set = { id, check: { errors: [], warnings: [] }, chart: null, buffers: {}, attacks: null, boss: null, song: {}, gridStep: 0.5 };
  const fail = (msg) => { if (signal.aborted) return; set.check.errors.push({ level: 'error', code: 'load', msg }); console.error(msg); };
  const noBonus = params.get('bonus') === 'off'; // ?bonus=off:ボーナスノーツを作らない(比べる用、T28)
  try {
    let bmsRes = CONFIG.tempo === 'old' ? await load.get(`${base}${id}.tempo-old.bms`) : null; // ?tempo=old:前の流れの譜面があればそれ(T33)
    if (!bmsRes || !bmsRes.ok) bmsRes = await load.get(`${base}${id}.bms`);
    let chart = null, json = null;
    if (!bmsRes.ok) fail(`songs/${id}/${id}.bms が読めない(${bmsRes.status})`);
    else chart = parseBMS(await decodeText(bmsRes.buf));
    const atkRes = await load.get(base + 'attacks.json');
    if (!atkRes.ok) fail(`songs/${id}/attacks.json が読めない(${atkRes.status})`);
    else {
      const text = new TextDecoder().decode(atkRes.buf);
      try { json = JSON.parse(text); } catch (e) { fail(`songs/${id}/attacks.json の書き方が壊れている(${e.message})`); }
    }
    if (chart && json && !signal.aborted) {
      // 音は先に読んでおく(読めない音を警告に出すため)。AudioContext は 1 つを使い回し、開始のクリックで動かす
      ensureAudio();
      const { buffers, missing } = await audio.decodeWavs(base, chart.wav, load);
      if (signal.aborted) return null;
      set.buffers = buffers;
      if (isSong && missing.length) fail(`songs/${id}/ の音が ${missing.length} 個読めない(${missing[0]} ほか)`); // 音の抜けたまま黙って始めない
      const endOf = () => computeSongEnd(chart, buffers);
      const r = checkChart(chart, json, { missingWavs: missing, leadIn: CONFIG.leadIn, endTime: endOf(), noBonus, tempoOld: CONFIG.tempo === 'old' }); // ノーツの一覧と N もここで作る
      // やさしいのノーツ(combat 10 章、D146):<曲>.easy.bms があればそのノーツ、無ければふつうの譜面から間引く
      chart.easy = null;
      try {
        const er = json.song?.easyBms ? await load.get(`${base}${id}.easy.bms`) : null; // attacks.json の song.easyBms が true の曲だけ読む(無い曲で 404 を出さない、N-2)
        if (er?.ok) {
          const ec = parseBMS(await decodeText(er.buf));
          buildNotes(ec, json, { endTime: endOf(), noBonus, reduce: false });
          chart.easy = { tapNotes: ec.tapNotes, accents: ec.notes1P.filter((n) => n.ch === CHANNELS.bonusPos), noteCount: ec.noteCount, bonusSlots: ec.bonusSlots, source: 'file' };
        }
      } catch {}
      if (!chart.easy) chart.easy = thinEasy(chart);
      set.check.errors.push(...r.errors);
      set.check.warnings = r.warnings;
      set.attacks = r.attacks; set.boss = json.boss; set.song = json.song || {}; set.gridStep = r.gridStep;
      // VeryEasy(combat 10 章、D198〜D202):<曲>.veryeasy.bms があればそれ(攻撃もその譜面の 2P 側)、無ければふつうの譜面から間引く
      chart.veryeasy = null;
      try {
        const vr = json.song?.veryeasyBms ? await load.get(`${base}${id}.veryeasy.bms`) : null; // song.veryeasyBms が true の曲だけ読む(N-2)
        if (vr?.ok) {
          const vc = parseBMS(await decodeText(vr.buf));
          buildNotes(vc, json, { endTime: endOf(), noBonus, reduce: false });
          chart.veryeasy = { tapNotes: vc.tapNotes, accents: vc.notes1P.filter((n) => n.ch === CHANNELS.bonusPos), noteCount: vc.noteCount, bonusSlots: vc.bonusSlots, notes2P: vc.notes2P, source: 'file' };
        }
      } catch {}
      if (!chart.veryeasy) chart.veryeasy = thinVeryEasy(chart, set.attacks);
      set.chart = chart;
    }
  } catch (e) { fail(String(e)); } finally { load.end(); }
  return signal.aborted ? null : set;
}
// まとめて差し替える。遊ぶ間・結果の画面の間は呼ばない
function applySet(set) {
  cur = set; check = set.check;
  if (!set.chart) return; // 読めなかった:check.errors で始められない
  chart = set.chart; attackDefs = set.attacks; bossDef = set.boss; songDef = set.song; gridStep = set.gridStep;
  audio.buffers = set.buffers;
}
// want の組を読む。もう入っている・読んでいる(読み終えた)なら何もしない。読めなかった組は読み直す
function prepare() {
  if (cur?.id === want.id && !cur.check.errors.length) { dropJob(); return null; }
  if (job?.id === want.id && !(job.set && job.set.check.errors.length)) return job;
  dropJob();
  const ac = new AbortController(), j = { no: ++jobNo, id: want.id, abort: () => ac.abort(), load: new Loading(ac.signal), set: null, promise: null };
  job = j;
  j.promise = loadSet(want.id, !!want.song, j.load).then((set) => {
    if (!set || job !== j) return false; // 遅れて届いた古い読み込みは捨てる
    j.set = set;
    if (phase === 'title') takeJob(); // 結果の画面の間は持っておくだけ
    return true;
  });
  return j;
}
function dropJob() { job?.abort(); job = null; }
function takeJob() { if (job?.set) { applySet(job.set); job = null; } }
// 次の組を決めて先に読む(曲を替えた時・結果の画面に入った時)
function nextSet(song = want.song) { if (!want.song || !SONG_FREE) return; wantSong(song); prepare(); }
const setLoading = () => !!job && !job.set;
// 「もう一度読む」(版 0.0.9 設計書 1.3):同じ読み込みの中で、足りない物だけ読み直す(作り替えると、startGame の待つ約束が外れる)
let retryBox = null; // 今出ているボタンの所(キャンバスの座標)。出ていなければ null
function loadAgain() { if (!setLoading()) return; audio?.wake(); job.load.again(); retryBox = null; }
const onRetryBox = (p) => !!(p && retryBox && p.x >= retryBox.x && p.x <= retryBox.x + retryBox.w && p.y >= retryBox.y && p.y <= retryBox.y + retryBox.h);
const setLabel = (w) => (w?.song ? `${w.song}　${w.bpm} BPM` : chart?.header.title || w?.id || '');
if (SONG_FREE) wantSong(SONG_Q.song); else want = SONG_Q;
prepare().promise.then(() => { takeJob(); phase = 'title'; });
const canStart = () => cur?.id === want.id && !check.errors.length && chart && audio;
const warnCount = () => check.warnings.filter((w) => w.level === 'warn').length;
// タイトルで曲を替える(保存しない)
function stepSong(d) { if (SONG_FREE) nextSet(SONGS[(SONGS.indexOf(want.song) + d + SONGS.length) % SONGS.length]); }

let wakeLock = null;
let blurred = false; // 読み込みを待つ間に窓から外れた印(戻れば消す)
// START もリトライも同じ道。タップの中で先に音を動かしてから(iOS は利用者の操作の中でしか音が出ない)、読み終わりを待つ
async function startGame() {
  if (phase === 'loading') return;
  blurred = false;
  const retry = phase !== 'title';
  if (!retry && !canStart() && !want.song) return; // 確かめ用の曲が読めない時は始めない(今までどおり)
  // スマホ:全部の画面にし、画面が暗くならないようにする(使えないブラウザでは何もしない。input 2 章)
  if (input.source === 'touch' && !document.fullscreenElement) document.documentElement.requestFullscreen?.().catch(() => {});
  if (!wakeLock && navigator.wakeLock) navigator.wakeLock.request('screen').then((w) => { wakeLock = w; w.addEventListener?.('release', () => { wakeLock = null; }); }).catch(() => {});
  const woken = ensureAudio().wake();
  if (retry && phase !== 'result') nextSet(); // 途中のやり直しでも速さを決め直す(結果の画面からは、入った時に決めてある)
  if (retry) audio.stop();
  phase = 'loading';
  const j = prepare();
  if (j) { await j.promise; takeJob(); }
  const awake = await audio.awake(woken); // 音が動かない時は、曲を進めずに一時停止の画面で始める(タップで動かし直す)
  if (!canStart()) { goTitle(); return; } // 読めなかった:失敗をタイトルに出す(前の組で始めない)
  unlockFx = null; // NEW の印はタイトルを出るまで
  lastPlayed = want.song ? { song: want.song, bpm: want.bpm } : null;
  S = newState();
  perfReset();
  fx = new Fx();
  inputQueue.length = 0;
  laneHintOn = lsGet('mockLaneHintSeen') !== '1';
  audio.start(chart.bgm, CONFIG.leadIn);
  phase = 'playing';
  if (document.hidden || blurred || !awake) pauseGame(); // 読み込みを待つ間に、隠れた・ほかの窓へ移った
  if (awake) halt.miss = 0; else if (!document.hidden && !blurred) halt.miss++; // 動かずに一時停止で始まった時も「動かなかった」の 1 回
}

// 曲の終わり = BGM の音の鳴り終わりの一番遅い時刻と、最後のノートの時刻の遅い方(combat 8)
function computeSongEnd(c = chart, buffers = audio?.buffers) {
  let end = c.endTime;
  for (const e of c.bgm) {
    const b = buffers?.[e.wav];
    if (b) end = Math.max(end, e.time + b.duration);
  }
  return end;
}

// 拍の強さ(combat 3.3、D106)。4 拍の小節は beatWeights の拍、4 拍でない小節は 1 拍目だけ。拍の外(8 分の裏など)は 1.0
function beatWeightOf(beat) {
  const wts = CONFIG.beatWeights;
  if (!wts) return 1;
  const ms = chart.measureStart;
  let m = 0;
  for (let i = 0; i < ms.length - 1; i++) if (ms[i] <= beat + 1e-6) m = i;
  const inBar = beat - ms[m];
  if (Math.abs(inBar - Math.round(inBar)) > 1e-6) return 1;
  const idx = Math.round(inBar) + 1, barBeats = 4 * chart.measureLen(m);
  if (Math.abs(barBeats - 4) < 1e-6) return wts[idx] ?? 1;
  return idx === 1 ? (wts[1] ?? 1) : 1;
}
function newState() {
  const tm = chart.tempo;
  const ns = noteSet(); // 難易度ごとのノーツ(やさしいは間引いた物)
  const bonusNotes = ns.accents.map((n) => ({ ...n, used: false }));
  const releaseNotes = chart.notes1P.filter((n) => n.ch === CHANNELS.release).map((n) => ({ ...n, used: false }));
  const charges = chart.charges.map((c) => ({ ...c, phaseShot: false })); // 重なりは bms.js がつないである
  const sections = chart.sections.map((x) => ({ ...x }));
  const attacks = [];
  for (const n of ns.notes2P || chart.notes2P) { // VeryEasy は間引いた攻撃(D198)
    const def = attackDefs[n.obj];
    if (!def) continue; // 譜面チェックで警告済み
    const teleBeat = n.beat - def.telegraph;
    if (def.shape === 'seq') { // 順番に爆発する床(chart 3 章、D151):部分ごとの攻撃に分ける。予兆は全部いっしょ、着弾は stepBeats ずつ、順番の数字つき
      def.parts.forEach((pt, i) => {
        const b = n.beat + i * def.stepBeats;
        attacks.push({ def: { ...pt, name: def.name, telegraph: def.telegraph + i * def.stepBeats, side: def.side }, id: n.obj, impactBeat: b, impactTime: tm.beatToTime(b), teleBeat, teleTime: Math.max(-CONFIG.leadIn, tm.beatToTime(teleBeat)), geo: null, done: false, flash: 0, hitPlayer: false, sound: false, seq: { index: i + 1, count: def.parts.length }, bigMove: !!def.bigMove, safeAt: def.safeAt });
      });
      continue;
    }
    attacks.push({ def, id: n.obj, impactBeat: n.beat, impactTime: n.time, teleBeat, teleTime: Math.max(-CONFIG.leadIn, tm.beatToTime(teleBeat)), geo: null, done: false, flash: 0, hitPlayer: false, sound: false });
  }
  let droppedAttacks = 0;
  if (tempoNew()) for (let i = attacks.length - 1; i >= 0; i--) if (playerTurnInner(attacks[i].impactBeat)) { attacks.splice(i, 1); droppedAttacks++; } // こちらの番はボスが撃たない(D233)
  const st = {
    player: { x: START_POS.x, y: START_POS.y, hp: CONFIG.playerHp, face: 0, moving: false },
    boss: { hp: bossHp(), maxHp: bossHp(), shake: 0, trail: bossHp() },
    inSec: false, inChg: false, comboPop: 0, lastComboShown: 0,
    tank: { ...TANK_POS, hp: 1 },
    combo: 0, maxCombo: 0, n: 0, mp: 0, lastHurt: -999, mpFailAt: -999,
    groove: 0, // ノリの s(刻み・アクセントで +1、拍外で半分、被弾で 0)
    lastOffAt: -999, // 直前の攻撃の拍外の時刻(アクセント禁止の accentLockMs = 450 ms 用)
    mergeFrom: -999, // 今のまとまりの最初の攻撃の入力の時刻(同時押しのまとめ用)
    mpAtCharge: null, // 最初の貯めフェーズに入った時の MP
    allyAtkAt: -99, // 自機が最後に攻撃した時刻(部品の攻撃の見せ方、7.2 の 6)
    hpTrail: CONFIG.playerHp, hurtAt: -999, nPrev: 0, nChangedAt: -999, nDir: 0, hitStop: 0,
    cam: { x: START_POS.x, y: START_POS.y, zoom: 1, lx: 0, ly: 0, bossK: 0, maxStep: 0 }, // カメラ(camera 2 章)
    failed: null, // HP 0 になった時 { at }。負けは確定、曲は続ける
    judge: null, foot: null, popups: [], // judge = 頭上の文字(ACCENT・JUST・OFF)、foot = 足元の刻みの段階
    tier: 0, tierUpAt: -999, comboBreakAt: -999, bonusShown: 0, // HUD の倍率の段・コンボ切れの点滅・ゲージの表示
    tapNotes: ns.tapNotes.map((x) => ({ ...x, used: false, w: beatWeightOf(x.beat), turn: turnAtBeat(x.beat) })), // 刻みノート(アクセントと同じ時刻のものは除いてある)。w = 拍の強さ、turn = 掛け合いの番
    noteCount: ns.noteCount, // N(やさしいは間引いた後の数)
    m: 0, // ノーツ外カウント(曲の最後まで減らない)
    offTimes: [], // 連打のノーツ外を出した時刻(連打の連鎖用)
    prevAttackAt: -999, // 直前の攻撃の入力の時刻(連打のノーツ外か見る用)
    prevAttackWasOff: false, prevOffAt: -999, // 直前の攻撃の入力がノーツ外だったか、直前のノーツ外の時刻
    bonusNotes, releaseNotes, charges, sections, attacks,
    charging: null, // { start, kind: 'normal' | 'phase' | 'bonus', phase, slot, shakeAt, ahead = 頭が来たら替わる物, seen = 早押しの待ちで貯めを見せ始めた時刻 }
    abilWait: null, // 早押しの待ち { start, ahead = { kind, at, phase | slot }, shakeAt }(版 0.0.9、N-43)。charging と別:自動取りは頭が来てから
    areas: null, // ボーナスの場所 { at, until, k, spots }(版 0.0.10、N-41)
    abilBlockAt: -999, // 敵の番で押せなかった時刻
    moveMissAt: -999, // 移動の側のタップが合わなかった時刻(版 0.0.9、N-39)
    pausedAt: null, countdown: null,
    songEnd: computeSongEnd(),
    t: -CONFIG.leadIn, lastFrame: performance.now(),
    result: null,
    stats: {
      dmg: 0, dmgAfterFail: 0, dmgAfterBreak: 0, hurtAfterBreak: 0, // 撃破後のダメージ・被弾(D174)
      grades: { PERFECT: 0, GREAT: 0, GOOD: 0, OFF: 0 }, // 攻撃の段階
      releaseGrades: { PERFECT: 0, GREAT: 0, GOOD: 0, OFF: 0 }, // リリースの段階
      beats: 0, accents: 0, accentTotal: bonusNotes.length, offs: 0, doubles: 0, locked: 0, merged: 0,
      releases: { just: 0, quarter: 0, loose: 0, bonus: 0 }, maxN: 0, hurt: 0,
      area: { made: 0, taken: 0, dmg: 0 }, // ボーナスの場所:まいた回数・取った数・追加のダメージ
      bonus: { total: 0, pressed: 0, released: 0, dmg: [] }, // ボーナスノーツ(D189):数・押せた・◎ で離せた・1 回ごとの与ダメ
      stock: { hit: 0, miss: 0, auto: 0, zoneExit: 0, spent: 0, spentZone: 0, fumbles: 0, stockDmg: 0, zoneDmg: 0, zoneEmpty: 0, zoneEmptyDmg: 0, zoneTail: 0, autoDmg: 0, mpSpent: 0, mpDmg: 0, keepMiss: 0, keep: {} }, // ストック(T30):増えた(合わせた・見逃した・自動・区域を出た)・使った(区域の外 / 中)・ファンブル・ダメージ
      devs: [], // 当たった攻撃の符号つきのずれ(秒。負 = 早い = FAST)
      multSum: 0, multCount: 0, // 攻撃の判定ごとの倍率の平均用
      mInc: { 1: 0, 2: 0, 4: 0 }, // m の増え方ごとの回数(+1 連打ミス / +2 強 / +4 最強)
      rapidOffs: 0, // 連打のノーツ外(一番近いノーツがもう取ってあった)の回数(D110)
      hold: { total: ns.tapNotes.filter((x) => x.hold).length, started: 0, released: 0, lost: 0 }, // 長押し:押し始めた・離せた・離し損ね
      nSum: 0, comboBreaks: 0, // 攻撃の判定ごとの n の平均用、ノーツ外でコンボが切れた回数
      mOverAt: null, floorAt: null, // m が猶予を超えた時刻、倍率が下限に届いた時刻
    },
    pendingCounters: [], // 押したが着弾がまだのカウンター
    holding: null, // 押している長押し { note, end, sec }
    turnK: 0, turnKind: null, turnKAt: null, // 番ごとの画面:-1 = 敵の番 … 1 = こちらの番(callresponse 9 章)
  };
  st.droppedAttacks = droppedAttacks;
  markCounters(st);
  applyTempoNotes(st); // 敵の番は緑だけ(D230)
  markGreens(st);
  st.graze = { pend: 0, beats: new Set(), lostAt: -999, lost: 0, gainAt: -999, gain: 0 }; // かすり(D232):番の終わりにまとめて入れる MP
  st.stats.graze = { count: 0, mp: 0, lost: 0 };
  st.stock = 0; st.zones = (ns.zones || chart.zones || []).map((z) => ({ ...z, exited: false })); // 攻撃回数(ストック)と連打区域(stock.md、D205・D208)
  st.bonusSlots = (ns.bonusSlots || chart.bonusSlots || []).map((x) => ({ ...x, used: false })); st.stats.bonus.total = st.bonusSlots.length; // ボーナスノーツ(D189)
  try { if (lowCam()) st.cam.y = camLowY(st.cam, st.player.y); } catch {} // スマホの縦は始まりから下寄りに(読み込みの最初は MOBILE がまだ無い)
  camClamp(st.cam, st.player.y); // 始まりからフィールドの端に合わせておく(最初のフレームで画面が跳ねないように)
  return st;
}

// ---------- カメラ(camera.md、D153〜D155)----------
// カメラの中心 S.cam.{x, y}(フィールドの座標)とズーム S.cam.zoom。ARENA(800×500)に映す
let camForce = null; // ボットで「動く / 固定」を決め打ち
function cameraOn() {
  if (camForce !== null) return camForce;
  if (CAMERA_Q === 'off') return false;
  if (CAMERA_Q === 'on') return true;
  return lsGet('mockCamera') !== 'off';
}
function setCamera(on) { lsSet('mockCamera', on ? 'on' : 'off'); }
const fitZoom = () => Math.min(VIEW.w / FIELD.w, VIEW.h / FIELD.h); // フィールド全体が入るズーム(?camera=off)
// 描く時のカメラ(V004-design 1.4・3.4):論理のカメラ S.cam(追う所・camClamp・camLowY は今のまま)に、
//  視点の下げ(床の縦を sy に縮める。プレイヤーの映る高さは変えない)とカメラの寄せ(ズーム + ボスの方へずらす)を足した物。
//  座標の変え方はここ 1 か所:{ x, y = 中心, zx = 横の倍率, zy = 縦の倍率, sy = 床の縦の縮み }
function camR(c = S.cam) {
  const r = camRFlat(c);
  if (S && c === S.cam && S.tc && cameraOn()) r.tc = S.tc; // 寝たカメラ(版 0.0.5)の間は遠近の写し(tcProj)を付ける
  return r;
}
// 平らな(真上から見る)カメラ。寝たカメラはこれを土台に、プレイヤーの映る所と大きさを合わせて作る(makeTilt)
function camRFlat(c = S.cam) {
  if (!S || c !== S.cam || !cameraOn()) return { x: c.x, y: c.y, zx: c.zoom, zy: c.zoom, sy: 1 }; // カメラ固定では下げ・寄せを足さない(1.4。レビュー 1)
  const d = S.lowD || 0, sy = 1 - d, pu = S.punchNow || { z: 0, ox: 0, oy: 0 };
  const z = c.zoom * (1 + 0.27 * d) * (1 + pu.z), py = S.player.y;
  // 寄せでプレイヤーが窓の下から 40 px より下へ行かないように、ずらしを抑える(寄せの前より下へは押さない。レビュー 4)
  const y0 = py - (py - c.y) / sy, zy = z * sy, yMin = Math.min(y0, py - (VIEW.h / 2 - 40) / zy);
  return { x: c.x + pu.ox, y: Math.max(yMin, y0 + pu.oy), zx: z, zy, sy };
}
const camSy = () => (S ? 1 - (S.lowD || 0) : 1); // 画面の縦の倍率(床の縦の縮み)
// フィールドの座標 → 窓の座標(ARENA の左上が 0)
function toScreen(x, y, r = camR()) {
  if (r.tc) { const q = tcProj(r.tc, x, y); return q.ok ? q : tcBehind(r.tc, x, y); } // カメラの後ろの点は、自キャラから見たフィールドの向きのずっと先
  return { x: VIEW.w / 2 + (x - r.x) * r.zx, y: VIEW.h / 2 + (y - r.y) * r.zy };
}
let TEXT_SY = 1; // カメラの中の文字は縮めない(1.4):文字を描く時だけその点を中心に縦を 1 / sy 倍に戻す
function camApply() {
  const r = camR();
  g.translate(VIEW.w / 2, VIEW.h / 2); g.scale(r.zx, r.zy); g.translate(-r.x, -r.y);
  viewScale *= r.zx; // 文字の最小の大きさ(minPx)もズームの分
}
// 画面に映るフィールドの範囲 { x0, y0, x1, y1 }(描く時のカメラ)
function camView(c = S.cam) { const r = camR(c); if (r.tc) return tcView(r.tc); const hw = VIEW.w / 2 / r.zx, hh = VIEW.h / 2 / r.zy; return { x0: r.x - hw, y0: r.y - hh, x1: r.x + hw, y1: r.y + hh }; }
// ---------- 寝たカメラ(版 0.0.5、N-21、設計書 1.2〜1.5)----------
// ピンホールのカメラ。いつも北(画面の上 = フィールドの上)を向き、横には回らない。傾き d(0〜1)で下を向く角 φ = 90° −(90° − φ1)× d。
// 自キャラの足元を、平らなカメラ(camRFlat)と同じ画面の所・同じ大きさに写す(回る中心 = 足元)。d = 0 は真上から = 今の描き方と同じ写り。
// 座標:X 右・Y 南(画面の下)・Z 上。前 fwd = (0, −cosφ, −sinφ)、上 up = (0, −sinφ, cosφ)、右 = (1, 0, 0)
const TILT_FOOT_GAP = 24; // 足元と水平線の間の最小(窓の px)
// a = 狙う量(0〜1、版 0.0.6 の N-23)、s = 予兆の弱め(0〜1)。a = 0 は 0.0.5 と同じ写し
function makeTilt(d, a = 0, s = 0) {
  const r = camRFlat(S.cam), P = S.player;
  let f = VIEW.h / 2 / Math.tan(CONFIG.tiltFov * Math.PI / 360), zf = 1;
  const cx = VIEW.w / 2, cy = VIEW.h / 2;
  const phi1 = Math.atan((0.5 - CONFIG.horizon) * VIEW.h / f); // d = 1 で水平線が窓の上から horizon の所に来る角
  let ax = cx + (P.x - r.x) * r.zx, ay = cy + (P.y - r.y) * r.zy; // 足元の画面の所
  const Dp = f / r.zx; // 奥行き(f / zoom で大きさが今と同じ)
  if (a > 0) ({ ax, ay, f, zf } = aimFoot(d, a, s, P, f, cx, cy, phi1, ax, ay, Dp)); // 狙う段は焦点を伸ばす(足元の所は ax, ay に保つ)
  // 足元が水平線より TILT_FOOT_GAP px 下に残る一番大きな傾きまでにする(大技の予兆の寄せで足元が窓の上へ行った時も、平ら ↔ 寝たが跳ばずに浅くなる。V005-debug の B)
  const phiMin = Math.atan((cy - ay + TILT_FOOT_GAP) / f), dMax = (Math.PI / 2 - phiMin) / (Math.PI / 2 - phi1);
  d = Math.min(d, dMax);
  if (!(d >= 1e-3)) return null;
  const phi = Math.PI / 2 - (Math.PI / 2 - phi1) * d, sn = Math.sin(phi), cs = Math.cos(phi);
  const u = (ax - cx) / f * Dp, w = (ay - cy) / f * Dp;
  const C = { x: P.x - u, y: P.y - (-Dp * cs + w * sn), z: Dp * sn + w * cs };
  if (!(C.z > 1e-6) || ![f, sn, cs, C.x, C.y, C.z].every(Number.isFinite)) return null; // 足元が水平線より上に来る(寄せで窓の上へ出た等)時は寝かせない
  return { d, f, cx, cy, sn, cs, C, h: C.z, Dp, ax, ay, zoom: r.zx * zf, near: Dp * 0.05, yh: cs > 1e-9 ? cy - f * sn / cs : -Infinity, aim: a };
}
// ---------- 狙う段(版 0.0.6、N-23、設計書 1.3・D252)----------
// 寝た後、ゆっくり敵の方へ寄りながらズームする。足元を写す画面の所 (ax, ay) と焦点 f を a に合わせて動かす。
//  ズームは焦点を伸ばす形(ボスも自キャラも zf 倍)。設計書 1.3 の「奥行き Dp を縮める(カメラが足元へ近づく)」形では、
//  遠いボスがほとんど大きくならなかった(縦長で 1.01 倍)ので替えた(V006-5 の報告 1、おすすめで決めた)
const AIM_DELAY = 0.3; // 押してから狙い始めるまで(秒)
const AIM_EDGE = 24; // 自キャラの足元と頭を窓の縁からこれだけ内に(窓の px)
const AIM_FOOT_MAX = 0.86; // 足元はこれより下(窓の上からの割合)へ寄せない
const AIM_BOSS_Y = 1 / 3; // ボスの立つ点をここ(窓の上からの割合)まで上から下ろしてよい
const AIM_TELE_ZOOM = 0.1; // 予兆がある間のズームの効きの上限(1.1 倍)
// 自キャラの頭の高さ(フィールドの px):絵の背(部品の info.height。積み上げの絵は寝た分 hk 倍に伸びる、平たい絵は伸びない)+ 足元の 9)× meScale(レビュー V006-9 の指摘 5、設計書 1.4)
const aimHead = (hk) => { const i = playerArt.info || {}, h = Number.isFinite(i.height) ? i.height : 28.5; return ((i.stretch === false ? h : h * hk) + 9) * (CONFIG.meScale || 1); };
function aimFoot(d, a, s, P, f, cx, cy, phi1, ax, ay, Dp) {
  const za = Math.max(0, (CONFIG.aimZoom || 1) - 1) * a, zf = 1 + za * (1 - s) + Math.min(za, AIM_TELE_ZOOM) * s; // 大きさ:焦点を zf 倍
  const ah = a * (1 - 0.5 * s); // 横・縦の寄せ(予兆の間は半分)
  f *= zf;
  // 横:ボスの立つ点が窓の真ん中に来る足元の x(北向きで横に回らないので傾きに関係しない)
  const axB = cx + (P.x - BOSS_POS.x) * f / Dp;
  ax += (axB - ax) * ah;
  // 縦:足元を下げる(カメラが敵の方へ進む)と、ボスが下に映る。ボスが窓の上 1/3 に来る所まで、足元は 86 % まで
  const phi = Math.PI / 2 - (Math.PI / 2 - phi1) * d, sn = Math.sin(phi), cs = Math.cos(phi);
  const bossY = (y) => { const w = (y - cy) / f * Dp, Cy = P.y - (-Dp * cs + w * sn), Cz = Dp * sn + w * cs, dy = BOSS_POS.y - Cy, dep = -dy * cs + Cz * sn; return dep > 1e-6 ? cy + f * (dy * sn + Cz * cs) / dep : Infinity; };
  const yLo = ay, yHi = Math.max(ay, AIM_FOOT_MAX * VIEW.h), want = AIM_BOSS_Y * VIEW.h;
  let yT = yLo;
  if (bossY(yLo) < want) {
    if (bossY(yHi) <= want) yT = yHi;
    else { let lo = yLo, hi = yHi; for (let i = 0; i < 16; i++) { const m = (lo + hi) / 2; if (bossY(m) < want) lo = m; else hi = m; } yT = lo; }
  }
  ay += (yT - ay) * ah;
  return { ax, ay, f, zf };
}
// 守る事(設計書 1.3 の 1):自キャラの足元と頭が窓の縁から AIM_EDGE 以上内。3(足元と水平線の間)は makeTilt の dMax が守る
function aimSafe(T) {
  const k = T.f / T.Dp, hw = 24 * k, head = aimHead(1 + TILT_HK * T.d) * k;
  return T.ax - hw >= AIM_EDGE && T.ax + hw <= VIEW.w - AIM_EDGE && T.ay + 6 * k <= VIEW.h - AIM_EDGE && T.ay - head >= AIM_EDGE;
}
// 今の狙う量で寝たカメラを作る。守る事に当たる時は、当たらない一番大きな a に下げる(a に対して続いた値なので、縁でがたつかない)
function makeTiltAim(d) {
  const a = S.aimD || 0, s = S.aimSoft || 0;
  if (!(a >= 1e-3)) { S.aimE = 0; S.aimCap = 1; return makeTilt(d); } // 0.0.5 と同じ道
  const T1 = makeTilt(d, a, s);
  if (T1 && aimSafe(T1)) { S.aimE = a; S.aimCap = 1; return T1; }
  let lo = 0, hi = a, best = null;
  for (let i = 0; i < 10; i++) { const m = (lo + hi) / 2, T = makeTilt(d, m, s); if (T && aimSafe(T)) { lo = m; best = T; } else hi = m; }
  S.aimE = best ? lo : 0; S.aimCap = S.aimE;
  return best || makeTilt(d);
}
// 床の点 (X, Y) を窓の座標へ。k = その点の横の倍率(立て札の大きさ)、ky = 縦の倍率(床の縮み)。ok = カメラの前
function tcProj(T, X, Y) {
  const dy = Y - T.C.y, depth = -dy * T.cs + T.h * T.sn;
  if (!(depth > T.near)) return { x: NaN, y: NaN, k: 0, ky: 0, ok: false };
  return { x: T.cx + T.f * (X - T.C.x) / depth, y: T.cy + T.f * (dy * T.sn + T.h * T.cs) / depth, k: T.f / depth, ky: T.f * T.h / (depth * depth), ok: true };
}
const tcDepth = (T, Y) => -(Y - T.C.y) * T.cs + T.h * T.sn;
// 窓の y の行に写る床の Y(水平線より上は -Infinity)
function tcRowY(T, sy) { const m = (sy - T.cy) / T.f, den = T.sn + m * T.cs; return den > 1e-9 ? T.C.y + T.h * (m * T.sn - T.cs) / den : -Infinity; }
// カメラの後ろの点:自キャラの足元から見たフィールドの向きに、窓のずっと外の点を返す(画面の外の三角の向き用、設計書 1.5)
function tcBehind(T, X, Y) { const dx = X - S.player.x, dy = Y - S.player.y, l = Math.hypot(dx, dy) || 1; return { x: T.ax + dx / l * 1e4, y: T.ay + dy / l * 1e4, k: 0, ky: 0, ok: false }; }
// 見えるフィールドの範囲(台形を囲む四角)。tilt = 画面の座標で比べる印(tcBoxOnScreen)
function tcView(T) {
  const yb = VIEW.h, yt = Math.max(0, T.yh + 2), Yn = tcRowY(T, yb), Yf = Math.max(tcRowY(T, yt), -4 * FIELD.h);
  const kn = T.f / tcDepth(T, Yn), kf = T.f / tcDepth(T, Yf), xs = (k) => [T.C.x - T.cx / k, T.C.x + (VIEW.w - T.cx) / k];
  const [a0, a1] = xs(kn), [b0, b1] = xs(kf);
  return { x0: Math.min(a0, b0), x1: Math.max(a1, b1), y0: Yf, y1: Yn, tilt: T };
}
// 床の四角 b が窓に入るか(カメラの前の所だけを写して、囲む四角で比べる)
function tcBoxOnScreen(T, b) {
  const yMax = T.C.y + (T.h * T.sn - T.near) / T.cs; // これより南はカメラの後ろ
  const y0 = b.y0, y1 = Math.min(b.y1, T.cs > 1e-9 ? yMax : Infinity);
  if (!(y1 > y0)) return false;
  let x0 = Infinity, x1 = -Infinity, s0 = Infinity, s1 = -Infinity;
  for (const [X, Y] of [[b.x0, y0], [b.x1, y0], [b.x0, y1], [b.x1, y1]]) { const q = tcProj(T, X, Y); if (!q.ok) continue; x0 = Math.min(x0, q.x); x1 = Math.max(x1, q.x); s0 = Math.min(s0, q.y); s1 = Math.max(s1, q.y); }
  return x1 > 0 && x0 < VIEW.w && s1 > 0 && s0 < VIEW.h;
}
// 四角が見えるか(寝たカメラでは画面の座標で)
const inView = (b, view) => (view.tilt ? tcBoxOnScreen(view.tilt, b) : boxHit(b, view));
// 立つ物の足元 (fx, fy) からずれた点 (x, y) の窓の座標(立て札:足元の倍率でそのまま)
function toScreenStand(x, y, fx, fy, r = camR()) {
  if (!r.tc) return toScreen(x, y, r);
  const q = tcProj(r.tc, fx, fy); if (!q.ok) return tcBehind(r.tc, fx, fy);
  return { x: q.x + (x - fx) * q.k, y: q.y + (y - fy) * q.k, k: q.k };
}
// 立て札:足元 (x, y) を写した所に、その近さの大きさで fn() を描く(fn はフィールドの座標で描く)
let TILT = null; // drawArena の間の寝たカメラ(null = 平らなカメラ)
function standAt(x, y, fn) {
  if (!TILT) { fn(); return; }
  const q = tcProj(TILT, x, y); if (!q.ok) return;
  const vs = viewScale; g.save(); g.translate(q.x, q.y); g.scale(q.k, q.k); g.translate(-x, -y); viewScale = vs * q.k;
  try { fn(); } finally { g.restore(); viewScale = vs; }
}
function camClamp(c, py = S?.player?.y) {
  const hw = VIEW.w / 2 / c.zoom, hh = VIEW.h / 2 / c.zoom;
  c.x = hw * 2 >= FIELD.w ? FIELD.w / 2 : Math.max(hw, Math.min(FIELD.w - hw, c.x));
  // カメラが動く時は下の端より先も映す(プレイヤーを下寄りに保つため、portrait 3 章・camera 2 章、D170・D182)
  // 上の端も、プレイヤーを目標の高さ(縦 86 %・横 70 %)に置くのに要る分だけ先を映す(D183)。左右は今のまま止まる
  if (lowCam()) { const top = py == null ? hh : Math.min(hh, c.fitNow ? camLowYAt(c, py, CONFIG.bossFit) : camLowY(c, py)); /* ボス入れ(N-6)の間はその高さまで */ c.y = hh * 2 >= FIELD.h ? Math.max(Math.min(FIELD.h / 2, top), c.y) : Math.max(top, c.y); }
  else c.y = hh * 2 >= FIELD.h ? FIELD.h / 2 : Math.max(hh, Math.min(FIELD.h - hh, c.y));
}
// プレイヤーを下寄りに映すか(カメラが動く時は縦も横も。D182 で横向き〈PC・スマホ〉にも広げた)
const lowCam = () => cameraOn();
// プレイヤーを映す高さ(窓の上からの割合):縦 0.86・横向き 0.70(D182)。?anchor= で決め打ち
const LAND_ANCHOR = 0.70;
const camAnchor = () => ANCHOR_Q ?? (MOBILE.on && MOBILE.portrait ? PORTRAIT.anchor : LAND_ANCHOR);
// プレイヤーが窓の上から camAnchor() の所に映るカメラの中心の y(前は「大きな輪の下端が窓の下の縁の 8 px 上」、D170)
function camLowY(c, py) { return py - (camAnchor() - 0.5) * VIEW.h / c.zoom; }
// 輪の下端から窓の下の縁まで(縦は CSS px、横向きは画面の座標 800×500 の px。負なら輪が窓の下の縁で切れている)
function ringGapPx(c = S.cam, py = S.player.y) { const r = camR(c); return (VIEW.h / 2 - (py - r.y) * r.zy - PORTRAIT.ringR * r.zy) * (MOBILE.on && MOBILE.portrait ? MOBILE.s : 1); }
// タンクの後ろの安全帯の真ん中(大技の予兆の間に画面に入れる)
function shadowCenter(a) { const ang = Math.atan2(TANK_POS.y - BOSS_POS.y, TANK_POS.x - BOSS_POS.x), L = a.def.length / 2; return { x: TANK_POS.x + Math.cos(ang) * L, y: TANK_POS.y + Math.sin(ang) * L }; }
function updateCamera(dt, t) {
  const c = S.cam, p = S.player, mob = MOBILE.on;
  if (!cameraOn()) { c.zoom = fitZoom(); c.x = FIELD.w / 2; c.y = FIELD.h / 2; S.lowD = 0; S.tiltD = 0; S.aimD = 0; S.aimSoft = 0; S.tc = null; S.punch = null; S.punchNow = null; return; } // 途中で固定に替えた時も下げ・寄せを残さない(レビュー 1)
  const live = S.attacks.filter((a) => !a.done && t >= a.teleTime && a.geo);
  const shadow = live.find((a) => a.def.shape === 'tankshadow');
  const big = !shadow && live.find((a) => bigSafePoint(a)); // 大移動の予兆の間も大技と同じに(camera 2 章、D160)
  // 先読み:進む向き × 120 px(スマホ 90)。止まると 0.6 秒かけて 0 へ。予兆の間は半分
  // スマホの縦は横 60・縦 110 px(窓が縦に長いので縦の先を広く、portrait 3 章)
  const por = mob && MOBILE.portrait, look = por ? 110 : mob ? 90 : 120, lookX = por ? 60 : look;
  if (p.moving && (p.mvx || p.mvy)) { const l = Math.hypot(p.mvx, p.mvy) || 1; c.lx = p.mvx / l * lookX; c.ly = p.mvy / l * look; }
  else { const k = Math.max(0, 1 - dt * (1 / 0.6)); const m = Math.hypot(c.lx, c.ly); if (m > 0) { const nm = Math.max(0, m - look * dt / 0.6); c.lx *= nm / m; c.ly *= nm / m; } }
  const lf = live.length ? 0.5 : 1;
  // ズーム:ボスとの距離で(≤ 250 px で 1.15、≥ 650 px で 0.9)。予兆の間は 1.0 まで、大技の予兆の間は 0.85。スマホは × 0.9
  const d = Math.hypot(p.x - BOSS_POS.x, p.y - BOSS_POS.y), u = Math.max(0, Math.min(1, (d - 250) / 400));
  let z = 1.15 + (0.9 - 1.15) * (u * u * (3 - 2 * u));
  if (live.length) z = Math.min(z, 1.0);
  if (shadow || big) z = 0.85;
  if (mob) z *= 0.9;
  // N-6(1.3、案 A):横向きで予兆が 1 つも無い間は、ボスの絵の上の端が窓の上から 40 px に入るまでカメラを上げてよい(プレイヤーは窓の上から bossFit より下には映さない)。ズームの下限もこの時だけ 0.80
  const fit = bossFitOn(live, frozen0(t)), fitTop = BOSS_POS.y - 1.6 * BOSS_R * bossK();
  const [zMin, zMax] = mob || fit ? [0.8, mob ? 1.1 : 1.2] : [0.85, 1.2];
  if (fit && p.y > fitTop) z = Math.min(z, Math.max(zMin, (CONFIG.bossFit * VIEW.h - 40) / (p.y - fitTop)));
  z = Math.max(zMin, Math.min(zMax, z));
  c.zoom += (z - c.zoom) * (1 - Math.exp(-dt / 0.6));
  // 動けない時(貯めフェーズ・カウントダウン)はカメラも動かさない
  const frozen = frozen0(t);
  c.fitNow = fit;
  const lowY = (py) => (fit ? camLowYAt(c, py, CONFIG.bossFit) : camLowY(c, py)); // プレイヤーの映る高さの下限(ボス入れの間は bossFit)
  if (!frozen) {
    // ボス寄せ:自機からボスへの向きに距離の 0.2 倍(最大 150 px。スマホ 0.3 倍・最大 200 px、D156)
    // スマホの縦は PC と同じ 0.2 倍・最大 150 px(portrait 3 章、D166)
    const bk = por ? PORTRAIT.bossK : mob ? 0.3 : 0.2, bmax = por ? PORTRAIT.bossMax : mob ? 200 : 150, bdx = BOSS_POS.x - p.x, bdy = BOSS_POS.y - p.y, bd = Math.hypot(bdx, bdy), bl = Math.min(bmax, bd * bk);
    let tx = p.x + c.lx * lf + (bd > 0 ? bdx / bd * bl : 0), ty = p.y + c.ly * lf + (bd > 0 ? bdy / bd * bl : 0);
    const low = lowCam();
    // プレイヤーを下寄りの位置に(縦 86 %・横向き 70 %、D182)。上向きの先読み・ボス寄せはここで止まり、下向きの先読みでは上がってよい(D170)
    if (low) ty = Math.max(camLowY(c, p.y), camLowY(c, p.y) + c.ly * lf + (bd > 0 ? bdy / bd * bl : 0));
    if (low && fit) ty = Math.max(lowY(p.y), Math.min(ty, fitTop - 40 / c.zoom + VIEW.h / 2 / c.zoom));
    if (shadow || big) { // 安全帯・安全な所が画面に入るように
      const sc = shadow ? shadowCenter(shadow) : bigSafePoint(big), hw = VIEW.w / 2 / c.zoom - 60, hh = VIEW.h / 2 / c.zoom - 60;
      tx = Math.max(sc.x - hw, Math.min(sc.x + hw, tx)); ty = Math.max(sc.y - hh, Math.min(sc.y + hh, ty));
    }
    const ox = c.x, oy = c.y, k = 1 - Math.exp(-dt / 0.35);
    c.x += (tx - c.x) * k; c.y += (ty - c.y) * k;
    // 下へ動く時はなめらかさを待たずに付いて行く(輪の下端をレーンにかけない)。大技・大移動の予兆の間は安全な所を見せる方を先に(D162)
    // 予兆の後などカメラ側が離れていた時は、跳ばずに速めに戻す(自機が下へ動いた分 + 400 フィールド px/秒。1 フレームの動きを窓の幅の 2 % 以下に)
    if (low && !shadow && !big) { const ly0 = lowY(p.y); if (c.y < ly0) c.y = Math.min(ly0, c.y + Math.max(0, p.y - (c.prevPy ?? p.y)) + PORTRAIT.catchUp * dt); }
    camClamp(c);
    camCapStep(c, ox, oy, dt, t);
  } else {
    // 動けない時もズームが変わるので、縦は輪の下端をレーンにかけない分だけ動かす
    const ox = c.x, oy = c.y;
    if (lowCam() && !shadow && !big) { const ly0 = camLowY(c, p.y); if (c.y < ly0) c.y = Math.min(ly0, c.y + PORTRAIT.catchUp * dt); }
    camClamp(c);
    camCapStep(c, ox, oy, dt, t);
  }
  c.prevPy = p.y;
  updateCamFx(dt, t, live.length > 0 && !!(shadow || big), live.length > 0);
}
function frozen0(t) { return inCharge(t) || phase === 'countdown'; }
// プレイヤーが窓の上から anchor の所に映るカメラの中心の y
function camLowYAt(c, py, anchor) { return py - (anchor - 0.5) * VIEW.h / c.zoom; }
// N-6 のボス入れをするか:横向き(PC・横のスマホ)・カメラが動く・予兆が 1 つも無い・動ける時
function bossFitOn(live, frozen) { return CONFIG.bossFit != null && lowCam() && !(MOBILE.on && MOBILE.portrait) && !live.length && !frozen && ANCHOR_Q == null; }
// 視点の下げ(N-14)と寄せ(3.4)を進める。bigTele = 大技・大移動の予兆の間(安全な所を見せている間、D162)
function updateCamFx(dt, t, bigTele, anyTele = false) {
  // 視点の下げ:押している間 d = low × smoothstep(h / lowsec)。離したら時定数 0.25 秒で 0 へ。カメラ固定では 0、揺れを減らす設定では半分。大技の予兆の間は新しく下げない(下がった分は保つ)
  const low = cameraOn() && CONFIG.tiltOff ? (CONFIG.lowView || 0) * (REDUCED_MOTION ? 0.5 : 1) : 0; // 版 0.0.5 は寝たカメラに置き換えた。?tilt=off の時だけ前の下げ
  const ch = S.charging;
  let want = 0;
  if (low > 0 && ch) { const u = Math.min(1, Math.max(0, (t - ch.start) / (CONFIG.lowSec || 1.2))); want = low * u * u * (3 - 2 * u); }
  const d0 = S.lowD || 0;
  if (want >= d0) S.lowD = bigTele ? d0 : Math.min(want, d0 + dt * low * 1.5 / (CONFIG.lowSec || 1.2)); // 上がる速さの上限 = smoothstep の一番急な所(予兆の後に跳ばない。レビュー V005 の 1)
  else S.lowD = ch && bigTele ? d0 : want + (d0 - want) * Math.exp(-dt / 0.25);
  if (S.lowD < 1e-4) S.lowD = 0;
  // 寝たカメラ(N-21、設計書 1.3):押している間 d = tilt × smoothstep(h / tiltsec)。離したら時定数 0.25 秒で 0 へ(1 秒で 0.02 未満、1.6 の 5)。
  //  カメラ固定では 0、揺れを減らす設定では上限が半分。大技・大移動の予兆の間は新しく傾けない(傾いた分は保つ)
  const tmax = cameraOn() && !CONFIG.tiltOff ? (CONFIG.tilt || 0) * (REDUCED_MOTION ? 0.5 : 1) : 0;
  let tw = 0;
  if (tmax > 0 && ch) { const u = Math.min(1, Math.max(0, (t - ch.start) / (CONFIG.tiltSec || 1.2))); tw = tmax * u * u * (3 - 2 * u); }
  const e0 = S.tiltD || 0;
  if (tw >= e0) S.tiltD = bigTele ? e0 : Math.min(tw, e0 + dt * tmax * 1.5 / (CONFIG.tiltSec || 1.2)); // 寝る速さの上限 = smoothstep の一番急な所。大技の予兆の間に押し続けても、終わった時に 1 フレームで倒れない(レビュー V005 の 1)
  else S.tiltD = ch && bigTele ? e0 : tw + (e0 - tw) * Math.exp(-dt / 0.25);
  if (!(S.tiltD >= 1e-3)) S.tiltD = 0; // NaN も 0 に
  // 狙う段(版 0.0.6、N-23、設計書 1.3):押している間 a = aim × smoothstep((h − 0.3) / aimsec)。離したら時定数 0.25 秒で 0 へ。
  //  上がる速さの上限は傾きと同じ形。大技・大移動の予兆の間は新しく進めない(進んだ分は保つ)。ボスがいない・倒した・ボスが画面の外の時と、
  //  守る事に当たった時(aimCap)は、同じ速さの上限で下げる(その場で切らない)
  const amax = tmax > 0 ? (CONFIG.aim || 0) * (REDUCED_MOTION ? 0.5 : 1) : 0, asec = CONFIG.aimSec || 2.5;
  let aw = 0;
  if (amax > 0 && ch && S.tiltD > 0 && !S.broken && S.boss.hp > 0) {
    const T0 = makeTilt(S.tiltD), q = T0 ? tcProj(T0, BOSS_POS.x, BOSS_POS.y) : null;
    if (q && q.ok && q.x >= 0 && q.x <= VIEW.w && q.y >= 0 && q.y <= VIEW.h) { const u = Math.min(1, Math.max(0, (t - ch.start - AIM_DELAY) / asec)); aw = amax * u * u * (3 - 2 * u); }
  }
  aw = Math.min(aw, S.aimCap ?? 1);
  const a0 = S.aimD || 0, ast = dt * Math.max(amax, 0.5) * 1.5 / asec;
  if (aw >= a0) S.aimD = bigTele ? a0 : Math.min(aw, a0 + ast);
  else S.aimD = ch ? Math.max(aw, a0 - ast) : aw + (a0 - aw) * Math.exp(-dt / 0.25);
  if (!(S.aimD >= 1e-3)) S.aimD = 0; // NaN も 0 に
  // 予兆の弱め:予兆が 1 つでもある間は 1 へ、無い間は 0 へ(0.4 秒で。出入りで跳ばない)
  const sw = anyTele ? 1 : 0, s0 = S.aimSoft || 0;
  S.aimSoft = sw > s0 ? Math.min(sw, s0 + dt / 0.4) : Math.max(sw, s0 - dt / 0.4);
  // 寄せ:k は立ち上がりで 0 → 1、戻りで 1 → 0(どちらも ease-out)
  const pu = S.punch;
  let pk = 0;
  if (pu) { const e = S.t - pu.at; if (e < pu.rise) { const u = e / pu.rise; pk = 1 - (1 - u) * (1 - u); } else if (e < pu.rise + pu.fall) { const u = (e - pu.rise) / pu.fall; pk = (1 - u) * (1 - u); } else S.punch = null; }
  const c = S.cam, bdx = BOSS_POS.x - c.x, bdy = BOSS_POS.y - c.y, bl = Math.hypot(bdx, bdy) || 1;
  const want2 = pu && pk > 0 ? { z: pu.Z * pk, ox: bdx / bl * pu.P * pk / c.zoom, oy: bdy / bl * pu.P * pk / c.zoom } : { z: 0, ox: 0, oy: 0 };
  // 1 フレームの動き:寄せの分も含めて窓の幅の 2 % を超えない(寄せの分の動きを抑える)
  const prev = S.punchNow || { z: 0, ox: 0, oy: 0 };
  const lim = 0.02 * VIEW.w * 60 * Math.max(dt, 1e-3) / c.zoom, mv = Math.hypot(want2.ox - prev.ox, want2.oy - prev.oy) + Math.abs(want2.z - prev.z) * VIEW.w / 2 / c.zoom;
  const kk = mv > lim ? lim / mv : 1;
  S.punchNow = { z: prev.z + (want2.z - prev.z) * kk, ox: prev.ox + (want2.ox - prev.ox) * kk, oy: prev.oy + (want2.oy - prev.oy) * kk };
  S.tc = S.tiltD > 0 ? makeTiltAim(S.tiltD) : null; // 傾き 0 は今の描き方の道(設計書 1.5)。狙う段は 0.0.6
  // 描く時のカメラの 1 フレームの動き(1/60 秒あたりの画面の px。確かめ用)
  const r = camR(), q = toScreen(S.player.x, S.player.y, r), pq = c.prevScr;
  if (pq && dt > 0) { const st = Math.hypot(q.x - pq.x, q.y - pq.y) * (1 / 60) / dt; if (st > (c.maxStepR || 0) && Math.hypot(S.player.x - c.prevP.x, S.player.y - c.prevP.y) < 1e-6) c.maxStepR = st; }
  c.prevScr = q; c.prevP = { x: S.player.x, y: S.player.y };
}
// カメラの寄せ(3.4):kind = 'counter' | 'big'(大技の返し・連打の締めくくり) | 'break'。揺れを減らす設定・大技・大移動の予兆の間はしない
const PUNCH = { counter: { Z: 0.04, P: 16, rise: 0.08, fall: 0.35 }, big: { Z: 0.06, P: 24, rise: 0.08, fall: 0.35 }, break: { Z: 0.10, P: 40, rise: 0.1, fall: 0.6 } };
function camPunch(kind) {
  const m = CONFIG.punch || 0, P = PUNCH[kind];
  if (!(m > 0) || !P || calmFx() || !cameraOn()) return;
  if (S.attacks.some((a) => a.geo && !a.done && S.t >= a.teleTime && (a.def.shape === 'tankshadow' || bigSafePoint(a)))) return;
  if (S.punch && S.punch.Z >= P.Z * m && S.t - S.punch.at < S.punch.rise + S.punch.fall * 0.5) return; // 強い寄せの途中は弱い寄せで上書きしない
  S.punch = { at: S.t, Z: P.Z * m, P: P.P * m, rise: P.rise, fall: P.fall };
}
// ---------- 版 0.0.4 の演出(V004-design 3 章)----------
const juiceOn = () => CONFIG.juice !== false;
// ① フィールドの絵だけ ms 止める(D224 の仕組み。止めている間に重なったら長い方)
function holdField(ms) { if (juiceOn()) holdFieldRaw(ms); }
// 止めの本体(juice に関係なく。区域の押し D224 もここを通し、長い止めの途中で縮めない。レビュー 2)
function holdFieldRaw(ms) {
  if (!(ms > 0)) return;
  const until = S.t + ms / 1000;
  if (S.t < (S.fieldHoldUntil ?? -Infinity)) { S.fieldHoldUntil = Math.max(S.fieldHoldUntil, until); return; }
  S.fieldHoldT = S.t; S.fieldHoldUntil = until;
}
// ② ボスのつぶれと伸び・弾かれ・傾き(3.2)。新しい当たりが来たら今の強さと比べて大きい方
function bossSquash(A, knock = 0, tilt = 0) {
  if (!juiceOn() || !(A > 0)) return;
  const q = S.squash, ft = fieldT();
  const cur = q ? q.A * Math.exp(-(ft - q.at) / 0.06) : 0;
  if (A >= cur) S.squash = { at: ft, A, knock, tilt };
}
const fieldT = () => (S.t < (S.fieldHoldUntil ?? -Infinity) ? S.fieldHoldT : S.t); // フィールドの時刻(止めの間は進まない)
// ボスの絵の変形(フィールドの時刻 t で):{ s = つぶれ(>0 横)、kx・ky = 弾かれ(px)、rot = 傾き(rad) }
function bossDeform(t) {
  const q = S.squash, out = { s: 0, kx: 0, ky: 0, rot: 0 };
  if (!q) return out;
  const tau = t - q.at; if (tau < 0 || tau > 0.6) return out;
  out.s = q.A * Math.exp(-tau / 0.06) * Math.cos(2 * Math.PI * tau / 0.16);
  const kk = Math.max(0, 1 - tau / 0.15), half = calmFx() ? 0.5 : 1;
  const dx = BOSS_POS.x - S.player.x, dy = BOSS_POS.y - S.player.y, dl = Math.hypot(dx, dy) || 1;
  out.kx = dx / dl * q.knock * kk * half; out.ky = dy / dl * q.knock * kk * half;
  out.rot = (dx >= 0 ? 1 : -1) * q.tilt * Math.PI / 180 * kk * half; // 殴られた向きへ傾く(上が向こうへ)
  return out;
}
// 自機の背の伸び(3.2 の味方):アビリティを離した瞬間に 0.12 秒だけ 1.25 倍
const meStretch = (t) => { if (!juiceOn() || S.meStretchAt == null) return 1; const e = S.t - S.meStretchAt; return e >= 0 && e < 0.12 ? 1 + 0.25 * (1 - e / 0.12) : 1; };
// ③ 吸い込み(3.3):アクセントで MP が増えた時、ボスから MP のバーの端へ光の粒 3 個
function suckToMp() {
  if (!juiceOn()) return;
  const L = (S.suck ??= []);
  for (let i = 0; i < 3 && L.length < 12; i++) L.push({ at: S.t + 0.05 * i, from: null });
}
// 窓の座標を描く先の画素へ(今の変換で)
function devPt(x, y) { const m = g.getTransform?.(); if (!m || m.a === undefined) return { x, y, k: 1 }; return { x: m.a * x + m.c * y + m.e, y: m.b * x + m.d * y + m.f, k: Math.hypot(m.a, m.b) }; }
let hudPart = null; // 横のスマホで drawHud を何度か呼ぶ時、HP・MP の部分を描いている間 'mp'(MP のバーの場所を覚える所を 1 つにする)
// MP のバーの「今の量の端」を覚える(各配置の描く所から呼ぶ)
function markMpTip(x, y) { S.mpTip = devPt(x, y); }
// MP の表示の弾み(粒が入るたび 0.15 秒だけ 1.15 倍)
const mpBounce = () => { const e = S.t - (S.mpBounceAt ?? -9); return juiceOn() && e >= 0 && e < 0.15 ? 1 + 0.15 * (1 - e / 0.15) : 1; };
function drawSuck() {
  const L = S.suck; if (!L || !L.length || !S.mpTip) return;
  g.save(); g.setTransform(1, 0, 0, 1, 0, 0);
  for (const q of L) {
    if (S.t < q.at) continue;
    if (!q.from) q.from = S.bossOutNow && S.bossCueDev ? { ...S.bossCueDev } : S.bossDev ? { ...S.bossDev } : { ...S.mpTip };
    const to = S.mpTip, u = Math.min(1, (S.t - q.at) / 0.45), e = u * u; // 出だしは遅く、着く前に速く
    const mx = (q.from.x + to.x) / 2, my = (q.from.y + to.y) / 2, dx = to.x - q.from.x, dy = to.y - q.from.y, dl = Math.hypot(dx, dy) || 1;
    const cx = mx - dy / dl * dl * 0.35, cy = my + dx / dl * dl * 0.35; // 線に垂直に距離の 0.35 倍
    const x = (1 - e) * (1 - e) * q.from.x + 2 * (1 - e) * e * cx + e * e * to.x, y = (1 - e) * (1 - e) * q.from.y + 2 * (1 - e) * e * cy + e * e * to.y;
    const r = 2.5 * (to.k || 1);
    g.globalCompositeOperation = LIGHT_OP; g.fillStyle = C.gold; g.globalAlpha = 0.95;
    g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
    if (u >= 1) { q.done = true; S.mpBounceAt = S.t; }
  }
  g.restore();
  S.suck = L.filter((q) => !q.done);
}
// ---------- N-17 撃破の流れ(V004-design 3.5):白く止まる → ふくらんで砕ける → 崩れて沈む(約 1.2 秒)----------
// τ は倒した瞬間からのフィールドの時刻(止めの間は進まない)。曲・予兆・ノーツ・味方は実時間のまま
function startBreakFx() {
  holdField(teleActive() ? CONFIG.hitStopMs.breakTele : CONFIG.hitStopMs.break);
  S.breakFx = { at: S.t, burst: false, dust: false };
  audio?.sfx('break'); // 撃破専用の音(3.6)
  if (input.source === 'touch') input.vibrate(70);
  camPunch('break');
}
const breakTau = () => (S.breakFx ? fieldT() - S.breakFx.at : Infinity);
// 粒・輪・揺れを τ に合わせて出す(毎フレーム、描く前)
function breakFxTick() {
  const B = S.breakFx; if (!B) return;
  const tau = breakTau(), b = BOSS_POS, calm = calmFx(), tele = teleActive();
  if (!B.burst && tau >= 0.1) {
    B.burst = true;
    fx.ring(b.x, b.y, '#ffffff', 30, 420 * bossGlowK(), 0.7, 12); fx.ring(b.x, b.y, C.gold, 20, 330 * bossGlowK(), 0.6, 9);
    fx.burst(b.x, b.y, '#ffffff', 20, 600, 12, 0.7); fx.burst(b.x, b.y, C.gold, 20, 520, 10, 0.7);
    B.kick = { at: S.t, amp: (calm ? 6 : 18) * (tele ? 0.5 : 1) }; // 向き付きの揺れ(プレイヤーと逆)。予兆の間は半分
  }
  if (!B.dust && tau >= 0.3) {
    B.dust = true;
    for (let i = 0; i < 8 && fx.parts.length < 500; i++) { const sgn = i % 2 ? 1 : -1, v = 90 + 70 * Math.random(); fx.parts.push({ x: b.x + sgn * 10, y: b.y + 6, vx: sgn * v, vy: -10 * Math.random(), life: 0.6, max: 0.6, size: 7, color: '#8a8698', drag: 0.94 }); }
  }
  if (tau > 1.3 && (!B.kick || S.t - B.kick.at > 0.4)) S.breakFx = null;
}
// 向き付きの揺れの今のずれ(フィールドの窓の px)
function breakKickOffset() {
  const K = S.breakFx?.kick; if (!K) return [0, 0];
  const e = S.t - K.at; if (e > 0.4) return [0, 0];
  const a = K.amp * Math.min(1, e / 0.033) * Math.exp(-e / 0.1) * Math.cos(2 * Math.PI * e / 0.14); // 立ち上がりを 2 フレームで(1 フレームの動きを抑える。レビュー 3)
  const dx = BOSS_POS.x - S.player.x, dy = BOSS_POS.y - S.player.y, dl = Math.hypot(dx, dy) || 1;
  return [dx / dl * a, dy / dl * a];
}
// 倒れた直後のボスの絵(τ < 0.9 の間。返り値 false なら今の倒れた姿で描く)
function drawBossBreaking(t, beat, pulse) {
  const tau = breakTau(); if (!(tau < 0.9)) return false;
  const b = BOSS_POS, calm = calmFx();
  const dx = b.x - S.player.x, dy = b.y - S.player.y, dl = Math.hypot(dx, dy) || 1, sgn = dx >= 0 ? 1 : -1;
  const knock = calm ? 7 : 14, tilt = (calm ? 5 : 10) * Math.PI / 180;
  // 0〜0.1 動かない・0.1〜0.3 ふくらむ・0.3〜0.9 戻りながら崩れる
  const up = tau < 0.1 ? 0 : tau < 0.3 ? (tau - 0.1) / 0.2 : 1, upE = 1 - (1 - up) * (1 - up);
  const e0 = tau < 0.3 ? 0 : (tau - 0.3) / 0.6, e = e0 * e0 * (3 - 2 * e0); // 入れ替え(smoothstep)
  const k = upE * (1 - e); // ふくらみ・弾かれ・傾きの強さ
  const sq = tau >= 0.3 ? 0.12 * Math.sin(Math.PI * e0) : 0; // 横につぶれる
  g.save();
  g.translate(dx / dl * knock * k, dy / dl * knock * k);
  g.translate(b.x, b.y); g.rotate(sgn * tilt * k); g.scale((1 + 0.15 * k) * (1 + sq), (1 + 0.15 * k) * (1 - sq)); g.translate(-b.x, -b.y);
  const a0 = g.globalAlpha;
  g.globalAlpha = a0 * (1 - e);
  g.save(); scaleAt(b.x, b.y, bossK()); bossArt.draw(g, { ...bossArtState('alive', t, beat, pulse), hit: 1 - e }); g.restore();
  if (e > 0) { g.globalAlpha = a0 * e; drawBossBroken(breakLook(), t, beat, pulse); }
  g.globalAlpha = a0;
  g.restore();
  return true;
}
// 見せ場の暗い枠(0〜0.9 秒、0.9〜1.2 秒で消える)。フィールドの後・画面の外の三角の前
function drawBreakFrame() {
  const tau = breakTau(); if (!(tau >= 0 && tau < 1.2)) return;
  const a = tau < 0.9 ? 1 : (1.2 - tau) / 0.3;
  g.save(); g.globalAlpha = a; g.strokeStyle = 'rgba(0,0,0,0.55)'; g.lineWidth = 28; g.strokeRect(14, 14, VIEW.w - 28, VIEW.h - 28); g.restore();
}
// カメラの中心の 1 フレームの動きの上限:窓の幅の 1.9 %(1/60 秒あたり。どの場合も。予兆の始まりに安全な所へ寄る時も、D185)
const CAM_STEP_MAX = 0.019;
function camCapStep(c, ox, oy, dt, t) {
  if (!(dt > 0)) return;
  const lim = CAM_STEP_MAX * VIEW.w * 60 * dt / c.zoom, d = Math.hypot(c.x - ox, c.y - oy); // フィールドの px
  if (d > lim) { c.x = ox + (c.x - ox) * lim / d; c.y = oy + (c.y - oy) * lim / d; }
  const st = Math.min(d, lim) * c.zoom * (1 / 60) / dt; if (st > c.maxStep) { c.maxStep = st; c.maxStepAt = t; } // 1/60 秒あたりの画面の動き(px)と、その時刻
}
// 一番近い安全な円 { x, y, r }(safezone)
function nearestSafe(a) {
  const p = S.player; let best = null;
  for (const [x, y, r] of a.def.safe) { const d = Math.hypot(p.x - x, p.y - y) - r; if (!best || d < best.d) best = { x, y, r, d }; }
  return best;
}
// 大移動の攻撃の逃げ込む先(safezone は一番近い安全な円、seq の追い立ては safeAt)。無ければ null
function bigSafePoint(a) {
  if (!a.def.bigMove && !a.bigMove) return null;
  if (a.def.shape === 'safezone') { const c = nearestSafe(a); return { x: c.x, y: c.y }; }
  const s2 = a.def.safeAt || a.safeAt; return s2 ? { x: s2[0], y: s2[1] } : null;
}
// 形のだいたいの範囲(フィールドの座標)
function shapeBox(a) {
  const G = a.geo, d = a.def;
  switch (G.shape) {
    case 'circle': return { x0: G.x - d.radius, y0: G.y - d.radius, x1: G.x + d.radius, y1: G.y + d.radius };
    case 'donut': return { x0: G.x - d.outer, y0: G.y - d.outer, x1: G.x + d.outer, y1: G.y + d.outer };
    case 'rect': return { x0: G.x, y0: G.y, x1: G.x + G.w, y1: G.y + G.h };
    case 'cross': { const L = d.length ?? 1000; return { x0: G.x - L, y0: G.y - L, x1: G.x + L, y1: G.y + L }; }
    case 'line': { const ex = G.x + Math.cos(G.ang) * d.length, ey = G.y + Math.sin(G.ang) * d.length, w = d.width / 2; return { x0: Math.min(G.x, ex) - w, y0: Math.min(G.y, ey) - w, x1: Math.max(G.x, ex) + w, y1: Math.max(G.y, ey) + w }; }
    case 'fan': return { x0: G.x - d.radius, y0: G.y - d.radius, x1: G.x + d.radius, y1: G.y + d.radius };
    case 'tankshadow': case 'safezone': return { x0: 0, y0: 0, x1: FIELD.w, y1: FIELD.h };
  }
  return { x0: 0, y0: 0, x1: FIELD.w, y1: FIELD.h };
}
const boxHit = (a, b) => a.x0 < b.x1 && a.x1 > b.x0 && a.y0 < b.y1 && a.y1 > b.y0;
// 予兆が画面の中か('screen')、縁の三角で知らせるか('tri')、どちらでもないか('none' = 当たりえないので出さない)
function telegraphCue(a, view = camView()) {
  if (inView(shapeBox(a), view)) return 'screen';
  const broad = ['rect', 'cross', 'donut'].includes(a.geo.shape) || !!a.seq;
  const b = shapeBox(a), p = S.player;
  const dx = Math.max(b.x0 - p.x, 0, p.x - b.x1), dy = Math.max(b.y0 - p.y, 0, p.y - b.y1);
  return broad || Math.hypot(dx, dy) <= 300 ? 'tri' : 'none';
}
// 画面の縁の点(画面の中心から (dx, dy) の向き、縁から inset 内側)
// スマホの縦は、上の縁を窓の上から 44 CSS px(HUD の下)にする(portrait 4 章)
function edgePoint(dx, dy, inset) {
  const top = MOBILE.portrait ? Math.max(inset, PORTRAIT.topInset / MOBILE.s) : inset;
  const hw = VIEW.w / 2 - inset, hhB = VIEW.h / 2 - inset, hhT = VIEW.h / 2 - top;
  const s = Math.min(dx ? hw / Math.abs(dx) : Infinity, dy < 0 ? hhT / -dy : dy > 0 ? hhB / dy : Infinity);
  return { x: VIEW.w / 2 + dx * s, y: VIEW.h / 2 + dy * s };
}
const cueSpots = []; // このフレームの画面の外の三角の場所(ボスの印を薄くする判定用)
function triangle(x, y, ang, size, fill, stroke) {
  g.save(); g.translate(x, y); g.rotate(ang);
  g.beginPath(); g.moveTo(size * 0.6, 0); g.lineTo(-size * 0.4, -size * 0.5); g.lineTo(-size * 0.4, size * 0.5); g.closePath();
  g.fillStyle = fill; g.fill(); if (stroke) { g.strokeStyle = stroke; g.lineWidth = 2; g.stroke(); }
  g.restore();
}
// 画面の外の予兆の三角(オレンジ + 残り拍数)、大技の安全帯(シアン)、ボスの印(▲ / ▼)。画面の座標(ARENA の左上が 0)
const cueAll = []; // このフレームに描いた三角・▲ の場所(窓の座標)。縦の HUD を薄くする判定用
function drawOffscreenCues(t, beat, pulse) {
  cueAll.length = 0;
  const c = S.cam, rc = camR(), view = camView(), toScr = (x, y) => toScreen(x, y, rc);
  // 予兆
  for (const a of S.attacks) {
    if (!a.geo || a.done || t < a.teleTime) continue;
    if (a.def.shape === 'tankshadow') {
      const sc = shadowCenter(a), sv = { x0: sc.x - 40, y0: sc.y - 40, x1: sc.x + 40, y1: sc.y + 40 };
      if (!inView(sv, view)) { const q = toScr(sc.x, sc.y), dx = q.x - VIEW.w / 2, dy = q.y - VIEW.h / 2, e = edgePoint(dx, dy, 18); triangle(e.x, e.y, Math.atan2(dy, dx), minPx(18, 14), C.ally, '#ffffff'); cueAll.push(e); }
      continue;
    }
    const bsp = bigSafePoint(a);
    if (bsp && !inView({ x0: bsp.x - 40, y0: bsp.y - 40, x1: bsp.x + 40, y1: bsp.y + 40 }, view)) { const q = toScr(bsp.x, bsp.y), dx0 = q.x - VIEW.w / 2, dy0 = q.y - VIEW.h / 2, e0 = edgePoint(dx0, dy0, 18); triangle(e0.x, e0.y, Math.atan2(dy0, dx0), minPx(18, 14), C.ally, '#ffffff'); cueSpots.push(e0); cueAll.push(e0); } // 安全な所が画面の外ならシアンの三角
    if (telegraphCue(a, view) !== 'tri') continue;
    const b = shapeBox(a), q = toScr((b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2), dx = q.x - VIEW.w / 2, dy = q.y - VIEW.h / 2, e = edgePoint(dx, dy, 18);
    triangle(e.x, e.y, Math.atan2(dy, dx), minPx(16, 12), C.warn, null); cueSpots.push(e); cueAll.push(e);
    const remain = Math.max(1, Math.ceil(a.impactBeat - beat));
    const nx = e.x - Math.cos(Math.atan2(dy, dx)) * 22, ny = e.y - Math.sin(Math.atan2(dy, dx)) * 22;
    g.font = `bold ${minPx(16, 14)}px sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineWidth = 4; g.strokeStyle = 'rgba(0,0,0,0.8)'; g.strokeText(String(remain), nx, ny); g.fillStyle = '#ffd0a0'; g.fillText(String(remain), nx, ny);
  }
  // ボスの印:全部画面の中なら頭の上に小さく半透明の ▼、外なら縁に大きな ▲(0.2 秒で滑らかに切り替え)
  const inside = bossInView(view);
  const target = inside ? 0 : 1, last = c.bossAt ?? performance.now() / 1000, now = performance.now() / 1000;
  c.bossK += (target - c.bossK) * Math.min(1, (now - last) / 0.2 * 2.5); c.bossAt = now;
  const k = Math.max(0, Math.min(1, c.bossK)), bs = toScr(BOSS_POS.x, BOSS_POS.y);
  const head = { x: bs.x, y: bs.y - (rc.tc ? (BOSS_R * bossK() * (1 + TILT_HK * rc.tc.d) + 36) * (bs.k || 0) : (BOSS_R * bossK() + 36) * rc.zy) }, dx = bs.x - VIEW.w / 2, dy = bs.y - VIEW.h / 2, edge = edgePoint(dx || 0.001, dy, 24 + 14);
  const x = head.x + (edge.x - head.x) * k, y = head.y + (edge.y - head.y) * k;
  const angIn = Math.PI / 2, angOut = Math.atan2(dy, dx), ang = angIn + Math.atan2(Math.sin(angOut - angIn), Math.cos(angOut - angIn)) * k;
  const size = minPx(18 + 10 * k, 18 + 10 * k) * (1 + 0.08 * pulse * k);
  // 予兆の数字・画面の外の三角・タッチの部品と重なる時は 0.35 まで薄く(camera 4 章)
  const near = (px, py, r) => Math.hypot(px - x, py - y) < r + size * 0.6;
  let over = cueSpots.some((q) => near(q.x, q.y, 18));
  if (!over) for (const a of S.attacks) { if (!a.geo || a.done || t < a.teleTime || a.def.shape === 'tankshadow') continue; const lp = labelPoint(a), q = toScr(lp.x, lp.y); if (near(q.x, q.y, 16)) { over = true; break; } }
  if (!over && MOBILE.on && input.showTouch()) {
    const F = MOBILE.field, s = MOBILE.s, cx = F.x + x * s, cy = F.y + y * s, L = input.layout(), sr = size * 0.6 * s; // 画面の CSS px で比べる
    if (L.abilities.some((A) => Math.hypot(cx - A.x, cy - A.y) < A.r + sr)) over = true;
    if (cx > L.pause.x - sr && cx < L.pause.x + L.pause.s + sr && cy > L.pause.y - sr && cy < L.pause.y + L.pause.s + sr) over = true;
    if (input.joy && Math.hypot(cx - input.joy.ox, cy - input.joy.oy) < 60 + sr) over = true;
  }
  cueSpots.length = 0;
  if (k > 0.3) cueAll.push({ x, y });
  S.bossCueDev = devPt(x, y); // ボスが画面の外の時、吸い込みはここ(▲)から(3.3)
  g.save(); g.globalAlpha = over ? 0.35 : 0.6 + 0.4 * k; triangle(x, y, ang, size, C.boss, k > 0.5 ? '#ffffff' : null); g.restore();
}

// ---------- 掛け合い(callresponse.md)----------
// 難易度ごとのノーツの一覧 { tapNotes, accents, noteCount }。やさしいは chart.easy(D146)
function noteSet() {
  if (CONFIG.difficulty === 'veryeasy' && chart.veryeasy) return chart.veryeasy;
  if (CONFIG.difficulty === 'easy' && chart.easy) return chart.easy;
  return { tapNotes: chart.tapNotes, accents: chart.notes1P.filter((n) => n.ch === CHANNELS.bonusPos), noteCount: chart.noteCount, bonusSlots: chart.bonusSlots, source: 'normal' };
}
// やさしいの自動の間引き(combat 10 章、D146)
//  敵の番:小節の頭だけ。長押しは押し始めの 1 つのノーツに
//  こちらの番(番の無い曲も):4 分の拍は残す。8 分の裏は 1 小節に 1 つまで(アクセントのある所を先に)。16 分・3 連符は消す
//  アクセントは残ったノーツの上(4 分の拍か、残した 8 分の裏)だけ。カウンターの拍・ジャストリリースの拍のノーツは必ず残す
function thinEasy(c) {
  const E = 1e-6, near = (a, b) => Math.abs(a - b) < E;
  const mOf = (b) => { let m = 0; for (let i = 0; i < c.measureStart.length - 1; i++) if (c.measureStart[i] <= b + E) m = i; return m; };
  const inBar = (b) => b - c.measureStart[mOf(b)];
  const turnOf = (b) => { let k = null; for (const tu of c.turns || []) { if (tu.beat <= b + E) k = tu.kind; else break; } return k; };
  // 必ず残す拍:カウンター(こちらの番の中の着弾の拍)とジャストリリース(ch12)
  const must = c.notes1P.filter((n) => n.ch === CHANNELS.release).map((n) => n.beat);
  (c.turns || []).forEach((tu, i) => {
    if (tu.kind !== 'player') return;
    const end = c.turns[i + 1]?.beat ?? Infinity;
    for (const n of c.notes2P) if (n.beat >= tu.beat - E && n.beat < end - E) must.push(n.beat);
  });
  const isMust = (b) => must.some((x) => near(x, b));
  const accents = c.notes1P.filter((n) => n.ch === CHANNELS.bonusPos);
  const taps = [], keepAcc = [], offUsed = new Set();
  // 8 分の裏の候補(アクセントを先に)を小節ごとに 1 つ選ぶ
  const offCands = [
    ...accents.map((a) => ({ beat: a.beat, acc: a })),
    ...c.tapNotes.map((n) => ({ beat: n.beat, tap: n })),
  ].filter((x) => turnOf(x.beat) !== 'enemy' && near(inBar(x.beat) * 2, Math.round(inBar(x.beat) * 2)) && !near(inBar(x.beat), Math.round(inBar(x.beat))))
    .sort((a, b) => (a.acc ? 0 : 1) - (b.acc ? 0 : 1) || a.beat - b.beat);
  const chosenOff = [];
  for (const x of offCands) { const m = Math.floor(mOf(x.beat) / 2); if (offUsed.has(m)) continue; offUsed.add(m); chosenOff.push(x); } // 8 分の裏は 2 小節に 1 つまで(D209。前は 1 小節に 1 つ)
  for (const n of c.tapNotes) {
    const t = turnOf(n.beat), ib = inBar(n.beat);
    let keep;
    if (isMust(n.beat)) keep = true;
    else if (t === 'enemy') keep = near(ib, 0);
    else if (near(ib, Math.round(ib))) keep = true; // 4 分
    else keep = chosenOff.some((x) => x.tap === n);
    if (keep) taps.push({ beat: n.beat, time: n.time, obj: n.obj }); // 長押しも押し始めの 1 つのノーツに(hold を落とす)
  }
  const dropped = [];
  for (const a of accents) {
    const ib = inBar(a.beat);
    if (turnOf(a.beat) === 'enemy') continue;
    if (isMust(a.beat) || near(ib, Math.round(ib)) || chosenOff.some((x) => x.acc === a)) keepAcc.push(a);
    else dropped.push(a);
  }
  // 消えるアクセントは、一番近い残った 4 分のノーツへ移す(D147)。カウンター・ジャストの拍には移さない。
  // 1 小節に Aメロ・Bメロ 1 個、サビ(チャンス区間)2 個まで。移した所の刻みノートはアクセントに置き換える
  const inSect = (b) => (c.sections || []).some((x) => b >= x.startBeat - E && b < x.endBeat - E);
  const perM = new Map(); for (const a of keepAcc) perM.set(mOf(a.beat), (perM.get(mOf(a.beat)) || 0) + 1);
  let moved = 0;
  for (const a of dropped) {
    const cand = taps.filter((n) => turnOf(n.beat) !== 'enemy' && near(inBar(n.beat), Math.round(inBar(n.beat))) && !isMust(n.beat) && !keepAcc.some((k) => near(k.beat, n.beat)))
      .sort((x, y) => Math.abs(x.beat - a.beat) - Math.abs(y.beat - a.beat));
    const n = cand[0];
    if (!n) continue;
    const m = mOf(n.beat), cap = inSect(n.beat) ? 2 : 1;
    if ((perM.get(m) || 0) >= cap) continue;
    perM.set(m, (perM.get(m) || 0) + 1);
    taps.splice(taps.indexOf(n), 1);
    keepAcc.push({ ch: CHANNELS.bonusPos, beat: n.beat, time: n.time, obj: a.obj || '01', moved: true }); // 向きの番号は元のアクセントのまま(D179。qa 追記 20)
    moved++;
  }
  taps.sort((a, b) => a.time - b.time); keepAcc.sort((a, b) => a.time - b.time);
  return { tapNotes: taps, accents: keepAcc, noteCount: taps.length + keepAcc.length, bonusSlots: c.bonusSlots, source: 'auto', movedAccents: moved };
}
// VeryEasy の自動の間引き(combat 10 章「VeryEasy」、D198・D199・D201)
//  攻撃:大移動の攻撃(bigMove)は消す。同じ拍の着弾は先の 1 つ。1 小節に着弾 1 つ(こちらの番の中の着弾〈シアンのカウンター〉か大技を先に、無ければ小節の最初)
//  ノーツ:敵の番は番の最初の小節の頭だけ(長押しは押し始めの 1 つ)。こちらの番(番の無い曲も)は 2 分の拍(1・3 拍目)だけ
//    シアンのカウンターの拍・ジャストリリースの拍は必ず残す。アクセントは 2 分の拍の上ならそのまま、ほかは一番近い残った 2 分のノーツへ移す(1 小節 1 個・サビ 2 個まで)
function thinVeryEasy(c, attackDefs) {
  const E = 1e-6, near = (a, b) => Math.abs(a - b) < E, ms = c.measureStart;
  const mOf = (b) => { let m = 0; for (let i = 0; i < ms.length - 1; i++) if (ms[i] <= b + E) m = i; return m; };
  const inBar = (b) => b - ms[mOf(b)], half = (b) => near(inBar(b), 0); // D209:こちらの番は 1 小節に 1 回(小節の頭)。前は 2 分の拍
  const turnAt = (b) => { let kind = null, start = null; for (const tu of c.turns || []) { if (tu.beat <= b + E) { kind = tu.kind; start = tu.beat; } else break; } return { kind, start }; };
  const defOf = (n) => attackDefs[String(n.obj).toUpperCase()];
  // 攻撃
  const seen = [];
  const atk0 = c.notes2P.filter((n) => { const d = defOf(n); if (!d || d.bigMove) return false; if (seen.some((b) => near(b, n.beat))) return false; seen.push(n.beat); return true; });
  const byM = new Map();
  for (const n of atk0) { const m = mOf(n.beat); if (!byM.has(m)) byM.set(m, []); byM.get(m).push(n); }
  const keepAtk = [];
  for (const list of byM.values()) { list.sort((a, b) => a.beat - b.beat); keepAtk.push(list.find((n) => turnAt(n.beat).kind === 'player' || defOf(n).shape === 'tankshadow') || list[0]); }
  keepAtk.sort((a, b) => a.time - b.time);
  // ノーツ
  const must = c.notes1P.filter((n) => n.ch === CHANNELS.release).map((n) => n.beat);
  for (const n of keepAtk) if (turnAt(n.beat).kind === 'player') must.push(n.beat);
  const isMust = (b) => must.some((x) => near(x, b));
  const taps = [];
  for (const n of c.tapNotes) {
    const tu = turnAt(n.beat);
    const keep = isMust(n.beat) || (tu.kind === 'enemy' ? near(n.beat, tu.start) : half(n.beat));
    if (keep) taps.push({ beat: n.beat, time: n.time, obj: n.obj }); // 長押しも押し始めの 1 つのノーツに
  }
  const inSect = (b) => (c.sections || []).some((x) => b >= x.startBeat - E && b < x.endBeat - E), cap = (b) => (inSect(b) ? 2 : 1);
  const perM = new Map(), keepAcc = [];
  let moved = 0;
  const accents = c.notes1P.filter((n) => n.ch === CHANNELS.bonusPos && turnAt(n.beat).kind !== 'enemy');
  for (const a of accents) { if (!half(a.beat) || isMust(a.beat)) continue; const m = mOf(a.beat); if ((perM.get(m) || 0) >= cap(a.beat)) continue; perM.set(m, (perM.get(m) || 0) + 1); keepAcc.push(a); }
  for (const a of accents) {
    if (keepAcc.includes(a)) continue;
    const cand = taps.filter((n) => turnAt(n.beat).kind !== 'enemy' && half(n.beat) && !isMust(n.beat) && !keepAcc.some((k) => near(k.beat, n.beat))).sort((x, y) => Math.abs(x.beat - a.beat) - Math.abs(y.beat - a.beat));
    const n = cand[0];
    if (!n) continue;
    const m = mOf(n.beat);
    if ((perM.get(m) || 0) >= cap(n.beat)) continue;
    perM.set(m, (perM.get(m) || 0) + 1);
    taps.splice(taps.indexOf(n), 1);
    keepAcc.push({ ch: CHANNELS.bonusPos, beat: n.beat, time: n.time, obj: a.obj || '01', moved: true }); moved++;
  }
  taps.sort((a, b) => a.time - b.time); keepAcc.sort((a, b) => a.time - b.time);
  return { tapNotes: taps, accents: keepAcc, noteCount: taps.length + keepAcc.length, bonusSlots: c.bonusSlots, notes2P: keepAtk, source: 'auto', movedAccents: moved };
}
// 番:ch32 の 01 = 敵の番、02 = こちらの番。ch32 の無い曲は null(今の流れのまま)
function turnAtBeat(b) {
  let k = null;
  for (const tu of chart.turns || []) { if (tu.beat <= b + 1e-6) k = tu.kind; else break; }
  return k;
}
function turnAtTime(t) {
  let k = null;
  for (const tu of chart.turns || []) { if (tu.time <= t + 1e-6) k = tu.kind; else break; }
  return k;
}
// 避ける番と攻撃する番を分ける(tempo 0 章、D230〜D236)。ch32 の無い曲と ?tempo=old は前の流れ
const tempoNew = () => CONFIG.tempo !== 'old' && !!(chart?.turns?.length);
const enemyTurnAt = (t) => tempoNew() && turnAtTime(t) === 'enemy';
const enemyDim = (t) => (enemyTurnAt(t) ? 0.5 : 1); // 敵の番に暗くする物の不透明度(D236)
// 番の残り(D235):敵の番の最後の 1 小節(4 拍)で 0 → 1。染まりきった拍がこちらの番の始まり(シアンのカウンター)
function enemyTurnEndK(t) {
  if (!enemyTurnAt(t)) return 0;
  const sp = turnSpanAt(t); if (!sp || !Number.isFinite(sp.endBeat)) return 0;
  const b = beatAt(t), b0 = sp.endBeat - 4;
  return b < b0 ? 0 : Math.max(0, Math.min(1, (b - b0) / 4));
}
// 時刻 t の番の始まりと終わり(次の番の始まり)の時刻
function turnSpanAt(t) {
  const tl = chart.turns || [];
  let i = -1;
  for (let j = 0; j < tl.length; j++) { if (tl[j].time <= t + 1e-6) i = j; else break; }
  if (i < 0) return null;
  return { kind: tl[i].kind, start: tl[i].time, startBeat: tl[i].beat, end: tl[i + 1]?.time ?? Infinity, endBeat: tl[i + 1]?.beat ?? Infinity };
}
// こちらの番の中(始まりの拍は除く)の着弾は読まない(D233)
function playerTurnInner(beat) {
  const tl = chart.turns || [];
  for (let j = 0; j < tl.length; j++) {
    if (tl[j].kind !== 'player') continue;
    const end = tl[j + 1]?.beat ?? Infinity;
    if (beat > tl[j].beat + 1e-6 && beat < end - 1e-6) return true;
  }
  return false;
}
// 敵の番のノーツ(刻み・長押し・アクセント)は読まない(D230)。緑は markGreens が着弾の拍に作る
function applyTempoNotes(st) {
  if (!tempoNew()) return;
  const isEnemy = (b) => turnAtBeat(b) === 'enemy';
  const dropT = st.tapNotes.filter((n) => isEnemy(n.beat)), dropA = st.bonusNotes.filter((n) => isEnemy(n.beat));
  st.tapNotes = st.tapNotes.filter((n) => !isEnemy(n.beat));
  st.bonusNotes = st.bonusNotes.filter((n) => !isEnemy(n.beat));
  st.noteCount = Math.max(0, st.noteCount - dropT.length - dropT.filter((n) => n.hold).length - dropA.length); // 長押しはノーツ 2 つ
  st.stats.accentTotal = st.bonusNotes.length;
  st.stats.tempo = { droppedTaps: dropT.length, droppedHolds: dropT.filter((n) => n.hold).length, droppedAccents: dropA.length, droppedAttacks: st.droppedAttacks || 0 };
}
// 番ごとの画面の強さ(-1 = 敵の番 … 1 = こちらの番)。こちらの番へは 0.15 秒で一気に、敵の番へは 1 拍でゆっくり
function updateTurnK(t) {
  if (!turnFx()) { S.turnK = 0; return 0; }
  const last = S.turnKAt ?? t, dt = Math.max(0, Math.min(0.1, t - last)); S.turnKAt = t;
  const kind = turnAtTime(t), target = kind === 'player' ? 1 : kind === 'enemy' ? -1 : 0;
  const rate = target > S.turnK ? 2 / 0.15 : 2 / (60 / chart.tempo.bpmAt(Math.max(0, t)));
  S.turnK = S.turnK + Math.max(-rate * dt, Math.min(rate * dt, target - S.turnK));
  return S.turnK;
}
// カウンターの拍(3 章):こちらの番の中(始まりの拍を含む)の着弾の拍にある刻みノート。note.counter = { attacks }
function markCounters(st) {
  const turns = chart.turns || [];
  st.counterNotes = [];
  turns.forEach((tu, i) => {
    if (tu.kind !== 'player') return;
    const end = turns[i + 1]?.beat ?? Infinity;
    for (const a of st.attacks) {
      if (a.impactBeat < tu.beat - 1e-6 || a.impactBeat >= end - 1e-6) continue;
      const n = st.tapNotes.find((x) => Math.abs(x.beat - a.impactBeat) < 1e-6);
      if (!n) continue;
      if (!n.counter) { n.counter = { attacks: [] }; st.counterNotes.push(n); }
      n.counter.attacks.push(a);
    }
  });
  st.counterNotes.sort((a, b) => a.time - b.time);
  st.stats.counter = { great: 0, ok: 0, total: st.counterNotes.length };
}
// 緑のノーツ(callresponse 3b 章、D186・D187・D192):シアンのカウンター以外の着弾の拍ごとに 1 つ(同じ拍に着弾が 2 つ以上でも 1 つ)
//  押さなくてよい(コンボ・ノーツ外・逃し・精度に入れない)。着弾の拍の刻みノート(長押しの押し始めも)は緑に変える(数える N からも外す)
//  向き:刻みノートを変えた時はそのノーツの向き、それ以外は attacks.json の side(auto / left / right、既定 auto)
//  アクセントと同じ拍には作らない(1 つの押しに 2 つの特別を重ねない。T28 の実装で決めた)
function markGreens(st) {
  const E = 1e-6, byBeat = new Map();
  for (const a of st.attacks) { const k = Math.round(a.impactBeat * 1e4); if (!byBeat.has(k)) byBeat.set(k, []); byBeat.get(k).push(a); }
  st.greenNotes = [];
  let converted = 0, convertedHold = 0, skippedAccent = 0;
  if (CONFIG.greenNotes !== false) for (const atks of byBeat.values()) { // CONFIG.greenNotes = false で作らない(比べる用)
    const b = atks[0].impactBeat, time = atks[0].impactTime;
    if (st.counterNotes.some((n) => Math.abs(n.beat - b) < E)) continue; // シアンのカウンターの拍(Q36 ②)
    if (st.bonusNotes.some((n) => Math.abs(n.beat - b) < E)) { skippedAccent++; continue; }
    const i = st.tapNotes.findIndex((x) => Math.abs(x.beat - b) < E);
    let side;
    if (i >= 0) { const n = st.tapNotes[i]; converted++; if (n.hold) convertedHold++; st.tapNotes.splice(i, 1); }
    side = -1; // 緑は左ノーツ(D206)
    st.greenNotes.push({ beat: b, time, side, attacks: atks, used: false, fromTap: i >= 0, turn: turnAtBeat(b), big: atks.some((a) => a.def.bigMove || a.bigMove) });
  }
  st.greenNotes.sort((a, b) => a.time - b.time);
  st.noteCount = Math.max(0, st.noteCount - converted - convertedHold); // 長押しはノーツ 2 つ(押し始めと離す拍)
  st.stats.hold.total -= convertedHold;
  st.stats.green = { total: st.greenNotes.length, great: 0, ok: 0, dmg: 0, converted, convertedHold, skippedAccent };
}
// ---------- 攻撃回数(ストック)(stock.md、D205〜D208)----------
const stockOn = () => CONFIG.stockMode !== false && CONFIG.offBeatMode === 'notes';
// N-33・N-34(版 0.0.8、設計書 2.1):ノーツの外の押しを、ストックか MP で 1.0 倍の攻撃にしてコンボを保つ。?offkeep=off で前の決まり
const offKeepOn = () => stockOn() && CONFIG.offKeep !== false;
//  使える物が無ければ null(呼ぶ側が前のとおりコンボを切る)。ボスの HP 0 の後は、使える物が無くても切らない(miss・ダメージ 0)
function offKeepAttack(t, d, sec, from) {
  if (!offKeepOn()) return null;
  let mp = false;
  if (S.stock > 0) { S.stock--; S.stats.stock.spent++; }
  else if (S.mp >= CONFIG.offMpCost - EPS) { S.mp = Math.max(0, S.mp - CONFIG.offMpCost); S.stats.stock.mpSpent++; mp = true; }
  else if (S.broken) { S.stats.stock.keepMiss++; S.stats.offs++; S.stats.grades.OFF++; return { kind: 'keepMiss', d, dmg: 0, from }; } // コンボは増えも切れもしない
  else return null;
  const dmg = dealDamage(CONFIG.baseDamage * CONFIG.stockOffCoef * sec, C.gold); // 表示の倍率はかけない(× 1.0)
  if (mp) S.stats.stock.mpDmg += dmg; else S.stats.stock.stockDmg += dmg;
  S.stats.stock.keep[from] = (S.stats.stock.keep[from] || 0) + 1;
  return { kind: 'stock', dmg, zone: false, d, stock: S.stock, mp, from };
}
const inZone = (t) => stockOn() && (S.zones || []).some((z) => t >= z.startTime - EPS && t < z.endTime);
const zoneAt = (t) => (stockOn() ? (S.zones || []).find((z) => t >= z.startTime - EPS && t < z.endTime) || null : null);
// 区域に入った時:N = その時のストック(区域の中では固める)、X = 区域の 8 分の数、A = 切り上げ(N ÷ X)(D217)
function enterZone(z) {
  z.entered = true; z.X = Math.max(1, Math.round((z.endBeat - z.startBeat) * 2)); z.N = S.stock; z.A = Math.ceil(z.N / z.X); z.left = z.N; z.used = 0; z.presses = 0; z.dmg = 0;
  (S.stats.stock.zones ??= []).push(z);
}
function gainStock(kind, n = 1) { if (!stockOn()) return; S.stock += n; S.stats.stock[kind] += n; S.stockPopAt = S.t; }
// 時刻 now までに起きること:アビリティを押している間の右ノーツを自動で取る(D207)、見逃した右ノーツ +1、連打区域を出たら +1
function stockTick(now) {
  if (!S) return;
  if (S.charging) autoTakeUpTo(now);
  if (!stockOn()) return;
  const W = CONFIG.windowBeat;
  for (const list of [S.tapNotes, S.bonusNotes]) for (const n of list) { if (n.time + W + EPS > now) break; if (n.used || n.missCounted) continue; n.missCounted = true; gainStock('miss'); }
  for (const z of S.zones || []) { if (!z.entered && now >= z.startTime - EPS) enterZone(z); if (!z.exited && now >= z.endTime) { z.exited = true; gainStock('zoneExit'); } }
}
// アビリティを押している間に的に来た右ノーツを自動で取る。ダメージは離した時にまとめて(D207)
//  D215:ボーナス・フェーズの貯めの時だけ。範囲はその左ノーツの押し始めの 1 拍前〜◎ の 1 拍後(通常の貯め〈MP 40〉では取らない)
function autoTakeUpTo(now) {
  const c = S.charging; if (!c) return;
  let a, b;
  if (c.kind === 'bonus') { a = c.slot.startTime; b = c.slot.endTime; }
  else if (c.kind === 'phase') { a = c.phase.startTime; b = phaseRelease(c.phase)?.time ?? c.phase.endTime; }
  else return;
  const bl = 60 / chart.tempo.bpmAt(Math.max(0, a)), lo = a - bl - EPS;
  now = Math.min(now, b + bl);
  for (const n of S.tapNotes) { if (n.time > now + EPS) break; if (n.time < lo || n.used || n.counter || n.hold) continue; autoTake(n, false); }
  for (const n of S.bonusNotes) { if (n.time > now + EPS) break; if (n.time < lo || n.used) continue; autoTake(n, true); }
}
function autoTake(n, accent) {
  n.used = true; n.usedAt = S.t; n.auto = true;
  bumpCombo(); S.groove++;
  if (accent) { S.n++; addMp(CONFIG.mpPerAccent); }
  else { const gain = n.turn === 'enemy' ? CONFIG.mpPerBeatEnemyTurn : CONFIG.mpPerBeat, cap = CONFIG.mpBeatCap || CONFIG.mpMax; if (S.mp < cap) S.mp = Math.min(cap, S.mp + gain); }
  if (!n.missCounted) gainStock('auto');
  n.missCounted = true;
  (S.charging.auto ??= []).push(accent ? 1 : (n.w ?? 1));
  afterHit();
}
// 一番近い緑のノーツ { note, d }
function nearestGreen(t) {
  let best = null;
  for (const n of S.greenNotes || []) { const d = t - n.time; if (!best || Math.abs(d) < Math.abs(best.d)) best = { note: n, d }; }
  return best;
}
// その着弾に当たったか。ゲーム中は着弾の時に決めた a.inArea、ボットは今の場所で判定(S.botDodge なら当たらない)
function counterHit(a) {
  if (a.inArea != null) return a.inArea;
  if (S.botDodge) return false;
  if (S.botHit) return true; // ボス HP を決める時:カウンターは成功として数える(callresponse 8 章)
  if (!a.geo) a.geo = resolveGeo(a);
  return hitTest(a, S.player.x, S.player.y);
}
// 押したカウンターを、押した時刻と着弾の時刻の遅い方で決める(3 章)。決まったものを返す
function resolveCounters(now) {
  const out = [];
  S.pendingCounters = S.pendingCounters.filter((p) => {
    const atks = p.green ? p.note.attacks : p.note.counter.attacks;
    const imp = Math.max(...atks.map((a) => a.impactTime));
    if (now < imp - 1e-9) return true;
    const hit = atks.some((a) => counterHit(a));
    if (p.green) { // 緑のノーツ(3b 章):大成功 × counterRed・MP +mpPerRed、成功 × counterRedOk
      if (hit && S.lastHurt >= p.t - 1e-9 && S.combo === 0) { bumpCombo(); afterHit(); }
      const dmg = dealDamage(CONFIG.baseDamage * (hit ? CONFIG.counterRedOk : CONFIG.counterRed) * CONFIG.gradeCoef[p.grade] * p.mult * p.sec * (p.k ?? 1), C.green); // k = 区域の中で使った数(D217)
      if (hit) S.stats.green.ok++; else { S.stats.green.great++; addMp(CONFIG.mpPerRed); }
      S.stats.green.dmg += dmg;
      out.push({ hit, dmg, at: imp, grade: p.grade, green: true });
      return false;
    }
    const fin = atks.some((a) => a.def.shape === 'tankshadow'); // 大技の返し(D135)
    const kGreat = fin ? CONFIG.counterFinisher.great : CONFIG.counterGreat, kOk = fin ? CONFIG.counterFinisher.ok : CONFIG.counterOk;
    // 早く押してから着弾に当たった:被弾でコンボが 0 になったので、カウンターの押しをその後に数える(コンボ 1 から)
    if (hit && S.lastHurt >= p.t - 1e-9 && S.combo === 0) { bumpCombo(); afterHit(); }
    const dmg = dealDamage(CONFIG.baseDamage * (hit ? kOk : kGreat) * CONFIG.gradeCoef[p.grade] * p.mult * p.sec * (p.k ?? 1), C.gold); // k = 区域の中で使った数(D217)
    if (hit) { S.stats.counter.ok++; const cap = CONFIG.mpBeatCap || CONFIG.mpMax; if (p.gain > 0 && S.mp < cap) S.mp = Math.min(cap, S.mp + p.gain); }
    else { S.stats.counter.great++; addMp(CONFIG.mpPerAccent); }
    (S.stats.counterDmg ??= []).push({ at: imp, dmg, hit, fin }); // 1 撃ごとの与ダメ(確かめ用)
    out.push({ hit, dmg, at: imp, grade: p.grade, fin });
    return false;
  });
  return out;
}
// カウンターが決まった時の見せ方
function showCounter(r) {
  if (r.green) { if (r.hit) setJudge('COUNTER', C.green, 15, 3); else { setJudge('COUNTER!', C.green, 22, 3); S.boss.shake = 0.2; } return; } // 緑は小さめ(3b 章)
  if (r.hit) setJudge('COUNTER', C.gold, r.fin ? 24 : 18, 3);
  else { setJudge('COUNTER!!', C.gold, r.fin ? 42 : 30, 3); /* 大技の返しはいつもより大きく(D135) */ S.boss.shake = 0.4; fx.shake(8); S.accentFlashAt = S.t; audio?.sfx('bonus');
    holdField(r.fin ? CONFIG.hitStopMs.counterFin : CONFIG.hitStopMs.counter); bossSquash(0.10, 8, 5); if (juiceOn()) camPunch(r.fin ? 'big' : 'counter'); } // ①②・寄せ(3.1・3.2・3.4)
}

// ---------- 時間 ----------
function songTimeAt(perfNow) {
  return audio.heardCtxTime(perfNow, CONFIG.autoLatency) - audio.startTime - CONFIG.offsetMs / 1000;
}
const beatAt = (t) => chart.tempo.timeToBeat(t);
const inSection = (t) => S.sections.some((s) => t >= s.startTime && t < s.endTime);
const chargeAt = (t) => S.charges.find((c) => t >= c.startTime && t < c.endTime) || null;
const inCharge = (t) => !!chargeAt(t);
// ノリ G と倍率(combat 3.3)
const grooveG = () => (CONFIG.grooveFull > 0 ? CONFIG.grooveMax * Math.min(1, S.groove / CONFIG.grooveFull) : 0);
// ノーツ外の罰 p = offPenaltyK × √max(0, m − 猶予)。猶予は √N(offGrace = 'sqrtN')か回数
const offGrace = () => (CONFIG.offGrace === 'sqrtN' ? Math.sqrt(S.noteCount) : Number(CONFIG.offGrace) || 0);
const offPenalty = () => CONFIG.offPenaltyK * Math.sqrt(Math.max(0, S.m - offGrace()));
const mult = () => Math.max(CONFIG.multMin, 1 + CONFIG.bonusA * Math.sqrt(S.n) + grooveG() - offPenalty());
// 精度(combat 8):(PERFECT 1.0 + GREAT 0.8 + GOOD 0.5)÷ 判定した攻撃の入力の数(拍外も入れる)
function accuracyOf(st) {
  const g = st.grades, total = g.PERFECT + g.GREAT + g.GOOD + g.OFF;
  return total ? (g.PERFECT + 0.8 * g.GREAT + 0.5 * g.GOOD) / total : 0;
}

// ---------- 入力 ----------
// キーボード(window の keydown / keyup)とタッチは src/input.js が「役」に変えて、ここに渡す(input.md)
const input = new Input(canvas, onRole, () => phase === 'playing' || phase === 'countdown', () => phase === 'playing');
function adjustOffset(d) {
  CONFIG.offsetMs += d; saveOffset();
  if (S) S.offsetShownAt = performance.now();
}
function onRole(role, down, timeStamp, source, info) {
  if (source === 'keyboard' || source === 'touch') useOffsetOf(source); // オフセットは入力の種類ごと
  if (!down) {
    if (role === 'ability' && phase === 'playing') inputQueue.push({ t: songTimeAt(timeStamp), order: 1, type: 'up' });
    if (role === 'attack' && phase === 'playing') inputQueue.push({ t: songTimeAt(timeStamp), order: 0.5, type: 'attackUp' }); // 長押しを離す
    return;
  }
  if (role === 'moveTap') { if (phase === 'playing') inputQueue.push({ t: songTimeAt(timeStamp), order: 0, type: 'moveTap', ...info }); return; } // 移動の側の軽いタップ(離した時に、触れた時刻で届く)
  if (role === 'mute') { setMute(!CONFIG.mute); return; }
  if (role === 'tap') { onTap(info); return; }
  if (phase === 'loading') { if (retryBox && (role === 'confirm' || role === 'attack')) loadAgain(); return; }
  if (phase === 'title') {
    if (skipUnlockFx()) return; // 開く演出の間はどのキーでも飛ばすだけ
    if (role === 'songPrev' || role === 'songNext') { stepSong(role === 'songPrev' ? -1 : 1); return; }
    if (role === 'diffPrev' || role === 'diffNext') { // 開いている難易度の中だけ
      if (singleStart()) return;
      const open = openDiffs(), i = open.indexOf(CONFIG.difficulty);
      setDifficulty(open[Math.max(0, Math.min(open.length - 1, i + (role === 'diffPrev' ? -1 : 1)))]); return;
    }
    if (role === 'confirm' || role === 'attack') startGame();
    return;
  }
  if (phase === 'result') { if (role === 'confirm') goTitle(); else if (role === 'restart') startGame(); return; } // 結果の後はタイトルへ(D227)。R はもう一度
  if (phase === 'paused') {
    if (haltHeld()) return;
    if (role === 'confirm' || role === 'attack') resumeGame();
    else if (role === 'restart') startGame();
    else if (role === 'offsetDown' || role === 'offsetUp') adjustOffset(role === 'offsetDown' ? -5 : 5);
    return;
  }
  if (phase !== 'playing' && phase !== 'countdown') return;
  if (role === 'restart') { startGame(); return; }
  if (role === 'pause') { pauseGame(); return; }
  if (role === 'offsetDown' || role === 'offsetUp') { adjustOffset(role === 'offsetDown' ? -5 : 5); return; }
  if (phase === 'countdown') return; // カウントダウン中の入力は無視
  const t = songTimeAt(timeStamp);
  if (role === 'attack') inputQueue.push({ t, order: 0, type: 'attack' });
  if (role === 'ability') inputQueue.push({ t, order: 2, type: 'down' });
}
// 音の入 / 切(?mute=1・M キー)。全体の音量だけを変える(音の予定・時刻・判定はそのまま)
function setMute(on) {
  CONFIG.mute = on;
  if (audio) audio.master.gain.value = on ? 0 : 0.8;
}
// タイトル・一時停止・結果画面で画面を押した(指・マウス)。p = キャンバスの座標
function onTap(p) {
  if (phase === 'loading') { if (onRetryBox(p)) loadAgain(); return; }
  if (phase === 'title') { titleTap(p); return; }
  if (phase === 'result') { goTitle(); return; }
  if (phase !== 'paused' || haltHeld()) return;
  const b = p && pauseButtons().find((q) => p.x >= q.x && p.x <= q.x + q.w && p.y >= q.y && p.y <= q.y + q.h);
  if (!b) { resumeGame(); return; }
  if (b.id === 'minus') adjustOffset(-5);
  else if (b.id === 'plus') adjustOffset(5);
  else if (b.id === 'swap') input.setSwap(!input.swap);
  else if (b.id === 'vib') input.setVibrate(!input.vibrateOn);
  else if (b.id === 'retry') startGame();
  else if (b.id === 'cam') setCamera(!cameraOn());
  else if (b.id === 'cue') { const i = CUE_MODES.indexOf(cueMode()); lsSet('mockCue', CUE_MODES[(i + 1) % CUE_MODES.length]); } // a → b → c → d → a
}
// 難易度(タイトルで選ぶ。選んだものは localStorage に残す)
function setDifficulty(d) { if (URL_DIFF) return; applyDifficulty(d, true); } // ?diff= の時は変えない
// タイトルの難易度のボタン(キャンバスの座標)。開いている物だけ真ん中に並べる。1 つの間は START だけ(D227)
function diffButtons() {
  if (singleStart()) return [{ id: 'start', x: W / 2 - 100, y: 262, w: 200, h: 38, label: 'START' }];
  const open = openDiffs(), x0 = W / 2 - (open.length * 150 - 10) / 2;
  return open.map((id, i) => ({ id, x: x0 + i * 150, y: 262, w: 140, h: 38, label: DIFF_LABEL[id] }));
}
// タイトルを押した:演出の間は飛ばすだけ。START・ボタンの外は開始、難易度のボタンは選ぶ
function titleTap(p) {
  if (skipUnlockFx()) return;
  if (onRetryBox(p)) { loadAgain(); return; }
  const sd = p ? songRowAt(p) : 0;
  if (sd) { stepSong(sd); return; }
  const b = p && diffButtonAt(p);
  if (b && b.id !== 'start') setDifficulty(b.id); else startGame();
}
// タイトルの曲の行(◀ 曲名 ▶)。左半分 = 前の曲、右半分 = 次の曲。指で押せるよう行の全体で受ける
const SONG_ROW = { y: 244, w: 340, h: 36 };
const songRowAt = (p) => (SONG_FREE && Math.abs(p.x - W / 2) <= SONG_ROW.w / 2 && Math.abs(p.y - SONG_ROW.y + 4) <= SONG_ROW.h / 2 ? (p.x < W / 2 ? -1 : 1) : 0);
function skipUnlockFx() {
  if (!unlockFx || unlockFx.done) return false;
  unlockFx.done = true; return true;
}
// 結果の画面の後:タイトルへ。クリアで開いた難易度があれば選んでおき、演出を 1 回出す
function goTitle() {
  audio?.stop();
  phase = 'title';
  takeJob(); // 先に読んだ次の組へ差し替える(まだなら読み終わった時)
  if (pendingUnlock) { applyDifficulty(pendingUnlock, true); unlockFx = { id: pendingUnlock, at: performance.now() / 1000, done: false }; pendingUnlock = null; lsSet('mockUnlockNew', ''); }
}
// ボスを倒した = クリア(D174)。次の難易度を開く(?diff= の時は開かない)
function onClear() {
  if (URL_DIFF) return;
  const i = DIFF_ORDER.indexOf(CONFIG.difficulty);
  if (i < 0 || i + 1 >= DIFF_ORDER.length || i + 2 <= unlockN) return;
  unlockN = i + 2; saveUnlock(unlockN); pendingUnlock = DIFF_ORDER[i + 1];
  lsSet('mockUnlockNew', pendingUnlock); lsSet('mockDifficulty', pendingUnlock); // 結果の画面のまま閉じても次のタイトルで演出(今の難易度の表示は変えない)
}
function diffButtonAt(p) { return diffButtons().find((q) => p.x >= q.x && p.x <= q.x + q.w && p.y >= q.y - 4 && p.y <= q.y + q.h + 4); }
// HUD の見出し HP・MP(input 3 章、D126)。スマホで 12 px の文字が画面で 10 px を下回る時は、
// 文字をやめて 12 px のアイコン(HP = ハート、MP = しずく、色はバーと同じ)。PC はいつも文字
function hudLabel(text, x, y, iconColor) {
  if (!MOBILE.on || 12 * viewScale >= 10) { smallText(text, x, y, C.sub, MOBILE.on ? minPx(12, 10) : 12, 'left', 'bold'); return; }
  const r = 6 / viewScale, cx = x + r; // 12 px の箱の中
  g.save(); g.fillStyle = iconColor; g.beginPath();
  if (text === 'HP') { // ハート
    g.moveTo(cx, y + r * 0.85);
    g.bezierCurveTo(cx - r * 1.3, y - r * 0.1, cx - r * 0.7, y - r * 1.05, cx, y - r * 0.45);
    g.bezierCurveTo(cx + r * 0.7, y - r * 1.05, cx + r * 1.3, y - r * 0.1, cx, y + r * 0.85);
  } else { // しずく
    g.moveTo(cx, y - r);
    g.bezierCurveTo(cx + r * 0.2, y - r * 0.5, cx + r * 0.8, y, cx + r * 0.8, y + r * 0.3);
    g.arc(cx, y + r * 0.3, r * 0.8, 0, Math.PI);
    g.bezierCurveTo(cx - r * 0.8, y, cx - r * 0.2, y - r * 0.5, cx, y - r);
  }
  g.fill(); g.restore();
}
// 一時停止の画面のボタン(キャンバスの座標)
// スマホでは画面が半分くらいに縮むので、指で押せるよう大きめ(高さ 48)
function pauseButtons() {
  const cx = ARENA.x + ARENA.w / 2, y1 = ARENA.y + ARENA.h / 2 + 104 + (MOBILE.portrait ? 14 : 0), y2 = y1 + 58;
  return [
    { id: 'minus', x: cx - 180, y: y1, w: 64, h: 48, label: '−' },
    { id: 'plus', x: cx + 116, y: y1, w: 64, h: 48, label: '+' },
    { id: 'swap', x: cx - 230, y: y2, w: 170, h: 48, label: `左右反対:${input.swap ? '入' : '切'}` },
    { id: 'vib', x: cx - 50, y: y2, w: 120, h: 48, label: `振動:${input.vibrateOn ? '入' : '切'}` },
    { id: 'retry', x: cx + 80, y: y2, w: 150, h: 48, label: 'リトライ' },
    { id: 'cam', x: cx - 230, y: y2 + 58, w: 220, h: 48, label: `カメラ:${cameraOn() ? '動く' : '固定'}` },
    { id: 'cue', x: cx + 10, y: y2 + 58, w: 220, h: 48, label: `表示:${cueMode().toUpperCase()} ${CUE_NAMES[cueMode()]}` }, // タイミングの表示(D158)
  ];
}
// 古い確かめ用:キャンバスへの pointerdown でも開始・再開できるまま
canvas.addEventListener('pointerdown', (e) => {
  if (phase === 'title') titleTap(input.toCanvas(e));
  else if (phase === 'result') goTitle();
  else if (phase === 'paused' && !haltHeld()) resumeGame();
});
document.addEventListener('visibilitychange', () => { if (document.hidden) pauseGame(); });
window.addEventListener('blur', () => { if (phase === 'loading') blurred = true; pauseGame(); });
window.addEventListener('focus', () => { blurred = false; });

// 入力は時刻の順に 1 つずつ。同じ時刻なら 攻撃 → リリース → 押し始め(combat 1)
function processInputs() {
  if (!inputQueue.length) return;
  inputQueue.sort((a, b) => a.t - b.t || a.order - b.order);
  for (const inp of inputQueue) {
    if (inp.t < -CONFIG.windowBeat) continue; // リードイン中は無視(曲頭の拍の早押しだけは受ける)
    if (inp.type === 'attack') onAttack(inp.t);
    else if (inp.type === 'moveTap') { const r = onAttack(inp.t, true); if (r && r.kind !== 'moveNone' && r.kind !== 'merged') input.ripple(inp.x, inp.y); } // 波紋は叩きになった時だけ
    else if (inp.type === 'attackUp') onAttackUp(inp.t);
    else if (inp.type === 'up') onAbilityUp(inp.t);
    else onAbilityDown(inp.t);
  }
  inputQueue.length = 0;
}

// 判定の文字。JUST・ACCENT は次の刻みの文字ですぐ消えないよう、0.25 秒は弱い文字で上書きしない
// 刻みの段階は足元に小さく半透明で 0.25 秒(?judgetext=min で出さない)。GREAT・GOOD には FAST / SLOW
const fastSlow = (grade, d) => (grade === 'GREAT' || grade === 'GOOD' ? (d < 0 ? 'FAST' : 'SLOW') : '');
function setFoot(grade, color, d) { if (tempoNew()) { S.foot = null; return; } if (!JUDGE_MIN) S.foot = { text: grade, color, at: S.t, fs: fastSlow(grade, d) }; } // 新しい流れは足元の段階の文字を出さない(D236。ビームの太さ・明るさで分かる)
function setJudge(text, color, size = 17, prio = 0, fs = '') {
  const j = S.judge;
  if (j && j.prio > prio && S.t - j.at < 0.25) return;
  S.judge = { text, color, size, prio, at: S.t, fs, up: nearRush(S.t) };
}
// 連打の字(RUSH n HIT・終わりの合計)が、判定の字の出ている 0.4 秒の間に出るか。縦で判定の字を上げるか決める(N-56)
const nearRush = (t) => (S.zones || []).some((z) => t >= z.startTime - 0.4 && t < z.endTime + 0.1) || (!!S.rushFinish && t - S.rushFinish.at < 1);
function popup(text, color, x, y, size = 16) { S.popups.push({ text, color, x, y, size, at: S.t }); }
function dealDamage(amount, color = '#fff') {
  amount = Math.round(amount);
  if (S.failed) S.stats.dmgAfterFail += amount; // HP 0 のあとは「参考」。ボスの HP は減らさない
  else {
    const before = S.boss.hp, wasBroken = !!S.broken;
    S.boss.hp = Math.max(0, S.boss.hp - amount); S.stats.dmg += amount; S.boss.shake = 0.15; if (S.boss.hp <= 0 && S.stats.killAt == null) S.stats.killAt = S.t;
    if (wasBroken) { S.stats.dmgAfterBreak += amount; if (amount > 0) S.broken.gainAt = S.t; } // 撃破後のダメージ(数字はいつもどおり出す、D174)。BREAK の横の +n を 0.2 秒大きく(D247)
    else if (S.boss.hp <= 0) S.broken = { at: S.t }; // ボス HP 0 で勝ちが決まる。曲は最後まで続ける(combat 8 章)
    if (isEasyLike() && amount > 0 && !wasBroken) (S.bossDrops ??= []).push({ at: S.t, from: before, to: S.boss.hp }); // やさしい:減った分を白く太く 0.4 秒(D149)
  }
  popup(String(amount), S.failed ? '#777' : color, BOSS_POS.x + (Math.random() - 0.5) * 60, BOSS_POS.y - 50);
  S.popups[S.popups.length - 1].boss = true; // ボスの数字:ボスが画面の外なら、ボスの向きの端に寄せて描く(D247)
  return amount;
}
const addMp = (v) => { S.mp = Math.max(0, Math.min(CONFIG.mpMax, S.mp + v)); };
const EPS = 1e-9; // 境目ちょうどを浮動小数の誤差で外さないための許容
// 段階。scale = リリースなら CONFIG.releaseScale。境目ちょうどは上の段
function gradeOf(d, scale = 1) {
  d = Math.abs(d);
  return d <= CONFIG.gradePerfect * scale + EPS ? 'PERFECT' : d <= CONFIG.gradeGreat * scale + EPS ? 'GREAT' : 'GOOD';
}
// 拍外(ノーツ外)の罰。攻撃とリリースで共通
//  notes(標準):コンボを 0、n を 0(offResetN)、m +1、ノリの s は半分
//  B(前の方式):n −1・コンボ維持、s は半分 / A:コンボと n と s を 0
// 連打の連鎖(combat 3.3、D107):前の chainWindowMs に出したノーツ外の数 k で、m の増え方を 2^k(上限 chainMax)に
// 連鎖になるのは「連打のノーツ外」= 一番近いノーツがもう取ってあったノーツ外(同じノーツへの 2 回目以降、D110)。
// ずれのノーツ外(一番近いノーツがまだ取っていない)はいつも +1 で、k にも数えない
function chainIncrement(t, rapid) {
  const win = CONFIG.chainWindowMs / 1000;
  if (!(win > 0) || !rapid) return { inc: 1, chained: false };
  S.offTimes = S.offTimes.filter((x) => t - x < win - 1e-9);
  const k = S.offTimes.length; // 今の 1 回は入れない
  return { inc: Math.min(CONFIG.chainMax, 2 ** k), chained: true };
}
function offBeatPenalty(t = S.t, rapid = false) {
  const mode = CONFIG.offBeatMode;
  if (mode === 'notes') {
    if (S.combo > 0) S.stats.comboBreaks++;
    const { inc, chained } = chainIncrement(t, rapid);
    if (chained) S.offTimes.push(t);
    S.prevOffAt = t;
    S.stats.mInc[inc] = (S.stats.mInc[inc] || 0) + 1;
    S.lastChain = { inc, at: t };
    S.combo = 0; if (CONFIG.offResetN) S.n = 0; S.m += inc; S.groove = Math.floor(S.groove / 2);
    if (S.stats.mOverAt === null && S.m > offGrace()) S.stats.mOverAt = S.t;
  }
  else if (mode === 'A') { S.combo = 0; S.n = 0; S.groove = 0; }
  else { S.n = Math.max(0, S.n - 1); S.groove = Math.floor(S.groove / 2); }
}
// コンボ +1。offDecayCombo > 0 なら、コンボがその数続くたびに m −1(Q14 ②)
function bumpCombo() {
  S.combo++;
  if (CONFIG.offDecayCombo > 0 && S.combo % CONFIG.offDecayCombo === 0) S.m = Math.max(0, S.m - 1);
}
function afterHit() {
  S.maxCombo = Math.max(S.maxCombo, S.combo);
  S.stats.maxN = Math.max(S.stats.maxN, S.n);
}

// ---------- 判定(ルール)----------
// どれも t = 聞こえている曲の時刻(秒)を受け取り、状態を更新して結果を返す。演出は呼ばない。

// 一番近い刻みノート { note, d }(d = t − ノートの時刻)。刻みノートが無ければ null
function nearestTap(t) {
  const a = S.tapNotes;
  if (!a.length) return null;
  let lo = 0, hi = a.length - 1;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (a[mid].time < t) lo = mid + 1; else hi = mid; }
  let best = { note: a[lo], d: t - a[lo].time };
  if (lo > 0 && Math.abs(t - a[lo - 1].time) <= Math.abs(best.d)) best = { note: a[lo - 1], d: t - a[lo - 1].time };
  return best;
}
// 一番近いアクセント位置 { note, d }
function nearestAccent(t) {
  let best = null;
  for (const b of S.bonusNotes) {
    const d = t - b.time;
    if (!best || Math.abs(d) < Math.abs(best.d)) best = { note: b, d };
    if (d < 0) break; // 時刻の順に並んでいるので、入力より後のものは最初の 1 つだけ見ればよい
  }
  return best;
}
// t より後、within 秒先までの、まだ取っていない一番早いノーツ { note, d, accent }(早押し、D117)
function nextUnusedNote(t, within) {
  let best = null;
  const a = S.tapNotes; let lo = 0, hi = a.length;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (a[mid].time <= t) lo = mid + 1; else hi = mid; }
  for (let i = lo; i < a.length && a[i].time - t <= within + EPS; i++) if (!a[i].used) { best = { note: a[i], d: t - a[i].time, accent: false }; break; }
  for (const b of S.bonusNotes) {
    if (b.time <= t) continue;
    if (b.time - t > within + EPS) break;
    if (!b.used) { if (!best || b.time < best.note.time - EPS || (Math.abs(b.time - best.note.time) <= EPS)) best = { note: b, d: t - b.time, accent: true }; break; }
  }
  return best;
}
// 押した時刻の ±r 秒にまだ取っていないノーツがあるか(取り違え、D116)
function unusedNoteNear(t, r) {
  const a = S.tapNotes; let lo = 0, hi = a.length;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (a[mid].time < t - r - EPS) lo = mid + 1; else hi = mid; }
  for (let i = lo; i < a.length && a[i].time <= t + r + EPS; i++) if (!a[i].used) return true;
  for (const b of S.bonusNotes) { if (b.time < t - r - EPS) continue; if (b.time > t + r + EPS) break; if (!b.used) return true; }
  return false;
}
// 「休み」と見る、一番近いノーツまでの間(秒):その所の 4 分の拍の長さの半分より離れていれば休み
function restGap(t) { return 0.5 * 60 / chart.tempo.bpmAt(Math.max(0, t)); }
// 攻撃(combat 3.2)。
//  0. まとまりの最初の入力から mergeMs 以内なら 1 回にまとめる(何も起きない)
//  1. ノーツ(アクセント位置と刻みノート)から、使用済みかを見ずに一番近い目標を 1 つ選ぶ(同じ近さならアクセント)
//  2. アクセント:±50 ms 以内かつ直前の拍外から accentLockMs より後なら、未使用でアクセント・使用済みで拍外。
//     それ以外(外れた・禁止中)は一番近い刻みノートで判定し直す
//     刻みノート:±100 ms 以内で未使用なら刻み、使用済みか窓の外なら拍外(ノーツ外)
// move = 移動の側のタップ(版 0.0.9、N-39):離してから届くので、右の叩きと順が前後する。ノーツを取れる時だけ叩きにし、取れなければ何も書き替えない
function judgeAttack(t, move = false) { const r = judgeAttackCore(t, move); takeArea(r, t); return r; }
function judgeAttackCore(t, move) {
  if (move) { if (S.charging) autoTakeUpTo(t); const no = moveTapNone(t); if (no) return no; } // 貯めの間は、先に自動取りを済ませる(取られるノーツを左のタップが取り合わない)
  S.prevAttackAt = t;
  if (CONFIG.mergeMs > 0 && t - S.mergeFrom >= 0 && t - S.mergeFrom <= CONFIG.mergeMs / 1000 + EPS) { S.stats.merged++; return { kind: 'merged', d: t - S.mergeFrom }; }
  S.prevAttackWasOff = false; // ノーツ外なら下で true にする(まとめた入力は変えない)
  S.mergeFrom = Math.max(S.mergeFrom, t); // 遅れて届いた移動の側のタップで前へ戻さない
  stockTick(t);
  const zone = inZone(t), zk = zone ? CONFIG.stockNoteBonus : 1; // 連打区域の中でノーツに合わせたら × 1.5(D208)
  // 区域の中は押すたびに min(A, 残り) を使い、攻撃力 = 1 発 × 使った数(D217)。残りは区域に入った時の N から(区域の中で増えた分は次へ)。0 なら小さな攻撃(下)
  const zs = zone ? zoneAt(t) : null, zoneK = zs ? Math.min(zs.A, zs.left, S.stock) : 1, zoneMul = zs ? zoneK * CONFIG.zoneScale : 1; // 攻撃力 = 1 発 × 使った数 × zoneScale(D220)
  if (zs && zoneK <= 0) { // ストック 0:倍率などをかけない小さな攻撃だけ。コンボ・ノーツ・ストック・MP は変えない(版 0.0.10、N-42)
    const dmg = dealDamage(CONFIG.baseDamage * CONFIG.zoneEmptyCoef);
    S.stats.stock.zoneEmpty++; S.stats.stock.zoneEmptyDmg += dmg; S.stats.stock.zoneDmg += dmg;
    return { kind: 'zoneEmpty', d: NaN, dmg };
  }
  const zoneSpend = (dmg) => { if (!zs) return; S.stock -= zoneK; zs.left -= zoneK; zs.used += zoneK; zs.presses++; zs.dmg += dmg || 0; S.stats.stock.spentZone += zoneK; };
  const W = CONFIG.windowBeat, WA = CONFIG.windowAccent;
  let grid = nearestTap(t) || { note: null, d: Infinity }, acc = nearestAccent(t);
  // 早押し(combat 3.2、D117):刻みは早い側を earlyGoodMs まで GOOD。ノーツ外方式だけ
  const EW = CONFIG.offBeatMode === 'notes' ? Math.max(W, (CONFIG.earlyGoodMs || 0) / 1000) : W;
  const inWin = (d) => d >= -EW - EPS && d <= W + EPS; // d = 押した時刻 − ノーツ(負 = 早い)
  // 目標:一番近いノーツ(同じ近さならアクセント)。使用済みなら、早押しの幅の先までの未使用のノーツを目標にする
  let tgtAcc = !!acc && Math.abs(acc.d) <= Math.abs(grid.d) + EPS;
  const tgt0 = tgtAcc ? acc.note : grid.note;
  // 右の叩きに一番近いノーツを移動の側が取っていたら、そのノーツにつき 1 回だけ何もしない(二度押し・次のノーツの早取りにしない。次を探すより前)
  if (!move && !zone) {
    const nr = nearestAny(t, grid, acc);
    if (nr?.note.byMove && !nr.note.shared && (nr.kind === 'green' ? Math.abs(nr.d) <= W + EPS : inWin(nr.d))) { nr.note.shared = true; return { kind: 'moveShare', d: nr.d }; }
  }
  if (EW > W && tgt0 && tgt0.used) {
    const nx = nextUnusedNote(t, EW);
    if (nx) { if (nx.accent) { acc = { note: nx.note, d: nx.d }; tgtAcc = true; } else { grid = { note: nx.note, d: nx.d }; tgtAcc = false; } S.stats.earlyRetarget = (S.stats.earlyRetarget || 0) + 1; }
  }
  // 緑のノーツ(3b 章):刻みの窓 ±W の中で、ほかのまだ取っていないノーツより近い(か同じ)なら緑として判定
  const gr = nearestGreen(t);
  if (gr && !gr.note.used && Math.abs(gr.d) <= W + EPS) {
    const dT = grid.note && !grid.note.used && inWin(grid.d) ? Math.abs(grid.d) : Infinity;
    const dA = acc && !acc.note.used && Math.abs(acc.d) <= WA + EPS ? Math.abs(acc.d) : Infinity;
    if (Math.abs(gr.d) <= Math.min(dT, dA) + EPS) { gr.note.byMove = move; const rg = judgeGreen(gr, t, zoneMul); zoneSpend(rg.dmg); rg.zoneK = zs ? zoneK : 0; return rg; } // 区域の中の緑は緑の倍率の 1 発 × 使った数
  }
  // 敵の番(D230 → D238):緑以外の押しはノーツ外に数えてコンボを切る(足元に OFF 休み)。ストックは使わず、ダメージ・ファンブル・MP の変化は無し。
  //  番の境目のカウンターなど、窓の中のこちらの番のノーツは今のまま
  if (enemyTurnAt(t) && !zone) {
    const okT = grid.note && !grid.note.used && inWin(grid.d), okA = acc && !acc.note.used && Math.abs(acc.d) <= WA + EPS;
    if (!okT && !okA) {
      // 区域の名残(D250、N-11):区域の終わりの後・始まりの前 zoneGraceMs の押しは何もしない(コンボ・m・ストック・ダメージ・MP とも変えない)
      const zg = (CONFIG.zoneGraceMs || 0) / 1000;
      if (zg > 0 && stockOn() && (S.zones || []).some((z) => (t >= z.endTime - EPS && t < z.endTime + zg) || (t >= z.startTime - zg && t < z.startTime))) { S.stats.stock.zoneTail = (S.stats.stock.zoneTail || 0) + 1; return { kind: 'zoneTail', d: NaN }; }
      S.stats.idle = (S.stats.idle || 0) + 1; // 敵の番の空振り(数えるだけ)
      { const k = offKeepAttack(t, grid.d, inSection(t) ? CONFIG.sectionRate : 1, 'enemy'); if (k) return { ...k, enemyTurn: true }; } // N-33・N-34(0.0.8)
      S.prevAttackWasOff = true; offBeatPenalty(t, false); S.lastOffAt = t; S.stats.offs++; S.stats.grades.OFF++;
      return { kind: 'off', d: grid.d, dmg: 0, m: S.m, inc: S.lastChain?.at === t ? S.lastChain.inc : 1, reason: 'rest', rapid: false, fumble: false, enemyTurn: true };
    }
  }
  const sec = inSection(t) ? CONFIG.sectionRate : 1;
  let locked = false, used = false;
  const noteMult = () => {
    const v = mult(); S.stats.multSum += v; S.stats.multCount++; S.stats.nSum += S.n;
    if (S.stats.floorAt === null && v <= CONFIG.multMin + 1e-9) S.stats.floorAt = t;
    return v;
  };
  if (tgtAcc) {
    // 目標はアクセント位置
    locked = accentLockedAt(t);
    if (Math.abs(acc.d) <= WA + EPS && !locked) {
      if (acc.note.used) used = true;
      else {
        acc.note.used = true; acc.note.usedAt = t; acc.note.byMove = move;
        const grade = gradeOf(acc.d); // ±50ms 以内なので PERFECT か GREAT
        const mp0 = S.mp; S.n++; bumpCombo(); S.groove++; addMp(CONFIG.mpPerAccent);
        S.stats.accents++; if (!zone) { S.stats.grades[grade]++; S.stats.devs.push(acc.d); } // 連打区域の中は精度に入れない(D212)
        gainHit(acc.note); // 右ノーツ +1(区域の中で増えた分は次の区域へ、D217)
        const dmg = dealDamage(CONFIG.baseDamage * CONFIG.gradeCoef[grade] * noteMult() * guardK() * sec * zk * zoneMul, C.gold);
        if (zone) { S.stats.stock.zoneDmg += dmg; zoneSpend(dmg); }
        afterHit();
        return { kind: 'accent', grade, d: acc.d, dmg, zoneK: zs ? zoneK : 0, mpUp: S.mp > mp0 };
      }
    }
    else if (CONFIG.accentGoodMiss && inWin(acc.d)) {
      // アクセントを 50〜100 ms(早い側は earlyGoodMs まで)外した、またはアクセント禁止中に 50 ms 以内:刻み(GOOD)。アクセント位置を使用済みに、n は増えずコンボは続く(D93・D97)
      if (acc.note.used) used = true;
      else {
        acc.note.used = true; acc.note.usedAt = t; acc.note.byMove = move;
        bumpCombo(); S.groove++; addMp(CONFIG.mpPerGood);
        S.stats.beats++; if (!zone) { S.stats.grades.GOOD++; S.stats.devs.push(acc.d); }
        gainHit(acc.note);
        const dmg = dealDamage(CONFIG.baseDamage * CONFIG.gradeCoef.GOOD * noteMult() * guardK() * sec * zk * zoneMul);
        if (zone) { S.stats.stock.zoneDmg += dmg; zoneSpend(dmg); }
        afterHit();
        return { kind: 'beat', grade: 'GOOD', d: acc.d, dmg, quarter: false, fromAccent: true, zoneK: zs ? zoneK : 0 };
      }
    }
    if (locked && Math.abs(acc.d) <= WA + EPS) S.stats.locked++;
  }
  if (!used && grid.note && inWin(grid.d)) {
    if (grid.note.used) used = true;
    else {
      grid.note.used = true; grid.note.usedAt = t; grid.note.byMove = move; // usedAt は表示用(押した輪が吸い込まれる)
      const grade = grid.d < -W - EPS ? 'GOOD' : gradeOf(grid.d); // 100 ms より早い早押しは GOOD
      bumpCombo(); S.groove++;
      // 敵の番の刻みは MP が少し多い(callresponse 2 章)
      const gain = grade === 'GOOD' ? CONFIG.mpPerGood : grid.note.turn === 'enemy' ? (grid.note.hold ? CONFIG.mpPerHoldPart : CONFIG.mpPerBeatEnemyTurn) : CONFIG.mpPerBeat, cap = CONFIG.mpBeatCap || CONFIG.mpMax;
      if (grid.note.hold) { S.holding = { note: grid.note, end: grid.note.hold.endTime, sec: inSection(grid.note.hold.endTime) ? CONFIG.sectionRate : 1 }; S.stats.hold.started++; } // 長押しの押し始め
      S.stats.beats++; if (!zone) { S.stats.grades[grade]++; S.stats.devs.push(grid.d); } // 連打区域の中は精度に入れない(D212)
      gainHit(grid.note); // 右ノーツ +1(長押しは押し始めで。区域の中で増えた分は次の区域へ、D217)
      if (grid.note.counter) {
        // カウンター(callresponse 3 章):その 1 撃は 基礎 × 5(大成功)/ × 2(成功)× 段階 × 倍率 × 区間。拍の強さはかけない。
        // 結果は押した時刻と着弾の時刻の遅い方で決める(MP も その時に)
        S.pendingCounters.push({ note: grid.note, t, grade, mult: noteMult() * guardK(), sec, gain, k: zoneMul });
        afterHit();
        const res = resolveCounters(t);
        zoneSpend(res[0]?.dmg);
        return { kind: 'beat', grade, d: grid.d, dmg: res[0]?.dmg ?? 0, w: 1, quarter: Math.abs(grid.note.beat - Math.round(grid.note.beat)) < 1e-6, locked, counter: res[0] || 'pending' };
      }
      if (S.mp < cap) S.mp = Math.min(cap, S.mp + gain);
      const w = grid.note.w ?? 1; // 拍の強さ(アクセント・リリースにはかけない)
      const dmg = dealDamage(CONFIG.baseDamage * CONFIG.gradeCoef[grade] * w * noteMult() * guardK() * sec * zk * zoneMul);
      if (zone) { S.stats.stock.zoneDmg += dmg; zoneSpend(dmg); }
      afterHit();
      return { kind: 'beat', zoneK: zs ? zoneK : 0, grade, d: grid.d, dmg, w, quarter: Math.abs(grid.note.beat - Math.round(grid.note.beat)) < 1e-6, locked };
    }
  }
  // 拍外(目標が使用済み = 二度押し、または窓の外)
  // ストック(D205・D208):区域の中、またはストックがあれば、1 使って攻撃(基礎 × offDamageCoef × 倍率 × 区間。コンボ・n・m は変わらない)。区域の中で 0 なら何もしない
  if (stockOn() && (zone || S.stock > 0)) {
    if (zs) { // 区域の中:1 発(基礎 × 0.5 × 倍率 × 区間)× 使った数(D217)
      const dmg = dealDamage(CONFIG.baseDamage * CONFIG.offDamageCoef * mult() * sec * zoneMul, C.gold);
      S.stats.stock.stockDmg += dmg; S.stats.stock.zoneDmg += dmg; zoneSpend(dmg);
      return { kind: 'stock', dmg, zone, d: grid.d, stock: S.stock, zoneK };
    }
    if (offKeepOn()) return offKeepAttack(t, grid.d, sec, 'player'); // N-33・N-34(0.0.8):表示の倍率をかけない
    S.stock--; S.stats.stock.spent++;
    const dmg = dealDamage(CONFIG.baseDamage * CONFIG.stockOffCoef * mult() * sec, C.gold); // 区域の外は × 0.3(D213)
    S.stats.stock.stockDmg += dmg;
    return { kind: 'stock', dmg, zone, d: grid.d, stock: S.stock };
  }
  { const k = offKeepAttack(t, grid.d, sec, 'player'); if (k) return k; } // N-33・N-34(0.0.8):ストック 0 で MP があれば MP で。ボス HP 0 の後は切らない
  S.prevAttackWasOff = true;
  // 連打のノーツ外か:一番近いノーツ(アクセント位置か刻みノート)がもう取ってあった(窓の中で使用済みに当たった場合も含む)
  const near = acc && Math.abs(acc.d) <= Math.abs(grid.d) + EPS ? acc.note : grid.note;
  let rapid = used || !!(near && near.used);
  // 取り違え(D116):押した時刻の ±chainSkipNearMs にまだ取っていないノーツがあれば、ずれのノーツ外と同じ(+1、k に数えない)
  if (rapid && CONFIG.chainSkipNearMs > 0 && unusedNoteNear(t, CONFIG.chainSkipNearMs / 1000)) { rapid = false; S.stats.swapOffs = (S.stats.swapOffs || 0) + 1; }
  if (rapid) S.stats.rapidOffs = (S.stats.rapidOffs || 0) + 1;
  offBeatPenalty(t, rapid);
  addMp(CONFIG.mpPerOff);
  S.lastOffAt = t;
  S.stats.offs++; S.stats.grades.OFF++;
  if (used) S.stats.doubles++;
  // ノーツ外方式:基礎 × offDamageCoef × 倍率 × 区間倍率(罰を入れた後の倍率)/ 前の方式:基礎 × 5%
  const fumble = stockOn(); // ストック 0 で外した = ファンブル(今のノーツ外の罰。ダメージなし、D205)
  if (fumble) S.stats.stock.fumbles++;
  const dmg = fumble ? (noteMult(), 0) : dealDamage(CONFIG.offBeatMode === 'notes' ? CONFIG.baseDamage * CONFIG.offDamageCoef * noteMult() * sec : CONFIG.baseDamage * CONFIG.offBeatRate, '#888');
  // ノーツ外の理由(ui 3・7、D119):2度押し / 早い / 遅い / 休み(近くにノーツが無い)
  const nd = tgtAcc && acc ? acc.d : grid.d;
  const reason = used || (near && near.used) ? 'double' : !Number.isFinite(nd) || Math.abs(nd) > restGap(t) ? 'rest' : nd < 0 ? 'early' : 'late';
  return { kind: 'off', double: used, d: grid.d, dmg, locked, m: S.m, inc: S.lastChain?.at === t ? S.lastChain.inc : 1, reason, rapid, fumble };
}

const accentLockedAt = (t) => CONFIG.accentLockMs > 0 && t - S.lastOffAt >= 0 && t - S.lastOffAt <= CONFIG.accentLockMs / 1000 + EPS; // 遅れて届いたタップには、後の外しの禁止をかけない
// 見逃しの +1 がもう付いたノーツを遅れて取った時は、足さない(二重にしない)
const gainHit = (n) => { if (!n.missCounted) gainStock('hit'); };
// 刻み・アクセント・緑のうち一番近い物 { kind, note, d }(同じ近さなら 緑 → アクセント → 刻み)。使用済みかは見ない
function nearestAny(t, grid = nearestTap(t), acc = nearestAccent(t)) {
  let best = null; const gr = nearestGreen(t);
  for (const [kind, x] of [['green', gr], ['accent', acc], ['grid', grid]]) if (x?.note && (!best || Math.abs(x.d) < Math.abs(best.d) - EPS)) best = { kind, note: x.note, d: x.d };
  return best;
}
// 時刻 t の叩きで、その一番近いノーツを取れるか(連打区域の外)
function canTake(t, x) {
  if (!x || x.note.used || x.note.hold) return false;
  const W = CONFIG.windowBeat, WA = CONFIG.windowAccent, EW = CONFIG.offBeatMode === 'notes' ? Math.max(W, (CONFIG.earlyGoodMs || 0) / 1000) : W, near = x.d >= -EW - EPS && x.d <= W + EPS;
  if (x.kind === 'green') return Math.abs(x.d) <= W + EPS;
  if (x.kind === 'grid') return near;
  if (Math.abs(x.d) <= WA + EPS) return !accentLockedAt(t) || !!CONFIG.accentGoodMiss;
  return !!CONFIG.accentGoodMiss && near && !enemyTurnAt(t); // 敵の番では、窓の外のアクセントはノーツ外になる(D230)
}
const MOVE_REST = 0.16; // 合わなかったタップの後、この秒は移動の側のタップを叩きにしない(でたらめな連打で得をしない)
// 移動の側のタップが叩きにならない時の結果。叩きになるなら null
function moveTapNone(t) {
  if (Math.abs(t - S.mergeFrom) <= CONFIG.mergeMs / 1000 + EPS) return { kind: 'merged', d: t - S.mergeFrom }; // 右と同時(どちらが先でも 1 回)
  const z = zoneAt(t);
  if (z) return z.exited ? { kind: 'moveNone', d: NaN } : null; // 区域の中は右と同じ。区域を出た後に届いた物は何もしない
  if (t - S.moveMissAt < MOVE_REST - EPS) { S.moveMissAt = Math.max(S.moveMissAt, t); return { kind: 'moveNone', d: NaN }; } // 捨てたタップでも延ばす(速い連打は通らない。間が空けばすぐ戻る)
  const x = nearestAny(t);
  if (canTake(t, x)) return null;
  S.moveMissAt = Math.max(S.moveMissAt, t);
  return { kind: 'moveNone', d: x?.d ?? NaN };
}

// ---------- 立つ場所(版 0.0.10、N-41)----------
const inGuard = () => Math.hypot(S.player.x - CONFIG.guardPos.x, S.player.y - CONFIG.guardPos.y) <= CONFIG.guardR;
const guardK = () => (inGuard() ? CONFIG.guardRate : 1); // 防御の位置:ノーツに合わせた攻撃だけにかける(アビリティ・ストックの攻撃にはかけない)
// ボーナスの場所:アビリティを拍に合わせて離すと 3 つ。前の円は消える。k = その時の MP の割合
const AREA_POS = { near: [115, 145], far: [340, 380] }; // ボスの真ん中からの距離(近接 / 遠隔)
function spawnAreas(t, k) {
  const [r0, r1] = AREA_POS[CONFIG.areaMode], rnd = (a, b) => a + Math.random() * (b - a);
  S.areas = { at: t, until: t + CONFIG.areaSec, k, spots: [30, 90, 150].map((deg) => { const a = (deg + rnd(-12, 12)) * Math.PI / 180, r = rnd(r0, r1); return { x: BOSS_POS.x + Math.cos(a) * r, y: BOSS_POS.y + Math.sin(a) * r }; }) }; // 下側(y は下向き)
  S.stats.area.made++;
}
// 攻撃が当たった時、円の中にいれば追加の攻撃を 1 回出して、その円を消す
function takeArea(r, t) {
  const A = S.areas;
  if (!A || t < A.at - EPS || t >= A.until || !['accent', 'beat', 'green', 'stock'].includes(r.kind) || !(r.dmg > 0 || r.counter === 'pending')) return;
  const i = A.spots.findIndex((q) => Math.hypot(S.player.x - q.x, S.player.y - q.y) <= CONFIG.areaR);
  if (i < 0) return;
  const [q] = A.spots.splice(i, 1);
  const dmg = dealDamage(Math.max(1, CONFIG.baseDamage * CONFIG.areaRate * mult() * (inSection(t) ? CONFIG.sectionRate : 1) * A.k), C.area); // 取ったのに 0 にはしない
  S.popups.unshift(S.popups.pop()); // 区域の見せ方(zoneHitFx)は最後の数字を大きくするので、元の攻撃の数字を最後に残す
  S.stats.area.taken++; S.stats.area.dmg += dmg;
  r.area = { x: q.x, y: q.y, dmg };
}
// 床の絵:防御の位置の青い円・ボーナスの場所(点線の円に「＋」)・いちばん近い円への矢印
function drawFloorSpots(t, pulse) {
  if (S.result) return; // 結果の画面の後ろには残さない
  const p = S.player, G = CONFIG.guardPos, on = inGuard();
  g.save(); g.lineCap = 'butt';
  g.beginPath(); g.arc(G.x, G.y, CONFIG.guardR, 0, Math.PI * 2);
  g.fillStyle = `rgba(74,163,255,${on ? 0.26 + 0.1 * pulse : 0.1})`; g.fill();
  g.strokeStyle = `rgba(120,190,255,${on ? 0.95 : 0.4})`; g.lineWidth = on ? 3 : 1.5; g.stroke();
  const A = S.areas;
  if (A && t >= A.at && t < A.until && A.spots.length) {
    const R = CONFIG.areaR; g.globalAlpha = Math.min(1, A.until - t); // 最後の 1 秒で薄くなる
    g.strokeStyle = C.area; g.lineWidth = 3; g.setLineDash([9, 6]); g.beginPath();
    for (const q of A.spots) { g.moveTo(q.x + R, q.y); g.arc(q.x, q.y, R, 0, Math.PI * 2); }
    g.fillStyle = 'rgba(46,224,190,0.16)'; g.fill(); g.stroke(); g.setLineDash([]);
    g.fillStyle = C.area; for (const q of A.spots) { g.fillRect(q.x - 11, q.y - 2.5, 22, 5); g.fillRect(q.x - 2.5, q.y - 11, 5, 22); }
    const n = A.spots.reduce((a, b) => (Math.hypot(b.x - p.x, b.y - p.y) < Math.hypot(a.x - p.x, a.y - p.y) ? b : a)), d = Math.hypot(n.x - p.x, n.y - p.y);
    if (d > R + 40) { // 矢印:足元の輪の外から、円の手前まで(長くても 52。長いと先がタンクの絵に隠れる)
      const a1 = Math.min(d - R - 6, 32 + 52);
      g.translate(p.x, p.y); g.rotate(Math.atan2(n.y - p.y, n.x - p.x));
      g.fillRect(32, -2.5, Math.max(0, a1 - 12 - 32), 5); g.beginPath(); g.moveTo(a1, 0); g.lineTo(a1 - 14, -9); g.lineTo(a1 - 14, 9); g.fill();
    }
  }
  g.restore();
}

// 緑のノーツを押した:コンボ +1(n は増やさない・拍の強さはかけない)。結果は押した時刻と着弾の時刻の遅い方で決める(3 章と同じ)
function judgeGreen(gr, t, k = 1) {
  const n = gr.note; n.used = true; n.usedAt = t;
  const grade = gradeOf(gr.d);
  bumpCombo();
  S.pendingCounters.push({ note: n, green: true, t, grade, mult: mult() * guardK(), sec: inSection(t) ? CONFIG.sectionRate : 1, k });
  afterHit();
  const res = resolveCounters(t);
  return { kind: 'green', grade, d: gr.d, dmg: res[0]?.dmg ?? 0, counter: res[0] || 'pending' };
}
// 長押しを離す(callresponse 2 章、D138):離す拍とのずれをリリースの窓(攻撃の 1.4 倍)で判定。外れたら離した分が無くなるだけ(ノーツ外にしない)
function judgeAttackUp(t) {
  holdExpire(t);
  const h = S.holding;
  if (!h) return { kind: 'ignored' };
  S.holding = null;
  const d = t - h.end, sc = CONFIG.releaseScale;
  if (Math.abs(d) > CONFIG.windowBeat * sc + EPS) { S.stats.hold.lost++; return { kind: 'holdLost', d }; }
  const grade = gradeOf(d, sc);
  bumpCombo(); S.groove++;
  const gain = grade === 'GOOD' ? CONFIG.mpPerGood : h.note.turn === 'enemy' ? CONFIG.mpPerHoldPart : CONFIG.mpPerBeat, cap = CONFIG.mpBeatCap || CONFIG.mpMax;
  if (S.mp < cap) S.mp = Math.min(cap, S.mp + gain);
  S.stats.hold.released++; S.stats.devs.push(d);
  const v = mult(); S.stats.multSum += v; S.stats.multCount++; S.stats.nSum += S.n;
  const dmg = dealDamage(CONFIG.baseDamage * CONFIG.gradeCoef[grade] * v * guardK() * h.sec);
  afterHit();
  return { kind: 'holdEnd', grade, d, dmg };
}
// 離さないまま離す拍の窓を過ぎた長押しは、離し損ね(ノーツ外にしない)
function holdExpire(now) {
  const h = S?.holding;
  if (h && now > h.end + CONFIG.windowBeat * CONFIG.releaseScale + EPS) { S.holding = null; S.stats.hold.lost++; }
}
function onAttackUp(t) {
  if (S.result) return null;
  const r = judgeAttackUp(t);
  if (r.kind === 'holdEnd') { setFoot(r.grade, GRADE_COL[r.grade], r.d); audio?.sfx('hit'); fxHit('eighth', r.grade); }
  return r;
}

// アビリティの押し始め(combat 6 の貯めの状態の表)
function abilityDown(t) {
  if (S.charging || S.abilWait) return { kind: 'ignored' };
  const ph = chargeAt(t);
  if (ph && !ph.phaseShot) { S.charging = { start: t, kind: 'phase', phase: ph, shakeAt: -999 }; autoTakeUpTo(t); return { kind: 'phase' }; }
  // ボーナスの貯め(D189・D190):ボーナスノーツの押し始めの窓(刻みの窓)で押した。MP 0 でも押せる。フェーズの貯めより後に決める
  // 貯めになる時間は、押し始めの窓の前の端(−100 ms)から ◎ の 140 ms 前まで(D197。遅れて押してもボーナス)
  const bs = (S.bonusSlots || []).find((x) => !x.used && bonusPressable(x, t));
  if (bs) { takeSlot(bs); S.charging = { start: t, kind: 'bonus', slot: bs, phase: null, shakeAt: -999 }; autoTakeUpTo(t); return { kind: 'bonus' }; }
  // 早押し(版 0.0.9、N-43):頭の 2 拍前から押してよい。押したまま頭が来たら、そのノーツの貯めが始まる(promoteCharge)
  const ahead = abilAhead(t), wait = () => { S.abilWait = { start: t, ahead, shakeAt: -999 }; };
  if (enemyTurnAt(t)) { // 敵の番は始められない(D230)。待てない時はボタンが 0.3 秒暗くなるだけ
    if (ahead) { wait(); return { kind: 'wait' }; }
    S.abilBlockAt = t; S.stats.abilityBlocked = (S.stats.abilityBlocked || 0) + 1; return { kind: 'enemyTurn' };
  }
  if (S.mp >= CONFIG.abilityCost) { S.charging = { start: t, kind: 'normal', phase: null, shakeAt: -999, ahead }; autoTakeUpTo(t); return { kind: 'normal' }; }
  if (ahead) { // MP が足りない時:窓にノーツがあれば今までどおり叩きとして取り(D188)、押したまま待つ
    const hit = !inBonusGap(t) && noteInReach(t); wait();
    return hit ? { kind: 'wait', attack: judgeAttack(t) } : { kind: 'wait' };
  }
  S.mpFailAt = t;
  // 不発でも攻撃(D188):MP が足りずに貯めにならない押しは、その時刻で攻撃として判定(攻撃のボタンと mergeMs 以内なら 1 回にまとまる)
  // ボーナスの間(押し始めの 150 ms 前〜◎ の 140 ms 後)の空振りは、攻撃にせず何もしない(D197。D188 の例外。中は刻みノートを消してあり、ノーツ外になるため)
  if (inBonusGap(t)) return { kind: 'bonusIdle' };
  return { kind: 'nomp', attack: judgeAttack(t) };
}
const inBonusGap = (t) => (S.bonusSlots || []).some((x) => t >= x.startTime - BONUS_CLEAR_BEFORE - EPS && t <= x.endTime + CONFIG.windowBeat * CONFIG.releaseScale + EPS);
// 右の叩きで取れるノーツが窓にあるか(一番近い物が使用済みなら、早押しで取れる次の物も見る)
function noteInReach(t) {
  if (zoneAt(t)) return true;
  const x = nearestAny(t); if (canTake(t, x)) return true;
  return !!x?.note.used && x.kind !== 'green' && CONFIG.offBeatMode === 'notes' && !enemyTurnAt(t) && !!nextUnusedNote(t, Math.max(CONFIG.windowBeat, (CONFIG.earlyGoodMs || 0) / 1000));
}
// 頭まで 2 拍以内に来ている、まだ使っていない貯めのノーツ(ボタンが光り始める時と同じ)。無ければ null
function abilAhead(t) {
  const lead = 2 * 60 / chart.tempo.bpmAt(Math.max(0, t)), near = (x) => x.startTime > t && t >= x.startTime - lead - EPS;
  const ph = S.charges.find((c) => !c.phaseShot && near(c)), bs = (S.bonusSlots || []).find((x) => !x.used && near(x));
  return ph && !(bs && bs.startTime < ph.startTime) ? { kind: 'phase', at: ph.startTime, phase: ph } : bs ? { kind: 'bonus', at: bs.startTime, slot: bs } : null;
}
// ボーナスの貯めになる時間か:押し始めの窓の前の端から、◎ のリリースの窓(140 ms)の前まで(D197)
function bonusPressable(x, t) { return t >= x.startTime - Math.min(CONFIG.windowBeat, BONUS_CLEAR_BEFORE) - EPS && t <= x.endTime - CONFIG.windowBeat * CONFIG.releaseScale + EPS; }
// 通常の貯めのまま貯めフェーズに入ったら、フェーズの貯めに変わる(そのフェーズでまだ撃っていなければ)
// 早押し(版 0.0.9):頭が来たら、待ちは貯めになり、2 拍前からの通常の貯めはボーナスの貯めに替わる(どちらも時刻どおりに押した時と同じ)
//  lag = 頭からこの秒だけ遅らせて替える(画面の側だけ。頭の直前に離した知らせが、少し遅れて届いても間に合うように)
function promoteCharge(t, lag = 0) {
  const w = S.abilWait;
  if (w && t - lag >= w.ahead.at - EPS) {
    const a = w.ahead; S.abilWait = null;
    if (a.kind === 'phase' ? !a.phase.phaseShot : !a.slot.used) { S.charging = { start: a.at, seen: w.start, kind: a.kind, phase: a.phase || null, slot: a.slot, shakeAt: w.shakeAt }; if (a.slot) takeSlot(a.slot); }
  }
  const c = S.charging;
  if (!c || c.kind !== 'normal') return;
  if (c.ahead?.kind === 'bonus' && !c.ahead.slot.used && t - lag >= c.ahead.at - EPS) { c.kind = 'bonus'; c.slot = c.ahead.slot; takeSlot(c.slot); return; }
  const ph = chargeAt(t);
  if (ph && !ph.phaseShot) { c.kind = 'phase'; c.phase = ph; }
}
// アビリティの威力の割合 = MP ÷ 40(上限 1。版 0.0.10、N-44)。1 未満は画面の MP が「0」なので 0
const mpRatio = () => (S.mp < 1 ? 0 : Math.min(1, S.mp / CONFIG.abilityCost));
const phaseMul = (r = mpRatio()) => (CONFIG.phaseChargeBase + S.mp * CONFIG.phaseChargePerMp) * r; // 貯めフェーズ:0.5〜1.5 倍に、さらに割合
function takeSlot(x) { x.used = true; S.stats.bonus.pressed++; }
// リリース
function abilityUp(t) {
  promoteCharge(t);
  if (S.abilWait) { S.abilWait = null; return { kind: 'ignored' }; } // 頭より前に離した:何も起きない
  const c = S.charging;
  if (!c) return { kind: 'ignored' };
  autoTakeUpTo(t); const ratio = mpRatio(); // 割合は離した時の MP で(この下で取る 1 拍先までのノーツの MP は入れない。N-44)
  autoTakeUpTo(t + 60 / chart.tempo.bpmAt(Math.max(0, t))); // 離す時の 1 拍後までの右ノーツも取る(D207「前後 1 拍」)
  S.charging = null;
  const sc = CONFIG.releaseScale, W = CONFIG.windowBeat * sc; // リリースの窓 = 140 ms
  let just = null;
  for (const r of S.releaseNotes) {
    if (r.used) continue;
    const d = t - r.time;
    if (Math.abs(d) <= W + EPS && (!just || Math.abs(d) < Math.abs(just.d))) just = { note: r, d };
  }
  let kind, grade = null, rate, d;
  const bd = c.kind === 'bonus' ? t - c.slot.endTime : Infinity;
  if (Math.abs(bd) <= W + EPS) { // ボーナス:◎ の窓で離した = 10 × 段階(bonusPower)
    kind = 'bonus'; d = bd; grade = gradeOf(d, sc); rate = CONFIG.bonusPower * CONFIG.gradeCoef[grade];
  } else if (just) {
    just.note.used = true; kind = 'just'; d = just.d; grade = gradeOf(d, sc);
    rate = CONFIG.abilityJust * CONFIG.gradeCoef[grade];
  } else {
    d = t - chart.tempo.beatToTime(Math.round(beatAt(t)));
    if (Math.abs(d) <= W + EPS) { kind = 'quarter'; grade = gradeOf(d, sc); rate = CONFIG.abilityQuarter * CONFIG.gradeCoef[grade]; }
    else { kind = 'loose'; rate = CONFIG.abilityLoose; }
  }
  let mpFactor = 1;
  const mpBefore = S.mp;
  if (c.kind === 'phase') { mpFactor = phaseMul(ratio); S.mp = 0; c.phase.phaseShot = true; }
  else if (c.kind === 'bonus') { mpFactor = ratio; if (CONFIG.bonusMpCost > 0) { const used = Math.min(S.mp, CONFIG.bonusMpCost); mpFactor *= 0.5 + used / 60; S.mp -= used; } if (kind === 'bonus') addMp(CONFIG.bonusMpGain); } // D194:MP は使わない。◎ で離せたら MP +10(弱めない)。威力は割合(N-44)
  else { // 貯めの間にノーツ外の守りで MP を使って費用に足りなくなった分だけ弱める(V008-9 の指摘 2)。?offkeep=off では前のまま
    if (offKeepOn()) mpFactor = ratio;
    S.mp = Math.max(0, S.mp - CONFIG.abilityCost);
  }
  // リリースの拍外:ノーツ外方式ではノーツ外にしない(m もコンボも変わらない。D93)。前の方式は攻撃の拍外と同じ罰
  if (kind === 'loose') { if (CONFIG.offBeatMode !== 'notes') offBeatPenalty(t); S.stats.releaseGrades.OFF++; }
  else { bumpCombo(); S.groove++; S.stats.releaseGrades[grade]++; } // リリースもノリは刻みと同じ扱い(combat 3.3)
  S.stats.releases[kind] = (S.stats.releases[kind] || 0) + 1;
  const sec = inSection(t) ? CONFIG.sectionRate : 1;
  // 押している間に自動で取った右ノーツ:1 つにつき 基礎 × GREAT の係数 × 拍の強さ を上乗せ(倍率・区間は離した時の値、D207)。MP の割合もかける(N-44)
  const autoAdd = (c.auto || []).reduce((a, w) => a + CONFIG.baseDamage * CONFIG.gradeCoef.GREAT * w * mult() * sec * ratio, 0);
  const dmg = dealDamage(CONFIG.baseDamage * rate * mult() * sec * mpFactor + autoAdd, kind === 'just' || kind === 'bonus' ? C.pink : kind === 'quarter' ? C.violet : '#aaa');
  if (autoAdd > 0) S.stats.stock.autoDmg += Math.round(autoAdd);
  if (c.kind === 'bonus') { if (kind === 'bonus') S.stats.bonus.released++; S.stats.bonus.dmg.push({ at: Math.round(t * 100) / 100, kind, dmg, mpFactor: Math.round(mpFactor * 1000) / 1000 }); }
  afterHit();
  if (kind !== 'loose' && ratio > 0) spawnAreas(t, ratio); // 拍に合わせて離した:ボーナスの場所(N-41)
  return { kind, grade, d, dmg, charge: c.kind, mpBefore, mpFactor, auto: (c.auto || []).length, autoAdd: Math.round(autoAdd) };
}
function cancelCharge() { S.charging = null; S.abilWait = null; }

// 入力 → 判定 → 演出
const GRADE_COL = { PERFECT: '#e6fdff', GREAT: '#3ff0ff', GOOD: '#5fa8bd' };
function onAttack(t, move = false) {
  if (S.result) return null;
  return showAttack(judgeAttack(t, move), t);
}
// 連打の字の大きさ(cs = 数え上げ、fin = 終わりの合計)と高さ cy(窓の座標)、いちばん弾んだ時の字の上の端 top、番の帯の字(30 px)の下の端 band。k = 窓の座標の倍率
function rushSize(k) {
  const cs = Math.max(30, 18 / k), fin = Math.max(36, 20 / k), cy = (MOBILE.on && MOBILE.portrait ? PORTRAIT.topInset / MOBILE.s : 0) + 34 + 24 + cs * 0.75 + 6, big = Math.max(cs * 1.18, fin);
  return { cs, cy, fin, top: cy - big * 0.4, band: (MOBILE.portrait ? PORTRAIT.topInset / MOBILE.s : 0) + 34 + 12 }; // 0.4 = 字の真ん中から上・下の端まで
}
// 連打区域のフィールドの文字と縁(D223・D224):1 小節前から縁がレモン色に拍で光る、入った時に RUSH!、間は RUSH n HIT 合計、終わりはフィニッシュで合計を 1 秒
function drawRushField(t, pulse, shakeY = 0) {
  const outline = (txt, x, y, size, col) => { g.font = `bold ${size}px sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round'; g.lineWidth = Math.max(5, size / 6); g.strokeStyle = 'rgba(0,0,0,0.85)'; g.strokeText(txt, x, y); g.fillStyle = col; g.fillText(txt, x, y); };
  const bl = 60 / chart.tempo.bpmAt(Math.max(0, t)), nextZ = (S.zones || []).find((z) => t < z.startTime && z.startTime - t <= 4 * bl), z = zoneAt(t);
  if (nextZ) { // 1 小節前:縁が拍で光る
    const a = 0.35 + 0.5 * pulse; g.save(); g.strokeStyle = `rgba(246,255,122,${a})`; g.lineWidth = 10; g.strokeRect(5, 5, VIEW.w - 10, VIEW.h - 10); g.restore();
  }
  // 数え上げ・フィニッシュの合計は、窓の上の端(縦は HUD のすぐ下)の真ん中に(T31b。ボスの近くの重ねた数字と重ねない)
  const { cs, cy: cy0, fin } = rushSize(viewScale), cy = MOBILE.on && MOBILE.portrait ? cy0 - shakeY : cy0; // 縦は字の縦の揺れを打ち消す(判定の字は揺れないので、揺れると重なる。N-56) // 番の切り替わりの帯(窓の上の端から 34 ± 24)のすぐ下
  // RUSH!:入った瞬間は窓の真ん中に大きく、0.5 秒で縮みながら数え上げの所へ動いて消える(T31b)
  const ek = (t - (S.rushEnterAt ?? -9)) / 0.5;
  if (ek >= 0 && ek < 1) { const e = ek * ek * (3 - 2 * ek), big = minPx(64, 28); g.globalAlpha = ek > 0.8 ? (1 - ek) / 0.2 : 1; outline('RUSH!', VIEW.w / 2, VIEW.h * 0.42 + (cy - VIEW.h * 0.42) * e, big + (cs - big) * e, C.gold); g.globalAlpha = 1; }
  const f = S.rushFinish, fk = f ? 1 - (t - f.at) / 1.0 : 0; // フィニッシュ:合計を大きく 1 秒
  if (fk > 0) { g.globalAlpha = Math.min(1, fk * 3); outline(`${f.hits} HIT  ${Math.round(f.total).toLocaleString('en-US')}`, VIEW.w / 2, cy, fin, C.gold); g.globalAlpha = 1; }
  else if (z && z.presses > 0 && !(ek >= 0 && ek < 1)) { // 数え上げ(数が増えた時に弾む)
    const bk = Math.max(0, 1 - (t - (S.rushBumpAt ?? -9)) / 0.15);
    outline(`RUSH ${z.presses} HIT  ${Math.round(z.dmg).toLocaleString('en-US')}`, VIEW.w / 2, cy, cs * (1 + 0.18 * bk), '#ffffff');
  }
}
// 区域の中の押しの演出(D218):ボスに大きな当たりのエフェクトを使った数に合わせて 3〜6 個(白・レモン色・ピンク)、ダメージの数字を大きく、揺れを足す
const ZONE_FX_COLORS = ['#ffffff', '#f6ff7a', '#ffb8e6'];
function zoneHitFx(k, dmg) {
  const n = Math.min(6, 2 + Math.ceil(Math.sqrt(Math.max(1, k))));
  for (let i = 0; i < n; i++) {
    const col = ZONE_FX_COLORS[i % 3], ox = (Math.random() - 0.5) * 120, oy = (Math.random() - 0.5) * 90;
    fx.ring(BOSS_POS.x + ox, BOSS_POS.y + oy, col, 20, 150 + Math.random() * 60, 0.45, 7);
    fx.burst(BOSS_POS.x + ox, BOSS_POS.y + oy, col, 14, 380, 11, 0.5);
  }
  const z = zoneAt(S.t), hits = z ? z.presses : 1;
  const pp = S.popups[S.popups.length - 1]; if (pp && dmg) { pp.size = 30 + Math.min(14, k); pp.x = BOSS_POS.x - 40 + ((hits * 23) % 80); pp.y = BOSS_POS.y - 50 - (hits % 5) * 16; } // 数字を少しずつずらして重ねる(D224)
  S.zoneKick = Math.min(10, (S.zoneKick || 0) + 5); S.boss.shake = 0.3; // 揺れ +5(D224。1 フレーム 2 % の上限は zoneShakeOffset で守る)
  // ヒットストップ 40 ms(フィールドだけ。レーン・判定・曲の時刻は止めない)・ボスの白い光とのけぞり・数え上げの弾み・的の弾み・振動・音
  holdFieldRaw(CONFIG.zoneHitStopMs);
  S.rushHitAt = S.t; S.rushBumpAt = S.t; bossSquash(0.05, 0, 3); // 弾かれは今の 6 px(D224)のまま
  if (input.source === 'touch') input.vibrate(12);
  audio?.sfx('hit', null, rushPitch(hits));
  if (z && z.left <= 0) startRushFinish(z); // 使い切った最後の 1 回もフィニッシュ
}
// 区域の中の当たりの音の高さ:HIT ごとに半音上げ、12 HIT で 1 オクターブ上まで(D225)
const rushPitch = (hits) => 880 * 2 ** (Math.min(12, Math.max(0, hits - 1)) / 12);
const calmFx = () => !cameraOn() || REDUCED_MOTION; // 酔い対策(揺れ 1/3・白い光 0.3・のけぞり半分)
// 区域の終わりのフィニッシュ(見せるだけ。ダメージは足さない、D224)
function startRushFinish(z) {
  if (!z || z.finished || !z.presses) return;
  z.finished = true;
  S.rushFinish = { at: S.t, hits: z.presses, total: z.dmg };
  fx.ring(BOSS_POS.x, BOSS_POS.y, '#ffffff', 30, 380, 0.7, 12); fx.ring(BOSS_POS.x, BOSS_POS.y, '#f6ff7a', 20, 300, 0.6, 9); fx.burst(BOSS_POS.x, BOSS_POS.y, '#ffb8e6', 40, 600, 14, 0.7);
  S.zoneKick = 10; S.boss.shake = 0.5;
  holdField(CONFIG.hitStopMs.rushFinish); bossSquash(0.10, 8, 5); if (juiceOn()) camPunch('big'); // 締めくくり(3.1・3.4)
}
// 区域の間のカメラの揺れ(D218):振れ幅 8 フィールド px、拍で強弱、押すたびに足す。?camera=off・視差効果を減らす・「カメラ:固定」は 3 分の 1。
//  1 フレームの動きは画面の幅の 2 % まで(なめらかな揺れにして、前のフレームとの差も抑える)。フィールドだけ揺らす(HUD・レーン・タッチは揺らさない)
const REDUCED_MOTION = (() => { try { return !!globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches; } catch { return false; } })();
function zoneShakeOffset(t, dt) {
  const z = zoneAt(t);
  S.zoneKick = Math.max(0, (S.zoneKick || 0) - dt * 12);
  let x = 0, y = 0;
  if (z || (S.rushFinish && S.t - S.rushFinish.at < 0.4)) { // 区域を出た時のフィニッシュも 0.4 秒揺らす(qa 追記 28)
    const amp = (8 * (0.6 + 0.4 * beatPulse(t)) + S.zoneKick) * (cameraOn() && !REDUCED_MOTION ? 1 : 1 / 3) * (S.cam?.zoom || 1);
    x = amp * Math.sin(t * 2 * Math.PI * 5.3); y = amp * Math.cos(t * 2 * Math.PI * 4.1);
  }
  const [px, py] = S.zoneShakePrev || [0, 0], lim = 0.02 * VIEW.w * Math.min(1, Math.max(dt, 1 / 60) * 60), d = Math.hypot(x - px, y - py);
  if (d > lim) { x = px + (x - px) * lim / d; y = py + (y - py) * lim / d; }
  const step = Math.hypot(x - px, y - py) * (1 / 60) / Math.max(dt, 1 / 240);
  S.zoneShakeMax = Math.max(S.zoneShakeMax || 0, z ? Math.hypot(x - px, y - py) : 0);
  S.zoneShakePrev = [x, y];
  return [x, y];
}
// 攻撃の判定の見せ方(攻撃のボタンと、MP 不足のアビリティの押し、D188)
function showAttack(r, t) {
  if (r.kind === 'merged' || r.kind === 'moveNone' || r.kind === 'moveShare') return r; // 同時押しのまとめ:2 回目は何も起きない
  if (r.area) { const { x, y } = r.area; fx.ring(x, y, C.area, CONFIG.areaR, CONFIG.areaR + 40, 0.35, 5); fx.beam(x, y, BOSS_POS.x, BOSS_POS.y, C.area, 9, 0.2); fx.burst(BOSS_POS.x, BOSS_POS.y, C.area, 18, 320, 6, 0.45); } // ボーナスの場所の追加の攻撃
  if (r.zoneK > 0) { zoneHitFx(r.zoneK, r.dmg); const z = zoneAt(t); if (z) { const X = Math.max(1, Math.round((z.endBeat - z.startBeat) * 2)); for (let i = 0; i < X; i++) { const tt = chart.tempo.beatToTime(z.startBeat + i / 2); if (Math.abs(tt - t) < 0.1 && !(S.rushDots ??= new Map()).has(tt)) { S.rushDots.set(tt, S.t); break; } } } }
  // レーンの的に押したずれの縦線を残す(ui 4)。ノーツ外は一番近い刻みノートとのずれ
  { const d = Number.isFinite(r.d) ? r.d : nearestTap(t)?.d; if (Number.isFinite(d) && Math.abs(d) < 0.3) (S.ticks ??= []).push({ at: S.t, d, side: sideNear(t - d) }); }
  if (r.kind === 'accent') { setJudge(`ACCENT ${r.grade}`, C.gold, 17, 1, fastSlow(r.grade, r.d)); S.foot = null; S.accentFlashAt = S.t; audio?.sfx('bonus'); fxHit('bonus', r.grade); if (!r.zoneK) bossSquash(0.05, 3, 2); if (r.mpUp) suckToMp(); } // 吸い込みは MP が増えた時だけ(3.3。レビュー 8)
  else if (r.kind === 'beat') { setFoot(r.grade, GRADE_COL[r.grade], r.d); audio?.sfx('hit'); fxHit(r.quarter ? 'quarter' : 'eighth', r.grade); if (!r.zoneK && r.grade !== 'GOOD') bossSquash(0.03); if (r.counter && r.counter !== 'pending') showCounter(r.counter); }
  else if (r.kind === 'stock') { if (!JUDGE_MIN) S.foot = { text: r.zone ? `×${S.stock}` : r.mp ? 'MP' : 'STOCK', color: C.gold, at: S.t, fs: '' }; audio?.sfx('hit'); fxHit('eighth', 'GOOD'); if (!r.zoneK) bossSquash(0.05, 3, 2); }
  else if (r.kind === 'keepMiss') { if (!JUDGE_MIN) S.foot = { text: 'MISS', color: '#9aa0b0', at: S.t, fs: '' }; audio?.sfx('miss'); } // N-34(0.0.8):撃破後・使える物なし。コンボは切らない
  else if (r.kind === 'zoneEmpty') { audio?.sfx('hit'); fxHit('eighth', 'GOOD'); S.popups[S.popups.length - 1].size = 12; } // 区域の中でストック 0:小さい数字と当たりの光だけ(N-42)
  else if (r.kind === 'zoneTail') { /* 区域の名残(D250):何もしない */ }
  else if (r.kind === 'green') { setFoot(r.grade, GRADE_COL[r.grade], r.d); audio?.sfx('hit'); fxHit('quarter', r.grade); if (r.counter && r.counter !== 'pending') showCounter(r.counter); }
  else { S.foot = { text: r.fumble ? 'FUMBLE' : `OFF ${OFF_REASON[r.reason] || ''}`.trim(), color: r.fumble ? '#ff8aa0' : '#9aa0b0', at: S.t, fs: '' }; audio?.sfx('miss'); fxHit('miss'); if (CONFIG.offBeatMode === 'notes') S.comboBreakAt = S.t; }
  return r;
}
function onAbilityDown(t) {
  if (S.result) return null;
  const r = abilityDown(t);
  if (r.kind === 'phase' || r.kind === 'normal' || r.kind === 'bonus') audio?.sfx('charge'); // MP 不足は貯めの音を鳴らさない(MP バーが光る)
  if (r.attack) showAttack(r.attack, t); // 不発でも攻撃(D188)
  return r;
}
function onAbilityUp(t) {
  if (S.result) return null;
  const r = abilityUp(t);
  if (r.kind === 'ignored') return r;
  S.meStretchAt = S.t; // 離した瞬間に自機の背を伸ばす(3.2)
  if (r.kind === 'just') { setJudge(`JUST ${r.grade}`, C.pink, 22, 2, fastSlow(r.grade, r.d)); audio?.sfx('ability'); fxHit('just', r.grade); S.hitStop = 2; bossSquash(0.10, 8, 5); }
  else if (r.kind === 'bonus') { setJudge(`BONUS ${r.grade}`, C.pink, 22, 2, fastSlow(r.grade, r.d)); audio?.sfx('ability'); fxHit('just', r.grade); bossSquash(0.10, 8, 5); }
  else if (r.kind === 'quarter') { setJudge(r.grade, C.violet, 17, 0, fastSlow(r.grade, r.d)); audio?.sfx('abilityNormal'); fxHit('quarterRelease', r.grade); }
  else { S.foot = { text: 'OFF', color: '#9aa0b0', at: S.t, fs: '' }; audio?.sfx('abilityNormal'); fxHit('looseRelease'); }
  return r;
}

// ---------- かすり(tempo 0 章、D232)----------
// 着弾の瞬間に範囲の外で、縁から grazePx 以内。1 拍に 1 回、無敵の間・HP 0 の後・大技は数えない。MP は番の終わり(こちらの番の最初の拍)にまとめて
function checkGraze(a, t) {
  if (!tempoNew() || !S.graze || a.def.shape === 'tankshadow' || S.failed) return;
  if (t - S.lastHurt < CONFIG.invulnTime) return;
  const key = Math.round(a.impactBeat * 1e4);
  if (S.graze.beats.has(key)) return;
  const p = S.player, R = CONFIG.hitRadius + CONFIG.grazePx;
  let dir = null;
  for (let i = 0; i < 16 && !dir; i++) { const ang = i * Math.PI / 8; if (inside(a, p.x + Math.cos(ang) * R, p.y + Math.sin(ang) * R)) dir = ang; }
  if (dir === null) return;
  S.graze.beats.add(key);
  S.graze.pend += CONFIG.grazeMp; S.stats.graze.count++;
  const r0 = CONFIG.hitRadius + 6, sx = p.x + Math.cos(dir) * r0, sy = p.y + Math.sin(dir) * r0;
  fx.burst(sx, sy, C.ally, 10, 160, 3, 0.2); fx.ring(sx, sy, '#e6fdff', 3, 16, 0.2, 2); // シアンの小さな火花(文字なし)
  audio?.sfx('click', null, 2400); // 短い高い音(graze の音は audio.js に無いので click を高く)
}
function flushGraze(t) {
  const gz = S.graze;
  if (!gz || gz.pend <= 0) return;
  addMp(gz.pend); S.stats.graze.mp += gz.pend; gz.gain = gz.pend; gz.gainAt = t; gz.pend = 0;
}
// こちらの番に始めた通常の貯めは、敵の番に入って 1 拍まで離せる。過ぎたら止める(MP は使わない、D230)。貯めフェーズに入るなら止めない
function cutChargeInEnemyTurn(t) {
  const c = S.charging;
  if (!c || c.kind !== 'normal' || !enemyTurnAt(t) || chargeAt(t)) return;
  const sp = turnSpanAt(t);
  if (!sp || c.start >= sp.start) return;
  if (t > sp.start + 60 / chart.tempo.bpmAt(Math.max(0, sp.start)) + EPS) { S.charging = null; S.stats.chargeCut = (S.stats.chargeCut || 0) + 1; if (c.ahead && c.ahead.at > t) S.abilWait = { start: c.start, ahead: c.ahead, shakeAt: c.shakeAt }; } // 2 拍前からの物は待ちに移す
}

// ---------- 攻撃の形 ----------
function resolveGeo(a) {
  const d = a.def, p = S.player;
  const ref = (k) => (k === 'player' ? { x: p.x, y: p.y } : k === 'boss' ? { ...BOSS_POS } : k === 'tank' ? { ...TANK_POS } : { x: k[0], y: k[1] });
  const geo = { shape: d.shape };
  if (d.shape === 'circle' || d.shape === 'donut' || d.shape === 'cross') Object.assign(geo, ref(d.at));
  if (d.shape === 'line' || d.shape === 'fan') {
    const o = ref(d.from); const tgt = ref(d.aim ?? 'player');
    let ang = Math.atan2(tgt.y - o.y, tgt.x - o.x);
    if (typeof d.angleDeg === 'number') ang = d.angleDeg * Math.PI / 180;
    Object.assign(geo, o, { ang });
  }
  if (d.shape === 'rect') { const [x, y, w, h] = d.rect; Object.assign(geo, { x, y, w, h }); }
  if (d.shape === 'tankshadow') Object.assign(geo, { tx: TANK_POS.x, ty: TANK_POS.y, ang: Math.atan2(TANK_POS.y - BOSS_POS.y, TANK_POS.x - BOSS_POS.x) });
  if (d.shape === 'safezone') geo.safe = d.safe;
  return geo;
}
function inside(a, px, py) {
  const d = a.def, G = a.geo;
  switch (G.shape) {
    case 'circle': return Math.hypot(px - G.x, py - G.y) <= d.radius;
    case 'donut': { const r = Math.hypot(px - G.x, py - G.y); return r >= d.inner && r <= d.outer; }
    case 'line': {
      const dx = Math.cos(G.ang), dy = Math.sin(G.ang), vx = px - G.x, vy = py - G.y;
      const along = vx * dx + vy * dy, perp = Math.abs(vx * dy - vy * dx);
      return along >= 0 && along <= d.length && perp <= d.width / 2;
    }
    case 'fan': {
      const vx = px - G.x, vy = py - G.y, r = Math.hypot(vx, vy);
      if (r > d.radius) return false;
      let da = Math.atan2(vy, vx) - G.ang; da = Math.atan2(Math.sin(da), Math.cos(da));
      return Math.abs(da) <= (d.angle * Math.PI / 180) / 2;
    }
    case 'rect': return px >= G.x && px <= G.x + G.w && py >= G.y && py <= G.y + G.h;
    case 'cross': { const dx = Math.abs(px - G.x), dy = Math.abs(py - G.y), w = d.width / 2, L = d.length ?? 1000; return (dy <= w && dx <= L) || (dx <= w && dy <= L); } // 十字
    case 'safezone': return !G.safe.some(([cx, cy, r]) => Math.hypot(px - cx, py - cy) <= r); // 安全な円の外が全部
    case 'tankshadow': return !inTankShadow(a, px, py);
  }
  return false;
}
function inTankShadow(a, px, py) {
  const G = a.geo, d = a.def;
  const dx = Math.cos(G.ang), dy = Math.sin(G.ang), vx = px - G.tx, vy = py - G.ty;
  const along = vx * dx + vy * dy, perp = Math.abs(vx * dy - vy * dx);
  return along >= 0 && along <= d.length && perp <= d.width / 2;
}
// 被弾の判定。当たり半径が 0 なら中心の 1 点、そうでなければ中心と周りの 8 点のどれかが入れば被弾
function hitTest(a, px, py) {
  if (inside(a, px, py)) return true;
  const r = CONFIG.hitRadius;
  if (r <= 0) return false;
  for (let i = 0; i < 8; i++) {
    const ang = i * Math.PI / 4;
    if (inside(a, px + Math.cos(ang) * r, py + Math.sin(ang) * r)) return true;
  }
  return false;
}

// ---------- 一時停止(combat 2)----------
function pauseGame() {
  resumeNo++; // 音が動くのを待っている再開を取り消す(一時停止の間に窓を離れた時・リトライの後も)
  if (phase !== 'playing' && phase !== 'countdown') return;
  halt.auto = false; halt.holdUntil = 0; // 音が止まった時の物は update が入れ直す
  if (phase === 'playing') S.pausedAt = songTimeAt(performance.now());
  S.t = S.pausedAt;
  S.countdown = null;
  cancelCharge(); // 押していたアビリティは取り消し(MP は減らない)
  audio.stop();
  input.reset();
  inputQueue.length = 0;
  phase = 'paused';
}
let resumeNo = 0;
// 音が止められていたら、タップの中で動かしてから再開する。2 秒で動かなければ一時停止のまま(もう一度タップできる)
function resumeGame() {
  if (phase !== 'paused') return;
  const w = haltWait(), made = audio.remade, no = ++resumeNo, woken = audio.wake();
  if (audio.ctx.state === 'running') { resumeNow(); return; }
  // 待つ間にまたタップされても、待ち始めの時刻(at)は動かさない。2 秒たつごとに「動かなかった」と 1 回数える。音を作り直した時だけ待ち直す
  const now = performance.now(), late = !!w && now >= w.next;
  if (late) halt.miss++;
  halt.wait = w && !(audio.remade && !made) ? { no, at: w.at, next: late ? now + HALT_WAIT : w.next } : { no, at: now, next: now + HALT_WAIT };
  audio.awake(woken).then((ok) => {
    if (no !== resumeNo || phase !== 'paused') return;
    halt.wait = null;
    if (ok) halt.miss = 0;
    if (document.hidden) return; // 窓を離れている間は、再開も数えることもしない
    if (ok) resumeNow(); else halt.miss++;
  });
}
// 音が止まった時の案内(版 0.0.11、N-50)。字とタップの守りだけに使う数で、音を作り直すしくみ(audio.js)は変えない
//  wait = 音が動くのを待っている印(no が今の resumeNo と同じ間だけ効く)、miss = 続けて「動かなかった」数(動いた時だけ 0)、
//  stops = 止まりの数(遊ぶ間に時計が HALT_CLEAR 秒進んだら 0。作り直し・リトライでは戻さない)、ran・clock = その秒と前のコマの時計、
//  auto = 今の一時停止は音が止まったせい、holdUntil = この時刻までは一時停止の画面のタップとキーを受けない(連打の勢いでリトライを押さないため)
const HALT_WAIT = 2000, HALT_HOLD = 500, HALT_CLEAR = 20;
const halt = { wait: null, miss: 0, stops: 0, ran: 0, clock: null, auto: false, holdUntil: 0 };
const haltHeld = () => performance.now() < halt.holdUntil;
const haltWait = () => (phase === 'paused' && halt.wait?.no === resumeNo ? halt.wait : null);
// 一時停止の画面に出す字 [字, 色]。ふだんは null
function haltNote() {
  const w = haltWait();
  if (w && performance.now() - w.at < HALT_WAIT) return ['音を動かしています…', C.text];
  if ((halt.stops >= 2 && halt.auto) || audio?.deadRun >= 2 || (halt.miss >= 2 && audio?.remade)) return ['音が止まりました。ページを開き直してください', C.notice];
  if (halt.miss > 0 || w) return [`音が動きませんでした。もう一度${input.source === 'touch' ? 'タップ' : '押'}してください`, C.notice];
  return halt.auto ? ['音が止まったので、一時停止しました', C.text] : null;
}
function resumeNow() {
  halt.wait = null; halt.miss = 0; halt.auto = false; halt.holdUntil = 0;
  const P = S.pausedAt;
  const beatLen = 60 / chart.tempo.bpmAt(Math.max(0, P));
  const cd = CONFIG.countdownBeats * beatLen;
  // 1 つ目のクリックを少し先の ctx 時刻に置き、そこから cd 秒後に曲の時刻 P の音が鳴るように曲頭の ctx 時刻を決め直す
  // (前は「今聞こえている時刻」を基準にしていたので、1 つ目が出力遅延の分だけ過去に予定されていた。QA Q14)
  const lat = audio.ctx.outputLatency || audio.ctx.baseLatency || 0;
  const firstClick = audio.ctx.currentTime + lat + 0.05; // 「今 + 出力遅延 + 50 ms」より後(combat 2)
  const startTime = firstClick + cd - P;
  audio.resumeAt(chart.bgm, P, startTime);
  for (let i = 0; i < CONFIG.countdownBeats; i++) {
    audio.sfx(i === CONFIG.countdownBeats - 1 ? 'clickLast' : 'click', startTime + P - cd + i * beatLen);
  }
  S.countdown = { P, cd, beatLen, startTime };
  phase = 'countdown';
}

// ---------- 更新 ----------
function update(perfNow) {
  if (audio.clockDead(perfNow)) { pauseGame(); halt.stops++; halt.ran = 0; halt.auto = true; halt.holdUntil = performance.now() + HALT_HOLD; return; } // 音の時計が止まった:一時停止にして、次のタップで音を作り直す
  { const c = audio.ctx.currentTime; if (phase === 'playing' && halt.clock !== null) { halt.ran += Math.max(0, Math.min(0.25, c - halt.clock)); if (halt.ran >= HALT_CLEAR) { halt.ran = 0; halt.stops = 0; } } halt.clock = c; } // 1 コマで足すのは 0.25 秒まで(一時停止の間に進んだ分を数えない)
  const dt = Math.min(0.05, (perfNow - S.lastFrame) / 1000);
  S.lastFrame = perfNow;
  audio.update();
  const t = songTimeAt(perfNow);
  if (phase === 'countdown') {
    // カウントダウン中は曲の時刻を P で止め、動けない
    S.countdown.remain = S.countdown.P - t;
    if (t < S.countdown.P) { S.t = S.countdown.P; return; }
    phase = 'playing'; S.countdown = null; S.pausedAt = null;
  }
  S.t = t;
  if (S.result) return;
  const frameFailedBefore = !!S.failed;

  processInputs();
  if (S.abilWait && !S.abilWait.rang && t >= S.abilWait.ahead.at) { S.abilWait.rang = true; audio?.sfx('charge'); } // 待っていた貯めの音は頭で
  promoteCharge(t, 0.03);
  stockTick(t); // 見逃した右ノーツ・区域を出た +1、押している間の自動取り(T30)
  // 連打区域の入りと終わり(D223・D224):入った瞬間に白い光と RUSH!、出た時にフィニッシュと +1
  for (const z of S.zones || []) {
    if (z.entered && !z.announced) { z.announced = true; S.rushEnterAt = t; fx.flash('#ffffff', 0.3, calmFx() ? 0.3 : 0.6); }
    if (z.exited && !z.exitShown) { z.exitShown = true; startRushFinish(z); S.stockPlusAt = t; }
  }
  if (S.mpAtCharge === null && S.charges.length && t >= S.charges[0].startTime) S.mpAtCharge = S.mp;

  // 移動
  const p = S.player;
  const locked = inCharge(t);
  if (!locked) {
    // 速さ = 230 px/s × 強さ(キーボードは 1、ジョイスティックは指の距離で 0〜1。input 2 章)
    const mv = input.getMove();
    p.moving = !!(mv.x || mv.y);
    if (p.moving) p.face = Math.atan2(mv.y, mv.x) + Math.PI / 2; // 画像の上 = 正面
    p.x += mv.x * CONFIG.playerSpeed * dt;
    p.y += mv.y * CONFIG.playerSpeed * dt;
    const r = CONFIG.playerRadius;
    p.mvx = mv.x; p.mvy = mv.y; // カメラの先読み用
    p.x = Math.max(r, Math.min(FIELD.w - r, p.x));
    p.y = Math.max(r, Math.min(FIELD.h - r, p.y));
    for (const [c, cr] of [[BOSS_POS, BOSS_R], [TANK_POS, TANK_R]]) {
      const dx = p.x - c.x, dy = p.y - c.y, dd = Math.hypot(dx, dy), min = cr + r;
      if (dd < min && dd > 0) { p.x = c.x + dx / dd * min; p.y = c.y + dy / dd * min; }
    }
  } else { p.moving = false; p.mvx = 0; p.mvy = 0; }
  updateCamera(dt, t);

  // 着弾音:音程のある打楽器の音を、着弾の拍ちょうどに鳴るよう少し先に予約する(BGM と同じ時計)
  for (const a of S.attacks) {
    if (a.sound || a.done || a.impactTime - t > 0.15) continue;
    a.sound = true;
    if (a.impactTime >= t - 0.03) audio.sfx(a.def.shape === 'tankshadow' ? 'impactBig' : 'impact', audio.startTime + a.impactTime, impactPitch(a));
  }
  // 敵の攻撃(着弾の瞬間に 1 回だけ判定)
  for (const a of S.attacks) {
    if (a.done) { a.flash -= dt; continue; }
    if (!a.geo && t >= a.teleTime) a.geo = resolveGeo(a);
    if (a.geo && t >= a.impactTime) {
      a.done = true; a.flash = 0.3;
      if (a.def.shape === 'tankshadow') S.tank.hp = 0.3;
      fxImpact(a);
      a.inArea = hitTest(a, p.x, p.y);
      if (a.inArea) { a.hitPlayer = hurt(a.def.damage, t, isSmallAttack(a)); }
      else checkGraze(a, t);
    }
  }
  for (const r of resolveCounters(t)) showCounter(r); // 早く押したカウンターは着弾で決まる
  S.tank.hp = Math.min(1, S.tank.hp + dt * 0.1);
  S.boss.trail = Math.max(S.boss.hp, S.boss.trail - (S.boss.maxHp * 0.25) * dt);

  // 区間の切り替わりの帯
  const sec = inSection(t), chg = inCharge(t);
  if (sec && !S.inSec && !turnFx()) { fx.banner('CHANCE', '#ff3df2', 1.2, '与ダメージ 2 倍'); fx.flash('#ff3df2', 0.4, 0.25); }
  // 番の切り替え(callresponse 9 章):こちらの番 = ATTACK!(大きく 0.6 秒)、敵の番 = ENEMY(0.5 秒)。全画面のフラッシュはしない
  if (turnFx()) {
    const tk = turnAtTime(t);
    if (tk !== S.turnKind) {
      if (tk === 'player') fx.banner('ATTACK!', C.ally, 0.6, sec ? 'ダメージ 2 倍' : '');
      else if (tk === 'enemy' && !tempoNew()) fx.banner('ENEMY', '#b26bff', 0.5, '', 0.6); // ATTACK! より小さく(D141)。新しい流れではやめた(D235、床と縁の色で分かる)
      S.turnKind = tk;
    }
  }
  if (tempoNew()) { if (turnAtTime(t) === 'player') flushGraze(t); cutChargeInEnemyTurn(t); } // かすりの MP はこちらの番の最初の拍で(D232)、敵の番に持ち越した貯めは 1 拍で止める(D230)
  holdExpire(t);
  if (chg && !S.inChg) { fx.banner('CHARGE', '#3d7bff', 1.2, '動けない ・ タンクの後ろで耐える'); fx.flash('#3d7bff', 0.4, 0.2); }
  if (S.n !== S.nPrev) { S.nChangedAt = t; S.nDir = Math.sign(S.n - S.nPrev); S.nPrev = S.n; }
  S.hpTrail = Math.max(S.player.hp, S.hpTrail - 40 * dt);
  S.inSec = sec; S.inChg = chg;

  // MP の時間回復
  if (t - S.lastHurt > CONFIG.mpRegenDelay && t > 0) addMp(mpRegenRate() * dt);
  S.boss.shake = Math.max(0, S.boss.shake - dt);

  // 勝敗(同じフレームでボス HP 0 と HP 0 が起きたら勝ち)
  // ボス HP 0 では結果画面へ行かず、BREAK! を出して曲の最後まで続ける(D174)。同じフレームの HP 0 は撃破を先に(撃破後は HP が減らない)
  if (S.broken && !S.breakShown) { S.breakShown = true; if (juiceOn()) startBreakFx(); else { fx.shake(10); audio?.sfx('bonus'); } if (S.failed && !frameFailedBefore) S.failed = null; }
  if (t > S.songEnd) endGame(S.broken ? 'win' : 'lose', S.broken ? 'ボス撃破!' : S.failed ? '戦闘不能(HP 0)' : '時間切れ(曲が終わった)');
}
// 被弾。無敵中は何も起きない。被弾したら true
// ボス HP は難易度ごと(attacks.json の boss.hp = ふつう、boss.hpEasy = やさしい。無ければ boss.hp)
function bossHp() { const d = CONFIG.difficulty; return d === 'veryeasy' && bossDef.hpVeryEasy ? bossDef.hpVeryEasy : isEasyLike(d) && bossDef.hpEasy ? bossDef.hpEasy : bossDef.hp; }
// 被弾。dmg = 攻撃の damage(難易度の hurtScale をここでかける。やさしいは 0.5 倍、端数は四捨五入)
// やさしいの「こちらの番の 1 拍の攻撃」= 小さな攻撃(D150):こちらの番の中(始まりの拍は除く)の着弾。大技は除く
function isSmallAttack(a) {
  if (!isEasyLike() || a.def.shape === 'tankshadow') return false; // VeryEasy も × 0.2(D200)
  if (turnAtBeat(a.impactBeat) !== 'player') return false;
  return !(chart.turns || []).some((tu) => Math.abs(tu.beat - a.impactBeat) < 1e-6);
}
// 被弾の中身(ゲームとボットで共通)。small = 小さな攻撃(× 0.2 切り上げ、コンボと n は切れない)
function hurtCore(dmg, t, small = false) {
  if (t - S.lastHurt < CONFIG.invulnTime) return 0;
  dmg = small ? Math.ceil(dmg * (CONFIG.hurtScale ?? 1) * CONFIG.smallAttackScale) : Math.round(dmg * (CONFIG.hurtScale ?? 1));
  if (S.broken) { // 撃破後:自分の HP は減らない。コンボと n は 0、無敵・MP の回復が止まるのは同じ(D174)
    S.lastHurt = t;
    if (!small && !CONFIG.hurtKeepsCombo && !offKeepOn()) { S.combo = 0; S.n = 0; S.groove = 0; } // N-34(0.0.8):撃破後は被弾でも切らない(?offkeep=off で前のとおり)
    S.stats.hurt++; S.stats.hurtAfterBreak++;
    return dmg;
  }
  S.player.hp = Math.max(0, S.player.hp - dmg);
  if (S.player.hp <= 0 && !S.failed) S.failed = { at: t, bossHp: S.boss.hp };
  S.lastHurt = t;
  if (!small && !CONFIG.hurtKeepsCombo) { S.combo = 0; S.n = 0; S.groove = 0; } // VeryEasy はどの被弾でも切れない(D200)
  S.stats.hurt++;
  return dmg;
}
function hurt(dmg, t, small = false) {
  dmg = hurtCore(dmg, t, small);
  if (!dmg) return false;
  if (S.graze?.pend > 0) { S.graze.lost = S.graze.pend; S.graze.lostAt = t; S.stats.graze.lost += S.graze.pend; S.graze.pend = 0; } // その番のかすりの MP は消える(D232)
  if (S.charging) S.charging.shakeAt = t; // 貯めは取り消さない
  if (S.abilWait) S.abilWait.shakeAt = t;
  if (S.broken) return true; // 撃破後:赤い光・HP バーの揺れ・数字は出さない。コンボが灰色で切れる演出は drawLaneCombo がコンボの下がりから出す
  S.hurtAt = t;
  audio?.sfx('hurt');
  input.vibrate(30); // 振動(使えない機種では何もしない。一時停止の画面で切れる)
  fx.shake(14); fx.burst(S.player.x, S.player.y, '#ff4060', 24, 260, 7, 0.5); // 赤は画面の縁だけ(フィールドに重ねない。ui 6)
  popup(`-${dmg}`, '#ff4060', S.player.x + 40, S.player.y - 6, 26); // 判定の文字(頭上)と重ならないよう右に
  return true;
}
function endGame(kind, text) {
  cancelCharge();
  S.result = { kind, text, at: S.t };
  phase = 'result';
  if (kind === 'win') onClear();
  nextSet(); // 次に遊ぶ組を決めて先に読む(差し替えはタイトルへ戻るか、もう一度遊ぶ時)
  setTimeout(() => { if (phase === 'result') audio.stop(); }, kind === 'win' ? 1500 : 300);
}

// ---------- 確かめ用(__mock から呼ぶ)----------
// 状態を作り直して、入力の列 [{ t, type: 'attack' | 'down' | 'up' }] を時刻の順に判定する(敵の攻撃・移動はなし)
// opts.regen = true で MP の時間回復も入れ、曲の終わりまで進める(runBot が使う)
function runInputs(list, opts = {}) {
  S = newState();
  if (opts.dodge) S.botDodge = true; // 避けるボット:カウンターの着弾に当たらない
  if (opts.counterHit) S.botHit = true; // カウンターはいつも当たった(成功)にする
  const order = { attack: 0, moveTap: 0, attackUp: 0.5, up: 1, down: 2 };
  const at = (x) => x.at ?? x.t; // moveTap は離した時刻 at の順に、触れた時刻 t で判定する
  const sorted = [...list].sort((a, b) => at(a) - at(b) || order[a.type] - order[b.type]);
  const results = [];
  let prev = 0;
  const firstCharge = S.charges[0]?.startTime ?? Infinity;
  const turnStarts = (chart.turns || []).filter((tu) => tu.kind === 'player').map((tu) => tu.time), mpAtTurns = []; // 各こちらの番の始まりの MP(T28)
  const advance = (to) => { // prev → to の時間回復と、最初の貯めフェーズ・各こちらの番の始まりの MP の記録
    if (!opts.regen) return;
    if (S.mpAtCharge === null && to >= firstCharge) { regen(prev, firstCharge); S.mpAtCharge = S.mp; prev = firstCharge; }
    while (mpAtTurns.length < turnStarts.length && to >= turnStarts[mpAtTurns.length]) { const ts = turnStarts[mpAtTurns.length]; regen(prev, ts); prev = Math.max(prev, ts); mpAtTurns.push(Math.round(S.mp * 10) / 10); }
    regen(prev, to); prev = Math.max(prev, to);
  };
  const regen = (a, b) => {
    const from = Math.max(0, a, S.lastHurt + CONFIG.mpRegenDelay); if (b > from) addMp(mpRegenRate() * (b - from));
  };
  const stockAtTurns = [];
  for (const inp of sorted) {
    const now = at(inp);
    advance(now);
    while (stockAtTurns.length < turnStarts.length && now >= turnStarts[stockAtTurns.length]) { stockTick(turnStarts[stockAtTurns.length]); stockAtTurns.push(S.stock); }
    S.t = now;
    stockTick(now);
    resolveCounters(now);
    promoteCharge(now);
    holdExpire(now);
    const fn = inp.type === 'attack' ? judgeAttack : inp.type === 'moveTap' ? (t) => judgeAttack(t, true) : inp.type === 'attackUp' ? judgeAttackUp : inp.type === 'up' ? abilityUp : abilityDown;
    results.push({ ...inp, ...fn(inp.t) });
  }
  advance(S.songEnd);
  S.t = S.songEnd; resolveCounters(S.songEnd + 1); holdExpire(S.songEnd + 1);
  while (stockAtTurns.length < turnStarts.length) { stockTick(turnStarts[stockAtTurns.length]); stockAtTurns.push(S.stock); }
  stockTick(S.songEnd + 1);
  return { dmg: S.stats.dmg, stats: S.stats, maxCombo: S.maxCombo, mpAtCharge: S.mpAtCharge, mpAtTurns, stockAtTurns, stockEnd: S.stock, accuracy: accuracyOf(S.stats), m: S.m, p: offPenalty(), sqrtN: Math.sqrt(S.noteCount), results };
}
// ボット用の乱数(同じ seed なら同じ結果)と正規分布
function rng(seed) { let x = seed >>> 0 || 1; return () => ((x = (x * 1664525 + 1013904223) >>> 0) / 4294967296); }
function gauss(r) { return Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r()); }
// ボット 3 つ(combat 3.4)。ずれは σ(既定 20 ms)の正規分布
//  exact = グリッドの拍とアクセントを狙う / beat = グリッドの拍だけ / mash = 拍を見ずに毎秒 rate 回(省くと 8・12・15 の一番強いもの)
//  idle = 何もしない
// opts:{ sigma(秒), rate, seed, phase(連打の始まり、秒) }
function botInputs(kind, opts = {}) {
  const out = botInputsCore(kind, opts);
  if (kind === 'mash') return out;
  const st0 = newState(), conv = st0.greenNotes.filter((x) => x.fromTap).map((x) => x.time);
  const near = (a, b) => Math.abs(a - b) < 0.16;
  let res = opts.green === false ? out.filter((x) => !(x.type === 'attack' && conv.some((c) => near(x.t, c)))) : out; // 緑を押さないボット(比べる用)
  if (opts.green !== false) { // 刻みノートの無い着弾の拍の緑(ボットの押す拍の決まりに合うものだけ。乱数は別)
    const r2 = rng((opts.seed ?? 1) + 4242), sg = opts.sigma ?? (kind === 'quarter' || kind === 'half' || kind === 'bar' ? 0.04 : kind === 'sloppy' ? 0.05 : 0.02);
    const ms = chart.measureStart, inBar = (b) => { let m = 0; for (let i = 0; i < ms.length - 1; i++) if (ms[i] <= b + 1e-6) m = i; return b - ms[m]; };
    for (const gn of st0.greenNotes.filter((x) => !x.fromTap)) {
      const ok = kind === 'quarter' ? Math.abs(gn.beat - Math.round(gn.beat)) < 1e-6 : kind === 'half' ? [0, 2].some((v) => Math.abs(inBar(gn.beat) - v) < 1e-6) : kind === 'bar' ? Math.abs(inBar(gn.beat)) < 1e-6 : true;
      if (ok) res.push({ t: gn.time + gauss(r2) * sg, type: 'attack' });
    }
  }
  if (opts.bonus) { // ボーナスノーツ:押し始めで押し、◎ で離す(ボス HP の決め方には入れない)。押している間の右ノーツは自動で取れるので、その間(前後 1 拍)は攻撃を押さない(D207)
    const r3 = rng((opts.seed ?? 1) + 9191), sg = opts.sigma ?? 0.02;
    for (const x of st0.bonusSlots) {
      const bl = 60 / chart.tempo.bpmAt(x.startTime);
      res = res.filter((y) => !(y.type === 'attack' && y.t >= x.startTime - bl && y.t <= x.endTime + bl));
      res.push({ t: x.startTime + gauss(r3) * sg, type: 'down' }); res.push({ t: x.endTime + gauss(r3) * sg, type: 'up' });
    }
  }
  if (opts.zoneMash !== false) for (const z of st0.zones) { const X = Math.max(1, Math.round((z.endBeat - z.startBeat) * 2)); for (let i = 0; i < X; i++) res.push({ t: chart.tempo.beatToTime(z.startBeat + i / 2) + 0.005, type: 'attack' }); } // 連打区域は 8 分で全部押す(D217。ノーツと重なる所は 15 ms 以内で 1 回にまとまる)
  return res;
}
function botInputsCore(kind, opts = {}) {
  const r = rng(opts.seed ?? 1), sig = opts.sigma ?? 0.02, out = [];
  const endBeat = beatAt(chart.endTime);
  if (kind === 'quarter' || kind === 'half' || kind === 'bar') {
    // 初心者ボット(combat 3.4、D99):σ 40 ms、刻みノートの上だけ押す(アクセントは狙わない)
    //  quarter = 4 分の拍だけ / half = 小節の 1・3 拍目 / bar = 小節の頭だけ
    const ms = chart.measureStart;
    const measureOf = (b) => { let m = 0; for (let i = 0; i < ms.length - 1; i++) if (ms[i] <= b + 1e-6) m = i; return m; };
    const sg = opts.sigma ?? 0.04;
    // 押す拍の上にアクセントがあれば、そこも押す(拍を押すので。やさしいで 4 分の拍に移したアクセント、D147)
    for (const x of [...noteSet().tapNotes, ...noteSet().accents]) {
      const inBar = x.beat - ms[measureOf(x.beat)];
      const on = kind === 'quarter' ? Math.abs(x.beat - Math.round(x.beat)) < 1e-6
        : kind === 'half' ? Math.abs(inBar) < 1e-6 || Math.abs(inBar - 2) < 1e-6
        : Math.abs(inBar) < 1e-6;
      if (on) out.push({ t: x.time + gauss(r) * sg, type: 'attack' });
    }
  } else if (kind === 'exact' || kind === 'beat' || kind === 'sloppy') {
    const targets = noteSet().tapNotes.map((x) => x.time); // 刻みノート(buildNotes の一覧)
    // 刻みだけのボットも、8 分の格子の上にあるアクセントは押す(拍として押すので。ふつうの譜面のアクセントは 16 分ずらしなので無い)
    if (kind === 'beat') { const ms0 = chart.measureStart; for (const a of noteSet().accents) { let m = 0; for (let i = 0; i < ms0.length - 1; i++) if (ms0[i] <= a.beat + 1e-6) m = i; const x2 = (a.beat - ms0[m]) * 2; if (Math.abs(x2 - Math.round(x2)) < 1e-6) targets.push(a.time); } }
    if (kind === 'exact' || kind === 'sloppy') {
      // アクセントから 60 ms 以内の刻みノートは押さない(同じ所を 2 回押すと 2 回目は拍外になる)
      const acc = noteSet().accents.map((n) => n.time);
      for (const a of acc) {
        const i = targets.findIndex((x) => Math.abs(x - a) < 0.06);
        if (i >= 0) targets.splice(i, 1);
        targets.push(a);
      }
    }
    // 下手ボット:σ 50 ms。opts.skipOver(ms)があれば、引いたずれがそれを超えるノーツは押さない
    const sg = kind === 'sloppy' ? (opts.sigma ?? 0.05) : sig;
    for (const x of targets) {
      const d = gauss(r) * sg;
      if (kind === 'sloppy' && opts.skipOver != null && Math.abs(d) * 1000 > opts.skipOver) continue;
      out.push({ t: x + d, type: 'attack' });
    }
  } else if (kind === 'mash') {
    const rate = opts.rate ?? 12, ph = opts.phase ?? r() / rate;
    const end = computeSongEnd(); // 曲の終わり(BGM の音の終わりと最後のノートの遅い方)まで押す
    for (let t = ph; t <= end; t += 1 / rate) out.push({ t: t + gauss(r) * sig, type: 'attack' });
  }
  return out;
}
// opts.rules = 'notes' | 'groove'、opts.mp = 'std' | 'a' で、その時だけルールを切り替えて測る(終わったら戻す)
// 動かないボット(スタートの場所に立ったまま)の被弾の回数と HP 0 になる時刻(combat 10 章:記録だけ)。diff = 'easy' | 'normal'
function idleHurt(diff = 'normal') {
  const saved = { ...CONFIG };
  applyDifficulty(DIFF_PRESETS[diff] ? diff : 'normal');
  try {
    S = newState();
    const p = S.player; let hits = 0, zeroAt = null;
    for (const a of [...S.attacks].sort((x, y) => x.impactTime - y.impactTime)) {
      a.geo = resolveGeo(a);
      if (!hitTest(a, p.x, p.y) || a.impactTime - S.lastHurt < CONFIG.invulnTime) continue;
      p.hp = Math.max(0, p.hp - Math.round(a.def.damage * CONFIG.hurtScale)); S.lastHurt = a.impactTime; hits++;
      if (p.hp <= 0 && zeroAt === null) zeroAt = a.impactTime;
    }
    const out = { diff, hits, hpEnd: p.hp, zeroAt: zeroAt === null ? null : Math.round(zeroAt * 10) / 10, zeroPct: zeroAt === null ? null : Math.round(100 * zeroAt / S.songEnd), songEnd: Math.round(S.songEnd * 10) / 10 };
    S = newState();
    return out;
  } finally { Object.assign(CONFIG, saved); }
}
// 初心者ボット(人に近い、combat 10 章、D149):4 分の拍だけ押す(拍の上のアクセントも)、σ 60 ms、ノーツの 2 割を押し忘れる、
// 予兆に react 秒遅れて気付いて避ける(qa-tester の dodge-bot の動き)、被弾する。時間を 1/30 秒ずつ進めて、動き・着弾・入力を順に
// opts: { seed, diff('easy' | 'normal'、省くと やさしい), sigma, forget, react, dt }
function runNovice(opts = {}) {
  const saved = { ...CONFIG };
  const d = DIFF_PRESETS[opts.diff] ? opts.diff : 'easy';
  applyDifficulty(d); CONFIG.guardRate = 1; // 立つ場所の得はボスの HP の決め方に入れない(大技をよける時にタンクの後ろへ行くため。N-41)
  try {
    S = newState();
    const ve = d === 'veryeasy'; // VeryEasy の初心者ボット(D202):2 分の拍だけ・σ 70 ms・3 割押し忘れ・0.8 秒遅れて避ける
    const r = rng((opts.seed ?? 1) + 31337), sg = opts.sigma ?? (ve ? 0.07 : 0.06), forget = opts.forget ?? (ve ? 0.3 : 0.2), react = opts.react ?? (ve ? 0.8 : 0.6), dt = opts.dt ?? 1 / 30;
    const msN = chart.measureStart, onBeat = (b) => { if (Math.abs(b - Math.round(b)) > 1e-6) return false; if (!ve) return true; let m = 0; for (let i = 0; i < msN.length - 1; i++) if (msN[i] <= b + 1e-6) m = i; const ib = b - msN[m]; return Math.abs(ib) < 1e-6 || Math.abs(ib - 2) < 1e-6; };
    // 押す入力:4 分の拍のノーツ(刻みノートと拍の上のアクセント)。2 割は押し忘れる
    //  緑のノーツ(T28):刻みノートが緑に変わった所は前と同じ乱数で押す(opts.green = false なら押さない)。刻みノートの無い着弾の拍の緑は、4 分の拍なら最後に別の乱数で
    const ns = noteSet(), ins = [], conv = S.greenNotes.filter((x) => x.fromTap).map((x) => x.time);
    for (const x of [...ns.tapNotes, ...ns.accents]) {
      if (!onBeat(x.beat)) continue;
      if (r() < forget) continue;
      const t = x.time + gauss(r) * sg, up = x.hold ? x.hold.endTime + gauss(r) * sg : null;
      if (opts.green === false && conv.some((c) => Math.abs(c - x.time) < 1e-6)) continue;
      ins.push({ t, type: 'attack' });
      if (up != null) ins.push({ t: up, type: 'attackUp' });
    }
    if (opts.green !== false) { const r2 = rng((opts.seed ?? 1) + 4242); for (const gn of S.greenNotes.filter((x) => !x.fromTap)) { if (!onBeat(gn.beat)) continue; if (r2() < forget) continue; ins.push({ t: gn.time + gauss(r2) * sg, type: 'attack' }); } }
    if (opts.zoneMash !== false) for (const z of S.zones) { const X = Math.max(1, Math.round((z.endBeat - z.startBeat) * 2)); for (let i = 0; i < X; i++) ins.push({ t: chart.tempo.beatToTime(z.startBeat + i / 2) + 0.005, type: 'attack' }); } // 連打区域は 8 分で全部押す(D217)
    ins.sort((a, b) => a.t - b.t);
    // 避ける先の候補(20 px おき。ボスとタンクの上は除く)
    const cand = [];
    for (let x = 20; x <= FIELD.w - 20; x += 30) for (let y = 20; y <= FIELD.h - 20; y += 30) if (Math.hypot(x - BOSS_POS.x, y - BOSS_POS.y) > 60 && Math.hypot(x - TANK_POS.x, y - TANK_POS.y) > 36) cand.push([x, y]);
    const p = S.player, end = S.songEnd;
    let k = 0, hurtDmg = 0; const hits = [], unseen = [];
    camForce = opts.camera === 'off' ? false : opts.camera === 'on' ? true : null;
    const mobSaved = MOBILE.on; if (opts.mobile || opts.portrait) MOBILE.on = true; // スマホのカメラ(ズーム × 0.9・ボス寄せ 0.3)で数える
    // opts.portrait = [幅, 高さ, 上の余白, 下の余白](既定 390×844・47・34)。縦の窓の広さとカメラで数える。opts.bossK でボス寄せを決め打ち
    const porSaved = { p: MOBILE.portrait, s: MOBILE.s, w: VIEW.w, h: VIEW.h, bk: PORTRAIT.bossK, bm: PORTRAIT.bossMax };
    if (opts.portrait) {
      const [pw, ph, pt, pb] = Array.isArray(opts.portrait) ? opts.portrait : [390, 844, 47, 34], G = portraitGeom(pw, ph, { l: 0, r: 0, t: pt, b: pb });
      MOBILE.portrait = true; MOBILE.s = G.s; VIEW.w = G.view.w; VIEW.h = G.view.h;
      if (typeof opts.bossK === 'number') { PORTRAIT.bossK = opts.bossK; PORTRAIT.bossMax = opts.bossK >= 0.3 ? 200 : 150; }
    } else if (opts.mobile) { MOBILE.portrait = false; VIEW.w = ARENA.w; VIEW.h = ARENA.h; }
    S.cam.zoom = cameraOn() ? S.cam.zoom : fitZoom(); camClamp(S.cam);
    let bossOut = 0, steps = 0, bossOutN = 0, stepsN = 0, ringOver = 0, ringOverBig = 0, stepsBig = 0, ringMin = Infinity, ringMinBig = Infinity;
    const turnStarts = (chart.turns || []).filter((tu) => tu.kind === 'player').map((tu) => tu.time), mpAtTurns = [], stockAtTurnsN = []; let mpAtChargeN = null; // 各こちらの番の始まりの MP(T28)・ストック(T30)
    const fys = []; // プレイヤーが映った高さ(窓の上からの割合、ふだんのフレーム。T27)
    for (let t = -CONFIG.leadIn; t <= end + dt; t += dt) {
      S.t = t;
      // 入力
      while (k < ins.length && ins[k].t <= t) {
        const x = ins[k++];
        resolveCounters(x.t); holdExpire(x.t); promoteCharge(x.t);
        if (x.type === 'attack') judgeAttack(x.t); else judgeAttackUp(x.t);
      }
      // MP の時間回復(ゲームと同じ。ボットはアビリティを使わないので与ダメには効かない)と、各こちらの番の始まりの MP
      if (t - S.lastHurt > CONFIG.mpRegenDelay && t > 0) addMp(mpRegenRate() * dt);
      stockTick(t);
      while (mpAtTurns.length < turnStarts.length && t >= turnStarts[mpAtTurns.length]) { mpAtTurns.push(Math.round(S.mp * 10) / 10); stockAtTurnsN.push(S.stock); }
      if (mpAtChargeN === null && S.charges[0] && t >= S.charges[0].startTime) mpAtChargeN = Math.round(S.mp * 10) / 10;
      // 予兆の形を決める(自機狙いはその時の場所)
      for (const a of S.attacks) if (!a.geo && t >= a.teleTime) a.geo = resolveGeo(a);
      p.moving = false; p.mvx = 0; p.mvy = 0;
      // 動く(貯めフェーズの間は動けない)
      if (!S.charges.some((c) => t >= c.startTime && t < c.endTime)) {
        const live = S.attacks.filter((a) => a.geo && !a.done && t - a.teleTime >= react);
        if (live.length) {
          let best = null, bc = Infinity;
          for (const [x, y] of cand) {
            let c = Math.hypot(x - p.x, y - p.y) * 0.01;
            for (const a of live) if (inside(a, x, y)) {
              const due = a.def.shape === 'tankshadow' ? Math.min(a.impactTime, (S.charges.find((cc) => cc.endTime >= a.impactTime) || { startTime: a.impactTime }).startTime) : a.impactTime;
              c += 1000 / Math.max(0.05, due - t + 0.2);
            }
            if (c < bc) { bc = c; best = [x, y]; }
          }
          const dx = best[0] - p.x, dy = best[1] - p.y, dd = Math.hypot(dx, dy), step = Math.min(dd, CONFIG.playerSpeed * dt);
          if (dd > 0) { p.x += dx / dd * step; p.y += dy / dd * step; }
          p.moving = dd > 1; p.mvx = dd > 1 ? dx / dd : 0; p.mvy = dd > 1 ? dy / dd : 0;
        }
      }
      // カメラ(ボットは全部見えている前提。予兆が画面か縁の三角に出たかを数える、camera 6 章)
      updateCamera(dt, t);
      if (t >= 0) {
        steps++; const v = camView(), out = !bossInView(v);
        if (out) bossOut++;
        // ふだん = 大技・大移動の予兆の間を除いた時間(portrait 6 章)
        const bigNow = S.attacks.some((a) => a.geo && !a.done && t >= a.teleTime && (a.def.shape === 'tankshadow' || bigSafePoint(a)));
        if (!bigNow) { stepsN++; if (out) bossOutN++; fys.push(0.5 + (p.y - S.cam.y) * S.cam.zoom / VIEW.h); }
        // 大きな輪の下端が窓の下の縁で切れたか(毎フレーム。D182 で切れてよくなったので、割合と一番深い所を数える)。予兆の間は別に数える
        if (lowCam()) { const gp = ringGapPx(); if (bigNow) { stepsBig++; if (gp < 0) ringOverBig++; ringMinBig = Math.min(ringMinBig, gp); } else { if (gp < 0) ringOver++; ringMin = Math.min(ringMin, gp); } }
      }
      for (const a of S.attacks) if (a.geo && !a.done && t >= a.teleTime && a.def.shape !== 'tankshadow') { const cu = telegraphCue(a); if (cu !== 'none') a.cued = true; }
      // 着弾
      for (const a of S.attacks) {
        if (a.done || !a.geo || t < a.impactTime) continue;
        a.done = true;
        if (a.def.shape !== 'tankshadow' && !a.cued && (hitTest(a, p.x, p.y) || telegraphCue(a) !== 'none')) unseen.push({ t: Math.round(a.impactTime * 100) / 100, name: a.def.name });
        a.inArea = hitTest(a, p.x, p.y);
        if (a.inArea) { const hd = hurtCore(a.def.damage, a.impactTime, isSmallAttack(a)); hurtDmg += hd; if (hd) hits.push({ t: Math.round(a.impactTime * 100) / 100, name: a.def.name, dmg: hd, small: isSmallAttack(a) }); }
      }
      resolveCounters(t); holdExpire(t);
      if (opts.trace && Math.abs(t * 5 - Math.round(t * 5)) < dt * 2.5) (S.trace ??= []).push([Math.round(t * 100) / 100, Math.round(p.x), Math.round(p.y)]); // 確かめ用
    }
    const st = S.stats;
    const out = { diff: d, seed: opts.seed ?? 1, dmg: st.dmg, dmgAfterFail: st.dmgAfterFail, dmgAfterBreak: st.dmgAfterBreak, hurtAfterBreak: st.hurtAfterBreak, bossHp: S.boss.maxHp, killAt: st.killAt == null ? null : Math.round(st.killAt * 10) / 10,
      bossLeft: Math.round(1000 * Math.max(0, 1 - st.dmg / S.boss.maxHp)) / 10, hurt: st.hurt, hurtDmg, hpEnd: S.player.hp, failedAt: S.failed ? Math.round(S.failed.at * 10) / 10 : null,
      presses: ins.filter((x) => x.type === 'attack').length, hits, trace: S.trace, unseen, green: { ...st.green }, mpAtTurns, mpAtCharge: mpAtChargeN, stock: { ...st.stock, zones: (st.stock.zones || []).map((z) => ({ N: z.N, X: z.X, A: z.A, used: z.used, presses: z.presses, dmg: z.dmg })) }, stockAtTurns: stockAtTurnsN, stockEnd: S.stock, camMaxStep: Math.round(S.cam.maxStep * 10) / 10, camMaxStepPct: Math.round(1000 * S.cam.maxStep / VIEW.w) / 10, camMaxStepAt: S.cam.maxStepAt == null ? null : Math.round(S.cam.maxStepAt * 100) / 100, viewW: VIEW.w, viewH: Math.round(VIEW.h), bossOutPct: steps ? Math.round(1000 * bossOut / steps) / 10 : 0, bossOutNormalPct: stepsN ? Math.round(1000 * bossOutN / stepsN) / 10 : 0,
      anchor: (() => { if (!fys.length) return null; const a = [...fys].sort((x, y) => x - y), q = (f) => Math.round(a[Math.floor(f * (a.length - 1))] * 1000) / 1000; return { target: camAnchor(), median: q(0.5), p10: q(0.1), p90: q(0.9), atTargetPct: Math.round(1000 * a.filter((x) => x >= camAnchor() - 0.02).length / a.length) / 10 }; })(),
      ring: lowCam() ? { over: ringOver, minGapPx: Math.round(ringMin * 10) / 10, bigOverPct: stepsBig ? Math.round(1000 * ringOverBig / stepsBig) / 10 : 0, bigMinGapPx: stepsBig ? Math.round(ringMinBig * 10) / 10 : null, bigSteps: stepsBig, steps: stepsN } : null, accuracy: Math.round(accuracyOf(st) * 1000) / 10, counter: { ...st.counter }, maxCombo: S.maxCombo };
    S = newState(); camForce = null; MOBILE.on = mobSaved;
    Object.assign(MOBILE, { portrait: porSaved.p, s: porSaved.s }); VIEW.w = porSaved.w; VIEW.h = porSaved.h; PORTRAIT.bossK = porSaved.bk; PORTRAIT.bossMax = porSaved.bm;
    return out;
  } finally { Object.assign(CONFIG, saved); camForce = null; }
}
// opts.diff = 'easy' | 'normal'(省くと ふつう。ボットの測定は難易度ごと、combat 10 章)
function runBot(kind = 'exact', opts = {}) {
  if (opts.diff !== null) {
    const d = DIFF_PRESETS[opts.diff] ? opts.diff : 'normal', saved = { ...CONFIG };
    applyDifficulty(d);
    try { return { ...runBot(kind, { ...opts, diff: null }), diff: d }; }
    finally { Object.assign(CONFIG, saved); }
  }
  if (opts.rules || opts.mp) {
    const saved = { ...CONFIG };
    applyPreset(opts.rules, opts.mp);
    try { return { ...runBot(kind, { ...opts, rules: null, mp: null }), rules: opts.rules || null, mp: opts.mp || null }; }
    finally { Object.assign(CONFIG, saved); }
  }
  if (kind === 'mash' && opts.rate == null) {
    const all = [8, 12, 15].map((rate) => runBot('mash', { ...opts, rate }));
    const best = all.reduce((a, b) => (b.dmg > a.dmg ? b : a));
    return { ...best, all: all.map((x) => ({ rate: x.rate, dmg: x.dmg, mpAtCharge: x.mpAtCharge, accuracy: x.accuracy, accentRate: x.accentRate, m: x.m })) };
  }
  let inputs = botInputs(kind, opts);
  // 長押し:押し始めを押したボットは、離す拍まで押し続けて離す(opts.holdMiss なら 0.4 秒早く離す = 離し損ね)。連打は押すたびに 40 ms で離す
  if (kind === 'mash') inputs = inputs.concat(inputs.filter((x) => x.type === 'attack').map((x) => ({ t: x.t + 0.04, type: 'attackUp' })));
  else {
    const rr = rng((opts.seed ?? 1) + 7777), sg = opts.sigma ?? (kind === 'quarter' || kind === 'half' || kind === 'bar' ? 0.04 : 0.02);
    for (const n of noteSet().tapNotes.filter((x) => x.hold)) {
      if (!inputs.some((x) => x.type === 'attack' && Math.abs(x.t - n.time) < 0.16)) continue;
      inputs.push({ t: opts.holdMiss ? n.hold.endTime - 0.4 : n.hold.endTime + gauss(rr) * sg, type: 'attackUp' });
    }
  }
  if (opts.skipCounter) { // カウンターの拍を押さないボット(比べる用)
    const ct = (S = newState()).counterNotes.map((n) => n.time);
    inputs = inputs.filter((x) => !ct.some((c) => Math.abs(x.t - c) < 0.16));
  }
  const res = runInputs(inputs, { regen: true, dodge: !!opts.dodge, counterHit: !!opts.counterHit });
  const st = res.stats, devs = st.devs;
  const out = {
    kind, rate: opts.rate ?? null, dmg: st.dmg,
    mpAtCharge: res.mpAtCharge == null ? null : Math.round(res.mpAtCharge * 10) / 10,
    accuracy: Math.round(res.accuracy * 1000) / 10, // %
    accentRate: st.accentTotal ? Math.round(1000 * st.accents / st.accentTotal) / 10 : 0, // %
    grades: { ...st.grades }, accents: st.accents, beats: st.beats, offs: st.offs, doubles: st.doubles, locked: st.locked, merged: st.merged,
    maxN: st.maxN, maxCombo: res.maxCombo,
    meanDevMs: devs.length ? Math.round(1000 * devs.reduce((a, b) => a + b, 0) / devs.length * 10) / 10 : 0,
    m: res.m, sqrtN: Math.round(res.sqrtN * 100) / 100, pEnd: Math.round(res.p * 1000) / 1000,
    multAvg: st.multCount ? Math.round(1000 * st.multSum / st.multCount) / 1000 : 0,
    nAvg: st.multCount ? Math.round(100 * st.nSum / st.multCount) / 100 : 0, comboBreaks: st.comboBreaks,
    mOverAt: st.mOverAt == null ? null : Math.round(st.mOverAt * 10) / 10, floorAt: st.floorAt == null ? null : Math.round(st.floorAt * 10) / 10,
    noteCount: S.noteCount, mInc: { ...st.mInc }, rapidOffs: st.rapidOffs, swapOffs: st.swapOffs || 0, earlyRetarget: st.earlyRetarget || 0,
    counter: { ...st.counter, missed: st.counter.total - st.counter.great - st.counter.ok },
    green: { ...st.green }, bonus: { ...st.bonus, dmg: st.bonus.dmg.map((x) => ({ ...x })) }, mpAtTurns: res.mpAtTurns, // T28
    stock: { ...st.stock, zones: (st.stock.zones || []).map((z) => ({ N: z.N, X: z.X, A: z.A, used: z.used, presses: z.presses, dmg: z.dmg })) }, stockAtTurns: res.stockAtTurns, stockEnd: res.stockEnd, // T30・T30d
    hold: { ...st.hold },
    bossHp: S.boss.maxHp, killAt: st.killAt == null ? null : Math.round(st.killAt * 10) / 10, bossLeft: Math.round(1000 * Math.max(0, 1 - st.dmg / S.boss.maxHp)) / 10, // ボスの HP・倒した時刻(秒)・残り %
  };
  S = newState(); // 次の確かめに残さない
  return out;
}
// 古い正確ボット(T1 の頃):グリッドの拍とアクセントを全部ちょうどで押す。グリッドの曲だけ(ch13 の曲では使わない)。
// tools/qa/t1-check.mjs が使うので残す。新しいボットは runBot / botInputs
function accurateBotInputs() {
  const out = [];
  const endBeat = beatAt(chart.endTime);
  for (let k = 0; k * gridStep <= endBeat; k++) out.push({ t: chart.tempo.beatToTime(k * gridStep), type: 'attack' });
  for (const n of chart.notes1P) if (n.ch === CHANNELS.bonusPos) out.push({ t: n.time, type: 'attack' });
  return out;
}
// 古い連打ボット(T1 の頃):拍を見ずに毎秒 rate 回、最後のノートまで。グリッドの曲だけ。tools/qa/t1-check.mjs が使うので残す
function spamBotInputs(rate = 12, phaseSec = 0) {
  const out = [];
  for (let t = phaseSec; t <= chart.endTime; t += 1 / rate) out.push({ t, type: 'attack' });
  return out;
}

// ---------- 演出のきっかけ ----------
// 色の役割(docs/spec/ui.md 2 章):オレンジ = 予兆・着弾だけ / シアン = 味方 / マゼンタ〜紫 = ボス / レモン = アクセント / 白寄りピンク = アビリティ
const C = {
  area: '#2ee0be', ally: '#3ff0ff', tank: '#4aa3ff', boss: '#ff3df2', bossDeep: '#7a1fd6', warn: '#ff8a2a',
  gold: '#f6ff7a', // アクセント(レモン色。予兆のオレンジから色相を 37 度離した)
  pink: '#ffb8e6', // アビリティ(白寄りのピンク)
  green: '#4cff72', // 緑のノーツ(D192)
  violet: '#b48cff', danger: '#ff4060', charge: '#3d7bff', text: '#e8f4ff', sub: '#7f93b8',
  hp: '#3ff0a0', mp: '#3d9bff', panel: 'rgba(12,18,40,0.85)', panelEdge: '#1d2a55', notice: '#ffe14a',
};
const GOLD_A = (a) => `rgba(246,255,122,${a})`;
const PINK_A = (a) => `rgba(255,184,230,${a})`;

// 着弾音の音程:A マイナー・ペンタトニック(テスト曲のベースに合わせる)。形ごとに決まった音
const PENTA = [110, 130.81, 146.83, 164.81, 196.0];
const SHAPE_NOTE = { circle: 0, line: 2, fan: 3, donut: 1, rect: 4 };
function impactPitch(a) { return a.def.shape === 'tankshadow' ? 55 : PENTA[SHAPE_NOTE[a.def.shape] ?? 0]; }

const GRADE_W = { PERFECT: 1.4, GREAT: 1, GOOD: 0.55 };
const teleActive = () => S.attacks.some((a) => a.geo && !a.done);
function fxHit(kind, grade = 'GREAT') {
  if (kind !== 'miss') S.allyAtkAt = S.t;
  const p = S.player, b = BOSS_POS, k = GRADE_W[grade] ?? 1;
  // 予兆が 1 つでも出ている間は、自分の演出の揺れを半分に、全画面フラッシュはしない(ui 5。ヒットストップはそのまま)
  const calm = teleActive();
  const fx = calm ? { ...FX_PASS, shake: (v) => FX_PASS.shake(v * 0.5), flash: () => {} } : FX_PASS;
  const a0 = Math.random() * Math.PI * 2, d0 = Math.random() * BOSS_R * 0.6;
  const hx = b.x + Math.cos(a0) * d0, hy = b.y + Math.sin(a0) * d0;
  switch (kind) {
    case 'quarter': case 'eighth': {
      const col = grade === 'GOOD' ? '#2f8fa3' : grade === 'PERFECT' ? '#b8fbff' : C.ally;
      fx.beam(p.x, p.y, hx, hy, col, (kind === 'quarter' ? 4 : 3) * k, 0.12);
      fx.burst(hx, hy, col, Math.round(10 * k), 200, 5, 0.35);
      if (grade !== 'GOOD') fx.ring(hx, hy, col, 6, 40 * k, 0.25, 3);
      if (grade === 'PERFECT') fx.ring(p.x, p.y, '#e6fdff', 6, 28, 0.2, 2);
      break;
    }
    case 'bonus':
      fx.beam(p.x, p.y, hx, hy, C.gold, 7 * k, 0.18);
      fx.burst(hx, hy, C.gold, 26, 320, 7, 0.5);
      fx.ring(hx, hy, C.gold, 10, 90, 0.35, 5);
      fx.ring(p.x, p.y, C.gold, 8, 40, 0.25, 3);
      if (grade === 'PERFECT') { fx.burst(b.x, b.y, '#ffffff', 18, 420, 4, 0.45); fx.burst(b.x, b.y, C.gold, 14, 380, 5, 0.5); }
      fx.shake(3);
      break;
    case 'miss':
      fx.burst(p.x, p.y, '#6c7590', 8, 80, 4, 0.3);
      break;
    case 'just':
      fx.beam(p.x, p.y, b.x, b.y, C.pink, 16 * k, 0.35);
      fx.burst(b.x, b.y, C.pink, Math.round(70 * k), 460, 9, 0.8);
      fx.burst(b.x, b.y, '#ffffff', 20, 300, 5, 0.5);
      fx.ring(b.x, b.y, C.pink, 20, 220, 0.5, 8);
      fx.ring(b.x, b.y, '#ffffff', 10, 140, 0.4, 3);
      fx.shake(12); fx.flash(C.pink, 0.25, 0.25);
      break;
    case 'quarterRelease':
      fx.beam(p.x, p.y, b.x, b.y, C.violet, 10 * k, 0.25);
      fx.burst(b.x, b.y, C.violet, Math.round(36 * k), 340, 7, 0.6);
      fx.ring(b.x, b.y, C.violet, 15, 150, 0.4, 6);
      fx.shake(6);
      break;
    case 'looseRelease':
      fx.beam(p.x, p.y, b.x, b.y, '#8890a8', 5, 0.18);
      fx.burst(b.x, b.y, '#8890a8', 12, 160, 5, 0.4);
      break;
  }
}
const FX_PASS = { beam: (...a) => fx.beam(...a), burst: (...a) => fx.burst(...a), ring: (...a) => fx.ring(...a), shake: (v) => fx.shake(v), flash: (...a) => fx.flash(...a) };
function fxImpact(a) {
  const G = a.geo, d = a.def;
  if (G.shape === 'tankshadow') {
    fx.shake(18); fx.flash('#ff5a1f', 0.5, 0.45);
    for (let i = 0; i < 12; i++) fx.burst(Math.random() * FIELD.w, Math.random() * FIELD.h, C.warn, 6, 260, 8, 0.7);
    fx.ring(TANK_POS.x, TANK_POS.y, C.tank, 20, 160, 0.5, 8);
    fx.burst(TANK_POS.x, TANK_POS.y, C.tank, 30, 300, 7, 0.6);
    return;
  }
  const c = shapeCenter(a);
  fx.shake(d.damage >= 25 ? 7 : 4);
  fx.burst(c.x, c.y, C.warn, 22, 300, 7, 0.5);
  if (G.shape === 'circle') fx.ring(G.x, G.y, C.warn, d.radius * 0.6, d.radius * 1.3, 0.35, 6);
  if (G.shape === 'donut') fx.ring(G.x, G.y, C.warn, d.inner, d.inner + 120, 0.4, 8);
  if (G.shape === 'line' || G.shape === 'fan') {
    const L = G.shape === 'line' ? Math.min(d.length, 700) : d.radius;
    for (let k = 0.2; k <= 1; k += 0.2) fx.burst(G.x + Math.cos(G.ang) * L * k, G.y + Math.sin(G.ang) * L * k, C.warn, 6, 200, 6, 0.4);
  }
}

// ---------- 描画 ----------
let lastPerf = performance.now(), fpsAvg = 60;
// ?perf=1:フレームの間の時間(版 0.0.9 設計書 2.3)。1 曲ぶんを 0.5 ms きざみの数え箱に入れ、1 秒に 1 回だけ字を書き替える。外へは送らない
// 遊んでいる間だけ数え、始めてから・再開してからの 2 秒は数えない
const PERF = params.get('perf') === '1' ? { bins: new Uint32Array(1000), n: 0, over25: 0, over50: 0, prev: null, from: 0, shownAt: 0, el: null } : null;
function perfReset() { if (PERF) { PERF.bins.fill(0); PERF.n = PERF.over25 = PERF.over50 = 0; PERF.prev = null; } }
function perfAt(k) { let c = 0; for (let i = 0; i < PERF.bins.length; i++) { c += PERF.bins[i]; if (c > PERF.n * k) return i / 2; } return 0; }
const perfStat = () => (PERF ? { dpr: MOBILE.on ? MOBILE.dpr : 1, n: PERF.n, mid: perfAt(0.5), long: perfAt(0.99), over25: PERF.over25, over50: PERF.over50 } : null);
function perfTick(now) {
  const P = PERF;
  if (phase !== 'playing' || document.hidden) P.prev = null;
  else {
    if (P.prev === null) P.from = now + 2000;
    else if (now >= P.from) { const d = now - P.prev; P.bins[Math.min(P.bins.length - 1, Math.round(d * 2))]++; P.n++; if (d > 25) P.over25++; if (d > 50) P.over50++; }
    P.prev = now;
  }
  if (now - P.shownAt < 1000) return;
  P.shownAt = now;
  if (!P.el) { P.el = document.createElement('div'); P.el.id = 'perf'; document.body.appendChild(P.el); }
  const r = perfStat(), big = phase === 'result';
  P.el.style.cssText = `position:fixed;left:calc(env(safe-area-inset-left, 0px) + 8px);top:calc(env(safe-area-inset-top, 0px) + ${big ? 12 : 0}px);max-width:calc(100vw - 80px);pointer-events:none;white-space:pre-line;z-index:9;color:#fff;background:rgba(0,0,0,0.55);padding:0 4px;font:bold ${big ? 20 : 12}px/1.35 sans-serif`;
  P.el.textContent = big ? `間 ${Math.round(r.mid)}・長い方 ${Math.round(r.long)}・遅れ ${r.over25} 回\n(50 ms 超え ${r.over50} 回・細かさ ${r.dpr})` : `細かさ ${r.dpr}・間 ${r.mid}・長い方 ${r.long}・遅れ ${r.over25} / ${r.over50}`;
}
// 画面が狭い時の文字の大きさ(input 3 章):拡縮した後に cssMin px を下回らないよう、その文字だけ大きく描く
let viewScale = 1;
const minPx = (size, cssMin) => Math.max(size, cssMin / viewScale);
// 今の変形(fitOf など)の中で cssMin を下回らない大きさ。縦の配置は viewScale と縮みが違うので、こちらを使う(版 0.0.8)
const minHere = (size, cssMin) => (MOBILE.on ? Math.max(size, cssMin * MOBILE.dpr / artPx()) : minPx(size, cssMin));
function frame(perfNow) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, Math.max(0.001, (perfNow - lastPerf) / 1000));
  lastPerf = perfNow;
  fpsAvg = fpsAvg * 0.95 + (1 / dt) * 0.05;
  if (PERF) perfTick(perfNow);
  updateLayout(); // 向きを変えたら止めて配置を切り替える(portrait 5 章)。「横向きにしてください」はやめた
  viewScale = canvas.getBoundingClientRect().height / H || 1;
  input.draw(phase === 'playing' || phase === 'countdown', !!S && S.t < 4, S ? abilityCue(S.t) : null);
  if (phase === 'playing' || phase === 'countdown') update(perfNow);
  else if (phase === 'result' && S && audio.startTime !== null) { audio.update(); S.t = songTimeAt(perfNow); }
  // ジャストのヒットストップ:描画だけ 2 フレーム止める(曲・判定の時刻は進む)
  if (S && S.hitStop > 0) { S.hitStop--; return; }
  fx.update(S && S.t < (S.fieldHoldUntil ?? -Infinity) ? 0 : dt); // 区域の押しのヒットストップ:フィールドの演出だけ止める(D224)
  if (phase === 'title') warmWreck();
  const d0 = performance.now();
  draw(perfNow / 1000);
  drawMs = drawMs * 0.95 + (performance.now() - d0) * 0.05;
}
let drawMs = 0;
requestAnimationFrame(frame);

// ---------- スマホの配置(input 2 章、D112) ----------
// タッチの時は 1000×700 を拡縮せず、画面いっぱいに描く。フィールド(800×500)を「画面の高さ − レーンの帯」に合わせ、
// 左右の空きはタッチの部品、HP・MP はレーンの帯の左、倍率・コンボ・◆は左の空き、パーティはフィールドの左上に小さく。
// 今ある描く関数を、それぞれの場所に合わせた変形(place)と切り抜き(clipRect)で呼ぶ
const IOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const STANDALONE = (window.matchMedia && matchMedia('(display-mode: standalone)').matches) || (window.matchMedia && matchMedia('(display-mode: fullscreen)').matches) || navigator.standalone === true;
const MOBILE = { on: false, vw: 0, vh: 0, dpr: 1, safe: { l: 0, r: 0, t: 0, b: 0 }, field: null, band: 0, s: 1, gutter: 0, portrait: false, P: null, oriented: false, topCue: false };
// スマホの縦の配置(portrait 2・3 章、D163〜D168。ユーザー不在中の仮決定)
const PORTRAIT = { anchor: 0.86, fieldW: 640, hpmp: 28, lane: 72, laneMin: 56, touchFrac: 0.30, touchMin: 200, laneSec: 1.5, topInset: 44, bossK: 0.2, bossMax: 150, ringR: 160, ringGap: 8, catchUp: 400 };
let lastResizeAt = -1e9;
window.addEventListener('resize', () => { lastResizeAt = performance.now(); });
let deferCues = false; // 縦:画面の外の三角を HUD の後に描く
// 縦の配置の場所(CSS px)。上から フィールドの窓・HP / MP の帯・レーン・タッチの部品の帯。切り欠きと下の余白は空ける
function portraitGeom(vw, vh, sf) {
  const touchH = Math.max(PORTRAIT.touchMin, vh * PORTRAIT.touchFrac), bandY = vh - sf.b - touchH;
  let laneH = PORTRAIT.lane;
  if (bandY - PORTRAIT.hpmp - laneH - sf.t < 200) laneH = PORTRAIT.laneMin; // 低い画面ではレーンを最低の 56 px に
  // レーンは窓のすぐ下、HP / MP の帯はレーンの下(プレイヤーとレーンを近づける、D170)
  const hpY = bandY - PORTRAIT.hpmp, laneY = hpY - laneH;
  const fx = sf.l, fy = sf.t, fw = vw - sf.l - sf.r, fh = Math.max(120, laneY - fy), sc = fw / PORTRAIT.fieldW;
  return { F: { x: fx, y: fy, w: fw, h: fh }, s: sc, view: { w: PORTRAIT.fieldW, h: fh / sc },
    hp: { x: fx, y: hpY, w: fw, h: PORTRAIT.hpmp }, lane: { x: fx, y: laneY, w: fw, h: laneH }, band: { x: 0, y: bandY, w: vw, h: touchH } };
}
// 向きを切り替える。遊んでいる途中なら一時停止(再開は今のまま 4 拍のカウントダウン、portrait 5 章)
function setPortrait(on) {
  if (on === MOBILE.portrait) return;
  if (phase === 'playing' || phase === 'countdown') pauseGame();
  MOBILE.portrait = on; MOBILE.orientAt = performance.now(); MOBILE.camSnap = true;
  input.portraitOn = on;
}
function camSnapNow() { // 向きを変えた時はカメラを跳ばしてよい(一時停止の間なので)
  if (!S?.cam) return;
  const c = S.cam;
  if (!cameraOn()) { c.zoom = fitZoom(); c.x = FIELD.w / 2; c.y = FIELD.h / 2; }
  else { c.x = S.player.x; c.y = lowCam() ? camLowY(c, S.player.y) : S.player.y; }
  camClamp(c);
}
const safeProbe = (() => {
  const d = document.createElement('div');
  Object.assign(d.style, { position: 'fixed', left: '0', top: '0', visibility: 'hidden', pointerEvents: 'none',
    paddingLeft: 'env(safe-area-inset-left, 0px)', paddingRight: 'env(safe-area-inset-right, 0px)', paddingTop: 'env(safe-area-inset-top, 0px)', paddingBottom: 'env(safe-area-inset-bottom, 0px)' });
  document.body.appendChild(d);
  return d;
})();
function readSafe() {
  const cs = getComputedStyle(safeProbe), v = (k) => parseFloat(cs[k]) || 0;
  return { l: v('paddingLeft'), r: v('paddingRight'), t: v('paddingTop'), b: v('paddingBottom') };
}
function updateLayout() {
  const on = LAYOUT_Q === 'mobile' ? true : LAYOUT_Q === 'pc' ? false : ORIENT_Q === 'portrait' ? true : input.touchCapable && input.source === 'touch';
  if (on !== MOBILE.on) { MOBILE.on = on; document.body.classList.toggle('mobile', on); }
  if (!on) {
    if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; }
    input.fieldRect = null; input.mapPoint = null; input.safe = null; input.band = null; input.avoid = null;
    if (MOBILE.portrait) { setPortrait(false); }
    if (VIEW.w !== ARENA.w || VIEW.h !== ARENA.h) { VIEW.w = ARENA.w; VIEW.h = ARENA.h; camSnapNow(); }
    MOBILE.P = null;
    return;
  }
  const vw = window.innerWidth, vh = window.innerHeight, dpr = phoneDpr();
  if (canvas.width !== Math.round(vw * dpr) || canvas.height !== Math.round(vh * dpr)) { canvas.width = Math.round(vw * dpr); canvas.height = Math.round(vh * dpr); }
  const sf = readSafe();
  if (SAFE_Q) { const [l, r, t, b] = SAFE_Q; Object.assign(sf, { l, r, t, b }); } // ?safe=左,右,上,下(確かめ用)
  // 向き:高さ > 幅 なら縦の配置(?orient= で決め打ち)。大きさが 150 ms 落ち着いてから切り替える(portrait 1・5 章)
  const wantP = ORIENT_Q === 'portrait' ? true : ORIENT_Q === 'landscape' ? false : vh > vw;
  if (wantP !== MOBILE.portrait && (!MOBILE.oriented || performance.now() - lastResizeAt >= 150)) setPortrait(wantP);
  MOBILE.oriented = true;
  if (MOBILE.portrait) {
    const P = portraitGeom(vw, vh, sf);
    Object.assign(MOBILE, { vw, vh, dpr, safe: sf, band: P.band.h, s: P.s, field: P.F, gutter: 0, P });
    if (VIEW.w !== P.view.w || VIEW.h !== P.view.h) { VIEW.w = P.view.w; VIEW.h = P.view.h; if (S?.cam) { if (!cameraOn()) S.cam.zoom = fitZoom(); camClamp(S.cam); } } // アドレスバーの出入りは大きさだけ合わせる
    if (MOBILE.camSnap) { MOBILE.camSnap = false; camSnapNow(); }
    input.fieldRect = { left: P.F.x, right: P.F.x + P.F.w, top: P.F.y, bottom: P.F.y + P.F.h };
    input.band = P.band; input.safe = sf;
    input.mapPoint = (cx, cy) => { const f = fitOf(); return { x: (cx - f.ox) / f.k, y: (cy - f.oy) / f.k }; };
    return;
  }
  input.band = null; MOBILE.P = null;
  if (VIEW.w !== ARENA.w || VIEW.h !== ARENA.h) { VIEW.w = ARENA.w; VIEW.h = ARENA.h; MOBILE.camSnap = true; }
  if (MOBILE.camSnap) { MOBILE.camSnap = false; camSnapNow(); }
  const band = Math.max(48, vh * MOBILE_BAND); // リズムレーンの帯(画面の高さの 16%、最低 48 px)
  const maxW = vw - sf.l - sf.r;
  // 下の余白(iPhone のホームバー)にはレーンの帯を重ねてよい(D125)。帯の文字・部品は余白の外に置く
  let sc = (vh - sf.t - Math.max(band, sf.b) ) / ARENA.h;
  if (ARENA.w * sc > maxW) sc = maxW / ARENA.w;
  const fw = ARENA.w * sc, fh = ARENA.h * sc, fx0 = sf.l + (maxW - fw) / 2, fy0 = sf.t;
  Object.assign(MOBILE, { vw, vh, dpr, safe: sf, band, s: sc, field: { x: fx0, y: fy0, w: fw, h: fh }, gutter: fx0 - sf.l });
  input.fieldRect = { left: fx0, right: fx0 + fw, top: fy0, bottom: fy0 + fh };
  input.safe = sf;
  { const m = mobileParts().mult; input.avoid = { x: m.x, y: m.y, w: 160 * m.k, h: 180 * m.k }; } // 倍率・コンボの枠(drawMobile の切り抜きと同じ高さ)
  input.mapPoint = (cx, cy) => { const f = fitOf(); return { x: (cx - f.ox) / f.k, y: (cy - f.oy) / f.k }; };
}
const MOBILE_BAND = 0.16;
const SAFE_Q = (() => { const v = (params.get('safe') || '').split(',').map(Number); return v.length === 4 && v.every(Number.isFinite) ? v : null; })();
// タイトル・一時停止・結果:1000×700 を縦横同じ倍率で画面に収める
// 縦は 1000×700 を全部入れると小さすぎるので、画面ごとに中身の範囲(論理の座標)だけを幅に合わせる(portrait 5 章)
const FIT_P = { title: { cx: 500, cy: 395, w: 470, h: 600 }, paused: { cx: 580, cy: 398, w: 490, h: 480 }, countdown: { cx: 580, cy: 320, w: 490, h: 300 }, result: { cx: 500, cy: 385, w: 480, h: 560 } };
function fitOf() {
  if (MOBILE.portrait) {
    const M = MOBILE, R = FIT_P[phase] || FIT_P.title, uh = M.vh - M.safe.t - M.safe.b;
    const k = Math.min(M.vw / R.w, uh / R.h), cy = phase === 'countdown' && M.field ? M.field.y + M.field.h / 2 : M.safe.t + uh / 2;
    return { k, ox: M.vw / 2 - R.cx * k, oy: cy - R.cy * k };
  }
  const k = Math.min(MOBILE.vw / W, MOBILE.vh / H); return { k, ox: (MOBILE.vw - W * k) / 2, oy: (MOBILE.vh - H * k) / 2 };
}
// 長い 1 行を幅 maxW で折り返して描く。描いた行の数を返す
function wrapText(text, x, y, maxW, color, size, lineH, align = 'center', weight = 'normal') {
  g.font = `${weight} ${size}px sans-serif`;
  const lines = []; let cur = '';
  for (const ch of text) { if (cur && g.measureText(cur + ch).width > maxW && !'。、)」'.includes(ch)) { lines.push(cur); cur = ch.trim() ? ch : ''; } else cur += ch; } // 句読点と閉じかっこは行の頭に置かない(前の行に付ける)
  if (cur) lines.push(cur);
  lines.forEach((l, i) => smallText(l, x, y + i * lineH, color, size, align, weight));
  return lines.length;
}
// 論理の点 (lx, ly) を画面の (sx, sy)(CSS px)に、倍率 k で置く。文字の最小の大きさ(minPx)もこの倍率で
function place(lx, ly, sx, sy, k) { const d = MOBILE.dpr; g.setTransform(d * k, 0, 0, d * k, d * (sx - lx * k), d * (sy - ly * k)); viewScale = k; }
function clipRect(x, y, w, h) { g.beginPath(); g.rect(x, y, w, h); g.clip(); }
// 画面全体を塗る(一時停止・結果の暗幕)。スマホは画面全体、PC は 1000×700
function fillScreen(color) {
  g.save();
  if (MOBILE.on) { g.setTransform(MOBILE.dpr, 0, 0, MOBILE.dpr, 0, 0); g.fillStyle = color; g.fillRect(0, 0, MOBILE.vw, MOBILE.vh); }
  else { g.fillStyle = color; g.fillRect(0, 0, W, H); }
  g.restore();
}
// スマホの各部分の場所(CSS px)。確かめ用に __mock.mobileLayout() でも返す
function mobileParts() {
  const M = MOBILE, F = M.field;
  const by = F.y + F.h, bh = M.vh - by; // レーンの帯(下の余白まで。D125)
  const bhIn = Math.max(24, bh - M.safe.b); // 帯のうち余白の外(文字・HP/MP を置く高さ)
  const hpW = Math.min(170, Math.max(120, M.vw * 0.18)), sp = Math.min(hpW / 160, (bhIn - 4) / 76);
  const narrow = M.gutter < 120;
  const bossBottom = F.y + 2 + 44 * M.s, partyY = bossBottom + 4, partyH = 30;
  const sm = narrow ? Math.max(0.6, Math.min(1, M.s)) : Math.min(1.1, (M.gutter - 8) / 160);
  const mult = narrow ? { x: F.x + 4, y: partyY + partyH + 4, k: sm } : { x: M.safe.l + 4, y: F.y + 8, k: sm };
  const lx0 = M.safe.l + 4 + 160 * sp + 6, lw = M.vw - M.safe.r - 4 - lx0, sl = (bh - 6) / LANE.h;
  return { F, band: { y: by, h: bh }, hp: { x: M.safe.l + 4, y: by + (bhIn - 74 * sp) / 2, k: sp }, mult, narrow, party: { x: F.x + 6, y: partyY, h: partyH },
    lane: { x: lx0, y: by + 3, w: lw, k: sl }, fieldArea: Math.round(1000 * F.w * F.h / (M.vw * M.vh)) / 10 };
}
// 判定の字の置き場(drawHud の座標)。null = いつもの所
//  横のスマホで左の空きが広い時:{ x, top, right } 仲間の印の下の端より下(N-49)、フィールドの左の端から 6 px、ボスの絵の 12 px 手前まで(N-56)
//  縦:{ upTop, upBottom, later } 連打の字が出る時に、番の帯の字の下と連打の字の上の間に置く。later = drawHud では描かず、後で描く(N-56)
let judgeBox = null;
function drawMobile(now) {
  if (MOBILE.portrait) { drawPortrait(now); return; }
  const M = MOBILE, d = M.dpr, P = mobileParts(), F = P.F;
  g.setTransform(d, 0, 0, d, 0, 0); g.fillStyle = '#04050b'; g.fillRect(0, 0, M.vw, M.vh);
  if (phase === 'loading' || phase === 'title') {
    const f = fitOf(); place(0, 0, f.ox, f.oy, f.k);
    if (phase === 'loading') drawLoading(H / 2); else drawTitle(now);
    g.setTransform(1, 0, 0, 1, 0, 0); return;
  }
  // フィールド
  g.save(); place(ARENA.x, ARENA.y, F.x, F.y, M.s); drawArena(); g.restore();
  // ボス HP:フィールドの上端の細いバー(drawHud の上の部分だけ)
  g.save(); place(ARENA.x, 4, F.x, F.y + 2, M.s); clipRect(ARENA.x - 2, 0, ARENA.w + 4, 44); drawHud(); g.restore();
  const cp = S.comboPop, bs = S.bonusShown; // drawHud は何度も呼ぶので、毎フレーム 1 回だけ進む値は戻す
  // HP・MP:レーンの帯の左
  hudPart = 'mp'; g.save(); place(10, 326, P.hp.x, P.hp.y, P.hp.k); clipRect(10, 326, 160, 76); drawHud(); g.restore(); hudPart = null;
  S.comboPop = cp; S.bonusShown = bs;
  // 倍率・コンボ・◆・状態:左の空き(狭い時はフィールドの左上に重ねる)。ACCENT・JUST の文字は倍率の横(フィールドの左端)
  if (!P.narrow) {
    const bb = bossArtBox(), at = (x) => F.x + toScreenStand(x, BOSS_POS.y, BOSS_POS.x, BOSS_POS.y).x * M.s, hx = (x) => 10 + (x - P.mult.x) / P.mult.k, left = at(bb.x0);
    judgeBox = { x: hx(F.x + 6), top: 400 + (P.party.y + P.party.h + 4 - P.mult.y) / P.mult.k, right: at(bb.x1) > F.x + 6 ? hx(left - 12) : Infinity };
  }
  g.save(); place(10, 400, P.mult.x, P.mult.y, P.mult.k); clipRect(0, 400, 700, 180); drawHud(); g.restore();
  judgeBox = null;
  drawPartyMini(P);
  // リズムレーン:帯の残りの幅いっぱい
  const saveW = LANE.w; LANE.w = P.lane.w / P.lane.k;
  g.save(); place(LANE.x, LANE.y, P.lane.x, P.lane.y, P.lane.k); drawLane(); g.restore();
  LANE.w = saveW;
  // 画面の演出(区間の帯の文字はフィールドの上端、フラッシュ)
  g.save(); place(ARENA.x, ARENA.y, F.x, F.y, M.s); fx.drawScreen(g, W, H, ARENA.x + ARENA.w / 2, ARENA.y + 34); g.restore();
  drawSuck();
  g.save(); g.setTransform(d * M.vw / W, 0, 0, d * M.vh / H, 0, 0);
  g.drawImage(VIGNETTE, 0, 0);
  { const hk = 1 - (S.t - S.hurtAt) / 0.25; if (hk > 0) { g.globalAlpha = hk; g.drawImage(HURT_SCREEN, 0, 0); g.globalAlpha = 1; } }
  g.restore();
  if (S.failed && phase !== 'result') { g.save(); place(ARENA.x, 4, F.x, F.y + 2, M.s); drawFailed(); g.restore(); }
  if (DEBUG) { g.save(); place(W, H, M.vw - M.safe.r, M.vh - M.safe.b, 1); drawNoticeCount(W - 10, H - 9); g.restore(); } // 戦闘中の警告の件数は ?debug=1 だけ(D143)
  if (phase === 'paused' || phase === 'countdown' || phase === 'result') {
    const f = fitOf(); g.save(); place(0, 0, f.ox, f.oy, f.k);
    if (phase === 'result') drawResult(); else drawPause();
    g.restore();
  }
  g.setTransform(1, 0, 0, 1, 0, 0);
}
// ---------- スマホの縦(portrait 2・4 章)----------
// 縦の部分の場所(CSS px)。上の HUD は ❚❚ と重ならないよう、右の端を ❚❚ の左までに縮める
function portraitParts() {
  const M = MOBILE, P = M.P, F = P.F;
  const topW = Math.max(160, M.vw - M.safe.r - 44 - 10 - 8 - (F.x + 4)), topK = topW / (VIEW.w + 4);
  const bossBottom = F.y + 2 + 44 * topK, partyY = bossBottom + 4, partyH = 30;
  const sm = Math.max(0.6, Math.min(1, M.s));
  const mult = { x: F.x + 4, y: partyY + partyH + 4, k: sm };
  return { ...P, top: { x: F.x + 4, y: F.y + 2, k: topK, w: topW }, party: { x: F.x + 6, y: partyY, h: partyH }, mult, narrow: true,
    hud: { x: F.x, y: F.y, w: F.w, h: Math.min(F.h, mult.y - F.y + 150 * sm) },
    fieldArea: Math.round(1000 * F.w * F.h / (M.vw * M.vh)) / 10,
    fieldPct: { x: Math.round(1000 * VIEW.w / ((S?.cam?.zoom) || 1) / FIELD.w) / 10, y: Math.round(1000 * VIEW.h / ((S?.cam?.zoom) || 1) / FIELD.h) / 10 } };
}
let hudSnap = null;
function drawPortrait(now) {
  const M = MOBILE, d = M.dpr, P = portraitParts(), F = P.F;
  g.setTransform(d, 0, 0, d, 0, 0); g.fillStyle = '#04050b'; g.fillRect(0, 0, M.vw, M.vh);
  if (phase === 'loading' || phase === 'title') {
    const f = fitOf(); place(0, 0, f.ox, f.oy, f.k);
    if (phase === 'loading') drawLoading(H / 2); else drawTitle(now);
    g.setTransform(1, 0, 0, 1, 0, 0); return;
  }
  // タッチの部品の帯(部品は input.js が上のキャンバスに描く)
  g.fillStyle = '#070a18'; g.fillRect(0, P.band.y, M.vw, M.vh - P.band.y);
  g.fillStyle = 'rgba(255,255,255,0.06)'; g.fillRect(M.vw / 2 - 0.5, P.band.y + 12, 1, P.band.h - 24);
  // フィールドの窓(三角・▲ は HUD の後)
  deferCues = true;
  g.save(); place(ARENA.x, ARENA.y, F.x, F.y, M.s); drawArena(); g.restore();
  deferCues = false;
  // 上の縁の三角・▲ が HUD と重なる時は HUD を 0.35 まで薄くする(portrait 4 章):HUD を描く前の窓を写して、HUD の上に 0.65 で重ねる
  const H0 = P.hud, dim = M.topCue || M.bossTop;
  if (dim) {
    const w = Math.round(H0.w * d), h = Math.round(H0.h * d);
    if (!hudSnap) hudSnap = document.createElement('canvas');
    if (hudSnap.width !== w || hudSnap.height !== h) { hudSnap.width = w; hudSnap.height = h; }
    const sg = hudSnap.getContext('2d'); sg.clearRect(0, 0, w, h); sg.drawImage(canvas, Math.round(H0.x * d), Math.round(H0.y * d), w, h, 0, 0, w, h);
  }
  // ボス HP(窓の上の細いバー)
  g.save(); place(ARENA.x, 4, P.top.x, P.top.y, P.top.k); clipRect(ARENA.x - 2, 0, VIEW.w + 4, 44); drawHud(); g.restore();
  const cp = S.comboPop, bs = S.bonusShown;
  // 倍率・◆・状態(窓の左上、パーティの下)
  { const R = rushSize(M.s), hy = (v) => 400 + (F.y + v * M.s - P.mult.y) / P.mult.k; judgeBox = { upTop: Math.max(400, hy(R.band)), upBottom: hy(R.top - 1 / M.s), later: !!dim && !!S.judge?.up }; }
  g.save(); place(10, 400, P.mult.x, P.mult.y, P.mult.k); clipRect(0, 400, 700, 180); drawHud(); g.restore();
  const upBox = judgeBox; judgeBox = null;
  S.comboPop = cp; S.bonusShown = bs;
  drawPartyMini(P);
  if (S.failed && phase !== 'result') { g.save(); place(ARENA.x, 4, P.top.x, P.top.y, P.top.k); drawFailed(); g.restore(); }
  if (dim && hudSnap) { g.save(); g.setTransform(1, 0, 0, 1, 0, 0); g.globalAlpha = M.topCue ? 0.65 : 0.5; /* 三角・▲ と重なれば HUD 0.35、ボスの絵と重なれば 0.5(V004-design 1.1) */ g.drawImage(hudSnap, Math.round(H0.x * d), Math.round(H0.y * d)); g.restore(); }
  // 連打で上げた判定の字は、HUD と一緒に薄くしない(光の上で読めないため。N-56)。三角・▲ の前に 1 回だけ
  if (upBox.later) { judgeBox = upBox; g.save(); place(10, 400, P.mult.x, P.mult.y, P.mult.k); clipRect(0, 400, 700, 180); drawJudgeText(S.t, 326); g.restore(); judgeBox = null; }
  // 画面の外の三角・▲(窓の縁。HUD の前)
  g.save(); place(ARENA.x, ARENA.y, F.x, F.y, M.s); g.translate(ARENA.x, ARENA.y); g.beginPath(); g.rect(0, 0, VIEW.w, VIEW.h); g.clip();
  drawOffscreenCues(S.t, beatAt(S.t), beatPulse(S.t));
  g.restore(); viewScale = 1;
  { const bb = bossArtBox(), a0 = toScreenStand(bb.x0, bb.y0, BOSS_POS.x, BOSS_POS.y), a1 = toScreenStand(bb.x1, bb.y1, BOSS_POS.x, BOSS_POS.y); const x0 = F.x + a0.x * M.s, x1 = F.x + a1.x * M.s, y0 = F.y + a0.y * M.s, y1 = F.y + a1.y * M.s;
    M.bossTop = x1 > F.x && x0 < F.x + F.w && y1 > F.y && y0 < F.y + PORTRAIT.topInset + 20; } // ボスの絵が上の HUD に重なるか
  M.topCue = cueAll.some((q) => { const cx = F.x + q.x * M.s, cy = F.y + q.y * M.s; return cy < F.y + PORTRAIT.topInset + 20 || (cx < P.mult.x + 170 * P.mult.k && cy < H0.y + H0.h); });
  // HP・MP の帯(結果の字と重なるので、結果の間は描かない。版 0.0.10、N-49)
  if (phase !== 'result') drawHpMpBand(P.hp);
  drawSuck();
  // リズムレーン(幅いっぱい、高さ 72)。結果の数字と重なるので、結果の間は描かない(N-49)
  if (phase !== 'result') {
    const saveW = LANE.w, lk = P.lane.h / LANE.h; LANE.w = P.lane.w / lk;
    g.save(); place(LANE.x, LANE.y, P.lane.x, P.lane.y, lk); drawLane(); g.restore();
    LANE.w = saveW;
  }
  // 画面の演出(区間の帯の文字・フラッシュ)は窓の中
  g.save(); place(ARENA.x, ARENA.y, F.x, F.y, M.s); clipRect(ARENA.x, ARENA.y, VIEW.w, VIEW.h); fx.drawScreen(g, W, H, ARENA.x + VIEW.w / 2, ARENA.y + PORTRAIT.topInset / M.s + 34); g.restore();
  g.save(); g.setTransform(d * M.vw / W, 0, 0, d * M.vh / H, 0, 0);
  { const hk = 1 - (S.t - S.hurtAt) / 0.25; if (hk > 0) { g.globalAlpha = hk; g.drawImage(HURT_SCREEN, 0, 0); g.globalAlpha = 1; } }
  g.restore();
  if (DEBUG) { g.save(); place(W, H, M.vw - M.safe.r, P.band.y - 2, 1); drawNoticeCount(W - 10, H - 9); g.restore(); }
  if (phase === 'paused' || phase === 'countdown' || phase === 'result') {
    const f = fitOf(); g.save(); place(0, 0, f.ox, f.oy, f.k);
    if (phase === 'result') drawResult(); else drawPause();
    g.restore();
  }
  g.setTransform(1, 0, 0, 1, 0, 0);
}
// かすりで貯まった MP(D232):MP バーの埋まった所の右に小さく `+16`。被弾で灰色になって消える、番の終わりに入った時は白く光って消える
function drawGrazeTag(x, y, size, xMax) {
  const gz = S.graze; if (!gz) return;
  const t = S.t, put = (txt, col, a, dy = 0) => {
    g.save(); g.globalAlpha = a; g.font = `bold ${size}px sans-serif`; const w = g.measureText(txt).width, xx = Math.min(x, xMax - w);
    g.textAlign = 'left'; g.textBaseline = 'middle'; g.lineWidth = 3; g.strokeStyle = 'rgba(0,0,0,0.85)'; g.strokeText(txt, xx, y + dy); g.fillStyle = col; g.fillText(txt, xx, y + dy); g.restore();
  };
  if (gz.pend > 0) put(`+${gz.pend}`, C.ally, 0.95);
  const lk = 1 - (t - gz.lostAt) / 0.6; if (lk > 0 && gz.pend === 0) put(`+${gz.lost}`, '#7a8090', lk, (1 - lk) * 6);
  const gk = 1 - (t - gz.gainAt) / 0.5; if (gk > 0 && gz.pend === 0) put(`+${gz.gain}`, '#ffffff', gk, -(1 - gk) * 6);
}
// 縦の HP・MP の帯(高さ 28 px):左半分に HP、右半分に MP(40 以上で READY)。貯めフェーズは MP の右に補正倍率
function drawHpMpBand(R) {
  const d = MOBILE.dpr, t = S.t, pulse = beatPulse(t);
  g.save(); g.setTransform(d, 0, 0, d, 0, 0); viewScale = 1;
  g.fillStyle = 'rgba(8,12,28,0.96)'; g.fillRect(R.x, R.y, R.w, R.h);
  g.fillStyle = 'rgba(42,61,122,0.6)'; g.fillRect(R.x, R.y, R.w, 1);
  const half = R.w / 2, cy = R.y + R.h / 2, pad = 8, lw = 22;
  // HP(被弾で揺れて、減った分が赤く残る)
  const hk = Math.max(0, 1 - (t - S.hurtAt) / 0.4), hpFrac = S.player.hp / CONFIG.playerHp, sh = hk ? Math.sin(t * 90) * 3 * hk : 0;
  hudLabel('HP', R.x + pad, cy, hpFrac < 0.35 ? C.danger : C.hp);
  const hpNumW = 30, hbx = R.x + pad + lw, hbw = half - pad * 2 - lw - hpNumW;
  bar(hbx + sh, cy - 4, hbw, 8, hpFrac, hpFrac < 0.35 ? C.danger : C.hp, 'rgba(255,255,255,0.08)', S.hpTrail / CONFIG.playerHp, 'rgba(255,64,96,0.8)');
  smallText(`${S.player.hp}`, R.x + half - pad, cy, hk ? C.danger : C.text, 12, 'right', 'bold');
  // MP
  const mpReady = S.mp >= CONFIG.abilityCost, failK = Math.max(0, 1 - (t - S.mpFailAt) / 0.3);
  const ph = chargeAt(t), charging = (ph && !ph.phaseShot) || S.charging?.kind === 'phase';
  const mx = R.x + half + pad;
  hudLabel('MP', mx, cy, C.mp);
  const tail = charging ? `×${phaseMul().toFixed(2)}` : mpReady ? 'READY' : '';
  g.font = 'bold 12px sans-serif';
  const numText = `${Math.floor(S.mp)}`, tw = g.measureText(numText).width + (tail ? g.measureText(tail).width + 6 : 0);
  const mbx = mx + lw, mbw = Math.max(30, R.x + R.w - pad - tw - 8 - mbx);
  { const bk = mpBounce(); if (bk > 1) { g.save(); scaleAt(mbx + mbw / 2, cy, bk); } bar(mbx, cy - 4, mbw, 8, S.mp / CONFIG.mpMax, C.mp); if (bk > 1) g.restore(); }
  markMpTip(mbx + mbw * Math.min(1, S.mp / CONFIG.mpMax), cy);
  g.fillStyle = '#fff'; g.fillRect(mbx + mbw * CONFIG.abilityCost / CONFIG.mpMax, cy - 6, 2, 12);
  if (mpReady) glow(g, mbx + mbw * S.mp / CONFIG.mpMax, cy, 12, 'rgba(61,155,255,0.9)', 0.4 + 0.4 * pulse);
  drawGrazeTag(mbx + mbw * Math.min(1, S.mp / CONFIG.mpMax) + 4, cy, 11, mbx + mbw);
  if (failK) { rrect(mbx - 2, cy - 6, mbw + 4, 12, 6); g.strokeStyle = C.danger; g.globalAlpha = failK; g.lineWidth = 2; g.stroke(); g.globalAlpha = 1; }
  const ex = R.x + R.w - pad;
  if (tail) smallText(tail, ex, cy, charging ? C.pink : C.ally, 12, 'right', 'bold');
  smallText(numText, ex - (tail ? g.measureText(tail).width + 6 : 0), cy, failK ? C.danger : mpReady ? C.ally : C.text, 12, 'right', 'bold');
  g.restore();
}
// パーティ:フィールドの左上に小さなアイコンの列(HP の細いバー付き)
function drawPartyMini(P) {
  const d = MOBILE.dpr;
  const party = [
    { icon: 'icon_tank', glyph: 'T', col: C.tank, hp: S.tank.hp },
    { icon: 'icon_healer', glyph: '+', col: '#3ff08a', hp: 1 },
    { icon: 'icon_attacker', glyph: 'D', col: '#ff5a6e', hp: S.player.hp / CONFIG.playerHp, me: true },
    { icon: 'icon_attacker', glyph: 'D', col: '#ff5a6e', hp: 0.9 + 0.1 * Math.sin(S.t) },
  ];
  g.save(); g.setTransform(d, 0, 0, d, 0, 0); viewScale = 1;
  party.forEach((m, i) => {
    const x = P.party.x + i * 30, y = P.party.y, sz = 22;
    rrect(x, y, 26, P.party.h, 5); g.fillStyle = m.me ? 'rgba(30,60,90,0.75)' : 'rgba(8,12,28,0.6)'; g.fill();
    if (m.me) { g.strokeStyle = C.ally; g.lineWidth = 1; g.stroke(); }
    if (!drawSprite(g, m.icon, x + 13, y + 12, sz - 4)) neonText(m.glyph, x + 13, y + 12, m.col, 13);
    bar(x + 3, y + P.party.h - 6, 20, 3, m.hp, m.hp < 0.35 ? C.danger : C.hp);
  });
  g.restore();
}

// 何度も使う背景は最初に一度だけ描いておく
function offscreen(w, h, paint) { const c = document.createElement('canvas'); c.width = w; c.height = h; paint(c.getContext('2d'), w, h); return c; }
const FLOOR = offscreen(FIELD.w, FIELD.h, (x, w, h) => {
  const gr = x.createRadialGradient(w / 2, h * 0.35, 40, w / 2, h / 2, w * 0.7);
  gr.addColorStop(0, '#111a3c'); gr.addColorStop(1, '#05070f');
  x.fillStyle = gr; x.fillRect(0, 0, w, h);
  x.strokeStyle = 'rgba(60,90,170,0.12)'; x.lineWidth = 1;
  for (let i = 0; i <= w; i += 25) { x.beginPath(); x.moveTo(i + 0.5, 0); x.lineTo(i + 0.5, h); x.stroke(); }
  for (let j = 0; j <= h; j += 25) { x.beginPath(); x.moveTo(0, j + 0.5); x.lineTo(w, j + 0.5); x.stroke(); }
  x.strokeStyle = 'rgba(70,110,220,0.28)';
  for (let i = 0; i <= w; i += 100) { x.beginPath(); x.moveTo(i + 0.5, 0); x.lineTo(i + 0.5, h); x.stroke(); }
  for (let j = 0; j <= h; j += 100) { x.beginPath(); x.moveTo(0, j + 0.5); x.lineTo(w, j + 0.5); x.stroke(); }
  // ボスの足元の円
  x.strokeStyle = 'rgba(255,61,242,0.18)'; x.lineWidth = 2;
  for (const r of [70, 110]) { x.beginPath(); x.arc(BOSS_POS.x, BOSS_POS.y, r, 0, Math.PI * 2); x.stroke(); }
});
const GRID_GLOW = offscreen(FIELD.w, FIELD.h, (x, w, h) => {
  x.strokeStyle = 'rgba(63,240,255,0.55)'; x.lineWidth = 2;
  for (let i = 0; i <= w; i += 100) { x.beginPath(); x.moveTo(i, 0); x.lineTo(i, h); x.stroke(); }
  for (let j = 0; j <= h; j += 100) { x.beginPath(); x.moveTo(0, j); x.lineTo(w, j); x.stroke(); }
});
const VIGNETTE = offscreen(W, H, (x, w, h) => {
  const gr = x.createRadialGradient(w / 2, h / 2, h * 0.35, w / 2, h / 2, w * 0.75);
  gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(1, 'rgba(0,0,0,0.6)');
  x.fillStyle = gr; x.fillRect(0, 0, w, h);
});
// 被弾したときに画面(キャンバス)の縁を細く赤く光らせる枠
const HURT_SCREEN = offscreen(W, H, (x, w, h) => {
  const e = 12;
  for (const [x0, y0, x1, y1, rx, ry, rw, rh] of [[0, 0, 0, e, 0, 0, w, e], [0, h, 0, h - e, 0, h - e, w, e], [0, 0, e, 0, 0, 0, e, h], [w, 0, w - e, 0, w - e, 0, e, h]]) {
    const gr = x.createLinearGradient(x0, y0, x1, y1);
    gr.addColorStop(0, 'rgba(255,40,70,0.95)'); gr.addColorStop(1, 'rgba(255,40,70,0)');
    x.fillStyle = gr; x.fillRect(rx, ry, rw, rh);
  }
});

function rrect(x, y, w, h, r) {
  g.beginPath();
  if (g.roundRect) g.roundRect(x, y, w, h, r); else g.rect(x, y, w, h);
}
function neonText(text, x, y, color, size, align = 'center', weight = 'bold') {
  if (TEXT_SY !== 1) { const k = TEXT_SY; TEXT_SY = 1; g.save(); scaleAt(x, y, 1, 1 / k); neonText(text, x, y, color, size, align, weight); g.restore(); TEXT_SY = k; return; }
  g.font = `${weight} ${size}px sans-serif`; g.textAlign = align; g.textBaseline = 'middle';
  g.save();
  g.globalCompositeOperation = LIGHT_OP;
  g.globalAlpha *= 0.35; g.lineWidth = Math.max(4, size / 5); g.strokeStyle = color; g.lineJoin = 'round';
  g.strokeText(text, x, y);
  g.restore();
  g.fillStyle = color; g.fillText(text, x, y);
}
function bar(x, y, w, h, frac, fg, bg = 'rgba(255,255,255,0.08)', trail = null, trailCol = 'rgba(255,255,255,0.55)') {
  frac = Math.max(0, Math.min(1, frac));
  rrect(x, y, w, h, h / 2); g.fillStyle = bg; g.fill();
  if (trail !== null && trail > frac) { rrect(x, y, w * Math.min(1, trail), h, h / 2); g.fillStyle = trailCol; g.fill(); }
  if (frac > 0) {
    rrect(x, y, Math.max(h, w * frac), h, h / 2); g.fillStyle = fg; g.fill();
    g.save(); g.globalCompositeOperation = LIGHT_OP; g.globalAlpha = 0.25;
    rrect(x, y, Math.max(h, w * frac), h / 2, h / 4); g.fillStyle = '#fff'; g.fill(); g.restore();
  }
}
function smallText(text, x, y, color, size = 12, align = 'left', weight = 'normal') {
  if (TEXT_SY !== 1) { const k = TEXT_SY; TEXT_SY = 1; g.save(); scaleAt(x, y, 1, 1 / k); smallText(text, x, y, color, size, align, weight); g.restore(); TEXT_SY = k; return; }
  g.font = `${weight} ${size}px sans-serif`; g.textAlign = align; g.textBaseline = 'middle'; g.fillStyle = color; g.fillText(text, x, y);
}

function beatPulse(t) {
  const b = beatAt(t);
  return Math.exp(-(b - Math.floor(b)) * 5);
}

function draw(now) {
  retryBox = null;
  if (MOBILE.on) { drawMobile(now); return; }
  g.fillStyle = '#04050b'; g.fillRect(0, 0, W, H);
  if (phase === 'loading') { drawLoading(H / 2); return; }
  if (phase === 'title') { drawTitle(now); return; }
  drawArena();
  drawParty();
  drawLane();
  drawHud();
  g.drawImage(VIGNETTE, 0, 0);
  fx.drawScreen(g, W, H, ARENA.x + ARENA.w / 2, ARENA.y + 34);
  drawSuck(); // ③ HUD の上(フィールドの揺れ・止めに付き合わない)
  // 被弾:画面の縁に細く赤(0.25 秒)。フィールドの内側には重ねない(予兆が埋もれるため。ui 6、director N2)
  { const hk = 1 - (S.t - S.hurtAt) / 0.25; if (hk > 0) { g.globalAlpha = hk; g.drawImage(HURT_SCREEN, 0, 0); g.globalAlpha = 1; } }
  if (S.failed && phase !== 'result') drawFailed();
  if (DEBUG) drawNoticeCount(W - 10, H - 9); // 戦闘中の警告の件数は ?debug=1 だけ(D143)。タイトルは今のまま
  if (phase === 'paused' || phase === 'countdown') drawPause();
  if (phase === 'result') drawResult();
}

// 読み込み中の字と進み(版 0.0.9 設計書 1.4)。止まっていたら、字の所に「もう一度読む」のボタンと細かい数を出す。y = 字の真ん中。使った高さを返す
function drawLoading(y) { // 3 秒を超えたら届いた量も出す(まざって届く遅い回線では、本数が長く動かないため)
  const L = setLoading() ? job.load : null, fs = minHere(13, 12);
  if (!L?.stuck) {
    neonText('読み込み中…', W / 2, y, C.sub, 24);
    if (L?.total) smallText(`音 ${L.done} / ${L.total}${L.ms > 3000 ? `・${(L.bytes / 1e6).toFixed(1)} MB` : ''}`, W / 2, y + 16 + fs / 2, C.sub, fs, 'center');
    return 32 + fs;
  }
  const size = minHere(18, 14), w = size * 10, h = Math.max(38, minHere(0, 40));
  retryBox = { x: W / 2 - w / 2, y: y - 14, w, h };
  rrect(retryBox.x, retryBox.y, w, h, 8); g.fillStyle = 'rgba(53,240,255,0.22)'; g.fill(); g.strokeStyle = C.ally; g.lineWidth = 2; g.stroke();
  smallText('もう一度読む', W / 2, retryBox.y + h / 2, '#fff', size, 'center', 'bold');
  const sec = Math.round(L.ms / 1000);
  smallText(L.total ? `通信 ${L.got}/${L.total}・変換 ${L.done}/${L.total}・${sec} 秒` : `譜面の通信・${sec} 秒`, W / 2, retryBox.y + h + 5 + fs / 2, C.sub, fs, 'center');
  return h + fs + 10;
}
// 譜面の警告の件数(右下、黄色)
function drawNoticeCount(x, y) {
  const n = warnCount();
  if (!n) return;
  smallText(`譜面の警告 ${n} 件${DEBUG ? '' : '(?debug=1 で一覧)'}`, x, y, C.notice, minPx(11, 12), 'right', 'bold');
}

const RULE_LINE = 'ノーツの上で押すとコンボが続き、レモン色の棒(アクセント)で倍率が上がる。外して押しても、ストックか MP があればコンボは切れない'; // ◆ は D180 で棒になった(T29c)
// ノーツ外の理由(ui 3、D119)
const OFF_REASON = { early: '早い', late: '遅い', double: '2度押し', rest: '休み' };
function drawTitle(now) { drawTitleBody(now); drawVersionTag(); drawUnlockFx(now); }
// 版の番号(N-20、設計書 2 章):タイトルの右下に小さく。譜面の警告の件数が出る時はその上。縦は見える範囲(FIT_P.title)の右下
function drawVersionTag() {
  const R = FIT_P.title, x = MOBILE.portrait ? R.cx + R.w / 2 - 10 : W - 12, y0 = MOBILE.portrait ? R.cy + R.h / 2 - 10 : H - 12;
  const y = y0 - (warnCount() && !MOBILE.portrait ? 18 : 0);
  smallText(`v${GAME_VERSION}`, x, y, C.sub, minPx(12, 12), 'right', 'bold');
}
function drawTitleBody(now) {
  // 120BPM で脈動する床
  const pulse = Math.exp(-((now * 2) % 1) * 5);
  g.drawImage(FLOOR, 100, 120, W - 200, H - 240);
  g.save(); g.globalCompositeOperation = LIGHT_OP; g.globalAlpha = 0.15 + 0.25 * pulse; g.drawImage(GRID_GLOW, 100, 120, W - 200, H - 240); g.restore();
  g.drawImage(VIGNETTE, 0, 0);
  glow(g, W / 2, 200, 260, 'rgba(255,61,242,0.5)', 0.25 + 0.2 * pulse);
  neonText('mgcar', W / 2, 150, C.ally, 54); // 名前(N-25、版 0.0.6)
  neonText('MOCK', W / 2, 206, C.boss, 26);
  drawSongRow();
  // 説明(T29c で今の決まりに直した。青い帯・紫の帯は D172 でレーンから消したので消した)。文字は全部 12 CSS px 以上(横向きのスマホは画面が縮むので大きくなる)
  const fz = (sz) => minPx(sz, 12);
  const lines = MOBILE.on ? touchLines('画面') : [
    ['十字キー / WASD', '移動。オレンジの予兆を避ける'],
    ['Z / Space / J', '攻撃。棒が真ん中の枠に重なったら押す'],
    ['X / K 長押し→離す', 'アビリティ(MP 40)。MP が足りないと、その分弱くなる'],
    tempoNew() ? ['敵の番', '避ける。レーンは緑だけ(押さなくてよい・避けて押すと強い)'] : ['緑のノーツ', '左から薄く来る。押さなくてよい(避けて押すと強い)'], // T33(D230)
    ['ストック ×12', '右のノーツで +1(見逃しても)。外した押し・黄色い連打区域で使う'], // T30b
    ['Esc ・ R ・ [ / ]', '一時停止 ・ リトライ ・ オフセット ±5ms'],
  ];
  drawDiffButtons();
  if (MOBILE.portrait) { drawTitlePortrait(pulse); return; }
  const fs = fz(15), dy = Math.max(26, fs + 8);
  lines.forEach(([k, v], i) => {
    const y = 340 + i * dy; // 難易度の案内の下から(T29b)
    smallText(k, W / 2 - 150, y, C.ally, fs, 'right', 'bold');
    smallText(v, W / 2 - 130, y, C.text, fs);
  });
  let y = 340 + lines.length * dy + 4;
  y += wrapText(RULE_LINE, W / 2, y, 820, C.text, fz(13), fz(13) + 6) * (fz(13) + 6) + 10;
  if (check.errors.length && !setLoading()) {
    // 開始できない問題(赤)
    smallText('読み込みに失敗したので開始できません', W / 2, y, C.danger, fz(15), 'center', 'bold'); y += fz(15) + 8;
    for (const e of check.errors) y += wrapText(e.msg, W / 2, y, 820, '#ffb0bc', fz(13), fz(13) + 6) * (fz(13) + 6);
    if (want.song) { smallText(input.source === 'touch' ? 'タップで読み直す' : 'Enter / Z / クリックで読み直す', W / 2, y, C.text, fz(13), 'center', 'bold'); y += fz(13) + 8; }
  } else if (setLoading()) {
    y += drawLoading(y + 12);
  } else {
    g.globalAlpha = 0.6 + 0.4 * pulse;
    neonText(input.source === 'touch' ? 'タップで開始' : 'Enter / Z / クリックで開始', W / 2, y + 12, C.gold, 24);
    g.globalAlpha = 1; y += 44;
  }
  if (setLoading() && MOBILE.on) return; // 横向きのスマホは下が狭いので、読み込みの間は進みだけ(版 0.0.9)
  y += wrapText(`offset ${CONFIG.offsetMs}ms${CONFIG.offBeatMode === 'A' ? '  ・ 拍外モード A' : CONFIG.offBeatMode === 'B' ? '  ・ 前の方式(ノリ)' : ''}${CONFIG.mpBeatCap === 0 && CONFIG.mpRegenPerSec === 0 ? '  ・ MP A 案' : ''}${CONFIG.mpPerBeat === 0 ? '  ・ 刻み MP なし' : ''}${MOBILE.on ? (CONFIG.mute ? '  ・ MUTE(音なし)' : '') : CONFIG.mute ? '  ・ MUTE(音なし、M で入 / 切)' : '  ・ M で音を消す'}`, W / 2, y, 820, C.sub, fz(13), fz(13) + 5) * (fz(13) + 5);
  if (chart?.tapSource && !MOBILE.on) y += wrapText(`ノーツ:${chart.tapSource === 'ch13' ? '譜面(休みあり)' : 'グリッド(4 分・8 分の拍すべて)'}  ・  無線イヤホンでは音が遅れるので [ ] で合わせる`, W / 2, y, 820, C.sub, fz(12), fz(12) + 5) * (fz(12) + 5); // 横向きのスマホは文字が大きく下に入らないので出さない(T30b)
  if (IOS && !STANDALONE) wrapText('ホーム画面に追加すると広い画面で遊べます(共有 → ホーム画面に追加)', W / 2, y, 820, C.gold, fz(13), fz(13) + 5, 'center', 'bold');
  drawNoticeCount(W - 12, H - 12);
  if (DEBUG && check.warnings.length) {
    const list = check.warnings.slice(0, 5);
    list.forEach((w, i) => smallText(`${w.level === 'info' ? 'お知らせ' : '警告'} ${w.where ? w.where + ' ' : ''}${w.msg}`, 20, H - 80 + i * 14, w.level === 'info' ? C.sub : C.notice, 11));
    if (check.warnings.length > list.length) smallText(`…ほか ${check.warnings.length - list.length} 件(コンソールに全部)`, 20, H - 80 + list.length * 14, C.sub, 11);
  }
}

// 曲の行:◀ 曲名　速さ ▶(選べない時は矢印なし)。12 CSS px 以上(T29c)
function drawSongRow() {
  const y = 246, fs = minHere(18, 12);
  if (!want.song) { neonText(setLabel(want), W / 2, y, C.text, fs); return; }
  if (SONG_FREE) {
    rrect(W / 2 - SONG_ROW.w / 2, SONG_ROW.y - 18, SONG_ROW.w, 30, 8); g.fillStyle = 'rgba(10,14,30,0.55)'; g.fill();
    g.strokeStyle = 'rgba(53,240,255,0.45)'; g.lineWidth = 1; g.stroke();
    smallText('◀', W / 2 - SONG_ROW.w / 2 + 20, SONG_ROW.y - 3, C.ally, fs, 'center', 'bold');
    smallText('▶', W / 2 + SONG_ROW.w / 2 - 20, SONG_ROW.y - 3, C.ally, fs, 'center', 'bold');
  }
  neonText(setLabel(want), W / 2, SONG_ROW.y - 3, C.text, fs);
}
// タッチの操作の説明(縦・横のタイトルで共通)。area = 触れる場所の名前(縦は下の帯だけ、横は画面全体)。「左右反対」なら左右を入れ替える
function touchLines(area) {
  const [mv, at] = input.swap ? ['右', '左'] : ['左', '右'];
  return [['移動', `${area}の${mv}半分(軽いタップは叩き)`], ['攻撃', `${area}の${at}半分。棒が真ん中の枠で叩く`], ['アビリティ', '左右の丸を長押し → 離す(MP 40)'], ['', 'MP が足りないと、その分弱くなる'], tempoNew() ? ['敵の番', '避ける。緑だけ(押さなくてよい)'] : ['緑のノーツ', '左から薄く。押さなくてよい'], ['ストック', '右のノーツで +1。外した押しで使う']]; // T29c・T30b
}
// 縦のタイトルの下半分:タッチの操作の説明(キーボードの説明の代わり)と、長い行の折り返し
function drawTitlePortrait(pulse) {
  const lines = touchLines('下の帯');
  lines.forEach(([k, v], i) => { const y = 340 + i * 26; if (k) smallText(k, W / 2 - 120, y, C.ally, minPx(15, 12), 'right', 'bold'); smallText(v, W / 2 - 104, y, C.text, minPx(15, 12)); }); // 難易度の案内の分だけ下げた(T29b)
  let y = 340 + lines.length * 26 + 2;
  y += wrapText(RULE_LINE, W / 2, y, 440, C.text, 13, 18) * 18 + 16;
  if (check.errors.length && !setLoading()) {
    smallText('読み込みに失敗したので開始できません', W / 2, y, C.danger, 15, 'center', 'bold'); y += 22;
    for (const e of check.errors) y += wrapText(e.msg, W / 2, y, 440, '#ffb0bc', 13, 18) * 18;
    if (want.song) { smallText('タップで読み直す', W / 2, y, C.text, minHere(13, 12), 'center', 'bold'); y += 22; }
  } else if (setLoading()) {
    y += drawLoading(y + 6);
  } else {
    g.globalAlpha = 0.6 + 0.4 * pulse; neonText('タップで開始', W / 2, y + 6, C.gold, 24); g.globalAlpha = 1; y += 44;
  }
  y += wrapText(`offset ${CONFIG.offsetMs}ms${CONFIG.mute ? ' ・ MUTE(音なし)' : ''} ・ 縦の配置(横にすると横の配置)`, W / 2, y, 440, C.sub, 13, 18) * 18 + 4;
  if (chart?.tapSource) y += wrapText(`ノーツ:${chart.tapSource === 'ch13' ? '譜面(休みあり)' : 'グリッド(4 分・8 分の拍すべて)'} ・ 無線イヤホンは一時停止の画面のオフセットで合わせる`, W / 2, y, 440, C.sub, 12, 17) * 17 + 4;
  if (IOS && !STANDALONE) wrapText('ホーム画面に追加すると広い画面で遊べます(共有 → ホーム画面に追加)', W / 2, y, 440, C.gold, 13, 18, 'center', 'bold');
}
// タイトルの難易度のボタン(選んでいる方を明るく)
function drawDiffButtons() {
  for (const b of diffButtons()) {
    if (unlockFx && !unlockFx.done && b.id === unlockFx.id) continue; // 開く演出の間は drawUnlockFx が描く
    if (b.id === 'start') { drawStartButton(b); continue; }
    const on = CONFIG.difficulty === b.id;
    rrect(b.x, b.y, b.w, b.h, 8); g.fillStyle = on ? 'rgba(53,240,255,0.22)' : 'rgba(10,14,30,0.7)'; g.fill();
    g.strokeStyle = on ? C.ally : 'rgba(150,160,190,0.5)'; g.lineWidth = on ? 2.5 : 1; g.stroke();
    smallText((on ? '▶ ' : '') + b.label, b.x + b.w / 2, b.y + b.h / 2 + 1, on ? '#fff' : C.sub, minPx(17, 12), 'center', 'bold'); // 12 CSS px 以上(T29c)
  }
  if (unlockFx && unlockFx.done) drawNewTag(diffButtons().find((b) => b.id === unlockFx.id), 1);
  // 案内はボタンのすぐ下(前はボタンの上で曲名に重なって見えなかった、T29b)。12 CSS px 以上(input 3 章)
  if (URL_DIFF) smallText(`?diff=${DIFF_LABEL[URL_DIFF]}(開く状態は変えない)`, W / 2, 314, C.sub, minPx(12, 12), 'center', 'bold');
  else if (!(unlockFx && !unlockFx.done)) {
    const touch = input.source === 'touch';
    const s = singleStart() ? (SONG_FREE && !touch ? '← → で曲を選ぶ' : '') : touch ? '難易度はタップで選ぶ' : SONG_FREE ? '← → で曲 ・ ↑ ↓ で難易度' : '↑ ↓ で難易度を選ぶ';
    if (s) smallText(s, W / 2, 314, C.sub, minPx(12, 12), 'center', 'bold');
  }
}
// START だけのタイトルのボタン(難易度の名前は出さない、D227)
function drawStartButton(b) {
  rrect(b.x, b.y, b.w, b.h, 8); g.fillStyle = 'rgba(53,240,255,0.22)'; g.fill();
  g.strokeStyle = C.ally; g.lineWidth = 2.5; g.stroke();
  smallText(b.label, b.x + b.w / 2, b.y + b.h / 2 + 1, '#fff', minPx(19, 12), 'center', 'bold');
}
// 開いたばかりの難易度の横の小さな NEW(レモン色)
function drawNewTag(b, a) {
  if (!b) return;
  const m = g.getTransform(), visR = Math.min(W, (g.canvas.width - m.e) / m.a); // 見えている右の端(縦は W より狭い)
  const fs = minPx(13, 12), side = b.x + b.w + 6 + fs * 2.6 <= visR - 4; // 横に入らない時(縦の 3 つ目)はボタンの右上の角に載せる
  g.save(); g.globalAlpha = a;
  if (side) smallText('NEW', b.x + b.w + 6, b.y + b.h / 2 + 1, C.gold, fs, 'left', 'bold');
  else { rrect(b.x + b.w - fs * 2.6 - 4, b.y - fs * 0.6 - 2, fs * 2.6 + 4, fs + 4, 4); g.fillStyle = 'rgba(10,14,30,0.9)'; g.fill(); smallText('NEW', b.x + b.w - fs * 1.3 - 2, b.y - fs * 0.1, C.gold, fs, 'center', 'bold'); }
  g.restore();
}
// 難易度が開いた時の演出(タイトルに戻った時に 1 回、1.5 秒):少し暗く → 新しいボタンがレモン色の光と下から出る → NEW → 光の輪
function drawUnlockFx(now) {
  if (!unlockFx || unlockFx.done) return;
  if (unlockFx.at == null) unlockFx.at = now; // 読み込み直した時はタイトルが出た所から
  const p = (now - unlockFx.at) / UNLOCK_FX_SEC;
  if (p >= 1) { unlockFx.done = true; return; }
  const b = diffButtons().find((q) => q.id === unlockFx.id);
  if (!b) { unlockFx.done = true; return; }
  const dark = p < 0.75 ? 1 : (1 - p) / 0.25;
  g.save(); g.fillStyle = `rgba(0,0,0,${0.45 * dark})`; g.fillRect(0, 0, W, H); g.restore();
  const rise = Math.min(1, p / 0.45), e = 1 - (1 - rise) ** 3, y = b.y + (1 - e) * 46, cx = b.x + b.w / 2, cy = y + b.h / 2;
  glow(g, cx, cy, 120, GOLD_A(0.7), 0.35 + 0.55 * (1 - p)); // レモン色の光
  if (p > 0.3) { // 光の輪が広がる
    const q = (p - 0.3) / 0.7;
    g.save(); g.strokeStyle = GOLD_A(0.9 * (1 - q)); g.lineWidth = 3; g.beginPath(); g.arc(cx, b.y + b.h / 2, 30 + 170 * q, 0, Math.PI * 2); g.stroke(); g.restore();
  }
  g.save(); g.globalAlpha = e;
  rrect(b.x, y, b.w, b.h, 8); g.fillStyle = 'rgba(246,255,122,0.18)'; g.fill();
  g.strokeStyle = C.gold; g.lineWidth = 2.5; g.stroke();
  smallText('▶ ' + b.label, cx, cy + 1, '#fff', minPx(17, 12), 'center', 'bold');
  g.restore();
  if (p > 0.4) drawNewTag(b, Math.min(1, (p - 0.4) / 0.15));
}

function drawParty() {
  const party = [
    { name: 'タンク', glyph: 'T', icon: 'icon_tank', col: C.tank, hp: S.tank.hp },
    { name: 'ヒーラー', glyph: '+', icon: 'icon_healer', col: '#3ff08a', hp: 1 },
    { name: 'あなた', glyph: 'D', icon: 'icon_attacker', col: '#ff5a6e', hp: S.player.hp / CONFIG.playerHp, me: true },
    { name: 'アタッカー', glyph: 'D', icon: 'icon_attacker', col: '#ff5a6e', hp: 0.9 + 0.1 * Math.sin(S.t) },
  ];
  g.textBaseline = 'middle';
  neonText('PARTY', 16, 86, C.sub, 13, 'left');
  party.forEach((m, i) => {
    const y = 102 + i * 54;
    rrect(10, y, 160, 46, 8); g.fillStyle = m.me ? 'rgba(30,60,90,0.9)' : C.panel; g.fill();
    g.strokeStyle = m.me ? C.ally : C.panelEdge; g.lineWidth = m.me ? 1.5 : 1; g.stroke();
    if (!drawSprite(g, m.icon, 32, y + 23, 32)) {
      rrect(18, y + 9, 28, 28, 6); g.fillStyle = 'rgba(0,0,0,0.5)'; g.fill(); g.strokeStyle = m.col; g.lineWidth = 2; g.stroke();
      neonText(m.glyph, 32, y + 24, m.col, 15);
    }
    smallText(m.name, 54, y + 14, C.text, 13);
    bar(54, y + 28, 106, 7, m.hp, m.hp < 0.35 ? C.danger : C.hp);
  });
}

// 床の下地・格子の光(フィールドの座標で描く。平らなカメラと床の板の両方から)
function drawFloorBase(sec, pulse, tk) {
  if (!drawFill(g, 'arena', 0, 0, FIELD.w, FIELD.h)) g.drawImage(FLOOR, 0, 0);
  if (lowCam()) { g.save(); g.strokeStyle = 'rgba(110,140,220,0.55)'; g.lineWidth = 2 / S.cam.zoom; g.beginPath(); g.moveTo(0, FIELD.h); g.lineTo(FIELD.w, FIELD.h); g.moveTo(0, 0); g.lineTo(FIELD.w, 0); g.stroke(); g.restore(); } // 下と上の端より先は暗いまま、端に細い線(D170・D183)
  g.save(); g.globalCompositeOperation = LIGHT_OP;
  g.globalAlpha = 0.06 + (sec ? 0.3 : 0.16) * pulse; g.drawImage(GRID_GLOW, 0, 0);
  g.restore();
  if (turnFx() && tk > 0) { g.save(); g.globalCompositeOperation = LIGHT_OP; g.globalAlpha = tk * ((sec ? 0.45 : 0.3) + (sec ? 0.45 : 0.35) * pulse); g.drawImage(GRID_GLOW, 0, 0); g.restore(); }
}
// 番・区間・貯めの色を四角 (x, y, w, h) に重ねる(平らなカメラは窓全体、寝たカメラは床の板と空)
function drawTints(x, y, w, h, sec, chg, pulse, tk) {
  if (!turnFx()) { if (sec) { g.fillStyle = `rgba(255,61,242,${0.07 + 0.06 * pulse})`; g.fillRect(x, y, w, h); } }
  else if (tk > 0) {
    // こちらの番:一気に明るく。床の格子がシアンに光って拍ごとに脈打つ、奥にレモン色の光の筋。サビはさらに強く(紫の背景はやめた)
    g.save(); g.globalCompositeOperation = LIGHT_OP;
    g.globalAlpha = 1; g.fillStyle = `rgba(63,240,255,${(sec ? 0.08 : 0.05) * tk})`; g.fillRect(x, y, w, h);
    const gr = g.createLinearGradient(x, y + h, x + w, y);
    gr.addColorStop(0.3, 'rgba(246,255,122,0)'); gr.addColorStop(0.5, `rgba(246,255,122,${(sec ? 0.16 : 0.08) * tk})`); gr.addColorStop(0.7, 'rgba(246,255,122,0)');
    g.fillStyle = gr; g.fillRect(x, y, w, h);
    g.restore();
  } else if (tk < 0) {
    // 敵の番:暗めに、ボスのマゼンタ〜紫を薄く
    g.fillStyle = `rgba(4,0,12,${0.35 * -tk})`; g.fillRect(x, y, w, h);
    g.fillStyle = `rgba(150,40,200,${0.07 * -tk})`; g.fillRect(x, y, w, h);
  }
  if (chg) { g.fillStyle = 'rgba(30,70,200,0.18)'; g.fillRect(x, y, w, h); }
}
// 予兆の塗りと縁・着弾の光(床に描く物)
function drawTeleFloor(beat, pulse) {
  // 予兆
  for (const a of S.attacks) {
    if (!a.geo || a.done) continue;
    const remain = a.impactBeat - beat;
    drawTelegraph(a, 1 - remain / a.def.telegraph, remain, pulse);
  }
  // 着弾の瞬間
  for (const a of S.attacks) {
    if (a.done && a.flash > 0 && a.geo.shape !== 'tankshadow') {
      const k = a.flash / 0.3;
      drawShape(a, `rgba(255,${Math.round(150 + 100 * k)},${Math.round(80 + 170 * k)},${0.75 * k})`, null, 1);
    }
  }
}
// ---------- 寝たカメラの床・空・霧(版 0.0.5、設計書 1.2・1.4)----------
// 床に描く物を画面の外の板(BOARD)に真上から描き、窓の横の細い帯ごとに、遠いほど小さく写す(案 A)
const TILT_M = 300; // 板はフィールドの外もこの幅まで(その先は霧の色)
const TILT_PX = 2.4e6; // 板の画素の数の上限(重さの上限)
const TILT_STRIP_ERR = 0.012; // 1 本の帯の中の奥行きの変わりの上限(帯を細くする目安)
const TILT_FOG = [36, 19, 56]; // 遠い床の霧の色
const TILT_SKY = ['#03040a', '#140a2c', '#4a1a6e', '#b0389c']; // 空:上は今の背景の黒紺、水平線の近くは明るい紫〜マゼンタ
let BOARD = null, BOARD_G = null, BOARD_PAT = null;
// フィールドの外の暗い床の格子(FLOOR の格子と同じ間隔・色)
function boardPattern() {
  if (BOARD_PAT !== null) return BOARD_PAT;
  const tile = offscreen(100, 100, (x) => {
    x.fillStyle = '#05070f'; x.fillRect(0, 0, 100, 100);
    x.strokeStyle = 'rgba(60,90,170,0.12)'; x.lineWidth = 1;
    for (let i = 0; i < 100; i += 25) { x.beginPath(); x.moveTo(i + 0.5, 0); x.lineTo(i + 0.5, 100); x.stroke(); x.beginPath(); x.moveTo(0, i + 0.5); x.lineTo(100, i + 0.5); x.stroke(); }
    x.strokeStyle = 'rgba(70,110,220,0.28)';
    x.beginPath(); x.moveTo(0.5, 0); x.lineTo(0.5, 100); x.moveTo(0, 0.5); x.lineTo(100, 0.5); x.stroke();
  });
  BOARD_PAT = BOARD_G.createPattern?.(tile, 'repeat') || '#05070f';
  return BOARD_PAT;
}
function drawTiltFloor(T, t, beat, sec, chg, pulse, tk) {
  const { f, cx, C } = T, yh = T.yh, yTop = Math.max(0, yh + 3); // 水平線のすぐ下の帯は描かない(霧の色)
  if (yh > 0) { // 空
    const gr = g.createLinearGradient(0, 0, 0, yh);
    gr.addColorStop(0, TILT_SKY[0]); gr.addColorStop(0.45, TILT_SKY[1]); gr.addColorStop(0.82, TILT_SKY[2]); gr.addColorStop(1, TILT_SKY[3]);
    g.fillStyle = gr; g.fillRect(0, 0, VIEW.w, Math.min(VIEW.h, yh + 1));
    drawTints(0, 0, VIEW.w, Math.min(VIEW.h, yh), sec, chg, pulse, tk); // 番の色は空にも薄く
  }
  if (yTop >= VIEW.h) return;
  const fogC = `rgb(${TILT_FOG.join(',')})`;
  g.fillStyle = fogC; g.fillRect(0, Math.max(0, yh), VIEW.w, VIEW.h - Math.max(0, yh));
  // 板の範囲(見える床 ∩ フィールド ± TILT_M)と細かさ
  const Yn = tcRowY(T, VIEW.h), Yf = tcRowY(T, yTop);
  const by0 = Math.max(Yf, -TILT_M), by1 = Math.min(Yn + 2, FIELD.h + TILT_M);
  const kf = f / tcDepth(T, by0), bx0 = Math.max(C.x - cx / kf, -TILT_M), bx1 = Math.min(C.x + (VIEW.w - cx) / kf, FIELD.w + TILT_M);
  if (by1 > by0 && bx1 > bx0 && Number.isFinite(by0 + by1 + bx0 + bx1)) {
    const bwF = bx1 - bx0, bhF = by1 - by0, kn = f / tcDepth(T, by1);
    const bs = Math.min(1.5, Math.max(0.35, kn * artPx()), 2048 / bwF, 2048 / bhF, Math.sqrt(TILT_PX / (bwF * bhF)));
    const bw = Math.ceil(bwF * bs), bh = Math.ceil(bhF * bs);
    if (!BOARD) { BOARD = document.createElement('canvas'); BOARD.width = BOARD.height = 0; BOARD_G = BOARD.getContext('2d'); }
    if (BOARD.width < bw || BOARD.height < bh) { BOARD.width = Math.min(2048, Math.max(BOARD.width, Math.ceil(bw / 256) * 256)); BOARD.height = Math.min(2048, Math.max(BOARD.height, Math.ceil(bh / 256) * 256)); BOARD_PAT = null; }
    const bg = BOARD_G;
    bg.setTransform(bs, 0, 0, bs, -bx0 * bs, -by0 * bs); bg.globalAlpha = 1; bg.globalCompositeOperation = 'source-over';
    bg.fillStyle = boardPattern(); bg.fillRect(bx0, by0, bwF, bhF);
    const g0 = g, vs = viewScale; g = bg; viewScale = vs * kn; // 板の中の minPx は近い所(窓の下の端)の倍率で(今は板の中で minPx を使う物は無い。レビュー V005 の 3)
    try { // 床の板:下地・格子・番の色・予兆・着弾・足元の輪(今の描き方の関数をそのまま)
      drawFloorBase(sec, pulse, tk);
      drawTints(bx0, by0, bwF, bhF, sec, chg, pulse, tk);
      drawFloorSpots(t, pulse);
      drawTeleFloor(beat, pulse);
      drawPlayer(t, pulse, chg, 'floor');
    } finally { g = g0; viewScale = vs; }
    // 窓の下から上へ、横の帯ごとに写す。帯の中で奥行きが TILT_STRIP_ERR より変わらない細さ(1〜8 px)。継ぎ目が出ないよう 1 px 重ねる
    let y1 = VIEW.h, n = 0;
    while (y1 > yTop && n++ < 800) {
      const Y1 = tcRowY(T, y1), dep1 = tcDepth(T, Y1), kyv = f * T.h / (dep1 * dep1);
      const hs = Math.min(8, Math.max(1, TILT_STRIP_ERR * dep1 / Math.max(T.cs, 1e-6) * kyv));
      const y0 = Math.max(yTop, y1 - hs), Y0 = tcRowY(T, y0), Ya = Math.max(Y0, by0), Yb = Math.min(Y1, by1);
      if (Yb > Ya) {
        const ya = tcProj(T, C.x, Ya).y, yb = tcProj(T, C.x, Yb).y, kx = f / tcDepth(T, (Ya + Yb) / 2);
        const Xl = Math.max(bx0, C.x - cx / kx), Xr = Math.min(bx1, C.x + (VIEW.w - cx) / kx);
        if (Xr > Xl) g.drawImage(BOARD, (Xl - bx0) * bs, (Ya - by0) * bs, (Xr - Xl) * bs, (Yb - Ya) * bs, cx + kx * (Xl - C.x), ya - 0.5, kx * (Xr - Xl), yb - ya + 1);
      }
      if (Y0 <= by0) break;
      y1 = y0;
    }
    S.tiltStrips = n; // 確かめ用(帯の数)
  }
  // 霧:フィールドの上の端の先から水平線へ濃く(フィールドの中は薄くしない。遠い予兆を隠さない)
  if (T.cs > 1e-4) {
    const fogA = Math.max(tcDepth(T, -20), T.Dp * 1.3), fogB = Math.max(tcDepth(T, -TILT_M), fogA * 1.3);
    const yAt = (D) => tcProj(T, C.x, C.y + (T.h * T.sn - D) / T.cs).y;
    const yA = Math.min(VIEW.h, yAt(fogA)), yB = Math.max(yh, yAt(fogB)), top = Math.max(0, yh);
    if (yA > top && yA > yB) {
      const gr = g.createLinearGradient(0, yB, 0, yA);
      for (let i = 0; i <= 4; i++) { const u = i / 4; gr.addColorStop(u, `rgba(${TILT_FOG.join(',')},${(1 - u) * (1 - u)})`); }
      g.fillStyle = gr; g.fillRect(0, top, VIEW.w, yA - top);
    }
  }
  if (yh > 0 && yh < VIEW.h) { g.save(); g.globalCompositeOperation = LIGHT_OP; g.fillStyle = 'rgba(255,90,200,0.45)'; g.fillRect(0, yh - 1, VIEW.w, 2); g.restore(); } // 水平線の光の線
}
// ダメージの数字(寝たカメラ):出る所を写して、窓の座標で端に寄せる。ボスが外の時はボスの向きの端(D247)
function drawPopupsTilt(T, t, bossIn) {
  const vs = viewScale, r = { tc: T };
  let anc = null;
  if (!bossIn && S.popups.some((q) => q.boss)) { const b = toScreen(BOSS_POS.x, BOSS_POS.y, r); anc = edgePoint((b.x - VIEW.w / 2) || 0.001, b.y - VIEW.h / 2, 24 + 14 + 56); }
  const top = MOBILE.on && MOBILE.portrait ? Math.max(30, (PORTRAIT.topInset + 60) / MOBILE.s) : 30;
  for (const q of S.popups) {
    const k = Math.max(0, (t - q.at) / 0.8);
    let x, y, sc;
    if (q.boss && anc) { sc = T.zoom; x = anc.x + (q.x - BOSS_POS.x) * 0.6 * sc; y = anc.y + (q.y - (BOSS_POS.y - 50)) * 0.6 * sc - k * 34 * sc; }
    else {
      const p = q.boss ? toScreenStand(q.x, q.y, BOSS_POS.x, BOSS_POS.y, r) : toScreenStand(q.x, q.y, S.player.x, S.player.y, r); // 数字は立て札の上(ボスはボスの、ほかは自キャラの足元から。レビュー V005 の 5)
      if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) continue;
      sc = Math.max(p.k || 0, T.zoom * 0.8); x = p.x; y = p.y - k * 34 * sc;
    }
    x = Math.max(45, Math.min(VIEW.w - 45, x)); y = Math.max(top, Math.min(VIEW.h - 30, y));
    g.save(); g.translate(x, y); g.scale(sc, sc); viewScale = vs * sc;
    g.globalAlpha = 1 - k;
    neonText(q.text, 0, 0, q.color, q.size + 8 * Math.max(0, 1 - k * 5));
    g.restore(); viewScale = vs;
  }
}
function drawArena() {
  const t = S.t < (S.fieldHoldUntil ?? -Infinity) ? S.fieldHoldT : S.t, beat = beatAt(t), pulse = beatPulse(t); // ヒットストップの間はフィールドの時刻を止める(D224)
  const sec = inSection(t), chg = inCharge(t);
  breakFxTick();
  const [sx, sy] = fx.shakeOffset(), [zx, zy] = zoneShakeOffset(t, Math.max(0, t - (S.zoneShakeT ?? t))); S.zoneShakeT = t; // 区域の揺れ(D218)
  const [kx, ky] = breakKickOffset(); // 撃破の向き付きの揺れ(3.5)
  g.save();
  g.translate(ARENA.x + sx + zx + kx, ARENA.y + sy + zy + ky);
  g.beginPath(); g.rect(0, 0, VIEW.w, VIEW.h); g.clip();
  g.fillStyle = '#03040a'; g.fillRect(0, 0, VIEW.w, VIEW.h);

  // 床(カメラの中)
  const vs0 = viewScale;
  if (S.tiltD > 0 && cameraOn()) S.tc = makeTiltAim(S.tiltD); // 描くたびに今の窓で作り直す(一時停止の間に縦横を替えた時に古い写しで描かない。V005-debug の A)
  const TC = S.tc && cameraOn() ? S.tc : null; TILT = TC; // 寝たカメラ(版 0.0.5)。null なら今の描き方のまま
  const tk = updateTurnK(t);
  if (TC) drawTiltFloor(TC, t, beat, sec, chg, pulse, tk); // 床・予兆・着弾・足元の輪を板に描いて遠近で写す、空と霧(設計書 1.2・1.4)
  else {
  g.save(); camApply();
  drawFloorBase(sec, pulse, tk);
  g.restore(); viewScale = vs0;
  drawTints(0, 0, VIEW.w, VIEW.h, sec, chg, pulse, tk);
  }

  g.save(); if (!TC) { camApply(); TEXT_SY = camSy(); } // ここから下はフィールドの座標(カメラの中)。寝たカメラでは立て札ごとに standAt
  if (!TC) { drawFloorSpots(t, pulse); drawTeleFloor(beat, pulse); }

  // 描く順(ui 5):予兆の塗り → 予兆の縁と数字 → タンク・ボス → プレイヤー(一番上)→ 判定の文字
  drawLabels();
  // こちらの番はボスを少し暗く、のけぞり気味に揺らす(殴られている側)
  standAt(BOSS_POS.x, BOSS_POS.y, () => { const pk = Math.max(0, S.turnK || 0); g.save(); if (pk > 0) { g.globalAlpha = 1 - 0.25 * pk; g.translate(Math.sin(t * 9) * 3 * pk, -3 * pk); }
    // 区域の押し:ボスが白く光り、押す向き(プレイヤー → ボス)へ 6 px のけぞってすぐ戻る(D224。酔い対策で半分)
    const lk = Math.max(0, 1 - (S.t - (S.rushHitAt ?? -9)) / 0.12);
    const df = bossDeform(t); // ② つぶれ・弾かれ・傾き(絵だけ。BOSS_POS・予兆の元・当たりは動かさない)
    if (lk > 0) { const dx = BOSS_POS.x - S.player.x, dy = BOSS_POS.y - S.player.y, dl = Math.hypot(dx, dy) || 1, amt = 6 * lk * (calmFx() ? 0.5 : 1); if (amt >= Math.hypot(df.kx, df.ky)) { df.kx = dx / dl * amt; df.ky = dy / dl * amt; } } // 区域の 6 px と重ねない(大きい方)
    g.translate(df.kx, df.ky);
    if (df.rot || df.s) { g.translate(BOSS_POS.x, BOSS_POS.y); g.rotate(df.rot); g.scale(1 + df.s, 1 - df.s); g.translate(-BOSS_POS.x, -BOSS_POS.y); }
    S.bossDev = devPt(BOSS_POS.x, BOSS_POS.y - 20); // 吸い込みの出る所(3.3)
    drawBoss(t, beat, pulse);
    if (lk > 0) glow(g, BOSS_POS.x, BOSS_POS.y, BOSS_R * 2.6 * bossGlowK(), 'rgba(255,255,255,0.95)', 0.8 * lk);
    g.restore(); });
  { const ta = TC ? tankFadeA(TC) : 1; standAt(TANK_POS.x, TANK_POS.y, () => { if (ta < 1) { g.save(); g.globalAlpha *= ta; drawTank(t, pulse); g.restore(); } else drawTank(t, pulse); }); } // 寝た写しでボスの手前に重なる時は薄く(V006-6 の答え)
  fx.drawWorld(g, TC ? (x, y) => tcProj(TC, x, y) : null);
  if (TC) standAt(S.player.x, S.player.y, () => drawPlayer(t, pulse, chg, 'stand')); // 足元の輪などは床の板に描いた
  else drawPlayer(t, pulse, chg);

  // 判定の文字(ui 3):ACCENT・JUST は倍率の横(drawHud)。プレイヤーの所は足元の小さな文字(刻みの段階・OFF)とリングの光だけ
  const p = S.player;
  if (S.foot && t - S.foot.at < 0.25 && t >= S.foot.at - 0.05) standAt(p.x, p.y, () => {
    const k = Math.max(0, (t - S.foot.at) / 0.25);
    g.globalAlpha = 0.55 * (1 - k);
    smallText(S.foot.text, p.x, p.y + 36, S.foot.color, minPx(10, 10), 'center', 'bold');
    if (S.foot.fs) smallText(S.foot.fs, p.x, p.y + 47, S.foot.fs === 'FAST' ? '#8fd8ff' : '#ffb8a0', 8, 'center', 'bold');
    g.globalAlpha = 1;
  });
  // ダメージの数字
  // いつも見える範囲の中に出す。ボスが外の時は、ボスの向きの端(ピンクの三角の内側の横)に寄せる(D247)
  S.popups = S.popups.filter((q) => t - q.at < 0.8);
  const pv = camView(), prc = camR(), pz = prc.zx;
  const bossIn = bossInView(pv); S.bossOutNow = !bossIn;
  if (TC) drawPopupsTilt(TC, t, bossIn); else {
  let anc = null;
  if (!bossIn && S.popups.some((q) => q.boss)) {
    const dx = (BOSS_POS.x - prc.x) * prc.zx, dy = (BOSS_POS.y - prc.y) * prc.zy, e = edgePoint(dx || 0.001, dy, 24 + 14 + 56); // 三角(縁から 38)より 56 内側
    anc = { x: prc.x + (e.x - VIEW.w / 2) / prc.zx, y: prc.y + (e.y - VIEW.h / 2) / prc.zy };
  }
  const pTop = (MOBILE.on && MOBILE.portrait ? Math.max(30, (PORTRAIT.topInset + 60) / MOBILE.s) : 30) / prc.zy, pm = 30 / pz; // 縦は上の HUD・番の帯(窓の上から 44 + 58 CSS px)より下
  for (const q of S.popups) {
    const k = Math.max(0, (t - q.at) / 0.8);
    let x = q.x, y = q.y - k * 34;
    if (q.boss && anc) { x = anc.x + (q.x - BOSS_POS.x) * 0.6; y = anc.y + (q.y - (BOSS_POS.y - 50)) * 0.6 - k * 34; }
    x = Math.max(pv.x0 + pm * 1.5, Math.min(pv.x1 - pm * 1.5, x)); y = Math.max(pv.y0 + pTop, Math.min(pv.y1 - pm, y));
    g.globalAlpha = 1 - k;
    neonText(q.text, x, y, q.color, q.size + 8 * Math.max(0, 1 - k * 5));
  }
  }
  g.globalAlpha = 1;
  g.restore(); viewScale = vs0; TEXT_SY = 1; TILT = null; // カメラの外へ
  drawBreakFrame();
  if (!deferCues) drawOffscreenCues(t, beat, pulse); // 画面の外の予兆の三角・ボスの印(camera 3・4 章)。スマホの縦は HUD の後に描く
  for (const l of screenTexts) { g.font = `bold ${l.size}px sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineWidth = 5; g.strokeStyle = 'rgba(0,0,0,0.8)'; g.strokeText(l.text, l.x, l.y); g.fillStyle = l.color; g.fillText(l.text, l.x, l.y); }
  screenTexts.length = 0;
  drawRushField(S.t, pulse, sy + zy + ky);
  // 被弾:フィールドの縁が赤く光る(0.4 秒)
  const hk = 1 - (t - S.hurtAt) / 0.25; // 被弾の赤は画面の縁(draw の最後)と枠だけ
  g.restore();

  // 枠
  // 枠:番ごと(こちらの番 = シアンの太めの縁、敵の番 = 紫の細い縁)。被弾の赤が一番上
  const tkE = turnFx() ? S.turnK || 0 : 0;
  const endK = enemyTurnEndK(t); // 番の残り:紫の縁が 4 拍かけて端からシアンに染まる(D235)
  const edge = hk > 0 ? C.danger : endK > 0 ? mixColor('#b26bff', C.ally, endK) : tkE > 0.3 ? C.ally : tkE < -0.3 ? '#b26bff' : sec ? C.boss : chg ? C.charge : '#2a3d7a';
  if (endK > 0 && hk <= 0) { // 縁の内側にシアンの帯が端から広がる(太さ 0 → 22 px)
    const wv = 22 * endK;
    g.save(); g.globalCompositeOperation = LIGHT_OP;
    for (const [x0, y0, w0, h0, gx0, gy0, gx1, gy1] of [[ARENA.x, ARENA.y, VIEW.w, wv, 0, ARENA.y, 0, ARENA.y + wv], [ARENA.x, ARENA.y + VIEW.h - wv, VIEW.w, wv, 0, ARENA.y + VIEW.h, 0, ARENA.y + VIEW.h - wv], [ARENA.x, ARENA.y, wv, VIEW.h, ARENA.x, 0, ARENA.x + wv, 0], [ARENA.x + VIEW.w - wv, ARENA.y, wv, VIEW.h, ARENA.x + VIEW.w, 0, ARENA.x + VIEW.w - wv, 0]]) {
      const gr = g.createLinearGradient(gx0, gy0, gx1, gy1); gr.addColorStop(0, `rgba(63,240,255,${0.45 * endK})`); gr.addColorStop(1, 'rgba(63,240,255,0)');
      g.fillStyle = gr; g.fillRect(x0, y0, w0, h0);
    }
    g.restore();
  }
  const ew = tkE > 0.3 ? 12 : 6, ew2 = tkE > 0.3 ? 3 : 1.5;
  rrect(ARENA.x, ARENA.y, VIEW.w, VIEW.h, 4);
  g.save(); g.globalCompositeOperation = LIGHT_OP;
  g.strokeStyle = edge; g.globalAlpha = 0.25 + 0.35 * pulse; g.lineWidth = ew; g.stroke();
  g.globalAlpha = 0.9; g.lineWidth = ew2; g.stroke();
  g.restore();
}

// 2 色を混ぜる(#rrggbb)
function mixColor(a, b, k) {
  const pa = [1, 3, 5].map((i) => parseInt(a.slice(i, i + 2), 16)), pb = [1, 3, 5].map((i) => parseInt(b.slice(i, i + 2), 16));
  return `rgb(${pa.map((v, i) => Math.round(v + (pb[i] - v) * k)).join(',')})`;
}
// 倒した後の姿(attacks.json の boss.breakLook、D175)。表に無い値は broken
const BREAK_LOOKS = ['broken', 'rage', 'shadow'];
function breakLook() { const v = BREAK_Q || bossDef?.breakLook || 'broken'; return BREAK_LOOKS.includes(v) ? v : 'broken'; }
// N-35(0.0.8):やられの段。0 = 1/2 より上、1 = 1/2 以下、2 = 1/4 以下、3 = 倒れた後
function wreckStage() { if (!S) return 0; if (S.broken) return 3; const f = S.boss.maxHp > 0 ? S.boss.hp / S.boss.maxHp : 1; return f <= 0.25 + EPS ? 2 : f <= 0.5 + EPS ? 1 : 0; }
// 割れた形の下慣らし:HP が 1/2 を切って初めて描くと、ブラウザがその道を速くするまで描く時間が延びる(V008-8 で測った:PC の 1/2 の段 中央 1.1 → 1.9 ms)。
//  タイトルの間に、画面に出さない小さな板へ 1 フレーム 4 枚ずつ、合わせて 1200 枚まで描いておく
let warmN = 0, warmG = null, warmBoss = null;
function warmWreck() {
  if (warmN >= 1200) return;
  if (!warmG) { const c = document.createElement('canvas'); c.width = c.height = 120; warmG = c.getContext('2d'); warmBoss = createBoss({ r: BOSS_R }); }
  for (let i = 0; i < 4; i++, warmN++) { // 満も入れて 4 段。値の並びは bossArtState と同じにする(違うと本番で最適化がやり直しになる)
    const st = warmN % 4, k = (warmN % 60) / 60;
    warmBoss.draw(warmG, { x: 60.5, y: 70.5, r: BOSS_R, t: warmN / 60, beat: warmN / 26, pulse: 1 - k, face: 1.6, look: st === 3 ? 'broken' : 'alive', windup: st === 3 ? 0 : k, big: 0, fire: k > 0.8 ? k : 0, hit: k > 0.9 ? k : 0, enemyTurn: k < 0.5, calm: false, heightK: 1.1, pxScale: 1.5, ...wreckValues(st) });
  }
  if (warmN >= 1200) warmG = warmBoss = null;
}
function wreckArt() { return wreckValues(wreckStage()); }
function wreckValues(st) {
  return { wreck: Math.min(2, st), rust: [0, 0.35, 0.6, 0.55][st], drip: [0, 1.1, 0.5, 0.5][st], glowK: [1, 0.75, 0.5, 1][st] };
}
// オイルのしずく(ボスの絵の座標。z = 高さ)と床のしみ。粒は下へ落ちるだけで光らない。揺れを減らす設定では間を倍に・落ちる速さを半分に
function oilTick(t, drip) {
  const O = (S.oil ??= { drops: [], stains: [], next: t, last: t });
  const dt = Math.max(0, Math.min(0.1, t - O.last)); O.last = t;
  const calm = calmFx(), gv = (calm ? 0.5 : 1) * 3.2 * BOSS_R;
  if (drip > 0 && t >= O.next) {
    const az = 0.7 + Math.random() * 1.8, rho = 0.25 + Math.random() * 0.15;
    O.drops.push({ dx: Math.cos(az) * rho * BOSS_R, dy: Math.sin(az) * rho * BOSS_R * 0.9, z: (0.3 + Math.random() * 0.2) * BOSS_R, v: 0 });
    O.next = t + drip * (calm ? 2 : 1) * (0.8 + Math.random() * 0.4);
  }
  for (const d of O.drops) { d.v += gv * dt; d.z -= d.v * dt; if (d.z <= 0) { d.done = true; O.stains.push({ dx: d.dx, dy: d.dy, r: 2.2 + Math.random() * 2 }); } }
  O.drops = O.drops.filter((d) => !d.done); if (O.stains.length > 16) O.stains.splice(0, O.stains.length - 16);
}
function drawOil(layer) {
  const O = S.oil; if (!O) return;
  const b = BOSS_POS, hk = charHK();
  g.save(); scaleAt(b.x, b.y, bossK());
  if (layer === 'floor') { g.fillStyle = 'rgba(28,14,8,0.6)'; for (const s of O.stains) { g.beginPath(); g.ellipse(b.x + s.dx, b.y + s.dy, s.r * 1.6, s.r * 0.7, 0, 0, Math.PI * 2); g.fill(); } }
  else { for (const d of O.drops) { const x = b.x + d.dx, y = b.y + d.dy - d.z * hk; g.fillStyle = 'rgb(40,20,10)'; g.beginPath(); g.ellipse(x, y, 1.6, 2.4, 0, 0, Math.PI * 2); g.fill(); g.fillStyle = 'rgba(120,70,40,0.7)'; g.beginPath(); g.arc(x - 0.5, y - 0.8, 0.6, 0, Math.PI * 2); g.fill(); } }
  g.restore();
}
// ボスの部品へ渡す値(設計書 2.2 の表)
function bossArtState(look, t, beat, pulse) {
  const b = BOSS_POS, p = S.player;
  let windup = 0, big = 0, fire = 0;
  for (const a of S.attacks) {
    if (!a.geo) continue;
    if (a.done) { if (a.flash > 0) fire = Math.max(fire, a.flash / 0.3); continue; }
    if (t < a.teleTime) continue;
    const d = a.impactBeat - beat;
    windup = Math.max(windup, Math.min(1, Math.max(0, 1 - d)));
    if (a.def.shape === 'tankshadow') big = Math.max(big, Math.min(1, Math.max(0, 1 - d / a.def.telegraph)));
  }
  return { x: b.x, y: b.y, r: BOSS_R, t, beat, pulse, face: Math.atan2(p.y - b.y, p.x - b.x), look, windup, big, fire: Math.min(1, fire),
    hit: Math.min(1, Math.max(0, S.boss.shake / 0.15)), enemyTurn: enemyTurnAt(t), calm: calmFx(), heightK: charHK(), pxScale: artPx(), ...wreckArt() };
}
// 光(glow)の半径は絵ほど大きくしない(周りの予兆を隠さない、1.1)
const bossGlowK = () => 1 + (bossK() - 1) * 0.5;
// 予兆の形の範囲がボスの絵と重なる間は、ボスを 0.7 で描く(数字と縁を隠さない、1.1)。全体を覆う大技・安全地帯は除く
function bossUnderTele(t) {
  const bb = bossArtBox();
  return S.attacks.some((a) => a.geo && !a.done && t >= a.teleTime && a.def.shape !== 'tankshadow' && a.def.shape !== 'safezone' && boxHit(shapeBox(a), bb));
}
// ボスの絵(足元を中心に k 倍)。art(look) で部品を描く
function drawBossArt(look, t, beat, pulse) {
  const b = BOSS_POS;
  g.save(); scaleAt(b.x, b.y, bossK());
  bossArt.draw(g, bossArtState(look, t, beat, pulse));
  g.restore();
}
function drawBossBroken(look, t, beat, pulse) {
  const b = BOSS_POS, gk = bossGlowK();
  if (look === 'rage') glow(g, b.x, b.y, BOSS_R * 3.8 * gk, 'rgba(255,0,170,0.85)', 0.5 + 0.5 * pulse);
  else if (look === 'broken') glow(g, b.x, b.y, BOSS_R * 2.6 * gk, 'rgba(120,100,150,0.6)', 0.15 + 0.15 * pulse);
  drawBossArt(look, t, beat, pulse);
}
function drawBoss(t, beat, pulse) {
  g.save(); if (bossUnderTele(t)) g.globalAlpha *= 0.7;
  oilTick(t, wreckArt().drip); drawOil('floor'); // N-35(0.0.8)
  if (S.broken) { if (!drawBossBreaking(t, beat, pulse)) drawBossBroken(breakLook(), t, beat, pulse); }
  else {
    const b = BOSS_POS;
    glow(g, b.x, b.y, BOSS_R * 3.2 * bossGlowK(), 'rgba(255,61,242,0.7)', (0.35 + 0.35 * pulse) * wreckArt().glowK); // N-35:やられの段で光を弱める
    drawBossArt('alive', t, beat, pulse);
  }
  drawOil('drops');
  g.restore();
}

// 寝た写しで、手前のタンクがボスの絵に重なる分だけ薄くする(0.45 まで)。狙う段でボスが窓の真ん中に来ると、
//  ボスと同じ x に立つタンクがいつも手前に重なるため(V006-6 の答え「少しずらすか見る」。カメラをずらすだけでは
//  ボスが真ん中から大きく外れるまで離れないので、薄くする形にした)。重なりは続いた値なので、ちらつかない
function tankFadeA(T) {
  const qb = tcProj(T, BOSS_POS.x, BOSS_POS.y), qt = tcProj(T, TANK_POS.x, TANK_POS.y);
  if (!qb.ok || !qt.ok) return 1;
  const hk = 1 + TILT_HK * T.d, bk = BOSS_R * bossK() * qb.k; // タンクの箱の背:平たい絵は伸びないので絵の背 + 足元の下の 6(レビュー V007 の指摘 4)。積み上げの絵は前のとおり 50 × hk
  const b = { x0: qb.x - bk, x1: qb.x + bk, y0: qb.y - 1.6 * bk * hk, y1: qb.y + 0.9 * bk };
  const ti = tankArt.info || {}, tw = 22 * qt.k, th = (ti.stretch === false && Number.isFinite(ti.height) ? ti.height + 6 : 50 * hk) * qt.k, tb = { x0: qt.x - tw, x1: qt.x + tw, y0: qt.y - th, y1: qt.y };
  const ov = Math.max(0, Math.min(b.x1, tb.x1) - Math.max(b.x0, tb.x0)) * Math.max(0, Math.min(b.y1, tb.y1) - Math.max(b.y0, tb.y0));
  const fr = ov / ((tb.x1 - tb.x0) * (tb.y1 - tb.y0) || 1);
  return 1 - 0.55 * Math.min(1, fr * 1.5) * Math.min(1, T.d * 2) * Math.min(1, (T.aim || 0) * 2); // 狙う量で効かせる(?aim=0・寝る段だけの間は 0.0.5 と同じ濃さ。レビュー V006-9 の指摘 1)
}
function drawTank(t, pulse) {
  const tp = TANK_POS;
  const faceBoss = Math.atan2(BOSS_POS.y - tp.y, BOSS_POS.x - tp.x);
  glow(g, tp.x, tp.y, 46, 'rgba(74,163,255,0.8)', 0.3 + 0.2 * pulse);
  // 構え:大技 tankshadow の予兆が出ている間か、貯めフェーズ中に 1(0.2 秒で寄せる)
  const want = inCharge(t) || S.attacks.some((a) => a.geo && !a.done && t >= a.teleTime && a.def.shape === 'tankshadow') ? 1 : 0;
  const dt = tankGuardT === null ? 0 : Math.min(0.1, Math.max(0, t - tankGuardT)); tankGuardT = t;
  tankGuard += Math.max(-dt / 0.2, Math.min(dt / 0.2, want - tankGuard));
  tankArt.draw(g, { x: tp.x, y: tp.y, face: faceBoss + Math.PI / 2, t, beat: beatAt(t), pulse, moving: false, atk: 99, atkDir: faceBoss,
    blink: false, guard: tankGuard, alpha: 1, heightK: charHK(), pxScale: artPx(), standSy: TEXT_SY }); // 床の縦の縮みの戻し(レビュー V007 の指摘 2)
}

// アクセント禁止の間か(ノーツ外の直後 accentLockMs)
const accentLocked = (t) => CONFIG.accentLockMs > 0 && t - S.lastOffAt >= 0 && t - S.lastOffAt <= CONFIG.accentLockMs / 1000;
// 倍率の段(n で 5 段:0 / 1〜3 / 4〜8 / 9〜15 / 16〜)
const tierOf = (n) => (n >= 16 ? 4 : n >= 9 ? 3 : n >= 4 ? 2 : n >= 1 ? 1 : 0);
// コンボ(ui 7、D119):レーンの的のすぐ上に `23 COMBO`。10・25・50・100 で一瞬大きく光る。
// 切れた瞬間(ノーツ外・被弾)は灰色で揺れて 0 に、切れる前の数を 1 秒小さく `23 →` と残す
const COMBO_MARKS = [10, 25, 50, 100];
const comboTier = (c) => COMBO_MARKS.filter((m) => c >= m).length; // 0〜4(足元のリングの明るさにも使う)
function drawLaneCombo(cx, cy, t, a = 1) { // a = 不透明度(ノーツが下にある間 0.4、D184)
  const prev = S.laneComboPrev ?? 0;
  if (S.combo < prev && prev > 0) { S.brokeFrom = prev; S.brokeAt = t; }
  if (S.combo > prev) { S.comboPop = 1; if (COMBO_MARKS.some((m) => prev < m && S.combo >= m)) S.comboMarkAt = t; }
  S.laneComboPrev = S.combo;
  S.comboPop = Math.max(0, (S.comboPop || 0) - 0.08);
  const brk = Math.max(0, 1 - (t - (S.brokeAt ?? -999)) / 0.4), mk = Math.max(0, 1 - (t - (S.comboMarkAt ?? -999)) / 0.5);
  const sz = minPx(26, 16) * (1 + 0.15 * S.comboPop + 0.5 * mk);
  const shake = brk > 0 ? Math.sin(t * 80) * 4 * brk : 0;
  g.save(); g.globalAlpha = a; g.translate(cx + shake, cy);
  if (mk > 0) glow(g, 0, 0, 40 * (1 + mk), GOLD_A(0.9), 0.6 * mk);
  const col = brk > 0 ? '#9aa0b0' : S.combo === 0 ? '#5a6688' : mk > 0 ? C.gold : '#ffffff';
  neonText(`${S.combo}`, 0, 0, col, sz, 'right');
  smallText('COMBO', 4, 1, brk > 0 ? '#9aa0b0' : C.sub, minPx(10, 10), 'left', 'bold');
  g.restore();
  const bf = 1 - (t - (S.brokeAt ?? -999)) / 1.0;
  if (bf > 0 && S.brokeFrom > 0) { g.globalAlpha = bf * a; smallText(`${S.brokeFrom} →`, cx - sz * 1.4 - 4, cy, '#9aa0b0', minPx(11, 11), 'right', 'bold'); g.globalAlpha = 1; }
}
// ノーツ(刻みノートかアクセント位置)の時刻をちょうど過ぎた直後か。1 → 0(0.15 秒)。的とリングを光らせる
function noteFlash(t) {
  let best = Infinity;
  const n = nearestTap(t); if (n && n.d >= 0) best = n.d;
  for (const b of S.bonusNotes) { const d = t - b.time; if (d < 0) break; if (d < best) best = d; }
  for (const g2 of S.greenNotes || []) { const d = t - g2.time; if (d >= 0 && d < best) best = d; }
  return best < 0.15 ? 1 - best / 0.15 : 0;
}
const laneHintText = () => (input.source === 'touch' ? '棒が真ん中の枠に重なったら押す' : '棒が真ん中の枠に重なったら Z'); // D178
// 遊び方の字(的の右)。右の縁(ストックの ×N があればその左)を超える時だけ 2 行に折る(N-27、版 0.0.6。字は 12 px の下限のまま縮めない)
function drawLaneHint(L, hitX, zoneNow) {
  const text = laneHintText(), size = minPx(12, 12), x = hitX + 22;
  g.font = `bold ${size}px sans-serif`;
  let right = L.x + L.w - 8;
  if (stockOn() && !zoneNow) { g.font = `bold ${minPx(16, 12) * 1.25}px sans-serif`; right = L.x + L.w - 10 - g.measureText(`×${Math.min(999, S.stock)}`).width - 8; g.font = `bold ${size}px sans-serif`; }
  if (x + g.measureText(text).width <= right) { smallText(text, x, L.y + 10, C.text, size, 'left', 'bold'); return; }
  // 折る所:入る一番長い前の部分。「に」「ら」の後ろで折れれば、そこを先に使う
  let cut = 1;
  for (let i = 1; i < text.length; i++) if (x + g.measureText(text.slice(0, i)).width <= right) cut = i;
  const soft = Math.max(text.lastIndexOf('に', cut - 1), text.lastIndexOf('ら', cut - 1));
  if (soft >= 2) cut = soft + 1;
  smallText(text.slice(0, cut), x, L.y + 10, C.text, size, 'left', 'bold');
  smallText(text.slice(cut).trim(), x, L.y + 10 + size + 3, C.text, size, 'left', 'bold');
}
// 予兆の塗り(出ていて、まだ着弾していない)が自機の場所に重なっているか
function telegraphOverPlayer(t) {
  const p = S.player;
  return S.attacks.some((a) => a.geo && !a.done && t >= a.teleTime && hitTest(a, p.x, p.y));
}
// これから来るノーツを近い順に(刻みノートとアクセント位置。使っていない物)。within 秒先まで、max 個
function upcomingNotes(t, within, max) {
  const out = [];
  const a = S.tapNotes; let lo = 0, hi = a.length;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (a[mid].time < t) lo = mid + 1; else hi = mid; }
  for (let i = lo; i < a.length && a[i].time - t <= within; i++) if (!a[i].used) out.push({ time: a[i].time, accent: false, counter: !!a[i].counter });
  for (const b of S.bonusNotes) { if (b.time < t) continue; if (b.time - t > within) break; if (!b.used) out.push({ time: b.time, accent: true }); }
  out.sort((x, y) => x.time - y.time);
  return out.slice(0, max);
}
// 次のアクセント位置(使っていない、これから来る物)
function nextAccent(t) {
  for (const b of S.bonusNotes) {
    if (b.time < t - 0.05) continue;
    if (b.time > t + 3) return null;
    if (!b.used) return b;
  }
  return null;
}

// ---------- キャラクターの周りのタイミング表示(ui 3、D158)----------
// どの案も:シアンとレモン色だけ、塗りの範囲は使わない、外から来る動きをしない、細い線(2〜3 px)に紺の縁取り。予兆が重なる時は 1.3 倍明るく(D143)
const NAVY = '#0a1438';
function cueStroke(path, color, width, alpha) {
  g.save(); g.globalCompositeOperation = 'source-over'; g.lineCap = 'round';
  g.globalAlpha = Math.min(1, alpha); g.strokeStyle = NAVY; g.lineWidth = width + 3; path(); g.stroke();
  g.strokeStyle = color; g.lineWidth = width; path(); g.stroke();
  g.restore();
}
// 今の小節 { start, len }(拍)
function measureAt(b) {
  const ms = chart.measureStart; let i = 0;
  for (let k = 0; k < ms.length - 1; k++) if (ms[k] <= b + 1e-6) i = k;
  return { start: ms[i], len: (ms[i + 1] ?? ms[i] + 4) - ms[i] };
}
// これから来るノーツ(刻み・アクセント)。from〜to 秒、使っていない物
function notesBetween(t0, t1) {
  const out = [];
  for (const n of S.tapNotes) if (!n.used && n.time > t0 && n.time <= t1) out.push({ time: n.time, beat: n.beat, accent: false, counter: !!n.counter, hold: n.hold });
  for (const b of S.bonusNotes) if (!b.used && b.time > t0 && b.time <= t1) out.push({ time: b.time, beat: b.beat, accent: true });
  return out.sort((a, b) => a.time - b.time);
}
// D 弾むキャラの高さ(px):次のノーツへ向けて放物線で弾み、ノーツの時刻に着地
function cueHop(t) {
  const beatLen = 60 / chart.tempo.bpmAt(Math.max(0, t)), next = notesBetween(t - 0.001, t + beatLen * 1.01)[0];
  if (!next) return 0;
  const span = Math.min(beatLen, 0.5), k = 1 - Math.max(0, Math.min(1, (next.time - t) / span)); // 0 → 1(着地)
  return 10 * 4 * k * (1 - k);
}
function drawCue(mode, p, t, beatLen, dim, lockNow) {
  const over = telegraphOverPlayer(t), boost = over ? 1.3 : 1;
  const nf = noteFlash(t);
  if (mode === 'old') { // 前の近づく輪(D113、比べる用)
    for (const n of upcomingNotes(t, beatLen, 2)) {
      const k = Math.max(0, (n.time - t) / beatLen);
      const col = n.accent || n.counter ? (dim < 1 && n.accent ? '#6b6f5a' : C.gold) : C.ally;
      cueStroke(() => { g.beginPath(); g.arc(p.x, p.y, 24 * (1 + 0.8 * k), 0, Math.PI * 2); }, col, 3, (0.3 + 0.6 * (1 - k)) * boost);
    }
    return;
  }
  if (over) { g.save(); g.globalAlpha = 0.25; g.fillStyle = NAVY; g.beginPath(); g.arc(p.x, p.y, mode === 'a' || mode === 'e' ? 46 : 30, 0, Math.PI * 2); g.fill(); g.restore(); } // 予兆の上で読めるよう、輪の内側を薄い紺に(D143)
  if (mode === 'e') {
    // E 寄ってくる輪(D159):半径 160 から 1.5 拍で足元の輪(40)へ縮む。どのノーツも同じ速さ、4 つまで。
    // 攻撃と分けるため:シアン(アクセントはレモン色)の細い点線 2 px に紺の縁取り、塗らない、いつも自機に付いて動く、出始め 0.3 → 近いほど 1.0
    const R0 = 160, R1 = 40, lead = 1.5 * beatLen;
    cueStroke(() => { g.beginPath(); g.arc(p.x, p.y, R1, 0, Math.PI * 2); }, C.ally, 1.5, (0.35 + 0.5 * nf) * boost); // 足元の輪(押す所)。ノーツの時刻に光る
    g.save(); g.setLineDash([5, 5]);
    for (const n of notesBetween(t, t + lead).slice(0, 4)) {
      const k = Math.max(0, Math.min(1, (n.time - t) / lead)), r = R1 + (R0 - R1) * k, a = (0.3 + 0.7 * (1 - k)) * boost;
      const col = n.accent || n.counter ? (dim < 1 && n.accent ? '#6b6f5a' : C.gold) : C.ally;
      cueStroke(() => { g.beginPath(); g.arc(p.x, p.y, r, 0, Math.PI * 2); }, col, 2, a);
      if (n.counter) cueStroke(() => { g.beginPath(); g.arc(p.x, p.y, r + 6, 0, Math.PI * 2); }, col, 2, a); // カウンターは二重
    }
    g.restore();
    // 押したノーツの輪は、内側へ吸い込まれて消える(0.15 秒)
    for (const n of [...S.tapNotes, ...S.bonusNotes]) {
      if (!n.used || n.usedAt == null || t - n.usedAt > 0.15 || t < n.usedAt) continue;
      const k = (t - n.usedAt) / 0.15, col = S.bonusNotes.includes(n) || n.counter ? C.gold : C.ally;
      cueStroke(() => { g.beginPath(); g.arc(p.x, p.y, Math.max(2, R1 * (1 - k)), 0, Math.PI * 2); }, col, 2.5, (1 - k) * boost);
    }
    // 長押し:足元で止まり、離す拍まで光る
    if (S.holding && t <= S.holding.end) {
      const pk = 0.6 + 0.4 * Math.abs(Math.sin(t * 8));
      cueStroke(() => { g.beginPath(); g.arc(p.x, p.y, R1, 0, Math.PI * 2); }, C.ally, 3, pk * boost);
      const left = Math.max(0, Math.min(1, (S.holding.end - t) / Math.max(0.1, S.holding.end - S.holding.note.time)));
      cueStroke(() => { g.beginPath(); g.arc(p.x, p.y, R1 + 7, -Math.PI / 2, -Math.PI / 2 + 2 * Math.PI * left); }, C.ally, 2, 0.8 * boost); // 離すまでの残り
    }
    return;
  }
  if (mode === 'a') {
    // A 回る針:足元の輪(半径 40)を 1 小節 = 1 周の時計に。これから 1 小節ぶんのノーツを刻み目で。針が刻み目に重なった時が押す時
    const R = 40, b = beatAt(t), m = measureAt(b), ang = (bb) => { const mm = measureAt(bb); return -Math.PI / 2 + 2 * Math.PI * ((bb - mm.start) / mm.len); };
    cueStroke(() => { g.beginPath(); g.arc(p.x, p.y, R, 0, Math.PI * 2); }, C.ally, 1.5, 0.35 * boost);
    const horizon = m.len * 60 / chart.tempo.bpmAt(Math.max(0, t)); // 1 小節ぶん(秒)
    for (const n of notesBetween(t, t + horizon)) {
      const a = ang(n.beat), cx = Math.cos(a), cy = Math.sin(a);
      if (n.hold) { // 長押し:押し始めから離す拍まで輪の上の弧
        const a2 = ang(n.hold.endBeat), end = a2 <= a ? a2 + 2 * Math.PI : a2;
        cueStroke(() => { g.beginPath(); g.arc(p.x, p.y, R, a, end); }, C.ally, 3, 0.9 * boost);
      }
      const tick = (da, col, w, len) => { const c2 = Math.cos(a + da), s2 = Math.sin(a + da); cueStroke(() => { g.beginPath(); g.moveTo(p.x + c2 * (R - len), p.y + s2 * (R - len)); g.lineTo(p.x + c2 * (R + len), p.y + s2 * (R + len)); }, col, w, 0.95 * boost); };
      if (n.counter) { tick(-0.06, C.gold, 2.5, 8); tick(0.06, C.gold, 2.5, 8); } // カウンター:レモン色の二重
      else if (n.accent) tick(0, dim < 1 ? '#6b6f5a' : C.gold, 3.5, 9); // アクセント:レモン色で太く
      else tick(0, C.ally, 2, 6);
    }
    // 針(中心から輪の外まで)。ノーツの時刻に重なると光る
    const ha = -Math.PI / 2 + 2 * Math.PI * ((b - m.start) / m.len), hx = Math.cos(ha), hy = Math.sin(ha);
    cueStroke(() => { g.beginPath(); g.moveTo(p.x + hx * 14, p.y + hy * 14); g.lineTo(p.x + hx * (R + 10), p.y + hy * (R + 10)); }, nf > 0 ? '#e6fdff' : C.ally, 2.5, (0.75 + 0.25 * nf) * boost);
    return;
  }
  const next = notesBetween(t - 0.001, t + beatLen * 1.01)[0];
  if (!next) return;
  const col = next.accent || next.counter ? (dim < 1 && next.accent ? '#6b6f5a' : C.gold) : C.ally;
  if (mode === 'b') {
    // B 満ちる弧:次のノーツまでの時間で、足元の輪が時計回りに満ちる(一周で押す)
    const prev = Math.max(next.time - beatLen, [...S.tapNotes, ...S.bonusNotes].filter((n) => n.time <= t).reduce((m2, n) => Math.max(m2, n.time), -Infinity));
    const k = Math.max(0, Math.min(1, (t - prev) / Math.max(0.05, next.time - prev)));
    cueStroke(() => { g.beginPath(); g.arc(p.x, p.y, 30, 0, Math.PI * 2); }, C.ally, 1.5, 0.3 * boost);
    cueStroke(() => { g.beginPath(); g.arc(p.x, p.y, 30, -Math.PI / 2, -Math.PI / 2 + 2 * Math.PI * k); }, col, next.counter ? 3.5 : 3, (0.5 + 0.5 * k) * boost);
    return;
  }
  if (mode === 'c') {
    // C 広がる輪:中心から点線の輪が外へ広がり、足元の輪(半径 24)に届いた時が押す時
    const k = 1 - Math.max(0, Math.min(1, (next.time - t) / beatLen)); // 0 → 1
    cueStroke(() => { g.beginPath(); g.arc(p.x, p.y, 24, 0, Math.PI * 2); }, C.ally, 1.5, 0.35 * boost);
    g.save(); g.setLineDash([4, 5]);
    cueStroke(() => { g.beginPath(); g.arc(p.x, p.y, Math.max(2, 24 * k), 0, Math.PI * 2); }, col, next.counter ? 3 : 2, (0.4 + 0.6 * k) * boost);
    g.restore();
    return;
  }
  if (mode === 'd') {
    // D 弾むキャラ:拍に合わせて弾み、着地の瞬間が押す時。影(輪郭だけ)は着地が近いほど小さく濃い
    const hop = cueHop(t), k = hop / 10;
    cueStroke(() => { g.beginPath(); g.ellipse(p.x, p.y + 20, 14 + 8 * k, 5 + 2 * k, 0, 0, Math.PI * 2); }, col, 2, (0.9 - 0.5 * k) * boost);
  }
}

// part:'all' = 今のまま全部、'floor' = 床に描く物(足元の輪・合図・貯めの輪)、'stand' = 立つ物(! ・光・絵)。寝たカメラ(版 0.0.5)で分けて描く
function drawPlayer(t, pulse, locked, part = 'all') {
  const p = S.player, r = CONFIG.playerRadius, fl = part !== 'stand', st = part !== 'floor';
  // 足元の拍リング:4 分で光る。アクセント位置の 1 拍前からレモン色の輪が縮んで、重なった時がアクセント
  if (fl) {
    const b = beatAt(t), qp = Math.exp(-(b - Math.floor(b)) * 6);
    const lockNow = accentLocked(t), dim = lockNow ? 0.6 : 1; // アクセント禁止の間はリングを灰色にはっきり(ui 3、N7)
    g.save();
    if (lockNow) { g.strokeStyle = '#8a90a3'; g.globalAlpha = 0.85; g.lineWidth = 2.5; g.beginPath(); g.arc(p.x, p.y, 24, 0, Math.PI * 2); g.stroke(); }
    g.globalCompositeOperation = LIGHT_OP;
    const ct = comboTier(S.combo); // コンボの段ごとにリングを明るく(D119)
    if (!lockNow) { g.strokeStyle = C.ally; g.globalAlpha = Math.min(1, 0.12 + 0.08 * ct + (0.45 + 0.08 * ct) * qp); g.lineWidth = 1.5 + 1.5 * qp + 0.4 * ct; g.beginPath(); g.arc(p.x, p.y, 24, 0, Math.PI * 2); g.stroke(); }
    // アクセントを取った瞬間はリングがレモン色に強く光る(N1)
    const af = Math.max(0, 1 - (t - (S.accentFlashAt ?? -999)) / 0.3);
    if (af > 0) { g.strokeStyle = C.gold; g.globalAlpha = af; g.lineWidth = 5; g.beginPath(); g.arc(p.x, p.y, 24 + 6 * (1 - af), 0, Math.PI * 2); g.stroke(); }
    const beatLen = 60 / chart.tempo.bpmAt(Math.max(0, t));
    const mode = cueMode();
    if (mode !== 'off' && !enemyTurnAt(t)) drawCue(mode, p, t, beatLen, dim, lockNow); // 敵の番は出さない(拍のリングは残す、D230)
    // 倍率の段が上がった瞬間は強く光る(ui 7)
    const up = Math.max(0, 1 - (t - S.tierUpAt) / 0.4);
    if (up > 0) { g.strokeStyle = C.gold; g.globalAlpha = up; g.lineWidth = 4; g.beginPath(); g.arc(p.x, p.y, 24 + 14 * (1 - up), 0, Math.PI * 2); g.stroke(); }
    g.restore();
  }
  if (st) {
    const bl = 60 / chart.tempo.bpmAt(Math.max(0, t));
    const cn = (S.counterNotes || []).find((n) => !n.used && n.time - t <= bl && n.time - t > -0.1);
    if (cn) {
      const k = Math.max(0, Math.min(1, 1 - (cn.time - t) / bl));
      g.save(); g.font = `bold ${22 + 6 * k}px sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
      if (TEXT_SY !== 1) scaleAt(p.x, p.y + 44, 1, 1 / TEXT_SY);
      g.lineWidth = 5; g.strokeStyle = 'rgba(0,0,0,0.85)'; g.strokeText('!', p.x, p.y + 44); g.fillStyle = C.ally; g.fillText('!', p.x, p.y + 44); g.restore();
    }
  }
  const hurtK = Math.max(0, 1 - (t - S.lastHurt) / CONFIG.invulnTime);
  const blink = hurtK > 0 && Math.floor(t * 20) % 2 === 0;
  const hop = cueMode() === 'd' ? cueHop(t) : 0; // D 弾むキャラ:絵だけ上下(当たりの位置は動かさない)
  if (st) {
  if (hop) g.save(), g.translate(0, -hop);
  glow(g, p.x, p.y, 38, blink ? 'rgba(255,64,96,0.9)' : 'rgba(63,240,255,0.8)', 0.35 + 0.25 * pulse);
  g.save(); scaleAt(p.x, p.y, CONFIG.meScale || 1); // 自キャラの絵だけ大きく(N-13、1.2)。当たり・拍リングは今の大きさ
  playerArt.draw(g, { x: p.x, y: p.y, face: p.face || 0, t, beat: beatAt(t), pulse, moving: !!p.moving, atk: Math.max(0, t - S.allyAtkAt),
    atkDir: Math.atan2(BOSS_POS.y - p.y, BOSS_POS.x - p.x), blink, guard: 0, alpha: 1, heightK: charHK() * meStretch(t), pxScale: artPx(),
    pop: meStretch(t), standSy: TEXT_SY }); // 平たい絵(heightK を使わない)へ:離した時の伸び・床の縦の縮みの戻し(レビュー V007 の指摘 1・2)
  g.restore();
  if (hop) g.restore();
  }
  if (!fl) return;
  if (locked) {
    g.save(); g.translate(p.x, p.y); g.rotate(t * 2);
    g.setLineDash([6, 6]); g.strokeStyle = C.charge; g.lineWidth = 3;
    g.beginPath(); g.arc(0, 0, r + 9, 0, Math.PI * 2); g.stroke();
    g.restore();
  }
  if (S.charging || S.abilWait) { // 早押しの待ちの間も同じ見た目
    const c = S.charging || S.abilWait, k = Math.min(1, (t - (c.seen ?? c.start)) / 1.0);
    // 被弾しても貯めは続く。輪を一瞬揺らして「まだ貯まっている」と見せる
    const sh = Math.max(0, 1 - (t - c.shakeAt) / 0.3);
    const ox = sh ? (Math.random() - 0.5) * 10 * sh : 0, oy = sh ? (Math.random() - 0.5) * 10 * sh : 0;
    const cx = p.x + ox, cy = p.y + oy;
    glow(g, cx, cy, 30 + 30 * k, PINK_A(0.9), 0.3 + 0.4 * k);
    g.strokeStyle = C.pink; g.lineWidth = 3; g.lineCap = 'round';
    g.beginPath(); g.arc(cx, cy, 32, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * k); g.stroke();
    if (c.kind === 'phase') {
      // フェーズの貯めは輪が二重
      g.save(); g.translate(cx, cy); g.rotate(-t * 3);
      g.globalAlpha = 0.6 + 0.4 * pulse; g.setLineDash([10, 6]); g.lineWidth = 2;
      g.beginPath(); g.arc(0, 0, 40, 0, Math.PI * 2); g.stroke();
      g.restore();
    }
    // 吸い込まれる粒
    if (Math.random() < 0.5 && fx.parts.length < 500) {
      const a = Math.random() * Math.PI * 2;
      fx.parts.push({ x: p.x + Math.cos(a) * 44, y: p.y + Math.sin(a) * 44, vx: -Math.cos(a) * 100, vy: -Math.sin(a) * 100, life: 0.4, max: 0.4, size: 4, color: C.pink, drag: 1 });
    }
  }
}

function drawTelegraph(a, prog, remain, pulse) {
  const G = a.geo, d = a.def;
  const last = remain < 1; // 最後の1拍は点滅を速く
  const blink = last ? 0.5 + 0.5 * Math.sin(S.t * 40) : pulse;
  if (G.shape === 'tankshadow') {
    g.fillStyle = `rgba(255,70,20,${0.06 + 0.14 * prog + 0.06 * blink})`; g.fillRect(0, 0, FIELD.w, FIELD.h);
    g.save(); g.translate(G.tx, G.ty); g.rotate(G.ang);
    g.fillStyle = `rgba(63,240,255,${0.16 + 0.1 * pulse})`; g.fillRect(0, -d.width / 2, d.length, d.width);
    g.globalCompositeOperation = LIGHT_OP;
    g.strokeStyle = C.ally; g.lineWidth = 6; g.globalAlpha = 0.3; g.strokeRect(0, -d.width / 2, d.length, d.width);
    g.globalAlpha = 1; g.lineWidth = 2; g.strokeRect(0, -d.width / 2, d.length, d.width);
    // 安全地帯へ流れる矢印
    g.fillStyle = 'rgba(63,240,255,0.5)';
    for (let k = 0; k < 3; k++) {
      const x = ((S.t * 120 + k * 70) % d.length + d.length) % d.length;
      g.beginPath(); g.moveTo(x + 14, 0); g.lineTo(x, -12); g.lineTo(x, 12); g.closePath(); g.fill();
    }
    g.restore();
    {
      // SAFE は安全帯の外、タンクの横(帯の中には文字を置かない。ui 3)。プレイヤーから遠い側
      const nx = -Math.sin(G.ang), ny = Math.cos(G.ang), off = d.width / 2 + 34;
      const s1 = { x: G.tx + nx * off, y: G.ty + ny * off }, s2 = { x: G.tx - nx * off, y: G.ty - ny * off }, pl = S.player;
      const s = Math.hypot(pl.x - s1.x, pl.y - s1.y) > Math.hypot(pl.x - s2.x, pl.y - s2.y) ? s1 : s2;
      labels.push({ text: 'SAFE', x: s.x, y: s.y, color: C.ally, size: 16, avoid: true });
    }
    // 区間の帯の文字(上端)と重ならないよう少し下に出す
    // 予兆の文字はボスより下に描くので、ボスに隠れないよう左に寄せる
    screenTexts.push({ text: `${d.name}  あと ${Math.max(1, Math.ceil(remain))} 拍`, x: VIEW.w / 2 - (MOBILE.portrait ? 0 : 200), y: MOBILE.portrait ? 44 / MOBILE.s + 30 : 82, color: '#ffb070', size: 20 }); // 画面に固定(カメラの外)。縦は窓の真ん中、上の HUD の下
    return;
  }
  // 範囲の下地
  drawShape(a, `rgba(255,120,30,${0.08 + 0.05 * blink})`, null, 1);
  // 内側から満ちる
  drawShape(a, `rgba(255,90,30,${0.12 + 0.3 * prog})`, null, Math.max(0.02, prog));
  // 発光する縁。太さはダメージで 3 段(20 未満 2 px / 20〜39 4 px / 40〜 6 px、ui 5)
  const edgeW = d.damage >= 40 ? 6 : d.damage >= 20 ? 4 : 2;
  g.save(); g.globalCompositeOperation = LIGHT_OP;
  g.globalAlpha = 0.18 + 0.25 * blink; drawShape(a, null, C.warn, 1, edgeW + 6);
  g.globalAlpha = 0.9; drawShape(a, null, '#ffb060', 1, edgeW);
  g.restore();
  // 円:白い輪が 2 倍から縮み、縁に重なった拍で着弾
  if (G.shape === 'circle') {
    g.strokeStyle = 'rgba(255,255,255,0.85)'; g.lineWidth = 2;
    g.beginPath(); g.arc(G.x, G.y, d.radius * (1 + Math.max(0, remain) / d.telegraph), 0, Math.PI * 2); g.stroke();
  }
  // ドーナツ:安全な内側はシアンの縁で示し、白い輪は中心から広がって内径に重なった拍で着弾(円と逆の動き)
  if (G.shape === 'donut') {
    // 加算合成だと下のオレンジと混ざって白っぽくなるので、ふつうに重ねる(シアンのまま見せる)
    g.save();
    g.strokeStyle = C.ally; g.globalAlpha = 0.25 + 0.2 * pulse; g.lineWidth = 8; g.beginPath(); g.arc(G.x, G.y, d.inner, 0, Math.PI * 2); g.stroke();
    g.globalAlpha = 1; g.lineWidth = 3; g.stroke();
    g.restore();
    g.strokeStyle = 'rgba(255,255,255,0.85)'; g.lineWidth = 2;
    g.beginPath(); g.arc(G.x, G.y, Math.max(2, d.inner * Math.min(1, prog)), 0, Math.PI * 2); g.stroke();
  }
  if (a.seq) {
    // 順番に爆発する床:各部分の真ん中に着弾の順番の数字。残りの拍数は次に着弾する部分だけ
    const cc = shapeCenter(a);
    labels.push({ text: String(a.seq.index), x: cc.x, y: cc.y, color: '#ffffff', size: 18 });
    const next = S.attacks.filter((b) => b.seq && b.id === a.id && Math.abs(b.teleBeat - a.teleBeat) < 1e-6 && !b.done).sort((x, y) => x.impactTime - y.impactTime)[0];
    if (next !== a) return;
  }
  // 安全地帯:安全な円をシアンの縁で(「シアン = 逃げ込む場所」)。外は上のオレンジの予兆
  if (G.shape === 'safezone') {
    g.save();
    for (const [cx, cy, r] of G.safe) { g.strokeStyle = C.ally; g.globalAlpha = 0.25 + 0.2 * pulse; g.lineWidth = 10; g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); g.stroke(); g.globalAlpha = 1; g.lineWidth = 3; g.stroke(); }
    g.restore();
    const c2 = nearestSafe(a); labels.push({ text: 'SAFE', x: c2.x, y: c2.y, color: C.ally, size: 18 });
  }
  const c = labelPoint(a);
  labels.push({ text: String(Math.max(1, Math.ceil(remain))), x: c.x, y: c.y, color: last ? '#fff' : '#ffd0a0', size: last ? 26 : 22, tele: true, avoid: true, remain });
}
const labels = [];
const screenTexts = []; // カメラの外(画面に固定)の文字
// 文字の置き方(ui 5):
//  - 予兆の数字は範囲の縁の外(プレイヤーから遠い側)。重なる所では着弾が一番近いものだけ数字を出し、残りは数字の横の点の数で見せる
//  - プレイヤーの機体の上(半径 34 px)には置かない
function layoutLabels() {
  const p = S.player;
  const nearPlayer = (x, y) => Math.hypot(x - p.x, y - p.y) < 34;
  const tele = labels.filter((l) => l.tele).sort((a, b) => a.remain - b.remain);
  const shown = [];
  for (const l of tele) {
    const host = shown.find((q) => Math.hypot(q.x - l.x, q.y - l.y) < 40);
    if (host) { host.dots = (host.dots || 0) + 1; l.hidden = true; } else shown.push(l);
  }
  const steps = [[0, 0], [0, 26], [0, -26], [26, 0], [-26, 0], [26, 26], [-26, 26], [26, -26], [-26, -26], [0, 52], [0, -52]];
  for (const l of labels) {
    if (!l.avoid || l.hidden) continue;
    for (const [dx, dy] of steps) { const x = l.x + dx, y = l.y + dy; if (nearPlayer(x, y)) continue; l.x = x; l.y = y; break; }
  }
}
// 予兆の数字の位置:範囲の縁の外、プレイヤーから遠い側
function labelPoint(a) {
  const G = a.geo, d = a.def, p = S.player, out = 18;
  const away = (cx, cy) => { const ang = Math.atan2(cy - p.y, cx - p.x); return Number.isFinite(ang) ? ang : -Math.PI / 2; };
  const clampF = (q) => ({ x: Math.max(16, Math.min(FIELD.w - 16, q.x)), y: Math.max(16, Math.min(FIELD.h - 16, q.y)) });
  if (G.shape === 'circle') { const ang = away(G.x, G.y); return clampF({ x: G.x + Math.cos(ang) * (d.radius + out), y: G.y + Math.sin(ang) * (d.radius + out) }); }
  if (G.shape === 'donut') { const ang = away(G.x, G.y) + Math.PI; return clampF({ x: G.x + Math.cos(ang) * (d.inner + out), y: G.y + Math.sin(ang) * (d.inner + out) }); } // 内径(シアンの縁)の外側、プレイヤーと反対
  if (G.shape === 'rect') {
    const cands = [{ x: G.x + G.w / 2, y: G.y + 14 }, { x: G.x + G.w / 2, y: G.y + G.h - 14 }, { x: G.x + 14, y: G.y + G.h / 2 }, { x: G.x + G.w - 14, y: G.y + G.h / 2 }];
    return cands.reduce((m, q) => (Math.hypot(q.x - p.x, q.y - p.y) > Math.hypot(m.x - p.x, m.y - p.y) ? q : m));
  }
  if (G.shape === 'line') {
    const L = Math.min(d.length, 260), dx = Math.cos(G.ang), dy = Math.sin(G.ang), nx = -dy, ny = dx;
    const mx = G.x + dx * L, my = G.y + dy * L, side = (p.x - mx) * nx + (p.y - my) * ny > 0 ? -1 : 1;
    return clampF({ x: mx + nx * side * (d.width / 2 + out), y: my + ny * side * (d.width / 2 + out) });
  }
  if (G.shape === 'fan') {
    // 扇の横の縁の外、根元寄り(先の方はプレイヤーのいる側で、画面の端に寄りやすいため)。プレイヤーから遠い側
    const h = (d.angle * Math.PI / 180) / 2 + 0.15, r = Math.min(d.radius * 0.6, 170);
    const q1 = { x: G.x + Math.cos(G.ang + h) * r, y: G.y + Math.sin(G.ang + h) * r }, q2 = { x: G.x + Math.cos(G.ang - h) * r, y: G.y + Math.sin(G.ang - h) * r };
    return clampF(Math.hypot(q1.x - p.x, q1.y - p.y) > Math.hypot(q2.x - p.x, q2.y - p.y) ? q1 : q2);
  }
  return shapeCenter(a);
}
function drawLabels() {
  layoutLabels();
  g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
  const one = (l) => {
    g.font = `bold ${l.tele ? minPx(l.size || 22, 14) : l.size || 22}px sans-serif`;
    g.save(); if (TEXT_SY !== 1) scaleAt(l.x, l.y, 1, 1 / TEXT_SY);
    g.lineWidth = 5; g.strokeStyle = 'rgba(0,0,0,0.8)'; g.strokeText(l.text, l.x, l.y);
    g.fillStyle = l.color || '#fff'; g.fillText(l.text, l.x, l.y);
    // 重なった予兆:あと何個来るかを数字の横の点で
    for (let i = 0; i < (l.dots || 0); i++) { g.fillStyle = '#ffd0a0'; g.beginPath(); g.arc(l.x + 16 + i * 8, l.y + 6, 3, 0, Math.PI * 2); g.fill(); }
    g.restore();
  };
  for (const l of labels) {
    if (l.hidden) continue;
    standAt(l.x, l.y, () => one(l)); // 寝たカメラでは数字も立て札(近さの大きさ。minPx で読める大きさは保つ)
  }
  labels.length = 0;
}
function shapeCenter(a) {
  const G = a.geo, d = a.def;
  if (G.shape === 'circle') return { x: G.x, y: G.y };
  if (G.shape === 'donut') return { x: G.x, y: G.y + (d.inner + 40) };
  if (G.shape === 'rect') return { x: G.x + G.w / 2, y: G.y + G.h / 2 };
  if (G.shape === 'cross') return { x: G.x + d.width / 2 + 24, y: G.y - d.width / 2 - 24 }; // 十字の角の外
  if (G.shape === 'safezone') { const c = nearestSafe(a); return { x: c.x, y: c.y - c.r - 22 }; } // 一番近い安全な円の上
  const L = G.shape === 'line' ? Math.min(d.length, 300) : d.radius * 0.5;
  return { x: G.x + Math.cos(G.ang) * L, y: G.y + Math.sin(G.ang) * L };
}
function drawShape(a, fill, stroke, scale, lineWidth = 2) {
  const G = a.geo, d = a.def;
  g.beginPath();
  switch (G.shape) {
    case 'circle': g.arc(G.x, G.y, d.radius * scale, 0, Math.PI * 2); break;
    case 'donut': g.arc(G.x, G.y, d.outer, 0, Math.PI * 2); g.moveTo(G.x + d.inner, G.y); g.arc(G.x, G.y, d.inner, 0, Math.PI * 2, true); break;
    case 'line': {
      const dx = Math.cos(G.ang), dy = Math.sin(G.ang), nx = -dy * d.width / 2, ny = dx * d.width / 2, L = d.length * scale;
      g.moveTo(G.x + nx, G.y + ny); g.lineTo(G.x + nx + dx * L, G.y + ny + dy * L); g.lineTo(G.x - nx + dx * L, G.y - ny + dy * L); g.lineTo(G.x - nx, G.y - ny); g.closePath(); break;
    }
    case 'fan': {
      const h = (d.angle * Math.PI / 180) / 2;
      g.moveTo(G.x, G.y); g.arc(G.x, G.y, d.radius * scale, G.ang - h, G.ang + h); g.closePath(); break;
    }
    case 'rect': {
      const w = G.w * scale, h = G.h * scale;
      g.rect(G.x + (G.w - w) / 2, G.y + (G.h - h) / 2, w, h); break;
    }
    case 'tankshadow': g.rect(0, 0, FIELD.w, FIELD.h); break;
    case 'safezone': g.rect(0, 0, FIELD.w, FIELD.h); for (const [cx, cy, r] of G.safe) { g.moveTo(cx + r, cy); g.arc(cx, cy, r, 0, Math.PI * 2); } break; // evenodd で円をくり抜く
    case 'cross': { // 十字の外形(重なりで穴が開かないよう 1 本の輪郭で)
      const w = d.width / 2, L = (d.length ?? 1000) * scale, x = G.x, y = G.y;
      const pts = [[w, w], [L, w], [L, -w], [w, -w], [w, -L], [-w, -L], [-w, -w], [-L, -w], [-L, w], [-w, w], [-w, L], [w, L]];
      pts.forEach(([px, py], i) => (i ? g.lineTo(x + px, y + py) : g.moveTo(x + px, y + py))); g.closePath(); break;
    }
  }
  if (fill) { g.fillStyle = fill; g.fill('evenodd'); }
  if (stroke) { g.strokeStyle = stroke; g.lineWidth = lineWidth; g.stroke(); }
}

// 貯めフェーズの ◎(フェーズの終わりのジャストリリースの拍)
function phaseRelease(c) { return S.releaseNotes.find((r) => r.time >= c.startTime - 1e-6 && r.time <= c.endTime + 1e-6) || null; }
// アビリティの合図(D173・D181)。毎フレーム 1 回(input.draw の前)。{ glow 0〜1, text(ボタンの中。残り拍数の数字と MP 40 だけ), kb(キーボードのキーの絵の光り方:'' / 'pre' / 'hold' / 'rel' / 'mp'), big, burst(◎ の拍で広がる輪 0〜1、無ければ null) }
function abilityCue(t) {
  if (!S || !(phase === 'playing' || phase === 'countdown') || S.result) return null;
  const bl = 60 / chart.tempo.bpmAt(Math.max(0, t)), pulse = beatPulse(t), kb = KEYS.ability[0].replace('Key', '');
  const ready = S.mp >= CONFIG.abilityCost;
  if (ready && S.wasReady === false) S.mpReadyAt = t; // MP 40 に届いた:ボタンを 1 回光らせる
  S.wasReady = ready;
  let glowK = Math.max(0, 1 - (t - (S.mpReadyAt ?? -999)) / 0.5), text = '', kbt = '', big = false, burst = null;
  const ch = S.charging, ph = ch ? (ch.kind === 'phase' ? ch.phase : chargeAt(t)) : null;
  const rel = ch?.kind === 'bonus' ? { time: ch.slot.endTime } : ph && !ph.phaseShot ? phaseRelease(ph) : null; // ボーナスの貯めは ◎ まで(D189)
  if (ch && rel && t < rel.time + 0.3) {
    const remain = rel.time - t;
    if (remain > 0.2) { const n = Math.max(1, Math.ceil(remain / bl - 1e-6)); text = String(n); kbt = 'hold'; glowK = Math.max(glowK, 0.3 + 0.4 * pulse); }
    else { kbt = 'rel'; glowK = 1; big = true; burst = Math.max(0, Math.min(1, (t - rel.time + 0.2) / 0.5)); } // 「離す!」の代わりに強く光って輪が広がる
  } else if (!ch) {
    const c = S.charges.find((cc) => !cc.phaseShot && t >= cc.startTime - 2 * bl && t < cc.endTime) || (S.bonusSlots || []).find((x) => !x.used && t >= x.startTime - 2 * bl && bonusPressable(x, t));
    if (c) { kbt = 'pre'; glowK = Math.max(glowK, 0.25 + 0.75 * pulse); } // 「長押し」の代わりに拍で光る
  }
  if (t - S.mpFailAt < 0.6 && t >= S.mpFailAt) { text = 'MP 40'; kbt = 'mp'; big = false; }
  const block = t >= S.abilBlockAt ? Math.max(0, 1 - (t - S.abilBlockAt) / 0.3) : 0; // 敵の番で押せない(版 0.0.9、N-43)
  if (block > 0) kbt = 'block';
  const pct = ready ? '' : `${Math.floor(100 * mpRatio())}%`; // 今離した時の威力の割合。足りない時だけ(N-44)
  return (S.abilCue = { pct, glow: glowK, text, kb: kbt, big, burst, key: kb, block, blockColor: '#b26bff' });
}

// ---------- 下のリズムレーン:的は真ん中、ノーツは左右から縦の棒で流れる(ui 4 章、D178〜D181)----------
// ノーツの向き(chart 2 章、D179):+1 = 右から、-1 = 左から。obj 02 = 右・03 = 左・01(ほかの番号も)= 自動
// 自動は、拍の頭(±10 ms)= 右から・それ以外 = 左から。ch12(◎)の自動は右から
function onBeatHead(time) { const tm = chart.tempo, b = Math.round(tm.timeToBeat(time)); return Math.abs(tm.beatToTime(b) - time) <= 0.010; }
// D206(T30):向きは種類で決まる。右 = 刻み・アクセント・長押し・シアンのカウンター、左 = 緑のノーツ・アビリティ(貯め → ◎・ボーナス)。番号の向き(D179)はやめた
function noteSide(n, release = false) { return release || n.attacks ? -1 : 1; }
// ある時刻のノーツの向き(押したずれの縦線用)。刻みノート・アクセントの一番近いもの、無ければ自動
function sideNear(tt) {
  let best = null, bd = 0.3;
  for (const n of [...S.tapNotes, ...S.bonusNotes]) { const d = Math.abs(n.time - tt); if (d < bd) { bd = d; best = n; } }
  return best ? noteSide(best) : onBeatHead(tt) ? 1 : -1;
}
let laneInfo = null; // 確かめ用:{ want, span, halfCss, gap160, shortened }
function drawLane() {
  const t = S.t, L = LANE, H = L.h, pulse = beatPulse(t);
  const hitX = L.x + L.w / 2, halfW = L.w / 2 - 12, y = L.y + H / 2; // 的は横の真ん中(D178)
  const beatLen = 60 / chart.tempo.bpmAt(Math.max(0, t));
  // 見える先(片側):縦 1.2 秒・横向きのスマホ 1.6 秒・PC 2 小節。160 BPM の 8 分の間が 24 CSS px 未満なら短くする(D178)
  const want = MOBILE.on ? (MOBILE.portrait ? 1.2 : 1.6) : 8 * beatLen;
  const halfCss = halfW * viewScale, span = Math.min(want, 0.1875 * halfCss / 24);
  laneInfo = { want: Math.round(want * 100) / 100, span: Math.round(span * 100) / 100, halfCss: Math.round(halfCss), gap160: Math.round(0.1875 / span * halfCss * 10) / 10, shortened: span < want - 1e-6 };
  const win = CONFIG.windowBeat, past = 20 / viewScale; // 逃したノーツは反対側へ 20 px 以内(0.15 秒で消える)
  // ノーツの x:来る前は来る側、過ぎたら反対側へ少しだけ
  const xOf = (tt, side) => tt >= t ? hitX + side * (tt - t) / span * halfW : hitX - side * Math.min(past, (t - tt) / span * halfW);
  const near = (tt) => Math.max(0, Math.min(1, 1 - (tt - t) / beatLen)); // 1 拍前 0 → 的で 1
  const grow = (tt) => 1 + 0.2 * near(tt); // 最後の 1 拍で 1.0 → 1.2 倍(ui 4 章 B)
  const late = (tt) => t > tt + win; // 判定の窓を過ぎた = 逃した
  const fade = (tt) => late(tt) ? Math.max(0, 1 - (t - tt - win) / 0.15) : 1;
  const GRAY = '#5c6274';
  g.save();
  const lk = turnFx() ? S.turnK || 0 : 0; // 番ごとにレーンの背景(こちら = シアン寄り、敵 = 紫寄り)
  rrect(L.x, L.y, L.w, H, 8); g.fillStyle = lk > 0 ? `rgba(${8 - 2 * lk},${12 + 18 * lk},${28 + 12 * lk},0.95)` : `rgba(${8 + 14 * -lk},${12 - 4 * -lk},${28 + 10 * -lk},0.95)`; g.fill();
  if (tempoNew() && lk < 0) { g.fillStyle = `rgba(0,0,0,${0.5 * -lk})`; g.fill(); } // 敵の番は帯の地を 50 % に(D230)
  g.strokeStyle = C.panelEdge; g.lineWidth = 1; g.stroke();
  rrect(L.x, L.y, L.w, H, 8); g.clip();
  const t0 = t - win - 0.2, t1 = t + span;
  const inView = (tt) => tt >= t0 && tt <= t1;
  const LEFT_A = 0.5; // 左ノーツ(緑・アビリティ)の不透明度(D206、仮)
  // 連打区域(D208):区域の間はレーンの地をレモン色に薄く光らせ、始まりの 1 小節前から区域の帯を右から流す
  const zoneNow = (S.zones || []).find((z) => t >= z.startTime && t < z.endTime);
  // 斜めの縞(速く流れる)。x0〜x1 の間を塗る
  const stripes = (x0, x1, a) => { if (x1 <= x0) return; g.save(); g.beginPath(); g.rect(x0, L.y, x1 - x0, H); g.clip(); g.fillStyle = `rgba(246,255,122,${a * 0.45})`; g.fillRect(x0, L.y, x1 - x0, H); g.strokeStyle = `rgba(246,255,122,${a})`; g.lineWidth = 7; const off = (t * 160) % 28; g.beginPath(); for (let x = x0 - H - 28 + off; x < x1 + 28; x += 28) { g.moveTo(x, L.y + H); g.lineTo(x + H, L.y); } g.stroke(); g.restore(); };
  // 区域の終わりの線(版 0.0.10、N-48):レーンの高さいっぱいの白い線、黒い縁。左右 1 本ずつ
  const zoneEndLine = (x) => { g.fillStyle = 'rgba(0,0,0,0.9)'; g.fillRect(x - 4, L.y, 8, H); g.fillStyle = '#ffffff'; g.fillRect(x - 2, L.y, 4, H); };
  if (zoneNow) { // 区域の間:レモン色の縞(D223)を「今」から終わりの位置まで。終わりが見える先より後なら、レーン全体
    const seen = zoneNow.endTime <= t1, xl = seen ? xOf(zoneNow.endTime, -1) : L.x, xr = seen ? xOf(zoneNow.endTime, 1) : L.x + L.w;
    stripes(xl, xr, 0.32 + 0.12 * pulse);
    if (seen) { zoneEndLine(xl); zoneEndLine(xr); }
  }
  for (const z of S.zones || []) { // 予告:2 小節前から両側に濃い縞の帯、帯の頭(右から来る帯)にストックの数を 1 つ
    if (z.endTime < t || z.startTime > t1 || z.startTime - t > 8 * beatLen || zoneNow === z) continue;
    for (const sd of [1, -1]) {
      const xa = xOf(Math.max(z.startTime, t), sd), xb = xOf(Math.min(z.endTime, t1), sd);
      stripes(Math.min(xa, xb), Math.max(xa, xb), 0.6);
      if (z.endTime <= t1) zoneEndLine(xb);
      if (z.startTime > t && sd === 1) { g.save(); g.font = `bold ${minPx(18, 12)}px sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineWidth = 4; g.strokeStyle = 'rgba(0,0,0,0.85)'; g.strokeText(`×${S.stock}`, xa, L.y + 13); g.fillStyle = C.gold; g.fillText(`×${S.stock}`, xa, L.y + 13); g.restore(); }
    }
  }
  // 区域の中の 8 分の印:両側から小さなレモン色の点(判定には使わない。押した所の近くの点は弾ける)
  for (const z of S.zones || []) {
    if (z.endTime < t0 || z.startTime > t1) continue;
    const X = Math.max(1, Math.round((z.endBeat - z.startBeat) * 2));
    for (let i = 0; i < X; i++) {
      const tt = chart.tempo.beatToTime(z.startBeat + i / 2); if (!inView(tt)) continue;
      const popped = (S.rushDots ??= new Map()).get(tt);
      if (popped != null) { const pk = (t - popped) / 0.25; if (pk < 1) { g.strokeStyle = C.gold; g.globalAlpha = 1 - pk; g.lineWidth = 2; g.beginPath(); g.arc(hitX, y + 30, 5 + 14 * pk, 0, Math.PI * 2); g.stroke(); g.globalAlpha = 1; } continue; }
      if (tt < t - 0.1) continue;
      for (const sd of [1, -1]) { g.fillStyle = C.gold; g.beginPath(); g.arc(xOf(tt, sd), y + 30, 3.5, 0, Math.PI * 2); g.fill(); }
    }
  }
  const tapChart = chart.tapSource === 'ch13';
  const same = (a, b) => a != null && Math.abs(a - b) < 1e-6;
  // 形
  const bar = (x, h, w, col) => { g.fillStyle = col; g.fillRect(x - w / 2, y - h / 2, w, h); };
  const bracket = (x, side, col, k = 1) => { // 長押し・貯めの始まり:太い棒の両端に、帯の側へ横向きの短い板(右から来る時は「[」、左からは「]」)
    const h = H * 0.6 * k, w = 9; bar(x, h, w, col);
    g.fillStyle = col; const px0 = side > 0 ? x : x - 10; g.fillRect(px0, y - h / 2, 10, 3); g.fillRect(px0, y + h / 2 - 3, 10, 3);
  };
  const band = (xa, xb, col, hf = 0.3) => { const x0 = Math.min(xa, xb), w = Math.abs(xb - xa); if (w > 0) { g.fillStyle = col; g.fillRect(x0, y - H * hf / 2, w, H * hf); } };
  const frame = (x, hw, hh, r) => { rrect(x - hw, y - hh, hw * 2, hh * 2, r); };
  // カウンターの `!`:枠の上の縁に紺の小さな札を重ねてその上に(枠の線に紛れないように。枠がレーンの高さいっぱいなので上に余白が無い)
  const bang = (x, col) => { const fs = minPx(15, 12), bw = fs * 0.95, bh = fs * 1.15; g.save(); rrect(x - bw / 2, L.y + 1, bw, bh, 3); g.fillStyle = 'rgba(6,10,24,0.95)'; g.fill(); g.strokeStyle = col; g.lineWidth = 1.5; g.stroke(); smallText('!', x, L.y + 1 + bh / 2 + 0.5, col, fs, 'center', 'bold'); g.restore(); };

  // コンボ:レーンの左の端の上(D178)。ノーツより先に描いて後ろに置き、ノーツが下にある間は不透明度 0.4(D184)
  { const cx = L.x + 92, x0 = L.x, x1 = cx + 62; // 数字は cx から左へ、COMBO は右へ(だいたいの幅)
    const under = (tt, side) => inView(tt) && (() => { const x = xOf(tt, side); return x >= x0 - 6 && x <= x1 + 6; })();
    const span2 = (ta, tb, side) => { const xa = xOf(Math.max(ta, t), side), xb = xOf(Math.min(tb, t1), side); return tb >= t && ta <= t1 && Math.max(xa, xb) >= x0 && Math.min(xa, xb) <= x1; };
    const busy = S.tapNotes.some((n) => (!n.used || n.time > t) && (n.hold ? span2(n.time, n.hold.endTime, noteSide(n)) : under(n.time, noteSide(n))))
      || S.bonusNotes.some((b) => !b.used && under(b.time, noteSide(b))) || S.releaseNotes.some((r) => !r.used && under(r.time, noteSide(r, true)))
      || S.charges.some((c) => { const r = phaseRelease(c); return span2(c.startTime, r ? r.time : c.endTime, r ? noteSide(r, true) : 1); })
      || (S.greenNotes || []).some((n) => !n.used && under(n.time, n.side)) || (S.bonusSlots || []).some((x) => span2(x.startTime, x.endTime, -1))
      || (!tapChart && (() => { for (let b = Math.ceil(beatAt(Math.max(t, 0)) * 2) / 2; b <= beatAt(t1); b += 0.5) if (under(chart.tempo.beatToTime(b), b % 1 === 0 ? 1 : -1)) return true; return false; })());
    drawLaneCombo(cx, L.y + 14, t, (busy ? 0.4 : 1) * enemyDim(t)); } // 敵の番は 50 %(D236)
  // 貯めフェーズ(アビリティ):始まり = ピンクの「[」、ピンクの帯、終わり = ◎(下の ◎ の所)。向きは ch12 の向き(D179)
  for (const c of S.charges) {
    const rel = phaseRelease(c), te = rel ? rel.time : c.endTime, side = rel ? noteSide(rel, true) : 1;
    if (te < t0 || c.startTime > t1) continue;
    const started = t >= c.startTime, xs = started ? hitX : xOf(c.startTime, side), xe = te >= t ? xOf(te, side) : hitX;
    g.globalAlpha = (c.phaseShot ? 0.25 : 1) * LEFT_A; // 左ノーツは薄く(D206)
    band(xs, xe, PINK_A(started && S.charging ? 0.5 + 0.25 * pulse : 0.38));
    if (!started || t < c.startTime + 0.15) { glow(g, xs, y, 22, PINK_A(0.9), 0.35); bracket(xs, side, C.pink, grow(c.startTime)); }
    g.globalAlpha = 1;
  }
  // ボーナスノーツ(D189):貯め → ◎ と同じ形のピンク(「[」・帯 25 %・◎)。押し始めの窓で押せなければ逃し(薄くなって流れる)。向きは ch62 の番号(自動は右から)
  for (const x of S.bonusSlots || []) {
    if (x.endTime < t0 || x.startTime > t1) continue;
    const side = -1, held = S.charging?.kind === 'bonus' && S.charging.slot === x, shot = x.used && !held;
    const missed = !x.used && t > x.endTime - CONFIG.windowBeat * CONFIG.releaseScale; // 遅れて押してもよいので、◎ の 140 ms 前を過ぎたら逃し
    const xs = held || shot ? hitX : xOf(x.startTime, side), xe = x.endTime >= t ? xOf(x.endTime, side) : hitX;
    g.globalAlpha = (shot ? (t < x.endTime + 0.4 ? 0.3 : 0) : missed ? 0.3 : 1) * LEFT_A;
    if (g.globalAlpha > 0) {
      band(xs, xe, PINK_A(held ? 0.5 + 0.25 * pulse : 0.36), 0.25);
      if (!held && !shot) { if (!missed) glow(g, xs, y, 22, PINK_A(0.9), 0.35); bracket(xs, side, C.pink, missed ? 1 : grow(x.startTime)); }
      if (x.endTime >= t - 0.15) { if (!shot && !missed) glow(g, xe, y, 40, PINK_A(0.9), 0.45); g.strokeStyle = C.pink; g.lineWidth = 2.5; for (const rr of [30, 37]) { g.beginPath(); g.arc(xe, y, rr, 0, Math.PI * 2); g.stroke(); } }
    }
    g.globalAlpha = 1;
  }
  // 長押し:始まり = 太い白の「[」、終わり = 枠だけの白い棒、間を白い帯。押している間は帯が光り、終わりの棒は残り 1 拍で拍に合わせて光る
  for (const n of S.tapNotes) {
    if (!n.hold || n.counter) continue;
    const te = n.hold.endTime, side = noteSide(n), held = S.holding?.note === n;
    if (te < t0 || n.time > t1) continue;
    const gone = n.used && !held && t >= n.time; // 離した・離し損ねた
    const missed = !n.used && late(n.time);
    const xs = held || gone ? hitX : xOf(n.time, side), xe = xOf(te, side);
    const a = gone ? 0.25 : missed ? fade(n.time) * 0.8 : 1;
    if (a <= 0) continue;
    g.globalAlpha = a;
    band(xs, xe, held ? `rgba(255,255,255,${0.45 + 0.3 * pulse})` : missed ? GRAY : 'rgba(255,255,255,0.32)');
    if (!held && !gone) { if (!missed) glow(g, xs, y, 16, 'rgba(255,255,255,0.7)', 0.25 * near(n.time)); bracket(xs, side, missed ? GRAY : '#ffffff', missed ? 1 : grow(n.time)); }
    const endK = held && te - t <= beatLen ? pulse : 0;
    if (endK > 0) glow(g, xe, y, 22, 'rgba(255,255,255,0.9)', 0.6 * endK);
    g.strokeStyle = missed ? GRAY : '#ffffff'; g.lineWidth = 2 + endK; g.strokeRect(xe - 4.5, y - H * 0.3, 9, H * 0.6);
    g.globalAlpha = 1;
  }
  // 4 分 = 白、8 分(拍の頭以外。16 分なども)= 薄い青灰色。4 分か 8 分かは拍の頭 ±10 ms(D180)
  const tapBar = (tt, side, used) => {
    if (used && tt <= t) return;
    const q = onBeatHead(tt), lt = late(tt), a = fade(tt);
    if (a <= 0) return;
    const k = tt >= t ? grow(tt) : 1;
    g.globalAlpha = lt ? a * 0.8 : 0.55 + 0.45 * near(tt);
    bar(xOf(tt, side), H * (q ? 0.6 : 0.5) * k, 6 * k, lt ? GRAY : q ? '#ffffff' : '#AFC3E0');
    g.globalAlpha = 1;
  };
  if (tapChart) { for (const n of S.tapNotes) if (!n.counter && !n.hold && inView(n.time)) tapBar(n.time, noteSide(n), n.used); }
  else { // 刻みノートが無い曲:押せる拍(4 分・8 分の裏)。向きは自動
    const b0 = Math.ceil(beatAt(Math.max(t0, -CONFIG.leadIn)) * 2) / 2, b1 = beatAt(t1);
    for (let b = Math.max(0, b0); b <= b1; b += 0.5) { const tt = chart.tempo.beatToTime(b); tapBar(tt, b % 1 === 0 ? 1 : -1, false); }
  }
  // アクセント:太いレモン色の棒(光る)。取れた = 的でレモン色の枠が弾ける、逃した = 灰色で反対側へ
  const locked = accentLocked(t); // アクセント禁止の間は暗く(ui 3)
  for (const b of S.bonusNotes) {
    if (!inView(b.time) && !(b.used && t - b.usedAt < 0.25)) continue;
    if (b.used) {
      const k = Math.max(0, (t - b.usedAt) / 0.25);
      if (k < 1) { g.strokeStyle = C.gold; g.globalAlpha = 1 - k; g.lineWidth = 2; frame(hitX, 10 + 14 * k, H * 0.36 + 6 * k, 4); g.stroke(); g.globalAlpha = 1; }
      continue;
    }
    const side = noteSide(b), x = xOf(b.time, side);
    if (t > b.time + CONFIG.windowAccent) { const a = Math.max(0, 1 - (t - b.time - CONFIG.windowAccent) / 0.15); if (a > 0) { g.globalAlpha = a * 0.8; bar(x, H * 0.7, 9, GRAY); g.globalAlpha = 1; } continue; }
    const k = b.time >= t ? grow(b.time) : 1;
    if (locked) { bar(x, H * 0.7 * k, 9 * k, '#6b6f5a'); continue; }
    glow(g, x, y, 20, GOLD_A(0.9), 0.4 + 0.4 * near(b.time));
    bar(x, H * 0.7 * k, 9 * k, C.gold);
  }
  // 緑のノーツ(3b 章、D186・D192):緑の棒(高さ 70 %)を緑の 1 重の枠で囲む。`!` なし。押さずに過ぎたら灰色にせず、薄くなって消える(逃していない)
  for (const n of S.greenNotes || []) {
    if (!inView(n.time) || (n.used && n.time <= t) || (n.used && t >= n.usedAt)) continue;
    const x = xOf(n.time, n.side), k = near(n.time), a = n.time >= t ? 0.6 + 0.4 * k : Math.max(0, 1 - (t - n.time) / (win + 0.15));
    if (a <= 0) continue;
    g.globalAlpha = a * LEFT_A;
    if (n.time >= t) glow(g, x, y, 24, 'rgba(76,255,114,0.8)', 0.2 + 0.3 * k);
    bar(x, H * 0.7, 6 * (1 + 0.2 * k), C.green);
    g.strokeStyle = C.green; g.lineWidth = 2; frame(x, 9, H * 0.35 + 4, 4); g.stroke();
    g.globalAlpha = 1;
  }
  // カウンター:白の棒(高さ 70 %)をシアンの二重の枠(縦長の角丸)で囲み、上に `!`。最後の 1 拍は枠が拍で脈打つ(D180)
  //  枠はレーンの高さに収めるため大きさを変えず、脈は線の太さと光で出す
  const bangs = [];
  for (const n of S.counterNotes || []) {
    if (!inView(n.time) || (n.used && n.time <= t)) continue;
    const side = noteSide(n), x = xOf(n.time, side), lt = late(n.time), a = fade(n.time), k = near(n.time);
    if (a <= 0) continue;
    const pk = !lt && n.time >= t - win && k > 0 ? pulse : 0;
    g.globalAlpha = lt ? a * 0.8 : 0.8 + 0.2 * k;
    if (!lt) glow(g, x, y, 30, 'rgba(63,240,255,0.8)', 0.25 + 0.35 * k + 0.3 * pk);
    bar(x, H * 0.7, 6 * (1 + 0.2 * k), lt ? GRAY : '#ffffff');
    g.strokeStyle = lt ? GRAY : C.ally; g.lineWidth = 2.5 + 1.5 * pk;
    frame(x, 8, H * 0.35 + 3, 4); g.stroke();
    frame(x, 13, H * 0.35 + 7.5, 6); g.stroke();
    g.globalAlpha = 1;
    if (!lt) bangs.push(x);
  }
  // ◎(ジャストリリースの拍、アビリティの色):棒を囲むピンクの輪。カウンターと同じ拍はシアンの枠の外側に縦長の輪(D176・D180)
  for (const r of S.releaseNotes) {
    if (!inView(r.time) || (r.used && r.time <= t)) continue;
    const side = noteSide(r, true), x = xOf(r.time, side), a = fade(r.time);
    if (a <= 0) continue;
    const cn = (S.counterNotes || []).find((n) => same(n.time, r.time));
    g.globalAlpha = (late(r.time) ? a * 0.8 : 1) * LEFT_A; g.strokeStyle = late(r.time) ? GRAY : C.pink; g.lineWidth = 2.5;
    if (!late(r.time)) glow(g, x, y, 40, PINK_A(0.9), 0.45);
    if (cn) { g.beginPath(); g.ellipse(x, y, 20, H * 0.35 + 11.5, 0, 0, Math.PI * 2); g.stroke(); }
    else { for (const rr of [30, 37]) { g.beginPath(); g.arc(x, y, rr, 0, Math.PI * 2); g.stroke(); } }
    g.globalAlpha = 1;
  }
  // (こちらの番の小節の頭の小さなピンクの輪〈MP 40 以上の案内〉は D191 で消した。こちらの番ごとにボーナスノーツが来るため)
  // 攻撃回数(ストック、D205):レーンの右の端の上に ×12(増えた時に小さく弾む)。区域の中は的の上に大きく
  if (stockOn()) {
    const pop = Math.max(0, 1 - (t - (S.stockPopAt ?? -999)) / 0.2), txt = `×${Math.min(999, S.stock)}`;
    if (!zoneNow) smallText(txt, L.x + L.w - 10, L.y + 14, S.stock > 0 ? C.gold : C.sub, minPx(16, 12) * (1 + 0.25 * pop), 'right', 'bold');
    const pk1 = (t - (S.stockPlusAt ?? -9)) / 0.8; if (pk1 >= 0 && pk1 < 1) { g.globalAlpha = pk1 > 0.7 ? (1 - pk1) / 0.3 : 1; smallText('+1', L.x + L.w - 10, L.y + 14 + (24 / viewScale) * (1 - pk1), C.gold, minPx(16, 12), 'right', 'bold'); g.globalAlpha = 1; } // 区域を出た +1:ストックの数字の 24 px 下から上へ(T31b)
  }
  // 的:縦長の枠(高さ 80 %)。ノーツが重なった瞬間に光る(押さなくても)
  const hitNow = noteFlash(t);
  glow(g, hitX, y, 40, 'rgba(63,240,255,0.8)', 0.15 + 0.3 * pulse + 0.5 * hitNow);
  g.strokeStyle = '#fff'; g.lineWidth = 2 + 2 * hitNow; frame(hitX, 11, H * 0.4, 5); g.stroke();
  if (zoneNow) { const bk = Math.max(0, 1 - (t - (S.rushBumpAt ?? -9)) / 0.15), sc = 1 + 0.25 * bk; g.strokeStyle = C.gold; g.lineWidth = 4; frame(hitX, 17 * sc, H * 0.46 * sc, 7); g.stroke(); glow(g, hitX, y, 50, GOLD_A(0.9), 0.3 + 0.5 * bk); } // 区域の間の大きな的(D223)
  if (hitNow > 0) { g.fillStyle = `rgba(255,255,255,${0.22 * hitNow})`; g.fill(); }
  // ◎ の拍:的がピンクに強く光り、輪が広がって消える(「離す!」の代わり、D181)
  const relK = Math.max(0, ...S.releaseNotes.map((r) => 1 - Math.abs(t - r.time) / 0.25));
  if (relK > 0) { glow(g, hitX, y, 54, PINK_A(0.95), relK); g.strokeStyle = C.pink; g.globalAlpha = relK; g.lineWidth = 4; frame(hitX, 11, H * 0.4, 5); g.stroke(); g.globalAlpha = 1; }
  for (const r of S.releaseNotes) { const k = (t - r.time) / 0.4; if (k >= 0 && k < 1) { g.strokeStyle = C.pink; g.globalAlpha = 1 - k; g.lineWidth = 3; g.beginPath(); g.arc(hitX, y, 16 + 44 * k, 0, Math.PI * 2); g.stroke(); g.globalAlpha = 1; } }
  // 押したずれの縦線(0.5 秒):早い = ノーツが来た側、遅い = 反対側(D178)
  S.ticks = (S.ticks || []).filter((q) => t - q.at < 0.5);
  for (const q of S.ticks) {
    const x = hitX - (q.side || 1) * q.d / span * halfW;
    g.globalAlpha = 1 - (t - q.at) / 0.5; g.strokeStyle = '#fff'; g.lineWidth = 2;
    g.beginPath(); g.moveTo(x, y - 20); g.lineTo(x, y + 20); g.stroke();
  }
  g.globalAlpha = 1;
  for (const x of bangs) bang(x, C.ally); // `!` は一番上に(枠の上の縁に重ねて、黒い縁取り)
  const outl = (txt, x, yy, size, col) => { g.save(); g.font = `bold ${size}px sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round'; g.lineWidth = 5; g.strokeStyle = 'rgba(0,0,0,0.85)'; g.strokeText(txt, x, yy); g.fillStyle = col; g.fillText(txt, x, yy); g.restore(); };
  { const nz = (S.zones || []).find((z) => t < z.startTime && z.startTime - t <= 4 * beatLen); if (nz && stockOn()) outl(String(Math.ceil((nz.startTime - t) / beatLen - 1e-6)), hitX, L.y + 16, minPx(26, 14) * (1 + 0.2 * pulse), C.gold); } // 1 小節前:残り拍数(D223)
  if (zoneNow && stockOn() && zoneNow.entered) { // 区域の間:的の上に残りのゲージ(区域に入った時の N が満タン)と ×残り。0 で灰色(D223)
    const zl = Math.max(0, zoneNow.left), fr = zoneNow.N > 0 ? zl / zoneNow.N : 0, gw = 120, gx = hitX - gw / 2, gy = L.y + 4, empty = zl <= 0;
    rrect(gx, gy, gw, 8, 4); g.fillStyle = 'rgba(0,0,0,0.6)'; g.fill();
    if (fr > 0) { rrect(gx, gy, gw * fr, 8, 4); g.fillStyle = C.gold; g.fill(); }
    const bk = Math.max(0, 1 - (t - (S.rushBumpAt ?? -9)) / 0.25); // 減った分が弾けて飛ぶ
    if (bk > 0 && !empty) { g.fillStyle = C.gold; g.globalAlpha = bk; for (let i = 0; i < 5; i++) g.fillRect(gx + gw * fr + i * 6 + (1 - bk) * 30, gy - (1 - bk) * (10 + i * 4), 4, 4); g.globalAlpha = 1; }
    if (empty) { rrect(gx, gy, gw, 8, 4); g.strokeStyle = `rgba(160,166,180,${0.5 + 0.5 * pulse})`; g.lineWidth = 2; g.stroke(); }
    outl(`×${zl}`, hitX, L.y + 24, minPx(22, 13) * (1 + 0.2 * bk), empty ? C.sub : C.gold);
  }
  // 曲の始め 4 小節は的の右に 1 行(最初に遊ぶ時だけ。遊び方の説明なので文字のまま)
  if (laneHintOn) {
    const b4 = chart.measureStart[4] ?? Infinity;
    if (beatAt(t) < b4) drawLaneHint(L, hitX, zoneNow);
    else { laneHintOn = false; lsSet('mockLaneHintSeen', '1'); }
  }
  // キーボード:アビリティの合図はキーの絵 [X] だけ(押している間は光る、◎ の拍で強く光る)。的の下。MP 不足の MP 40 は知らせなので文字で
  //  的のすぐ下はレーンの下の縁まで 9 px しかなく、PC はレーンの下も画面の縁に近いので、的の右下(レーンの中)に置く
  const ac = S.abilCue;
  if (ac?.kb && input.source !== 'touch') drawKeyCue(hitX + 30, L.y + H - 13, ac);
  g.restore();
}
// キーの絵 [X](アビリティの合図、D181)。cx, cy = 真ん中
function drawKeyCue(cx, cy, ac) {
  const k = ac.kb === 'rel' ? 1 : ac.kb === 'hold' ? 0.75 : ac.kb === 'pre' ? 0.35 + 0.65 * ac.glow : ac.kb === 'block' ? 0 : 0.5, s = ac.kb === 'rel' ? 1.25 : 1;
  const w = 22 * s, h = 18 * s;
  if (ac.kb === 'rel' || ac.kb === 'hold') glow(g, cx, cy, 26 * s, PINK_A(0.95), k);
  rrect(cx - w / 2, cy - h / 2, w, h, 4); g.fillStyle = `rgba(60,16,50,${0.6 + 0.35 * k})`; g.fill();
  g.strokeStyle = ac.kb === 'block' ? ac.blockColor : C.pink; g.globalAlpha = 0.5 + 0.5 * k; g.lineWidth = 2; g.stroke(); g.globalAlpha = 1;
  smallText(ac.key || 'X', cx, cy + 0.5, ac.kb === 'rel' ? '#ffffff' : C.pink, minPx(13 * s, 12), 'center', 'bold');
  if (ac.kb === 'rel' && ac.burst != null) { g.strokeStyle = C.pink; g.globalAlpha = 1 - ac.burst; g.lineWidth = 2; g.beginPath(); g.arc(cx, cy, 14 + 26 * ac.burst, 0, Math.PI * 2); g.stroke(); g.globalAlpha = 1; }
  if (ac.pct && ac.kb !== 'mp' && ac.kb !== 'block') smallText(ac.pct, cx + w / 2 + 6, cy, C.pink, minPx(13, 12), 'left', 'bold'); // 威力の割合(N-44)
  if (ac.kb === 'mp') smallText('MP 40', cx + w / 2 + 6, cy, C.pink, minPx(13, 12), 'left', 'bold');
}

// 判定の字。ACCENT・JUST(とリリースの段階)は倍率の横に 0.4 秒(プレイヤーの真上には出さない。ui 3、N1)。FAST / SLOW もここ。drawHud と同じ座標で描く(y = 左下の枠の上の端)
function drawJudgeText(t, y) {
  if (S.judge && t - S.judge.at < 0.4 && t >= S.judge.at - 0.05) {
    const J = S.judge, B = judgeBox, k = Math.max(0, (t - J.at) / 0.4), up = !!B && B.upBottom !== undefined && J.up, least = 12 / viewScale;
    let jx = ARENA.x + 12, jy = y + 112, sz0 = minPx(J.size, 14);
    const widest = () => { g.font = `bold ${sz0 * 1.2}px sans-serif`; return g.measureText(J.text).width; }; // 出た瞬間の 1.2 倍の幅
    if (up) { const h = B.upBottom - B.upTop; sz0 = Math.max(least, Math.min(sz0, h / (1.2 * 0.8))); jy = Math.min(jy, B.upBottom - sz0 * 1.2 * 0.4); } // 1.2 = 出た瞬間の大きさ、0.8 = 字の縦の長さ
    else if (B?.x !== undefined) { // 大きさは出た時に決めて、消えるまで変えない
      jx = B.x; J.fit ??= Math.max(least, sz0 * Math.min(1, (B.right - jx - 2.5) / widest())); sz0 = J.fit;
      jy = Math.max(jy, B.top + sz0 * 0.6 + 3); // 0.6 = 出た瞬間の 1.2 倍の半分、3 = 縁
    }
    g.globalAlpha = 1 - k * k;
    const sz = sz0 * (1 + 0.2 * Math.max(0, 1 - k * 5));
    const fx0 = up ? jx + widest() + 6 : jx, fy = up ? jy : jy + sz * 0.85, fsz = minPx(11, 12), edge = (txt, x, size) => { g.save(); g.lineWidth = 5; if (up) g.lineJoin = 'round'; g.strokeStyle = up ? 'rgba(0,0,0,0.9)' : 'rgba(0,0,0,0.75)'; g.font = `bold ${size}px sans-serif`; g.textAlign = 'left'; g.textBaseline = 'middle'; g.strokeText(txt, x, jy); g.restore(); };
    edge(J.text, jx, sz);
    // 上げた時は連打の白い光の上なので、色の光の縁を重ねず黒い縁だけにし、FAST / SLOW にも付ける(N-56)
    if (up) { smallText(J.text, jx, jy, J.color, sz, 'left', 'bold'); if (J.fs) edge(J.fs, fx0, fsz); } else neonText(J.text, jx, jy, J.color, sz, 'left');
    if (J.fs) smallText(J.fs, fx0, fy, J.fs === 'FAST' ? '#8fd8ff' : '#ffb8a0', fsz, 'left', 'bold');
    g.globalAlpha = 1;
  }
}
function drawHud() {
  const t = S.t, pulse = beatPulse(t);
  // ボス HP
  neonText(bossDef.name, ARENA.x, 16, C.boss, 15, 'left');
  if (S.broken) { // 撃破後:ボス HP バーの代わりに BREAK!(1.5 秒、大きく)→ BREAK(D174)
    rrect(ARENA.x, 28, VIEW.w, 14, 7); g.fillStyle = 'rgba(150,130,180,0.18)'; g.fill();
    const k = t - S.broken.at;
    if (k < 1.5) { g.globalAlpha = k > 1.2 ? (1.5 - k) / 0.3 : 1; neonText('BREAK!', ARENA.x + VIEW.w / 2, 30, '#ffffff', 24 * (1 + 0.3 * Math.max(0, 1 - k / 0.2))); g.globalAlpha = 1; }
    else {
      neonText('BREAK', ARENA.x + VIEW.w / 2, 35, '#e8d8ff', 13);
      const n = S.stats.dmgAfterBreak; // 撃破後のダメージの合計(D247)。増えるたびに 0.2 秒少し大きく
      if (n > 0) { const gk = Math.max(0, 1 - (t - (S.broken.gainAt ?? -9)) / 0.2); neonText(`+${n}`, ARENA.x + VIEW.w / 2 + 30, 35, '#ffe08a', 13 * (1 + 0.35 * gk), 'left'); }
    }
  } else bar(ARENA.x, 28, VIEW.w, 14, S.boss.hp / S.boss.maxHp, C.boss, 'rgba(255,61,242,0.1)', S.boss.trail / S.boss.maxHp);
  if (isEasyLike() && S.bossDrops) { // やさしい:叩くたびに減った分を太く白く 0.4 秒(D149)
    S.bossDrops = S.bossDrops.filter((d) => t - d.at < 0.4 && t >= d.at - 0.05);
    for (const d of S.bossDrops) {
      const k = Math.max(0, (t - d.at) / 0.4), x0 = ARENA.x + VIEW.w * d.to / S.boss.maxHp, x1 = ARENA.x + VIEW.w * d.from / S.boss.maxHp;
      g.globalAlpha = 1 - k; g.fillStyle = '#ffffff'; g.fillRect(x0, 25, Math.max(3, x1 - x0), 20); g.globalAlpha = 1;
    }
  }
  if (!S.broken) smallText(`${S.boss.hp} / ${S.boss.maxHp}`, ARENA.x + VIEW.w - 8, 35, '#fff', 11, 'right', 'bold');
  // 右上の情報(fps は ?debug=1 のときだけ)
  const beat = beatAt(t);
  const m = chart.measureStart.findIndex((ms, i) => beat >= ms && beat < (chart.measureStart[i + 1] ?? Infinity));
  smallText(`${CONFIG.mute ? 'MUTE   ' : ''}BPM ${chart.tempo.bpmAt(t)}   小節 ${Math.max(0, m)}${CONFIG.offBeatMode === 'A' ? '   拍外 A' : ''}${DEBUG ? `   ${Math.round(fpsAvg)}fps / 描画 ${drawMs.toFixed(1)}ms` : ''}`, ARENA.x + VIEW.w, 56, C.sub, 12, 'right');
  if (S.offsetShownAt && performance.now() - S.offsetShownAt < 2000) smallText(`offset(${CONFIG.offsetSource})${CONFIG.offsetMs}ms`, W - 10, H - 24, C.text, 12, 'right');
  // 拍の点(4つ)
  const bi = ((Math.floor(beat) % 4) + 4) % 4;
  for (let i = 0; i < 4; i++) {
    const x = ARENA.x + 6 + i * 14, y = 56;
    g.fillStyle = i === bi ? C.ally : 'rgba(127,147,184,0.35)';
    g.beginPath(); g.arc(x, y, i === bi ? 3 + 2 * pulse : 3, 0, Math.PI * 2); g.fill();
  }

  // 左下: 自分の状態
  const x = 10, y = 326;
  rrect(x, y, 160, 254, 8); g.fillStyle = C.panel; g.fill(); g.strokeStyle = C.panelEdge; g.lineWidth = 1; g.stroke();
  // HP(被弾で揺れて、減った分が赤く残る)
  const hk = Math.max(0, 1 - (t - S.hurtAt) / 0.4);
  const hx = x + 10 + (hk ? Math.sin(t * 90) * 4 * hk : 0);
  const hpFrac = S.player.hp / CONFIG.playerHp;
  hudLabel('HP', x + 10, y + 16, hpFrac < 0.35 ? C.danger : C.hp);
  smallText(`${S.player.hp}`, x + 150, y + 16, hk ? C.danger : C.text, minPx(12, 12), 'right', 'bold');
  bar(hx, y + 26, 140, 9, hpFrac, hpFrac < 0.35 ? C.danger : C.hp, 'rgba(255,255,255,0.08)', S.hpTrail / CONFIG.playerHp, 'rgba(255,64,96,0.8)');
  // MP
  const mpReady = S.mp >= CONFIG.abilityCost;
  const failK = Math.max(0, 1 - (t - S.mpFailAt) / 0.3); // MP 不足で押した:0.3 秒赤く光る(音なし)
  hudLabel('MP', x + 10, y + 50, C.mp);
  smallText(mpReady ? `${Math.floor(S.mp)}  READY` : `${Math.floor(S.mp)}`, x + 150, y + 50, failK ? C.danger : mpReady ? C.ally : C.text, minPx(12, 12), 'right', 'bold');
  { const bk = mpBounce(); if (bk > 1) { g.save(); scaleAt(x + 80, y + 56, bk); } bar(x + 10, y + 60, 140, 9, S.mp / CONFIG.mpMax, C.mp); if (bk > 1) g.restore(); }
  if (!MOBILE.on || hudPart === 'mp') markMpTip(x + 10 + 140 * Math.min(1, S.mp / CONFIG.mpMax), y + 64);
  if (failK) { rrect(x + 8, y + 58, 144, 13, 6); g.strokeStyle = C.danger; g.globalAlpha = failK; g.lineWidth = 2; g.stroke(); g.globalAlpha = 1; }
  if (mpReady) glow(g, x + 10 + 140 * S.mp / CONFIG.mpMax, y + 64, 14, 'rgba(61,155,255,0.9)', 0.4 + 0.4 * pulse);
  drawGrazeTag(x + 10 + 140 * Math.min(1, S.mp / CONFIG.mpMax) + 4, y + 64, minPx(11, 12), x + 150);
  g.fillStyle = '#fff'; g.fillRect(x + 10 + 140 * CONFIG.abilityCost / CONFIG.mpMax, y + 57, 2, 15);
  // 貯めフェーズ中は「今離したときの MP 補正倍率」
  const ph = chargeAt(t);
  if ((ph && !ph.phaseShot) || S.charging?.kind === 'phase') {
    const f = phaseMul();
    smallText(`今離すと ×${f.toFixed(2)}(MP 全部)`, x + 80, y + 84, C.pink, 12, 'center', 'bold');
  }

  // 倍率(主役、ui 7)。光り方は n の 5 段、段が上がった瞬間だけ強く光る
  const mul = mult(), tier = tierOf(S.n);
  if (tier > S.tier) S.tierUpAt = t;
  S.tier = tier;
  const up = Math.max(0, 1 - (t - S.tierUpAt) / 0.4);
  const tierGlow = [0, 0.15, 0.3, 0.45, 0.65][tier];
  if (tier > 0 || up > 0) glow(g, x + 52, y + 112, 56 + 10 * tier, GOLD_A(0.8), tierGlow * (0.6 + 0.4 * pulse) + 0.5 * up);
  const nk = Math.max(0, 1 - (t - S.nChangedAt) / 0.4);
  const pen = offPenalty(), notesMode = CONFIG.offBeatMode === 'notes';
  const mulCol = (notesMode ? pen > 0 : mul < 1) ? '#8a90a3' : tier > 0 ? C.gold : C.text; // 罰(猶予を超えた分)があれば灰色(ui 7)
  g.save(); g.translate(x + 12, y + 112); const ms = 1 + 0.25 * up + 0.1 * nk * (S.nDir > 0 ? 1 : 0); g.scale(ms, ms);
  neonText(`×${mul.toFixed(2)}`, 0, 0, mulCol, 34, 'left');
  g.restore();
  // コンボはレーンの的の上(drawLaneCombo、D119)。ここには出さない。罰は倍率の横に小さく(ui 7)
  if (notesMode && pen > 0) smallText(`−${pen.toFixed(2)}`, x + 150, y + 112, '#9aa0b0', minPx(12, 12), 'right', 'bold');
  // アクセントの段(ui 7、D114):レモン色の◆ 5 つ。n の段の数だけ光る(5 つ目は n 25 以上)。罰は横に小さく −0.30
  const eDim = enemyDim(t); // 敵の番は ◆・OFF m / √N・コンボを 50 %(D236)
  if (notesMode) {
    g.save(); g.globalAlpha = eDim;
    const gy = y + 140, lit = S.n >= 25 ? 5 : tier;
    smallText('ACCENT', x + 10, gy, C.sub, MOBILE.on ? minPx(8, 10) : minPx(8, 9), 'left', 'bold');
    const dx0 = Math.max(x + 68, x + 10 + g.measureText('ACCENT').width + 10 + 4.4); // 字の右 10 px から(4.4 = ◆ の幅の半分。スマホは字が大きくなる。版 0.0.10、N-49)
    for (let i = 0; i < 5; i++) {
      const dx = dx0 + i * 12, on = i < lit, s2 = on ? 5.5 : 4.5;
      if (on) glow(g, dx, gy, 10, GOLD_A(0.8), 0.35 + 0.25 * pulse);
      g.fillStyle = on ? C.gold : '#4a4f5e';
      g.beginPath(); g.moveTo(dx, gy - s2); g.lineTo(dx + s2 * 0.8, gy); g.lineTo(dx, gy + s2); g.lineTo(dx - s2 * 0.8, gy); g.fill();
    }
    g.restore();
  }
  // 前の方式(?rules=groove)は倍率のゲージのまま:レモン色 = コンボのボーナス a√n(とノリ G は白)、右端から削れる灰色 = ノーツ外の罰 p。目盛り 0〜2
  else {
    const gx = x + 10, gy = y + 136, gw = 140, gh = 8, full = 2;
    const bonus = CONFIG.bonusA * Math.sqrt(S.n), G = grooveG(), pen = offPenalty();
    // ノーツ外でレモン色が一気に空になる動きを見せる(表示だけ 0.25 秒で追いつく)
    S.bonusShown = bonus >= S.bonusShown ? bonus : Math.max(bonus, S.bonusShown - full * 4 / 60);
    rrect(gx, gy, gw, gh, gh / 2); g.fillStyle = 'rgba(255,255,255,0.07)'; g.fill();
    const wB = gw * Math.min(1, S.bonusShown / full), wG = gw * Math.min(1, (S.bonusShown + G) / full) - wB;
    if (wB > 0) { rrect(gx, gy, Math.max(gh, wB), gh, gh / 2); g.fillStyle = bonus < S.bonusShown ? 'rgba(246,255,122,0.45)' : C.gold; g.fill(); }
    if (wG > 0.5) { g.fillStyle = '#f2f6ff'; g.fillRect(gx + wB, gy, wG, gh); } // ?rules=groove のノリ
    const wP = gw * Math.min(1, pen / full);
    if (wP > 0) { rrect(gx + gw - Math.max(gh, wP), gy, Math.max(gh, wP), gh, gh / 2); g.fillStyle = '#6c7182'; g.fill(); }
  }
  if (!judgeBox?.later) drawJudgeText(t, y);
  // ノーツ外の回数:猶予の 8 割を超えてから出す(OFF m / ⌊√N⌋)
  {
    const grace = offGrace();
    if (CONFIG.offBeatMode === 'notes' && grace > 0 && S.m > 0.8 * grace) { g.save(); g.globalAlpha = eDim; smallText(`OFF ${S.m} / ${Math.floor(grace)}`, x + 150, y + 154, S.m > grace ? '#9aa0b0' : C.notice, minPx(11, 12), 'right', 'bold'); g.restore(); }
    if (DEBUG) smallText(`ACCENT n=${S.n}`, x + 10, y + 154, nk && S.nDir < 0 ? '#9aa0b0' : C.sub, 11, 'left', 'bold'); // 数の表示は ?debug=1 だけ(N4)
    if (DEBUG) smallText(`m ${S.m}  p ${offPenalty().toFixed(2)}  s ${S.groove}  ${accentLocked(t) ? 'LOCK' : ''}`, x + 10, y + 172, C.sub, 10);
  }

  // 状態の表示
  const st = [];
  if (inSection(t)) st.push(['CHANCE ダメージ 2 倍', C.boss]);
  if (inCharge(t)) st.push(['CHARGE 動けない', C.charge]);
  if (S.charging || S.abilWait) st.push([(S.charging?.kind ?? S.abilWait.ahead.kind) === 'phase' ? 'フェーズの貯め' : 'アビリティ貯め中', C.pink]);
  st.forEach(([s, c], i) => {
    const yy = y + 208 + i * 21, fs = MOBILE.on ? minPx(11, 10) : 11;
    g.font = `bold ${fs}px sans-serif`; const bw = Math.max(140, g.measureText(s).width + fs * 1.4); // 縦長は文字が大きくなるので、枠を文字に合わせて右へ広げる(左の端で切れない、N-7)
    rrect(x + 10, yy - 9, bw, 18, 9); g.fillStyle = 'rgba(0,0,0,0.4)'; g.fill(); g.strokeStyle = c; g.lineWidth = 1; g.stroke();
    g.globalAlpha = 0.7 + 0.3 * pulse; neonText(s, x + 10 + bw / 2, yy, c, fs); g.globalAlpha = 1;
  });
}

// HP 0 のあと:画面の上端(ボス HP バーとフィールドの間)に FAILED を出したまま続ける。区間開始の帯の文字と重ならない位置
function drawFailed() {
  const cx = ARENA.x + VIEW.w / 2 - 60, y = 56;
  rrect(cx - 150, y - 11, 300, 22, 6); g.fillStyle = 'rgba(40,0,10,0.85)'; g.fill(); g.strokeStyle = C.danger; g.lineWidth = 1.5; g.stroke();
  neonText('FAILED', cx - 92, y, C.danger, 16);
  smallText('HP 0 ・ 曲の終わりまで続く(以降は参考)', cx - 52, y, '#ffb0bc', 11);
}

// 結果画面の撃破の 1 行(D174):撃破 曲の 78% / 撃破後のダメージ 1234 / 撃破後の被弾 2
function breakLine() {
  const s = S.stats, pct = Math.round(100 * Math.max(0, S.broken.at) / S.songEnd);
  return `撃破 曲の ${pct}% / 撃破後のダメージ ${s.dmgAfterBreak} / 撃破後の被弾 ${s.hurtAfterBreak}`;
}
// 遊んだ曲と速さ(want は次の組に変わっているので、遊び始めた時の控えから)
const playedLabel = () => (lastPlayed ? setLabel(lastPlayed) : chart.header.title || cur.id);
function drawResult() {
  fillScreen('rgba(2,3,10,0.78)');
  const r = S.result, s = S.stats, win = r.kind === 'win';
  glow(g, W / 2, 170, 220, win ? GOLD_A(0.7) : 'rgba(255,64,96,0.7)', 0.35);
  neonText(win ? 'CLEAR' : 'FAILED', W / 2, 160, win ? C.gold : C.danger, 60);
  const fs3 = minHere(13, 12), gap = (fs3 - 13) / 2; // 曲名の行の字が大きくなる分だけ、上の行を上へ・下の行を下へ(版 0.0.10、N-49。PC は 0)
  neonText(r.text, W / 2, 218 - gap, C.text, 20, 'center', 'normal');
  smallText(`${playedLabel()} ・ 難易度:${DIFF_LABEL[CONFIG.difficulty] || CONFIG.difficulty}`, W / 2, 240, C.sub, fs3, 'center', 'bold');
  const rate = s.accentTotal ? Math.round(100 * s.accents / s.accentTotal) : 0;
  const acc = Math.round(100 * accuracyOf(s));
  // 一番大きく:精度 % とアクセント取得率(ui 8)
  smallText('精度', W / 2 - 150, 258 + gap, C.sub, 14, 'center'); neonText(`${acc}%`, W / 2 - 150, 296, '#fff', 44);
  smallText('アクセント取得率', W / 2 + 150, 258 + gap, C.sub, 14, 'center'); neonText(`${rate}%`, W / 2 + 150, 296, C.gold, 44);
  smallText(`${s.accents} / ${s.accentTotal}`, W / 2 + 150, 326, C.sub, 11, 'center');
  const row0 = [['与ダメージ', s.dmg], ['ボス HP の残り', `${Math.round(100 * S.boss.hp / S.boss.maxHp)}%`], ['最大コンボ', S.maxCombo], ['被弾', s.hurt], ['アクセント数の最大', s.maxN], ['ジャスト', s.releases.just]];
  const row1 = [['PERFECT', s.grades.PERFECT], ['GREAT', s.grades.GREAT], ['GOOD', s.grades.GOOD], ['OFF', s.grades.OFF]];
  const por = MOBILE.portrait; // 縦は 6 つの行を 3 つずつ 2 行に
  const rows = por ? [row0.slice(0, 3), row0.slice(3), row1] : [row0, row1];
  const cols = ['#e6fdff', C.ally, '#5fa8bd', '#7d8597'];
  rows.forEach((row, ri) => row.forEach(([k, v], i) => {
    const last = ri === rows.length - 1, step = por ? (last ? 112 : 150) : ri === 0 ? 120 : 160, xx = W / 2 - step * (row.length - 1) / 2 + i * step, yy = 352 + ri * 58;
    smallText(k, xx, yy, C.sub, por ? 13 : 12, 'center');
    neonText(String(v), xx, yy + 22, last ? cols[i] : C.ally, 18);
  }));
  const rg = s.releaseGrades, dev = s.devs.length ? Math.round(1000 * s.devs.reduce((a, b) => a + b, 0) / s.devs.length) : 0;
  if (por) {
    let y = 352 + 58 * 3 + 6;
    if (CONFIG.offBeatMode === 'notes') y += wrapText(`ノーツ外 ${S.m} / ${Math.floor(offGrace())}(この回数まで罰なし)・ ${offPenalty() > 0 ? '曲の終わりの罰 −' + offPenalty().toFixed(2) : '罰なし'}`, W / 2, y, 460, S.m <= offGrace() ? C.ally : '#9aa0b0', 13, 18, 'center', 'bold') * 18 + 4;
    y += wrapText(`リリース PERFECT ${rg.PERFECT} / GREAT ${rg.GREAT} / GOOD ${rg.GOOD} / OFF ${rg.OFF}(4 分 ${s.releases.quarter}) ・ 平均のずれ ${dev > 0 ? '+' : ''}${dev} ms(${dev < 0 ? '早め' : dev > 0 ? '遅め' : 'ちょうど'})`, W / 2, y, 460, C.sub, 13, 18) * 18 + 4;
    if (S.broken) y += wrapText(breakLine(), W / 2, y, 460, C.gold, 14, 19, 'center', 'bold') * 19 + 4;
    if (S.failed) y += wrapText(`HP 0 以降のダメージ(参考):${s.dmgAfterFail}${s.dmgAfterFail >= S.failed.bossHp ? '  ・ 参考:撃破' : ''}`, W / 2, y, 460, '#ffb0bc', 14, 19) * 19 + 4;
    neonText('タップでタイトルへ', W / 2, y + 14, C.text, 17, 'center', 'normal');
    return;
  }
  smallText(`リリース PERFECT ${rg.PERFECT} / GREAT ${rg.GREAT} / GOOD ${rg.GOOD} / OFF ${rg.OFF}(4 分 ${s.releases.quarter})  ・  平均のずれ ${dev > 0 ? '+' : ''}${dev} ms(${dev < 0 ? '早め' : dev > 0 ? '遅め' : 'ちょうど'})`, W / 2, 500, C.sub, 13, 'center');
  // ノーツ外 m / 猶予 と曲の終わりの罰 p。猶予の内ならシアン、超えたら灰色(ui 8)
  if (CONFIG.offBeatMode === 'notes') smallText(`ノーツ外 ${S.m} / ${Math.floor(offGrace())}(この回数まで罰なし)・ ${offPenalty() > 0 ? '曲の終わりの罰 −' + offPenalty().toFixed(2) : '罰なし'}`, W / 2, 476, S.m <= offGrace() ? C.ally : '#9aa0b0', 13, 'center', 'bold');
  if (S.failed) smallText(`HP 0 以降のダメージ(参考):${s.dmgAfterFail}${s.dmgAfterFail >= S.failed.bossHp ? '  ・ 参考:撃破' : ''}`, W / 2, 522, '#ffb0bc', 14, 'center');
  if (S.broken) smallText(breakLine(), W / 2, 522, C.gold, 14, 'center', 'bold');
  neonText(MOBILE.on ? 'タップでタイトルへ' : 'Enter / クリックでタイトルへ ・ R でもう一度', W / 2, 545, C.text, 17, 'center', 'normal');
}

// 一時停止の画面の「レーンの見方」(表の絵と名前、ui 4 章)
function drawLaneGuide(cx, y) { // 一時停止の画面の「レーンの見方」:図と名前(遊んでいる間の文字ではないので残す、D181)。図は縦の棒(D180)
  smallText('レーンの見方', cx, y, C.sub, 13, 'center', 'bold');
  const iy = y + 24, ny = y + 46, xs = [-205, -135, -55, 40, 160].map((d) => cx + d);
  const bar = (x, h, w, col) => { g.fillStyle = col; g.fillRect(x - w / 2, iy - h / 2, w, h); };
  const bracket = (x, col) => { bar(x, 22, 6, col); g.fillStyle = col; g.fillRect(x, iy - 11, 7, 2.5); g.fillRect(x, iy + 8.5, 7, 2.5); };
  bar(xs[0] - 7, 22, 4, '#ffffff'); bar(xs[0] + 7, 18, 4, '#AFC3E0');
  smallText('押す', xs[0], ny, C.text, 13, 'center', 'bold');
  bar(xs[1], 26, 6, C.gold);
  smallText('強く', xs[1], ny, C.gold, 13, 'center', 'bold');
  bar(xs[2], 22, 4, '#ffffff');
  g.strokeStyle = C.ally; g.lineWidth = 2; rrect(xs[2] - 6, iy - 14, 12, 28, 3); g.stroke(); rrect(xs[2] - 10, iy - 17, 20, 34, 5); g.stroke();
  smallText('!', xs[2] + 18, iy - 6, C.ally, 15, 'center', 'bold');
  smallText('避けて押す', xs[2], ny, C.ally, 13, 'center', 'bold');
  if (!tempoNew()) { // 長押しは新しい流れでは使わない(T33、D230)
    bracket(xs[3] - 24, '#ffffff'); g.fillStyle = 'rgba(255,255,255,0.32)'; g.fillRect(xs[3] - 21, iy - 4, 42, 8);
    g.strokeStyle = '#fff'; g.lineWidth = 2; g.strokeRect(xs[3] + 21, iy - 11, 6, 22);
    smallText('長押し', xs[3], ny, C.text, 13, 'center', 'bold');
  }
  const ax = xs[4] - 34, bx = xs[4] + 30;
  bracket(ax, C.pink); g.fillStyle = PINK_A(0.38); g.fillRect(ax + 3, iy - 4, bx - ax - 3, 8);
  g.strokeStyle = C.pink; g.lineWidth = 2; for (const rr of [10, 14]) { g.beginPath(); g.arc(bx, iy, rr, 0, Math.PI * 2); g.stroke(); }
  smallText('長押し → ◎ で離す', xs[4], ny, C.pink, 13, 'center', 'bold');
  // 2 段目(T28b):緑のノーツ(押さなくてよい。押して避ければ強い)・ボーナスノーツ(こちらの番ごと。MP 0 でも押せるが、威力は MP の割合)
  const iy2 = y + 76, ny2 = y + 98, gx = cx - 110, bx2 = cx + 95;
  g.fillStyle = C.green; g.fillRect(gx - 2, iy2 - 13, 4, 26); g.strokeStyle = C.green; g.lineWidth = 2; rrect(gx - 7, iy2 - 16, 14, 32, 4); g.stroke();
  smallText(tempoNew() ? '敵の番は緑だけ・押さなくてよい' : '押さなくてよい(避けて押すと強い)', gx, ny2, C.green, 13, 'center', 'bold');
  const ax2 = bx2 - 34, ex2 = bx2 + 30;
  g.fillStyle = C.pink; g.fillRect(ax2 - 3, iy2 - 11, 6, 22); g.fillRect(ax2, iy2 - 11, 7, 2.5); g.fillRect(ax2, iy2 + 8.5, 7, 2.5);
  g.fillStyle = PINK_A(0.38); g.fillRect(ax2 + 3, iy2 - 3, ex2 - ax2 - 3, 6);
  g.strokeStyle = C.pink; g.lineWidth = 2; for (const rr of [10, 14]) { g.beginPath(); g.arc(ex2, iy2, rr, 0, Math.PI * 2); g.stroke(); }
  smallText('ボーナス(MP 不足で弱まる)', bx2, ny2, C.pink, 13, 'center', 'bold');
  // 3 段目(T30b):右ノーツ・左ノーツ(薄い)・ストック・連打区域
  const iy3 = y + 128, ny3 = y + 150, x3 = [-180, -60, 60, 180].map((d) => cx + d);
  g.fillStyle = '#ffffff'; g.fillRect(x3[0] - 2, iy3 - 11, 4, 22); smallText('←', x3[0] + 16, iy3, C.sub, 14, 'center', 'bold');
  smallText('右から = 押す', x3[0], ny3, C.text, 13, 'center', 'bold');
  g.globalAlpha = 0.5; g.fillStyle = C.green; g.fillRect(x3[1] - 2, iy3 - 11, 4, 22); g.fillStyle = C.pink; g.fillRect(x3[1] + 8, iy3 - 11, 4, 22); g.globalAlpha = 1; smallText('→', x3[1] - 18, iy3, C.sub, 14, 'center', 'bold');
  smallText('左から(薄い)', x3[1], ny3, C.sub, 13, 'center', 'bold');
  smallText('×12', x3[2], iy3, C.gold, 18, 'center', 'bold');
  smallText('ストック', x3[2], ny3, C.gold, 13, 'center', 'bold');
  g.fillStyle = 'rgba(246,255,122,0.25)'; g.fillRect(x3[3] - 28, iy3 - 12, 56, 24); g.fillStyle = C.gold; for (const dx of [-14, 0, 14]) g.fillRect(x3[3] + dx - 1.5, iy3 - 9, 3, 18);
  smallText('連打区域', x3[3], ny3, C.gold, 13, 'center', 'bold');
}
// 一時停止とカウントダウン
function drawPause() {
  fillScreen(phase === 'paused' ? 'rgba(2,3,10,0.7)' : 'rgba(2,3,10,0.45)');
  const cx = ARENA.x + ARENA.w / 2, cy = ARENA.y + ARENA.h / 2;
  if (phase === 'paused') {
    neonText('PAUSE', cx, cy - 30, C.ally, 52);
    smallText(input.source === 'touch' ? 'タップで再開(ボタンの外)' : 'Enter / Z / クリックで再開 ・ R でリトライ', cx, cy + 24, C.text, 16, 'center');
    const note = haltNote();
    if (note) smallText(note[0], cx, cy + 50, note[1], minHere(17, 12), 'center', 'bold'); // 音が止まった・動くのを待っている時
    else smallText('再開すると 4 拍のカウントダウン(その間は動けない)', cx, cy + 50, C.sub, 13, 'center');
    if (MOBILE.portrait) wrapText(RULE_LINE, cx, cy + 80, 460, C.text, 13, 17); else smallText(RULE_LINE, cx, cy + 82, C.text, 12, 'center');
    if (laneHintOn) smallText(`レーン:${laneHintText()}`, cx, cy - 72, C.gold, 14, 'center', 'bold');
    drawLaneGuide(cx, cy - 250); // 3 段になったので上へ(T28b・T30b)
    // オフセット(今の入力の種類)・左右反対・振動・リトライ
    for (const b of pauseButtons()) {
      rrect(b.x, b.y, b.w, b.h, 8); g.fillStyle = 'rgba(20,30,60,0.9)'; g.fill(); g.strokeStyle = C.ally; g.lineWidth = 1.5; g.stroke();
      smallText(b.label, b.x + b.w / 2, b.y + b.h / 2, C.text, b.label.length > 1 ? 16 : 26, 'center', 'bold');
    }
    const bm = pauseButtons()[0];
    smallText(`オフセット(${CONFIG.offsetSource === 'touch' ? 'タッチ' : 'キーボード'})${CONFIG.offsetMs} ms`, cx, bm.y + bm.h / 2, C.text, 16, 'center', 'bold');
  } else if (S.countdown) {
    const cd = S.countdown, remain = cd.remain ?? cd.cd;
    const n = Math.max(1, Math.min(CONFIG.countdownBeats, Math.ceil(remain / cd.beatLen - 1e-6)));
    const k = 1 - ((remain / cd.beatLen) % 1 || 1); // 拍の頭で 0
    g.globalAlpha = 1 - 0.5 * k;
    neonText(String(n), cx, cy - 10, n === 1 ? C.gold : C.ally, 96 * (1 + 0.25 * (1 - k)));
    g.globalAlpha = 1;
    smallText('動けない ・ 予兆を読み直す', cx, cy + 60, C.sub, 14, 'center');
  }
}

// デバッグ用
window.__mock = {
  get S() { return S; }, get chart() { return chart; }, get audio() { return audio; }, get phase() { return phase; }, get gridStep() { return gridStep; },
  CONFIG, KEYS, startGame, get input() { return input; }, pauseGame, resumeGame, inside, hitTest, resolveGeo, hurt,
  // 判定の関数(t = 曲の時刻、秒)。reset() で状態を作り直してから呼ぶ
  reset() { S = newState(); return S; }, judgeAttack, abilityDown, abilityUp, gradeOf, songTimeAt,
  runInputs, spawnAreas, accurateBotInputs, spamBotInputs, runBot, botInputs, idleHurt, runNovice, applyDifficulty, DIFF_PRESETS, accuracyOf, get grooveG() { return S ? grooveG() : 0; },
  get mult() { return S ? mult() : 1; }, get offPenalty() { return S ? offPenalty() : 0; }, applyPreset, labelPoint,
  // プレイ中に入力を入れる(type = 'attack' | 'down' | 'up'、t を省くと今の曲の時刻)
  queueInput(type, t = songTimeAt(performance.now())) { inputQueue.push({ t, order: { attack: 0, attackUp: 0.5, up: 1, down: 2 }[type], type }); },
  get check() { return check; },
  get set() { return { want: { ...want }, cur: cur?.id ?? null, loading: setLoading(), ready: job?.set?.id ?? null, jobNo, lastPlayed, free: SONG_FREE }; }, stepSong, // 曲の組(版 0.0.8、確かめ用)
  get fx() { return fx; }, get perf() { return { fps: fpsAvg, drawMs, gap: perfStat() }; }, get load() { return setLoading() ? { total: job.load.total, got: job.load.got, done: job.load.done, bytes: job.load.bytes, ms: job.load.ms, stuck: job.load.stuck, box: retryBox } : null; },
  mobileLayout() { return MOBILE.on ? { ...(MOBILE.portrait ? portraitParts() : mobileParts()), vw: MOBILE.vw, vh: MOBILE.vh, s: MOBILE.s, gutter: MOBILE.gutter, safe: MOBILE.safe, portrait: MOBILE.portrait, view: { ...VIEW } } : null; }, // スマホの配置(確かめ用)
  get orient() { return MOBILE.on ? (MOBILE.portrait ? 'portrait' : 'landscape') : 'pc'; }, portraitGeom, PORTRAIT,
  get unlock() { return { n: unlockN, open: openDiffs(), pending: pendingUnlock, fx: unlockFx, urlDiff: URL_DIFF }; }, goTitle, // 難易度を順に開ける(T32、確かめ用)
  showUnlockFx(id, at = performance.now() / 1000) { if (phase === 'title' && openDiffs().includes(id)) { applyDifficulty(id, true); unlockFx = { id, at, done: false }; } return unlockFx; }, // 開く演出だけをもう一度(開く状態は変えない。その難易度を選ぶ)
  get laneInfo() { return laneInfo; }, get camAnchor() { return camAnchor(); }, // レーンの見える先・160 BPM の 8 分の間(CSS px)、プレイヤーを映す高さ(T27)
};
