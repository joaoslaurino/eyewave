// Draws the logo from the simulator's own Zernike code and colour map.
// Usage: node scripts/logo.mjs
import { mkdirSync, writeFileSync } from 'node:fs';
import { crc32, deflateSync } from 'node:zlib';
import { runnerImport } from 'vite';

const { module: zernike } = await runnerImport('./src/core/zernike.ts');
const { module: colour } = await runnerImport('./src/render/colormap.ts');
const modes = zernike.modesUpTo(4);

// The mark: one flat dot per mode, coloured by its azimuthal frequency m.
const dots = modes.map(
  ({ n, m }) =>
    `  <circle cx="${50 + m * 11}" cy="${12 + n * 19}" r="8.5" fill="${colour.toCss(colour.coolWarm((m + 4) / 8))}"/>`,
);
mkdirSync('public', { recursive: true });
writeFileSync(
  'public/logo.svg',
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">\n${dots.join('\n')}\n</svg>\n`,
);

// The README banner: every mode as its wavefront map, on a transparent background.
const width = 640;
const height = 560;
const step = width / 5;
const radius = step * 0.45;
const rows = Buffer.alloc(height * (1 + width * 4)); // each PNG row starts with a filter byte, 0
for (const { n, m } of modes) {
  const cx = width / 2 + (m * step) / 2;
  const cy = radius + 2 + (n * (height - 2 * radius - 4)) / 4;
  const at = (x, y) => (n === 0 ? 0 : zernike.zernike(n, m, Math.min(1, Math.hypot(x, y)), Math.atan2(y, x)));
  let peak = 1e-9;
  for (let x = -1; x <= 1; x += 0.02) {
    for (let y = -1; y <= 1; y += 0.02) if (Math.hypot(x, y) <= 1) peak = Math.max(peak, Math.abs(at(x, y)));
  }
  for (let py = Math.floor(cy - radius - 1); py <= cy + radius + 1; py++) {
    for (let px = Math.floor(cx - radius - 1); px <= cx + radius + 1; px++) {
      const x = px + 0.5 - cx;
      const y = cy - py - 0.5;
      const alpha = Math.min(1, Math.max(0, radius + 0.5 - Math.hypot(x, y))); // antialiased rim
      if (alpha === 0) continue;
      const rgb = colour.coolWarm((at(x / radius, y / radius) / peak + 1) / 2);
      rows.set([...rgb.map(Math.round), Math.round(255 * alpha)], py * (1 + width * 4) + 1 + px * 4);
    }
  }
}

function chunk(type, data) {
  const body = Buffer.concat([Buffer.from(type), data]);
  const out = Buffer.alloc(body.length + 8);
  out.writeUInt32BE(data.length, 0);
  body.copy(out, 4);
  out.writeUInt32BE(crc32(body), body.length + 4);
  return out;
}
const header = Buffer.alloc(13);
header.writeUInt32BE(width, 0);
header.writeUInt32BE(height, 4);
header.set([8, 6], 8); // 8 bits per channel, RGBA
writeFileSync(
  'docs/images/zernike-pyramid.png',
  Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(rows)),
    chunk('IEND', Buffer.alloc(0)),
  ]),
);
