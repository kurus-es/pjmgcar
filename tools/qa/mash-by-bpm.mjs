// spec-needs の依頼:連打の間隔 × BPM 区間ごとの内訳(仕様モデルで測る。本物との一致は bots.mjs で確認済み)
//   node tools/qa/mash-by-bpm.mjs
import { loadSong, simulate, gridTimes, bots, SPEC } from './spec-model.mjs';
const song = await loadSong('test');
const tm = song.chart.tempo;
const bpmOf = (t) => tm.bpmAt(t);
const grid = gridTimes(song);
const BPMS = [130, 150, 160];
const configs = [
  ['v0.4(W±100・アクセント±50・モードB・二度押し=拍外)', { ...SPEC }],
  ['旧モック相当(W±70・アクセント±70・モードA)', { ...SPEC, W: 0.070, accentW: 0.070, offBeatMode: 'A' }],
];
const players = [
  ['正確 σ0', () => bots.accurate(song, 0)],
  ['正確 σ20', (s) => bots.accurate(song, 20, s)],
  ['連打 100ms(10/s)', (s) => bots.mash(song, 10, s)],
  ['連打 67ms(15/s)', (s) => bots.mash(song, 15, s)],
  ['連打 50ms(20/s)', (s) => bots.mash(song, 20, s)],
];
const seeds = Array.from({ length: 32 }, (_, i) => i + 1);
for (const [cname, P0] of configs) {
  console.log(`\n## ${cname}`);
  console.log('| 入力 | BPM | ①±33ms 内で取れた拍 | ②拍外の入力(うち使用済みの窓) | ③アクセント | 入力数 |');
  console.log('| --- | --- | --- | --- | --- | --- |');
  const totals = [];
  for (const [pname, mk] of players) {
    const acc = Object.fromEntries(BPMS.map((b) => [b, { p33: 0, beats: 0, off: 0, offUsed: 0, accGot: 0, accAll: 0, inputs: 0 }]));
    let dmg = 0;
    const ss = pname.includes('σ0') ? [1] : seeds;
    for (const s of ss) {
      const log = []; const inputs = mk(s);
      const r = simulate(song, inputs, { ...P0, log }); dmg += r.dmg;
      for (const t of inputs) if (t >= 0) acc[bpmOf(t)].inputs++;
      for (const g of grid) acc[bpmOf(g)].beats++;
      for (const a of song.accents) acc[bpmOf(a)].accAll++;
      for (const e of log) {
        const b = acc[bpmOf(e.t)];
        if (e.kind === 'OFF') { b.off++; if (e.usedNear) b.offUsed++; continue; }
        if (e.kind === 'grid' && e.d <= 0.033) b.p33++;
        if (e.kind === 'accent') b.accGot++;
      }
    }
    for (const bpm of BPMS) { const b = acc[bpm]; console.log(`| ${pname} | ${bpm} | ${(b.p33 / b.beats * 100).toFixed(0)}% | ${(b.off / ss.length).toFixed(1)}(${(b.offUsed / ss.length).toFixed(1)})= 入力の ${(b.off / b.inputs * 100).toFixed(0)}% | ${(b.accGot / b.accAll * 100).toFixed(0)}% | ${(b.inputs / ss.length).toFixed(0)} |`); }
    totals.push([pname, Math.round(dmg / ss.length)]);
  }
  console.log('\n総ダメージ: ' + totals.map(([n, d]) => `${n} ${d}`).join(' / '));
}
