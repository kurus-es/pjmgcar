// 最小の BMS パーサー
// 対応: #BPM, #BPMxx, #WAVxx, #LNTYPE 1, #TITLE/#ARTIST(#LNOBJ はエラー、#EXBPMxx は警告して無視)
//       ch01(BGM), ch02(小節長), ch03(BPM変更 16進), ch08(拡張BPM)
//       1P 11-19 / 2P 21-29 / 1P LN 51-59 / 2P LN 61-69 / その他のチャンネルは extra に格納
// 拍は「曲頭からの4分音符の数」で表す(小節長 1.0 = 4 拍)。
// 読み込みで見つけた問題は chart.issues に { code, beat, msg } で入れる(画面への表示は chartcheck.js)。
// error: true の問題は開始できない(chart.md 5 章:#LNOBJ)。
// chart.sections(ch31 のチャンス区間)と chart.charges(貯めフェーズ、重なりはつなぐ)も作る。
// 書式の決まり(chart.md 1 章):#RANDOM / #IF は乱数 1 で読む、同じ小節・同じチャンネルの行は重ねて 1 本に(ch01 を除く)、
// #LNTYPE 2 は 1 として読む、#LNOBJ はエラー。同じ時刻の比較は 1e-6 拍の許容。

export const BEAT_EPS = 1e-6;

