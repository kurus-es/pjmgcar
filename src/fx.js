// 演出(パーティクル・衝撃波・ビーム・画面揺れ・フラッシュ・帯の文字)。
// 発光は shadowBlur を使わず、事前に作った放射グラデーションの画像を加算合成で重ねる(軽い)。
// 時間は実時間(秒)で進める。座標はフィールド内座標。

// 光の重ね描き(加算合成)。?glow=0 でふつうの重ね方にする(iPhone の重さの確かめ用、版 0.0.9 設計書 2.3)
export const LIGHT_OP = new URLSearchParams(globalThis.location?.search || '').get('glow') === '0' ? 'source-over' : 'lighter';

const glowCache = new Map();
export function glowTex(color) {
  let c = glowCache.get(color);
  if (c) return c;
  c = document.createElement('canvas');
  c.width = c.height = 64;
  const x = c.getContext('2d');
  const gr = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, color);
  gr.addColorStop(0.25, color);
  gr.addColorStop(1, 'rgba(0,0,0,0)');
  x.fillStyle = gr;
  x.fillRect(0, 0, 64, 64);
  glowCache.set(color, c);
  return c;
}
// 加算合成で光の玉を置く
export function glow(g, x, y, r, color, alpha = 1) {
  const prevOp = g.globalCompositeOperation, prevA = g.globalAlpha;
  g.globalCompositeOperation = LIGHT_OP;
  g.globalAlpha = prevA * alpha;
  g.drawImage(glowTex(color), x - r, y - r, r * 2, r * 2);
  g.globalCompositeOperation = prevOp;
  g.globalAlpha = prevA;
}

const MAX_PARTICLES = 500;

export class Fx {
  constructor() {
    this.parts = [];
    this.rings = [];
    this.beams = [];
    this.flashes = []; // 画面全体
    this.banners = [];
    this.shakeAmp = 0;
    this.now = 0;
  }

  update(dt) {
    this.now += dt;
    for (const p of this.parts) { p.life -= dt; p.x += p.vx * dt; p.y += p.vy * dt; p.vx *= p.drag; p.vy *= p.drag; }
    this.parts = this.parts.filter((p) => p.life > 0);
    for (const list of [this.rings, this.beams, this.flashes, this.banners]) for (const e of list) e.life -= dt;
    this.rings = this.rings.filter((e) => e.life > 0);
    this.beams = this.beams.filter((e) => e.life > 0);
    this.flashes = this.flashes.filter((e) => e.life > 0);
    this.banners = this.banners.filter((e) => e.life > 0);
    this.shakeAmp = Math.max(0, this.shakeAmp - dt * 40);
  }

