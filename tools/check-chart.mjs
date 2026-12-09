// 譜面チェックをコマンドで流す: node tools/check-chart.mjs <曲名> [読めない音,...]
// songs/<曲名>/<曲名>.bms と attacks.json を src/chartcheck.js で調べて一覧を出す
import fs from 'fs';
import path from 'path';
import { fileURLToPath, pathToFileURL } from 'url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const song = process.argv[2] || 'test';
const { parseBMS } = await import(pathToFileURL(path.join(root, 'src/bms.js')));
const { checkChart } = await import(pathToFileURL(path.join(root, 'src/chartcheck.js')));
console.warn = console.info = console.error = () => {}; // chartcheck 自身のコンソール出力は止める
const buf = fs.readFileSync(path.join(root, `songs/${song}/${song}.bms`));
let text; // ゲームと同じく UTF-8 で読み、だめなら Shift_JIS
try { text = new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch { text = new TextDecoder('shift_jis').decode(buf); }
const chart = parseBMS(text);
let json = null;
try { json = JSON.parse(fs.readFileSync(path.join(root, `songs/${song}/attacks.json`), 'utf8')); } catch {}
const r = checkChart(chart, json, { missingWavs: process.argv[3] ? process.argv[3].split(',') : [] });
for (const x of [...r.errors, ...r.warnings]) console.log(`${x.level.toUpperCase().padEnd(5)} ${x.code.padEnd(14)} ${(x.where ?? '').padEnd(16)} ${x.msg}`);
const warns = r.warnings.filter((x) => x.level === 'warn').length;
console.log(`\nエラー ${r.errors.length} 件 / 警告 ${warns} 件 / お知らせ ${r.warnings.length - warns} 件`);
process.exitCode = r.errors.length ? 1 : 0;
