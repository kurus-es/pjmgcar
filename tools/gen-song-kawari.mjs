// 曲 kawari を作る(版 0.0.2 の V002-4 で作り、版 0.0.5 の V005-3 で落ち着いたジャズ風に作り直した。設計書 versions/0.0.5/design_0.0.5.md の 3 章)
// 使い方: node tools/gen-song-kawari.mjs        … 譜面(kawari.bms)と attacks.json だけ
//         node tools/gen-song-kawari.mjs --wav  … 音(bar_000.wav〜bar_083.wav)も作り直す。同じ種なら何度作っても同じ音
//         node tools/gen-song-kawari.mjs --check … 書き出した WAV を数で確かめる(音は鳴らさない)
// 出力先: songs/kawari/
//
// 作りの芯(版 0.0.2 の設計書 5.5):番の表 TURN_TABLE を「1 か所」に持ち、そこから
//   (1) BMS の ch32(番の切り替え)、(2) 小節ごとの曲調(敵の番 = ジャズ / こちらの番 = 8 ビット)
// の両方を決める。だから番と曲調は必ずそろう(番の替わり目 = 小節の頭 = シアンのカウンターの拍)。
// 1 小節 = 1 本の WAV(その小節の全部の音を混ぜた物。モノラル・16 ビット・22050 Hz)を、ch01 でその小節の頭に置く。
// 2 つの曲調で同じ物:BPM・調・和音・旋律の音の高さ・低音と太鼓(版 0.0.4 の N-15)。違うのは上の声の音色と飾り。
// 版 0.0.5(N-19):108 BPM。低音はウォーキングのベース(4 分)、太鼓はブラシのスネア・ライド・柔らかいキック、
//   敵の番の上の声はエレピ風の 7 度・9 度の和音とビブラフォン風の旋律(どちらも 8 分を跳ねさせる)。
//   こちらの番の上の声は 8 ビットのまま(旋律・和音のアルペジオ・アクセントの blip・番の頭の合図)で、跳ねさせない(押すノーツと同じまっすぐの 8 分)。
//   譜面の形(番・ノーツ・攻撃の並び)は拍で書いてあるので、0.0.4 のまま。速さだけが変わる。
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = join(root, 'songs', 'kawari');
mkdirSync(outDir, { recursive: true });

// ---------- 曲の形 ----------
const BPM = 108;
const BEAT = 60 / BPM; // 0.556 秒
const BAR = BEAT * 4; // 2.222 秒
const LAST = 83; // 小節 0〜83
const SEED = 20261210; // 乱数の種(これを変えない限り、何度作っても同じ音)

// ---------- 番の表(ここだけが番の正本)----------
// 部ごとに [最初の小節, 番の並び]。E = 敵の番(ジャズ)、P = こちらの番(8 ビット)、数字は小節数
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
// 小節ごとの曲調:敵の番 = jazz、こちらの番・カウント・終わり = 8bit
const styleOf = (m) => (BARS[m].turn === 'E' ? 'jazz' : '8bit');

