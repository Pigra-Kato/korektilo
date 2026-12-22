import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dataDir = path.resolve(__dirname, '../data');
const cleanFile = path.join(dataDir, 'clean_sentences.txt');
const trainFile = path.join(dataDir, 'train.jsonl');
const valFile = path.join(dataDir, 'val.jsonl');

// Deterministic PRNG (Mulberry32) for reproducible datasets
function createRng(seed = 20260401) {
  let s = seed >>> 0;
  return () => {
    s += 0x6d2b79f5;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const rng = createRng();
const pick = (arr) => arr[Math.floor(rng() * arr.length)];

const DIACRITIC_STRIP = { ĉ: 'c', Ĉ: 'C', ĝ: 'g', Ĝ: 'G', ĥ: 'h', Ĥ: 'H', ĵ: 'j', Ĵ: 'J', ŝ: 's', Ŝ: 'S', ŭ: 'u', Ŭ: 'U' };
const FALSE_FRIEND_INJECT = [
  [/\bĝusta\b/g, 'korekta'],
  [/\bĝustan\b/g, 'korektan'],
  [/\bĝuste\b/g, 'korekte'],
  [/\bbaza\b/g, 'bazika'],
  [/\bbazaj\b/g, 'bazikaj'],
  [/\bnuna\b/g, 'aktuala'],
  [/\bromano\b/g, 'novelo'],
  [/\bprogramaro\b/g, 'softvaro'],
];

/**
 * Injects 1–2 realistic Esperanto learner errors into a clean Zamenhof/Wikisource sentence.
 */
function corruptSentence(clean) {
  const ops = [
    // 1. Drop accusative -n on a noun/adjective/pronoun
    (s) => s.replace(/\b([a-zĉĝĥĵŝŭ]{3,}(?:o|oj|a|aj))n\b/i, '$1'),
    // 2. Add spurious -n after non-motion preposition ("kun amiko" -> "kun amikon")
    (s) => s.replace(/\b(kun|de|al|el|por|pri|per|sen)\s+([a-zĉĝĥĵŝŭ]{3,}[oa]j?)\b/i, '$1 $2n'),
    // 3. Verb -as -> -a missing -s typo ("funkcias" -> "funkcia")
    (s) => s.replace(/\b([a-zĉĝĥĵŝŭ]{3,})as\b/, '$1a'),
    // 4. Modal verb + finite instead of infinitive ("povas fari" -> "povas faras")
    (s) => s.replace(/\b(povas|devas|volas|ŝatas)\s+([a-zĉĝĥĵŝŭ]{3,})i\b/i, '$1 $2as'),
    // 5. Swap da -> de after quantity word
    (s) => s.replace(/\b(multe|iom|kiom|tiom|kelke|plena)\s+da\b/i, '$1 de'),
    // 6. Swap -iĝ- <-> -ig-
    (s) => (s.includes('iĝ') ? s.replace('iĝ', 'ig') : s.replace('ig', 'iĝ')),
    // 7. Drop a diacritic (ĉ/ĝ/ĥ/ĵ/ŝ/ŭ)
    (s) => s.replace(/[ĉĝĥĵŝŭĈĜĤĴŜŬ]/, (ch) => DIACRITIC_STRIP[ch] ?? ch),
    // 8. Drop final vowel on a long word ("korektilo" -> "korektil")
    (s) => s.replace(/\b([a-zĉĝĥĵŝŭ]{6,})[oae]\b/, '$1'),
    // 9. Adjective-noun plural mismatch ("grandaj domoj" -> "granda domoj")
    (s) => s.replace(/\b([a-zĉĝĥĵŝŭ]{3,})aj\s+([a-zĉĝĥĵŝŭ]{3,}oj)\b/, '$1a $2'),
    // 10. False friend injection
    (s) => {
      for (const [re, rep] of FALSE_FRIEND_INJECT) {
        if (re.test(s)) return s.replace(re, rep);
      }
      return s;
    },
  ];

  let out = clean;
  const numOps = rng() < 0.65 ? 1 : 2;
  for (let k = 0; k < numOps; k++) {
    for (let tries = 0; tries < 5; tries++) {
      const candidate = pick(ops)(out);
      if (candidate !== out) {
        out = candidate;
        break;
      }
    }
  }
  return out;
}

if (!fs.existsSync(cleanFile)) {
  console.error(`Missing ${cleanFile}. Run "npm run fetch-corpus" first.`);
  process.exit(1);
}

const cleanLines = fs
  .readFileSync(cleanFile, 'utf8')
  .split(/\r?\n/)
  .map((l) => l.trim())
  .filter(Boolean);

const examples = [];
for (const clean of cleanLines) {
  // 15% identity examples so the model never over-corrects valid Esperanto
  if (rng() < 0.15) {
    examples.push({ input: clean, target: clean });
  } else {
    const corrupted = corruptSentence(clean);
    if (corrupted !== clean) {
      examples.push({ input: corrupted, target: clean });
    }
  }
}

// Shuffle deterministically
for (let i = examples.length - 1; i > 0; i--) {
  const j = Math.floor(rng() * (i + 1));
  [examples[i], examples[j]] = [examples[j], examples[i]];
}

const splitIdx = Math.floor(examples.length * 0.92);
const train = examples.slice(0, splitIdx);
const val = examples.slice(splitIdx);

fs.writeFileSync(trainFile, train.map((e) => JSON.stringify(e)).join('\n') + '\n', 'utf8');
fs.writeFileSync(valFile, val.map((e) => JSON.stringify(e)).join('\n') + '\n', 'utf8');
console.log(`Generated ${train.length} train and ${val.length} validation pairs in ${dataDir}`);
