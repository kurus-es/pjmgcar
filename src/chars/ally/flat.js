// 版 0.0.7 の味方の絵(設計書 1.4、依頼者が見本 B を選んだ。Q26):平たいドット絵の立ち絵(正面向き、2 頭身)。
// 絵はこのファイルの表(ドットの並び)で手で描いた。外の素材・画像・生成の道具は使っていない。既存作品のキャラクターに似せていない。
// 表は左の半分だけを書き、右は鏡に写す(sym)。タンクの盾は別の表を重ねる(左右が違う所。守りの形では前の真ん中へ)。
// 1 文字 = 1 マス、'.' は空。行 0 = 頭の上、最後の行 = 足の裏。
// 約束は index.js と同じ:draw(g, s)・例外を投げない・読み込みで DOM に触らない・drawImage は 1 回の draw で 1 回。
//
// 形(帳の横 = ポーズ、縦 = 色の版 ふつう・被弾の赤):
//   base ふつう / walkA・walkB 片足を上げる(8 分の拍で入れ替え) / guard 盾を前の真ん中に構える(タンク。自機は base と同じ)
//   攻撃は表を替えず、上ほど atkDir の横へ寄せて描く(今の絵の「上の層ほど寄る」と同じ考え、一番上で 2 px)
//   拍の頭で背が 6 % 伸びる(息)。被弾の赤は index.js の toRed(色相 345〜360 度)

const sym = (halves) => halves.map((h) => h + [...h].reverse().join(''));
const paste = (rows, over, ox, oy) => rows.map((r, y) => {
  const o = over[y - oy]; if (!o) return r;
  const a = [...r]; [...o].forEach((ch, i) => { if (ch !== '.' && a[ox + i] !== undefined) a[ox + i] = ch; }); return a.join('');
});

const PLAYER = {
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
  legs: 3, // 下から何行が脚か(歩きで片足を上げる)
  height: 30, // 画面の上の背(px、meScale・?allysize の前)
};

const TANK_BODY = sym([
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
]);
const SHIELD = [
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
];
const TANK = {
  palette: { k: '#16284e', a: '#5a9cf0', l: '#dbe8f8', d: '#3466b8', g: '#a6b6cc', v: '#7ff0ff', s: '#ffeae0', w: '#ffffff', p: '#ffa8c0', y: '#ffd88a', o: '#24406e' },
  rows: paste(TANK_BODY, SHIELD, 0, 13), // ふつう:盾は左の手に下げる
  guardRows: paste(TANK_BODY, SHIELD, 9, 14), // 守り:盾を前の真ん中に構える(目と頬は見えたまま。盾の先は足の下で切れる)
  legs: 4,
  height: 38,
};

export const FLAT = { player: PLAYER, tank: TANK };
const FPOSES = ['base', 'walkA', 'walkB', 'guard'];
const num = (v, d) => (typeof v === 'number' && Number.isFinite(v) ? v : d);

// 歩き:片方の脚(左半分 / 右半分)を 1 マス上げる
function poseRows(def, pose) {
  if (pose === 'guard') return def.guardRows || def.rows;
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

function buildFlatAtlas(def, toRed, hex) {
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

// size:背の倍率を返す関数(?allysize、0.8〜1.5。呼ぶたびに読む。URL を読む前に作られても効くように)
export function createFlat(kind, shadow, toRed, hex, size) {
  const isTank = kind === 'tank';
  const def = isTank ? TANK : PLAYER;
  const H = def.rows.length, W = def.rows[0].length, px0 = def.height / H;
  const [shX, shY] = shadow;
  const sizeK = () => { const v = typeof size === 'function' ? num(size(), 1) : 1; return Math.min(1.5, Math.max(0.8, v)); };
  let atlas = null, failed = false, flip = false;
  return {
    // height:足元から頭のてっぺんまで(px、meScale の前)。stretch:寝たカメラの heightK で伸びるか(立て札なので伸びない)
    info: { size: [W, H], get px() { return px0 * sizeK(); }, get height() { return def.height * sizeK(); }, stretch: false, colors: Object.keys(def.palette).length, style: 'b', name: isTank ? 'タンク(守り手)' : '自機(走り手)' },
    draw(g, s) {
      if (!g || !s || typeof g.save !== 'function') return;
      try { body(g, s); } catch { /* 例外を投げない(設計書 1.4)。描けなかった回は何も描かない */ }
    },
  };
  function pickPose(s) {
    if (isTank && num(s.guard, 0) > 0.5) return 'guard';
    if (s.moving) return Math.floor(num(s.beat, 0) * 2) % 2 ? 'walkB' : 'walkA'; // 8 分の拍で足を入れ替える
    return 'base';
  }
  function body(g, s) {
    const x = num(s.x, 0), y = num(s.y, 0), face = num(s.face, 0), alpha = num(s.alpha, 1);
    if (!atlas && !failed) { try { atlas = typeof document !== 'undefined' ? buildFlatAtlas(def, toRed, hex) : null; } catch { atlas = null; } if (!atlas) failed = true; }
    const sx = Math.sin(face); if (Math.abs(sx) > 0.2) flip = sx < 0; // 左右は face から。上下へ動く時は前の向きのまま(ちらつかない)
    g.save();
    try {
      g.globalAlpha *= alpha;
      // 足元の影(当たりの位置の手がかり。今の絵と同じ大きさ・位置)
      g.fillStyle = 'rgba(2,6,20,0.5)';
      g.beginPath(); g.ellipse(x, y, shX, shY, 0, 0, Math.PI * 2); g.fill();
      if (atlas) {
        g.imageSmoothingEnabled = false;
        const pose = pickPose(s);
        const sx0 = FPOSES.indexOf(pose) * W, sy0 = (s.blink ? 1 : 0) * H;
        const px = px0 * sizeK();
        // 拍の頭で少し伸びる(息)。立て札なので heightK(寝たカメラの伸び)は使わない(設計書 1.4)
        // pop:アビリティを離した時の伸び(main.js の meStretch、1〜1.25)。standSy:カメラが床ごと縦を縮めた倍率(?tilt=off の lowD)。
        //  絵だけ 1 / standSy 倍に戻す(字の TEXT_SY と同じ考え。影は床なので縮んだまま)。レビュー V007 の指摘 1・2
        const pop = Math.max(1, Math.min(1.5, num(s.pop, 1))), sy = Math.max(0.5, Math.min(1, num(s.standSy, 1)));
        const k = (1 + 0.06 * Math.max(0, Math.min(1, num(s.pulse, 0)))) * pop / sy;
        const dw = W * px, dh = H * px * k, foot = Math.min(shY, 2 * px);
        // 攻撃:当てた直後 0.15 秒、上ほど atkDir の横へ寄せる(足元は動かさない)
        const atk = num(s.atk, 99), lean = atk >= 0 && atk < 0.15 ? 2 * (1 - atk / 0.15) : 0;
        const lx = Math.cos(num(s.atkDir, 0)) * lean;
        g.translate(x, y + foot);
        if (lean) g.transform(1, 0, -lx / dh, 1, 0, 0); // y が上へ -dh の所で x が +lx
        if (flip) g.scale(-1, 1);
        g.drawImage(atlas, sx0, sy0, W, H, -dw / 2, -dh, dw, dh);
      }
    } finally { g.restore(); }
  }
}
