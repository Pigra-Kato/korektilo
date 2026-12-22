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
 * Generates Concept #2: Botanical-green rounded squircle with a crisp white
 * editorial fountain-pen nib (slit + circular breather hole, no star).
 * Uses 2x2 supersampling for crisp anti-aliased edges at 16/48/128px.
 */
function generateNibIconPng(size) {
  const raw = Buffer.alloc((size * 4 + 1) * size);

  const inRoundedRect = (u, v, r) => {
    const ax = Math.max(0, Math.abs(u - 32) - (32 - r));
    const ay = Math.max(0, Math.abs(v - 32) - (32 - r));
    return ax * ax + ay * ay <= r * r;
  };

  // Nib polygon in 64x64 coordinates: tip (32,11), right shoulder (47,34), base-right (40,51), base-left (24,51), left shoulder (17,34)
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
    // Editorial nib body
    if (inPoly(u, v, nibPoly)) {
      // Center vertical ink slit from tip (y=11..32) and circular breather hole (32,33, r=3.6)
      const inSlit = Math.abs(u - 32) <= 1.55 && v >= 11 && v <= 33;
      const inHole = (u - 32) * (u - 32) + (v - 33.5) * (v - 33.5) <= 3.7 * 3.7;
      if (inSlit || inHole) return [41, 135, 66, 255];
      return [255, 255, 255, 255];
    }
    // Botanical Esperanto green #298742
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
    fs.writeFileSync(path.join(outDir, 'icons', `icon-${size}.png`), generateNibIconPng(size));
  }
}

await buildTarget(distChrome, 'manifest.chrome.json');
await buildTarget(distFirefox, 'manifest.firefox.json');
console.log('Built Chrome and Firefox MV3 extensions in dist/chrome and dist/firefox');