// ---------- 和音(イ短調。7 度・9 度を足したジャズの和音)----------
// root = 和音の根の音(MIDI、旋律と 8 ビットの声の基準)、iv = 根からの音程
const CH = {
  Am9: { root: 57, iv: [0, 3, 7, 10, 14] }, Dm9: { root: 50, iv: [0, 3, 7, 10, 14] }, G13: { root: 55, iv: [0, 4, 10, 14, 21] },
  Cmaj7: { root: 48, iv: [0, 4, 7, 11, 14] }, Fmaj7: { root: 53, iv: [0, 4, 7, 11, 14] }, Bm7b5: { root: 47, iv: [0, 3, 6, 10] },
  E7b9: { root: 52, iv: [0, 4, 7, 10, 13] }, Em7: { root: 52, iv: [0, 3, 7, 10] }, Bbmaj7: { root: 46, iv: [0, 4, 7, 11, 14] },
  A7b9: { root: 57, iv: [0, 4, 7, 10, 13] },
};
const pcsOf = (c) => CH[c].iv.map((i) => (CH[c].root + i) % 12);
// 3 和音(旋律の強い拍・8 ビットのアルペジオ用):根・3 度・5 度(5 度が無い和音は 7 度)
const triad = (c) => { const { root: r, iv } = CH[c]; return [r, r + iv[1], r + (iv.includes(7) ? 7 : iv.includes(6) ? 6 : iv[2])]; };
// エレピの押さえ方:根を除いた和音の音を 55〜66 の 1 オクターブに寄せる(低音が根を弾く)
const voicing = (c) => { const { root: r, iv } = CH[c]; const pcs = [...new Set((iv.length >= 5 ? iv.slice(1) : iv).map((i) => (r + i) % 12))]; return pcs.map((pc) => 55 + ((pc - 55 % 12 + 12) % 12)).sort((a, b) => a - b); };
const pairs = (list) => list.flatMap((c) => [c, c]);
const SABI_CYCLE = ['Dm9', 'G13', 'Cmaj7', 'Fmaj7', 'Bm7b5', 'E7b9', 'Am9', 'A7b9'];
const CHORDS = [
  'Am9', // 0(カウント、鳴らさない)
  ...pairs(['Am9', 'Dm9', 'G13', 'Cmaj7', 'Fmaj7', 'Bm7b5', 'E7b9', 'Am9']), // A 1〜16
  ...pairs(['Fmaj7', 'Em7', 'Dm9', 'Cmaj7', 'Bbmaj7', 'Am9', 'Bm7b5', 'E7b9']), // B 17〜32
  ...pairs(['Dm9', 'Am9', 'Bbmaj7', 'E7b9', 'Dm9', 'Am9', 'Bbmaj7', 'E7b9']), // C 33〜48
  ...SABI_CYCLE, ...SABI_CYCLE, ...SABI_CYCLE, ...SABI_CYCLE.slice(0, 6), 'Am9', 'E7b9', // サビ 49〜80(最後は E7 で終わりへ渡す)
  'Dm9', 'E7b9', 'Am9', // 終わり 81〜83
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
// 連打区域(ch33 で明示。チャンス区間の最後のこちらの番の小節)
const ZONES = [16, 32, 55, 63, 71, 79];
// チャンス区間(ch31。01 と 02 が同じ拍に重ならないよう 1 小節ずつ空ける)[始まりの小節, 終わりの小節の次]
const CHANCES = [[15, 17], [31, 33], [49, 56], [57, 64], [65, 72], [73, 80]];
// アクセント(ch11、こちらの番だけ。R15)。3 連の位置(4 分の 1/3 拍後・8 分の 1/6 拍前)に置く:A・B・C メロ・終わりは 1 小節 2 個(slot 16・40)、
// サビは 4 個(slot 4・16・28・40)。16 分ずらしだと、4 分だけ押す σ40 のボットがたまたま取り、長い曲で 刻みだけ < 4 分 になったため(版 0.0.2)。この表から太鼓の音も作る(R6)
const accentSlots = (m) => (!isP(m) || m === LAST ? [] : SABI(m) ? [4, 16, 28, 40] : [16, 40]);
// 刻みノートの飾り(16 分、1.75 拍):サビのこちらの番で、連打区域でない小節(R18)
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
// 決まり(chart.md 4 章・tempo 0 章):
//  - 着弾は敵の番だけ + こちらの番の始まりの拍(シアンのカウンター、R14)。予兆はその敵の番の中で出し始める(R25)
//    → 予兆 3 拍の攻撃は番の 3 拍目(0 から数えて)以降、予兆 4 拍は 4 拍目以降に着弾
//  - 着弾の間 0.4 秒以上(R3。108 BPM の 1 拍 = 0.56 秒)、同時の予兆 3 つまで(R2)、狙う攻撃(01・02・03)は 1 つの番に 1 つまで・全体の 15 % まで(R19)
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
// 攻撃は今のテスト曲(songs/test/attacks.json)の種類を使い回す(新しい攻撃は作らない)。0A だけ予兆を 16 拍に
// ボス HP は版 0.0.2 の曲の設計 6.2 の決め方で測った値(tools/song-qa.mjs kawari の「ボス HP の決め方どおりの値」の行)
const BOSS = { name: 'Phase Warden', hp: 41711, hpEasy: 22803, hpVeryEasy: 11142, breakLook: 'broken' };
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
const TAIL = 0.3; // 1 本の長さは 1 小節 + 0.3 秒まで
const END_TAIL = 2.6; // 83 小節(締めの 1 打)の尾
const mtof = (n) => 440 * 2 ** ((n - 69) / 12);
const TAU = 2 * Math.PI;
// 小節ごとの乱数(小節の番号と種だけで決まる。作る順に関係なく同じ音)
function rngFor(m, salt = 0) {
  let x = (SEED ^ Math.imul(m + 1, 0x9e3779b1) ^ Math.imul(salt + 7, 0x85ebca6b)) >>> 0 || 1;
  return () => { x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0; return x / 4294967296; };
}
// 跳ねる 8 分(スウィング):拍の裏(0.5 拍)を 3 連の 3 つ目(2/3 拍)へずらす。拍の位置は拍で渡す
const swing = (beat) => { const f = beat - Math.floor(beat); return Math.abs(f - 0.5) < 1e-6 ? beat + 1 / 6 : beat; };

// ---------- 旋律(2 つの曲調で同じ音の高さ)----------
// 部ごとに別のリズム・音域。落ち着かせるため、8 分と 4 分が中心で、音の数を前の版より減らし、間を空ける
// リズムの型:[16 分の位置, 長さ(16 分)]。位置は偶数(8 分の上)だけにして、敵の番では裏を跳ねさせる
const RHY = {
  A: [[[0, 6], [6, 2], [8, 8]], [[2, 2], [4, 4], [10, 6]], [[0, 4], [6, 2], [8, 4], [12, 4]], [[0, 10], [12, 4]]],
  B: [[[0, 2], [2, 2], [4, 4], [8, 4], [12, 4]], [[0, 6], [6, 2], [8, 8]], [[2, 2], [4, 2], [6, 2], [8, 6], [14, 2]], [[0, 4], [4, 4], [8, 8]]],
  C: [[[0, 2], [2, 2], [4, 2], [6, 2], [8, 4], [12, 4]], [[0, 4], [6, 2], [8, 2], [10, 2], [12, 4]], [[2, 2], [4, 2], [6, 4], [10, 2], [12, 4]], [[0, 6], [6, 2], [8, 8]]],
  S: [[[0, 4], [4, 2], [6, 2], [8, 4], [12, 4]], [[0, 2], [2, 4], [6, 2], [8, 6], [14, 2]], [[0, 6], [6, 2], [8, 2], [10, 2], [12, 4]], [[0, 4], [4, 4], [8, 4], [12, 4]]],
  END: [[[0, 4], [4, 4], [8, 8]], [[0, 16]], [[0, 16]]],
};
// 音域の中心(MIDI)。B は上がっていく、サビが一番高い
const CENTER = (m) => { const b = BARS[m]; if (b.part === 'A') return 66; if (b.part === 'B') return 67 + (m - 17) * 0.3; if (b.part === 'C') return 70; if (b.part === 'S') return 74; return 69; };
const A_MINOR = [9, 11, 0, 2, 4, 5, 7]; // イ短調の自然短音階(12 音の名前)
// 和音に合わせて音階を変える:音階に無い和音の音(E7 の G#、Bb の B♭、A7 の C# など)を入れ、その半音隣の和音でない音を外す
function scaleFor(chord) {
  const tones = pcsOf(chord), out = new Set(A_MINOR);
  for (const t of tones) if (!out.has(t)) { for (const d of [-1, 1]) { const x = (t + d + 12) % 12; if (!tones.includes(x)) out.delete(x); } out.add(t); }
  return [...out];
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
    const chord = CHORDS[m], tones = pcsOf(chord), sc = scaleFor(chord);
    const center = CENTER(m);
    const notes = [];
    rh.forEach(([step, len], i) => {
      const strong = step % 4 === 0;
      let target = prev + (center - prev) * 0.35 + (r() - 0.5) * 5;
      if (i === rh.length - 1 && (m % 2 === 0 || part === 'S')) target = center - 2 + r() * 3; // 句の終わりは落ち着く所へ
      const note = strong ? nearestIn(tones, target) : nearestIn(sc, prev + Math.sign(target - prev) * (1 + Math.floor(r() * 2)));
      notes.push({ step, len, note });
      prev = note;
    });
    MELODY[m] = notes;
  }
}
// ウォーキングのベース(4 分 × 4):1 拍目 = 根、2・3 拍目 = 和音の音、4 拍目 = 次の小節の根へ半音で寄る音
const BASS = [];
{
  const low = (pc) => 40 + ((pc - 40 % 12 + 12) % 12); // 40(E2)〜51 の中の、その音の名前
  for (let m = 0; m <= LAST; m++) {
    const c = CHORDS[m], { root: r, iv } = CH[c], base = low(r % 12), rn = rngFor(m, 5);
    const next = low(CH[CHORDS[Math.min(LAST, m + 1)]].root % 12);
    const third = base + iv[1], fifth = base + (iv.includes(7) ? 7 : iv.includes(6) ? 6 : iv[2]);
    const b2 = rn() < 0.5 ? third : fifth;
    const b3 = b2 === third ? (rn() < 0.5 ? fifth : base + 12) : (rn() < 0.5 ? base + 12 : base + iv[3]); // iv[3] = 7 度
    const b4 = next + (rn() < 0.5 ? -1 : 1);
    BASS[m] = [base, b2, b3, b4].map((n) => (n > 58 ? n - 12 : n));
  }
}

