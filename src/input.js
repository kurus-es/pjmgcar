// 入力(docs/spec/input.md):キーボード・タッチ(・ゲームパッドは次段階)を「役」に変え、時刻を付けて main.js に渡す。
// 役:attack / ability / pause / confirm / restart / offsetDown / offsetUp / tap(タイトル・一時停止・結果画面で画面を押した)
//   onRole(role, down, timeStamp, source, info)。timeStamp は event.timeStamp(performance.now() の基準、ms)
//   source = 'keyboard' | 'touch' | 'mouse'。tap の info = { x, y }(キャンバスの座標)
// 移動は getMove() で { x, y }(長さ 0〜1)。キーボードは長さ 1、ジョイスティックは強さつき。
// タッチの部品(浮くジョイスティック・攻撃エリア・アビリティボタン・❚❚)は画面全体に重ねたキャンバスに描く。
import { BINDINGS, phoneDpr } from './config.js';

const TAP_MOVE = 10, TAP_MS = 180; // 移動の側:これより滑らせず(px)、これより短く(ms)離したら叩き(版 0.0.9、N-39)
const JOY_R = 60, JOY_DEAD = 0.15, ABIL_D = 88, PAUSE_S = 44, NARROW = 120;
const ls = (k, v) => { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch { return null; } return null; };

export class Input {
  constructor(canvas, onRole, inPlay, tapOk = inPlay) {
    this.canvas = canvas; this.onRole = onRole; this.inPlay = inPlay; this.tapOk = tapOk; // tapOk = 移動の側のタップを叩きにしてよい時か(カウントダウンは入れない)
    this.keys = new Set();
    this.touchCapable = (window.matchMedia && matchMedia('(pointer: coarse)').matches) || navigator.maxTouchPoints > 0;
    this.source = this.touchCapable ? 'touch' : 'keyboard'; // 最後に使った入力の種類
    this.swap = ls('mockSwapHands') === '1'; // 操作を左右反対に
    this.vibrateOn = ls('mockVibrate') !== '0'; // 被弾の振動
    this.joy = null; // { id, ox, oy, x, y, at = 触れた時刻, tap = まだ叩きになりうるか }
    this.fingers = new Map(); // pointerId → 役('joy' | 'attack' | 'ability' | 'pause' | 'tap')
    this.abil = null; // 押しているアビリティのボタン { id, i = layout().abilities の番号 }
    this.avoid = null; // 左のアビリティのボタンが避ける所(倍率・コンボの表示。CSS px、main.js が入れる)
    this.ripples = [];
    // スマホの配置(main.js が毎フレーム入れる):fieldRect = フィールドの場所(CSS px)、safe = 切り欠きの分、
    // mapPoint(clientX, clientY) = 画面の点 → キャンバスの座標(タイトル・一時停止の画面)。PC では null
    this.fieldRect = null; this.safe = null; this.mapPoint = null;
    // スマホの縦(portrait 2 章):band = タッチの部品の帯 { x, y, w, h }(CSS px)。帯の外に触れても何もしない
    this.band = null; this.portraitOn = false;

    // 部品を描く、画面全体に重ねたキャンバス(指の入力もここで受ける)
    const ov = document.createElement('canvas');
    ov.id = 'touch';
    Object.assign(ov.style, { position: 'fixed', left: '0', top: '0', width: '100vw', height: '100vh', zIndex: '2', touchAction: 'none' });
    ov.style.height = '100dvh'; // アドレスバーが出入りしても合わせる(使えないブラウザでは 100vh のまま)
    document.body.appendChild(ov);
    this.ov = ov; this.og = ov.getContext('2d');

    window.addEventListener('keydown', (e) => this.key(e, true));
    window.addEventListener('keyup', (e) => this.key(e, false));
    ov.addEventListener('pointerdown', (e) => this.down(e));
    ov.addEventListener('pointermove', (e) => this.move(e));
    for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) ov.addEventListener(ev, (e) => this.up(e));
    ov.addEventListener('contextmenu', (e) => e.preventDefault());
    document.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  // ---------- キーボード ----------
  key(e, isDown) {
    if (isDown && (e.code.startsWith('Arrow') || e.code === 'Space')) e.preventDefault();
    if (isDown && e.repeat) return;
    if (isDown) this.keys.add(e.code); else this.keys.delete(e.code);
    for (const [role, codes] of Object.entries(BINDINGS.keyboard)) {
      if (!codes.includes(e.code)) continue;
      if (['up', 'down', 'left', 'right'].includes(role)) { if (isDown) this.source = 'keyboard'; continue; }
      if (isDown) this.source = 'keyboard';
      this.onRole(role, isDown, e.timeStamp, 'keyboard');
    }
  }
  held(role) { return BINDINGS.keyboard[role].some((c) => this.keys.has(c)); }

