// モックの調整値。仕様は docs/spec/combat.md(9 章に一覧)。「仮」の値は触って調整してよい。
// 画面に出す版の番号(N-20、設計書 2 章)。版を上げる時はこの 1 行だけを替える
export const GAME_VERSION = '0.0.10';
// スマホの配置で描く細かさ。画面(main.js)とタッチの部品(input.js)の 2 枚とも同じ値にする
export const phoneDpr = () => Math.min(CONFIG.phoneDpr, window.devicePixelRatio || 1);
export const CONFIG = {
  // 判定オフセット(ms)。正の値 = 入力を「遅れて押しがち」とみなして早めに補正する
  // ゲーム中に [ / ] で ±5ms 調整でき、localStorage に保存される
  offsetMs: 0,
  // 出力遅延(getOutputTimestamp / outputLatency)を自動で差し引くか
  autoLatency: true,

  phoneDpr: 2, // スマホの配置で描く細かさの上限(端末は 3 のことが多い。塗る量を減らす、版 0.0.9)。?dpr=1〜3

  leadIn: 1.5, // 開始から曲頭までの秒数

  // 判定窓(秒, ±)。BPM で変えない
  windowBeat: 0.100, // 刻みの窓 W(リリースはこの releaseScale 倍 = ±140 ms)
  windowAccent: 0.050, // アクセントの窓
  // 段階の境目(秒)と係数
  gradePerfect: 0.025,
  gradeGreat: 0.050,
  gradeCoef: { PERFECT: 1.0, GREAT: 0.8, GOOD: 0.5 },
  releaseScale: 1.4, // リリースの段階の境目 = 攻撃の境目 × これ(35 / 70 / 140 ms)。1 で攻撃と同じ
  // 連打対策(0 にすると対策なしの動き)
  accentLockMs: 450, // (標準 450、D100。前の方式 ?rules=groove は 350)ノーツ外(拍外)の直後この ms はアクセントを取れない。標準ではその間にアクセントの 50 ms 以内で押すと刻み(GOOD)、前の方式では一番近い刻みで判定し直す
  mergeMs: 15, // まとまりの最初の攻撃の入力からこの ms 以内の攻撃の入力は 1 回にまとめる

  // ダメージ
  baseDamage: 10,
  bonusA: 0.5, // 倍率 = 1 + a * sqrt(n) + G
  grooveMax: 0, // ノリ G = grooveMax × min(1, s / grooveFull)。s は刻み・アクセントで +1、拍外で半分、被弾で 0。0 で切れる(標準 0、前の方式 1.5)
  grooveFull: 16,
  offBeatRate: 0.05, // 前の方式(B / A)の拍外のダメージ率
  sectionRate: 2.0, // チャンス区間の倍率
  // 拍外(ノーツ外)の扱い。'notes' = ノーツ外方式(標準、D91):コンボと n を 0、m +1、ダメージ = 基礎 × 倍率
  //   'B' = 前の方式(n −1・コンボ維持・5%、?rules=groove)/ 'A' = コンボと n を 0・5%(?offbeat=a)
  offBeatMode: 'notes',
  // ノーツ外方式の値(combat 3.3)。倍率 = max(multMin, 1 + a√n + G − p)、p = offPenaltyK × √max(0, m − 猶予)
  offPenaltyK: 0.15, // ノーツ外の罰の係数(ユーザー決定で 0.15)。0 で罰なし
  offGrace: 'sqrtN', // 猶予(Q9 仮 ①):'sqrtN' = √(ノーツ数)。数を入れるとその回数
  multMin: 0.01, // 倍率の下限(ユーザー決定 Q20 で 0.1 → 0.01)
  // 拍の強さ(ユーザー決定 Q19、D106):刻みのダメージに小節の中の位置で係数。4 拍の小節は {拍: 係数}、4 拍でない小節は 1 拍目だけ。
  //   8 分の裏・拍の外の刻みノート・アクセント・リリースは 1.0。null で切れる
  beatWeights: { 1: 2.0, 3: 1.5 },
  // 連打の連鎖(ユーザー決定 Q20、D107・D110):連打のノーツ外(一番近いノーツがもう取ってあった)のとき、前の chainWindowMs に出した連打のノーツ外の数 k で m を 2^k(上限 chainMax)増やす。ずれのノーツ外はいつも +1。0 で切れる
  chainWindowMs: 1000,
  chainMax: 4,
  chainSkipNearMs: 150, // 取り違え(D116):連打のノーツ外でも、押した時刻の ±この ms にまだ取っていないノーツがあれば +1 で k に数えない。0 で切れる
  earlyGoodMs: 150, // 早押し(D117):刻みは早い側をこの ms まで GOOD(遅い側は windowBeat のまま)。使用済みのノーツの先、この ms までの未使用のノーツを取る。0 で切れる(ノーツ外方式だけ)
  offResetN: true, // ノーツ外で n も 0 に戻す(Q12 仮 ①)。false = コンボの数字だけ 0
  offDamageCoef: 0.5, // ノーツ外のダメージ = 基礎 × これ × 倍率 × 区間倍率(GOOD と同じ 0.5。combat 0.15、D93)
  offDecayCombo: 0, // コンボがこの数続くたびに m −1(0 = 減らない、Q14 ①。② の案は 8)
  accentGoodMiss: true, // アクセントを 50〜100 ms 外したら刻み(GOOD)にしてアクセント位置を使用済みに(D93)。false = 前の方式(一番近い刻みで判定し直す)
  // 掛け合いのカウンター(callresponse 3 章、D128、仮):その 1 撃 = 基礎 × これ × 段階 × 倍率 × 区間。大成功は MP +mpPerAccent
  counterGreat: 20, // 避けて押した(大成功、COUNTER!!)。D131 で 5 → 10、D145 で 12、D214 で 15、D243 で 20(T33e)
  counterOk: 2, // 当たったが押した(成功、COUNTER)
  counterFinisher: { great: 20, ok: 4 }, // 相手が大技(tankshadow、サビの頭)のときだけの倍率(D135、仮)
  // 緑のノーツ(callresponse 3b 章、D186・D187、仮):シアンのカウンター以外の着弾の拍。押さなくてよい
  greenNotes: true, // false で緑のノーツを作らない(比べる用)
  // 避ける番と攻撃する番を分ける(tempo 0 章、D230〜D236)。'new' = 敵の番は緑だけ・こちらの番はボスが撃たない。'old' = 前の流れ(?tempo=old、比べる用)
  tempo: 'new',
  grazePx: 24, // かすり:着弾の範囲の外、縁から 24 px 以内(D232、仮)
  grazeMp: 8, // かすり 1 回の MP。番の終わりにまとめて入れる(D232、仮)
  // 攻撃回数(ストック)(stock.md、D205〜D208、仮)。?rules=notesout で stockMode false(前のノーツ外方式)
  stockMode: true,
  stockNoteBonus: 1.5, // 連打区域の中でノーツに合わせた時の倍率
  stockOffCoef: 0.5, // 区域の外のストックの攻撃 = 基礎 × これ × 倍率 × 区間(D213 で 0.3、D219 で 0.5 に戻した)
  zoneScale: 0.35,
  // 立つ場所で火力が変わる(版 0.0.10、N-41。仮)
  guardPos: { x: 600, y: 430 }, guardR: 70, guardRate: 1.2, // 防御の位置(タンクのすぐ後ろ):中ではノーツに合わせた攻撃 × guardRate
  areaMode: 'near', // ボーナスの場所をまく所:'near' = 敵の近く(近接)/ 'far' = 敵から遠く(遠隔、?area=far)
  areaR: 36, areaSec: 5, // 円の半径・出ている秒
  areaRate: 1, // 円の中で攻撃が当たった時の追加の攻撃 = 基礎 × これ × 倍率 × 区間 × アビリティの MP の割合。難易度ごとの値は DIFF_PRESETS
  zoneEmptyCoef: 0.5, // 連打区域でストックが 0 の押し = 基礎 × これ(倍率・区間・1.5 倍はかけない。版 0.0.10、N-42)
  // N-33・N-34(版 0.0.8、設計書 2 章。決まり D91・D205 を替える):ノーツの外の押しでも、ストックか MP が残ればコンボを切らない。
  //  ストック ≥ 1 → 1 使う、0 なら MP を offMpCost 使う。ダメージ = 基礎 × stockOffCoef × 区間(表示の倍率はかけない = × 1.0)。
  //  両方 0 なら前のとおり切れる。ボスの HP 0 の後は被弾も含めて切れない。?offkeep=off で前の決まり(D91・D205 のまま)
  offKeep: true,
  offMpCost: 4, // ストック 0 のときのノーツ外の押し 1 回の MP(アビリティの費用 40 の 1/10、仮。曲と譜面がボットで見る)
  // 版 0.0.4 の大きさ(V004-design 1 章)。絵だけ大きくする(当たり・BOSS_R・playerRadius は変えない)
  bossScale: 2.0, // ボスの絵の倍率(?boss=1.0〜2.2、N-12。版 0.0.6 で 1.6 → 2.0、N-24)
  meScale: 1.4, // 自キャラの絵の倍率(?me=1.0〜2.0、N-13)
  allySize: 1, // 味方(自機・タンク)の平たい絵の背の倍率(?allysize=0.8〜1.5、版 0.0.7 設計書 1.3。?ally=old には効かない)
  // カメラ(V004-design 1.3・1.4・3.4)
  lowView: 0.15, // アビリティを押している間の視点の下げ(床の縦の縮み)の最大。0 で切れる(?low=0〜0.3、N-14)
  lowSec: 1.2, // 下がり切るまでの秒(?lowsec=0.2〜5)
  // 版 0.0.5 の水平線が見えるカメラ(N-21、設計書 1.3・1.7)。押している間だけ寝る。tiltOff で 0.0.4 の床の縦の縮み(lowView)に戻す
  tilt: 1, // 傾きの上限 0〜1(?tilt=0〜1。?tilt=off で tiltOff)
  tiltOff: false,
  horizon: 0.15, // 傾き 1 の時の水平線の高さ(窓の上からの割合、?horizon=0.05〜0.45)。小さいほど浅く寝る(版 0.0.6 で 0.22 → 0.15、N-28)
  tiltSec: 1.2, // いちばん寝るまでの秒(?tiltsec=0.2〜5)
  tiltFov: 60, // 縦の視野角(度、?tiltfov=30〜100)
  // 版 0.0.6 の狙う段(N-23、D252):寝た後、ゆっくり敵の方へ寄りながらズームする
  aim: 1, // 狙う強さの上限 0〜1(?aim=0〜1。0 で 0.0.5 の形)
  aimZoom: 1.3, // いちばん寄った時の大きさ(?aimzoom=1〜1.8)
  aimSec: 2.5, // 寄り切るまでの秒(?aimsec=0.5〜6)
  bossFit: 0.86, // 横向きで予兆の無い間、ボスを入れるためにプレイヤーを下げて映してよい一番下の高さ(窓の上からの割合。ふだんは 0.70、D182)。null で切れる(?bossfit=off、N-6)
  // ※ 設計書 1.3 の 0.58 は向きが逆(58 % に上げると上に映る所が狭まりボスが入らない)ので、ねらいに合わせて 0.86(縦と同じ)にした(V004-7 の報告)
  punch: 1, // カメラの寄せの倍率(?punch=0〜2。0 で切れる)
  juice: true, // 版 0.0.4 の演出(V004-design 3 章:止め・つぶれ・吸い込み・寄せ・撃破の流れ・撃破の音)。?juice=off で 0.0.3 と同じ見せ方(比べる用)
  hitStopMs: { counter: 60, counterFin: 80, rushFinish: 80, break: 100, breakTele: 60 }, // フィールドの絵だけ止める長さ(3.1)
  zoneGraceMs: 300, // 区域の名残(D250、N-11):連打区域の始まりの前と終わりの後この ms の押しは、敵の番でも罰(D238)を当てず何もしない。0 で切れる(?zonegrace=0〜600)
  zoneHitStopMs: 40, // 区域の押しのヒットストップ(フィールドの演出だけ、D224、仮) // 区域の攻撃力 = 1 発 × 使った数 × これ(D220)
  counterRed: 4, // 押して当たらなかった(大成功、COUNTER!)
  counterRedOk: 1, // 押したが当たった(成功)
  mpPerRed: 2, // 大成功の MP
  // ボーナスノーツ(combat 6 章「ボーナスの貯め」、D189・D190、仮)
  bonusMpCost: 0, // 使う MP(D194 で 30 → 0。MP 補正もかけない)
  bonusMpGain: 10, // ◎ の窓で離せた時に増える MP(D194 で 8、D196 で 10、仮)
  bonusPower: 10, // ◎ の窓で離した時の威力(基礎ダメージの倍数、× 段階の係数)
  abilityJust: 15, // ジャストリリースの威力(基礎ダメージの倍数、× 段階の係数)
  abilityQuarter: 6, // 4 分リリース
  abilityLoose: 2, // 拍外リリース(段階の係数なし)
  phaseChargeBase: 0.5, // フェーズの貯めの威力補正 = base + MP × perMp
  phaseChargePerMp: 0.01,

  // プレイヤー
  playerHp: 100,
  playerSpeed: 230, // px/s
  playerRadius: 12, // 移動・ぶつかりの大きさ(被弾の判定には使わない)
  hitRadius: 0, // 被弾の当たり半径。0 = 中心の 1 点
  invulnTime: 0.5, // 被弾後の無敵(秒)

  // MP
  mpMax: 100,
  mpRegenDelay: 2.0, // 被弾後この秒数は時間回復しない
  mpRegenPerSec: 0.5, // 時間回復(刻みで MP が貯まるとき)
  mpRegenPerSecNoBeat: 8, // 刻み MP を切ったときの時間回復
  mpPerBeat: 1.5, // T33(D239):敵の番のノーツの MP が無くなった分。1 → 1.5。刻み(PERFECT / GREAT)が当たるたび。URL ?mpbeat=0 で下の 4 つとも 0
  mpPerGood: 0, // 刻みが GOOD のとき
  mpPerBeatEnemyTurn: 8, // 掛け合いの敵の番のノーツ(PERFECT / GREAT)。上限 mpBeatCap は同じ(callresponse 2 章、D127 → D138 で 4 → D142 で 8、仮)
  mpPerHoldPart: 4, // 敵の番の長押しは押し始め +4・離す時 +4(D142)
  mpPerAccent: 4,
  mpPerOff: -1, // 攻撃の拍外(0 未満にはしない)
  mpBeatCap: 65, // 刻みで貯められる MP の上限(アクセント・時間回復は上限なし)。0 = 上限なし(combat 5 の「刻みだけの MP の上限」)
  abilityCost: 40, // 通常の貯め

  countdownBeats: 4, // 一時停止から再開するときのカウントダウン(4 分の拍の数)

  // 難易度(combat 10 章、D115)。'easy' = やさしい / 'normal' = ふつう。値は DIFF_PRESETS、選ぶのは applyDifficulty
  difficulty: 'normal',
  hurtScale: 1, // 被弾のダメージ = 攻撃の damage × これ
  smallAttackScale: 0.2, // やさしいの「こちらの番の 1 拍の攻撃」は被弾 × これ(切り上げ)、コンボと n は切れない(D150)
};

