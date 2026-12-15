// 版 0.0.7 の絵の見本 C(設計書 1.3):今の立体の積み上げ(輪切りの層)のまま 2 頭身に。
// 頭を大きく、胴と脚を太く短く、目を足す。層の表は手で書く代わりに、球と楕円の柱をこのファイルの式で
// 輪切りにして作る(外の素材・画像・生成の道具は使っていない)。作るのは最初の呼び出しの時だけ。
// 出す形は player.js・tank.js と同じ({ size, voxel, hip, palette, layers, poses })なので、index.js の帳の作りでそのまま描ける。
// 1 層 = 上から見た W 行 × W 文字。行 0 = 正面、layers[0] = 足の裏。

function grid(W) { return Array.from({ length: W }, () => Array(W).fill('.')); }
const toRows = (gr) => gr.map((r) => r.join(''));

// o: { W, layers, voxel, hip, palette, legs:[z0,z1,r,dx], body:[z0,z1,rx,ry,ch], arm:[z0,z1,rx,ry,ch], head:[zc,rz,r], hair, skin, eye:[z0,z1,dx], shield?, visor? }
function build(o, pose) {
  const { W } = o, c = (W - 1) / 2, out = [];
  for (let z = 0; z < o.layers; z++) {
    const gr = grid(W);
    const set = (x, y, ch) => { if (x >= 0 && x < W && y >= 0 && y < W) gr[y][x] = ch; };
    // 脚(2 本の柱)。歩き:片足を前・片足を後ろへ 1 マス
    const [l0, l1, lr, ldx] = o.legs;
    if (z >= l0 && z <= l1) {
      for (const side of [-1, 1]) {
        const off = pose === 'walkA' ? side : pose === 'walkB' ? -side : 0;
        for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) {
          if (Math.hypot(x - (c + side * ldx), y - (c + off)) <= lr) set(x, y, z === l0 ? o.boot : o.leg);
        }
      }
    }
    // 胴と腕(楕円の柱)
    for (const part of [o.arm, o.body]) {
      const [z0, z1, rx, ry, ch] = part;
      if (z < z0 || z > z1) continue;
      for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) {
        if (((x - c) / rx) ** 2 + ((y - c) / ry) ** 2 <= 1) set(x, y, z === z1 && part === o.body ? o.collar : ch);
      }
    }
    // 頭(球)。前の下半分が顔、ほかは髪(兜)。顔の前の面の 2 列に目
    const [hz, hrz, hr] = o.head;
    const dz = (z - hz) / hrz;
    if (Math.abs(dz) <= 1) {
      const rr = hr * Math.sqrt(1 - dz * dz);
      for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) {
        if (Math.hypot(x - c, y - c) > rr) continue;
        const front = y < c - rr * 0.25;
        const face = front && z <= hz + hrz * 0.35 && z >= hz - hrz * 0.85;
        set(x, y, face ? o.skin : (o.visor && front && z === Math.round(hz + hrz * 0.45) ? o.visor : o.hair));
      }
      // 目:顔の前の面(いちばん前の顔のマス)
      const [e0, e1, edx] = o.eye;
      if (z >= e0 && z <= e1) {
        for (const side of [-1, 1]) {
          const x = Math.round(c + side * edx);
          for (let y = 0; y < W; y++) if (gr[y][x] === o.skin) { gr[y][x] = z === e1 ? o.eyeHi : o.eyeCh; break; }
        }
      }
    }
    // 盾(タンク):前の左に立てた板
    if (o.shield) {
      const [z0, z1, x0, x1, y0] = o.shield;
      if (z >= z0 && z <= z1) for (let x = x0; x <= x1; x++) { set(x, y0, (z === z1 || x === x0 || x === x1) ? o.shieldRim : o.shieldCh); set(x, y0 + 1, o.shieldRim); }
    }
    out.push(toRows(gr));
  }
  return out;
}

function makeDef(o) {
  const base = build(o, 'base');
  const diff = (ls) => Object.fromEntries(ls.map((l, i) => [i, l]).filter(([i, l]) => l.join('') !== base[i].join('')));
  return {
    size: [o.W, o.W], voxel: o.voxel, hip: o.hip, palette: o.palette, layers: base,
    poses: { walkA: diff(build(o, 'walkA')), walkB: diff(build(o, 'walkB')) },
  };
}

let cache = null;
export function chibiDefs() {
  if (cache) return cache;
  const player = makeDef({
    W: 14, layers: 20, voxel: 1.5, hip: 5,
    palette: { a: '#0a1a33', b: '#3ff0ff', c: '#d8e4f0', d: '#1e8fc0', e: '#12446e', f: '#ffffff', g: '#6f86a3', h: '#a8faff' },
    legs: [0, 3, 1.6, 2], leg: 'e', boot: 'a',
    body: [4, 8, 3.6, 3.0, 'd'], collar: 'f', arm: [5, 7, 4.8, 1.6, 'd'],
    head: [13.5, 6, 6.2], hair: 'b', skin: 'c', eye: [12, 13, 2.2], eyeCh: 'a', eyeHi: 'f',
  });
  const tank = makeDef({
    W: 18, layers: 22, voxel: 1.75, hip: 5,
    palette: { a: '#0d2350', b: '#4aa3ff', c: '#d8e4f0', d: '#1d4f9a', e: '#3ff0ff', f: '#ffffff', g: '#7d8fa8', h: '#34496b' },
    legs: [0, 3, 2.1, 2.6], leg: 'h', boot: 'a',
    body: [4, 9, 5.2, 4.2, 'b'], collar: 'g', arm: [6, 8, 6.6, 2.0, 'g'],
    head: [15, 6, 7.2], hair: 'd', skin: 'c', visor: 'e', eye: [13, 14, 2.6], eyeCh: 'a', eyeHi: 'f',
    shield: [2, 12, 1, 8, 0], shieldCh: 'g', shieldRim: 'c',
  });
  cache = { player, tank };
  return cache;
}
