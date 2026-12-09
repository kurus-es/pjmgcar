// テスト曲(仮BGMのWAV + test.bms)を生成するスクリプト
// 使い方: node tools/gen-test-song.mjs(譜面だけ)/ node tools/gen-test-song.mjs --wav(音も作り直す。同じ音になる)
// 出力先: songs/test/
// T4b(callresponse.md):Aメロ・Bメロは 敵の番 / こちらの番(ch32)、サビの頭 = 大技の着弾 = カウンター = ジャストリリース
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = join(root, 'songs', 'test');
mkdirSync(outDir, { recursive: true });

// ---------- WAV 合成 ----------
const SR = 44100;
function writeWav(name, samples) {
  const n = samples.length;
  const buf = Buffer.alloc(44 + n * 2);
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + n * 2, 4); buf.write('WAVE', 8);
  buf.write('fmt ', 12); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(SR, 24); buf.writeUInt32LE(SR * 2, 28); buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34);
  buf.write('data', 36); buf.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) {
    const v = Math.max(-1, Math.min(1, samples[i]));
    buf.writeInt16LE(Math.round(v * 32000), 44 + i * 2);
  }
  writeFileSync(join(outDir, name), buf);
}
let seed = 12345;
const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff * 2 - 1; };
function gen(sec, fn) { const a = new Float32Array(Math.floor(SR * sec)); for (let i = 0; i < a.length; i++) a[i] = fn(i / SR, i); return a; }

function kick() {
  let ph = 0;
  return gen(0.4, (t) => { const f = 45 + 110 * Math.exp(-t * 30); ph += 2 * Math.PI * f / SR; return Math.sin(ph) * Math.exp(-t * 7) * 0.95; });
}
function snare() {
  let lp = 0;
  return gen(0.25, (t) => {
    const n = rnd(); lp += (n - lp) * 0.6; const hp = n - lp;
    return (hp * 0.7 * Math.exp(-t * 18) + Math.sin(2 * Math.PI * 185 * t) * 0.5 * Math.exp(-t * 30)) * 0.8;
  });
}
function hat(decay, sec) {
  let prev = 0;
  return gen(sec, (t) => { const n = rnd(); const hp = n - prev; prev = n; return hp * 0.35 * Math.exp(-t * decay); });
}
function crash() {
  let prev = 0;
  return gen(1.6, (t) => { const n = rnd(); const hp = n - prev * 0.5; prev = n; return hp * 0.3 * Math.exp(-t * 2.5); });
}
function bass(freq) {
  return gen(0.35, (t) => {
    let s = 0; for (let h = 1; h <= 6; h++) s += Math.sin(2 * Math.PI * freq * h * t) / h;
    const env = Math.min(1, t * 400) * Math.exp(-t * 6);
    return s * 0.35 * env;
  });
}
function tom(freq) {
  return gen(0.3, (t) => Math.sin(2 * Math.PI * (freq + 60 * Math.exp(-t * 20)) * t) * Math.exp(-t * 10) * 0.7);
}

const WAVS = {
  '01': ['kick.wav', kick()],
  '02': ['snare.wav', snare()],
  '03': ['hat.wav', hat(60, 0.08)],
  '04': ['ohat.wav', hat(9, 0.35)],
  '05': ['crash.wav', crash()],
  '06': ['bass_a.wav', bass(55)],
  '07': ['bass_c.wav', bass(65.41)],
  '08': ['bass_d.wav', bass(73.42)],
  '09': ['bass_e.wav', bass(82.41)],
  '0A': ['bass_g.wav', bass(98.0)],
  '0B': ['tom.wav', tom(110)],
};
if (process.argv.includes('--wav')) for (const [, [name, data]] of Object.entries(WAVS)) writeWav(name, data);

// ---------- 譜面 ----------
// 1拍 = 12 スロット(16分=3, 3連8分=4)。4/4 の小節は 48 スロット。
const SPB = 12;
const events = []; // {m, slot, ch, val}
const measureBeats = {}; // 4 以外の小節だけ
const ev = (m, slot, ch, val) => events.push({ m, slot, ch, val });
const beats = (m) => measureBeats[m] ?? 4;