// ---------- 音の部品 ----------
function makeBuf(sec) { return new Float32Array(Math.ceil(sec * SR)); }
// 状態つきの 2 次の低域通過(Chamberlin の状態変数フィルター)
function svf() { let lp = 0, bp = 0; return (x, fc, q = 0.7) => { const f = 2 * Math.sin(Math.PI * Math.min(fc, SR / 6) / SR); const hp = x - lp - q * bp; bp += f * hp; lp += f * bp; return lp; }; }
// 4 ビットに丸めた音量(8 ビットの音色。16 段)
const q16 = (v) => Math.round(Math.max(0, Math.min(1, v)) * 15) / 15;
// 雑音(15 ビットの LFSR。8 ビットのカウント)
function lfsr() { let s = 1; return () => { const bit = (s ^ (s >> 1)) & 1; s = (s >> 1) | (bit << 14); return s & 1 ? 1 : -1; }; }
const at = (sec) => Math.round(sec * SR);

// 1 音を足す(osc(phase, dph, i) は -1〜1、env(tRel) は音量)
function addVoice(buf, t0, dur, freq, osc, env, gain = 1) {
  const i0 = at(t0), n = Math.min(buf.length - i0, at(dur));
  let ph = 0; const dph = freq / SR;
  for (let i = 0; i < n; i++) { buf[i0 + i] += osc(ph, dph, i) * env(i / SR) * gain; ph += dph; if (ph >= 1) ph -= 1; }
}
const ADSR = (a, d, s, len, r) => (t) => (t < a ? t / a : t < a + d ? 1 - (1 - s) * (t - a) / d : t < len ? s : t < len + r ? s * (1 - (t - len) / r) : 0);

