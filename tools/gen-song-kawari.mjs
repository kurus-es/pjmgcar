// テスト曲 kawari(版 0.0.2、作業 V002-4。設計書 work/V002-design.md の 5・6 章)を作る
// 使い方: node tools/gen-song-kawari.mjs        … 譜面(kawari.bms)と attacks.json だけ
//         node tools/gen-song-kawari.mjs --wav  … 音(bar_000.wav〜bar_083.wav)も作り直す。同じ種なら何度作っても同じ音
// 出力先: songs/kawari/
//
// 作りの芯(設計書 5.5):番の表 TURN_TABLE を「1 か所」に持ち、そこから
//   (1) BMS の ch32(番の切り替え)、(2) 小節ごとの曲調(敵の番 = 未来っぽい / こちらの番 = 8 ビット)
// の両方を決める。だから番と曲調は必ずそろう(番の替わり目 = 小節の頭 = シアンのカウンターの拍)。
// 1 小節 = 1 本の WAV(その小節の全部の音を混ぜた物。モノラル・16 ビット・22050 Hz)を、ch01 でその小節の頭に置く。
// 2 つの曲調で同じ物:BPM・調・和音・旋律の音の高さ・太鼓の骨組み(1・3 拍のキック、2・4 拍のスネア)。違うのは音色と飾り。
// 版 0.0.4(N-15):こちらの番も、低音と太鼓は敵の番と同じ音色のまま。8 ビットにするのは上の声(旋律・和音のアルペジオ・アクセントの blip・番の頭の合図)だけ。
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = join(root, 'songs', 'kawari');
mkdirSync(outDir, { recursive: true });

// ---------- 曲の形(設計書 5.2・5.3)----------
const BPM = 136;
const BEAT = 60 / BPM; // 0.441 秒
const BAR = BEAT * 4; // 1.765 秒
const LAST = 83; // 小節 0〜83
const SEED = 20261209; // 乱数の種(これを変えない限り、何度作っても同じ音)

// ---------- 番の表(ここだけが番の正本。設計書 5.4)----------
// 部ごとに [最初の小節, 番の並び]。E = 敵の番(未来っぽい)、P = こちらの番(8 ビット)、数字は小節数
const TURN_TABLE = [
  { part: 'A', from: 1, seq: ['E2', 'P2', 'E2', 'P2', 'E2', 'P2', 'E2', 'P2'] }, // 1〜16
  { part: 'B', from: 17, seq: ['E2', 'P2', 'E2', 'P2', 'E2', 'P2', 'E2', 'P2'] }, // 17〜32
  { part: 'C', from: 33, seq: ['E2', 'P2', 'E2', 'P2', 'E2', 'P2', 'E4'] }, // 33〜48(48 は貯めフェーズ)
  { part: 'S', from: 49, seq: Array.from({ length: 32 }, (_, i) => (i % 2 ? 'E1' : 'P1')) }, // サビ 49〜80
  { part: 'END', from: 81, seq: ['P3'] }, // 終わり 81〜83(83 は締めの 1 打だけ)
];
// 表から小節ごとの番と部を作る(0 小節目はカウント = 番なし)
const BARS = [{ m: 0, part: 'COUNT', turn: null, turnHead: false, turnLen: 0 }];
const TURN_STARTS = []; // [{ m, kind: 'E' | 'P', len }]
for (const p of TURN_TABLE) {
  let m = p.from;
  for (const s of p.seq) {
    const kind = s[0], len = +s.slice(1);
    TURN_STARTS.push({ m, kind, len });
    for (let i = 0; i < len; i++) BARS.push({ m: m + i, part: p.part, turn: kind, turnHead: i === 0, turnLen: len, inTurn: i });
    m += len;
  }
}
if (BARS.length !== LAST + 1 || BARS.some((b, i) => b.m !== i)) throw new Error('番の表が 0〜83 小節を埋めていない');
// 小節ごとの曲調:敵の番 = future、こちらの番・カウント・終わり = 8bit(設計書 5.5)
const styleOf = (m) => (BARS[m].turn === 'E' ? 'future' : '8bit');

// ---------- 和音(設計書 5.3 の例のとおり)----------
const CH = { Am: [57, 60, 64], F: [53, 57, 60], C: [48, 52, 55], G: [55, 59, 62], Em: [52, 55, 59], Dm: [50, 53, 57], Bb: [46, 50, 53], E: [52, 56, 59] };
const pairs = (list) => list.flatMap((c) => [c, c]);
const CHORDS = [
  'Am', // 0(カウント、鳴らさない)
  ...pairs(['Am', 'F', 'C', 'G', 'Am', 'F', 'C', 'G']), // A 1〜16
  ...pairs(['F', 'G', 'Em', 'Am', 'Dm', 'Em', 'F', 'G']), // B 17〜32
  ...pairs(['Dm', 'Am', 'Bb', 'E', 'Dm', 'Am', 'Bb', 'E']), // C 33〜48
  ...Array.from({ length: 7 }, () => ['F', 'G', 'Em', 'Am']).flat(), 'Dm', 'Dm', 'E', 'E', // サビ 49〜80(最後の 4 小節は Dm・E)
  'Dm', 'E', 'Am', // 終わり 81〜83
];
if (CHORDS.length !== LAST + 1) throw new Error('和音の数が小節の数と合わない');

// ---------- 譜面のイベント ----------
// 1 拍 = 12 スロット(16 分 = 3、3 連 8 分 = 4)。4/4 の小節は 48 スロット
const SPB = 12;
const events = []; // { m, slot, ch, val }
const ev = (m, slot, ch, val) => events.push({ m, slot, ch, val });

// ch32:番の表から(01 = 敵の番、02 = こちらの番)
for (const t of TURN_STARTS) ev(t.m, 0, '32', t.kind === 'E' ? '01' : '02');