const K = '01', SN = '02', HH = '03', OH = '04', CR = '05', BA = '06', BC = '07', BD = '08', BE = '09', BG = '0A', TM = '0B';
const BGM = '01';

function grooveEvade(m, bassRoot = BA) {
  const nb = beats(m);
  for (let b = 0; b < nb; b++) { ev(m, b * SPB, BGM, HH); ev(m, b * SPB + 6, BGM, HH); }
  ev(m, 0, BGM, K); ev(m, 9, BGM, K);
  if (nb >= 3) ev(m, 24, BGM, K);
  ev(m, 12, BGM, SN);
  if (nb >= 4) ev(m, 36, BGM, SN); else ev(m, 30, BGM, SN);
  ev(m, 0, BGM, bassRoot); ev(m, 9, BGM, BC); ev(m, 24, BGM, bassRoot);
  if (nb >= 4) { ev(m, 33, BGM, BG); ev(m, 33, BGM, K); }
}
function grooveBonus(m) {
  for (let s = 0; s < 48; s += 3) ev(m, s, BGM, HH);
  ev(m, 0, BGM, K); ev(m, 9, BGM, K); ev(m, 24, BGM, K); ev(m, 33, BGM, K);
  ev(m, 12, BGM, SN); ev(m, 36, BGM, SN);
  // 3連のアクセント
  ev(m, 16, BGM, TM); ev(m, 20, BGM, TM); ev(m, 40, BGM, TM); ev(m, 44, BGM, TM);
  ev(m, 42, BGM, OH);
  const roots = [BE, BD, BC, BA];
  ev(m, 0, BGM, roots[m % 4]); ev(m, 9, BGM, roots[m % 4]); ev(m, 24, BGM, BG); ev(m, 33, BGM, roots[m % 4]);
}
function grooveCharge(m) {
  for (let b = 0; b < 4; b++) ev(m, b * SPB, BGM, K);
  for (let s = 0; s < 24; s += 6) ev(m, s, BGM, SN);
  for (let s = 24; s < 48; s += 3) ev(m, s, BGM, SN);
  ev(m, 0, BGM, CR); ev(m, 0, BGM, BE);
}

const LAST = 32;
// BPM / 小節長
const HEADER_BPM = 130;
measureBeats[16] = 3; // ch02 = 0.75
ev(15, 0, '03', (150).toString(16).toUpperCase().padStart(2, '0')); // ch03: 150
ev(20, 0, '08', '01'); // ch08: #BPM01 = 160

// 0小節目: カウント
for (let b = 0; b < 4; b++) ev(0, b * SPB, BGM, HH);
ev(0, 0, BGM, TM); ev(0, 24, BGM, TM);
// 各区間
for (let m = 1; m <= 9; m++) grooveEvade(m, m % 2 ? BA : BD);
grooveCharge(10);
for (let m = 11; m <= 14; m++) grooveBonus(m);
for (let m = 15; m <= 23; m++) grooveEvade(m, m % 2 ? BE : BA);
grooveCharge(24);
for (let m = 25; m <= 28; m++) grooveBonus(m);
for (let m = 29; m <= 31; m++) grooveEvade(m, BA);
ev(LAST, 0, BGM, CR); ev(LAST, 0, BGM, K); ev(LAST, 0, BGM, BA);
ev(1, 0, BGM, CR); ev(11, 0, BGM, CR); ev(15, 0, BGM, CR); ev(25, 0, BGM, CR); ev(29, 0, BGM, CR);

// ---------- 掛け合い(callresponse.md、T4b → T33 で tempo 0 章)----------
// 番(ch32:01 = 敵の番、02 = こちらの番)。T33(D230〜D237):Aメロ・Bメロは 2 小節、サビは 1 小節で交代。サビの後の Bメロはこちらの番から
//   敵の番:1〜2・5〜6・9〜10(10 は貯めフェーズ)・12・14・17〜18・21〜24(24 は貯めフェーズ)・26・28〜29
//   こちらの番:3〜4・7〜8・11・13・15〜16・19〜20・25・27・30〜32(T34:曲の最後の番はこちらの番、D248・R27)
//   前の流れの譜面は test.tempo-old.bms(?tempo=old)
const TURNS = { 1: '01', 3: '02', 5: '01', 7: '02', 9: '01', 11: '02', 12: '01', 13: '02', 14: '01', 15: '02', 17: '01', 19: '02', 21: '01', 25: '02', 26: '01', 27: '02', 28: '01', 30: '02' };
for (const [m, v] of Object.entries(TURNS)) ev(+m, 0, '32', v);
const turnOf = (m) => { let k = null; for (const [mm, v] of Object.entries(TURNS)) if (+mm <= m) k = v; return k; };
const SABI = [11, 12, 13, 14, 25, 26, 27, 28];
const SABI_P = [11, 25]; // サビのこちらの番で飾りを置く小節(13・27 は連打区域)