// ライドシンバル(1 本だけ作って使い回す。決まった種の雑音と、ずらした正弦波の重ね)
const RIDE = (() => {
  const n = at(1.1), out = new Float32Array(n), nz = rngFor(999, 9);
  const parts = [[3150, 1], [4220, 0.8], [5310, 0.6], [6470, 0.5], [7630, 0.35], [8340, 0.25]];
  const phs = parts.map(() => nz());
  let prev = 0, hp = 0;
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    let v = 0; parts.forEach(([f, g], k) => { v += Math.sin(TAU * (f * t + phs[k])) * g; });
    const w = nz() * 2 - 1; hp = 0.6 * (hp + w - prev); prev = w;
    out[i] = (v * 0.12 * Math.exp(-t * 4) + hp * 0.35 * Math.exp(-t * 9)) * Math.min(1, t * 2000);
  }
  return out;
})();
const addSample = (buf, smp, t0, g) => { const i0 = at(t0); for (let i = 0; i < smp.length && i0 + i < buf.length; i++) buf[i0 + i] += smp[i] * g; };

// ---------- 低音と太鼓(2 つの曲調で同じ。版 0.0.4 の N-15)----------
// straight = true:こちらの番(ライドを跳ねさせない。押すノーツと同じまっすぐの 8 分)
function renderRhythm(m, dry, send, { straight }) {
  const nz = rngFor(m, 4);
  // ウォーキングのベース:正弦波に 2・3 倍の音を少し足した、はじく音(小さなスピーカーでも聞こえるように倍音を足す)
  if (m !== 0) {
    const bass = new Float32Array(dry.length);
    BASS[m].forEach((n, k) => {
      const f = mtof(n), env = (t) => Math.min(1, t / 0.006) * Math.exp(-t * 2.2) * (t < BEAT * 0.92 ? 1 : Math.max(0, 1 - (t - BEAT * 0.92) / 0.04));
      addVoice(bass, k * BEAT, BEAT + 0.05, f, (ph) => Math.sin(TAU * ph) + 0.45 * Math.sin(2 * TAU * ph) + 0.18 * Math.sin(3 * TAU * ph), env, 0.42);
    });
    const f = svf(); for (let i = 0; i < bass.length; i++) dry[i] += f(bass[i], 900, 0.5);
  }
  // 柔らかいキック(1・3 拍)、ブラシのスネア(2・4 拍)、足のハイハット(2・4 拍)、ライド
  const kick = (t0, g = 0.6) => { const i0 = at(t0); let ph = 0; for (let i = 0; i < at(0.3) && i0 + i < dry.length; i++) { const t = i / SR, fr = 50 + 70 * Math.exp(-t * 30); ph += fr / SR; dry[i0 + i] += Math.sin(TAU * ph) * Math.exp(-t * 9) * g; } };
  const brush = (t0, g = 0.2) => { const i0 = at(t0), f = svf(); let lp = 0; for (let i = 0; i < at(0.3) && i0 + i < dry.length; i++) { const t = i / SR, n = nz() * 2 - 1; lp += (n - lp) * 0.3; const v = f(n - lp, 5000) * Math.min(1, t / 0.008) * Math.exp(-t * 12) * g; dry[i0 + i] += v; send[i0 + i] += v * 0.25; } };
  const chick = (t0, g = 0.07) => { const i0 = at(t0); let prev = 0; for (let i = 0; i < at(0.05) && i0 + i < dry.length; i++) { const t = i / SR, n = nz() * 2 - 1; dry[i0 + i] += (n - prev) * Math.exp(-t * 70) * g; prev = n; } };
  if (m === 0) { // カウント:足のハイハットとライドを 4 つ
    for (let k = 0; k < 4; k++) { chick(k * BEAT, 0.1); addSample(dry, RIDE, k * BEAT, k === 0 ? 0.32 : 0.24); }
    return;
  }
  // ブラシを回す音(拍ごとに小さく膨らむ高い雑音。ジャズの伴奏の手ざわり)
  { const f = svf(); let prev = 0; for (let i = 0; i < at(BAR) && i < dry.length; i++) { const t = i / SR, n = nz() * 2 - 1, hp = n - prev; prev = n; const ph = (t % BEAT) / BEAT; dry[i] += f(hp, 6000) * 0.018 * Math.sin(Math.PI * ph) ** 2; } }
  if (m === 48) { // 貯めフェーズ:4 つのキック + ブラシの連打(8 分 → 16 分で大きくなる)+ 上がる雑音
    for (let k = 0; k < 4; k++) kick(k * BEAT, 0.55 + k * 0.05);
    for (let k = 0; k < 4; k++) brush(k * BEAT / 2, 0.14 + k * 0.02);
    for (let k = 0; k < 8; k++) brush(2 * BEAT + k * BEAT / 4, 0.2 + k * 0.025);
    { const f = svf(); for (let i = 0; i < at(BAR); i++) { const t = i / SR; dry[i] += f(nz() * 2 - 1, 400 + 3500 * (t / BAR) ** 2, 0.3) * 0.12 * (t / BAR); } }
    addSample(dry, RIDE, 3.5 * BEAT, 0.3);
    return;
  }
  kick(0); kick(2 * BEAT, 0.5); brush(BEAT); brush(3 * BEAT); chick(BEAT); chick(3 * BEAT);
  // ライド:敵の番は「チーン、チッキ、チーン、チッキ」(2・4 拍の前の裏を跳ねさせる)、こちらの番はまっすぐの 4 分と、弱い 8 分の裏
  for (let k = 0; k < 4; k++) addSample(dry, RIDE, k * BEAT, k % 2 ? 0.26 : 0.22);
  for (const k of [1, 3]) addSample(dry, RIDE, (straight ? k - 0.5 : swing(k - 0.5)) * BEAT, 0.13);
  if (straight) for (const k of [0.5, 2.5]) addSample(dry, RIDE, k * BEAT, 0.09);
  for (const s of decoSlots(m)) addSample(dry, RIDE, s / SPB * BEAT, 0.16); // 刻みの飾り(こちらの番のサビだけ)
  for (const s of accentSlots(m)) if (s % 3 === 0) kick(s / SPB * BEAT, 0.45); // 16 分ずらしのアクセント(今の表には無い。R6 の備え)
}

