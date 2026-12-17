// 味方(自機・タンク)をスプライトスタッキングで描く部品(デザイン(味方) V002-3)。
// 約束は workflow/management/work/V002-design.md の 1・3・4 章。ally/ の外は読まない。
//
//   import { createAlly, CONTRACT } from './ally/index.js';
//   const art = createAlly('player');   // または 'tank'
//   art.draw(g, s);                     // s は設計書 3.4 の表
//
// 作り: 輪切りの表(player.js・tank.js)を、最初の draw の時に 1 枚の帳(アトラス)へ描いておく。
// 帳の横 = 層、縦 = ポーズ(base・walkA・walkB・attack・guard)× 色の版(ふつう・赤)。1 マス = 帳の 1 ドット。
// 描く時は層ごとに translate → rotate(face) → drawImage(voxel 倍)。ぼかさない(8 ビットの見た目)。
// 読み込みの時は何も描かない・DOM に触らない(設計書 1.4)。
// 版 0.0.7:ふだんは平たいドット絵の立ち絵(flat.js)。この積み上げの絵は ?ally=old の時だけ(createStack)。
import { PLAYER } from './player.js';
import { TANK } from './tank.js';
import { createFlat } from './flat.js'; // 版 0.0.7 の絵(平たいドット絵の立ち絵、見本 B)

export const CONTRACT = 1;

const POSES = ['base', 'walkA', 'walkB', 'attack', 'guard'];
const TINTS = 2; // 0 = ふつう、1 = 被弾の赤
const MAX_DRAWS = 80; // 1 回の draw の drawImage の上限(設計書 3.6)
const SHADOW = { player: [9, 6], tank: [13, 8.5] }; // 足元の影の楕円の半径(px)。make-layers.mjs と同じ数

const num = (v, d) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const hex = (c) => { const n = parseInt(String(c).slice(1), 16) || 0; return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
const lerp = (a, b, k) => a.map((x, i) => Math.round(x + (b[i] - x) * k));

// 被弾の赤(色相 345〜360 度):明るさを保って、暗い赤 → #ff4060 → 白寄りの赤 に写す
const RED_DARK = [60, 6, 22], RED = [255, 64, 96], RED_LIGHT = [255, 168, 184];
function toRed(c) {
  const L = (0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2]) / 255;
  return L < 0.55 ? lerp(RED_DARK, RED, L / 0.55) : lerp(RED, RED_LIGHT, (L - 0.55) / 0.45);
}

function poseLayers(def, pose) {
  const over = (def.poses && def.poses[pose]) || {};
  return def.layers.map((layer, i) => over[i] || layer);
}

function buildAtlas(def) {
  const [W, D] = def.size, H = def.layers.length;
  const cnv = document.createElement('canvas');
  cnv.width = W * H; cnv.height = D * POSES.length * TINTS;
  const a = cnv.getContext('2d');
  // 色: 層ごとの段の暗さ(下ほど暗い)× 色の版。前もって文字列にしておく
  const pal = Object.fromEntries(Object.entries(def.palette).map(([k, c]) => [k, hex(c)]));
  const color = (ch, i, tint) => {
    let c = lerp([0, 0, 0], pal[ch], 0.68 + 0.32 * (i / (H - 1)));
    if (tint) c = toRed(c);
    return `rgb(${c[0]},${c[1]},${c[2]})`;
  };
  POSES.forEach((pose, pi) => {
    const layers = poseLayers(def, pose);
    for (let tint = 0; tint < TINTS; tint++) {
      const oy = (pi * TINTS + tint) * D;
      layers.forEach((rows, i) => {
        const ox = i * W;
        rows.forEach((row, y) => {
          // 同じ色の続きは 1 つの四角で塗る(前もって描く時間を減らす)
          for (let x = 0; x < W;) {
            const ch = row[x];
            let e = x + 1; while (e < W && row[e] === ch) e++;
            if (ch !== '.' && pal[ch]) { a.fillStyle = color(ch, i, tint); a.fillRect(ox + x, oy + y, e - x, 1); }
            x = e;
          }
        });
      });
    }
  });
  return cnv;
}

