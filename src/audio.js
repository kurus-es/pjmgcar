// Web Audio で BMS の BGM チャンネルを鳴らす。時間はすべて AudioContext.currentTime 基準。
import { LOAD, DECODE, limit, readWav } from './loader.js';
let ownRead = false; // 変換が 1 本でも返らなかったら、ページを開いている間ずっと自分で読む(6 本ずつ待ち続けないため。版 0.0.9 設計書 1.3)

const CLOCK_DEAD = 3; // 遊ぶ間に音の時計がこの秒だけ進まなければ、止まったと見る(iOS は state が running のまま止まることがある。版 0.0.9 設計書 1.3)

const ASK_DEAD = 8000; // 動かすよう頼んでからこの ms たっても running でなければ、次のタップで 1 回だけ作り直す

export class AudioEngine {
  constructor() {
    this.maxLate = 0.05; // 1 秒より短い音は、予定からこれより遅れたら鳴らさない(長い音と 50 ms 以内の遅れは、遅れた分だけ先から)
    this.dead = false; // 音が止まった印。次のタップ(wake)で ctx を作り直す
    this.deadRun = 0; // 続けて止まった回数。時計が 1 秒進んだら 0
    this.remade = false; // 作り直した。時計が 1 秒進むまで、もう作り直さない(原因を問わず 1 回だけ)
    this.open(0.8);
    this.buffers = {};
    this.startTime = null;
    this.queue = [];
    this.idx = 0;
    this.sources = new Set();
  }
  open(gain) {
    this.ctx = new AudioContext({ latencyHint: 'interactive' });
    this.master = this.ctx.createGain();
    this.master.gain.value = gain;
    this.master.connect(this.ctx.destination);
    this.kSmooth = null; // 前の ctx との時計の差は使えない
    this.clockAt = null; this.still = 0; this.ran = 0; // 前のコマの時計・進まない秒・進んだ秒
    this.askAt = null; // 動かすよう初めに頼んだ時刻。動いたら null
  }
  markDead() { this.deadRun++; this.ran = 0; if (!this.remade) this.dead = true; }
  // 止まった印があれば作り直す。読んだ音(buffers)と音量はそのまま
  reopen() {
    const old = this.ctx, gain = this.master.gain.value;
    this.stop();
    try { old.close().catch(() => {}); } catch {}
    try { this.open(gain); this.dead = false; this.remade = true; } catch (e) { this.deadRun++; console.warn(`音を作り直せない(${e?.message || e})`); } // 印は残り、次のタップでもう一度
  }
  // 見張り(遊ぶ間とカウントダウンに毎コマ呼ぶ)。時計が止まっていたら true。1 コマで足すのは 0.25 秒まで(コマが長く空いた時に、まちがって止めない)
  clockDead(perfNow) {
    const c = this.ctx.currentTime, dt = Math.max(0, Math.min(0.25, (perfNow - (this.tickAt ?? perfNow)) / 1000));
    this.tickAt = perfNow;
    if (c !== this.clockAt) {
      if (this.clockAt !== null) { this.ran += c - this.clockAt; if (this.ran >= 1) { this.deadRun = 0; this.remade = false; } }
      this.clockAt = c; this.still = 0; this.askAt = null;
      return false;
    }
    this.still += dt;
    if (this.still < CLOCK_DEAD) return false;
    this.still = 0; this.markDead();
    return true;
  }

  // 1 組ぶんの音を別の入れ物に読む(今の buffers は触らない。差し替えは呼ぶ側)。load = loader.js の Loading(止まったら途中でやめる)
  async decodeWavs(baseUrl, wavMap, load) {
    const missing = [], buffers = {}, list = Object.entries(wavMap);
    load.total = list.length;
    await Promise.all(list.map(async ([id, file]) => {
      const names = [file, file.replace(/\.wav$/i, '.ogg'), file.replace(/\.ogg$/i, '.wav')];
      let r = null;
      for (const name of new Set(names)) { r = await load.get(baseUrl + name); if (r.status !== 404) break; } // 次の拡張子は、無い時だけ試す
      if (r.ok) {
        load.got++;
        const b = await this.decode(r.buf, load.signal);
        if (b) { buffers[id] = b; load.done++; load.step(); return; }
      }
      missing.push(file);
    }));
    return { buffers, missing };
  }
  // 1 本の変換。ふだんは decodeAudioData。返らない・失敗したら自分で WAV を読む。読めなければ null
  decode(buf, signal) {
    return DECODE.run(signal, async () => {
      if (!ownRead) {
        const copy = buf.slice(0); // decodeAudioData に渡した元は空になるので、読み直す用の写し
        try { return await limit(this.ctx.decodeAudioData(buf), LOAD.decodeMs); }
        catch (e) { if (e?.late) ownRead = true; console.warn(`音の変換がだめなので自分で読む(${e?.message || e})`); }
        buf = copy;
      }
      return signal.aborted ? null : readWav(this.ctx, buf);
    });
  }