// ch01:1 小節 = 1 本の WAV を小節の頭に(#WAV01〜、36 進 2 桁)
const wavId = (m) => (m + 1).toString(36).toUpperCase().padStart(2, '0');
for (let m = 0; m <= LAST; m++) ev(m, 0, '01', wavId(m));

// こちらの番の小節(終わりの 83 は締めの 1 打だけ)
const isP = (m) => BARS[m].turn === 'P';
const SABI = (m) => BARS[m].part === 'S';
// 連打区域(ch33 で明示。設計書 5.4 の勧め:チャンス区間の最後のこちらの番の小節)
const ZONES = [16, 32, 55, 63, 71, 79];
// チャンス区間(ch31。01 と 02 が同じ拍に重ならないよう 1 小節ずつ空ける)[始まりの小節, 終わりの小節の次]
const CHANCES = [[15, 17], [31, 33], [49, 56], [57, 64], [65, 72], [73, 80]];
// アクセント(ch11、こちらの番だけ。R15)。3 連の位置(4 分の 147 ms 後・8 分の 73 ms 前)に置く:A・B・C メロ・終わりは 1 小節 2 個(slot 16・40)、
// サビは 4 個(slot 4・16・28・40)。16 分ずらし(4 分の 110 ms 前)だと、4 分だけ押す σ40 のボットがたまたま取り、長い曲で n が貯まって 刻みだけ < 4 分 になったため。この表から太鼓(3 連のタム)も作る(R6)
const accentSlots = (m) => (!isP(m) || m === LAST ? [] : SABI(m) ? [4, 16, 28, 40] : [16, 40]);
// 刻みノートの飾り(16 分、1.75 拍):サビのこちらの番で、連打区域でない小節(R18。3 連のアクセントから 50 ms より離れた 16 分は 9・21・33・45 だけ)
const decoSlots = (m) => (SABI(m) && isP(m) && !ZONES.includes(m) ? [21] : []);

for (let m = 1; m <= LAST; m++) {
  if (!isP(m)) continue;
  if (m === LAST) { ev(m, 0, '13', '01'); continue; } // 締めの 1 打
  for (let s = 0; s < 48; s += 6) ev(m, s, '13', '01'); // 4 分・8 分(番の頭 = カウンターの拍にもある、R17)
  for (const s of decoSlots(m)) ev(m, s, '13', '01');
  for (const s of accentSlots(m)) ev(m, s, '11', '01');
}
// 貯めフェーズ(ch51、48 小節の頭 → 49 小節の頭)、ジャストリリース(ch12、49 小節の頭 = 大技の着弾 = カウンター、R7)
ev(48, 0, '51', '01'); ev(49, 0, '51', '01');
ev(49, 0, '12', '01');
for (const [a, b] of CHANCES) { ev(a, 0, '31', '01'); ev(b, 0, '31', '02'); }
// サビの区域(1 小節のこちらの番)は 2 拍目の頭から:番の頭はシアンのカウンターなので、区域の 8 分の連打でカウンターが取れないように
const zoneStart = (m) => (SABI(m) ? 12 : 0);
for (const z of ZONES) { ev(z, zoneStart(z), '33', '01'); ev(z + 1, 0, '33', '02'); }

// ---------- 2P 側:敵の攻撃(着弾の拍)。値 = attacks.json のキー ----------
// 決まり(chart.md 4 章・tempo 0 章・設計書 5.4):
//  - 着弾は敵の番だけ + こちらの番の始まりの拍(シアンのカウンター、R14)。予兆はその敵の番の中で出し始める(R25)
//    → 予兆 3 拍の攻撃は番の 3 拍目(0 から数えて)以降、予兆 4 拍は 4 拍目以降に着弾
//  - 着弾の間 0.4 秒以上(R3。136 BPM の 1 拍 = 0.44 秒)、同時の予兆 3 つまで(R2)、狙う攻撃(01・02・03)は 1 つの番に 1 つまで・全体の 15 % まで(R19)
//  - 大移動(0E 二つの安全地帯、予兆 7 拍)は全体の 5〜15 %、予兆の間にほかの着弾なし(R21)。2 小節の敵の番の最後の拍(7 拍目)に置く
//  - 大技 0A(予兆 16 拍)は 45 小節の頭から予兆、49 小節の頭に着弾(= 貯めの終わり = カウンター × 20)。47 小節の 2・3 拍目は着弾なし(R4)
//  - 曲の前半は易しく、新しい形は最初は単独で(R9)
// 2 小節の敵の番は、番の頭からの拍(0〜7)で書く。8 = 次のこちらの番の頭(カウンター)
const MELO_ATK = {
  1: [[3, '0C'], [7, '0B'], [8, '04']], // A:縦なぎ・横なぎ → カウンター足元爆発
  5: [[7, '0E'], [8, '09']], // ◎ 二つの安全地帯(大移動 1)→ 十字
  9: [[4, '06'], [6, '07'], [8, '08']], // 左の帯・右の帯 → 外周
  13: [[3, '01'], [5, '0C'], [7, '0B'], [8, '04']], // 追尾★(狙う)・縦なぎ・横なぎ → 足元爆発
  17: [[7, '0E'], [8, '09']], // B:◎(大移動 2)→ 十字
  21: [[3, '0D'], [8, '04']], // 連鎖爆発(3〜6 拍に 4 つ)→ 足元爆発
  25: [[3, '0B'], [5, '07'], [7, '0C'], [8, '08']], // 横なぎ・右の帯・縦なぎ → 外周
  29: [[7, '0E'], [8, '09']], // ◎(大移動 3)→ 十字
  33: [[4, '06'], [6, '07'], [7, '03'], [8, '08']], // C:左右の帯・扇薙ぎ★ → 外周
  37: [[7, '0E'], [8, '04']], // ◎(大移動 4)→ 足元爆発
  41: [[3, '01'], [4, '05'], [6, '0C'], [7, '0B'], [8, '09']], // 追尾★・ドーナツ・縦なぎ・横なぎ → 十字
  45: [[3, '0C'], [6, '0B'], [9, '08'], [16, '0A']], // 4 小節の敵の番:大技 0A の予兆の間に 3 つ、49 の頭に大技(カウンター × 20)
};
// サビの 1 小節の敵の番:4 拍目(3、予兆 3 拍)に 1 つと、次のこちらの番の頭のカウンター(予兆 3〜4 拍)
const SABI_E = [50, 52, 54, 56, 58, 60, 62, 64, 66, 68, 70, 72, 74, 76, 78, 80];
const SABI_ATK = ['0C', '0B', '0C', '05', '01', '0C', '0B', '05', '0B', '0C', '02', '0B', '05', '0C', '0B', '0C'];
const SABI_CNT = ['09', '04', '08', '09', '04', '08', '09', '04', '08', '09', '04', '08', '09', '04', '08', '09'];
const ATK = []; // [小節, 拍(小節の中), キー]
for (const [m0, list] of Object.entries(MELO_ATK)) for (const [b, id] of list) ATK.push([+m0 + Math.floor(b / 4), b % 4, id]);
SABI_E.forEach((m, i) => { ATK.push([m, 3, SABI_ATK[i]]); ATK.push([m + 1, 0, SABI_CNT[i]]); });
let lane = 0;
for (const [m, b, id] of ATK.sort((x, y) => x[0] - y[0] || x[1] - y[1])) ev(m, b * SPB, ['21', '22', '23'][lane++ % 3], id);