// 入力の割り当て(input.md 1 章)。keyboard の値は KeyboardEvent.code。gamepad は次段階
export const BINDINGS = { keyboard: null, gamepad: {} };
// キーボードの割り当て(1 か所の表)
export const KEYS = {
  up: ['ArrowUp', 'KeyW'],
  down: ['ArrowDown', 'KeyS'],
  left: ['ArrowLeft', 'KeyA'],
  right: ['ArrowRight', 'KeyD'],
  attack: ['KeyZ', 'Space', 'KeyJ'],
  ability: ['KeyX', 'KeyK'],
  pause: ['Escape'],
  confirm: ['Enter'],
  restart: ['KeyR'],
  offsetDown: ['BracketLeft'],
  offsetUp: ['BracketRight'],
  mute: ['KeyM'], // 音の入 / 切(?mute=1 と同じ)
  songPrev: ['ArrowLeft', 'KeyA'], // タイトルで曲を選ぶ(版 0.0.8。ほかの画面では何もしない。移動の役とは別に送る)
  songNext: ['ArrowRight', 'KeyD'],
  diffPrev: ['ArrowUp', 'KeyW'], // タイトルで難易度を選ぶ
  diffNext: ['ArrowDown', 'KeyS'],
};
BINDINGS.keyboard = KEYS;

