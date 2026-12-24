// 配る物を作る台本(版 0.0.3)。node tools/build-web.mjs [名前]
// index.html・manifest.json・src/・3 曲 × 3 つの速さの 9 組(songs/<曲>-<BPM>/)・songs/test/ だけを dist/web/ に写し、dist/<名前>.zip を作る。
// - 前の dist/web/ と zip は消して作り直す
// - zip の一番上に index.html、中の区切りは '/'。ファイル名は大文字・小文字まで元のまま(itch.io は区別する)
// - 同じ中身なら同じ zip になるよう、並びは名前順、時刻は固定(1980-01-01 00:00)、圧縮は deflate(zlib)
// 外の部品は使わない(Node の fs・path・zlib だけ)。
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const NAME = process.argv[2] || 'pjMgcar-web';
const SETS = ['kawari', 'jazz', 'chip'].flatMap((s) => [130, 140, 150].map((b) => `songs/${s}-${b}`)); // songs/kawari(124)は比べる基準なので配らない
const INCLUDE = ['index.html', 'manifest.json', 'src', ...SETS, 'songs/test'];
const DIST = path.join(ROOT, 'dist');
const OUT = path.join(DIST, 'web');
const ZIP = path.join(DIST, `${NAME}.zip`);

// 写す物の一覧('/' 区切りの相対パス、名前順)
function listFiles(rel) {
  const abs = path.join(ROOT, rel);
  const st = fs.statSync(abs); // 無ければここで止まる
  if (st.isFile()) return [rel];
  return fs.readdirSync(abs).sort().flatMap((n) => listFiles(`${rel}/${n}`));
}
const files = INCLUDE.flatMap(listFiles).sort();

fs.rmSync(OUT, { recursive: true, force: true });
fs.rmSync(ZIP, { force: true });
for (const f of files) {
  const dst = path.join(OUT, f);
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  fs.copyFileSync(path.join(ROOT, f), dst);
}

// --- zip(PKZIP 2.0、deflate。フォルダの項目は作らない) ---
const CRC = new Uint32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc32 = (buf) => { let c = 0xffffffff; for (const b of buf) c = CRC[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const DOS_TIME = 0, DOS_DATE = (0 << 9) | (1 << 5) | 1; // 1980-01-01 00:00
const locals = [], centrals = [];
let offset = 0;
for (const f of files) {
  const data = fs.readFileSync(path.join(OUT, f));
  const name = Buffer.from(f, 'utf8');
  const def = zlib.deflateRawSync(data, { level: 9 });
  const stored = def.length >= data.length; // 縮まない物(WAV など)はそのまま
  const body = stored ? data : def, method = stored ? 0 : 8, crc = crc32(data);
  const flags = 0x0800; // 名前は UTF-8
  const lh = Buffer.alloc(30);
  lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(flags, 6); lh.writeUInt16LE(method, 8);
  lh.writeUInt16LE(DOS_TIME, 10); lh.writeUInt16LE(DOS_DATE, 12); lh.writeUInt32LE(crc, 14);
  lh.writeUInt32LE(body.length, 18); lh.writeUInt32LE(data.length, 22); lh.writeUInt16LE(name.length, 26); lh.writeUInt16LE(0, 28);
  const ch = Buffer.alloc(46);
  ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(flags, 8); ch.writeUInt16LE(method, 10);
  ch.writeUInt16LE(DOS_TIME, 12); ch.writeUInt16LE(DOS_DATE, 14); ch.writeUInt32LE(crc, 16);
  ch.writeUInt32LE(body.length, 20); ch.writeUInt32LE(data.length, 24); ch.writeUInt16LE(name.length, 28);
  ch.writeUInt32LE(offset, 42);
  locals.push(lh, name, body); centrals.push(ch, name);
  offset += lh.length + name.length + body.length;
}
const cd = Buffer.concat(centrals);
const end = Buffer.alloc(22);
end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10);
end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(offset, 16);
fs.writeFileSync(ZIP, Buffer.concat([...locals, cd, end]));

const total = files.reduce((s, f) => s + fs.statSync(path.join(OUT, f)).size, 0);
console.log(`dist/web/ ${files.length} ファイル ${(total / 1048576).toFixed(2)} MB`);
console.log(`dist/${NAME}.zip ${(fs.statSync(ZIP).size / 1048576).toFixed(2)} MB`);
