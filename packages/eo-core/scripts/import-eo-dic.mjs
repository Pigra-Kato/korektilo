import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const outFile = path.resolve(__dirname, '../src/extra-roots.ts');

const DIC_URL = 'https://raw.githubusercontent.com/LibreOffice/dictionaries/master/eo/eo.dic';

async function main() {
  console.log('Fetching LibreOffice Esperanto dictionary (GPLv3)...');
  const res = await fetch(DIC_URL, { headers: { 'User-Agent': 'KorektiloBuilder/1.0' } });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const text = await res.text();
  const lines = text.split(/\r?\n/);

  const roots = new Set();
  const exactWords = new Set();
  const endingRe = /(?:ojn|ajn|oj|aj|on|an|as|is|os|us|o|a|e|i|u)$/;

  for (let i = 1; i < lines.length; i++) {
    const raw = lines[i].trim();
    if (!raw || raw.startsWith('#')) continue;
    const [wordPart] = raw.split('/');
    const clean = wordPart.trim().toLowerCase();
    if (!clean || clean.length < 2) continue;
    if (!/^[a-zĉĝĥĵŝŭ]+$/.test(clean)) continue;

    exactWords.add(clean);
    const stem = clean.replace(endingRe, '');
    if (stem.length >= 2 && stem !== clean) {
      roots.add(stem);
    }
  }

  const rootList = Array.from(roots).sort();
  const exactList = Array.from(exactWords).sort();

  const content = `/**
 * Auto-generated Esperanto lexicon derived from LibreOffice Esperanto Dictionary (eo.dic, GPLv3).
 * Source: https://github.com/LibreOffice/dictionaries/tree/master/eo
 */

export const EXTRA_ROOTS = new Set<string>(
  ${JSON.stringify(rootList.join(' '))}.split(' '),
);

export const EXTRA_EXACT_WORDS = new Set<string>(
  ${JSON.stringify(exactList.join(' '))}.split(' '),
);
`;

  fs.writeFileSync(outFile, content, 'utf8');
  console.log(`Generated ${outFile}: ${rootList.length} roots, ${exactList.length} exact words (${(content.length / 1024).toFixed(1)} KB)`);
}

void main();
