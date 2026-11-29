// Renders the extension icon (gradient rounded square with a 2×2 grid of tiles) to PNGs without dependencies.
import { deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';

const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (buf) => {
  let c = 0xffffffff;
  for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
const chunk = (type, data) => {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
};

function roundedRectCoverage(x, y, rx, ry, w, h, r) {
  // 4×4 supersampling for anti-aliasing
  let hits = 0;
  for (let sy = 0; sy < 4; sy++)
    for (let sx = 0; sx < 4; sx++) {
      const px = x + (sx + 0.5) / 4;
      const py = y + (sy + 0.5) / 4;
      if (px < rx || py < ry || px > rx + w || py > ry + h) continue;
      const cx = Math.min(Math.max(px, rx + r), rx + w - r);
      const cy = Math.min(Math.max(py, ry + r), ry + h - r);
      if ((px - cx) ** 2 + (py - cy) ** 2 <= r * r) hits++;
    }
  return hits / 16;
}

function render(size) {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  const s = size / 128;
  const tiles = [
    [30, 30], [70, 30], [30, 70], [70, 70],
  ];
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0;
    for (let x = 0; x < size; x++) {
      const t = (x + y) / (2 * size);
      // gradient #355c7d -> #c06c84
      let r = 0x35 + (0xc0 - 0x35) * t;
      let g = 0x5c + (0x6c - 0x5c) * t;
      let b = 0x7d + (0x84 - 0x7d) * t;
      const bgA = roundedRectCoverage(x, y, 4 * s, 4 * s, 120 * s, 120 * s, 28 * s);
      let tileA = 0;
      for (const [tx, ty] of tiles) tileA = Math.max(tileA, roundedRectCoverage(x, y, tx * s, ty * s, 28 * s, 28 * s, 8 * s));
      tileA *= 0.95;
      r = r * (1 - tileA) + 255 * tileA;
      g = g * (1 - tileA) + 255 * tileA;
      b = b * (1 - tileA) + 255 * tileA;
      const o = y * (size * 4 + 1) + 1 + x * 4;
      raw[o] = r;
      raw[o + 1] = g;
      raw[o + 2] = b;
      raw[o + 3] = Math.round(bgA * 255);
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

mkdirSync('public/icons', { recursive: true });
for (const size of [16, 32, 48, 128]) writeFileSync(`public/icons/${size}.png`, render(size));
console.log('icons written');
