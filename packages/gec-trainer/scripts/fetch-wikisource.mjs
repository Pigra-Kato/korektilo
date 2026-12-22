import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dataDir = path.resolve(__dirname, '../data');
const outFile = path.join(dataDir, 'clean_sentences.txt');

const API_URL = 'https://eo.wikisource.org/w/api.php';
const USER_AGENT = 'KorektiloCorpusBuilder/1.0 (https://pigrakato.com; support@pigrakato.com)';

// Public-domain classic Esperanto works by Zamenhof & renowned authors on eo.wikisource.org
const SEED_CATEGORIES_AND_PREFIXES = [
  'Fundamento de Esperanto',
  'Ekzercaro',
  'Fabeloj de Andersen',
  'Proverbaro Esperanta',
  'Hamleto',
  'Marta',
  'La Faraono',
  'La Revizoro',
  'Lingvaj Respondoj',
  'Kastelo de Prelongo',
  'Robinsono Kruso',
  'La batalo de l’ vivo',
  'Esenco kaj Estonteco de la Ideo de Lingvo Internacia',
  'Paroladoj de Zamenhof',
  'Fundamenta Krestomatio',
  'Elektitaj Fabeloj',
  'Ifigenio en Taŭrido',
  'La Rabistoj',
];

const MAX_PAGES = Number(process.env.KOREKTILO_MAX_PAGES ?? '120');

async function apiGet(params) {
  const qs = new URLSearchParams({ format: 'json', origin: '*', ...params });
  const res = await fetch(`${API_URL}?${qs.toString()}`, {
    headers: { 'User-Agent': USER_AGENT },
  });
  if (!res.ok) throw new Error(`Wikisource API HTTP ${res.status}`);
  return res.json();
}

async function discoverTitles() {
  const titles = new Set();

  // 1. Search by curated classic work titles/prefixes
  for (const prefix of SEED_CATEGORIES_AND_PREFIXES) {
    try {
      const data = await apiGet({
        action: 'query',
        list: 'allpages',
        apprefix: prefix,
        apnamespace: '0',
        aplimit: '25',
      });
      for (const p of data?.query?.allpages ?? []) {
        titles.add(p.title);
      }
    } catch {
      // Continue gracefully
    }
    if (titles.size >= MAX_PAGES) break;
  }

  // 2. Top up with additional main-namespace public-domain works if below MAX_PAGES
  if (titles.size < MAX_PAGES) {
    try {
      const data = await apiGet({
        action: 'query',
        list: 'allpages',
        apnamespace: '0',
        apfilterredir: 'nonredirects',
        aplimit: String(Math.min(100, MAX_PAGES - titles.size)),
      });
      for (const p of data?.query?.allpages ?? []) {
        titles.add(p.title);
      }
    } catch {
      // Ignore
    }
  }

  return Array.from(titles).slice(0, MAX_PAGES);
}

function htmlToPlainText(html) {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<table[\s\S]*?<\/table>/gi, ' ')
    .replace(/<sup[\s\S]*?<\/sup>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(?:p|div|li|h[1-6]|blockquote)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#039;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&#(\d+);/g, (_m, n) => String.fromCharCode(Number(n)))
    .replace(/\[[0-9]+\]/g, '')
    .replace(/[ \t]+/g, ' ')
    .trim();
}

function extractSentences(plain) {
  const out = [];
  const paragraphs = plain.split(/\n+/);
  for (const para of paragraphs) {
    const parts = para.split(/(?<=[.!?])\s+/);
    for (const s of parts) {
      const clean = s.trim();
      if (clean.length < 24 || clean.length > 220) continue;
      if (!/^[A-ZĈĜĤĴŜŬ]/.test(clean) || !/[.!?]$/.test(clean)) continue;
      if (/[0-9{}[\]|=<>/\\_*~`]/.test(clean)) continue;
      if (/[qwyxQWYX]/.test(clean)) continue;
      const words = clean.split(/\s+/);
      if (words.length < 4 || words.length > 35) continue;
      out.push(clean);
    }
  }
  return out;
}

async function main() {
  fs.mkdirSync(dataDir, { recursive: true });
  console.log(`Discovering up to ${MAX_PAGES} public-domain Esperanto pages on eo.wikisource.org...`);
  const titles = await discoverTitles();
  console.log(`Found ${titles.length} pages. Extracting clean Esperanto sentences...`);

  const sentenceSet = new Set();

  for (let i = 0; i < titles.length; i++) {
    const title = titles[i];
    try {
      const data = await apiGet({
        action: 'parse',
        page: title,
        prop: 'text',
        disablelimitreport: '1',
        disableeditsection: '1',
      });
      const html = data?.parse?.text?.['*'];
      if (html) {
        const plain = htmlToPlainText(html);
        for (const sent of extractSentences(plain)) {
          sentenceSet.add(sent);
        }
      }
    } catch (err) {
      console.warn(`Page "${title}" warning:`, err.message);
    }
    await new Promise((r) => setTimeout(r, 120));
  }

  const lines = Array.from(sentenceSet);
  fs.writeFileSync(outFile, lines.join('\n') + '\n', 'utf8');
  console.log(`Saved ${lines.length} clean public-domain Esperanto sentences to ${outFile}`);
}

void main();