  // ---------- 指・マウス ----------
  layout() {
    const vw = window.innerWidth, vh = window.innerHeight, r = this.fieldRect || this.canvas.getBoundingClientRect();
    const sf = this.safe || { l: 0, r: 0, t: 0, b: 0 };
    const pause = { x: vw - sf.r - PAUSE_S - 10, y: 10 + sf.t, s: PAUSE_S }; // 「左右反対」でも右上のまま(左上は倍率・ボスの名前と重なる。版 0.0.10、N-49)
    if (this.band) { // 縦:部品は下の帯だけ。アビリティは帯の上の端の左右(中心は帯の上から 56 px、端から 64 px。版 0.0.9 で左を足した)
      const B = this.band;
      return {
        vw, vh, rect: r, narrow: false, portrait: true, band: B, pause,
        abilities: [{ x: vw - sf.r - 64, y: B.y + 56, r: ABIL_D / 2 }, { x: sf.l + 64, y: B.y + 56, r: ABIL_D / 2 }],
        leftHalf: (x) => (this.swap ? x >= vw / 2 : x < vw / 2),
      };
    }
    // 部品を置く左右の空き(スマホの配置ではフィールドの外、PC の配置ではキャンバスの外)
    const gl = r.left - sf.l, gr = vw - sf.r - r.right;
    const narrow = Math.min(gl, gr) < NARROW;
    const abY = vh * 0.36, abR = ABIL_D / 2, xl = narrow ? sf.l + 76 : sf.l + gl / 2, V = this.avoid;
    // 左のボタンが倍率・コンボの表示と重なる時は、左だけ下へ
    const yl = V && xl + abR > V.x && xl - abR < V.x + V.w && abY + abR > V.y && abY - abR < V.y + V.h ? V.y + V.h + abR + 6 : abY;
    return {
      vw, vh, rect: r, narrow, pause,
      abilities: [{ x: narrow ? vw - sf.r - 76 : vw - sf.r - gr / 2, y: abY, r: abR }, { x: xl, y: yl, r: abR, low: yl !== abY }],
      leftHalf: (x) => (this.swap ? x >= vw / 2 : x < vw / 2),
    };
  }
  toCanvas(e) {
    if (this.mapPoint) return this.mapPoint(e.clientX, e.clientY);
    const r = this.canvas.getBoundingClientRect();
    return { x: (e.clientX - r.left) * (this.canvas.width / r.width), y: (e.clientY - r.top) * (this.canvas.height / r.height) };
  }
  down(e) {
    e.preventDefault();
    const touch = e.pointerType !== 'mouse';
    const src = touch ? 'touch' : 'mouse';
    if (touch) this.source = 'touch';
    try { this.ov.setPointerCapture(e.pointerId); } catch {}
    if (!this.inPlay() || !touch) { this.fingers.set(e.pointerId, 'tap'); this.onRole('tap', true, e.timeStamp, src, this.toCanvas(e)); return; }
    const L = this.layout(), x = e.clientX, y = e.clientY;
    if (x >= L.pause.x && x <= L.pause.x + L.pause.s && y >= L.pause.y && y <= L.pause.y + L.pause.s) { this.fingers.set(e.pointerId, 'pause'); this.onRole('pause', true, e.timeStamp, src); return; }
    if (L.portrait && y < L.band.y) { this.fingers.set(e.pointerId, 'ignore'); return; } // 縦:帯の外(フィールド・レーン)は何もしない
    const ab = L.abilities.findIndex((A) => Math.hypot(x - A.x, y - A.y) <= A.r);
    if (ab >= 0) {
      if (this.abil) { this.fingers.set(e.pointerId, 'ignore'); return; } // 2 つ一緒に押しても 1 回。先に押した指だけ
      this.fingers.set(e.pointerId, 'ability'); this.abil = { id: e.pointerId, i: ab }; this.onRole('ability', true, e.timeStamp, src); return;
    }
    if (L.leftHalf(x)) {
      if (this.joy) { this.fingers.set(e.pointerId, 'ignore'); return; } // ジョイスティックの指は 1 本だけ
      this.joy = { id: e.pointerId, ox: x, oy: y, x, y, at: e.timeStamp, tap: this.tapOk() };
      this.fingers.set(e.pointerId, 'joy'); return;
    }
    this.fingers.set(e.pointerId, 'attack');
    this.ripple(x, y);
    this.onRole('attack', true, e.timeStamp, src);
  }
  move(e) {
    const j = this.joy; if (!j || j.id !== e.pointerId) return;
    j.x = e.clientX; j.y = e.clientY;
    if (Math.hypot(j.x - j.ox, j.y - j.oy) >= TAP_MOVE) j.tap = false; // 滑らせた後に戻しても移動のまま
  }
  up(e) {
    const role = this.fingers.get(e.pointerId);
    if (!role) return;
    this.fingers.delete(e.pointerId);
    if (role === 'joy' && this.joy?.id === e.pointerId) {
      if (e.type === 'pointerup') this.move(e);
      const j = this.joy; this.joy = null;
      if (e.type === 'pointerup' && j.tap && e.timeStamp - j.at < TAP_MS && this.tapOk()) this.onRole('moveTap', true, j.at, 'touch', { x: j.ox, y: j.oy }); // 触れた時刻で判定する
    }
    if (role === 'ability' && this.abil?.id === e.pointerId) { this.abil = null; this.onRole('ability', false, e.timeStamp, 'touch'); }
    if (role === 'attack') this.onRole('attack', false, e.timeStamp, 'touch'); // 長押しのノーツを離した(callresponse 2 章)
  }
  // 一時停止したとき:押していた物を全部離したことにする
  reset() { this.keys.clear(); this.joy = null; this.fingers.clear(); this.abil = null; }
  ripple(x, y) { this.ripples.push({ x, y, at: performance.now() }); }

