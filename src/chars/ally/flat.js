// 版 0.0.7 の絵の見本 A・B(設計書 1.3):平たいドット絵の立ち絵(正面向き、2 頭身)。
// 絵はこのファイルの表(ドットの並び)で手で描いた。外の素材・画像・生成の道具は使っていない。
// 表は左の半分だけを書き、右は鏡に写す(sym)。盾は別の表を重ねる(左右が違う所)。
// 1 文字 = 1 マス、'.' は空。行 0 = 頭の上、最後の行 = 足の裏。
// 約束は index.js と同じ:draw(g, s)・例外を投げない・読み込みで DOM に触らない・drawImage は 1 回の draw で 2 まで。

const sym = (halves) => halves.map((h) => h + [...h].reverse().join(''));
const paste = (rows, over, ox, oy) => rows.map((r, y) => {
  const o = over[y - oy]; if (!o) return r;
  const a = [...r]; [...o].forEach((ch, i) => { if (ch !== '.' && a[ox + i] !== undefined) a[ox + i] = ch; }); return a.join('');
});

// A:小さいドット絵(16 × 16 ほど、今のネオンの色のまま、点の目)
const A_PLAYER = {
  palette: { k: '#0a1a33', c: '#3ff0ff', h: '#a8faff', s: '#d8e4f0', w: '#ffffff', b: '#1e8fc0', d: '#12446e' },
  rows: sym([
    '.....kkk',
    '...kkccc',
    '..kcchcc',
    '.kcccccc',
    '.kcsssss',
    '.kcsskss',
    '.kcsskss',
    '.kcsssss',
    '..ksssss',
    '...kkkkk',
    '..kbbbww',
    '.kbkbbbb',
    '.ksbbbbb',
    '..kddddd',
    '...kddk.',
    '...kkkk.',
  ]),
  legs: 2, // 下から何行が脚か(歩きで片足を上げる)
  height: 28, // 画面の上の背(px、meScale の前)
};
const A_TANK = {
  palette: { k: '#0d2350', a: '#4aa3ff', l: '#d8e4f0', d: '#1d4f9a', g: '#7d8fa8', v: '#3ff0ff', s: '#d8e4f0' },
  rows: paste(sym([
    '......kkkk',
    '....kkaaaa',
    '...kaalaaa',
    '..kaalaaaa',
    '..kddddddd',
    '..kdkkkkkk',
    '..kdksssss',
    '..kdksskss',
    '..kdksssss',
    '...kkkkkkk',
    '.kggkaaaaa',
    '.kggkaaavv',
    '..kakaaaaa',
    '..kskddddv',
    '...kkkdddd',
    '......kak.',
    '......kak.',
    '.....kkkk.',
  ]), [
    '.kkkkk.',
    'klllllk',
    'klavalk',
    'klvvvlk',
    'klavalk',
    'klaaalk',
    '.klalk.',
    '..klk..',
    '...k...',
  ], 0, 9),
  legs: 3,
  height: 36,
};

// B:大きめのドット絵(24 × 24 ほど、目と頬が描ける、色は今の色を柔らかく)
const B_PLAYER = {
  palette: { k: '#1a2a4a', c: '#5ad8f0', h: '#b8f4ff', s: '#ffeae0', w: '#ffffff', i: '#3a8fe0', p: '#ffa8c0', b: '#58b0e8', d: '#2f6cb0', l: '#d8f4ff', o: '#24406e' },
  rows: sym([
    '........kkkk',
    '......kkcccc',
    '.....kccchcc',
    '....kcchhccc',
    '...kccchcccc',
    '...kcccccccc',
    '..kccccccccc',
    '..kccccscccs',
    '..kccsssssss',
    '..kcsskkksss',
    '..kcsswiksss',
    '..kcssiiksss',
    '...ksppsssss',
    '....kssssssk',
    '.....kkkkkkk',
    '......kbbbll',
    '.....kbbbbbl',
    '....kbkbbbbb',
    '....kbkbbbbb',
    '....kskddddd',
    '.....kkddddd',
    '......kddk..',
    '......kddk..',
    '.....kooook.',
  ]),
  legs: 3,
  height: 30,
};
const B_TANK = {
  palette: { k: '#16284e', a: '#5a9cf0', l: '#dbe8f8', d: '#3466b8', g: '#a6b6cc', v: '#7ff0ff', s: '#ffeae0', w: '#ffffff', p: '#ffa8c0', y: '#ffd88a', o: '#24406e' },
  rows: paste(sym([
    '..........kkkk',
    '........kkaaaa',
    '.......kaalaaa',
    '......kaallaaa',
    '.....kaalaaaaa',
    '.....kaaaaaaaa',
    '....kaaaaaaaaa',
    '....kddddddddd',
    '....kdkkkkkkkk',
    '....kdksssssss',
    '....kdkssskkss',
    '....kdkssswkss',
    '....kdkssppsss',
    '....kdkssssssk',
    '.....kdkkkkkkk',
    '...kgggkaaaaaa',
    '..kgglgkaaaavv',
    '..kggggkaaaavv',
    '...kaakaaaaaaa',
    '...kaakddddddy',
    '...ksskkdddddd',
    '....kk..kddddd',
    '........kaak..',
    '........kaak..',
    '.......kooook.',
    '.......kkkkkk.',
  ]), [
    '.kkkkkkkk.',
    'kllllllllk',
    'klaaaaaagk',
    'klavvvvagk',
    'klavaavagk',
    'klavvvvagk',
    'klaavvaagk',
    'klaaaaaagk',
    '.klaaaagk.',
    '.klaaaagk.',
    '..klaagk..',
    '...kggk...',
    '....kk....',
  ], 0, 13),
  legs: 4,
  height: 38,
};