// やまびこ(部屋の響きの代わり):3/4 拍の遅れ、帰り 0.3。dry と send を buf へ混ぜる
function mixOut(buf, dry, send) {
  const D = at(BEAT * 0.75);
  const wet = new Float32Array(buf.length);
  for (let i = 0; i < buf.length; i++) { const back = i >= D ? wet[i - D] : 0; wet[i] = send[i] + back * 0.3; }
  for (let i = 0; i < buf.length; i++) buf[i] += dry[i] + send[i] * 0.6 + (i >= D ? wet[i - D] * 0.35 : 0);
}

// ---------- ジャズの小節(敵の番)----------
// エレピ風(FM:正弦波を正弦波でゆらす。弾いた所が明るく、すぐ丸くなる)
function epiano(buf, t0, dur, note, g) {
  const fc = mtof(note), i0 = at(t0), n = Math.min(buf.length - i0, at(dur + 0.25));
  let pc = 0, pm = 0;
  for (let i = 0; i < n; i++) {
    const t = i / SR, idx = 1.1 * Math.exp(-t * 5) + 0.25;
    const amp = Math.min(1, t / 0.004) * Math.exp(-t * 1.4) * (t < dur ? 1 : Math.max(0, 1 - (t - dur) / 0.25));
    buf[i0 + i] += Math.sin(TAU * pc + idx * Math.sin(TAU * pm)) * amp * g + Math.sin(TAU * pc * 7) * Math.exp(-t * 40) * 0.08 * g;
    pc += fc / SR; pm += fc / SR; if (pc >= 1) pc -= 1; if (pm >= 1) pm -= 1;
  }
}
// ビブラフォン風(正弦波 + 4 倍の音、柔らかい打ち、ゆっくり消える、5 Hz のゆれ)
function vibes(buf, t0, dur, note, g) {
  const f = mtof(note), i0 = at(t0), n = Math.min(buf.length - i0, at(dur + 0.5));
  let ph = 0;
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    const amp = Math.min(1, t / 0.003) * Math.exp(-t * 1.6) * (1 - 0.28 * (0.5 + 0.5 * Math.sin(TAU * 5 * t))) * (t < dur ? 1 : Math.max(0, 1 - (t - dur) / 0.5));
    buf[i0 + i] += (Math.sin(TAU * ph) + 0.22 * Math.sin(TAU * ph * 4) * Math.exp(-t * 6)) * amp * g;
    ph += f / SR; if (ph >= 1) ph -= 1;
  }
}
// エレピの刻み(拍で:[位置, 長さ])。位置の裏は跳ねさせる
const COMP = [[[0, 1.4], [2.5, 1]], [[1.5, 0.8], [3, 0.9]], [[0, 3.4]], [[0.5, 1], [2, 0.6], [3.5, 0.5]]];
function renderJazz(m, buf) {
  const b = BARS[m], chord = CHORDS[m], r = rngFor(m, 3), step16 = BEAT / 4;
  const dry = new Float32Array(buf.length), send = new Float32Array(buf.length);
  renderRhythm(m, dry, send, { straight: false });
  // エレピの和音(7 度・9 度)。貯めフェーズ(48)は、のばした和音を小刻みにゆらして大きくする
  const voi = voicing(chord);
  if (m === 48) {
    const pad = new Float32Array(buf.length);
    for (const n of voi) epiano(pad, 0, BAR - 0.1, n, 0.07);
    for (let i = 0; i < pad.length; i++) { const t = i / SR; const v = pad[i] * (0.6 + 0.9 * t / BAR) * (1 - 0.4 * (0.5 + 0.5 * Math.sin(TAU * 7 * t))); dry[i] += v; send[i] += v * 0.3; }
  } else {
    const pat = COMP[Math.floor(r() * COMP.length)];
    const comp = new Float32Array(buf.length);
    for (const [pos, len] of pat) for (const [k, n] of voi.entries()) epiano(comp, swing(pos) * BEAT + k * 0.006, len * BEAT, n, 0.065);
    for (let i = 0; i < comp.length; i++) { dry[i] += comp[i]; send[i] += comp[i] * 0.25; }
  }
  // 旋律:ビブラフォン風。8 分の裏は跳ねさせる
  {
    const lead = new Float32Array(buf.length);
    for (const { step, len, note } of MELODY[m]) vibes(lead, swing(step / 4) * BEAT, len * step16, note, 0.2);
    for (let i = 0; i < lead.length; i++) { dry[i] += lead[i]; send[i] += lead[i] * 0.4; }
  }
  // 番の頭(こちらの番から替わった所):ライドを強めに 1 つと、エレピの高い和音を軽く(合図)
  if (b.turnHead) { addSample(dry, RIDE, 0, 0.3); for (const n of voi) epiano(send, 0, BEAT * 0.5, n + 12, 0.03); }
  mixOut(buf, dry, send);
}