  // 音を動かす。利用者の操作の中で呼ぶ(iOS)。返り値 = 動き出すのを待つ約束(失敗しても投げない)
  // 再開が遅いだけの端末もあるので、作り直すのは 8 秒待った後の 1 回だけ。その後は同じ ctx を待ち続ける(毎回作り直すと、いつまでも始まらない)
  wake() {
    const now = performance.now();
    if (this.ctx.state === 'running') { this.askAt = null; if (this.ctx.currentTime !== this.clockAt) this.dead = false; } // 印の後で動き出していたら、作り直さない
    else if (this.askAt !== null && now - this.askAt >= ASK_DEAD) { this.askAt = null; this.markDead(); }
    if (this.dead) this.reopen();
    if (this.ctx.state !== 'running') this.askAt ??= now;
    return this.ctx.resume().catch(() => {});
  }
  // 動き出すのを 2 秒まで待つ。動いたか
  async awake(woken) {
    if (this.ctx.state !== 'running') await limit(woken, 2000).catch(() => {});
    return this.ctx.state === 'running';
  }

  start(bgmEvents, leadIn) {
    this.stop();
    this.queue = bgmEvents;
    this.idx = 0;
    this.startTime = this.ctx.currentTime + leadIn;
  }

  stop() {
    for (const s of this.sources) { try { s.stop(); } catch {} }
    this.sources.clear();
    this.startTime = null;
  }

  // 一時停止からの再開。曲の時刻 P の音が ctx 時刻 startTime + P に鳴るようにする。
  // P の時点で鳴っていたはずの音は、経過位置から鳴らし直す(start(when, offset))。
  resumeAt(bgmEvents, P, startTime) {
    this.stop();
    this.queue = bgmEvents;
    this.startTime = startTime;
    this.resumeLog = [];
    let i = 0;
    for (; i < bgmEvents.length && bgmEvents[i].time < P; i++) {
      const e = bgmEvents[i], buf = this.buffers[e.wav];
      if (!buf) continue;
      const offset = P - e.time;
      if (offset >= buf.duration) continue;
      const when = startTime + P;
      this.play(buf, when, offset);
      this.resumeLog.push({ wav: e.wav, eventTime: e.time, when, offset });
    }
    this.idx = i;
  }

  play(buf, when, offset = 0) {
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.connect(this.master);
    const now = this.ctx.currentTime;
    if (when < now) { offset += now - when; when = now; } // 処理落ちで遅れたら、遅れた分だけ先の位置から(QA Q15)
    if (offset >= buf.duration) return src;
    src.start(when, offset);
    this.sources.add(src);
    src.onended = () => this.sources.delete(src);
    return src;
  }

  // 先読みスケジューラ(毎フレーム呼ぶ)
  update(lookahead = 0.3) {
    if (this.startTime === null) return;
    const now = this.ctx.currentTime;
    while (this.idx < this.queue.length) {
      const e = this.queue[this.idx];
      const when = this.startTime + e.time;
      if (when > now + lookahead) break;
      this.idx++;
      const buf = this.buffers[e.wav];
      if (!buf || when + buf.duration < now) continue;
      if (buf.duration < 1 && now - when > this.maxLate) continue; // 1 秒より短い音は 50 ms より遅れたら鳴らさない。長い音は遅れた分だけ先から(combat 2、QA Q15)
      this.play(buf, when);
    }
  }

