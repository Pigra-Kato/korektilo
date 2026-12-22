import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const outFile = path.resolve(__dirname, '../src/freq-lexicon.ts');
const corpusFile = path.resolve(__dirname, '../../gec-trainer/data/clean_sentences.txt');

const DIC_URL = 'https://raw.githubusercontent.com/LibreOffice/dictionaries/master/eo/eo.dic';

// High-frequency everyday & modern Esperanto words (guaranteed top-tier frequency weight)
const HIGH_FREQ_CORE = `
la kaj de en al ne estas estis estos estus estu esti ke mi vi li ŝi ĝi ni ili oni si
min vin lin ŝin ĝin nin ilin sin mia via lia ŝia ĝia nia ilia sia
miaj viaj liaj ŝiaj niaj iliaj mian vian lian ŝian nian ilian miajn viajn liajn ŝiajn niajn iliajn
por kun sed pri el sur sub per pro sen ĉe dum post antaŭ malantaŭ super inter apud tra trans
pli plej tre tro jam nun ankaŭ nur eĉ tamen do ĉar se ĉu aŭ ol jes nu ho fek ve
kio kiu kie kiam kiel kial kiom kia kies kion kiun kiuj kiujn kian kiaj kiajn
tio tiu tie tiam tiel tial tiom tia ties tion tiun tiuj tiujn tian tiaj tiajn
ĉio ĉiu ĉie ĉiam ĉiel ĉial ĉiom ĉia ĉies ĉion ĉiun ĉiuj ĉiujn ĉian ĉiaj ĉiajn
io iu ie iam iel ial iom ia ies ion iun iuj iujn ian iaj iajn
nenio neniu nenie neniam neniel nenial neniom nenia nenies nenion neniun neniuj neniujn
havas havis havos havus havi havu povas povis povos povus povi devas devis devos devus devi
volas volis volos volus voli volu faras faris faros farus fari faru
diras diris diros diri scias sciis scios scii vidas vidis vidos vidi
iras iris iros iri venas venis venos veni pensas pensis pensos pensi
helpas helpis helpos helpi helpu uzas uzis uzos uzi legas legis legos legi
skribas skribis skribos skribi tajpas tajpis tajpos tajpi mistajpas mistajpis mistajpi
eraras eraris eraros erari korektas korektis korektos korekti korektilo korektilon
testas testis testos testi funkcias funkciis funkcios funkcii ŝajnas ŝajnis ŝajne ŝajni
donas donis donos doni ricevas ricevis ricevos ricevi trovas trovis trovos trovi
amas amis amos ami ŝatas ŝatis ŝatos ŝati konas konis konos koni
komprenas komprenis komprenos kompreni demandas demandis demandos demandi
demando demandoj demandon demandojn respondo respondoj respondon respondojn
eraro eraroj eraron erarojn afero aferoj aferon aferojn vorto vortoj vorton vortojn
akuzativo akuzativon libro libroj libron librojn domo domoj domon domojn
homo homoj homon homojn amiko amikoj amikon amikojn tempo tempon tago tagoj tagon tagojn
jaro jaroj jaron jarojn lingvo lingvoj lingvon lingvojn esperanto esperanton esperanta esperante
mesaĝo mesaĝoj mesaĝon mesaĝojn letero leteroj leteron leterojn ĉambro ĉambron
bona bonaj bonan bonajn bone malbona malbonaj malbonan malbonajn malbone
granda grandaj grandan grandajn malgranda malgrandaj malgrandan malgrandajn
nova novaj novan novajn malnova malnovaj malnovan malnovajn
alia aliaj alian aliajn kelka kelkaj kelkan kelkajn multa multaj multan multajn multe
baza bazaj bazan bazajn ĝusta ĝustaj ĝustan ĝustajn ĝuste malĝusta malĝustaj malĝustan malĝustajn
eble certe vere fakte kompreneble bedaŭrinde feliĉe baldaŭ hodiaŭ hieraŭ morgaŭ ankoraŭ preskaŭ apenaŭ almenaŭ
saluton dankon bonvolu pardonu ĝis adiaŭ
apo apon apoj apojn retejo retejon retumilo etendaĵo programaro klavaro ekrano komputilo poŝtelefono podkasto
`.trim().split(/\s+/);