// ---------- attacks.json ----------
// 攻撃は今のテスト曲(songs/test/attacks.json)の種類を使い回す(新しい攻撃は作らない)。0A だけ予兆を 16 拍に(設計書 5.4)
// ボス HP は設計書 6.2 の決め方で測った値(tools/song-qa.mjs kawari の「ボス HP」の行)
const BOSS = { name: 'Phase Warden', hp: 39864, hpEasy: 20191, hpVeryEasy: 11142, breakLook: 'broken' };
const ATTACKS = {
  '01': { name: '追尾サークル', shape: 'circle', at: 'player', radius: 80, telegraph: 3, damage: 15 },
  '02': { name: 'ビーム', shape: 'line', from: 'boss', aim: 'player', width: 80, length: 1900, telegraph: 3, damage: 20 },
  '03': { name: '扇薙ぎ', shape: 'fan', from: 'boss', aim: 'player', angle: 70, radius: 600, telegraph: 4, damage: 20 },
  '04': { name: '足元爆発', shape: 'circle', at: 'boss', radius: 200, telegraph: 4, damage: 25 },
  '05': { name: 'ドーナツ', shape: 'donut', at: 'boss', inner: 340, outer: 1900, telegraph: 3, damage: 25 },
  '06': { name: '左の帯', shape: 'rect', rect: [150, 0, 380, 1250], telegraph: 4, damage: 30 },
  '07': { name: '右の帯', shape: 'rect', rect: [670, 0, 380, 1250], telegraph: 4, damage: 30 },
  '08': { name: '外周', shape: 'donut', at: [600, 700], inner: 380, outer: 1900, telegraph: 3, damage: 20 },
  '09': { name: '十字', shape: 'cross', at: [600, 700], width: 150, length: 1500, telegraph: 4, damage: 20 },
  '0A': { name: 'メテオ(タンクの後ろへ)', shape: 'tankshadow', length: 400, width: 160, telegraph: 16, damage: 80 },
  '0B': { name: '横なぎ', shape: 'line', from: [0, 760], angleDeg: 0, width: 140, length: 1200, telegraph: 3, damage: 20 },
  '0C': { name: '縦なぎ', shape: 'line', from: [600, 0], angleDeg: 90, width: 140, length: 1250, telegraph: 3, damage: 20 },
  '0D': { name: '連鎖爆発', shape: 'seq', stepBeats: 1, telegraph: 3, damage: 15, parts: [240, 480, 720, 960].map((x) => ({ shape: 'circle', at: [x, 860], radius: 110 })) },
  '0E': { name: '二つの安全地帯', shape: 'safezone', safe: [[300, 625, 150], [900, 625, 150]], telegraph: 7, damage: 25 },
};
const attacksJson = {
  boss: BOSS,
  song: { grid: '4-8', notes: 'chart' },
  arenaNote: '座標はフィールド内 1200x1250(camera 1 章、D156)。ボスは (600,160)、タンクは (600,360)、自機の始まりは (600,540)。攻撃は songs/test と同じ種類(0A の予兆だけ 16 拍)。作り直しは tools/gen-song-kawari.mjs',
  attacks: ATTACKS,
};
writeFileSync(join(outDir, 'attacks.json'), JSON.stringify(attacksJson, null, 2) + '\n');

// ---------- BMS の書き出し ----------
{
  const lines = [
    '*---------------------- HEADER FIELD',
    '#PLAYER 1', '#GENRE MOCK', '#TITLE Kawari Test Beat', '#ARTIST generated', `#BPM ${BPM}`,
    '#PLAYLEVEL 1', '#RANK 3', '#LNTYPE 1',
    ...Array.from({ length: LAST + 1 }, (_, m) => `#WAV${wavId(m)} bar_${String(m).padStart(3, '0')}.wav`),
    '', '*---------------------- MAIN DATA FIELD',
  ];
  const byKey = new Map();
  for (const e of events) {
    const k = `${String(e.m).padStart(3, '0')}${e.ch}`;
    if (!byKey.has(k)) byKey.set(k, []);
    byKey.get(k).push(e);
  }
  for (const k of [...byKey.keys()].sort()) {
    const L = Array(48).fill('00');
    for (const e of byKey.get(k)) {
      if (L[e.slot] !== '00') throw new Error(`同じ所に 2 つ:${k} slot ${e.slot}`); // 同じ小節・同じチャンネルは 1 行(chart 1 章)
      L[e.slot] = e.val;
    }
    // 使う slot の最大公約数で行を短くする(読みやすく)
    const used = L.map((v, i) => (v === '00' ? 0 : i)).filter((i) => i > 0);
    const gcd = (a, b) => (b ? gcd(b, a % b) : a);
    const step = used.reduce((a, i) => gcd(a, i), 48);
    lines.push(`#${k}:${L.filter((_, i) => i % step === 0).join('')}`);
  }
  writeFileSync(join(outDir, 'kawari.bms'), lines.join('\r\n') + '\r\n');
}

