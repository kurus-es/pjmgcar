// T3(譜面チェック)の確認。境目ちょうどの譜面をこの場で作り、src/chartcheck.js の警告が仕様(chart.md 4・5 章)どおり出るかを見る。
//   node tools/qa/t3-check.mjs
// 譜面は文字列で作るのでファイルは残さない。BPM 120・1 小節 1000 マス(1 マス = 2 ms)を基本にする。
import { parseBMS } from '../../src/bms.js';
import { checkChart } from '../../src/chartcheck.js';

console.warn = console.info = console.error = () => {}; // chartcheck 自身の出力は止める
const out = (...a) => process.stdout.write(a.join(' ') + '\n');

const N = 1000;
function bms({ bpm = 120, header = '', notes = [], extra = '' }) {
  // notes: [ch, measure, slot, obj]
  const lines = [`#BPM ${bpm}`, '#LNTYPE 1', '#WAV01 kick.wav', header];
  const byKey = {};
  for (const [ch, m, slot, obj] of notes) {
    const k = `${String(m).padStart(3, '0')}${ch}`;
    (byKey[k] ??= []).push([slot, obj]);
  }
  for (const [k, arr] of Object.entries(byKey)) {
    // 同じ小節・チャンネルに複数あれば、それぞれ別の行にする(BMS では行ごとに重ねられる)
    for (const [slot, obj] of arr) { const d = Array(N).fill('00'); d[slot] = obj; lines.push(`#${k}:${d.join('')}`); }
  }
  lines.push('#00101:01'); // BGM(曲頭)
  lines.push('#02001:01'); // 曲を長めに
  return lines.join('\n') + '\n' + extra;
}
const baseJson = (attacks = {}, extra = {}) => ({ boss: { name: 'x', hp: 1000 }, attacks: { C1: { shape: 'circle', at: 'player', radius: 50, telegraph: 4, damage: 10 }, ...attacks }, ...extra });

const rows = [];
function run(name, text, json, expectCodes, notCodes = [], opts = {}) {
  const chart = parseBMS(text);
  const r = checkChart(chart, json, opts);
  const all = [...r.errors, ...r.warnings];
  const codes = all.map((x) => x.code);
  const miss = expectCodes.filter((c) => !codes.includes(c));
  const extra = notCodes.filter((c) => codes.includes(c));
  rows.push({ name, ok: !miss.length && !extra.length, got: [...new Set(codes)].join(' ') || '(なし)', expect: (expectCodes.join(' ') || '(なし)') + (notCodes.length ? ` / 出ない: ${notCodes.join(' ')}` : '') });
  return r;
}

// 2 拍目から始めて、拍 b(4 分の数)を (小節, マス) にする。BPM 一定・4/4
const at = (beat) => { const m = Math.floor(beat / 4); const slot = Math.round((beat - m * 4) / 4 * N); return [m, slot]; };
const ms = (x) => x / 2; // ms → マス(1 マス 2 ms)

// R5:アクセントとグリッドの拍の差 48 / 50 / 52 ms(8 分は 250 ms)
for (const d of [48, 50, 52]) run(`R5 アクセントが 8 分から ${d}ms`, bms({ notes: [['11', 2, 125 + ms(d), '01']] }), baseJson(), d <= 50 ? ['R5'] : [], d <= 50 ? [] : ['R5']);
// R5:グリッド 2-4 なら 8 分の上のアクセントは可
run('R5 グリッド 2-4 で 8 分の上', bms({ notes: [['11', 2, 125, '01']] }), baseJson({}, { song: { grid: '2-4' } }), [], ['R5', 'grid']);
// R8 同じ拍に 2 つ(別の行で重ねる)
run('R8 同じ拍に 2 つ', bms({ notes: [['11', 2, 300, '01'], ['11', 2, 300, '02']] }), baseJson(), ['R8']);

// R3:着弾の間 398 / 400 ms
for (const g of [398, 400]) run(`R3 着弾の間 ${g}ms`, bms({ notes: [['21', 4, 0, 'C1'], ['22', 4, ms(g), 'C1']] }), baseJson(), g < 400 ? ['R3'] : [], g < 400 ? [] : ['R3']);
// R3:同じ時刻の着弾は数えない
run('R3 同時の着弾', bms({ notes: [['21', 4, 0, 'C1'], ['22', 4, 0, 'C1']] }), baseJson(), [], ['R3']);

// R2:予兆 4 拍、着弾を 1 拍ずつ → 同時 4 個 / 3 個
const stack = (k) => Array.from({ length: k }, (_, i) => ['2' + (i + 1), 4, i * 250, 'C1']);
run('R2 1 拍ずつ 4 つ(同時 4 個)', bms({ notes: stack(4) }), baseJson(), ['R2']);
run('R2 1 拍ずつ 3 つ(同時 3 個)', bms({ notes: stack(3) }), baseJson(), [], ['R2']);
// R2:着弾と同じ瞬間に 4 つ目の予兆が出る(半開区間なら 3 個)
run('R2 着弾と同時に 4 つ目の予兆', bms({ notes: [['21', 4, 0, 'C1'], ['22', 4, 250, 'C1'], ['23', 4, 500, 'C1'], ['24', 5, 0, 'C1']] }), baseJson(), [], ['R2']);

