// 遊ぶ曲と速さ(版 0.0.8、設計書 1.5・1.6)。組 = songs/<曲>-<BPM>/ の 9 組
export const SONGS = ['kawari', 'jazz', 'chip'];
export const BPMS = [130, 140, 150];

// ?song= の読み方:曲の名前 → 曲だけ決めて速さはランダム / <曲>-<BPM> → 組を決め打ち / ほか(test など)→ そのフォルダをそのまま
export function parseSong(v) {
  const q = String(v).trim().toLowerCase(); // 大文字で書いても同じ曲
  if (SONGS.includes(q)) return { song: q, bpm: null, id: null };
  const m = /^([a-z]+)-(\d+)$/.exec(q);
  if (m && SONGS.includes(m[1]) && BPMS.includes(Number(m[2]))) return { song: m[1], bpm: Number(m[2]), id: q };
  return { song: null, bpm: null, id: q };
}
// ?bpm=:130・140・150 だけ。変な値は null(ランダムのまま)
export const parseBpm = (v) => (BPMS.includes(Number(v)) && String(v).trim() !== '' ? Number(v) : null);
// 次に遊ぶ速さ:3 つから同じ割合。同じ曲を続けて遊ぶ時は前の速さを除く。last = 最後に遊んだ { song, bpm }
export function pickBpm(song, last, fixed = null, rnd = Math.random) {
  if (fixed) return fixed;
  const c = BPMS.filter((b) => !(last && last.song === song && last.bpm === b));
  return c[Math.min(c.length - 1, Math.floor(rnd() * c.length))];
}