// 譜面チャンネルの意味(docs/spec/chart.md 2 章)
export const CHANNELS = {
  bonusPos: '11', // アクセント位置
  release: '12', // ジャストリリースの拍
  // 21〜29 は全レーン「敵の攻撃の着弾」。オブジェクト番号 = attacks.json のキー
  // LN 51〜59 は全レーン「貯めフェーズ」
  section: '31', // チャンス区間 01=開始 02=終了
};

// 刻みで MP が貯まる仕組みが入っているか
export const beatMpOn = () => CONFIG.mpPerBeat > 0 || CONFIG.mpPerGood > 0 || CONFIG.mpPerAccent > 0;
export const mpRegenRate = () => (beatMpOn() ? CONFIG.mpRegenPerSec : CONFIG.mpRegenPerSecNoBeat);

// ルールの組み合わせ(?rules= と ?mp=)。runBot の opts.rules / opts.mp でも使う
export const RULE_PRESETS = {
  notes: { offBeatMode: 'notes', grooveMax: 0, grooveFull: 16, accentLockMs: 450, offPenaltyK: 0.15, accentGoodMiss: true, beatWeights: { 1: 2.0, 3: 1.5 }, chainWindowMs: 1000, stockMode: true }, // 標準(D91・D205)
  notesout: { offBeatMode: 'notes', grooveMax: 0, grooveFull: 16, accentLockMs: 450, offPenaltyK: 0.15, accentGoodMiss: true, beatWeights: { 1: 2.0, 3: 1.5 }, chainWindowMs: 1000, stockMode: false }, // T30 の前のノーツ外方式(ストックなし。比べる用)
  groove: { stockMode: false, offBeatMode: 'B', grooveMax: 1.5, grooveFull: 16, accentLockMs: 350, offPenaltyK: 0, accentGoodMiss: false, beatWeights: null, chainWindowMs: 0 }, // 前の方式(v0.13 まで、T1b)
};
export const MP_PRESETS = {
  std: { mpRegenPerSec: 0.5, mpPerAccent: 4, mpPerOff: -1, mpBeatCap: 65 }, // 標準(D89)
  a: { mpRegenPerSec: 0, mpPerAccent: 3, mpPerOff: -2, mpBeatCap: 0 }, // 比べる A 案
};
export function applyPreset(rules, mp) {
  if (rules && RULE_PRESETS[rules]) Object.assign(CONFIG, RULE_PRESETS[rules]);
  if (mp && MP_PRESETS[mp]) Object.assign(CONFIG, MP_PRESETS[mp]);
}