export function parseBMS(text) {
  const header = { bpm: 130, title: '', artist: '', lntype: 1, lnobj: null };
  const wav = {};
  const bpmExt = {};
  const measureLen = {};
  const raw = [];
  const issues = [];
  const once = new Set(); // 同じ警告を 1 回だけ出す用
  const issueOnce = (code, msg, extra = {}) => { if (!once.has(code)) { once.add(code); issues.push({ code, beat: null, msg, ...extra }); } };

  // #RANDOM / #IF:乱数を 1 として、#IF 1 の中だけ読む(入れ子も)。#SETRANDOM n は n
  const rnd = []; // 乱数の値の積み重ね
  const ifs = []; // #IF の積み重ね { on: 今の枝を読むか, taken: どれかの枝をもう読んだか }
  const active = () => ifs.every((x) => x.on);
  const rv = () => rnd[rnd.length - 1] ?? 1;

  for (let line of text.split(/\r?\n/)) {
    line = line.trim();
    if (!line.startsWith('#')) continue;
    const cm = /^#(RANDOM|SETRANDOM|IF|ELSEIF|ELSE|ENDIF|ENDRANDOM|ENDSW|SWITCH|SETSWITCH|CASE|SKIP|DEF)\b\s*(\S*)/i.exec(line);
    if (cm) {
      const k = cm[1].toUpperCase(), v = parseInt(cm[2], 10);
      issueOnce('random', '#RANDOM / #IF などの分岐がある。乱数を 1 として読む(使わないのが決まり)');
      if (k === 'RANDOM') rnd.push(1);
      else if (k === 'SETRANDOM') rnd.push(Number.isFinite(v) ? v : 1);
      else if (k === 'ENDRANDOM') rnd.pop();
      else if (k === 'IF') { const on = v === rv(); ifs.push({ on, taken: on }); }
      else if (k === 'ELSEIF' && ifs.length) { const f = ifs[ifs.length - 1]; f.on = !f.taken && v === rv(); f.taken ||= f.on; }
      else if (k === 'ELSE' && ifs.length) { const f = ifs[ifs.length - 1]; f.on = !f.taken; f.taken = true; }
      else if (k === 'ENDIF') ifs.pop();
      else issueOnce('switch', `#${k} は読めないので、その行を無視`);
      continue;
    }
    if (!active()) continue;
    const mm = /^#(\d{3})([0-9A-Za-z]{2}):(.*)$/.exec(line);
    if (mm) {
      const m = parseInt(mm[1], 10);
      const ch = mm[2].toUpperCase();
      const data = mm[3].trim();
      if (ch === '02') {
        const v = Number(data);
        if (data !== '' && Number.isFinite(v) && v > 0) measureLen[m] = v;
        else issues.push({ code: 'ch02', measure: m, msg: `${m} 小節の小節長「${data}」が正の数ではないので無視(1 として読む)` });
      } else raw.push({ m, ch, data: data.replace(/\s+/g, '') });
      continue;
    }
    const hm = /^#([A-Za-z]+)([0-9A-Za-z]{2})?\s+(.*)$/.exec(line);
    if (!hm) continue;
    let key = hm[1].toUpperCase();
    let id = hm[2] ? hm[2].toUpperCase() : null;
    // "#WAVAA" のように id が英字だけだと key に吸われるので分ける
    if (!id && (key.startsWith('WAV') || key.startsWith('BPM')) && key.length === 5) { id = key.slice(3); key = key.slice(0, 3); }
    if (!id && key.startsWith('EXBPM') && key.length === 7) { id = key.slice(5); key = 'EXBPM'; }
    const val = hm[3].trim();
    const num = Number(val);
    if (key === 'EXBPM') { issues.push({ code: 'exbpm', beat: null, msg: `#EXBPM${id ?? ''} は使えないので無視(BPM は #BPMxx と ch08 で書く)` }); continue; }
    if (key === 'WAV' && id) wav[id] = val;
    else if (key === 'BPM' && id) {
      if (Number.isFinite(num) && num > 0) bpmExt[id] = num;
      else issues.push({ code: 'bpmExt', beat: null, msg: `#BPM${id} の値「${val}」が正の数ではないので無視` });
    }
    else if (key === 'BPM' && !id) {
      if (Number.isFinite(num) && num > 0) header.bpm = num;
      else issues.push({ code: 'bpmExt', beat: null, msg: `#BPM の値「${val}」が正の数ではないので無視(${header.bpm} として読む)` });
    }
    else if (key === 'LNTYPE') {
      header.lntype = parseInt(val, 10);
      if (header.lntype !== 1) { issues.push({ code: 'lntype', beat: null, msg: `#LNTYPE ${val} は使えない。#LNTYPE 1 として読む` }); header.lntype = 1; }
    }
    else if (key === 'LNOBJ') {
      header.lnobj = val.toUpperCase();
      issues.push({ code: 'lnobj', beat: null, error: true, msg: `#LNOBJ ${val} は使えない(ロングノートは #LNTYPE 1 の 51〜59 で書く)。LNOBJ のロングノートが意図しない貯めフェーズになるので開始できない` });
    }
    else if (key === 'TITLE') header.title = val;
    else if (key === 'ARTIST') header.artist = val;
    // #BPM の2文字目以降が数字で始まる例(#BPM 120)は id なしで拾える。
    // 'BPM' + 2 文字の id と曖昧な "#BPMxx yyy" は拡張 BPM 扱い。
  }

  // 小節頭の拍
  const maxMeasure = raw.reduce((a, r) => Math.max(a, r.m), 0) + 1;
  const lenOf = (m) => measureLen[m] ?? 1;
  const measureStart = [0];
  for (let m = 0; m <= maxMeasure; m++) measureStart[m + 1] = measureStart[m] + 4 * lenOf(m);

  // イベント展開。同じ小節・同じチャンネルの行が 2 本以上あれば(ch01 を除く)、重ねて 1 本にする。
  // 同じ位置に両方ノートがあれば後の行を採る(位置は約分した分数で比べる)
  const events = [];
  const gcd = (a, b) => (b ? gcd(b, a % b) : a);
  const groups = new Map();
  for (const r of raw) {
    const key = r.ch === '01' ? `${r.m}:${r.ch}:${groups.size}` : `${r.m}:${r.ch}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(r);
  }
  for (const rows of groups.values()) {
    const { m, ch } = rows[0];
    if (rows.length > 1) issues.push({ code: 'rowMerge', beat: measureStart[m], msg: `${m} 小節の ch${ch} の行が ${rows.length} 本ある。重ねて 1 本にした(同じ位置は後の行)` });
    const pos = new Map(); // "i/n" → { i, n, obj }
    for (const r of rows) {
      const n = Math.floor(r.data.length / 2);
      for (let i = 0; i < n; i++) {
        const obj = r.data.substr(i * 2, 2).toUpperCase();
        if (obj === '00') continue;
        const g = gcd(i, n) || n;
        pos.set(`${i / g}/${n / g}`, { i, n, obj });
      }
    }
    for (const { i, n, obj } of pos.values()) {
      const beat = measureStart[m] + (i / n) * 4 * lenOf(m);
      events.push({ m, ch, obj, beat });
    }
  }
  events.sort((a, b) => a.beat - b.beat);

  // テンポマップ
  const changes = [];
  for (const e of events) {
    if (e.ch === '03') {
      const v = /^[0-9A-F]{2}$/.test(e.obj) ? parseInt(e.obj, 16) : NaN;
      if (v >= 1 && v <= 255) changes.push({ beat: e.beat, bpm: v });
      else issues.push({ code: 'ch03', beat: e.beat, msg: `ch03 の BPM 変更「${e.obj}」が 1〜255 の整数(16 進 2 桁)ではないので無視` });
    }
    else if (e.ch === '08') {
      if (bpmExt[e.obj] > 0) changes.push({ beat: e.beat, bpm: bpmExt[e.obj] });
      else issues.push({ code: 'ch08', beat: e.beat, msg: `ch08 が指す #BPM${e.obj} が無い(か 0 以下)ので、その BPM 変更を無視` });
    }
  }
  const tempo = new TempoMap(header.bpm, changes);
  for (const e of events) e.time = tempo.beatToTime(e.beat);

  const chart = {
    header, wav, tempo, measureStart, measureLen: lenOf,
    bgm: [], notes1P: [], notes2P: [], longs1P: [], longs2P: [], extra: {},
    sections: [], charges: [], issues,
  };
  // 4 分で割り切れない小節長
  for (const [m, len] of Object.entries(measureLen)) {
    const q = 4 * len;
    if (Math.abs(q - Math.round(q)) > 1e-6) issues.push({ code: 'measureLen', beat: measureStart[+m], msg: `小節長 ${len}(${q} 拍)が 4 分で割り切れない。拍のグリッドが小節頭とずれる` });
  }

  const openLN = {}; // LNTYPE 1 のペア待ち
  const lastNoteInLane = {}; // LNOBJ 用
  for (const e of events) {
    const c = e.ch;
    const hi = c[0], lo = c[1];
    if (c === '01') { chart.bgm.push({ time: e.time, beat: e.beat, wav: e.obj }); continue; }
    if (c === '03' || c === '08') continue;
    const laneNo = parseInt(lo, 36);
    if ((hi === '1' || hi === '2') && lo >= '1' && lo <= '9') {
      const side = hi === '1' ? chart.notes1P : chart.notes2P;
      const key = c;
      if (header.lnobj && e.obj === header.lnobj && lastNoteInLane[key]) {
        // LNOBJ: 直前のノートを始点にした LN にする
        const st = lastNoteInLane[key];
        side.splice(side.indexOf(st), 1);
        (hi === '1' ? chart.longs1P : chart.longs2P).push(makeLong(st, e, laneNo));
        lastNoteInLane[key] = null;
        continue;
      }
      const note = { lane: laneNo, ch: c, obj: e.obj, beat: e.beat, time: e.time };
      side.push(note);
      lastNoteInLane[key] = note;
      continue;
    }
    if ((hi === '5' || hi === '6') && lo >= '1' && lo <= '9') {
      if (openLN[c]) {
        (hi === '5' ? chart.longs1P : chart.longs2P).push(makeLong(openLN[c], e, laneNo));
        openLN[c] = null;
      } else openLN[c] = e;
      continue;
    }
    (chart.extra[c] ??= []).push({ obj: e.obj, beat: e.beat, time: e.time });
  }

  chart.ch13 = chart.notes1P.filter((n) => n.ch === '13'); // 刻みノート(ノーツの一覧と N は chartcheck.js の buildNotes で作る)

  const lastEv = events[events.length - 1];
  chart.endBeat = lastEv ? lastEv.beat : 0;
  chart.endTime = lastEv ? lastEv.time : 0;

  // 閉じていないロングノート(始点だけ)は無視
  for (const [c, st] of Object.entries(openLN)) {
    if (st) issues.push({ code: 'lnOpen', beat: st.beat, msg: `ch${c} のロングノートに終点がないので無視` });
  }
  // ch09(STOP)は読まない
  for (const e of chart.extra['09'] || []) issues.push({ code: 'ch09', beat: e.beat, msg: 'ch09(STOP)は使えない。読まないので、置いた所から後の時刻が BMS エディタとずれる' });

  // チャンス区間(ch31:01 = 開始、02 = 終了)
  let open = null;
  for (const e of chart.extra['31'] || []) {
    if (e.obj === '01') {
      if (open) issues.push({ code: 'ch31double', beat: e.beat, msg: 'ch31 の 01(開始)が続いたので、後の 01 を無視' });
      else open = e;
    } else if (e.obj === '02') {
      if (open) { chart.sections.push({ startTime: open.time, endTime: e.time, startBeat: open.beat, endBeat: e.beat }); open = null; }
      else issues.push({ code: 'ch31orphan', beat: e.beat, msg: 'ch31 の 02(終了)に対応する 01 がないので無視' });
    } else issues.push({ code: 'ch31obj', beat: e.beat, msg: `ch31 に 01(開始)・02(終了)以外の「${e.obj}」があるので無視` });
  }
  if (open) {
    issues.push({ code: 'ch31open', beat: open.beat, msg: 'ch31 の 01(開始)が閉じないまま曲が終わるので、曲の終わりで閉じる' });
    chart.sections.push({ startTime: open.time, endTime: chart.endTime, startBeat: open.beat, endBeat: chart.endBeat });
  }

  // 連打区域(ch33:01 = 始まり、02 = 終わり。stock.md 5 章、D208)。サビに無い時の自動の区域は chartcheck.js の buildNotes で足す
  chart.zones = [];
  { let zo = null;
    for (const e of chart.extra['33'] || []) {
      if (e.obj === '01') { if (zo) issues.push({ code: 'ch33double', beat: e.beat, msg: 'ch33 の 01(始まり)が続いたので、後の 01 を無視' }); else zo = e; }
      else if (e.obj === '02') { if (zo) { chart.zones.push({ startTime: zo.time, endTime: e.time, startBeat: zo.beat, endBeat: e.beat, auto: false }); zo = null; } else issues.push({ code: 'ch33orphan', beat: e.beat, msg: 'ch33 の 02(終わり)に対応する 01 がないので無視' }); }
      else issues.push({ code: 'ch33obj', beat: e.beat, msg: `ch33 に 01(始まり)・02(終わり)以外の「${e.obj}」があるので無視` });
    }
    if (zo) { issues.push({ code: 'ch33open', beat: zo.beat, msg: 'ch33 の 01 が閉じないまま曲が終わるので、曲の終わりで閉じる' }); chart.zones.push({ startTime: zo.time, endTime: chart.endTime, startBeat: zo.beat, endBeat: chart.endBeat, auto: false }); }
  }

  // 掛け合いの番(ch32:01 = 敵の番の始まり、02 = こちらの番の始まり = カウンターの拍。callresponse 5 章)。無い曲は空
  chart.turns = [];
  for (const e of [...(chart.extra['32'] || [])].sort((a, b) => a.beat - b.beat)) {
    if (e.obj === '01' || e.obj === '02') chart.turns.push({ kind: e.obj === '01' ? 'enemy' : 'player', beat: e.beat, time: e.time });
    else issues.push({ code: 'ch32obj', beat: e.beat, msg: `ch32 に 01(敵の番)・02(こちらの番)以外の「${e.obj}」があるので無視` });
  }

  // 長押しのノーツ(ch61 のロングノート。callresponse 5 章、D138)。始点 = 押し始め、終点 = 離す拍
  chart.holds = chart.longs2P.filter((l) => l.lane === 1).map((l) => ({ obj: l.obj, startBeat: l.startBeat, endBeat: l.endBeat, startTime: l.startTime, endTime: l.endTime }))
    .sort((a, b) => a.startBeat - b.startBeat);

  // 貯めフェーズ(1P ロングノート)。重なったらつなげて 1 つにする
  const longs = [...chart.longs1P].sort((a, b) => a.startBeat - b.startBeat);
  for (const l of longs) {
    const last = chart.charges[chart.charges.length - 1];
    if (last && l.startBeat < last.endBeat - BEAT_EPS) {
      issues.push({ code: 'chargeOverlap', beat: l.startBeat, msg: '貯めフェーズ同士が重なっているので、つなげて 1 つにした' });
      if (l.endBeat > last.endBeat) { last.endBeat = l.endBeat; last.endTime = l.endTime; }
    } else chart.charges.push({ startBeat: l.startBeat, endBeat: l.endBeat, startTime: l.startTime, endTime: l.endTime });
  }
  for (const c of chart.charges) for (const s of chart.sections) {
    if (c.startBeat < s.endBeat - BEAT_EPS && s.startBeat < c.endBeat - BEAT_EPS) issues.push({ code: 'chargeSection', beat: Math.max(c.startBeat, s.startBeat), msg: '貯めフェーズとチャンス区間が重なっている(重なった所は両方の決まり)' });
  }
  return chart;
}