  // 「今スピーカーから出ている音」の AudioContext 時刻
  // 「今聞こえている ctx 時刻」を performance.now() の時刻 perfNow で返す(combat 2)。
  // 2 つの時計の差 k = 聞こえている ctx 時刻 − perf 時刻(秒)を求めてならし、perfNow / 1000 + k を返す。
  //  - getOutputTimestamp() の値と currentTime − outputLatency の差が 0.5 秒を超えたら、getOutputTimestamp() は使わない
  //  - k は指数移動平均(α 0.1)でならす。30 ms 以上急に変わったら(一時停止・機器の切り替えなど)ならさず置き換える
  heardCtxTime(perfNow, autoLatency) {
    const ctx = this.ctx;
    const nowPerf = performance.now();
    const lat = autoLatency ? (ctx.outputLatency || ctx.baseLatency || 0) : 0;
    const kFallback = ctx.currentTime - lat - nowPerf / 1000;
    let k = kFallback, src = 'latency';
    if (autoLatency && ctx.getOutputTimestamp) {
      const ts = ctx.getOutputTimestamp();
      if (ts.performanceTime > 0 && ts.contextTime > 0) {
        const kTs = ts.contextTime - ts.performanceTime / 1000;
        if (Math.abs(kTs - kFallback) <= 0.5) { k = kTs; src = 'timestamp'; }
      }
    }
    if (this.kSmooth == null || Math.abs(k - this.kSmooth) >= 0.03) this.kSmooth = k;
    else this.kSmooth += 0.1 * (k - this.kSmooth);
    this.latencySource = src;
    return perfNow / 1000 + this.kSmooth;
  }

  // 効果音(合成)。when を渡すとその ctx 時刻に鳴らす。freq は着弾音の音程
  sfx(kind, when = null, freq = null) {
    const ctx = this.ctx, t = Math.max(when ?? ctx.currentTime, ctx.currentTime);
    if (kind === 'impact' || kind === 'impactBig') return this.tom(t, freq ?? 110, kind === 'impactBig');
    if (kind === 'break') return this.breakSfx(t);
    const o = ctx.createOscillator(), g = ctx.createGain();
    const p = { hit: [880, 0.08, 0.15], bonus: [1320, 0.12, 0.18], miss: [180, 0.1, 0.12], hurt: [90, 0.25, 0.4], ability: [660, 0.35, 0.3], abilityNormal: [520, 0.2, 0.22], charge: [440, 0.05, 0.05], click: [1760, 0.04, 0.2], clickLast: [2640, 0.06, 0.25] }[kind] || [440, 0.1, 0.1];
    o.type = kind === 'hurt' ? 'sawtooth' : 'square';
    o.frequency.setValueAtTime(freq ?? p[0], t); // freq を渡すと音の高さを変える(区域の HIT ごとに半音上げ、D225)
    if (kind === 'ability' || kind === 'abilityNormal') o.frequency.exponentialRampToValueAtTime(p[0] * 3, t + p[1]);
    g.gain.setValueAtTime(p[2] * 0.5, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + p[1]);
    o.connect(g).connect(this.master);
    o.start(t); o.stop(t + p[1] + 0.02);
  }

  // 撃破専用の音(V004-design 3.6):低い「ドン」(正弦波 55 → 35 Hz、0.4 秒)+ 砕ける雑音(0.25 秒)。大きさはアクセントの音と同じくらい
  breakSfx(t) {
    const ctx = this.ctx;
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = 'sine'; o.frequency.setValueAtTime(55, t); o.frequency.exponentialRampToValueAtTime(35, t + 0.4);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.5, t + 0.005); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.4);
    o.connect(g).connect(this.master); o.start(t); o.stop(t + 0.42);
    const len = Math.floor(ctx.sampleRate * 0.25), buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const n = ctx.createBufferSource(), ng = ctx.createGain(), f = ctx.createBiquadFilter();
    n.buffer = buf; f.type = 'highpass'; f.frequency.value = 900;
    ng.gain.setValueAtTime(0.12, t); ng.gain.exponentialRampToValueAtTime(0.0001, t + 0.25);
    n.connect(f).connect(ng).connect(this.master); n.start(t); n.stop(t + 0.26);
  }

  // 着弾音:音程のある短いタム(曲の打楽器の 1 つとして鳴らす)。big = 大技(低く長い)
  tom(t, freq, big = false) {
    const ctx = this.ctx, len = big ? 0.9 : 0.3;
    const o = ctx.createOscillator(), o2 = ctx.createOscillator(), g = ctx.createGain(), g2 = ctx.createGain();
    o.type = 'sine'; o2.type = 'triangle';
    o.frequency.setValueAtTime(freq * 1.6, t); o.frequency.exponentialRampToValueAtTime(freq, t + 0.04);
    o2.frequency.setValueAtTime(freq * 2, t);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(big ? 0.7 : 0.45, t + 0.004); g.gain.exponentialRampToValueAtTime(0.0001, t + len);
    g2.gain.setValueAtTime(0.0001, t); g2.gain.exponentialRampToValueAtTime(0.12, t + 0.003); g2.gain.exponentialRampToValueAtTime(0.0001, t + 0.08);
    o.connect(g).connect(this.master); o2.connect(g2).connect(this.master);
    o.start(t); o2.start(t); o.stop(t + len + 0.02); o2.stop(t + 0.1);
  }
}