// 難易度ごとの値(combat 10 章の表)。ノーツ外・連打の罰・MP・拍の強さ・予兆は同じ
export const DIFF_PRESETS = {
  normal: { gradePerfect: 0.025, gradeGreat: 0.050, windowBeat: 0.100, windowAccent: 0.050, earlyGoodMs: 150, hurtScale: 1, invulnTime: 0.5, hurtKeepsCombo: false, areaRate: 1, zoneEmptyCoef: 0.5 }, // areaRate:ボーナスの場所を 1 曲で全部取っても、合計がボスの HP の 15 % まで(版 0.0.10)
  easy: { gradePerfect: 0.035, gradeGreat: 0.070, windowBeat: 0.130, windowAccent: 0.070, earlyGoodMs: 180, hurtScale: 0.5, invulnTime: 1.0, hurtKeepsCombo: false, areaRate: 0.7, zoneEmptyCoef: 0.5 }, // 仮
  // VeryEasy(combat 10 章、D198〜D202、仮):境目 45 / 90 / 160(早い側 200)、被弾 × 0.25・無敵 1.5 秒・どの被弾でもコンボと n は切れない
  veryeasy: { gradePerfect: 0.045, gradeGreat: 0.090, windowBeat: 0.160, windowAccent: 0.090, earlyGoodMs: 200, hurtScale: 0.25, invulnTime: 1.5, hurtKeepsCombo: true, areaRate: 0.55, zoneEmptyCoef: 0.4 }, // 区域の空の攻撃は 4(5 だと毎秒 15 回の連打で HP の 5 % を超える)
};
export const DIFF_ORDER = ['veryeasy', 'easy', 'normal']; // タイトルの並び
export const DIFF_LABEL = { veryeasy: 'VeryEasy', easy: 'Easy', normal: 'Normal' }; // 表示名(仮に英語、Q37)
export const isEasyLike = (d = CONFIG.difficulty) => d === 'easy' || d === 'veryeasy'; // やさしい側の決まり(小さな攻撃・減った分を白く)を使う難易度
const DIFF_KEY = 'mockDifficulty';
export function applyDifficulty(d, save = false) {
  if (!DIFF_PRESETS[d]) return;
  Object.assign(CONFIG, DIFF_PRESETS[d]); CONFIG.difficulty = d;
  if (save) try { localStorage.setItem(DIFF_KEY, d); } catch {}
}
// 難易度を順に開ける(combat 10 章、D227・D228)。mockUnlock = 開いた数 1〜3(読めなければ 1 = VeryEasy だけ)
const UNLOCK_KEY = 'mockUnlock';
export function loadUnlock() {
  let n = 1;
  try { const v = parseInt(localStorage.getItem(UNLOCK_KEY), 10); if (v >= 1 && v <= DIFF_ORDER.length) n = v; } catch {}
  return n;
}
export function saveUnlock(n) { try { localStorage.setItem(UNLOCK_KEY, String(n)); } catch {} }
// ?diff= で選んだ難易度(開いていなくても選べる。その時は開く状態を変えない)。無ければ null
export function urlDifficulty() {
  const q = (new URLSearchParams(location.search).get('diff') || '').toLowerCase();
  return DIFF_PRESETS[q] ? q : null;
}
// 最初の難易度:?diff= > localStorage(開いている物だけ)> VeryEasy。?unlock=all / reset で開く状態を書き換える
export function loadDifficulty() {
  const u = (new URLSearchParams(location.search).get('unlock') || '').toLowerCase();
  if (u === 'all') saveUnlock(DIFF_ORDER.length);
  if (u === 'reset') { saveUnlock(1); try { localStorage.setItem(DIFF_KEY, 'veryeasy'); } catch {} }
  const open = DIFF_ORDER.slice(0, loadUnlock());
  let d = 'veryeasy';
  try { const v = localStorage.getItem(DIFF_KEY); if (open.includes(v)) d = v; } catch {}
  applyDifficulty(urlDifficulty() || d);
}