function makeLong(st, en, lane) {
  return { lane, obj: st.obj, startBeat: st.beat, endBeat: en.beat, startTime: st.time, endTime: en.time };
}

export class TempoMap {
  constructor(initialBpm, changes) {
    this.segs = [{ beat: 0, time: 0, bpm: initialBpm }];
    for (const c of [...changes].sort((a, b) => a.beat - b.beat)) {
      const p = this.segs[this.segs.length - 1];
      const time = p.time + (c.beat - p.beat) * 60 / p.bpm;
      if (Math.abs(c.beat - p.beat) < BEAT_EPS) { p.bpm = c.bpm; continue; }
      this.segs.push({ beat: c.beat, time, bpm: c.bpm });
    }
  }
  segByBeat(b) { let s = this.segs[0]; for (const x of this.segs) { if (x.beat <= b + BEAT_EPS) s = x; else break; } return s; }
  segByTime(t) { let s = this.segs[0]; for (const x of this.segs) { if (x.time <= t) s = x; else break; } return s; }
  beatToTime(b) { const s = this.segByBeat(b); return s.time + (b - s.beat) * 60 / s.bpm; }
  timeToBeat(t) { const s = this.segByTime(t); return s.beat + (t - s.time) * s.bpm / 60; }
  bpmAt(t) { return this.segByTime(t).bpm; }
}
