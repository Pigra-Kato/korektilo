import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const dist = path.join(root, 'dist');

fs.rmSync(dist, { recursive: true, force: true });
fs.mkdirSync(dist, { recursive: true });

await esbuild.build({
  entryPoints: [path.join(root, 'src', 'taskpane.ts')],
  bundle: true,
  format: 'esm',
  outfile: path.join(dist, 'taskpane.js'),
  minify: true,
});

fs.copyFileSync(path.join(root, 'src', 'taskpane.html'), path.join(dist, 'taskpane.html'));
fs.copyFileSync(path.join(root, 'manifest.xml'), path.join(dist, 'manifest.xml'));
console.log('Built standalone Microsoft Word Add-in in apps/word-addin/dist');