// ---------- 8 ビットの小節(こちらの番・カウント・終わり)----------
function render8bit(m, buf) {
  const b = BARS[m], chord = CHORDS[m];
  const duty = b.part === 'C' ? 0.125 : b.part === 'B' || b.part === 'S' ? 0.25 : 0.5;
  const pulse = (d) => (ph) => (ph < d ? 1 : -1);
  const step16 = BEAT / 4;
  const quantEnv = (env) => (t) => q16(env(t));
  const dry = new Float32Array(buf.length), send = new Float32Array(buf.length);
  if (m === 0) { // カウント:4 つ打ちの 8 ビットの雑音 + 足のハイハットとライド
    const noise = lfsr();
    for (let k = 0; k < 4; k++) { const e = quantEnv((t) => Math.exp(-t * 22)); const i0 = at(k * BEAT); for (let i = 0; i < at(0.15); i++) dry[i0 + i] += noise() * e(i / SR) * (k === 0 ? 0.3 : 0.2); }
    renderRhythm(m, dry, send, { straight: true });
    mixOut(buf, dry, send);
    return;
  }
  const tri3 = triad(chord);
  if (m === LAST) { // 締めの 1 打:Am9 の和音(矩形波、上の声)+ エレピ + ベースの A・柔らかいキック・ライド。尾は長め
    for (const n of [...tri3, CH.Am9.root + 10, CH.Am9.root + 14]) addVoice(dry, 0, END_TAIL, mtof(n + 12), pulse(0.25), quantEnv((t) => Math.exp(-t * 1.6)), 0.09);
    for (const n of voicing('Am9')) epiano(send, 0, END_TAIL - 0.4, n, 0.06);
    addVoice(dry, 0, END_TAIL, mtof(33), (ph) => Math.sin(TAU * ph) + 0.45 * Math.sin(2 * TAU * ph) + 0.18 * Math.sin(3 * TAU * ph), (t) => Math.min(1, t / 0.006) * Math.exp(-t * 1.3), 0.45);
    { let ph = 0; for (let i = 0; i < at(0.3); i++) { const t = i / SR, f = 50 + 70 * Math.exp(-t * 30); ph += f / SR; dry[i] += Math.sin(TAU * ph) * Math.exp(-t * 8) * 0.65; } }
    addSample(dry, RIDE, 0, 0.4);
    mixOut(buf, dry, send);
    return;
  }
  // 版 0.0.4(N-15):低音と太鼓は敵の番と同じ音色(renderRhythm)。ここで足すのは 8 ビットの上の声だけ(やまびこに送らない乾いた音)
  renderRhythm(m, dry, send, { straight: true });
  const blip8 = (t0, note, g = 0.2) => addVoice(dry, t0, 0.1, mtof(note), pulse(0.5), quantEnv((t) => Math.exp(-t * 30)), g);
  // アクセントの所には必ず音(R6):3 連 = 矩形波のタム(blip)。16 分ずらしの所は renderRhythm のキック
  for (const s of accentSlots(m)) { const t0 = s / SPB * BEAT; if (s % 3 !== 0) blip8(t0, CH[chord].root + 12, 0.17); }
  // 番の頭(敵の番から替わった所)= 8 ビットの上がるアルペジオ(32 分で和音を 2 オクターブ駆け上がる)
  if (b.turnHead) { const up = [...tri3, ...tri3.map((n) => n + 12), tri3[0] + 24].map((n) => n + 12); up.forEach((n, k) => addVoice(dry, k * step16 / 2, step16 / 2, mtof(n), pulse(0.25), quantEnv((t) => 0.9 - t * 6), 0.1)); }
  // 和音:まっすぐの 8 分のアルペジオ(矩形波 12.5 %、小さく)。7 度も入れる。番の頭の合図と重ねない
  const ar = [...tri3, CH[chord].root + CH[chord].iv[3]].map((n) => n + 12);
  for (let k = b.turnHead ? 2 : 0; k < 8; k++) addVoice(dry, k * BEAT / 2, BEAT / 2, mtof(ar[k % ar.length]), pulse(0.125), quantEnv(ADSR(0.004, 0.1, 0.5, BEAT / 2 - 0.05, 0.04)), 0.045);
  // 旋律:矩形波(部ごとにデューティ 12.5・25・50 %)。音量は 16 段。跳ねさせない
  for (const { step, len, note } of MELODY[m]) {
    const d = len * step16;
    addVoice(dry, step * step16, d + 0.05, mtof(note), pulse(duty), quantEnv(ADSR(0.005, 0.1, 0.6, d * 0.9, 0.05)), 0.13);
  }
  mixOut(buf, dry, send);
}