  burst(x, y, color, n = 16, speed = 220, size = 6, life = 0.5) {
    for (let i = 0; i < n && this.parts.length < MAX_PARTICLES; i++) {
      const a = Math.random() * Math.PI * 2, s = speed * (0.3 + Math.random() * 0.7);
      this.parts.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: life * (0.6 + Math.random() * 0.4), max: life, size: size * (0.6 + Math.random() * 0.8), color, drag: 0.92 });
    }
  }
  ring(x, y, color, r0 = 10, r1 = 80, life = 0.35, width = 4) { this.rings.push({ x, y, color, r0, r1, life, max: life, width }); }
  beam(x1, y1, x2, y2, color, width = 6, life = 0.15) { this.beams.push({ x1, y1, x2, y2, color, width, life, max: life }); }
  flash(color, life = 0.25, alpha = 0.35) { this.flashes.push({ color, life, max: life, alpha }); }
  banner(text, color, life = 1.2, sub = '', scale = 1) { this.banners.push({ text, color, sub, life, max: life, scale }); } // scale = 文字と帯の大きさ(ENEMY は小さく)
  shake(amp) { this.shakeAmp = Math.max(this.shakeAmp, amp); }
  shakeOffset() {
    if (this.shakeAmp <= 0) return [0, 0];
    return [(Math.random() - 0.5) * this.shakeAmp, (Math.random() - 0.5) * this.shakeAmp];
  }

  // フィールド内の演出。proj(x, y) → { x, y, k, ky, ok } を渡すと、窓の座標へ写して描く(寝たカメラ、版 0.0.5)
  drawWorld(g, proj = null) {
    if (proj) { this.drawWorldProj(g, proj); return; }
    g.save();
    g.globalCompositeOperation = LIGHT_OP;
    for (const b of this.beams) {
      const k = b.life / b.max;
      g.globalAlpha = k;
      g.strokeStyle = b.color; g.lineCap = 'round';
      g.lineWidth = b.width * 2.5; g.globalAlpha = k * 0.3;
      g.beginPath(); g.moveTo(b.x1, b.y1); g.lineTo(b.x2, b.y2); g.stroke();
      g.lineWidth = b.width; g.globalAlpha = k;
      g.beginPath(); g.moveTo(b.x1, b.y1); g.lineTo(b.x2, b.y2); g.stroke();
      g.strokeStyle = '#fff'; g.lineWidth = Math.max(1, b.width / 3);
      g.beginPath(); g.moveTo(b.x1, b.y1); g.lineTo(b.x2, b.y2); g.stroke();
    }
    for (const r of this.rings) {
      const k = 1 - r.life / r.max;
      const rad = r.r0 + (r.r1 - r.r0) * (1 - (1 - k) * (1 - k));
      g.globalAlpha = 1 - k;
      g.strokeStyle = r.color; g.lineWidth = r.width * (1 - k * 0.6);
      g.beginPath(); g.arc(r.x, r.y, rad, 0, Math.PI * 2); g.stroke();
    }
    for (const p of this.parts) {
      const k = p.life / p.max;
      g.globalAlpha = k;
      const s = p.size * (0.5 + k);
      g.drawImage(glowTex(p.color), p.x - s, p.y - s, s * 2, s * 2);
    }
    g.restore();
  }

  // 寝たカメラの時:線は両端を、輪は床の楕円に、粒は真ん中を写して近さの大きさで
  drawWorldProj(g, proj) {
    g.save();
    g.globalCompositeOperation = LIGHT_OP;
    for (const b of this.beams) {
      const p1 = proj(b.x1, b.y1), p2 = proj(b.x2, b.y2);
      if (!p1.ok || !p2.ok) continue;
      const k = b.life / b.max, s = (p1.k + p2.k) / 2;
      g.strokeStyle = b.color; g.lineCap = 'round';
      g.lineWidth = b.width * 2.5 * s; g.globalAlpha = k * 0.3;
      g.beginPath(); g.moveTo(p1.x, p1.y); g.lineTo(p2.x, p2.y); g.stroke();
      g.lineWidth = b.width * s; g.globalAlpha = k;
      g.beginPath(); g.moveTo(p1.x, p1.y); g.lineTo(p2.x, p2.y); g.stroke();
      g.strokeStyle = '#fff'; g.lineWidth = Math.max(1, b.width / 3) * s;
      g.beginPath(); g.moveTo(p1.x, p1.y); g.lineTo(p2.x, p2.y); g.stroke();
    }
    for (const r of this.rings) {
      const c = proj(r.x, r.y); if (!c.ok) continue;
      const k = 1 - r.life / r.max;
      const rad = r.r0 + (r.r1 - r.r0) * (1 - (1 - k) * (1 - k));
      g.globalAlpha = 1 - k;
      g.strokeStyle = r.color; g.lineWidth = r.width * (1 - k * 0.6) * c.k;
      g.beginPath(); g.ellipse(c.x, c.y, rad * c.k, Math.max(0.5, rad * c.ky), 0, 0, Math.PI * 2); g.stroke();
    }
    for (const p of this.parts) {
      const c = proj(p.x, p.y); if (!c.ok) continue;
      const k = p.life / p.max;
      g.globalAlpha = k;
      const s = p.size * (0.5 + k) * c.k;
      g.drawImage(glowTex(p.color), c.x - s, c.y - s, s * 2, s * 2);
    }
    g.restore();
  }

  // 画面全体の演出(フラッシュ・帯の文字)
  drawScreen(g, W, H, cx, cy) {
    for (const f of this.flashes) {
      g.globalAlpha = (f.life / f.max) * f.alpha;
      g.fillStyle = f.color; g.fillRect(0, 0, W, H);
    }
    g.globalAlpha = 1;
    // 区間開始の帯の文字。予兆を隠さないよう、(cx, cy) = フィールドの上端に細い帯で出す
    for (const b of this.banners) {
      const k = 1 - b.life / b.max; // 0→1
      const a = k < 0.12 ? k / 0.12 : k > 0.7 ? (1 - k) / 0.3 : 1;
      const sc = 1 + 0.2 * Math.max(0, 1 - k / 0.12);
      g.save();
      g.globalAlpha = a;
      g.translate(cx, cy);
      const bs = b.scale ?? 1, hh = 24 * bs;
      g.fillStyle = 'rgba(0,0,0,0.5)'; g.fillRect(-400, -hh, 800, hh * 2);
      g.fillStyle = b.color; g.fillRect(-400, -hh, 800, 2); g.fillRect(-400, hh - 2, 800, 2);
      g.scale(sc * bs, sc * bs);
      g.font = 'bold 30px sans-serif'; g.textAlign = b.sub ? 'right' : 'center'; g.textBaseline = 'middle';
      const tx = b.sub ? -10 : 0;
      g.lineWidth = 7; g.strokeStyle = b.color; g.globalAlpha = a * 0.35; g.strokeText(b.text, tx, 0);
      g.globalAlpha = a; g.fillStyle = '#fff'; g.fillText(b.text, tx, 0);
      if (b.sub) { g.font = '15px sans-serif'; g.textAlign = 'left'; g.fillStyle = '#dfe8ff'; g.fillText(b.sub, 10, 1); }
      g.restore();
    }
  }
}