// =====================================================================
// 音(--wav の時だけ)
// =====================================================================
const SR = 22050;
const TAIL = 0.3; // 1 本の長さは 1 小節 + 0.3 秒まで(設計書 5.5)
const END_TAIL = 2.0; // 83 小節(締めの 1 打)の尾
const mtof = (n) => 440 * 2 ** ((n - 69) / 12);
// 小節ごとの乱数(小節の番号と種だけで決まる。作る順に関係なく同じ音)
function rngFor(m, salt = 0) {
  let x = (SEED ^ Math.imul(m + 1, 0x9e3779b1) ^ Math.imul(salt + 7, 0x85ebca6b)) >>> 0 || 1;
  return () => { x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0; return x / 4294967296; };
}

// ---------- 旋律(2 つの曲調で同じ音の高さ)----------
// 部ごとに別のリズム・音域。同じ部の前半と後半も別の旋律(乱数の種が小節ごとに違い、リズムの型も入れ替える)
// リズムの型:[16 分の位置, 長さ(16 分)]
const RHY = {
  A: [[[0, 3], [4, 2], [6, 2], [8, 6]], [[0, 2], [2, 2], [4, 4], [10, 2], [12, 4]], [[2, 2], [4, 2], [6, 2], [8, 4], [12, 2], [14, 2]], [[0, 6], [8, 2], [10, 2], [12, 4]]],
  B: [[[0, 2], [2, 2], [4, 2], [6, 2], [8, 3], [11, 1], [12, 4]], [[0, 4], [4, 2], [6, 2], [8, 2], [10, 2], [12, 2], [14, 2]], [[0, 3], [3, 3], [6, 2], [8, 2], [10, 2], [12, 4]], [[0, 2], [2, 4], [6, 2], [8, 4], [12, 4]]],
  C: [[[0, 2], [2, 2], [4, 2], [6, 2], [8, 2], [10, 2], [12, 2], [14, 2]], [[0, 1], [2, 1], [3, 1], [4, 2], [6, 2], [8, 1], [10, 1], [11, 1], [12, 4]], [[0, 3], [3, 1], [4, 2], [6, 2], [8, 3], [11, 1], [12, 2], [14, 2]], [[0, 2], [2, 2], [4, 1], [5, 1], [6, 2], [8, 8]]],
  S: [[[0, 3], [3, 3], [6, 2], [8, 2], [10, 2], [12, 4]], [[0, 2], [2, 2], [4, 4], [8, 3], [11, 3], [14, 2]], [[0, 2], [2, 1], [3, 3], [6, 2], [8, 4], [12, 2], [14, 2]], [[0, 4], [4, 2], [6, 2], [8, 2], [10, 2], [12, 4]]],
  END: [[[0, 4], [4, 4], [8, 8]], [[0, 16]], [[0, 16]]],
};
// 音域の中心(MIDI)。B は上がっていく、サビが一番高い
const CENTER = (m) => { const b = BARS[m]; if (b.part === 'A') return 66; if (b.part === 'B') return 67 + (m - 17) * 0.35; if (b.part === 'C') return 71; if (b.part === 'S') return 77; return 72; };
const SCALE = [0, 2, 3, 5, 7, 8, 10]; // A の自然短音階(A からの距離)
function scaleFor(chord) { // 和音に合わせて音階を少し変える(E は G#、Bb は B♭)
  const s = SCALE.map((x) => (x + 9) % 12); // A=9 を基準に 12 音の名前へ
  if (chord === 'E') return s.map((x) => (x === 7 ? 8 : x));
  if (chord === 'Bb') return s.map((x) => (x === 11 ? 10 : x));
  return s;
}
const nearestIn = (pcs, target) => { let best = null; for (let n = 40; n <= 96; n++) if (pcs.includes(n % 12) && (best === null || Math.abs(n - target) < Math.abs(best - target))) best = n; return best; };
const MELODY = []; // MELODY[m] = [{ step, len, note }]
{
  let prev = 64;
  for (let m = 0; m <= LAST; m++) {
    const b = BARS[m];
    if (m === 0 || m === 48 || m === LAST) { MELODY[m] = []; continue; } // カウント・貯めフェーズ・締めの 1 打は旋律なし
    const r = rngFor(m, 1);
    const part = b.part;
    const types = RHY[part];
    // 前半と後半で型の並びを入れ替える(同じ所のくり返しにしない)
    const half = part === 'A' ? (m >= 9 ? 1 : 0) : part === 'B' ? (m >= 25 ? 1 : 0) : part === 'C' ? (m >= 41 ? 1 : 0) : part === 'S' ? (m >= 65 ? 1 : 0) : 0;
    const k = part === 'END' ? m - 81 : ((m - (part === 'S' ? 49 : 1)) % 2) * 1 + half * 2;
    const rh = types[k % types.length];
    const chord = CHORDS[m], tones = CH[chord].map((n) => n % 12), sc = scaleFor(chord);
    const center = CENTER(m);
    const notes = [];
    rh.forEach(([step, len], i) => {
      const strong = step % 4 === 0;
      let target = prev + (center - prev) * 0.35 + (r() - 0.5) * 6;
      if (i === rh.length - 1 && (m % 2 === 0 || part === 'S')) target = center - 2 + r() * 3; // 句の終わりは落ち着く所へ
      const note = strong ? nearestIn(tones, target) : nearestIn(sc, prev + Math.sign(target - prev) * (1 + Math.floor(r() * 2)));
      notes.push({ step, len, note });
      prev = note;
    });
    MELODY[m] = notes;
  }
}

