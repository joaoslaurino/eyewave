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

// The README banner: a wavefront, and the modes that add up to it. Drawn at
// three times its size and averaged down, which smooths every edge.
const width = 1500;
const height = 640;
const scale = 3;
const big = width * scale;
const canvas = new Uint8ClampedArray(big * height * scale * 4);
const put = (x, y, rgb) => canvas.set([...rgb, 255], (Math.round(y) * big + Math.round(x)) * 4);

/** Fills a disc, asking `paint` for the colour at each point of the unit disc. */
function disc(cx, cy, r, paint) {
  for (let y = -r; y <= r; y += 1 / scale) {
    for (let x = -r; x <= r; x += 1 / scale) {
      const rho = Math.hypot(x, y) / r;
      if (rho <= 1) put((cx + x) * scale, (cy + y) * scale, paint(rho, Math.atan2(-y, x)));
    }
  }
}
function bar(cx, cy, w, h) {
  for (let y = -h / 2; y < h / 2; y += 1 / scale) {
    for (let x = -w / 2; x < w / 2; x += 1 / scale) put((cx + x) * scale, (cy + y) * scale, [139, 148, 158]);
  }
}

// Coefficients by OSA index: mostly defocus, with astigmatism, coma and the rest.
const weights = [0, 0.1, 0.1, 0.22, 0.75, -0.18, 0.12, 0.3, -0.12, -0.1, 0.03, 0.04, 0.1, -0.05, 0.04];
const radii = 46;
modes.forEach(({ n, m }, j) => {
  const cx = 1120 + m * 72;
  const cy = 60 + n * 130;
  const at = (rho, theta) => (j === 0 ? 0 : Math.sign(weights[j]) * zernike.zernike(n, m, rho, theta));
  let peak = 1e-9;
  for (let k = 0; k <= 40; k++) for (let t = 0; t < 48; t++) peak = Math.max(peak, Math.abs(at(k / 40, (t * Math.PI) / 24)));
  disc(cx, cy, radii, (rho, theta) => colour.coolWarm((at(rho, theta) / peak + 1) / 2));
  if (m < n) {
    bar(cx + 72, cy, 20, 4);
    bar(cx + 72, cy, 4, 20);
  }
});
bar(735, 308, 54, 8);
bar(735, 332, 54, 8);

// The surface, seen from above at an angle; nearer points overwrite farther ones.
const surface = (rho, theta) => modes.reduce((sum, { n, m }, j) => sum + weights[j] * zernike.zernike(n, m, rho, theta), 0);
let low = Infinity;
let high = -Infinity;
const points = [];
for (let k = 0; k <= 900; k++) {
  for (let t = 0; t < 5400; t++) {
    const rho = k / 900;
    const theta = (t * Math.PI) / 2700;
    const z = surface(rho, theta);
    low = Math.min(low, z);
    high = Math.max(high, z);
    points.push(rho, theta, z);
  }
}
const depth = new Float32Array(big * height * scale).fill(-Infinity);
const turn = 0.5;
for (let i = 0; i < points.length; i += 3) {
  const [rho, theta, z] = [points[i], points[i + 1], (points[i + 2] - low) / (high - low)];
  const x = rho * Math.cos(theta + turn);
  const near = -rho * Math.sin(theta + turn);
  const px = Math.round((360 + x * 300) * scale);
  const py = Math.round((430 + near * 130 - z * 270) * scale);
  const ring = Math.abs(rho * 8 - Math.round(rho * 8)) < 0.018;
  const spoke = rho > 0.12 && Math.abs(Math.sin(theta * 12)) * rho < 0.03;
  const shade = (ring || spoke ? 0.72 : 1) * (0.88 + 0.12 * x);
  const rgb = colour.coolWarm(z).map((c) => c * shade);
  for (let dy = 0; dy < 4; dy++) {
    for (let dx = 0; dx < 2; dx++) {
      const at = (py + dy) * big + px + dx;
      if (near < depth[at]) continue;
      depth[at] = near;
      canvas.set([...rgb, 255], at * 4);
    }
  }
}

const rows = Buffer.alloc(height * (1 + width * 4)); // each PNG row starts with a filter byte, 0
for (let y = 0; y < height; y++) {
  for (let x = 0; x < width; x++) {
    const total = [0, 0, 0, 0];
    for (let k = 0; k < scale * scale; k++) {
      const from = ((y * scale + Math.floor(k / scale)) * big + x * scale + (k % scale)) * 4;
      for (let c = 0; c < 4; c++) total[c] += canvas[from + c];
    }
    const covered = total[3] / 255 || 1;
    rows.set([...total.slice(0, 3).map((v) => Math.round(v / covered)), Math.round(total[3] / scale ** 2)], y * (1 + width * 4) + 1 + x * 4);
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
  'docs/images/wavefront-sum.png',
  Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(rows)),
    chunk('IEND', Buffer.alloc(0)),
  ]),
);