// URL で切り替える値(?rules=groove、?mp=a、?offbeat=a、?mpbeat=0)
export function applyUrlParams() {
  const q = new URLSearchParams(location.search);
  applyPreset((q.get('rules') || '').toLowerCase(), (q.get('mp') || '').toLowerCase());
  const ob = q.get('offbeat');
  if (ob) CONFIG.offBeatMode = ob.toUpperCase() === 'A' ? 'A' : ob.toLowerCase() === 'b' ? 'B' : 'notes';
  if ((q.get('tempo') || '').toLowerCase() === 'old') CONFIG.tempo = 'old'; // ?tempo=old:前の流れ(敵の番の長押し・こちらの番の 1 拍。T33 の比べる用)
  if ((q.get('green') || '').toLowerCase() === 'off') CONFIG.greenNotes = false; // ?green=off:敵の番の緑も消す(案 A を試す)
  { const d = Number(q.get('dpr')); if (d >= 1 && d <= 3) CONFIG.phoneDpr = d; } // ?dpr=1〜3:スマホの細かさの上限(重さの確かめ用)
  CONFIG.mute = q.get('mute') === '1'; // ?mute=1:全体の音量を 0(タイミング・判定は普段どおり。自動の確かめはこれで)
  if ((q.get('area') || '').trim().toLowerCase() === 'far') CONFIG.areaMode = 'far'; // ?area=far:ボーナスの場所を遠隔の形で(版 0.0.10)
  applyV004Params(q);
  if ((q.get('offkeep') || '').trim().toLowerCase() === 'off') CONFIG.offKeep = false; // ?offkeep=off:前の決まり(0.0.7 と同じ。版 0.0.8 設計書 2.1)
  if (q.get('mpbeat') === '0') { CONFIG.mpPerBeat = 0; CONFIG.mpPerGood = 0; CONFIG.mpPerAccent = 0; CONFIG.mpPerOff = 0; }
}

