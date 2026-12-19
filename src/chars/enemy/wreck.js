// N-35(版 0.0.8、設計書 3.3):割れた敵の形。?wreck=m(中)・l(大)。段 1 = HP 1/2、2 = HP 1/4、3 = 倒れた後
// 結晶と台座(どちらも凸の立体)を平面で切って塊に分け、塊ごとに動かす。切り口(中の面)も本物の面なので、輪郭ごと割れる。
//  - 座標は半径 1 の形(x = 画面の右、y = 手前、z = 上)。結晶は中心から、台座と倒れた後の塊は床から
//  - 形は段ごとに 1 回だけ作って使い回す(時刻で変わらない)。点・面の上限(160・200)は enemy/index.js の頭の決まり
const TAU = Math.PI * 2;
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a) => { const m = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / m, a[1] / m, a[2] / m]; };
const lerp3 = (a, b, k) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
const keyOf = (p) => p.map((v) => Math.round(v * 1e5)).join(',');
const uniq = (pts) => { const m = new Map(); for (const p of pts) if (!m.has(keyOf(p))) m.set(keyOf(p), p); return [...m.values()]; };
const mean = (pts) => pts.reduce((a, p) => [a[0] + p[0] / pts.length, a[1] + p[1] / pts.length, a[2] + p[2] / pts.length], [0, 0, 0]);

