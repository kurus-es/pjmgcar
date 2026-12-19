// 版 0.0.2 の敵(ボス)の部品。デザイン(敵)V002-2 が作った。
// 約束は workflow/management/work/V002-design.md の 1・2・4 章。
// 形: 「浮く結晶」― 台座(八角の低い台)の上に、多面の結晶の核が浮き、4 枚の羽根と光の輪がまわりを回る。
//   - Canvas 2D の中の小さな 3D(点を回す → 斜めの投影 → 裏を捨てる → 奥から塗る)。外部の道具・絵の素材は使わない
//   - 読み込みの時には何も描かない・DOM に触らない。例外は外へ投げない(info.lastError に残す)
//   - 面 125・点 122(上限 200・160)。足元から 1.4r の円の中、足元の輪郭は 1.0r の円の中(0.9r)

import { wreckShape } from './wreck.js'; // N-35(版 0.0.8):割れた形

export const CONTRACT = 1;

const TAU = Math.PI * 2;
const DEG = Math.PI / 180;
const LOOKS = ['alive', 'broken', 'rage', 'shadow'];
const LIGHT = (() => { const v = [-0.4, -0.5, 0.75], m = Math.hypot(v[0], v[1], v[2]); return [v[0] / m, v[1] / m, v[2] / m]; })();
const WHITE = [255, 255, 255];
// N-35(版 0.0.8):やられの赤み。被弾の赤・予兆のオレンジより暗く、茶に寄せる
const RUST = [92, 34, 22], CRACK_DARK = [16, 6, 8];
// 切り口(中の面)[暗い色, 光の当たった色]:外の面より明るくして、割れ目が見えるように
const INNER = { alive: [[128, 44, 138], [255, 204, 250]], broken: [[98, 76, 108], [226, 196, 226]] };

