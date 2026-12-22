import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const dist = path.join(root, 'dist');

function generateIconPng(size) {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  const cx = (size - 1) / 2;
  const cy = (size - 1) / 2;
  const rOuter = size * 0.46;

  const distToSeg = (px, py, x1, y1, x2, y2) => {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const len2 = dx * dx + dy * dy;
    const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / len2));
    return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
  };

  for (let y = 0; y < size; y++) {
    const rowStart = y * (size * 4 + 1);
    raw[rowStart] = 0;
    for (let x = 0; x < size; x++) {
      const idx = rowStart + 1 + x * 4;
      const dx = x - cx;
      const dy = y - cy;
      const dist = Math.hypot(dx, dy);
      if (dist <= rOuter) {
        const nx = dx / rOuter;
        const ny = dy / rOuter;
        const d1 = distToSeg(nx, ny, -0.42, 0.02, -0.10, 0.34);
        const d2 = distToSeg(nx, ny, -0.10, 0.34, 0.44, -0.30);
        const isCheck = Math.min(d1, d2) <= 0.16;
        const aa = Math.max(0, Math.min(1, (rOuter - dist) * 1.4));
        raw[idx] = isCheck ? 255 : 41;
        raw[idx + 1] = isCheck ? 255 : 135;
        raw[idx + 2] = isCheck ? 255 : 66;
        raw[idx + 3] = Math.round(255 * aa);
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

await Promise.all([
  esbuild.build({
    entryPoints: [path.join(root, 'src', 'main', 'index.ts')],
    bundle: true,
    platform: 'node',
    format: 'cjs',
    external: ['electron'],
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
    entryPoints: [
      path.join(root, 'src', 'renderer', 'editor.ts'),
      path.join(root, 'src', 'renderer', 'quick.ts'),
    ],
    bundle: true,
    platform: 'browser',
    format: 'esm',
    outdir: path.join(dist, 'renderer'),
    minify: true,
  }),
]);

fs.copyFileSync(path.join(root, 'src', 'renderer', 'index.html'), path.join(dist, 'renderer', 'index.html'));
fs.copyFileSync(path.join(root, 'src', 'renderer', 'quick.html'), path.join(dist, 'renderer', 'quick.html'));
fs.writeFileSync(path.join(dist, 'assets', 'icon.png'), generateIconPng(256));

console.log('Built Korektilo desktop app in apps/desktop/dist');
