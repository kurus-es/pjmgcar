// 曲 kawari を作る(版 0.0.2 の V002-4 で作り、版 0.0.5 の V005-3 でジャズ風に、版 0.0.6 の V006-7 でボス戦の張りのある音に作り直した。設計書 versions/0.0.6/design_0.0.6.md の 6 章)
// 版 0.0.8(V008-7)から 3 曲(kawari・jazz・chip)× 3 つの速さ(130・140・150 BPM)の 9 組を作る共通の台本。
// 使い方: node tools/gen-song-kawari.mjs <曲>-<BPM>         … 譜面(<曲>-<BPM>.bms)と attacks.json だけ(例 jazz-140)
//         node tools/gen-song-kawari.mjs <曲>-<BPM> --wav   … 音(bar_000.wav〜bar_083.wav)も作り直す。同じ種なら何度作っても同じ音
//         node tools/gen-song-kawari.mjs <曲>-<BPM> --check … 書き出した WAV を数で確かめる(音は鳴らさない)
//         <曲>-<BPM> の代わりに --all で 9 組を順に。--out <フォルダ> で songs/ の代わりにそこへ書く(読む)
// 出力先: songs/<曲>-<BPM>/
// kawari-124 は版 0.0.7 の songs/kawari/(比べる基準。書き換えない)と同じ物を作る。--out が要る。台本を直したらこれで音が変わっていないことを見る
//
// 作りの芯(版 0.0.2 の設計書 5.5):番の表 TURN_TABLE を「1 か所」に持ち、そこから
//   (1) BMS の ch32(番の切り替え)、(2) 小節ごとの曲調(敵の番 = シンセ / こちらの番 = 8 ビット)
// の両方を決める。だから番と曲調は必ずそろう(番の替わり目 = 小節の頭 = シアンのカウンターの拍)。
// 1 小節 = 1 本の WAV(その小節の全部の音を混ぜた物。モノラル・16 ビット・22050 Hz)を、ch01 でその小節の頭に置く。
// 2 つの曲調で同じ物:BPM・調・和音・旋律の音の高さ・低音と太鼓(版 0.0.4 の N-15)。違うのは上の声の音色と飾り。
// 版 0.0.6(N-22・N-29、見本 B versions/0.0.6/song_samples/b_boss_drive.wav を依頼者が選んだ):116 BPM。跳ねない(全部まっすぐの 8 分)。
//   低音はシンセのベース(のこぎり波、8 分の刻み)、太鼓は 4 つ打ちのキック・スネア(2・4 拍)・16 分のハイハット・番の頭のシンバル。
//   敵の番の上の声はのばした和音(7 度・9 度の響きを残す)・拍の裏の短い和音・のこぎり波の旋律。
//   こちらの番の上の声は 8 ビットのまま(旋律・和音のアルペジオ・アクセントの blip・番の頭の合図)。
//   譜面の形(番・ノーツ・攻撃の並び)は拍で書いてあるので、0.0.4 のまま。速さだけが変わる。
// 版 0.0.7(N-30・N-31、見本 versions/0.0.7/song_samples/swing_strong_124.wav を依頼者が選んだ、Q26):124 BPM。ジャズらしい小さなズレ:
//   8 分の裏を拍の 64 % の所へ跳ねさせ(SWING)、伴奏の音の頭を 15〜30 ms 後ろへ溜める(LAY)。種を決めた乱数なので何度作っても同じ音。
//   ズラすのは判定に関わらない音だけ:ハイハット(跳ねだけ)・拍の裏の短い和音・のばした和音・アルペジオ・旋律(跳ね + 溜め)、ベース(跳ね + 溜めの半分)。
//   拍のまま(叩く音):キック・スネア・番の頭のシンバルと合図・アクセントの音・刻みの飾り・締めの 1 打、カウントと貯め(48 小節)の全部。--check で譜面の時刻と比べる。
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const argv = process.argv.slice(2), outAt = argv.indexOf('--out');
const outRoot = outAt >= 0 ? argv[outAt + 1] : null;
if (outAt >= 0 && !outRoot) throw new Error('--out の後にフォルダが要る');
const TEMPOS = [130, 140, 150];
if (argv.includes('--all')) { // 9 組を 1 つずつ別のプロセスで
  let bad = 0;
  for (const s of ['kawari', 'jazz', 'chip']) for (const b of TEMPOS) {
    console.log(`## ${s}-${b}`);
    if (spawnSync(process.execPath, [fileURLToPath(import.meta.url), `${s}-${b}`, ...argv.filter((a) => a !== '--all')], { stdio: 'inherit' }).status !== 0) bad++;
  }
  process.exit(bad ? 1 : 0);
}
const TARGET = argv.find((a, i) => !a.startsWith('--') && !(outAt >= 0 && i === outAt + 1)) || '';
const [, SONG, BPM_ARG] = /^(kawari|jazz|chip)-(\d+)$/.exec(TARGET) || [];
const OLD = TARGET === 'kawari-124'; // 版 0.0.7 の kawari
if (!SONG || !(OLD || TEMPOS.includes(+BPM_ARG))) throw new Error('使い方: gen-song-kawari.mjs <kawari|jazz|chip>-<130|140|150> [--wav] [--check] [--out フォルダ] か --all');
if (OLD && !outRoot) throw new Error('kawari-124 は比べる基準。--out を付けて別のフォルダへ');
const NAME = OLD ? 'kawari' : TARGET;
const outDir = join(outRoot || join(root, 'songs'), NAME);
mkdirSync(outDir, { recursive: true });

// ---------- 曲の形 ----------
const BPM = +BPM_ARG;
const BEAT = 60 / BPM; // 124 で 0.484 秒、150 で 0.4 秒(R3 の着弾の間の線ちょうど。150 より速くしない)
const BAR = BEAT * 4;
const LAST = 83; // 小節 0〜83
const SEED = { kawari: 20261210, jazz: 20261212, chip: 20261214 }[SONG]; // 乱数の種(これを変えない限り、何度作っても同じ音。jazz・chip は見本と同じ種)

// ---------- 番の表(ここだけが番の正本)----------
// 部ごとに [最初の小節, 番の並び]。E = 敵の番(シンセ)、P = こちらの番(8 ビット)、数字は小節数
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
// 小節ごとの曲調:敵の番 = synth、こちらの番・カウント・終わり = 8bit
const styleOf = (m) => (BARS[m].turn === 'E' ? 'synth' : '8bit');