// ---------- 音の部品 ----------
function makeBuf(sec) { return new Float32Array(Math.ceil(sec * SR)); }
// 帯域を抑えたのこぎり波・矩形波(PolyBLEP)。未来っぽい音色用
function polyblep(t, dt) { if (t < dt) { t /= dt; return t + t - t * t - 1; } if (t > 1 - dt) { t = (t - 1) / dt; return t * t + t + t + 1; } return 0; }
// 状態つきの 2 次の低域通過(Chamberlin の状態変数フィルター)
function svf() { let lp = 0, bp = 0; return (x, fc, q = 0.7) => { const f = 2 * Math.sin(Math.PI * Math.min(fc, SR / 6) / SR); const hp = x - lp - q * bp; bp += f * hp; lp += f * bp; return lp; }; }
// 4 ビットに丸めた音量(8 ビットの音色。16 段)
const q16 = (v) => Math.round(Math.max(0, Math.min(1, v)) * 15) / 15;
// 雑音(15 ビットの LFSR。8 ビットの太鼓)
function lfsr(short = false) { let s = 1; return () => { const bit = (s ^ (s >> (short ? 6 : 1))) & 1; s = (s >> 1) | (bit << 14); return s & 1 ? 1 : -1; }; }
const at = (sec) => Math.round(sec * SR);

// 1 音を足す(osc(phase, i) は -1〜1、env(tRel) は音量)
function addVoice(buf, t0, dur, freq, osc, env, gain = 1) {
  const i0 = at(t0), n = Math.min(buf.length - i0, at(dur));
  let ph = 0; const dph = freq / SR;
  for (let i = 0; i < n; i++) { buf[i0 + i] += osc(ph, dph, i) * env(i / SR) * gain; ph += dph; if (ph >= 1) ph -= 1; }
}
const ADSR = (a, d, s, len, r) => (t) => (t < a ? t / a : t < a + d ? 1 - (1 - s) * (t - a) / d : t < len ? s : t < len + r ? s * (1 - (t - len) / r) : 0);

// ---------- 8 ビットの小節 ----------
function render8bit(m, buf) {
  const b = BARS[m], chord = CHORDS[m], r = rngFor(m, 2);
  const duty = b.part === 'C' ? 0.125 : b.part === 'B' || b.part === 'S' ? 0.25 : 0.5;
  const pulse = (d) => (ph) => (ph < d ? 1 : -1);
  const tri = (ph) => { const v = ph < 0.5 ? 4 * ph - 1 : 3 - 4 * ph; return Math.round(v * 7.5) / 7.5; }; // 三角波も 16 段
  const step16 = BEAT / 4;
  const noise = lfsr(), noiseS = lfsr(true);
  const quantEnv = (env) => (t) => q16(env(t));
  if (m === 0) { // カウント:4 つ打ちの雑音
    for (let k = 0; k < 4; k++) { const t0 = k * BEAT, e = quantEnv((t) => Math.exp(-t * 22)); const i0 = at(t0); for (let i = 0; i < at(0.18); i++) buf[i0 + i] += noise() * e(i / SR) * (k === 0 ? 0.5 : 0.35); }
    return;
  }
  if (m === LAST) { // 締めの 1 打:Am の和音(矩形波、上の声)+ 敵の番と同じ音色の低音(のこぎり波の A、低域通過)・キック・クラッシュ。尾 2 秒
    for (const n of CH.Am) addVoice(buf, 0, END_TAIL, mtof(n + 12), pulse(0.25), quantEnv((t) => Math.exp(-t * 1.8)), 0.14);
    const bass = new Float32Array(buf.length), saw = (ph, dph) => 2 * ph - 1 - polyblep(ph, dph);
    addVoice(bass, 0, END_TAIL, mtof(33), saw, (t) => Math.exp(-t * 1.5), 0.5);
    { const f = svf(); for (let i = 0; i < bass.length; i++) buf[i] += f(bass[i], 180 + 1400 * Math.exp(-(i / SR) * 3), 0.35) * 0.9; }
    { let ph = 0; for (let i = 0; i < at(0.35); i++) { const t = i / SR, f = 42 + 120 * Math.exp(-t * 28); ph += f / SR; buf[i] += Math.sin(2 * Math.PI * ph) * Math.exp(-t * 7) * 0.8; } }
    { const nz = rngFor(m, 4); let lp = 0; for (let i = 0; i < at(END_TAIL); i++) { const n = nz() * 2 - 1; lp += (n - lp) * 0.5; buf[i] += (n - lp) * Math.exp(-(i / SR) * 2.2) * 0.2; } }
    return;
  }
  void noiseS;
  // 版 0.0.4(N-15):こちらの番もベース・太鼓は敵の番と同じ音色(renderFuture の低音・太鼓)で、ここで足すのは上の声だけ
  //   = 旋律・和音のアルペジオ・アクセントの blip・番の頭の合図。8 ビットの上の声はやまびこに送らない(乾いた音)
  renderFuture(m, buf, { upper: false });
  function blip8(t0, note, g = 0.25) { addVoice(buf, t0, 0.1, mtof(note), pulse(0.5), quantEnv((t) => Math.exp(-t * 30)), g); }
  // アクセントの所には必ず音(R6):3 連 = 矩形波のタム(blip)。16 分ずらしの所は renderFuture のキック
  for (const s of accentSlots(m)) { const t0 = s / SPB * BEAT; if (s % 3 !== 0) blip8(t0, CH[chord][0] + 12, 0.2); }
  // 番の頭(敵の番から替わった所)= 8 ビットの上がるアルペジオ(32 分で和音を 2 オクターブ駆け上がる。前の版の雑音のクラッシュの代わり)
  if (b.turnHead) { const up = [...CH[chord], ...CH[chord].map((n) => n + 12), CH[chord][0] + 24].map((n) => n + 12); up.forEach((n, k) => addVoice(buf, k * step16 / 2, step16 / 2, mtof(n), pulse(0.25), quantEnv((t) => 0.9 - t * 6), 0.13)); }
  // 和音:速いアルペジオ(32 分で和音の音を回す。矩形波 12.5 %)。番の頭の合図と重ねない
  const ar = [...CH[chord], CH[chord][0] + 12].map((n) => n + 12);
  for (let k = b.turnHead ? 8 : 0; k < 32; k++) addVoice(buf, k * step16 / 2, step16 / 2, mtof(ar[k % ar.length]), pulse(0.125), quantEnv((t) => 0.7 - t * 4), 0.06);
  // 旋律:矩形波(部ごとにデューティ 12.5・25・50 %)。音量は 16 段
  for (const { step, len, note } of MELODY[m]) {
    const d = len * step16;
    addVoice(buf, step * step16, d + 0.05, mtof(note), pulse(duty), quantEnv(ADSR(0.005, 0.08, 0.7, d * 0.92, 0.05)), 0.17);
  }
  void r;
}