// 2P 側: 敵の攻撃(着弾の拍)。値 = attacks.json のキー
// 決まり(chart.md 4 章・callresponse.md・tempo 0 章):
//  - 着弾は敵の番だけ。こちらの番は始まりの拍(カウンター、R14)だけ(R16)。予兆はその敵の番の中で出し始める(R25)
//  - 着弾の間は 0.4 秒以上(R3)、同時の予兆は 3 個まで(R2)、大移動は予兆の間にほかの着弾なし(R21)、貯めフェーズの前 2 拍は着弾なし(R4)
//  - 大技 0A はサビの頭(= 貯めフェーズの終わり = こちらの番の始まり = ジャストリリース)に着弾
//  - 1 小節の敵の番(12・14・26)は 4 拍目(予兆 3 拍)と、次の番の 1 拍目のカウンター(予兆 4 拍)
const ATK = {
  2: [[3, '0E']], // ◎ 二つの安全地帯(予兆は 1 小節の頭から 7 拍)
  3: [[0, '09']], // カウンター:十字
  5: [[3, '0C']], // Aメロ 2 回目:縦なぎ
  6: [[1, '01'], [3, '0B']], // 追尾★・横なぎ
  7: [[0, '09']], // カウンター
  11: [[0, '0A']], // サビの頭:大技 = カウンター(9 小節は貯めフェーズの前 2 拍と予兆が前の番に出るので置かない)
  12: [[3, '0C']], // サビの敵の番(1 小節)
  13: [[0, '09']], // カウンター(連打区域の番)
  14: [[3, '0B']],
  15: [[0, '04']], // カウンター(Bメロはこちらの番から、150 BPM)
  18: [[0, '06'], [1, '0C'], [2, '07'], [3, '0B']], // Bメロの山:毎拍(150 BPM、着弾の間 400 ms。予兆は 17 小節から)
  19: [[0, '08']], // カウンター:外周(予兆 3 拍。4 拍だと山の予兆と重なって 4 個になる、R2)
  21: [[3, '01']], // 160 BPM は 2 拍おき。追尾★(追い立て 0G は 160 BPM だと間が 375 ms になり、150 BPM の 17〜18 小節には予兆 8 拍が入らないのでやめた)
  22: [[1, '09'], [3, '0B']],
  23: [[1, '05']], // ドーナツ(貯めフェーズの 3 拍前)
  25: [[0, '0H']], // サビの頭:大技 = カウンター(0A と同じ中身で予兆 16 拍。21〜24 の敵の番に入れるため、D241。R4 に 0.08 秒足りないのは許す)
  27: [[0, '09']], // カウンター(連打区域の番。予兆は 26 小節の頭から。160 BPM で 4 拍目の着弾は間が 375 ms になるので置かない)
  29: [[2, '07']], // T34(D248):最後の敵の番は 28〜29 の 2 小節。30〜31 の ◎ 0F・右の帯 07 は外し、07 を 29 小節へ(予兆は 28 小節の 3 拍目から)。
  //   ◎ は 160 BPM の 2 小節に入らない(R1sec に 8.2 拍要る・30 の頭のカウンター R14 と R3 がぶつかる)ので、大移動は 1 / 24 になる(R21 の警告)
  30: [[0, '04']], // 最後のこちらの番の始まり(カウンター。予兆は 29 小節の頭から、R25)
};
let lane = 0;
for (const [m, list] of Object.entries(ATK)) for (const [b, id] of list) { ev(+m, b * SPB, ['21', '22', '23'][lane++ % 3], id); }