export const FLAT = { a: { player: A_PLAYER, tank: A_TANK }, b: { player: B_PLAYER, tank: B_TANK } };

const FPOSES = ['base', 'walkA', 'walkB'];
const num = (v, d) => (typeof v === 'number' && Number.isFinite(v) ? v : d);

// 歩き:片方の脚(左半分 / 右半分)を 1 マス上げる
function poseRows(def, pose) {
  if (pose === 'base') return def.rows;
  const H = def.rows.length, W = def.rows[0].length, half = W / 2, y0 = H - def.legs;
  const left = pose === 'walkA';
  return def.rows.map((r, y) => {
    if (y < y0 - 1) return r;
    const a = [...r];
    for (let x = 0; x < W; x++) {
      if ((x < half) !== left) continue;
      const below = y + 1 < H ? def.rows[y + 1][x] : '.';
      if (y === y0 - 1) { if (below !== '.') a[x] = below; } // 腰の行は上がった脚で埋める
      else a[x] = below;
    }
    return a.join('');
  });
}

export function buildFlatAtlas(def, toRed, hex) {
  const H = def.rows.length, W = def.rows[0].length;
  const cnv = document.createElement('canvas');
  cnv.width = W * FPOSES.length; cnv.height = H * 2;
  const c = cnv.getContext('2d');
  const pal = Object.fromEntries(Object.entries(def.palette).map(([k, v]) => [k, hex(v)]));
  FPOSES.forEach((pose, pi) => {
    const rows = poseRows(def, pose);
    for (let tint = 0; tint < 2; tint++) {
      rows.forEach((row, y) => {
        for (let x = 0; x < W;) {
          const ch = row[x]; let e = x + 1; while (e < W && row[e] === ch) e++;
          if (ch !== '.' && pal[ch]) { const q = tint ? toRed(pal[ch]) : pal[ch]; c.fillStyle = `rgb(${q[0]},${q[1]},${q[2]})`; c.fillRect(pi * W + x, tint * H + y, e - x, 1); }
          x = e;
        }
      });
    }
  });
  return cnv;
}

export function createFlat(kind, style, shadow, toRed, hex) {
  const def = FLAT[style][kind === 'tank' ? 'tank' : 'player'];
  const H = def.rows.length, W = def.rows[0].length, px = def.height / H;
  const [shX, shY] = shadow;
  let atlas = null, failed = false, flip = false;
  return {
    info: { size: [W, H], px, height: def.height, colors: Object.keys(def.palette).length, style, name: kind === 'tank' ? 'タンク(守り手)' : '自機(走り手)' },
    draw(g, s) {
      if (!g || !s || typeof g.save !== 'function') return;
      try { body(g, s); } catch { /* 例外を投げない */ }
    },
  };
  function body(g, s) {
    const x = num(s.x, 0), y = num(s.y, 0), face = num(s.face, 0), alpha = num(s.alpha, 1);
    if (!atlas && !failed) { try { atlas = typeof document !== 'undefined' ? buildFlatAtlas(def, toRed, hex) : null; } catch { atlas = null; } if (!atlas) failed = true; }
    const sx = Math.sin(face); if (Math.abs(sx) > 0.2) flip = sx < 0; // 上下へ動く時は前の向きのまま(ちらつかない)
    g.save();
    try {
      g.globalAlpha *= alpha;
      g.fillStyle = 'rgba(2,6,20,0.5)';
      g.beginPath(); g.ellipse(x, y, shX, shY, 0, 0, Math.PI * 2); g.fill();
      if (atlas) {
        g.imageSmoothingEnabled = false;
        const pose = s.moving ? (Math.floor(num(s.beat, 0) * 2) % 2 ? 'walkB' : 'walkA') : 'base';
        const sx0 = FPOSES.indexOf(pose) * W, sy0 = (s.blink ? 1 : 0) * H;
        // 拍の頭で少し伸びる(息)。立て札なので heightK(寝たカメラの伸び)は使わない(設計書 1.4)
        const k = 1 + 0.06 * Math.max(0, Math.min(1, num(s.pulse, 0)));
        const dw = W * px, dh = H * px * k, foot = Math.min(shY, 2 * px);
        g.translate(x, y + foot);
        if (flip) g.scale(-1, 1);
        g.drawImage(atlas, sx0, sy0, W, H, -dw / 2, -dh, dw, dh);
      }
    } finally { g.restore(); }
  }
}