// ---------- 未来っぽい小節 ----------
function renderFuture(m, buf, { upper = true } = {}) { // upper = false:低音と太鼓だけ(こちらの番。上の声は render8bit が足す)
  const b = BARS[m], chord = CHORDS[m], r = rngFor(m, 3);
  const len = buf.length / SR, step16 = BEAT / 4;
  const dry = new Float32Array(buf.length), send = new Float32Array(buf.length); // send = やまびこ(遅れの帰り)へ送る
  const saw = (ph, dph) => 2 * ph - 1 - polyblep(ph, dph);
  const sine = (ph) => Math.sin(2 * Math.PI * ph);
  // 拍ごとに音量を下げる揺れ(ポンプ)
  const pump = (t) => 1 - 0.55 * Math.exp(-((t % BEAT) / BEAT) * 7);
  // 面:のこぎり波を少しずらして重ね(±7 セント)、低域通過 1600 Hz
  if (upper) {
    const pad = new Float32Array(buf.length);
    const notes = CH[chord].map((n) => n + 12);
    for (const n of notes) for (const dt of [-7, 0, 7]) addVoice(pad, 0, len, mtof(n) * 2 ** (dt / 1200), saw, ADSR(0.08, 0.2, 0.8, BAR - 0.05, 0.25), 0.05);
    const f = svf(); for (let i = 0; i < pad.length; i++) { const t = i / SR; dry[i] += f(pad[i], 1300 + 500 * Math.sin(2 * Math.PI * t / BAR)) * pump(t); }
  }
  // うなる低音:のこぎり波の 8 分、低域通過の周波数が 8 分ごとに開いて閉じる
  {
    const bass = new Float32Array(buf.length), root = CH[chord][0] - 12;
    for (let k = 0; k < 8; k++) { const n = k % 4 === 3 ? root + 7 : k === 6 ? root + 12 : root; addVoice(bass, k * BEAT / 2, BEAT / 2, mtof(n), saw, ADSR(0.004, 0.1, 0.75, BEAT / 2 - 0.02, 0.02), 0.5); }
    const f = svf(); for (let i = 0; i < bass.length; i++) { const t = i / SR, tb = (t % (BEAT / 2)) / (BEAT / 2); dry[i] += f(bass[i], 180 + 1400 * Math.exp(-tb * 5), 0.35) * 0.9; }
  }
  // 16 分のアルペジオ(正弦波 + 少しのこぎり)→ やまびこへ
  if (upper) {
    const ar = [...CH[chord], CH[chord][1] + 12].map((n) => n + 24);
    for (let k = 0; k < 16; k++) addVoice(send, k * step16, step16 * 1.5, mtof(ar[(k * 3) % ar.length]), (ph, dph) => sine(ph) * 0.8 + saw(ph, dph) * 0.2, (t) => Math.exp(-t * 14), 0.08 * (k % 4 === 0 ? 1.2 : 0.85));
  }
  // 旋律:のこぎり波 2 本(±10 セント)+ ビブラート、低域通過 2800 Hz → 乾いた音とやまびこへ
  if (upper) {
    const lead = new Float32Array(buf.length);
    for (const { step, len: l, note } of MELODY[m]) {
      const d = l * step16, f0 = mtof(note);
      for (const dt of [-10, 10]) {
        const i0 = at(step * step16), n = Math.min(lead.length - i0, at(d + 0.12)); let ph = 0;
        const env = ADSR(0.02, 0.1, 0.8, d * 0.95, 0.12);
        for (let i = 0; i < n; i++) { const t = i / SR, fr = f0 * 2 ** (dt / 1200) * (1 + 0.006 * Math.sin(2 * Math.PI * 5.5 * t) * Math.min(1, t * 4)), dph = fr / SR; lead[i0 + i] += saw(ph, dph) * env(t) * 0.1; ph += dph; if (ph >= 1) ph -= 1; }
      }
    }
    const f = svf(); for (let i = 0; i < lead.length; i++) { const y = f(lead[i], 2800); dry[i] += y; send[i] += y * 0.45; }
  }
  // 太鼓の骨組み(2 つの曲調で同じ):1・3 拍のキック、2・4 拍のスネア。未来っぽい音色(正弦波の落ちるキック・雑音 + 音程のスネア)
  const nz = rngFor(m, 4);
  const kick = (t0, g = 0.8) => { const i0 = at(t0); let ph = 0; for (let i = 0; i < at(0.35) && i0 + i < dry.length; i++) { const t = i / SR, f = 42 + 120 * Math.exp(-t * 28); ph += f / SR; dry[i0 + i] += Math.sin(2 * Math.PI * ph) * Math.exp(-t * 7) * g; } };
  const snare = (t0, g = 0.45) => { const i0 = at(t0); let lp = 0; for (let i = 0; i < at(0.25) && i0 + i < dry.length; i++) { const t = i / SR, n = nz() * 2 - 1; lp += (n - lp) * 0.5; const v = ((n - lp) * Math.exp(-t * 16) + Math.sin(2 * Math.PI * 190 * t) * 0.6 * Math.exp(-t * 28)) * g; dry[i0 + i] += v; send[i0 + i] += v * 0.3; } };
  const hat = (t0, g = 0.06) => { const i0 = at(t0); let prev = 0; for (let i = 0; i < at(0.05) && i0 + i < dry.length; i++) { const t = i / SR, n = nz() * 2 - 1; dry[i0 + i] += (n - prev) * Math.exp(-t * 80) * g; prev = n; } };
  if (m === 48) { // 貯めフェーズ:4 つ打ち + スネアの連打(8 分 → 16 分)+ 上がる雑音と音程
    for (let k = 0; k < 4; k++) kick(k * BEAT);
    for (let k = 0; k < 8; k++) snare(k * BEAT / 4 + 0, 0.18 + k * 0.025);
    for (let k = 0; k < 8; k++) snare(2 * BEAT + k * BEAT / 4, 0.3 + k * 0.03);
    { const f = svf(); for (let i = 0; i < at(BAR); i++) { const t = i / SR; dry[i] += f(nz() * 2 - 1, 300 + 3000 * (t / BAR) ** 2, 0.3) * 0.2 * (t / BAR); } }
    { let ph = 0; for (let i = 0; i < at(BAR); i++) { const t = i / SR, fr = mtof(52) * 2 ** (2 * t / BAR); ph += fr / SR; ph %= 1; send[i] += saw(ph, fr / SR) * 0.08 * (t / BAR); } }
  } else {
    kick(0); kick(2 * BEAT); snare(BEAT); snare(3 * BEAT);
    for (let k = 0; k < 16; k++) hat(k * step16, k % 2 ? 0.03 : 0.06);
    for (const s of decoSlots(m)) hat(s / SPB * BEAT, 0.08); // 刻みの飾り(こちらの番のサビだけ)
    for (const s of accentSlots(m)) if (s % 3 === 0) kick(s / SPB * BEAT, 0.6); // 16 分ずらしのアクセント(今の表には無い。R6 の備え)
  }
  // 番の頭(こちらの番から替わった所):下へ落ちる正弦波の「ザップ」
  if (upper && b.turnHead) { let ph = 0; for (let i = 0; i < at(0.5); i++) { const t = i / SR, fr = 1800 * Math.exp(-t * 6) + 80; ph += fr / SR; ph %= 1; send[i] += Math.sin(2 * Math.PI * ph) * Math.exp(-t * 5) * 0.12; } }
  // やまびこ:3/16 拍の遅れ、帰り 0.4。小節 + 0.3 秒で切れる(下でフェード)
  const D = at(BEAT * 0.75);
  const wet = new Float32Array(buf.length);
  for (let i = 0; i < buf.length; i++) { const back = i >= D ? wet[i - D] : 0; wet[i] = send[i] + back * 0.4; }
  for (let i = 0; i < buf.length; i++) buf[i] += dry[i] + send[i] * 0.7 + (i >= D ? wet[i - D] * 0.55 : 0);
  void r;
}