if (process.argv.includes('--wav')) {
  let total = 0, peak = 0;
  for (let m = 0; m <= LAST; m++) {
    const sec = m === LAST ? END_TAIL : BAR + TAIL;
    const buf = makeBuf(sec);
    if (styleOf(m) === 'jazz') renderJazz(m, buf); else render8bit(m, buf);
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

// ---------- 波形の確かめ(--check。音は鳴らさず、数で見る)----------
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
  const jz = rows.filter((r) => r.style === 'jazz').map((r) => r.bright), b8 = rows.filter((r) => r.style === '8bit' && r.m !== 0 && r.m !== LAST).map((r) => r.bright);
  const th = (Math.max(...jz) + Math.min(...b8)) / 2;
  const wrongBright = rows.filter((r) => r.m !== 0 && r.m !== LAST && ((r.bright > th) !== (r.style === '8bit')));
  // 曲調が替わる小節の頭(番の表から)
  const changes = []; for (let m = 1; m <= LAST; m++) if (styleOf(m) !== styleOf(m - 1)) changes.push(m);
  console.log(`| 確かめ | 結果 |\n| --- | --- |`);
  console.log(`| 形 | モノラル・16 ビット・${SR} Hz が ${LAST + 1 - bad.filter((x) => x.includes('の形')).length} / ${LAST + 1} 本 |`);
  console.log(`| 曲の長さ(最後の小節の頭 + その音の長さ) | ${endSec.toFixed(2)} 秒(${Math.floor(endSec / 60)} 分 ${(endSec % 60).toFixed(1)} 秒) |`);
  console.log(`| 小節の頭のずれ(BMS の ch01 の時刻 − 小節 × ${BAR.toFixed(4)} 秒) | 最大 ${(maxHeadDiff * 1000).toFixed(3)} ms |`);
  console.log(`| WAV の最初の音(0.02 を超える所)までの時間 | 最大 ${(maxOnset * 1000).toFixed(1)} ms(0 小節目はカウント、ほかはキック・ベース) |`);
  console.log(`| 最大値 | ${(peak * 32768).toFixed(0)} / 32767(${(20 * Math.log10(peak)).toFixed(2)} dBFS)・割れたサンプル ${clip} |`);
  console.log(`| 全部の大きさ | ${(total / 1048576).toFixed(2)} MB(${LAST + 1} 本) |`);
  console.log(`| 明るさ(ジャズ = 敵の番) | ${Math.min(...jz).toFixed(3)}〜${Math.max(...jz).toFixed(3)} |`);
  console.log(`| 明るさ(8 ビット = こちらの番。0・83 を除く) | ${Math.min(...b8).toFixed(3)}〜${Math.max(...b8).toFixed(3)} |`);
  console.log(`| 明るさで分けた曲調が番の表と違う小節(記録) | ${wrongBright.length} 小節(境目 ${th.toFixed(3)}。重なり ${Math.max(...jz) >= Math.min(...b8) ? 'あり' : 'なし'}。低音・太鼓が同じ音色なので重なってよい) |`);
  // 低い帯の大きさ:こちらの番の平均 ÷ 敵の番の平均(貯めの 48 と 0・83 を除く)。0.8〜1.25 の外なら、替わり目で低音の大きさが跳ぶ
  const lowAvg = (st) => { const xs = rows.filter((r) => r.style === st && ![0, 48, LAST].includes(r.m)).map((r) => r.low); return xs.reduce((a, x) => a + x, 0) / xs.length; };
  const lowRatio = lowAvg('8bit') / lowAvg('jazz'), wrong = lowRatio < 0.8 || lowRatio > 1.25 ? [lowRatio] : [];
  console.log(`| 低い帯(200 Hz まで)の大きさ:こちらの番 ÷ 敵の番 | ${lowRatio.toFixed(3)}(0.8〜1.25 で OK)${wrong.length ? ' **NG**' : ''} |`);
  console.log(`| 曲調が替わる小節の頭(${changes.length} か所) | ${changes.join('・')} |`);
  if (bad.length) console.log('\n' + bad.join('\n'));
  process.exitCode = bad.length || wrong.length || clip ? 1 : 0;
}

console.log(`wrote kawari.bms (${events.length} events)・attacks.json to ${outDir}。番 ${TURN_STARTS.length} 回(敵 ${TURN_STARTS.filter((t) => t.kind === 'E').length}・こちら ${TURN_STARTS.filter((t) => t.kind === 'P').length})`);