// style:版 0.0.7(設計書 1.4)。'old' = 0.0.6 までの積み上げの絵(?ally=old)、ほか(空・変な値も)= 平たいドット絵(既定)
// size:平たい絵の背の倍率を返す関数(?allysize。積み上げの絵には効かない)
export function createAlly(kind, style, size) {
  const k = kind === 'tank' ? 'tank' : 'player';
  if (style === 'old') return createStack(k, k === 'tank' ? TANK : PLAYER);
  return createFlat(k, SHADOW[k], toRed, hex, size);
}

function createStack(kind, def) {
  const isTank = kind === 'tank';
  const [W, D] = def.size, H = def.layers.length, vox = def.voxel, hip = def.hip ?? 0;
  const [shX, shY] = SHADOW[isTank ? 'tank' : 'player'];
  let atlas = null, failed = false;

  function pickPose(s) {
    if (isTank && num(s.guard, 0) > 0.5) return 'guard';
    if (num(s.atk, 99) < 0.15 && num(s.atk, 99) >= 0 && def.poses.attack) return 'attack';
    if (s.moving) return Math.floor(num(s.beat, 0) * 2) % 2 ? 'walkB' : 'walkA'; // 8 分の拍で足を入れ替える
    return 'base';
  }

  return {
    // height:一番上の層の高さ(px、meScale の前、heightK 1 の時)。stretch:寝たカメラの heightK で伸びる
    info: { layers: H, size: [W, D], voxel: vox, height: (H - 1) * vox, stretch: true, colors: Object.keys(def.palette).length, name: isTank ? 'タンク(守り手)' : '自機(走り手)' },
    draw(g, s) {
      if (!g || !s || typeof g.save !== 'function') return;
      try { drawBody(g, s); } catch { /* 例外を投げない(設計書 1.4)。描けなかった回は何も描かない */ }
    },
  };

  function drawBody(g, s) {
    const x = num(s.x, 0), y = num(s.y, 0), face = num(s.face, 0), hk = num(s.heightK, 1);
    const pxScale = num(s.pxScale, 1) > 0 ? num(s.pxScale, 1) : 1, alpha = num(s.alpha, 1);
    if (!atlas && !failed) {
      try { atlas = typeof document !== 'undefined' ? buildAtlas(def) : null; } catch { atlas = null; }
      if (!atlas) failed = true;
    }
    g.save();
    try {
      g.globalAlpha *= alpha;
      // 足元の影(当たりの位置の手がかり)
      g.fillStyle = 'rgba(2,6,20,0.5)';
      g.beginPath(); g.ellipse(x, y, shX, shY, 0, 0, Math.PI * 2); g.fill();
      if (atlas) {
        g.imageSmoothingEnabled = false;
        const pose = pickPose(s);
        const sy0 = (POSES.indexOf(pose) * TINTS + (s.blink ? 1 : 0)) * D;
        const step = vox * hk;
        let rep = Math.max(1, Math.min(3, Math.ceil(step * pxScale)));
        while (rep > 1 && H * rep > MAX_DRAWS) rep--;
        // 待機・歩き:拍の頭で上半身が 1 マス伸びる(息をする)。脚は地面に残す
        const breath = step * Math.max(0, Math.min(1, num(s.pulse, 0)));
        // 攻撃:上の層ほど atkDir へ寄せる(一番上で 2 px)
        const atk = num(s.atk, 99), lean = pose === 'attack' ? 2 * (1 - atk / 0.15) : 0;
        const ad = num(s.atkDir, 0), lx = Math.cos(ad) * lean, ly = Math.sin(ad) * lean;
        const dw = W * vox, dh = D * vox;
        for (let i = 0; i < H; i++) {
          const sx0 = i * W;
          for (let k = 0; k < rep; k++) {
            const z = i + k / rep, up = i > hip ? (z - hip) / (H - 1 - hip) : 0, f = z / (H - 1);
            g.save();
            g.translate(x + lx * f, y - z * step - breath * up + ly * f);
            g.rotate(face);
            g.drawImage(atlas, sx0, sy0, W, D, -dw / 2, -dh / 2, dw, dh);
            g.restore();
          }
        }
      }
    } finally { g.restore(); }
  }
}