if (process.argv.includes('--wav')) {
  let total = 0, peak = 0;
  for (let m = 0; m <= LAST; m++) {
    const sec = m === LAST ? END_TAIL : BAR + TAIL;
    const buf = makeBuf(sec);
    if (styleOf(m) === 'future') renderFuture(m, buf); else render8bit(m, buf);
    // 終わりの 0.08 秒をフェード(尾を 1 小節 + 0.3 秒で切る)、音量をそろえ、割れないよう柔らかく丸める
    const fade = at(0.08);
    for (let i = 0; i < buf.length; i++) {
      let v = buf[i] * (i > buf.length - fade ? (buf.length - i) / fade : 1);
      v = 0.92 * Math.tanh(v * 0.95);
      buf[i] = v;
      peak = Math.max(peak, Math.abs(v));
    }
    const bytes = writeWav(join(outDir, `bar_${String(m).padStart(3, '0')}.wav`), buf);
    total += bytes;
  }
  console.log(`wav ${LAST + 1} 本・合計 ${(total / 1048576).toFixed(2)} MB・最大値 ${peak.toFixed(3)}`);
}
function writeWav(path, samples) {
  const n = samples.length, buf = Buffer.alloc(44 + n * 2);
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + n * 2, 4); buf.write('WAVE', 8);
  buf.write('fmt ', 12); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(SR, 24); buf.writeUInt32LE(SR * 2, 28); buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34);
  buf.write('data', 36); buf.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) buf.writeInt16LE(Math.round(Math.max(-1, Math.min(1, samples[i])) * 32767), 44 + i * 2);
  writeFileSync(path, buf);
  return buf.length;
}

