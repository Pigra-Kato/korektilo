import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const dist = path.join(root, 'dist');
const buildRes = path.join(root, 'build');

/**
 * Generates Concept #2: Botanical-green rounded squircle with a crisp white
 * editorial fountain-pen nib (slit + circular breather hole, no star).
 */
function generateNibIconPng(size) {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  const inRoundedRect = (u, v, r) => {
    const ax = Math.max(0, Math.abs(u - 32) - (32 - r));
    const ay = Math.max(0, Math.abs(v - 32) - (32 - r));
    return ax * ax + ay * ay <= r * r;
  };
  const nibPoly = [
    [32, 11],
    [47, 34],
    [40, 51],
    [24, 51],
    [17, 34],
  ];
  const inPoly = (u, v, poly) => {
    let inside = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [xi, yi] = poly[i];
      const [xj, yj] = poly[j];
      const intersect = (yi > v) !== (yj > v) && u < ((xj - xi) * (v - yi)) / (yj - yi) + xi;
      if (intersect) inside = !inside;
    }
    return inside;
  };
  const sample = (u, v) => {
    if (!inRoundedRect(u, v, 17)) return [0, 0, 0, 0];
    if (inPoly(u, v, nibPoly)) {
      const inSlit = Math.abs(u - 32) <= 1.55 && v >= 11 && v <= 33;
      const inHole = (u - 32) * (u - 32) + (v - 33.5) * (v - 33.5) <= 3.7 * 3.7;
      if (inSlit || inHole) return [41, 135, 66, 255];
      return [255, 255, 255, 255];
    }
    return [41, 135, 66, 255];
  };

  const offsets = [0.25, 0.75];
  for (let y = 0; y < size; y++) {
    const rowStart = y * (size * 4 + 1);
    raw[rowStart] = 0;
    for (let x = 0; x < size; x++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (const oy of offsets) {
        for (const ox of offsets) {
          const u = ((x + ox) / size) * 64;
          const v = ((y + oy) / size) * 64;
          const [sr, sg, sb, sa] = sample(u, v);
          r += sr * (sa / 255);
          g += sg * (sa / 255);
          b += sb * (sa / 255);
          a += sa;
        }
      }
      const idx = rowStart + 1 + x * 4;
      const alpha = a / 4;
      if (alpha > 0) {
        const premul = alpha / 255;
        raw[idx] = Math.round(r / 4 / premul);
        raw[idx + 1] = Math.round(g / 4 / premul);
        raw[idx + 2] = Math.round(b / 4 / premul);
        raw[idx + 3] = Math.round(alpha);
      }
    }
  }

  const crcTable = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crcTable[n] = c >>> 0;
  }
  const crc32 = (buf) => {
    let c = 0xffffffff;
    for (let i = 0; i < buf.length; i++) c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type, data) => {
    const t = Buffer.from(type, 'ascii');
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length, 0);
    const crcBuf = Buffer.alloc(4);
    crcBuf.writeUInt32BE(crc32(Buffer.concat([t, data])), 0);
    return Buffer.concat([len, t, data, crcBuf]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;

  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

fs.rmSync(dist, { recursive: true, force: true });
fs.mkdirSync(path.join(dist, 'main'), { recursive: true });
fs.mkdirSync(path.join(dist, 'preload'), { recursive: true });
fs.mkdirSync(path.join(dist, 'renderer'), { recursive: true });
fs.mkdirSync(path.join(dist, 'assets'), { recursive: true });
fs.mkdirSync(buildRes, { recursive: true });

await Promise.all([
  esbuild.build({
    entryPoints: [path.join(root, 'src', 'main', 'index.ts')],
    bundle: true,
    platform: 'node',
    format: 'cjs',
    external: ['electron', 'onnxruntime-node'],
    outfile: path.join(dist, 'main', 'index.js'),
  }),
  esbuild.build({
    entryPoints: [path.join(root, 'src', 'preload', 'index.ts')],
    bundle: true,
    platform: 'node',
    format: 'cjs',
    external: ['electron'],
    outfile: path.join(dist, 'preload', 'index.js'),
  }),
  esbuild.build({
    entryPoints: [path.join(root, 'src', 'renderer', 'editor.ts')],
    bundle: true,
    platform: 'browser',
    format: 'esm',
    outdir: path.join(dist, 'renderer'),
    minify: true,
  }),
]);

fs.copyFileSync(path.join(root, 'src', 'renderer', 'index.html'), path.join(dist, 'renderer', 'index.html'));
const icon256 = generateNibIconPng(256);
fs.writeFileSync(path.join(dist, 'assets', 'icon.png'), icon256);
fs.writeFileSync(path.join(buildRes, 'icon.png'), icon256);

console.log('Built Korektilo desktop app in apps/desktop/dist');