const num = (v, d) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const clamp01 = (v) => (v > 0 ? (v < 1 ? v : 1) : 0);
const lerp = (a, b, k) => a + (b - a) * k;
const mix = (a, b, k) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
const css = (c) => `rgb(${c[0] | 0},${c[1] | 0},${c[2] | 0})`;
const cssa = (c, a) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a.toFixed(3)})`;

// 面の組
const G_BASE = 0, G_BODY = 1, G_BLADE = 2, G_SPIKE = 3, G_RING = 4;

// 色(色相 270〜320 度のマゼンタ〜紫と紺・黒。オレンジ・緑・シアンは使わない)
// 組ごとに [暗い色, 光の当たった色]。edge = 光る縁の色、edgeK = 組ごとの縁の強さ
const PAL = {
  alive: {
    g: [[[12, 6, 30], [86, 28, 140]], [[52, 8, 92], [255, 61, 242]], [[30, 8, 72], [150, 60, 235]], [[70, 6, 80], [255, 90, 230]], [[40, 10, 90], [200, 90, 255]]],
    edge: [255, 160, 246], edgeK: [0.2, 0.16, 0.55, 0.45, 0.6], eye: WHITE, core: [255, 214, 246],
  },
  rage: {
    g: [[[30, 6, 50], [150, 40, 200]], [[90, 10, 100], [255, 96, 236]], [[60, 8, 90], [235, 80, 255]], [[110, 10, 110], [255, 150, 245]], [[70, 10, 100], [255, 110, 250]]],
    edge: [255, 214, 246], edgeK: [0.3, 0.3, 0.55, 0.7, 0.8], eye: WHITE, core: [255, 214, 246],
  },
  broken: { // 灰紫(#6c5c84 が軸)。ひびだけが拍で光る
    g: [[[20, 18, 28], [84, 74, 104]], [[34, 28, 46], [108, 92, 132]], [[28, 24, 38], [96, 84, 120]], [[28, 24, 38], [96, 84, 120]], [[30, 26, 40], [100, 88, 124]]],
    edge: [150, 136, 170], edgeK: [0.12, 0.12, 0.18, 0.18, 0.2], eye: [154, 144, 168], crack: [214, 160, 255],
  },
  shadow: { // 黒い影に、マゼンタの細い縁
    g: [[[2, 1, 6], [16, 6, 26]], [[2, 1, 6], [22, 8, 34]], [[2, 1, 6], [18, 6, 30]], [[2, 1, 6], [18, 6, 30]], [[2, 1, 6], [18, 6, 30]]],
    edge: [255, 61, 242], edgeK: [1, 1, 1, 1, 1], eye: [255, 61, 242],
  },
};

// 3×3 の行列(行の順)
const matRz = (a) => { const c = Math.cos(a), s = Math.sin(a); return [c, -s, 0, s, c, 0, 0, 0, 1]; };
const matMul = (A, B) => {
  const o = new Array(9);
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) o[r * 3 + c] = A[r * 3] * B[c] + A[r * 3 + 1] * B[3 + c] + A[r * 3 + 2] * B[6 + c];
  return o;
};
// 上(+Z)を向き dir の方へ ang だけ倒す
function matTilt(dir, ang) {
  const kx = -Math.sin(dir), ky = Math.cos(dir), c = Math.cos(ang), s = Math.sin(ang), t = 1 - c;
  return [c + t * kx * kx, t * kx * ky, s * ky, t * kx * ky, c + t * ky * ky, -s * kx, -s * ky, s * kx, c];
}
const matScale = (M, k) => M.map((v) => v * k);

export function createBoss(opts) {
  const R = num(opts && opts.r, 40) > 0 ? num(opts && opts.r, 40) : 40;

  // ---------- 点の並び ----------
  const V_BASE = 0, V_BODY = 16, V_BLADE = 42, V_SPIKE = 66, V_RING = 98, V = 122;
  // 台座: 下の八角(半径 0.9r、高さ 0)と上の八角(0.78r、0.12r)
  const baseTpl = [];
  for (let i = 0; i < 8; i++) { const a = (i + 0.5) / 8 * TAU; baseTpl.push([Math.cos(a) * 0.9 * R, Math.sin(a) * 0.9 * R, 0]); }
  for (let i = 0; i < 8; i++) { const a = (i + 0.5) / 8 * TAU; baseTpl.push([Math.cos(a) * 0.78 * R, Math.sin(a) * 0.78 * R, 0.12 * R]); }
  // 結晶(中心からの高さ): 下の先・下の輪・まん中の輪(半歩ずらす)・上の輪・上の先
  const bodyTpl = [[0, 0, -0.3 * R]];
  const ring = (n, rho, z, off) => { for (let i = 0; i < n; i++) { const a = (i + off) / n * TAU; bodyTpl.push([Math.cos(a) * rho * R, Math.sin(a) * rho * R, z * R]); } };
  ring(8, 0.31, -0.13, 0); ring(8, 0.41, 0, 0.5); ring(8, 0.28, 0.17, 0);
  bodyTpl.push([0, 0, 0.34 * R]);

  // ---------- 面 ----------
  // ring: 両面(裏でも描く)。part: 外向きを決める中心(0 台座・1 結晶・2+k 羽根・6+j とげ)
  const faces = [];
  const F = (idx, grp, part, two = false) => faces.push({ idx, grp, part, two });
  for (let i = 0; i < 8; i++) { const j = (i + 1) % 8; F([i, j, 8 + j, 8 + i], G_BASE, 0); }
  F([8, 9, 10, 11, 12, 13, 14, 15], G_BASE, 0);
  const B = V_BODY, LO = B + 1, MI = B + 9, UP = B + 17, TOP = B + 25;
  for (let i = 0; i < 8; i++) {
    const j = (i + 1) % 8;
    F([B, LO + i, LO + j], G_BODY, 1);
    F([LO + i, LO + j, MI + i], G_BODY, 1); // まん中の輪 i は 下の輪 i と i+1 の間
    F([MI + i, MI + (i + 7) % 8, LO + i], G_BODY, 1);
    F([UP + i, UP + j, MI + i], G_BODY, 1);
    F([MI + i, MI + (i + 7) % 8, UP + i], G_BODY, 1);
    F([TOP, UP + i, UP + j], G_BODY, 1);
  }
  for (let k = 0; k < 4; k++) {
    const o = V_BLADE + k * 6; // 0 根・1 先・2 左・3 右・4 外の背・5 内の背
    for (const r of [4, 5]) { F([o, o + 2, o + r], G_BLADE, 2 + k); F([o + 2, o + 1, o + r], G_BLADE, 2 + k); F([o + 1, o + 3, o + r], G_BLADE, 2 + k); F([o + 3, o, o + r], G_BLADE, 2 + k); }
  }
  for (let j = 0; j < 8; j++) { const o = V_SPIKE + j * 4; F([o, o + 1, o + 2], G_SPIKE, 6 + j); F([o, o + 2, o + 3], G_SPIKE, 6 + j); F([o, o + 3, o + 1], G_SPIKE, 6 + j); }
  for (let i = 0; i < 12; i++) { const j = (i + 1) % 12; F([V_RING + i, V_RING + j, V_RING + 12 + j, V_RING + 12 + i], G_RING, -1, true); }

  // ---------- 毎回使う入れ物 ----------
  const X = new Float64Array(V), Y = new Float64Array(V), Z = new Float64Array(V);
  const SX = new Float64Array(V), SY = new Float64Array(V);
  const PC = Array.from({ length: 14 }, () => [0, 0, 0]); // 部分の中心
  const local = Array.from({ length: V }, () => [0, 0, 0]);
  const list = faces.map(() => ({ f: null, depth: 0, n: [0, 0, 0] }));
  const info = { faces: faces.length, verts: V, name: 'ローポリ(浮く結晶)', lastError: null };
  let lastBeat = null, yawAcc = 0, ringAcc = 0;

  const put = (i, M, v, tx, ty, tz) => {
    X[i] = M[0] * v[0] + M[1] * v[1] + M[2] * v[2] + tx;
    Y[i] = M[3] * v[0] + M[4] * v[1] + M[5] * v[2] + ty;
    Z[i] = M[6] * v[0] + M[7] * v[1] + M[8] * v[2] + tz;
  };
  const tf = (M, v, tz) => [M[0] * v[0] + M[1] * v[1] + M[2] * v[2], M[3] * v[0] + M[4] * v[1] + M[5] * v[2], M[6] * v[0] + M[7] * v[1] + M[8] * v[2] + tz];
  const cyl = (rho, az, z) => [Math.cos(az) * rho * R, Math.sin(az) * rho * R, z * R];

  function drawImpl(g, s) {
    const look = LOOKS.includes(s.look) ? s.look : 'alive';
    const pal = PAL[look];
    const x0 = num(s.x, 600), y0 = num(s.y, 160), hk = num(s.heightK, 1), px = num(s.pxScale, 1) > 0 ? num(s.pxScale, 1) : 1;
    const t = num(s.t, 0), beat = num(s.beat, 0), face = num(s.face, Math.PI / 2);
    const calm = !!s.calm, eTurn = !!s.enemyTurn;
    const wreck = Math.max(0, Math.min(2, Math.floor(num(s.wreck, 0)))), rust = clamp01(num(s.rust, 0)); // N-35(0.0.8):やられの段(0〜2)と赤み
    const shape = look === 'alive' || look === 'broken' ? wreckShape(s.wreckKind, look === 'broken' ? 3 : wreck) : null; // 割れた形(?wreck=m・l。無ければ今までの形)
    const live = look === 'alive' || look === 'rage';
    // 倒れた形では構え・大技・撃つを使わない(倒れた後は攻撃が来ない)
    const wind = live ? clamp01(num(s.windup, 0)) : 0, big = live ? clamp01(num(s.big, 0)) : 0, fire = live ? clamp01(num(s.fire, 0)) : 0;
    const hit = clamp01(num(s.hit, 0));
    const P = clamp01(num(s.pulse, 0)) * (calm && look !== 'rage' ? 0.5 : 1);
    const fb = beat - Math.floor(beat), snap = 1 - (1 - fb) * (1 - fb) * (1 - fb); // 拍の頭で素早く進む

    // ---- 向き(ゆっくり回る。1 小節で 90 度以下) ----
    let spd = look === 'rage' ? 20 : look === 'shadow' ? 6 : eTurn ? 17 : 11; // 度/拍
    spd = Math.min(22, spd + 6 * big) * (calm ? 0.5 : 1) * DEG;
    if (lastBeat === null || beat < lastBeat || beat - lastBeat > 8) lastBeat = beat;
    const dB = beat - lastBeat; lastBeat = beat;
    yawAcc = (yawAcc + spd * dB) % TAU; ringAcc = (ringAcc - (look === 'rage' ? 30 : 16 + 20 * big) * DEG * dB) % TAU;
    const yaw = look === 'broken' ? 0.3 : shape ? 0.22 * Math.sin(beat * Math.PI / 8) * (calm ? 0.5 : 1) : yawAcc + spd * 0.6 * (snap - fb);

    // ---- 大きさ・高さ・傾き ----
    let sc = look === 'rage' ? 1 + 0.08 * P : look === 'shadow' ? 1 + 0.03 * P : look === 'broken' ? 1 : 1 + 0.06 * P;
    sc *= (1 - 0.04 * wind) * (1 + 0.04 * fire) * (1 + 0.03 * big);
    const bob = look === 'broken' ? 0 : 0.025 * R * Math.sin(beat * Math.PI / 2) * (calm ? 0.4 : 1);
    const zc = look === 'broken' ? 0.33 * R : (look === 'rage' ? 0.48 : 0.46) * R + 0.07 * R * wind - 0.04 * R * fire + 0.04 * R * big + bob;
    let tDir = face, tAng = -0.12 * wind + 0.12 * fire + 0.03 * Math.sin(beat * Math.PI / 2) * (calm ? 0.3 : 1);
    if (look === 'rage' && !calm) tAng += 0.035 * Math.sin(t * 13);
    if (look === 'broken') { tDir = 2.2; tAng = 0.36; }
    const Mtilt = matTilt(tDir, tAng);
    const Mb = matScale(matMul(Mtilt, matRz(yaw)), sc);

    // ---- 台座(動かない) ----
    for (let i = 0; i < 16; i++) { X[i] = baseTpl[i][0]; Y[i] = baseTpl[i][1]; Z[i] = baseTpl[i][2]; }
    PC[0][0] = 0; PC[0][1] = 0; PC[0][2] = 0.06 * R;
    // ---- 結晶 ----
    for (let i = 0; i < 26; i++) put(V_BODY + i, Mb, bodyTpl[i], 0, 0, zc);
    PC[1][0] = 0; PC[1][1] = 0; PC[1][2] = zc;
    // ---- 羽根 4 枚(結晶に付く。ちょうつがいで開く) ----
    const BROKEN_TH = [100, 112, 96, 108];
    for (let k = 0; k < 4; k++) {
      let th;
      if (look === 'broken') th = BROKEN_TH[k];
      else if (look === 'rage') th = 55 + 12 * P + 6 * Math.sin(beat * Math.PI + k);
      else if (look === 'shadow') th = 38;
      else th = lerp(38 + 6 * P - 14 * wind + 32 * fire, 100, big);
      th = Math.max(8, Math.min(112, th)) * DEG;
      const phi = (k + 0.5) * TAU / 4;
      const cp = Math.cos(phi), sp = Math.sin(phi), st = Math.sin(th), ct = Math.cos(th);
      const A = [st * cp, st * sp, ct], O = [ct * cp, ct * sp, -st], T = [-sp, cp, 0];
      const H = [0.22 * R * cp, 0.22 * R * sp, -0.08 * R], Lb = 0.4 * R, w = 0.15 * R, th2 = 0.05 * R;
      const at = (a, b, c) => [H[0] + A[0] * a + T[0] * b + O[0] * c, H[1] + A[1] * a + T[1] * b + O[1] * c, H[2] + A[2] * a + T[2] * b + O[2] * c];
      const pts = [at(0, 0, 0), at(Lb, 0, 0), at(0.55 * Lb, -w, 0), at(0.55 * Lb, w, 0), at(0.5 * Lb, 0, th2), at(0.5 * Lb, 0, -th2)];
      const pc = PC[2 + k]; pc[0] = pc[1] = pc[2] = 0;
      for (let i = 0; i < 6; i++) { const vi = V_BLADE + k * 6 + i; put(vi, Mb, pts[i], 0, 0, zc); pc[0] += X[vi] / 6; pc[1] += Y[vi] / 6; pc[2] += Z[vi] / 6; }
    }
    // ---- とげ 8 本(rage で伸びる) ----
    const spikeLen = look === 'rage' ? 0.22 + 0.04 * P : 0;
    if (spikeLen > 0) {
      for (let j = 0; j < 8; j++) {
        const psi = (j + 0.5) / 8 * TAU;
        const pts = [cyl(0.37 + spikeLen, psi, -0.05 - 0.45 * spikeLen), cyl(0.37, psi - 0.2, 0.03), cyl(0.37, psi + 0.2, 0.03), cyl(0.34, psi, -0.09)];
        const pc = PC[6 + j]; pc[0] = pc[1] = pc[2] = 0;
        for (let i = 0; i < 4; i++) { const vi = V_SPIKE + j * 4 + i; put(vi, Mb, pts[i], 0, 0, zc); pc[0] += X[vi] / 4; pc[1] += Y[vi] / 4; pc[2] += Z[vi] / 4; }
      }
    }
    // ---- 光の輪(結晶のまわりを逆に回る) ----
    let ri = 0.6, ro = 0.66, zr = zc - 0.04 * R, rTilt = tAng + 0.12 * wind, rDir = tDir;
    if (look === 'rage') { ri = 0.6; ro = 0.7; }
    ri = lerp(ri, 0.64, big) + 0.02 * fire; ro = lerp(ro, 0.74, big) + 0.03 * fire; zr -= 0.12 * R * big;
    if (look === 'broken') { ri = 0.62; ro = 0.7; zr = 0.13 * R; rTilt = 0.08; rDir = 0.9; }
    const Mr = matScale(matMul(matTilt(rDir, rTilt), matRz(look === 'broken' ? 0.4 : ringAcc)), look === 'broken' ? 1 : sc);
    for (let i = 0; i < 12; i++) {
      const a = i / 12 * TAU, c = Math.cos(a), sn = Math.sin(a);
      local[0][0] = c * ri * R; local[0][1] = sn * ri * R; local[0][2] = 0; put(V_RING + i, Mr, local[0], 0, 0, zr);
      local[0][0] = c * ro * R; local[0][1] = sn * ro * R; put(V_RING + 12 + i, Mr, local[0], 0, 0, zr);
    }

    // ---- 画面へ(斜めの投影: 高さ Z は Z × heightK だけ上) ----
    for (let i = 0; i < V; i++) { SX[i] = x0 + X[i]; SY[i] = y0 + Y[i] - Z[i] * hk; }

    // ---- 裏を捨て、明るさを決め、奥から並べる ----
    let n = 0;
    for (let fi = 0; fi < faces.length; fi++) {
      const f = faces[fi];
      if (shape) { // 結晶と台座は割れた形の方で描く。羽根と輪は残る分だけ
        if (f.grp === G_BASE || f.grp === G_BODY) continue;
        if (f.grp === G_BLADE) { const k = f.part - 2; if (shape.half.includes(k) ? f.idx.includes(V_BLADE + k * 6 + 1) : !shape.blades.includes(k)) continue; }
        if (f.grp === G_RING && !shape.ring(f.idx[0] - V_RING)) continue;
      }
      if (f.grp === G_SPIKE && spikeLen <= 0) continue;
      if (!shape && f.grp === G_RING && look === 'broken' && (fi % 3 === 2)) continue; // 割れた輪
      if (!shape && wreck >= 1 && ((f.grp === G_BLADE && f.part === 3 && (wreck >= 2 || fi % 2 === 0)) || (wreck >= 2 && ((f.grp === G_BLADE && f.part === 5 && fi % 2 === 0) || (f.grp === G_RING && fi % 4 === 1))))) continue; // N-35:欠け(段 1 は羽根 1 枚の半分、段 2 はその羽根全部ともう 1 枚の半分と輪の一部)
      const id = f.idx, a = id[0], b = id[1], c = id[2];
      const ux = X[b] - X[a], uy = Y[b] - Y[a], uz = Z[b] - Z[a], vx = X[c] - X[a], vy = Y[c] - Y[a], vz = Z[c] - Z[a];
      let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      const m = Math.hypot(nx, ny, nz); if (m < 1e-9) continue;
      nx /= m; ny /= m; nz /= m;
      let cx = 0, cy = 0, cz = 0;
      for (let k = 0; k < id.length; k++) { cx += X[id[k]]; cy += Y[id[k]]; cz += Z[id[k]]; }
      cx /= id.length; cy /= id.length; cz /= id.length;
      if (f.part >= 0) { const pc = PC[f.part]; if (nx * (cx - pc[0]) + ny * (cy - pc[1]) + nz * (cz - pc[2]) < 0) { nx = -nx; ny = -ny; nz = -nz; } }
      if (ny + nz <= 0) { if (!f.two) continue; nx = -nx; ny = -ny; nz = -nz; } // 見る向きは (0, 1, 1)
      const e = list[n++]; e.f = f; e.depth = cy + cz; e.n[0] = nx; e.n[1] = ny; e.n[2] = nz;
    }
    const order = list.slice(0, n);
    let tip = null; // 芯の光の場所(上の先)
    if (shape) {
      const add = (chunks, M, tz, grp, back) => {
        for (const c of chunks) {
          const pts = c.v.map((v) => { const q = M ? tf(M, [v[0] * R, v[1] * R, v[2] * R], tz) : [v[0] * R, v[1] * R, v[2] * R]; return [x0 + q[0], y0 + q[1] - q[2] * hk]; });
          if (M) for (const q of pts) if (!tip || q[1] < tip[1]) tip = q;
          const o = M ? tf(M, [c.c[0] * R, c.c[1] * R, c.c[2] * R], tz) : [c.c[0] * R, c.c[1] * R, c.c[2] * R];
          for (const f of c.f) {
            let nn = f.n; if (M) { nn = tf(M, f.n, 0); const m = Math.hypot(nn[0], nn[1], nn[2]) || 1; nn = [nn[0] / m, nn[1] / m, nn[2] / m]; }
            if (nn[1] * hk + nn[2] <= 1e-6) continue; // 凸の塊なので、裏を捨てれば塊の中の順はいらない
            order.push({ f: { grp, cut: f.cut }, poly: f.i.map((i) => pts[i]), n: nn, depth: o[1] + o[2] - back }); // 台座は何よりも先に描く
          }
        }
      };
      add(shape.base, null, 0, G_BASE, 100 * R); add(shape.floor, null, 0, G_BODY, 0); add(shape.body, Mb, zc, G_BODY, 0);
      if (shape.light) order.push({ light: true, depth: -R });
    }
    // 目(プレイヤーの向き。奥にある時は結晶に隠れる)
    const [ex, ey, ez] = tf(Mb, cyl(0.4, face - yaw, 0.03), zc);
    const eye = { eye: true, depth: ey + ez + 0.04 * R };
    if (!(shape && look === 'broken')) order.push(eye);
    order.sort((p, q) => p.depth - q.depth);

    const lw = Math.max(0.5, Math.min(1, 1 / px));
    const glowK = clamp01(0.6 * wind + big + fire);
    const emis = (eTurn ? 0.06 : 0) + 0.14 * big + 0.12 * fire;

    g.lineJoin = 'round'; // save / restore は draw の側で行う
    // 足元の影(当たりはここ)。globalAlpha は呼ぶ側の値をそのまま使う(こちらの番に暗くするのは呼ぶ側。R-1)
    g.fillStyle = look === 'shadow' ? 'rgba(0,0,0,0.6)' : 'rgba(4,2,16,0.5)';
    g.beginPath(); g.ellipse(x0, y0, 0.95 * R, 0.9 * R, 0, 0, TAU); g.fill();

    for (let i = 0; i < order.length; i++) {
      const e = order[i];
      if (e.eye) { drawEye(g, look, pal, x0 + ex, y0 + ey - ez * hk, wind, fire, hit); continue; }
      if (e.light) { // 割れた隙間の奥の光(明滅しない)
        const lx = x0, ly = y0 - zc * hk, rad = shape.light * R, gr = g.createRadialGradient(lx, ly, 0, lx, ly, rad);
        gr.addColorStop(0, 'rgba(255,240,255,0.95)'); gr.addColorStop(0.4, 'rgba(255,150,245,0.65)'); gr.addColorStop(1, 'rgba(255,61,242,0)');
        g.fillStyle = gr; g.beginPath(); g.arc(lx, ly, rad, 0, TAU); g.fill(); continue;
      }
      const f = e.f, [dark, lit] = f.cut ? INNER[look] : pal.g[f.grp];
      const lam = Math.max(0, e.n[0] * LIGHT[0] + e.n[1] * LIGHT[1] + e.n[2] * LIGHT[2]);
      let col = mix(dark, lit, 0.22 + 0.78 * lam);
      if (look !== 'shadow' && f.grp !== G_BASE) col = mix(col, pal.edge, emis);
      if (rust > 0 && look !== 'shadow') col = mix(col, RUST, rust * (f.cut ? 0.25 : f.grp === G_RING ? 0.5 : 1)); // N-35:赤み
      if (hit > 0) col = mix(col, WHITE, (look === 'shadow' ? 0.45 : 0.72) * hit);
      const ek = Math.min(1, pal.edgeK[f.grp] * (1 + glowK * 1.5));
      g.beginPath();
      if (e.poly) e.poly.forEach((q, k) => (k ? g.lineTo(q[0], q[1]) : g.moveTo(q[0], q[1])));
      else { const id = f.idx; g.moveTo(SX[id[0]], SY[id[0]]); for (let k = 1; k < id.length; k++) g.lineTo(SX[id[k]], SY[id[k]]); }
      g.closePath();
      g.fillStyle = css(col); g.fill();
      g.strokeStyle = css(mix(col, pal.edge, ek)); g.lineWidth = look === 'shadow' ? Math.max(lw, 1 / px * 1.2) : lw; g.stroke();
    }

    // N-35:やられのひび(暗い線。明滅しない)。段 1 は 2 本、段 2 は全部
    if (!shape && wreck > 0 && look !== 'shadow') {
      g.strokeStyle = cssa(CRACK_DARK, 0.95); g.lineWidth = Math.max(lw, wreck >= 2 ? 2.2 : 1.8);
      const n = wreck >= 2 ? WRECK_CRACKS.length : 2;
      for (let i = 0; i < n; i++) {
        g.beginPath();
        WRECK_CRACKS[i].forEach(([rho, az, z], k) => { const [qx, qy, qz] = tf(Mb, cyl(rho, az, z), zc); const sx = x0 + qx, sy = y0 + qy - qz * hk; if (k) g.lineTo(sx, sy); else g.moveTo(sx, sy); });
        g.stroke();
      }
    }
    // ひび(broken。拍で明滅)
    if (look === 'broken' && !shape) {
      const a = 0.3 + 0.6 * clamp01(num(s.pulse, 0));
      g.globalCompositeOperation = 'lighter';
      g.strokeStyle = cssa(pal.crack, a); g.lineWidth = Math.max(lw, 1.3);
      for (const path of CRACKS) {
        g.beginPath();
        path.forEach(([rho, az, z], k) => { const [qx, qy, qz] = tf(Mb, cyl(rho, az, z), zc); const sx = x0 + qx, sy = y0 + qy - qz * hk; if (k) g.lineTo(sx, sy); else g.moveTo(sx, sy); });
        g.stroke();
      }
      g.globalCompositeOperation = 'source-over';
    }

    // 芯の光(上の先。溜め・撃った時に大きく)
    if (live) {
      const tx = tip ? tip[0] : SX[V_BODY + 25], ty = tip ? tip[1] : SY[V_BODY + 25];
      const rad = (0.08 + 0.04 * P + 0.14 * big + 0.1 * fire + (look === 'rage' ? 0.04 : 0)) * R;
      const al = 0.35 + 0.25 * P + 0.4 * Math.max(big, fire);
      const gr = g.createRadialGradient(tx, ty, 0, tx, ty, rad);
      gr.addColorStop(0, cssa(pal.core, Math.min(1, al)));
      gr.addColorStop(0.45, cssa([255, 61, 242], Math.min(1, al * 0.5)));
      gr.addColorStop(1, 'rgba(255,61,242,0)');
      g.globalCompositeOperation = 'lighter';
      g.fillStyle = gr; g.beginPath(); g.arc(tx, ty, rad, 0, TAU); g.fill();
      g.globalCompositeOperation = 'source-over';
    }
  }

  return {
    info,
    draw(g, s) {
      if (!g) return;
      let saved = false;
      try { g.save(); saved = true; drawImpl(g, s || {}); }
      catch (e) { info.lastError = String(e && e.message || e); }
      finally { if (saved) g.restore(); }
    },
  };
}

// 目: 白い点(構えで大きく)。shadow はマゼンタの小さな点、broken は鈍い灰
function drawEye(g, look, pal, x, y, wind, fire, hit) {
  const R0 = look === 'shadow' ? 1.8 : look === 'broken' ? 2.4 : 3 + 1 * wind + 0.8 * fire + (look === 'rage' ? 0.5 : 0);
  if (look === 'alive' || look === 'rage') {
    g.fillStyle = cssa([255, 61, 242], 0.45 + 0.3 * wind);
    g.beginPath(); g.arc(x, y, R0 * 1.6, 0, TAU); g.fill();
  }
  g.fillStyle = css(hit > 0 && look !== 'shadow' ? mix(pal.eye, WHITE, hit) : pal.eye);
  g.beginPath(); g.arc(x, y, R0, 0, TAU); g.fill();
}

// broken のひび(結晶の座標の円柱の形: 半径 / r、向き、高さ / r)。正面(画面の下)側に置く
const CRACKS = [
  [[0.42, 1.2, 0.0], [0.37, 1.45, -0.06], [0.33, 1.32, -0.12], [0.27, 1.6, -0.19]],
  [[0.4, 1.75, 0.05], [0.34, 1.98, 0.11], [0.28, 1.86, 0.17], [0.15, 2.1, 0.27]],
  [[0.42, 1.2, 0.0], [0.4, 0.95, 0.07], [0.31, 1.05, 0.14]],
];

// N-35(版 0.0.8)やられのひび(形は CRACKS と同じ。正面の側に、上から下へ)
const WRECK_CRACKS = [
  [[0.41, 1.5, 0.02], [0.36, 1.68, -0.05], [0.33, 1.55, -0.11], [0.27, 1.75, -0.18]],
  [[0.36, 2.2, 0.1], [0.3, 2.05, 0.16], [0.24, 2.25, 0.22]],
  [[0.4, 0.95, 0.04], [0.36, 0.78, 0.1], [0.3, 0.9, 0.15], [0.22, 0.7, 0.24]],
  [[0.41, 1.9, -0.02], [0.37, 2.15, -0.08], [0.31, 2.3, -0.13]],
  [[0.39, 1.25, 0.08], [0.33, 1.1, 0.14], [0.26, 1.3, 0.2], [0.16, 1.15, 0.27]],
];