// ---------- 波形の確かめ(--check。音は鳴らさず、数で見る。設計書 5.5 の最後)----------
//  形(モノラル・16 ビット・22050 Hz)・長さ・小節の頭のずれ(BMS の ch01 の時刻と、WAV の最初の音)・最大値(割れない)・
//  全部の大きさ・曲の長さ・曲調が番の表どおりか(明るさ = 1 つ前との差の大きさ ÷ 音の大きさ。8 ビットは角ばった波で明るい)
if (process.argv.includes('--check')) {
  const { readFileSync, statSync } = await import('node:fs');
  const { parseBMS } = await import(new URL('../src/bms.js', import.meta.url));
  const chart = parseBMS(readFileSync(join(outDir, 'kawari.bms'), 'utf8'));
  let total = 0, peak = 0, clip = 0, maxHeadDiff = 0, maxOnset = 0, bad = [], endSec = 0;
  const rows = [];
  for (let m = 0; m <= LAST; m++) {
    const name = `bar_${String(m).padStart(3, '0')}.wav`, f = readFileSync(join(outDir, name));
    total += statSync(join(outDir, name)).size;
    const ch = f.readUInt16LE(22), sr = f.readUInt32LE(24), bits = f.readUInt16LE(34), n = f.readUInt32LE(40) / 2;
    if (ch !== 1 || sr !== SR || bits !== 16) bad.push(`${name} の形 ${ch}ch・${sr} Hz・${bits} bit`);
    const s = new Float32Array(n); for (let i = 0; i < n; i++) s[i] = f.readInt16LE(44 + i * 2) / 32768;
    const e = chart.bgm.find((x) => x.wav === wavId(m));
    const headDiff = Math.abs(e.time - m * BAR); maxHeadDiff = Math.max(maxHeadDiff, headDiff);
    let on = 0; while (on < n && Math.abs(s[on]) < 0.02) on++; maxOnset = Math.max(maxOnset, on / SR);
    // low = 200 Hz の 1 次の低域通過を通した大きさ(低音とキック)。版 0.0.4 から、2 つの曲調で近いはず
    let pk = 0, sum = 0, dsum = 0, low = 0, lsum = 0; const ka = 1 - Math.exp(-2 * Math.PI * 200 / SR);
    for (let i = 0; i < n; i++) { const a = Math.abs(s[i]); pk = Math.max(pk, a); if (a >= 32767 / 32768) clip++; low += (s[i] - low) * ka; if (i < at(BAR)) { sum += s[i] * s[i]; lsum += low * low; if (i) dsum += (s[i] - s[i - 1]) ** 2; } }
    peak = Math.max(peak, pk);
    const len = n / SR; endSec = Math.max(endSec, e.time + len);
    if (m !== LAST && len > BAR + TAIL + 1e-3) bad.push(`${name} の長さ ${len.toFixed(3)} 秒(1 小節 + 0.3 秒まで)`);
    rows.push({ m, style: styleOf(m), bright: Math.sqrt(dsum / Math.max(1e-12, sum)), low: Math.sqrt(lsum / at(BAR)) });
  }
  // 明るさの境目:2 つの曲調の値の間(敵の番の最大と、こちらの番の最小)。版 0.0.4(N-15)から低音・太鼓が同じ音色なので重なってよい(記録だけ)
  const fut = rows.filter((r) => r.style === 'future').map((r) => r.bright), b8 = rows.filter((r) => r.style === '8bit' && r.m !== 0 && r.m !== LAST).map((r) => r.bright);
  const th = (Math.max(...fut) + Math.min(...b8)) / 2;
  const wrongBright = rows.filter((r) => r.m !== 0 && r.m !== LAST && ((r.bright > th) !== (r.style === '8bit')));
  // 曲調が替わる小節の頭(番の表から)
  const changes = []; for (let m = 1; m <= LAST; m++) if (styleOf(m) !== styleOf(m - 1)) changes.push(m);
  console.log(`| 確かめ | 結果 |\n| --- | --- |`);
  console.log(`| 形 | モノラル・16 ビット・${SR} Hz が ${LAST + 1 - bad.filter((x) => x.includes('の形')).length} / ${LAST + 1} 本 |`);
  console.log(`| 曲の長さ(最後の小節の頭 + その音の長さ) | ${endSec.toFixed(2)} 秒(${Math.floor(endSec / 60)} 分 ${(endSec % 60).toFixed(1)} 秒) |`);
  console.log(`| 小節の頭のずれ(BMS の ch01 の時刻 − 小節 × ${BAR.toFixed(4)} 秒) | 最大 ${(maxHeadDiff * 1000).toFixed(3)} ms |`);
  console.log(`| WAV の最初の音(0.02 を超える所)までの時間 | 最大 ${(maxOnset * 1000).toFixed(1)} ms(0 小節目は雑音のカウント、ほかはキック) |`);
  console.log(`| 最大値 | ${(peak * 32768).toFixed(0)} / 32767(${(20 * Math.log10(peak)).toFixed(2)} dBFS)・割れたサンプル ${clip} |`);
  console.log(`| 全部の大きさ | ${(total / 1048576).toFixed(2)} MB(${LAST + 1} 本) |`);
  console.log(`| 明るさ(未来っぽい = 敵の番) | ${Math.min(...fut).toFixed(3)}〜${Math.max(...fut).toFixed(3)} |`);
  console.log(`| 明るさ(8 ビット = こちらの番。0・83 を除く) | ${Math.min(...b8).toFixed(3)}〜${Math.max(...b8).toFixed(3)} |`);
  console.log(`| 明るさで分けた曲調が番の表と違う小節(記録) | ${wrongBright.length} 小節(境目 ${th.toFixed(3)}。重なり ${Math.max(...fut) >= Math.min(...b8) ? 'あり' : 'なし'}。低音・太鼓が同じ音色なので重なってよい) |`);
  // 低い帯の大きさ:こちらの番の平均 ÷ 敵の番の平均(貯めの 48 と 0・83 を除く)。0.8〜1.25 の外なら、替わり目で低音の大きさが跳ぶ
  const lowAvg = (st) => { const xs = rows.filter((r) => r.style === st && ![0, 48, LAST].includes(r.m)).map((r) => r.low); return xs.reduce((a, x) => a + x, 0) / xs.length; };
  const lowRatio = lowAvg('8bit') / lowAvg('future'), wrong = lowRatio < 0.8 || lowRatio > 1.25 ? [lowRatio] : [];
  console.log(`| 低い帯(200 Hz まで)の大きさ:こちらの番 ÷ 敵の番 | ${lowRatio.toFixed(3)}(0.8〜1.25 で OK)${wrong.length ? ' **NG**' : ''} |`);
  console.log(`| 曲調が替わる小節の頭(${changes.length} か所) | ${changes.join('・')} |`);
  if (bad.length) console.log('\n' + bad.join('\n'));
  process.exitCode = bad.length || wrong.length || clip ? 1 : 0;
}

console.log(`wrote kawari.bms (${events.length} events)・attacks.json to ${outDir}。番 ${TURN_STARTS.length} 回(敵 ${TURN_STARTS.filter((t) => t.kind === 'E').length}・こちら ${TURN_STARTS.filter((t) => t.kind === 'P').length})`);
