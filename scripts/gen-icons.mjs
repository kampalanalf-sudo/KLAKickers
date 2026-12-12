#!/usr/bin/env node
/**
 * Generates the PWA icons + favicon (no external assets or deps).
 *   node scripts/gen-icons.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const OUT = path.resolve(process.cwd(), 'public');

function crc32(buf) {
  let table = crc32.table;
  if (!table) {
    table = crc32.table = new Int32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      table[n] = c;
    }
  }
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = (table[(c ^ buf[i]) & 0xff] ^ (c >>> 8)) >>> 0;
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeAndData = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(typeAndData), 0);
  return Buffer.concat([len, typeAndData, crc]);
}

function encodePng(size, pixelFn) {
  const width = size, height = size;
  const raw = Buffer.alloc(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const [r, g, b, a] = pixelFn(x / width, y / height);
      const i = (y * width + x) * 4;
      raw[i] = r; raw[i + 1] = g; raw[i + 2] = b; raw[i + 3] = a ?? 255;
    }
  }
  // PNG rows need a filter byte per row — use filter 0 (None)
  const rows = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) {
    rows[y * (width * 4 + 1)] = 0;
    raw.copy(rows, y * (width * 4 + 1) + 1, y * width * 4, (y + 1) * width * 4);
  }
  const idat = zlib.deflateSync(rows, { level: 9 });
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;   // bit depth
  ihdr[9] = 6;   // color type RGBA
  ihdr[10] = 0;  // compression
  ihdr[11] = 0;  // filter
  ihdr[12] = 0;  // interlace
  const png = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', idat),
    chunk('IEND', Buffer.alloc(0)),
  ]);
  return png;
}

function drawIcon(x, y) {
  // Safe-zone: keep content inside the middle 80% of the icon.
  const cx = 0.5, cy = 0.5;
  const dx = x - cx, dy = y - cy;
  const dist = Math.hypot(dx, dy);

  // background gradient (deep indigo to slightly lighter bottom)
  const t = y;
  let r = 11 + Math.round(10 * t);
  let g = 13 + Math.round(9 * t);
  let b = 29 + Math.round(10 * t);
  let a = 255;

  // outer subtle vignette glow
  const vig = Math.max(0, 1 - dist * 1.25);
  r = Math.round(r + 30 * vig);
  g = Math.round(g + 38 * vig);
  b = Math.round(b + 44 * vig);

  // concentric signal rings (cyan)
  const rings = [0.10, 0.17, 0.24, 0.31];
  for (const rad of rings) {
    const d = Math.abs(dist - rad);
    if (d < 0.012) {
      const alpha = d < 0.004 ? 0.95 : 0.55;
      r = Math.round(r * (1 - alpha) + 110 * alpha);
      g = Math.round(g * (1 - alpha) + 227 * alpha);
      b = Math.round(b * (1 - alpha) + 255 * alpha);
    }
  }

  // amber center dot
  if (dist < 0.085) {
    r = 255; g = 196; b = 107;
  } else if (dist < 0.115) {
    const alpha = 1 - dist / 0.115;
    r = Math.round(r * (1 - alpha) + 255 * alpha);
    g = Math.round(g * (1 - alpha) + 196 * alpha);
    b = Math.round(b * (1 - alpha) + 107 * alpha);
  }

  return [r, g, b, a];
}

function drawMaskable(x, y) {
  // Same motif but smaller (maskable safe-zone = 80%)
  const t = y;
  let r = 11 + Math.round(10 * t);
  let g = 13 + Math.round(9 * t);
  let b = 29 + Math.round(10 * t);
  const cx = 0.5, cy = 0.5;
  const dx = x - cx, dy = y - cy;
  const dist = Math.hypot(dx, dy);
  const rings = [0.09, 0.145, 0.20];
  for (const rad of rings) {
    const d = Math.abs(dist - rad);
    if (d < 0.011) {
      r = 110; g = 227; b = 255;
    }
  }
  if (dist < 0.075) { r = 255; g = 196; b = 107; }
  return [r, g, b, 255];
}

const sizes = [
  { name: 'icon-192.png', size: 192, maskable: false },
  { name: 'icon-512.png', size: 512, maskable: false },
  { name: 'icon-maskable-512.png', size: 512, maskable: true },
  { name: 'favicon.png', size: 64, maskable: false },
];

for (const { name, size, maskable } of sizes) {
  const png = encodePng(size, maskable ? drawMaskable : drawIcon);
  const out = path.join(OUT, name === 'favicon.png' ? '' : 'icons', name);
  const dir = path.dirname(out);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(out, png);
  console.log(`wrote ${out} (${size}x${size}, ${png.length} bytes)`);
}