// R1:予兆 2 / 1.5 拍
run('R1 予兆 2 拍', bms({ notes: [['21', 4, 0, 'T2']] }), baseJson({ T2: { shape: 'circle', at: 'player', radius: 50, telegraph: 2, damage: 10 } }), [], ['R1']);
run('R1 予兆 1.5 拍', bms({ notes: [['21', 4, 0, 'T2']] }), baseJson({ T2: { shape: 'circle', at: 'player', radius: 50, telegraph: 1.5, damage: 10 } }), ['R1']);

// R4:貯めフェーズ 小節 6〜7(拍 24〜28)、大技 予兆 8 拍
const shadow = (tele) => ({ SH: { shape: 'tankshadow', length: 230, width: 90, telegraph: tele, damage: 80 } });
const charge = [['51', 6, 0, '01'], ['51', 7, 0, '01']];
run('R4 予兆がフェーズの 2 拍前から', bms({ notes: [...charge, ['21', 6, 500, 'SH']] }), baseJson(shadow(4)), [], ['R4']); // 着弾 26 拍、出始め 22 拍 = 24 − 2
run('R4 予兆がフェーズの 1.5 拍前から', bms({ notes: [...charge, ['21', 6, 500, 'SH']] }), baseJson(shadow(3.5)), ['R4']);
run('R4 着弾がフェーズの終わりちょうど', bms({ notes: [...charge, ['21', 7, 0, 'SH']] }), baseJson(shadow(8)), ['R4']);

// R7:ジャストの拍の間 1 / 0.75 拍
run('R7 ジャストの間 1 拍', bms({ notes: [['12', 3, 0, '01'], ['12', 3, 250, '01']] }), baseJson(), [], ['R7']);
run('R7 ジャストの間 0.75 拍', bms({ notes: [['12', 3, 0, '01'], ['12', 3, 188, '01']] }), baseJson(), ['R7']);

// R11:BPM 150 以上
run('R11 BPM 150・4-8', bms({ bpm: 150 }), baseJson(), ['R11']);
run('R11 BPM 150・2-4', bms({ bpm: 150 }), baseJson({}, { song: { grid: '2-4' } }), [], ['R11']);
run('R11 BPM 149', bms({ bpm: 149 }), baseJson(), [], ['R11']);

// 5 章
run('攻撃のキーが小文字(json "c1"、BMS "C1")', bms({ notes: [['21', 4, 0, 'C1']] }), { boss: { hp: 1 }, attacks: { c1: { shape: 'circle', at: 'player', radius: 50, telegraph: 4, damage: 10 } } }, [], ['atkUnknown', 'atkKey']);
run('from "boss" と aim [400,120](同じ点)', bms({}), baseJson({ L1: { shape: 'line', from: 'boss', aim: [400, 120], width: 50, length: 500, telegraph: 4, damage: 10 } }), ['atkSamePoint']);
run('aim を書かない line', bms({}), baseJson({ L1: { shape: 'line', from: 'boss', width: 50, length: 500, telegraph: 4, damage: 10 } }), [], ['atkSamePoint', 'atkMissing']);
run('boss.hp が無い', bms({}), { attacks: {} }, ['bossHp']);
run('json が null', bms({}), null, ['json']);
run('貯めフェーズ ch51 と ch52 が重なる', bms({ notes: [['51', 6, 0, '01'], ['51', 8, 0, '01'], ['52', 7, 0, '01'], ['52', 9, 0, '01']] }), baseJson(), ['chargeOverlap']);
run('貯めフェーズが続けて接する(終わり = 次の始め)', bms({ notes: [['51', 6, 0, '01'], ['51', 7, 0, '01'], ['52', 7, 0, '01'], ['52', 8, 0, '01']] }), baseJson(), [], ['chargeOverlap']);
run('ch31 01→02→01→02(正しい)', bms({ notes: [['31', 3, 0, '01'], ['31', 4, 0, '02'], ['31', 5, 0, '01'], ['31', 6, 0, '02']] }), baseJson(), [], ['ch31double', 'ch31orphan', 'ch31open']);
run('ch31 に 01・02 以外(03)', bms({ notes: [['31', 3, 0, '03']] }), baseJson(), ['ch31obj']);
run('ch08 が #BPMxx の無い番号を指す', bms({ notes: [['08', 3, 0, '0Z']] }), baseJson(), ['ch08']);
run('ch03 = 00 以外の不正(G1)', bms({ notes: [['03', 3, 0, 'G1']] }), baseJson(), ['ch03']);
run('#WAV が読めない', bms({}), baseJson(), ['wav'], [], { missingWavs: ['kick.wav'] });

out('| 場合 | 期待 | 出た code | OK |\n| --- | --- | --- | --- |');
for (const r of rows) out(`| ${r.name} | ${r.expect} | ${r.got} | ${r.ok ? 'OK' : '**NG**'} |`);
out(`\nNG ${rows.filter((r) => !r.ok).length} 件 / ${rows.length} 件(「(何か)」は仕様に無い場合。何も出ないと NG と表示する)`);