async function main() {
  const freq = new Map();
  const add = (w, weight) => {
    const clean = w.toLowerCase();
    if (!clean || !/^[a-zĉĝĥĵŝŭ]+$/.test(clean)) return;
    freq.set(clean, (freq.get(clean) ?? 0) + weight);
  };

  // 1. Seed high-frequency core Esperanto words
  for (const w of HIGH_FREQ_CORE) {
    add(w, 2500);
  }

  // 2. Count real word frequencies from our Vikifontaro public-domain corpus (if present)
  if (fs.existsSync(corpusFile)) {
    const corpus = fs.readFileSync(corpusFile, 'utf8');
    const matches = corpus.match(/[a-zA-ZĉĝĥĵŝŭĈĜĤĴŜŬ]+/g) ?? [];
    const corpusCounts = new Map();
    for (const m of matches) {
      const clean = m.toLowerCase();
      if (clean.length >= 2 && /^[a-zĉĝĥĵŝŭ]+$/.test(clean)) {
        corpusCounts.set(clean, (corpusCounts.get(clean) ?? 0) + 1);
      }
    }
    for (const [w, count] of corpusCounts) {
      // Cap per-word corpus weight so classic past-tense narrative doesn't drown modern present-tense core
      add(w, Math.min(count * 12, 1800));
    }
  }

  // 3. Add real inflected words from LibreOffice eo.dic (never add bare flagged stems!)
  const res = await fetch(DIC_URL, { headers: { 'User-Agent': 'KorektiloBuilder/1.0' } });
  if (res.ok) {
    const text = await res.text();
    const lines = text.split(/\r?\n/);
    for (let i = 1; i < lines.length; i++) {
      const raw = lines[i].trim();
      if (!raw || raw.startsWith('#')) continue;
      const slash = raw.indexOf('/');
      const hasFlags = slash !== -1;
      const base = (hasFlags ? raw.slice(0, slash) : raw).toLowerCase();
      const flags = hasFlags ? raw.slice(slash + 1) : '';
      if (base.length < 2 || !/^[a-zĉĝĥĵŝŭ]+$/.test(base)) continue;
      if (!hasFlags) {
        add(base, 3);
      } else {
        // Expand Hunspell Esperanto flags into real inflected words
        if (flags.includes('o')) {
          add(base + 'o', 3);
          add(base + 'on', 2);
          add(base + 'oj', 2);
        }
        if (flags.includes('a')) {
          add(base + 'a', 3);
          add(base + 'an', 2);
          add(base + 'aj', 2);
          add(base + 'ajn', 2);
        }
        if (flags.includes('e')) {
          add(base + 'e', 2);
        }
        if (flags.includes('i')) {
          add(base + 'i', 3);
          add(base + 'as', 3);
          add(base + 'is', 2);
          add(base + 'os', 2);
        }
      }
    }
  }

  // Keep the top 10,000 real Esperanto words ranked by frequency for fast (<2ms) keyboard-aware suggestion search
  const ranked = Array.from(freq.entries())
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 10000);

  // Store compactly as "word:score" space-separated string
  const packed = ranked.map(([w, s]) => `${w}:${s}`).join(' ');

  const content = `/**
 * Frequency-ranked real Esperanto words (10,000 attested words).
 * Built from high-frequency Esperanto core + Vikifontaro public-domain corpus + LibreOffice eo.dic (GPLv3).
 * Used as the ONLY candidate pool for spelling suggestions so fake words can never be invented.
 */

export const FREQ_LEXICON: ReadonlyMap<string, number> = (() => {
  const map = new Map<string, number>();
  const raw = ${JSON.stringify(packed)};
  for (const item of raw.split(' ')) {
    const idx = item.indexOf(':');
    if (idx > 0) {
      map.set(item.slice(0, idx), Number(item.slice(idx + 1)));
    }
  }
  return map;
})();

export const FREQ_WORD_LIST: ReadonlyArray<readonly [string, number]> = Array.from(FREQ_LEXICON.entries());
`;

  fs.writeFileSync(outFile, content, 'utf8');
  console.log(`Generated ${outFile}: ${ranked.length} real frequency-ranked words (${(content.length / 1024).toFixed(1)} KB)`);
}

void main();