// 立体 = 面の並び { p: 点の並び, cut: 切り口か }。n·p ≥ d の側を残し、切り口に面を張る
function clip(solid, n, d) {
  const out = [], rim = [];
  for (const f of solid) {
    const q = [];
    for (let i = 0; i < f.p.length; i++) {
      const a = f.p[i], b = f.p[(i + 1) % f.p.length], da = dot(n, a) - d, db = dot(n, b) - d;
      if (da >= 0) q.push(a);
      if ((da >= 0) !== (db >= 0)) { const c = lerp3(a, b, da / (da - db)); q.push(c); rim.push(c); }
    }
    const u = uniq(q); if (u.length >= 3) out.push({ p: u, cut: f.cut });
  }
  const r = uniq(rim);
  if (r.length >= 3) { // 切り口の点を、まん中のまわりの順に並べる
    const c = mean(r), e1 = norm(cross(n, Math.abs(n[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0])), e2 = cross(n, e1);
    const ang = (p) => { const v = [p[0] - c[0], p[1] - c[1], p[2] - c[2]]; return Math.atan2(dot(v, e2), dot(v, e1)); };
    out.push({ p: r.sort((a, b) => ang(a) - ang(b)), cut: true });
  }
  return out;
}
const keep = (s, n, d) => clip(s, norm(n), d);
const split = (s, n, d) => { const u = norm(n); return [clip(s, u, d), clip(s, [-u[0], -u[1], -u[2]], -d)]; }; // [n の側, 反対の側]
const chip = (s, n, d) => { const u = norm(n); return clip(s, [-u[0], -u[1], -u[2]], -d); }; // n の向きの角を落とす

function rot([rx, ry, rz], v) {
  let [x, y, z] = v, c = Math.cos(rx), s = Math.sin(rx);
  [y, z] = [y * c - z * s, y * s + z * c];
  c = Math.cos(ry); s = Math.sin(ry); [x, z] = [x * c + z * s, -x * s + z * c];
  c = Math.cos(rz); s = Math.sin(rz); return [x * c - y * s, x * s + y * c, z];
}
const mapS = (s, fn) => s.map((f) => ({ ...f, p: f.p.map(fn) }));
// pivot のまわりに回してから動かす
const move = (s, off, r = [0, 0, 0], pivot = [0, 0, -0.3]) => mapS(s, (v) => { const q = rot(r, [v[0] - pivot[0], v[1] - pivot[1], v[2] - pivot[2]]); return [q[0] + pivot[0] + off[0], q[1] + pivot[1] + off[1], q[2] + pivot[2] + off[2]]; });
// 回してから、(x, y) の所で高さ z0 の上に置く
function rest(s, x, y, z0, r) {
  const c = mean(uniq(s.flatMap((f) => f.p))), t = mapS(s, (v) => rot(r, [v[0] - c[0], v[1] - c[1], v[2] - c[2]]));
  const lo = Math.min(...t.flatMap((f) => f.p.map((p) => p[2])));
  return mapS(t, (v) => [v[0] + x, v[1] + y, v[2] - lo + z0]);
}

function crystal() {
  const ring = (rho, z, off) => Array.from({ length: 8 }, (_, i) => { const a = (i + off) / 8 * TAU; return [Math.cos(a) * rho, Math.sin(a) * rho, z]; });
  const lo = ring(0.31, -0.13, 0), mi = ring(0.41, 0, 0.5), up = ring(0.28, 0.17, 0), bot = [0, 0, -0.3], top = [0, 0, 0.34], out = [];
  for (let i = 0; i < 8; i++) { const j = (i + 1) % 8, h = (i + 7) % 8; for (const p of [[bot, lo[i], lo[j]], [lo[i], lo[j], mi[i]], [mi[i], mi[h], lo[i]], [up[i], up[j], mi[i]], [mi[i], mi[h], up[i]], [top, up[i], up[j]]]) out.push({ p, cut: false }); }
  return out;
}
function plinth() {
  const ring = (rho, z) => Array.from({ length: 8 }, (_, i) => { const a = (i + 0.5) / 8 * TAU; return [Math.cos(a) * rho, Math.sin(a) * rho, z]; });
  const a = ring(0.9, 0), b = ring(0.78, 0.12), out = [{ p: b, cut: false }, { p: a, cut: false }];
  for (let i = 0; i < 8; i++) { const j = (i + 1) % 8; out.push({ p: [a[i], a[j], b[j], b[i]], cut: false }); }
  return out;
}
// 破片(細長い三角の錐)
const shard = (l) => { const v = [[0, 0, l], [l * 0.45, 0, -l * 0.4], [-l * 0.25, l * 0.38, -l * 0.4], [-l * 0.25, -l * 0.38, -l * 0.4]]; return [[0, 1, 2], [0, 2, 3], [0, 3, 1], [1, 3, 2]].map((f, i) => ({ p: f.map((k) => v[k]), cut: i === 0 })); };

// body:結晶の座標(回る・浮く)/ floor:床の座標(動かない)/ base:台座。blades = 残る羽根(half = 先が折れた羽根)、ring = 残る輪の面
const MAKE = {
  m1() {
    const [R, L] = split(crystal(), [1, 0.1, 0.22], 0.03);
    return { body: [move(chip(R, [0.75, 0.6, 0.45], 0.27), [0.03, 0, 0], [0, 0.09, 0]), move(L, [-0.03, 0, 0], [0, -0.09, 0])], base: [plinth()], blades: [1, 2, 3], half: [0], ring: (i) => true };
  },
  m2() {
    const [R, L] = split(crystal(), [1, 0.1, 0.3], 0.02);
    return { body: [move(chip(R, [0.7, 0.6, 0.5], 0.24), [0.18, 0, 0], [0, 0.32, 0]), move(chip(L, [-0.6, 0.7, 0.2], 0.31), [-0.18, 0, 0.02], [0, -0.28, 0])], base: [plinth()], blades: [2, 3], half: [3], ring: (i) => i < 1 || i > 4 };
  },
  m3() {
    const [R, L] = split(crystal(), [1, 0.1, 0.3], 0.02), [RU, RL] = split(R, [-0.35, 0.1, 1], 0.0);
    const [A, B] = split(plinth(), [1, -0.45, 0], 0.1);
    return { floor: [rest(L, -0.3, -0.12, 0.12, [0.1, -0.5, 0.1]), rest(RL, 0.3, -0.1, 0.12, [0.1, 0.45, 0]), rest(RU, 0.2, 0.42, 0.12, [0.5, 1.2, 0.5]), rest(shard(0.17), -0.42, 0.42, 0.12, [1.4, 0.3, 0.6])],
      base: [move(A, [0.03, -0.01, 0]), move(B, [-0.03, 0.01, 0])], blades: [], half: [], ring: (i) => i % 3 === 0 };
  },
  l1() {
    const [R, L] = split(crystal(), [1, 0.1, 0.35], 0.02);
    return { body: [move(chip(R, [0.7, 0.6, 0.5], 0.25), [0.17, 0, 0], [0, 0.3, 0]), move(chip(L, [-0.6, 0.6, -0.3], 0.3), [-0.17, 0, 0.03], [0, -0.26, 0]),
      move(shard(0.12), [0.02, 0.1, 0.36], [0.4, 0.5, 0], [0, 0, 0]), move(shard(0.11), [0.56, 0.2, 0.14], [1.2, 0.2, 0], [0, 0, 0]), move(shard(0.1), [-0.58, 0.16, 0.2], [0.3, -0.9, 0], [0, 0, 0]), move(shard(0.08), [0.04, 0.3, -0.12], [0.9, 0, 0.7], [0, 0, 0])],
      floor: [rest(shard(0.2), 0.5, 0.36, 0.12, [1.5, 0.2, -0.7])], base: [plinth()], blades: [1, 2, 3], half: [], ring: (i) => i !== 2 };
  },
  l2() {
    const [R, L] = split(crystal(), [1, 0.1, 0.25], 0.01), [RU, RL] = split(R, [-0.4, 0.1, 1], 0.0), [LU, LL] = split(L, [0.5, 0, 1], 0.05);
    return { body: [move(RU, [0.26, 0, 0.13], [0, 0.4, 0], [0.15, 0, 0.1]), move(RL, [0.2, 0.05, -0.02], [0, 0.2, 0], [0.15, 0, -0.1]), move(LU, [-0.18, 0, 0.2], [0, -0.3, 0], [-0.1, 0, 0.15]), move(LL, [-0.24, 0.05, -0.02], [0, -0.25, 0], [-0.15, 0, -0.1]),
      move(shard(0.12), [0.62, 0.1, -0.02], [1.2, 0.2, 0], [0, 0, 0]), move(shard(0.1), [-0.64, 0.1, 0.12], [0.3, -0.9, 0], [0, 0, 0])],
      floor: [rest(shard(0.2), 0.48, 0.38, 0.12, [1.5, 0.2, -0.7]), rest(shard(0.18), -0.46, 0.42, 0.12, [1.4, 0.2, 0.9])],
      base: [chip(chip(plinth(), [0.8, 0.6, 0.25], 0.76), [-0.9, 0.25, 0.3], 0.8)], blades: [2], half: [2], ring: (i) => i > 5, light: 0.34 };
  },
  l3() {
    const [R, L] = split(crystal(), [1, 0.1, 0.25], 0.01), [RU, RL] = split(R, [-0.4, 0.1, 1], 0.0), [LU, LL] = split(L, [0.5, 0, 1], 0.05), [LLa, LLb] = split(LL, [0, 1, 0.2], 0.0);
    const [A, B] = split(plinth(), [1, -0.35, 0], 0.08);
    return { floor: [rest(RL, 0.32, -0.2, 0.12, [0.2, 0.9, 0.2]), rest(LU, -0.3, -0.22, 0.12, [0.4, -1.1, 0]), rest(RU, 0.22, 0.4, 0.12, [0.9, 1.3, 0.4]), rest(LLa, -0.36, 0.36, 0.12, [0.7, -0.6, 0.3]), rest(LLb, -1.1, 0.34, 0, [1.3, 0.4, 0.2]),
      rest(shard(0.2), 1.08, 0.42, 0, [1.5, 0.2, -0.5]), rest(shard(0.17), 0.36, 1.08, 0, [1.4, 0.2, 0.9]), rest(shard(0.13), -0.5, 1.02, 0, [1.4, 0.8, 0.2])],
      base: [move(A, [0.07, -0.02, 0]), move(B, [-0.07, 0.03, 0])], blades: [], half: [], ring: () => false }; // 輪は粉々(点の上限 160 に収めるため描かない)
  },
};

const cache = new Map();
// 塊 = { v: 点, f: [{ i: 点の番号, n: 外向き, c: まん中, cut }], c: 塊のまん中 }
function pack(solid) {
  const v = uniq(solid.flatMap((f) => f.p)), at = new Map(v.map((p, i) => [keyOf(p), i])), c = mean(v), f = [];
  for (const s of solid) {
    const i = s.p.map((p) => at.get(keyOf(p))), fc = mean(s.p);
    let n = [0, 0, 0]; for (let k = 1; k + 1 < s.p.length; k++) { const a = s.p[0], b = s.p[k], d = s.p[k + 1], m = cross([b[0] - a[0], b[1] - a[1], b[2] - a[2]], [d[0] - a[0], d[1] - a[1], d[2] - a[2]]); n = [n[0] + m[0], n[1] + m[1], n[2] + m[2]]; }
    if (Math.hypot(...n) < 1e-6) continue;
    n = norm(n); if (dot(n, [fc[0] - c[0], fc[1] - c[1], fc[2] - c[2]]) < 0) n = [-n[0], -n[1], -n[2]];
    f.push({ i, n, c: fc, cut: s.cut });
  }
  return { v, f, c };
}
export function wreckShape(kind, stage) {
  const id = `${kind}${stage}`; if (!MAKE[id]) return null;
  if (!cache.has(id)) {
    const m = MAKE[id](), chunks = (l) => (l || []).map(pack);
    const s = { body: chunks(m.body), floor: chunks(m.floor), base: chunks(m.base), blades: m.blades, half: m.half, ring: m.ring, light: m.light || 0 };
    const all = [...s.body, ...s.floor, ...s.base], ringI = Array.from({ length: 12 }, (_, i) => i).filter(m.ring), ringN = ringI.length, ringV = new Set(ringI.flatMap((i) => [i, (i + 1) % 12])).size * 2;
    // 羽根は 1 枚 6 点・8 面(先が折れた羽根も同じと数える)、輪は使う点だけ
    s.verts = all.reduce((a, c) => a + c.v.length, 0) + m.blades.length * 6 + m.half.filter((k) => !m.blades.includes(k)).length * 6 + ringV;
    s.faces = all.reduce((a, c) => a + c.f.length, 0) + m.blades.length * 8 + m.half.filter((k) => !m.blades.includes(k)).length * 8 + ringN;
    cache.set(id, s);
  }
  return cache.get(id);
}
