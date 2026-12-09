// 画像があれば画像、なければ図形で描くための読み込み係。
// loadSprites() を呼ぶと assets/img/<名前>.png を読みに行き、読めなかったものは null のまま(呼び出し側が図形で描く)。
// 今は素材を使わないので main.js は呼ばない(読み込みの失敗を出さない、N-2)。呼ばなければ drawSprite / drawFill は false を返し、図形で描かれる。
// 名前は docs/asset-requests.md のファイル名に合わせている。
export const SPRITE_NAMES = ['player', 'tank', 'boss', 'arena', 'icon_tank', 'icon_healer', 'icon_attacker'];

const images = {};

export function loadSprites(base = 'assets/img/') {
  return Promise.all(SPRITE_NAMES.map((name) => new Promise((resolve) => {
    const img = new Image();
    img.onload = () => { images[name] = img; resolve(); };
    img.onerror = () => resolve(); // ないのが普通(まだ素材がない)
    img.src = `${base}${name}.png`;
  })));
}

export const hasSprite = (name) => !!images[name];

// 中心 (x, y)、一辺 size の正方形に描く。rot はラジアン(画像の上 = 正面)。
// スプライトシート(横長)の場合は左上の正方形 1 コマだけ使う(案 A は 1 枚を回転で使う前提)。
export function drawSprite(g, name, x, y, size, rot = 0, alpha = 1) {
  const img = images[name];
  if (!img) return false;
  const s = Math.min(img.width, img.height);
  g.save();
  g.translate(x, y);
  if (rot) g.rotate(rot);
  g.globalAlpha *= alpha;
  g.drawImage(img, 0, 0, s, s, -size / 2, -size / 2, size, size);
  g.restore();
  return true;
}

// 床など、矩形いっぱいに描く画像
export function drawFill(g, name, x, y, w, h) {
  const img = images[name];
  if (!img) return false;
  g.drawImage(img, x, y, w, h);
  return true;
}