// 版 0.0.4 の URL で試せる値(設計書 V004-design 0 章)。読めない値・範囲の外は既定値のまま / 端に寄せる
export const urlNum = (q, name, def, lo, hi) => { const v = q.get(name); if (v === null || v.trim() === '') return def; const n = Number(v); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : def; };
export function applyV004Params(q) {
  CONFIG.zoneGraceMs = urlNum(q, 'zonegrace', CONFIG.zoneGraceMs, 0, 600);
  CONFIG.bossScale = urlNum(q, 'boss', CONFIG.bossScale, 1, 2.2);
  CONFIG.meScale = urlNum(q, 'me', CONFIG.meScale, 1, 2);
  CONFIG.allySize = urlNum(q, 'allysize', CONFIG.allySize, 0.8, 1.5);
  CONFIG.lowView = urlNum(q, 'low', CONFIG.lowView, 0, 0.3);
  CONFIG.lowSec = urlNum(q, 'lowsec', CONFIG.lowSec, 0.2, 5);
  const bf = (q.get('bossfit') || '').toLowerCase();
  CONFIG.bossFit = bf === 'off' || bf === '0' ? null : urlNum(q, 'bossfit', CONFIG.bossFit, 0.7, 0.92);
  CONFIG.punch = urlNum(q, 'punch', CONFIG.punch, 0, 2);
  if ((q.get('juice') || '').toLowerCase() === 'off') { CONFIG.juice = false; CONFIG.punch = 0; }
  applyV005Params(q);
}
// 版 0.0.5 の URL の値(設計書 1.7):読めない値・範囲の外は既定値に戻す
const urlStrict = (q, name, def, lo, hi) => { const v = q.get(name); if (v === null || v.trim() === '') return def; const n = Number(v); return Number.isFinite(n) && n >= lo && n <= hi ? n : def; };
export function applyV005Params(q) {
  const tl = (q.get('tilt') || '').trim().toLowerCase();
  CONFIG.tiltOff = tl === 'off';
  CONFIG.tilt = CONFIG.tiltOff ? 0 : urlStrict(q, 'tilt', CONFIG.tilt, 0, 1);
  CONFIG.horizon = urlStrict(q, 'horizon', CONFIG.horizon, 0.05, 0.45);
  CONFIG.tiltSec = urlStrict(q, 'tiltsec', CONFIG.tiltSec, 0.2, 5);
  CONFIG.tiltFov = urlStrict(q, 'tiltfov', CONFIG.tiltFov, 30, 100);
  CONFIG.aim = urlStrict(q, 'aim', CONFIG.aim, 0, 1); // 版 0.0.6(設計書 1.4)
  CONFIG.aimZoom = urlStrict(q, 'aimzoom', CONFIG.aimZoom, 1, 1.8);
  CONFIG.aimSec = urlStrict(q, 'aimsec', CONFIG.aimSec, 0.5, 6);
}

