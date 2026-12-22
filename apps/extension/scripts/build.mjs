import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const distChrome = path.join(root, 'dist', 'chrome');
const distFirefox = path.join(root, 'dist', 'firefox');

/**
 * Generates a crisp botanical-green circular PNG icon with a white checkmark
 * using pure Node.js zlib (zero native image dependencies).
 */
function generateIconPng(size) {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  const cx = (size - 1) / 2;
  const cy = (size - 1) / 2;
  const rOuter = size * 0.46;

  // Checkmark line segments in normalized [-1, 1] coords
  const distToSeg = (px, py, x1, y1, x2, y2) => {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const len2 = dx * dx + dy * dy;
    const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / len2));
    return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
  };

  for (let y = 0; y < size; y++) {
    const rowStart = y * (size * 4 + 1);
    raw[rowStart] = 0; // filter type 0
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
        const stroke = 0.16;
        const isCheck = Math.min(d1, d2) <= stroke;

        const aa = Math.max(0, Math.min(1, (rOuter - dist) * 1.4));
        if (isCheck) {
          raw[idx] = 255;
          raw[idx + 1] = 255;
          raw[idx + 2] = 255;
          raw[idx + 3] = Math.round(255 * aa);
        } else {
          // Botanical Esperanto green #298742
          raw[idx] = 41;
          raw[idx + 1] = 135;
          raw[idx + 2] = 66;
          raw[idx + 3] = Math.round(255 * aa);
        }
      } else {
        raw[idx] = 0;
        raw[idx + 1] = 0;
        raw[idx + 2] = 0;
        raw[idx + 3] = 0;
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
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  const idat = zlib.deflateSync(raw);

  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', idat),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

async function buildTarget(outDir, manifestFile) {
  fs.rmSync(outDir, { recursive: true, force: true });
  fs.mkdirSync(path.join(outDir, 'icons'), { recursive: true });

  // Bundle background, content, and popup
  await Promise.all([
    esbuild.build({
      entryPoints: [path.join(root, 'src', 'background.ts')],
      bundle: true,
      format: 'esm',
      target: ['chrome114', 'firefox109'],
      outfile: path.join(outDir, 'background.js'),
      minify: true,
    }),
    esbuild.build({
      entryPoints: [path.join(root, 'src', 'content', 'index.ts')],
      bundle: true,
      format: 'iife',
      target: ['chrome114', 'firefox109'],
      outfile: path.join(outDir, 'content.js'),
      minify: true,
    }),
    esbuild.build({
      entryPoints: [path.join(root, 'src', 'popup', 'popup.ts')],
      bundle: true,
      format: 'esm',
      target: ['chrome114', 'firefox109'],
      outfile: path.join(outDir, 'popup.js'),
      minify: true,
    }),
  ]);

  fs.copyFileSync(path.join(root, manifestFile), path.join(outDir, 'manifest.json'));
  fs.copyFileSync(path.join(root, 'src', 'popup', 'popup.html'), path.join(outDir, 'popup.html'));
  fs.cpSync(path.join(root, '_locales'), path.join(outDir, '_locales'), { recursive: true });

  for (const size of [16, 48, 128]) {
    fs.writeFileSync(path.join(outDir, 'icons', `icon-${size}.png`), generateIconPng(size));
  }
}

await buildTarget(distChrome, 'manifest.chrome.json');
await buildTarget(distFirefox, 'manifest.firefox.json');
console.log('Built Chrome and Firefox MV3 extensions in dist/chrome and dist/firefox');