// 1P 側 ch13: 刻みノート。こちらの番だけ(敵の番は緑だけ。tempo 0 章、D230。長押し ch61 は使わない)
//  こちらの番は 4 分・8 分(D139)。サビのこちらの番(11・25)だけ 16 分の飾りを 1 か所 2 個(1.75・2.25 拍)
const MANUAL_DIR = [7, 8]; // 向きを手で置く 2 小節(T27)
for (let m = 1; m <= LAST; m++) {
  if (m === LAST) { ev(m, 0, '13', '01'); continue; }
  if (turnOf(m) !== '02') continue;
  // 7・8 小節だけ向きを手で置く(chart 2 章、D179):4 分 = 03 左から、8 分 = 02 右から(自動の逆)。ほかは 01 自動
  for (let s = 0; s < beats(m) * SPB; s += 6) ev(m, s, '13', MANUAL_DIR.includes(m) ? (s % SPB === 0 ? '03' : '02') : '01');
  if (SABI_P.includes(m)) { ev(m, 21, '13', '01'); ev(m, 27, '13', '01'); }
}
// 1P 側 ch11: アクセント位置はこちらの番だけ(R15)。Aメロ・Bメロは 16 分ずらしのキック(slot 9・33)で 1 小節 2 個、
// サビは 4 個(キック 9・33 と 3 連のタム 16・40)。どれも鳴っている音の所(R6)、刻みノートから 50 ms より離す(R5)。カウンターの拍(頭)には置かない(R17)
for (let m = 1; m < LAST; m++) {
  if (turnOf(m) !== '02') continue;
  const slots = SABI.includes(m) ? [9, 16, 33, 40] : beats(m) >= 4 ? [9, 33] : [9];
  for (const s of slots) ev(m, s, '11', MANUAL_DIR.includes(m) ? '02' : '01'); // 7・8 小節のアクセントは 02 右から(自動なら左から)
}
// 1P 側 ch12: ジャストリリースの拍。貯めフェーズの終わり = サビの頭 = 大技の着弾(R7)
ev(11, 0, '12', '01'); ev(25, 0, '12', '01');
// ロングノート ch51: 貯めフェーズ(LNTYPE 1: 始点と終点のペア)
ev(10, 0, '51', '01'); ev(11, 0, '51', '01');
ev(24, 0, '51', '01'); ev(25, 0, '51', '01');
// ch31: チャンス区間 01=開始 02=終了
ev(11, 0, '31', '01'); ev(15, 0, '31', '02');
ev(25, 0, '31', '01'); ev(29, 0, '31', '02');

// ---------- 書き出し ----------
const lines = [
  '*---------------------- HEADER FIELD',
  '#PLAYER 1', '#GENRE MOCK', '#TITLE Mock Test Beat', '#ARTIST generated', `#BPM ${HEADER_BPM}`,
  '#PLAYLEVEL 1', '#RANK 3', '#LNTYPE 1', '#BPM01 160',
  ...Object.entries(WAVS).map(([id, [name]]) => `#WAV${id} ${name}`),
  '', '*---------------------- MAIN DATA FIELD',
];
const byKey = new Map();
for (const e of events) {
  const k = `${String(e.m).padStart(3, '0')}${e.ch}`;
  if (!byKey.has(k)) byKey.set(k, { m: e.m, ch: e.ch, list: [] });
  byKey.get(k).list.push(e);
}
const ms = [...new Set(events.map((e) => e.m))].sort((a, b) => a - b);
for (const m of ms) {
  if (measureBeats[m]) lines.push(`#${String(m).padStart(3, '0')}02:${measureBeats[m] / 4}`);
  const keys = [...byKey.keys()].filter((k) => byKey.get(k).m === m).sort();
  for (const k of keys) {
    const { ch, list } = byKey.get(k);
    const res = beats(m) * SPB;
    const layers = [];
    for (const e of list) {
      let L = layers.find((l) => l[e.slot] === '00');
      if (!L) { L = Array(res).fill('00'); layers.push(L); }
      L[e.slot] = e.val;
    }
    for (const L of layers) lines.push(`#${k}:${L.join('')}`);
  }
}
writeFileSync(join(outDir, 'test.bms'), lines.join('\r\n') + '\r\n');
console.log(`wrote ${process.argv.includes('--wav') ? Object.keys(WAVS).length : 0} wavs and test.bms (${events.length} events) to ${outDir}`);