// 手動オフセットは入力の種類ごと(input.md 2 章)。CONFIG.offsetMs は今使っている種類の値(useOffsetOf で切り替える)
const LS_KEY = 'mockOffsetMs';
CONFIG.offsets = { keyboard: 0, touch: 0, gamepad: 0 };
CONFIG.offsetSource = 'keyboard';
export function loadOffset() {
  try {
    const v = localStorage.getItem(LS_KEY);
    if (v !== null) {
      if (v.trim().startsWith('{')) Object.assign(CONFIG.offsets, JSON.parse(v));
      else CONFIG.offsets.keyboard = parseInt(v, 10) || 0; // 前の形(数 1 つ)はキーボードの値に
    }
  } catch {}
  const q = new URLSearchParams(location.search).get('offset');
  if (q !== null) for (const k of Object.keys(CONFIG.offsets)) CONFIG.offsets[k] = parseInt(q, 10) || 0;
  CONFIG.offsetMs = CONFIG.offsets[CONFIG.offsetSource];
}
export function useOffsetOf(source) {
  if (!(source in CONFIG.offsets)) return;
  CONFIG.offsetSource = source; CONFIG.offsetMs = CONFIG.offsets[source];
}
export function saveOffset() {
  CONFIG.offsets[CONFIG.offsetSource] = CONFIG.offsetMs;
  try { localStorage.setItem(LS_KEY, JSON.stringify(CONFIG.offsets)); } catch {}
}