  // 移動の向きと強さ(長さ 0〜1)
  getMove() {
    if (this.joy) {
      const dx = this.joy.x - this.joy.ox, dy = this.joy.y - this.joy.oy, d = Math.hypot(dx, dy);
      const k = Math.max(0, Math.min(1, (d - JOY_R * JOY_DEAD) / (JOY_R * (1 - JOY_DEAD))));
      return k > 0 ? { x: dx / d * k, y: dy / d * k } : { x: 0, y: 0 };
    }
    let vx = 0, vy = 0;
    if (this.held('left')) vx -= 1;
    if (this.held('right')) vx += 1;
    if (this.held('up')) vy -= 1;
    if (this.held('down')) vy += 1;
    const len = Math.hypot(vx, vy) || 1;
    return { x: vx / len, y: vy / len };
  }

  // スマホの縦の配置か(main.js が入れる)。前は「縦向きなら止める」だったが、縦でも遊べるようにした(portrait 1 章)
  portrait() { return this.portraitOn; }
  showTouch() { return this.source === 'touch'; }
  vibrate(ms) { if (this.vibrateOn && navigator.vibrate) try { navigator.vibrate(ms); } catch {} }
  setSwap(v) { this.swap = v; ls('mockSwapHands', v ? '1' : '0'); }
  setVibrate(v) { this.vibrateOn = v; ls('mockVibrate', v ? '1' : '0'); }