// ---------- 和音(イ短調。7 度・9 度を足したジャズの和音)----------
// root = 和音の根の音(MIDI、旋律と 8 ビットの声の基準)、iv = 根からの音程
const CH = {
  Am9: { root: 57, iv: [0, 3, 7, 10, 14] }, Dm9: { root: 50, iv: [0, 3, 7, 10, 14] }, G13: { root: 55, iv: [0, 4, 10, 14, 21] },
  Cmaj7: { root: 48, iv: [0, 4, 7, 11, 14] }, Fmaj7: { root: 53, iv: [0, 4, 7, 11, 14] }, Bm7b5: { root: 47, iv: [0, 3, 6, 10] },
  E7b9: { root: 52, iv: [0, 4, 7, 10, 13] }, Em7: { root: 52, iv: [0, 3, 7, 10] }, Bbmaj7: { root: 46, iv: [0, 4, 7, 11, 14] },
  A7b9: { root: 57, iv: [0, 4, 7, 10, 13] },
  // chip 用(9 度なし)
  Am: { root: 57, iv: [0, 3, 7, 10] }, Dm: { root: 50, iv: [0, 3, 7, 10] }, G: { root: 55, iv: [0, 4, 7, 10] }, C: { root: 48, iv: [0, 4, 7, 11] },
  F: { root: 53, iv: [0, 4, 7, 11] }, E7: { root: 52, iv: [0, 4, 7, 10] },
};
const pcsOf = (c) => CH[c].iv.map((i) => (CH[c].root + i) % 12);
// 3 和音(旋律の強い拍・8 ビットのアルペジオ用):根・3 度・5 度(5 度が無い和音は 7 度)
const triad = (c) => { const { root: r, iv } = CH[c]; return [r, r + iv[1], r + (iv.includes(7) ? 7 : iv.includes(6) ? 6 : iv[2])]; };
// エレピの押さえ方:根を除いた和音の音を 55〜66 の 1 オクターブに寄せる(低音が根を弾く)
const voicing = (c) => { const { root: r, iv } = CH[c]; const pcs = [...new Set((iv.length >= 5 ? iv.slice(1) : iv).map((i) => (r + i) % 12))]; return pcs.map((pc) => 55 + ((pc - 55 % 12 + 12) % 12)).sort((a, b) => a - b); };
const pairs = (list) => list.flatMap((c) => [c, c]);
// 曲ごとの和音の並び(A・B・C は 2 小節ずつ、S は 8 小節で一回り)。kawari = 短調寄り、jazz = 長調寄り(Fmaj7・Cmaj7・G13 を多く)、chip = 7 度までの簡単な和音
const PROG = {
  kawari: { A: ['Am9', 'Dm9', 'G13', 'Cmaj7', 'Fmaj7', 'Bm7b5', 'E7b9', 'Am9'], B: ['Fmaj7', 'Em7', 'Dm9', 'Cmaj7', 'Bbmaj7', 'Am9', 'Bm7b5', 'E7b9'], C: ['Dm9', 'Am9', 'Bbmaj7', 'E7b9', 'Dm9', 'Am9', 'Bbmaj7', 'E7b9'],
    S: ['Dm9', 'G13', 'Cmaj7', 'Fmaj7', 'Bm7b5', 'E7b9', 'Am9', 'A7b9'], sEnd: ['Am9', 'E7b9'], end: ['Dm9', 'E7b9', 'Am9'] },
  jazz: { A: ['Fmaj7', 'G13', 'Cmaj7', 'Am9', 'Dm9', 'G13', 'Cmaj7', 'E7b9'], B: ['Fmaj7', 'Em7', 'Dm9', 'G13', 'Cmaj7', 'Am9', 'Bm7b5', 'E7b9'], C: ['Dm9', 'G13', 'Cmaj7', 'Am9', 'Dm9', 'G13', 'Bm7b5', 'E7b9'],
    S: ['Fmaj7', 'G13', 'Em7', 'Am9', 'Dm9', 'G13', 'Cmaj7', 'E7b9'], sEnd: ['Cmaj7', 'E7b9'], end: ['Dm9', 'E7b9', 'Am9'] },
  chip: { A: ['Am', 'F', 'G', 'C', 'Dm', 'E7', 'F', 'E7'], B: ['F', 'G', 'Am', 'C', 'F', 'G', 'Dm', 'E7'], C: ['Dm', 'Am', 'F', 'E7', 'Dm', 'F', 'G', 'E7'],
    S: ['Am', 'F', 'C', 'G', 'Am', 'F', 'Dm', 'E7'], sEnd: ['Dm', 'E7'], end: ['Dm', 'E7', 'Am'] },
}[SONG];
const CHORDS = [
  PROG.end[2], // 0(カウント、鳴らさない)
  ...pairs(PROG.A), ...pairs(PROG.B), ...pairs(PROG.C), // A 1〜16・B 17〜32・C 33〜48
  ...PROG.S, ...PROG.S, ...PROG.S, ...PROG.S.slice(0, 6), ...PROG.sEnd, // サビ 49〜80(最後は E7 で終わりへ渡す)
  ...PROG.end, // 終わり 81〜83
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
//  - 着弾の間 0.4 秒以上(R3。124 BPM の 1 拍 = 0.48 秒)、同時の予兆 3 つまで(R2)、狙う攻撃(01・02・03)は 1 つの番に 1 つまで・全体の 15 % まで(R19)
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
// 版 0.0.8:組ごとに決める([Normal, Easy, VeryEasy])。Easy は 0E の半径を 150 にして測った、初心者ボットの被弾が 1 回の値(半径 210 では被弾 0 回で約 25 % 跳ねるため。設計書 0.0.8 の 1.4)
// 3 曲は譜面(番・ノーツ・攻撃)が同じなので、測った値は曲によらず速さだけで決まる
const HP = {
  124: [40856, 20543, 11142], // 版 0.0.7 の kawari のまま
  130: [40043, 21805, 11723],
  140: [39685, 21781, 11723],
  150: [39330, 21764, 11723],
}[BPM];
const BOSS = { name: 'Phase Warden', hp: HP[0], hpEasy: HP[1], hpVeryEasy: HP[2], breakLook: 'broken' };
// 0E の安全地帯の半径:143 BPM から予兆 7 拍で 150 は狭すぎる(R1)ので 210 に(9 組とも同じ)
const SAFE_R = OLD ? 150 : 210;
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
  '0E': { name: '二つの安全地帯', shape: 'safezone', safe: [[300, 625, SAFE_R], [900, 625, SAFE_R]], telegraph: 7, damage: 25 },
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
    '#PLAYER 1', '#GENRE MOCK', `#TITLE ${OLD ? 'Kawari Test Beat' : SONG}`, '#ARTIST generated', `#BPM ${BPM}`,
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
  writeFileSync(join(outDir, `${NAME}.bms`), lines.join('\r\n') + '\r\n');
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

// ---------- ズレ(版 0.0.7)----------
const SWING = SONG === 'chip' ? 0.56 : 0.64; // 8 分の裏の位置(拍の割合。0.5 = 跳ねない)。chip は 8 ビットなので弱め
const LAY = SONG === 'chip' ? [0.005, 0.015] : [0.015, 0.03]; // 溜め(秒)の幅。速さで変えない
// 小節の中の時刻を跳ねさせる(拍の頭は動かない。8 分の裏 → SWING、16 分はその間を直線で)
const sw = (t) => { const b = Math.floor(t / BEAT + 1e-9); const f = Math.max(0, t / BEAT - b); return (b + (f < 0.5 ? f * (SWING / 0.5) : SWING + (f - 0.5) * ((1 - SWING) / 0.5))) * BEAT; };
const layOf = (rd) => LAY[0] + rd() * (LAY[1] - LAY[0]);
const len8 = (k) => (k % 2 === 0 ? SWING : 1 - SWING) * BEAT; // 跳ねた 8 分の k 番目の長さ
// 拍のままの叩く音の記録(--check で譜面の時刻と比べる)
const HITS = [];
const hit = (m, kind, t) => HITS.push({ m, kind, t });

// ---------- 旋律(2 つの曲調で同じ音の高さ)----------
// 部ごとに別のリズム・音域。落ち着かせるため、8 分と 4 分が中心で、音の数を前の版より減らし、間を空ける
// リズムの型:[16 分の位置, 長さ(16 分)]。位置は偶数(8 分の上)だけにして、敵の番では裏を跳ねさせる
const RHY = SONG === 'jazz' ? {
  A: [[[0, 4], [4, 2], [6, 2], [8, 4], [12, 4]], [[0, 6], [6, 2], [8, 8]], [[2, 2], [4, 2], [6, 2], [8, 6], [14, 2]], [[0, 4], [4, 4], [8, 8]]],
  B: [[[0, 6], [6, 2], [8, 4], [12, 4]], [[2, 4], [6, 2], [8, 8]], [[0, 2], [2, 2], [4, 4], [8, 2], [10, 6]], [[0, 8], [8, 6], [14, 2]]],
  C: [[[2, 2], [4, 2], [6, 4], [10, 2], [12, 4]], [[0, 4], [6, 2], [8, 4], [12, 4]], [[0, 2], [2, 4], [6, 2], [8, 2], [10, 6]], [[0, 6], [6, 2], [8, 8]]],
  S: [[[0, 2], [2, 2], [4, 2], [6, 6], [12, 4]], [[0, 4], [4, 2], [6, 2], [8, 6], [14, 2]], [[0, 6], [6, 2], [8, 2], [10, 2], [12, 4]], [[0, 4], [4, 4], [8, 4], [12, 4]]],
  END: [[[0, 4], [4, 4], [8, 8]], [[0, 16]], [[0, 16]]],
} : SONG === 'chip' ? {
  A: [[[0, 4], [4, 2], [6, 2], [8, 4], [12, 4]], [[0, 2], [2, 2], [4, 4], [8, 4], [12, 4]], [[0, 6], [6, 2], [8, 2], [10, 2], [12, 4]], [[0, 4], [4, 4], [8, 8]]],
  B: [[[0, 2], [2, 2], [4, 2], [6, 2], [8, 8]], [[0, 4], [4, 4], [8, 2], [10, 2], [12, 4]], [[0, 4], [4, 2], [6, 4], [10, 2], [12, 4]], [[0, 6], [6, 2], [8, 8]]],
  C: [[[0, 2], [2, 2], [4, 4], [8, 2], [10, 2], [12, 4]], [[0, 6], [6, 6], [12, 4]], [[0, 4], [4, 2], [6, 2], [8, 2], [10, 2], [12, 4]], [[0, 8], [8, 8]]],
  S: [[[0, 2], [2, 2], [4, 4], [8, 2], [10, 2], [12, 4]], [[0, 4], [4, 2], [6, 2], [8, 4], [12, 4]], [[0, 2], [2, 2], [4, 2], [6, 2], [8, 4], [12, 4]], [[0, 6], [6, 2], [8, 4], [12, 4]]],
  END: [[[0, 4], [4, 4], [8, 8]], [[0, 16]], [[0, 16]]],
} : {
  A: [[[0, 6], [6, 2], [8, 8]], [[2, 2], [4, 4], [10, 6]], [[0, 4], [6, 2], [8, 4], [12, 4]], [[0, 10], [12, 4]]],
  B: [[[0, 2], [2, 2], [4, 4], [8, 4], [12, 4]], [[0, 6], [6, 2], [8, 8]], [[2, 2], [4, 2], [6, 2], [8, 6], [14, 2]], [[0, 4], [4, 4], [8, 8]]],
  C: [[[0, 2], [2, 2], [4, 2], [6, 2], [8, 4], [12, 4]], [[0, 4], [6, 2], [8, 2], [10, 2], [12, 4]], [[2, 2], [4, 2], [6, 4], [10, 2], [12, 4]], [[0, 6], [6, 2], [8, 8]]],
  S: [[[0, 4], [4, 2], [6, 2], [8, 4], [12, 4]], [[0, 2], [2, 4], [6, 2], [8, 6], [14, 2]], [[0, 6], [6, 2], [8, 2], [10, 2], [12, 4]], [[0, 4], [4, 4], [8, 4], [12, 4]]],
  END: [[[0, 4], [4, 4], [8, 8]], [[0, 16]], [[0, 16]]],
};
// 音域の中心(MIDI)。B は上がっていく、サビが一番高い
const CENTER = (m) => ({ kawari: 0, jazz: 1, chip: 2 })[SONG] + (() => { const b = BARS[m]; if (b.part === 'A') return 66; if (b.part === 'B') return 67 + (m - 17) * 0.3; if (b.part === 'C') return 70; if (b.part === 'S') return 74; return 69; })();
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
// ---------- 低音(シンセのベース。8 分の刻み。2 つの番で同じ)----------
// 1 小節の 8 つの 8 分:根からの音程(12 = オクターブ上、f = 5 度)。音ごとにフィルターが開いて閉じる
const BASS_PAT = [0, 0, 12, 0, 0, 0, 12, 'f'];
const bassRoot = (m) => 33 + (((CH[CHORDS[m]].root % 12) - (33 % 12) + 12) % 12); // A1〜G#2
const fifthOf = (c) => (CH[c].iv.includes(7) ? 7 : CH[c].iv.includes(6) ? 6 : CH[c].iv[2]);

// ---------- 音の部品 ----------
function makeBuf(sec) { return new Float32Array(Math.ceil(sec * SR)); }
// 状態つきの 2 次の低域通過(Chamberlin の状態変数フィルター)
function svf() { let lp = 0, bp = 0; return (x, fc, q = 0.7) => { const f = 2 * Math.sin(Math.PI * Math.min(fc, SR / 6) / SR); const hp = x - lp - q * bp; bp += f * hp; lp += f * bp; return lp; }; }
// 4 ビットに丸めた音量(8 ビットの音色。16 段)
const q16 = (v) => Math.round(Math.max(0, Math.min(1, v)) * 15) / 15;
// 雑音(15 ビットの LFSR。8 ビットのカウント)
function lfsr() { let s = 1; return () => { const bit = (s ^ (s >> 1)) & 1; s = (s >> 1) | (bit << 14); return s & 1 ? 1 : -1; }; }
const at = (sec) => Math.round(sec * SR);
const saw = (ph) => 2 * ph - 1;
const pulse = (d) => (ph) => (ph < d ? 1 : -1);

// 1 音を足す(osc(phase) は -1〜1、env(tRel) は音量、vib = ビブラートの深さ)
function addVoice(buf, t0, dur, freq, osc, env, gain = 1, vib = 0) {
  const i0 = at(t0), n = Math.min(buf.length - i0, at(dur));
  let ph = 0;
  for (let i = 0; i < n; i++) { const t = i / SR; buf[i0 + i] += osc(ph) * env(t) * gain; ph += freq * (1 + vib * Math.sin(TAU * 5.5 * t) * Math.min(1, t / 0.25)) / SR; if (ph >= 1) ph -= 1; }
}
const ADSR = (a, d, s, len, r) => (t) => (t < a ? t / a : t < a + d ? 1 - (1 - s) * (t - a) / d : t < len ? s : t < len + r ? s * (1 - (t - len) / r) : 0);

// 太鼓の部品
// キック:下がる正弦波 + 打った所の短いクリック
const kick = (buf, t0, g, { hi = 90, decay = 11, click = 0.25 } = {}) => { const i0 = at(t0); let ph = 0; for (let i = 0; i < at(0.3) && i0 + i < buf.length; i++) { const t = i / SR, fr = 50 + hi * Math.exp(-t * 30); ph += fr / SR; buf[i0 + i] += (Math.sin(TAU * ph) * Math.exp(-t * decay) + click * Math.exp(-t * 400) * Math.sin(TAU * 1800 * t)) * g; } };
// スネア・シンバル:雑音(低い所を抜く)+ 胴の音
const noiseHit = (buf, nz, t0, g, { len = 0.3, decay = 16, fc = 4500, tone = 0, toneF = 190 } = {}) => { const i0 = at(t0), f = svf(); let lp = 0; for (let i = 0; i < at(len) && i0 + i < buf.length; i++) { const t = i / SR, n = nz() * 2 - 1; lp += (n - lp) * 0.3; buf[i0 + i] += (f(n - lp, fc) + tone * Math.sin(TAU * toneF * t) * Math.exp(-t * 25)) * Math.min(1, t / 0.003) * Math.exp(-t * decay) * g; } };
// 閉じたハイハット
const hat = (buf, nz, t0, g, decay = 90) => { const i0 = at(t0); let prev = 0; for (let i = 0; i < at(0.06) && i0 + i < buf.length; i++) { const t = i / SR, n = nz() * 2 - 1; buf[i0 + i] += (n - prev) * Math.exp(-t * decay) * g; prev = n; } };

// ---------- 低音と太鼓(2 つの番で同じ。版 0.0.4 の N-15)----------
function renderRhythm(m, dry, send, rd) {
  if (SONG === 'jazz') return rhythmJazz(m, dry, send, rd);
  if (SONG === 'chip') return rhythmChip(m, dry, send, rd);
  const nz = rngFor(m, 4);
  if (m === 0) { // カウント:4 つのキックとハイハット
    for (let k = 0; k < 4; k++) { kick(dry, k * BEAT, 0.5, { click: 0.2 }); hat(dry, nz, k * BEAT, 0.14, 50); hit(m, 'kick', k * BEAT); }
    return;
  }
  // シンセのベース:のこぎり波を低域通過。8 分の刻みは跳ね + 溜めの半分(貯めの 16 分は拍のまま)
  {
    const bass = new Float32Array(dry.length), env = new Float32Array(dry.length), f = svf();
    const r0 = bassRoot(m), fifth = fifthOf(CHORDS[m]);
    const steps = m === 48 ? Array.from({ length: 16 }, (_, k) => [k * BEAT / 4, BEAT / 4 - 0.02, k % 4 === 0 ? 0 : 12]) // 貯め:16 分の刻み
      : BASS_PAT.map((d, k) => [sw(k * BEAT / 2) + layOf(rd) * 0.5, len8(k) - 0.03, d === 'f' ? fifth : d]);
    for (const [t0, dur, d] of steps) {
      addVoice(bass, t0, dur + 0.02, mtof(r0 + d), saw, ADSR(0.003, 0.08, 0.7, dur, 0.02), 0.35);
      for (let i = at(t0); i < Math.min(env.length, at(t0 + dur)); i++) env[i] = Math.max(env[i], Math.exp(-(i / SR - t0) * 14));
    }
    for (let i = 0; i < bass.length; i++) { const rise = m === 48 ? 1 + 2 * (i / at(BAR)) : 1; dry[i] += f(bass[i], (260 + 1600 * env[i]) * rise, 0.35) * 1.3; }
  }
  if (m === 48) { // 貯めフェーズ:4 つのキック + スネアの連打(8 分 → 16 分で大きくなる)+ 上がる雑音
    for (let k = 0; k < 4; k++) { kick(dry, k * BEAT, 0.55 + k * 0.05); hit(m, 'kick', k * BEAT); }
    for (let k = 0; k < 4; k++) { noiseHit(dry, nz, k * BEAT / 2, 0.14 + k * 0.02, { tone: 0.4 }); hit(m, 'snare', k * BEAT / 2); }
    for (let k = 0; k < 8; k++) { noiseHit(dry, nz, 2 * BEAT + k * BEAT / 4, 0.18 + k * 0.025, { tone: 0.4 }); hit(m, 'snare', 2 * BEAT + k * BEAT / 4); }
    { const f = svf(); for (let i = 0; i < at(BAR); i++) { const t = i / SR; dry[i] += f(nz() * 2 - 1, 400 + 3500 * (t / BAR) ** 2, 0.3) * 0.12 * (t / BAR); } }
    return;
  }
  // 4 つ打ちのキック + 2 拍目の裏、スネア(雑音 + 胴の音)2・4 拍(ここまで拍のまま)、16 分のハイハット(拍の頭を強く。跳ねだけ)
  for (let k = 0; k < 4; k++) { kick(dry, k * BEAT, 0.62); hit(m, 'kick', k * BEAT); }
  kick(dry, 1.5 * BEAT, 0.4, { click: 0.2 }); hit(m, 'kick', 1.5 * BEAT);
  for (const k of [1, 3]) { noiseHit(dry, nz, k * BEAT, 0.3, { tone: 0.5 }); noiseHit(send, nz, k * BEAT, 0.08); hit(m, 'snare', k * BEAT); }
  for (let k = 0; k < 16; k++) hat(dry, nz, sw(k * BEAT / 4), k % 4 === 0 ? 0.11 : k % 2 ? 0.05 : 0.08);
  if (BARS[m].turnHead) { noiseHit(dry, nz, 0, 0.18, { len: 1.2, decay: 3, fc: 8000 }); hit(m, 'cymbal', 0); } // 番の頭はシンバル(番の替わり目の合図)
  for (const s of decoSlots(m)) { hat(dry, nz, s / SPB * BEAT, 0.12, 60); hit(m, 'deco', s / SPB * BEAT); } // 刻みの飾り(こちらの番のサビだけ)
  for (const s of accentSlots(m)) if (s % 3 === 0) { kick(dry, s / SPB * BEAT, 0.45); hit(m, 'accent', s / SPB * BEAT); } // 16 分ずらしのアクセント(今の表には無い。R6 の備え)
}

// やまびこ(部屋の響きの代わり):3/4 拍の遅れ、帰り 0.3。dry と send を buf へ混ぜる
const [ECHO_FB, ECHO_WET] = { kawari: [0.3, 0.35], jazz: [0.25, 0.25], chip: [0.2, 0.25] }[SONG]; // jazz・chip はすっきり
function mixOut(buf, dry, send) {
  const D = at(BEAT * 0.75);
  const wet = new Float32Array(buf.length);
  for (let i = 0; i < buf.length; i++) { const back = i >= D ? wet[i - D] : 0; wet[i] = send[i] + back * ECHO_FB; }
  for (let i = 0; i < buf.length; i++) buf[i] += dry[i] + send[i] * 0.6 + (i >= D ? wet[i - D] * ECHO_WET : 0);
}

// ---------- 敵の番の小節(シンセ)----------
// のばした和音(ずらした 2 本ののこぎり波、ゆっくり開く。9 度の響きを残す)・拍の裏の短い和音(刻み)・のこぎり波の旋律
const padVoicing = (c) => voicing(c).map((n) => n + 2 > 66 ? n - 10 : n + 2); // 57〜66 に寄せる
function renderEnemy(m, buf) {
  const chord = CHORDS[m];
  const dry = new Float32Array(buf.length), send = new Float32Array(buf.length);
  const rd = rngFor(m, 9); // 溜めの乱数
  renderRhythm(m, dry, send, rd);
  if (SONG !== 'kawari') { (SONG === 'jazz' ? upperJazz : upperChip)(m, dry, send, rd); mixOut(buf, dry, send); return; }
  {
    const pad = new Float32Array(buf.length), f = svf(), dp = m === 48 ? 0 : layOf(rd); // のばした和音の頭を溜める(貯めは拍のまま)
    for (const n of padVoicing(chord)) for (const det of [-0.08, 0.08]) addVoice(pad, dp, BAR, mtof(n + det), saw, ADSR(0.08, 0.3, 0.8, BAR - 0.1, 0.1), 0.03);
    for (let i = 0; i < pad.length; i++) {
      const p = i / at(BAR);
      const v = m === 48 ? f(pad[i], 600 + 2400 * p, 0.6) * (0.7 + 0.8 * p) * (1 - 0.4 * (0.5 + 0.5 * Math.sin(TAU * 7 * i / SR))) // 貯め:開いていく・ゆれる
        : f(pad[i], 900 + 900 * p, 0.6);
      dry[i] += v; send[i] += v * 0.3;
    }
  }
  // 拍の裏の短い和音:跳ね + 溜め
  if (m !== 48) for (const k of [0.5, 1.5, 2.5, 3.5]) { const t0 = sw(k * BEAT) + layOf(rd); for (const n of voicing(chord).map((x) => x + 9)) addVoice(dry, t0, 0.09, mtof(n), pulse(0.5), (t) => Math.exp(-t * 30), 0.018); }
  {
    // のこぎり波の旋律:跳ね + 溜め(音の終わりも跳ねた所)
    const lead = new Float32Array(buf.length), f = svf();
    for (const { step, len, note } of MELODY[m]) { const on = sw(step * BEAT / 4) + layOf(rd), d = Math.max(0.06, sw((step + len) * BEAT / 4) - on); addVoice(lead, on, d + 0.05, mtof(note), saw, ADSR(0.01, 0.15, 0.7, d * 0.92, 0.06), 0.14, 0.004); }
    for (let i = 0; i < lead.length; i++) { const v = f(lead[i], 2600, 0.5); dry[i] += v; send[i] += v * 0.35; }
  }
  mixOut(buf, dry, send);
}

// =====================================================================
// jazz(見本 A:明るめのジャズ)と chip(見本 C:8 ビット寄り)の音(版 0.0.8、見本 versions/0.0.8/song_samples/ の音色のまま)
// 拍のまま = キック・スネア(ブラシ)・拍の頭のライド・シンバル・刻みの飾り。跳ねだけ = ハイハットとライドの裏。跳ね + 溜め = 和音・アルペジオ・旋律、ベースは溜めの半分
// 旋律の 1 音の頭と長さ
const noteOnDur = (rd, step, len) => { const on = sw(step * BEAT / 4) + layOf(rd); return [on, Math.max(0.06, sw((step + len) * BEAT / 4) - on)]; };
const addSample = (buf, smp, t0, g) => { const i0 = at(t0); for (let i = 0; i < smp.length && i0 + i < buf.length; i++) buf[i0 + i] += smp[i] * g; };
let RIDE = null; // ライドの 1 打(1 秒)
function ride() {
  if (RIDE) return RIDE;
  const n = at(1.0), out = new Float32Array(n), nz = rngFor(999, 9);
  const parts = [[3150, 1], [4220, 0.8], [5310, 0.6], [6470, 0.5], [7630, 0.35], [8340, 0.25]], phs = parts.map(() => nz());
  let prev = 0, hp = 0;
  for (let i = 0; i < n; i++) {
    const t = i / SR; let v = 0; parts.forEach(([f, g], k) => { v += Math.sin(TAU * (f * t + phs[k])) * g; });
    const w = nz() * 2 - 1; hp = 0.6 * (hp + w - prev); prev = w;
    out[i] = (v * 0.12 * Math.exp(-t * 4) + hp * 0.45 * Math.exp(-t * 9)) * Math.min(1, t * 2000);
  }
  return (RIDE = out);
}
function epiano(buf, t0, dur, note, g, bright = 1.5) {
  const fc = mtof(note), i0 = at(t0), n = Math.min(buf.length - i0, at(dur + 0.25)); let pc = 0;
  for (let i = 0; i < n; i++) {
    const t = i / SR, idx = bright * Math.exp(-t * 5) + 0.25, amp = Math.min(1, t / 0.004) * Math.exp(-t * 1.4) * (t < dur ? 1 : Math.max(0, 1 - (t - dur) / 0.25));
    buf[i0 + i] += Math.sin(TAU * pc + idx * Math.sin(TAU * pc)) * amp * g + Math.sin(TAU * pc * 7) * Math.exp(-t * 40) * 0.08 * g;
    pc += fc / SR; if (pc >= 1) pc -= 1;
  }
}
function vibes(buf, t0, dur, note, g) {
  const f = mtof(note), i0 = at(t0), n = Math.min(buf.length - i0, at(dur + 0.5)); let ph = 0;
  for (let i = 0; i < n; i++) {
    const t = i / SR, amp = Math.min(1, t / 0.003) * Math.exp(-t * 1.6) * (1 - 0.28 * (0.5 + 0.5 * Math.sin(TAU * 5 * t))) * (t < dur ? 1 : Math.max(0, 1 - (t - dur) / 0.5));
    buf[i0 + i] += (Math.sin(TAU * ph) + 0.3 * Math.sin(TAU * ph * 4) * Math.exp(-t * 5)) * amp * g;
    ph += f / SR; if (ph >= 1) ph -= 1;
  }
}
const softKick = (buf, t0, g) => kick(buf, t0, g, { hi: 70, decay: 9, click: 0 });
const voicingHi = (c) => voicing(c).map((n) => (n < 60 ? n + 12 : n)).sort((a, b) => a - b); // 60〜71 に寄せる
const uprightOsc = (ph) => Math.sin(TAU * ph) + 0.5 * Math.sin(2 * TAU * ph) + 0.22 * Math.sin(3 * TAU * ph);
function rhythmJazz(m, dry, send, rd) {
  const nz = rngFor(m, 4), rb = rngFor(m, 3);
  if (m === 0) { for (let k = 0; k < 4; k++) { hat(dry, nz, k * BEAT, 0.1, 70); addSample(dry, ride(), k * BEAT, k ? 0.24 : 0.32); hit(m, 'count', k * BEAT); } return; }
  const { root: r0, iv } = CH[CHORDS[m]], low = (pc) => 40 + ((pc - 40 % 12 + 12) % 12), base = low(r0 % 12), next = low(CH[CHORDS[Math.min(LAST, m + 1)]].root % 12);
  const bass = new Float32Array(dry.length), f = svf(), plucked = (len) => (t) => Math.min(1, t / 0.006) * Math.exp(-t * 2.2) * (t < len * 0.92 ? 1 : Math.max(0, 1 - (t - len * 0.92) / 0.04));
  // ウォーキングのベース(4 分)。貯めは同じ音の 8 分の刻み(拍のまま)
  if (m === 48) for (let k = 0; k < 8; k++) addVoice(bass, k * BEAT / 2, BEAT / 2, mtof(base + (k % 2 ? 12 : 0)), uprightOsc, plucked(BEAT / 2), 0.42);
  else [base, base + iv[1], base + fifthOf(CHORDS[m]), next + (rb() < 0.5 ? -1 : 1)].forEach((n, k) => addVoice(bass, k * BEAT + layOf(rd) * 0.5, BEAT + 0.05, mtof(n > 58 ? n - 12 : n), uprightOsc, plucked(BEAT), 0.42));
  for (let i = 0; i < bass.length; i++) dry[i] += f(bass[i], 1100, 0.5);
  if (m === 48) { chargeDrums(m, dry, nz, (t, g) => softKick(dry, t, g), (t, g) => noiseHit(dry, nz, t, g, { fc: 6000, decay: 14, tone: 0.2 })); return; }
  // 柔らかいキック 1・3(サビは 4 つ打ち)、ブラシ 2・4、足のハイハット 2・4、ライドの 4 分、ライドの裏の刻み(跳ねだけ)
  for (const [k, g] of SABI(m) ? [[0, 0.6], [1, 0.4], [2, 0.5], [3, 0.4]] : [[0, 0.6], [2, 0.5]]) { softKick(dry, k * BEAT, g); hit(m, 'kick', k * BEAT); }
  for (const k of [1, 3]) { noiseHit(dry, nz, k * BEAT, SABI(m) ? 0.27 : 0.22, { fc: 6000, decay: 12 }); hat(dry, nz, k * BEAT, 0.08, 70); hit(m, 'snare', k * BEAT); }
  for (let k = 0; k < 4; k++) { addSample(dry, ride(), k * BEAT, k % 2 ? 0.27 : 0.23); hit(m, 'ride', k * BEAT); }
  for (const k of SABI(m) ? [0.5, 1.5, 2.5, 3.5] : [0.5, 2.5]) addSample(dry, ride(), sw(k * BEAT), 0.15);
  if (BARS[m].turnHead) { addSample(dry, ride(), 0, 0.3); noiseHit(dry, nz, 0, 0.1, { len: 1.0, decay: 4, fc: 8000 }); hit(m, 'cymbal', 0); }
  for (const s of decoSlots(m)) { hat(dry, nz, s / SPB * BEAT, 0.12, 60); hit(m, 'deco', s / SPB * BEAT); }
}
// 貯めフェーズの太鼓(3 曲で同じ形):4 つのキック + スネアの連打(8 分 → 16 分で大きくなる)+ 上がる雑音。全部拍のまま
function chargeDrums(m, dry, nz, k1, s1) {
  for (let k = 0; k < 4; k++) { k1(k * BEAT, 0.55 + k * 0.05); hit(m, 'kick', k * BEAT); }
  for (let k = 0; k < 4; k++) { s1(k * BEAT / 2, 0.14 + k * 0.02); hit(m, 'snare', k * BEAT / 2); }
  for (let k = 0; k < 8; k++) { s1(2 * BEAT + k * BEAT / 4, 0.18 + k * 0.025); hit(m, 'snare', 2 * BEAT + k * BEAT / 4); }
  const f = svf(); for (let i = 0; i < at(BAR); i++) { const t = i / SR; dry[i] += f(nz() * 2 - 1, 400 + 3500 * (t / BAR) ** 2, 0.3) * 0.12 * (t / BAR); }
}
// 敵の番の上の声:エレピの合いの手とビブラフォンの旋律。貯めはエレピの和音を 4 分で重ねて大きく
function upperJazz(m, dry, send, rd) {
  const voi = voicingHi(CHORDS[m]), rc = rngFor(m, 5);
  if (m === 48) { for (let k = 0; k < 4; k++) for (const n of voi) epiano(dry, k * BEAT, BEAT * 0.9, n + (k === 3 ? 12 : 0), 0.04 + k * 0.012); return; }
  const COMP = [[[0, 1.2], [2.5, 1]], [[1.5, 0.8], [3, 0.9]], [[0.5, 1], [2, 0.6], [3.5, 0.5]]];
  for (const [pos, len] of COMP[Math.floor(rc() * COMP.length)]) { const t0 = sw(pos * BEAT) + layOf(rd); voi.forEach((n, k) => epiano(dry, t0 + k * 0.006, len * BEAT, n, 0.06)); }
  for (const { step, len, note } of MELODY[m]) { const [on, d] = noteOnDur(rd, step, len); vibes(dry, on, d, note, 0.21); }
}
function endJazz(m, dry, send) {
  for (const n of voicingHi('Am9')) epiano(send, 0, END_TAIL - 0.4, n, 0.07, 1.4);
  addVoice(dry, 0, END_TAIL, mtof(45), (ph) => Math.sin(TAU * ph) + 0.45 * Math.sin(2 * TAU * ph), (t) => Math.min(1, t / 0.006) * Math.exp(-t * 1.3), 0.45);
  softKick(dry, 0, 0.6); addSample(dry, ride(), 0, 0.4); vibes(dry, 0, 1.5, 76, 0.18);
}
// ---------- chip ----------
const tri4 = (ph) => Math.round((ph < 0.5 ? 4 * ph - 1 : 3 - 4 * ph) * 7.5) / 7.5; // 4 ビットの三角波
const lfsrShort = () => { let s = 1; return () => { const bit = (s ^ (s >> 6)) & 1; s = (s >> 1) | (bit << 14); return s & 1 ? 1 : -1; }; };
const chipNoise = (buf, nz, t0, g, decay, len) => { const i0 = at(t0); for (let i = 0; i < at(len) && i0 + i < buf.length; i++) buf[i0 + i] += nz() * q16(Math.exp(-i / SR * decay)) * g; };
const chipKick = (buf, t0, g) => { const i0 = at(t0); for (let i = 0; i < at(0.14) && i0 + i < buf.length; i++) { const t = i / SR; buf[i0 + i] += tri4((t * (60 + 160 * Math.exp(-t * 35))) % 1) * q16(Math.exp(-t * 18)) * g; } };
function rhythmChip(m, dry, send, rd) {
  const nL = lfsr(), nS = lfsrShort();
  if (m === 0) { for (let k = 0; k < 4; k++) { chipNoise(dry, nS, k * BEAT, k ? 0.16 : 0.22, 60, 0.05); hit(m, 'count', k * BEAT); } return; }
  const broot = bassRoot(m) + 12;
  // 三角波のベース:8 分で根・オクターブ・5 度(貯めは 16 分の刻み、拍のまま)
  if (m === 48) for (let k = 0; k < 16; k++) addVoice(dry, k * BEAT / 4, BEAT / 4 - 0.01, mtof(broot + (k % 4 ? 12 : 0)), tri4, () => 1, 0.3);
  else [0, 12, 7, 12, 0, 12, 7, 10].forEach((d, k) => addVoice(dry, sw(k * BEAT / 2) + layOf(rd) * 0.5, len8(k) - 0.02, mtof(broot + d), tri4, () => 1, 0.3));
  if (m === 48) { chargeDrums(m, dry, rngFor(m, 4), (t, g) => chipKick(dry, t, g), (t, g) => chipNoise(dry, nL, t, g * 0.8, 20, 0.16)); return; }
  // 雑音の太鼓:キック 1・3 拍と 2½ 拍(サビは 4 つ打ち + 2½ 拍)、スネア 2・4 拍、8 分のハイハット(跳ねだけ)
  for (const k of SABI(m) ? [0, 1, 2, 2.5, 3] : [0, 2, 2.5]) { chipKick(dry, k * BEAT, 0.6); hit(m, 'kick', k * BEAT); }
  for (const k of [1, 3]) { chipNoise(dry, nL, k * BEAT, 0.2, 20, 0.16); hit(m, 'snare', k * BEAT); }
  for (let k = 0; k < 8; k++) chipNoise(dry, nS, sw(k * BEAT / 2), k % 2 ? 0.07 : 0.1, 60, 0.05);
  if (BARS[m].turnHead) { chipNoise(dry, nL, 0, 0.14, 8, 0.4); hit(m, 'cymbal', 0); }
  for (const s of decoSlots(m)) { chipNoise(dry, nS, s / SPB * BEAT, 0.12, 60, 0.05); hit(m, 'deco', s / SPB * BEAT); }
}
// 敵の番の上の声:16 分の速いアルペジオ(12.5 %)と、25 % の矩形波の旋律(ビブラート、小さなやまびこ)。貯めは上がっていくアルペジオ(拍のまま)
function upperChip(m, dry, send, rd) {
  const tri3 = triad(CHORDS[m]), ar = [...tri3, tri3[0] + 12].map((n) => n + 12);
  if (m === 48) { for (let k = 0; k < 16; k++) addVoice(dry, k * BEAT / 4, BEAT / 4, mtof(ar[k % 4] + (k >= 8 ? 12 : 0)), pulse(0.125), (t) => q16(Math.exp(-t * 8)), 0.04 + k * 0.003); return; }
  for (let k = 0; k < 16; k++) { const a = sw(k * BEAT / 4), dur = sw((k + 1) * BEAT / 4) - a; addVoice(dry, a + layOf(rd), dur, mtof(ar[k % 4]), pulse(0.125), (t) => q16(Math.exp(-t * 12)), 0.035); }
  for (const { step, len, note } of MELODY[m]) {
    const [on, d] = noteOnDur(rd, step, len), v = new Float32Array(dry.length), env = ADSR(0.005, 0.12, 0.65, d * 0.9, 0.05);
    addVoice(v, on, d + 0.05, mtof(note), pulse(0.25), (t) => q16(env(t)), 0.14, 0.006);
    for (let i = 0; i < v.length; i++) { dry[i] += v[i]; send[i] += v[i] * 0.3; }
  }
}
function endChip(m, dry, send) {
  for (const n of [...triad('Am'), CH.Am.root + 10]) addVoice(dry, 0, END_TAIL - 0.3, mtof(n + 12), pulse(0.25), (t) => q16(Math.exp(-t * 1.5)), 0.08);
  addVoice(dry, 0, END_TAIL - 0.3, mtof(bassRoot(m) + 12), tri4, (t) => Math.exp(-t * 1.2), 0.3);
  chipKick(dry, 0, 0.7); chipNoise(dry, lfsr(), 0, 0.2, 20, 0.16);
}

// ---------- 8 ビットの小節(こちらの番・カウント・終わり)----------
function render8bit(m, buf) {
  const b = BARS[m], chord = CHORDS[m];
  const duty = SONG === 'jazz' ? 0.25 : SONG === 'chip' ? 0.125 : b.part === 'C' ? 0.125 : b.part === 'B' || b.part === 'S' ? 0.25 : 0.5;
  const step16 = BEAT / 4;
  const quantEnv = (env) => (t) => q16(env(t));
  const dry = new Float32Array(buf.length), send = new Float32Array(buf.length);
  const rd = rngFor(m, 9); // 溜めの乱数
  if (m === 0) { // カウント:4 つ打ちの 8 ビットの雑音 + キックとハイハット(jazz はライド、chip は雑音の太鼓)
    const noise = lfsr();
    for (let k = 0; k < 4; k++) { const e = quantEnv((t) => Math.exp(-t * 22)); const i0 = at(k * BEAT); for (let i = 0; i < at(0.15); i++) dry[i0 + i] += noise() * e(i / SR) * (k === 0 ? 0.3 : 0.2); }
    renderRhythm(m, dry, send, rd);
    mixOut(buf, dry, send);
    return;
  }
  const tri3 = triad(chord);
  if (m === LAST && SONG !== 'kawari') { (SONG === 'jazz' ? endJazz : endChip)(m, dry, send); hit(m, 'end', 0); mixOut(buf, dry, send); return; }
  if (m === LAST) { // 締めの 1 打:Am9 の和音(矩形波の上の声 + のこぎり波の和音)+ ベースの A・キック・シンバル。尾は長め
    const nz = rngFor(m, 4);
    for (const n of [...tri3, CH.Am9.root + 10, CH.Am9.root + 14]) addVoice(dry, 0, END_TAIL, mtof(n + 12), pulse(0.25), quantEnv((t) => Math.exp(-t * 1.6)), 0.09);
    for (const n of padVoicing('Am9')) addVoice(send, 0, END_TAIL - 0.3, mtof(n), saw, ADSR(0.01, 0.4, 0.5, END_TAIL - 0.6, 0.3), 0.035);
    { const bass = new Float32Array(buf.length), f = svf(); addVoice(bass, 0, END_TAIL - 0.3, mtof(33), saw, (t) => Math.min(1, t / 0.003) * Math.exp(-t * 1.2), 0.35); for (let i = 0; i < bass.length; i++) dry[i] += f(bass[i], 260 + 1600 * Math.exp(-i / SR * 6), 0.35) * 1.3; }
    kick(dry, 0, 0.8, { click: 0.3 }); noiseHit(send, nz, 0, 0.3, { len: 1.6, decay: 2.5, fc: 7000 }); hit(m, 'end', 0);
    mixOut(buf, dry, send);
    return;
  }
  // 低音と太鼓は敵の番と同じ音色(renderRhythm)。ここで足すのは 8 ビットの上の声だけ(やまびこに送らない乾いた音)
  renderRhythm(m, dry, send, rd);
  const blip8 = (t0, note, g = 0.2) => addVoice(dry, t0, 0.1, mtof(note), pulse(0.5), quantEnv((t) => Math.exp(-t * 30)), g);
  // アクセントの所には必ず音(R6):3 連 = 矩形波のタム(blip)。16 分ずらしの所は renderRhythm のキック。拍のまま
  for (const s of accentSlots(m)) { const t0 = s / SPB * BEAT; if (s % 3 !== 0) { blip8(t0, CH[chord].root + 12, 0.17); hit(m, 'accent', t0); } }
  // 番の頭(敵の番から替わった所)= 8 ビットの上がるアルペジオ(32 分で和音を 2 オクターブ駆け上がる)。拍のまま
  if (b.turnHead) { const up = [...tri3, ...tri3.map((n) => n + 12), tri3[0] + 24].map((n) => n + 12); up.forEach((n, k) => addVoice(dry, k * step16 / 2, step16 / 2, mtof(n), pulse(0.25), quantEnv((t) => 0.9 - t * 6), 0.1)); hit(m, 'cue', 0); }
  // 和音:8 分のアルペジオ(矩形波 12.5 %、小さく)。7 度も入れる。番の頭の合図と重ねない。跳ね + 溜め(見本のとおり)
  const ar = [...tri3, CH[chord].root + CH[chord].iv[3]].map((n) => n + 12);
  for (let k = b.turnHead ? 2 : 0; k < 8; k++) { const dur = len8(k); addVoice(dry, sw(k * BEAT / 2) + layOf(rd), dur, mtof(ar[k % ar.length]), pulse(0.125), quantEnv(ADSR(0.004, 0.1, 0.5, dur - 0.05, 0.04)), 0.045); }
  // 旋律:矩形波(部ごとにデューティ 12.5・25・50 %)。音量は 16 段。跳ね + 溜め
  for (const { step, len, note } of MELODY[m]) {
    const on = sw(step * step16) + layOf(rd), d = Math.max(0.06, sw((step + len) * step16) - on);
    addVoice(dry, on, d + 0.05, mtof(note), pulse(duty), quantEnv(ADSR(0.005, 0.1, 0.6, d * 0.9, 0.05)), 0.13);
  }
  mixOut(buf, dry, send);
}

// 曲の大きさの倍率。平均の大きさ(--check の RMS)を kawari に近づける。chip は音が明るく大きく聞こえるので、少し小さいままにする
const LEVEL = { kawari: 1, jazz: 1, chip: 1.1 }[SONG];
if (process.argv.includes('--wav')) {
  let total = 0, peak = 0;
  for (let m = 0; m <= LAST; m++) {
    const sec = m === LAST ? END_TAIL : BAR + TAIL;
    const buf = makeBuf(sec);
    if (styleOf(m) === 'synth') renderEnemy(m, buf); else render8bit(m, buf);
    // 終わりの 0.08 秒をフェード(尾を 1 小節 + 0.3 秒で切る)、音量をそろえ、割れないよう柔らかく丸める
    const fade = at(0.08);
    for (let i = 0; i < buf.length; i++) {
      let v = buf[i] * (i > buf.length - fade ? (buf.length - i) / fade : 1);
      v = 0.92 * Math.tanh(v * 0.95 * LEVEL);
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
  const chart = parseBMS(readFileSync(join(outDir, `${NAME}.bms`), 'utf8'));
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
    rows.push({ m, style: styleOf(m), bright: Math.sqrt(dsum / Math.max(1e-12, sum)), low: Math.sqrt(lsum / at(BAR)), sum: m !== 0 && m !== LAST ? sum : 0 });
  }
  // 明るさの境目:2 つの曲調の値の間(敵の番の最大と、こちらの番の最小)。版 0.0.4(N-15)から低音・太鼓が同じ音色なので重なってよい(記録だけ)
  const jz = rows.filter((r) => r.style === 'synth').map((r) => r.bright), b8 = rows.filter((r) => r.style === '8bit' && r.m !== 0 && r.m !== LAST).map((r) => r.bright);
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
  console.log(`| 平均の大きさ(RMS、1〜82 小節) | ${(10 * Math.log10(rows.reduce((a, r) => a + r.sum, 0) / ((LAST - 1) * at(BAR)))).toFixed(2)} dBFS |`);
  console.log(`| 全部の大きさ | ${(total / 1048576).toFixed(2)} MB(${LAST + 1} 本) |`);
  console.log(`| 明るさ(シンセ = 敵の番) | ${Math.min(...jz).toFixed(3)}〜${Math.max(...jz).toFixed(3)} |`);
  console.log(`| 明るさ(8 ビット = こちらの番。0・83 を除く) | ${Math.min(...b8).toFixed(3)}〜${Math.max(...b8).toFixed(3)} |`);
  console.log(`| 明るさで分けた曲調が番の表と違う小節(記録) | ${wrongBright.length} 小節(境目 ${th.toFixed(3)}。重なり ${Math.max(...jz) >= Math.min(...b8) ? 'あり' : 'なし'}。低音・太鼓が同じ音色なので重なってよい) |`);
  // 低い帯の大きさ:こちらの番の平均 ÷ 敵の番の平均(貯めの 48 と 0・83 を除く)。0.8〜1.25 の外なら、替わり目で低音の大きさが跳ぶ
  const lowAvg = (st) => { const xs = rows.filter((r) => r.style === st && ![0, 48, LAST].includes(r.m)).map((r) => r.low); return xs.reduce((a, x) => a + x, 0) / xs.length; };
  const lowRatio = lowAvg('8bit') / lowAvg('synth'), wrong = lowRatio < 0.8 || lowRatio > 1.25 ? [lowRatio] : [];
  console.log(`| 低い帯(200 Hz まで)の大きさ:こちらの番 ÷ 敵の番 | ${lowRatio.toFixed(3)}(0.8〜1.25 で OK)${wrong.length ? ' **NG**' : ''} |`);
  console.log(`| 曲調が替わる小節の頭(${changes.length} か所) | ${changes.join('・')} |`);
  // 叩く音の鳴り始め(版 0.0.7、設計書 2.4):拍のままに置く音を全部の小節で作り直して集め、鳴り始めのサンプルの時刻
  // (ch01 の小節の頭の時刻 + そのサンプルの位置)を譜面の時刻と比べる。(1) どれも 1/12 拍の格子から ± 1 ms の内
  // (2) 譜面のアクセント ch11 の全部と、こちらの番の頭の全部に、± 1 ms の内に音がある
  HITS.length = 0;
  for (let m = 0; m <= LAST; m++) { const buf = makeBuf(m === LAST ? END_TAIL : BAR + TAIL); if (styleOf(m) === 'synth') renderEnemy(m, buf); else render8bit(m, buf); }
  let hitMax = 0; const hitAt = [];
  for (const h of HITS) {
    const head = chart.bgm.find((x) => x.wav === wavId(h.m)), time = head.time + at(h.t) / SR;
    const want = chart.tempo.beatToTime(chart.measureStart[h.m] + Math.round(h.t / BEAT * SPB) / SPB);
    hitMax = Math.max(hitMax, Math.abs(time - want)); hitAt.push({ kind: h.kind, time });
  }
  const heard = (kind, t) => hitAt.some((x) => x.kind === kind && Math.abs(x.time - t) <= 0.001);
  const acc = chart.notes1P.filter((n) => n.ch === '11'), pTurns = chart.turns.filter((t) => t.kind === 'player');
  const accMiss = acc.filter((n) => !heard('accent', n.time)).length, cueMiss = pTurns.filter((t) => !heard('cue', t.time)).length;
  const hitNG = hitMax > 0.001 || accMiss || cueMiss;
  const kinds = {}; for (const h of HITS) kinds[h.kind] = (kinds[h.kind] || 0) + 1;
  console.log(`| 叩く音の鳴り始め − 譜面の拍の時刻(${HITS.length} 音:${Object.entries(kinds).map(([k, v]) => `${k} ${v}`).join('・')}) | 最大 ${(hitMax * 1000).toFixed(3)} ms(± 1 ms の内で OK)・アクセント ch11 の音なし ${accMiss} / ${acc.length}・こちらの番の頭の合図なし ${cueMiss} / ${pTurns.length}${hitNG ? ' **NG**' : ''} |`);
  console.log(`| ズレ(判定に関わらない音だけ) | 8 分の裏 = 拍の ${(SWING * 100).toFixed(0)} %・溜め ${LAY[0] * 1000}〜${LAY[1] * 1000} ms(ベースは半分) |`);
  if (bad.length) console.log('\n' + bad.join('\n'));
  process.exitCode = bad.length || wrong.length || clip || hitNG ? 1 : 0;
}

console.log(`wrote ${NAME}.bms (${events.length} events)・attacks.json to ${outDir}。番 ${TURN_STARTS.length} 回(敵 ${TURN_STARTS.filter((t) => t.kind === 'E').length}・こちら ${TURN_STARTS.filter((t) => t.kind === 'P').length})`);
