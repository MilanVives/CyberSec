// Generates 9 abstract stock PNGs for round 4 (steganography), with no dependencies.
// Deterministic: same files every run. Sizes spread from ~24 KB to ~240 KB, with pairs of
// near-equal size so a careful team can hide its secret in an image that does not stand out.
import { deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';

const OUT = new URL('../public/img/', import.meta.url);
const W = 480, H = 360;
const TARGETS_KB = [24, 40, 62, 96, 100, 156, 155, 230, 240];

const CRC = new Uint32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc32 = buf => { let c = 0xffffffff; for (const b of buf) c = CRC[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function png(rgb) {
  const raw = Buffer.alloc((W * 3 + 1) * H);
  for (let y = 0; y < H; y++) { raw[y * (W * 3 + 1)] = 0; rgb.copy(raw, y * (W * 3 + 1) + 1, y * W * 3, (y + 1) * W * 3); }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(W, 0); ihdr.writeUInt32BE(H, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}
const rng = seed => () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

function draw(i, noise) {
  const r = rng(1000 + i), rgb = Buffer.alloc(W * H * 3);
  const hue = [[40, 90, 160], [200, 80, 60], [60, 150, 90]][i % 3];
  const circles = Array.from({ length: 6 }, () => [r() * W, r() * H, 30 + r() * 90]);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let v;
    if (i % 3 === 0) v = (x + y) / (W + H);                                    // gradient + circles
    else if (i % 3 === 1) v = ((Math.floor(x / 24) + Math.floor(y / 24)) % 2) * 0.5 + 0.27; // checks
    else v = 0.5 + 0.25 * Math.sin(x / 23) + 0.25 * Math.cos(y / 17);          // waves
    for (const [cx, cy, cr] of circles) if ((x - cx) ** 2 + (y - cy) ** 2 < cr * cr) v = 1 - v;
    const o = (y * W + x) * 3;
    for (let c = 0; c < 3; c++) {
      const n = Math.round((r() - 0.5) * noise);
      rgb[o + c] = Math.max(0, Math.min(255, Math.round(hue[c] * 0.4 + v * 150 + n)));
    }
  }
  return png(rgb);
}

mkdirSync(OUT, { recursive: true });
const index = [];
TARGETS_KB.forEach((kb, i) => {
  let lo = 0, hi = 255, best = draw(i, 0);
  for (let step = 0; step < 14; step++) {                 // binary search the noise level for the target size
    const mid = (lo + hi) / 2, img = draw(i, mid);
    best = img;
    if (img.length / 1024 < kb) lo = mid; else hi = mid;
  }
  const name = `stock-${String(i + 1).padStart(2, '0')}.png`;
  writeFileSync(new URL(name, OUT), best);
  index.push({ name, size: best.length });
  console.log(name, (best.length / 1024).toFixed(1), 'KB');
});
writeFileSync(new URL('index.json', OUT), JSON.stringify(index, null, 2) + '\n');