  // ---------- 部品を描く(毎フレーム) ----------
  // hints = 移動・攻撃の場所の説明を出すか(曲の最初の数秒だけ。レーンに重なるため)
  // cue = アビリティの合図(main.js の abilityCue):{ glow 0〜1, text, big, pct }(D173)
  draw(playing, hints = false, cue = null) {
    const ov = this.ov, dpr = this.fieldRect ? phoneDpr() : window.devicePixelRatio || 1, vw = window.innerWidth, vh = window.innerHeight;
    if (ov.width !== Math.round(vw * dpr) || ov.height !== Math.round(vh * dpr)) { ov.width = Math.round(vw * dpr); ov.height = Math.round(vh * dpr); }
    const g = this.og;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, vw, vh);
    if (!this.showTouch() || !playing) return;
    const L = this.layout();
    // 余白が狭い時はフィールドの上に重ねるので半透明(0.35)
    g.globalAlpha = L.narrow ? 0.35 : 0.8;
    g.strokeStyle = '#ffffff'; g.fillStyle = 'rgba(255,255,255,0.12)'; g.lineWidth = 2;
    // ❚❚
    const P = L.pause;
    g.beginPath(); g.roundRect ? g.roundRect(P.x, P.y, P.s, P.s, 8) : g.rect(P.x, P.y, P.s, P.s); g.fill(); g.stroke();
    g.fillStyle = '#ffffff'; g.fillRect(P.x + 14, P.y + 12, 5, 20); g.fillRect(P.x + 25, P.y + 12, 5, 20);
    // アビリティのボタン(左右とも同じ見た目。押している間に光るのは押した方)
    g.textAlign = 'center'; g.textBaseline = 'middle';
    L.abilities.forEach((A, i) => { g.save();
    g.fillStyle = this.abil?.i === i ? 'rgba(255,255,255,0.45)' : 'rgba(255,255,255,0.12)';
    g.beginPath(); g.arc(A.x, A.y, A.r, 0, Math.PI * 2); g.fill(); g.stroke();
    g.fillStyle = '#ffffff'; g.font = 'bold 14px sans-serif';
    g.fillText('アビリティ', A.x, A.y);
    if (cue?.pct && (!L.narrow || this.fieldRect)) { // PC の配置でボタンが画面に重なる時は出さない(仲間の名前に重なる。割合はキーの絵の右にも出る)
      g.font = 'bold 13px sans-serif'; g.fillText(cue.pct, A.x, A.y + A.r * 0.5); // MP が 40 に足りない時の威力の割合(版 0.0.10、N-44)
    }
    // アビリティの合図(D181):言葉は出さず、ボタンをピンクに光らせる。残り拍数の数字はボタンの中、MP 不足の「MP 40」は横はボタンの上(縦はボタンの中)
    //  ◎ の拍はボタンが強く光り、輪が広がって消える(「離す!」の代わり)
    if (cue?.block > 0) { // 敵の番で押せない時:字は出さず、0.3 秒だけ暗くして縁を敵の番の紫に(版 0.0.9、N-43)
      g.globalAlpha = cue.block; g.fillStyle = 'rgba(4,5,11,0.6)'; g.strokeStyle = cue.blockColor; g.lineWidth = 4; g.beginPath(); g.arc(A.x, A.y, A.r, 0, Math.PI * 2); g.fill(); g.stroke();
    } else if (cue && (cue.glow > 0 || cue.text)) {
      const a0 = g.globalAlpha; g.globalAlpha = Math.max(a0, 0.9);
      if (cue.glow > 0) {
        g.save(); g.globalAlpha = (cue.big ? 0.45 : 0.25) * cue.glow; g.fillStyle = '#ffb8e6'; g.beginPath(); g.arc(A.x, A.y, A.r, 0, Math.PI * 2); g.fill();
        g.globalAlpha = Math.min(1, 0.3 + 0.7 * cue.glow); g.strokeStyle = '#ffb8e6'; g.lineWidth = cue.big ? 6 : 4; g.beginPath(); g.arc(A.x, A.y, A.r + 3, 0, Math.PI * 2); g.stroke(); g.restore();
      }
      if (cue.big && cue.burst != null) { g.save(); g.globalAlpha = 1 - cue.burst; g.strokeStyle = '#ffb8e6'; g.lineWidth = 3; g.beginPath(); g.arc(A.x, A.y, A.r + 4 + A.r * 0.8 * cue.burst, 0, Math.PI * 2); g.stroke(); g.restore(); }
      if (cue.text) {
        const inside = L.portrait || A.low || /^\d+$/.test(cue.text), ty = inside ? A.y - A.r * 0.45 : A.y - A.r - 16;
        g.font = `bold ${cue.big ? 20 : 15}px sans-serif`; g.lineJoin = 'round'; g.lineWidth = 4; g.strokeStyle = 'rgba(0,0,0,0.85)';
        g.strokeText(cue.text, A.x, ty); g.fillStyle = '#ffb8e6'; g.fillText(cue.text, A.x, ty);
      }
      g.globalAlpha = a0;
    }
    g.restore(); });
    // 攻撃エリア・移動の場所の説明(最初の数秒だけ)
    if (hints) {
      g.globalAlpha *= 0.6; g.fillStyle = '#ffffff'; g.font = '12px sans-serif';
      const hy = L.portrait ? L.band.y + L.band.h - 16 : this.fieldRect ? this.fieldRect.bottom - 16 : vh - 18; // スマホの配置ではレーンの帯に重ねない。縦は下の帯の中
      const atkSide = this.swap ? '左' : '右';
      g.fillText(L.portrait ? `攻撃(${atkSide}半分)` : `攻撃(${atkSide}半分どこでも)`, this.swap ? vw * 0.25 : vw * 0.75, hy);
      g.fillText('移動・タップで攻撃', this.swap ? vw * 0.75 : vw * 0.25, hy);
      g.globalAlpha = L.narrow ? 0.35 : 0.8;
    }
    // ジョイスティック
    if (this.joy) {
      const j = this.joy, dx = j.x - j.ox, dy = j.y - j.oy, d = Math.hypot(dx, dy), k = d > JOY_R ? JOY_R / d : 1;
      g.beginPath(); g.arc(j.ox, j.oy, JOY_R, 0, Math.PI * 2); g.fillStyle = 'rgba(255,255,255,0.08)'; g.fill(); g.stroke();
      g.beginPath(); g.arc(j.ox + dx * k, j.oy + dy * k, 22, 0, Math.PI * 2); g.fillStyle = 'rgba(255,255,255,0.5)'; g.fill();
    }
    // 攻撃エリアの波紋
    const now = performance.now();
    this.ripples = this.ripples.filter((r) => now - r.at < 250);
    for (const r of this.ripples) {
      const k = (now - r.at) / 250;
      g.globalAlpha = (L.narrow ? 0.35 : 0.8) * (1 - k);
      g.beginPath(); g.arc(r.x, r.y, 10 + 30 * k, 0, Math.PI * 2); g.stroke();
    }
    g.globalAlpha = 1;
  }
}
