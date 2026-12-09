// QR を PNG に書き出す(外部ライブラリなし)。
// 使い方: node tools/make-qr.mjs <URL> <出力.png>
import { writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { makeQR } from './qrcode.js';

const [text, out] = process.argv.slice(2);
if (!text || !out) {
  console.error('使い方: node tools/make-qr.mjs <URL> <出力.png>');
  process.exit(1);
}
const qr = makeQR(text);
const quiet = 4, scale = 10;
const px = (qr.size + quiet * 2) * scale;

// 8 ビットのグレー画像(行ごとにフィルタ 0)
const raw = Buffer.alloc((px + 1) * px);
for (let y = 0; y < px; y++) {
  raw[y * (px + 1)] = 0;
  for (let x = 0; x < px; x++) {
    const mx = Math.floor(x / scale) - quiet, my = Math.floor(y / scale) - quiet;
    const dark = mx >= 0 && my >= 0 && mx < qr.size && my < qr.size && qr.modules[my][mx];
    raw[y * (px + 1) + 1 + x] = dark ? 0 : 255;
  }
}
const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc = (buf) => {
  let c = 0xffffffff;
  for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
const chunk = (type, data) => {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const c = Buffer.alloc(4); c.writeUInt32BE(crc(td));
  return Buffer.concat([len, td, c]);
};
const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(px, 0); ihdr.writeUInt32BE(px, 4);
ihdr[8] = 8; ihdr[9] = 0; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
writeFileSync(out, Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0)),
]));
console.log(`${out}(版 ${qr.version}、${px}×${px} px): ${text}`);
