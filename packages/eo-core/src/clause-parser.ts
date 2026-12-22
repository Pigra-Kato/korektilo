import type { Diagnostic, RulePreferences } from './types.js';
import { isValidEsperantoWord } from './dictionary.js';

/**
 * Stage 2: Clean-room Esperanto Syntactic Clause Parser.
 *
 * Uses Esperanto's unambiguous grammatical endings (-o/-a/-e/-as/-is/-os/-us/-u/-i/-j/-n)
 * to chunk clauses into Prepositional Phrases (PP), Noun Phrases (NP), and Verb Phrases (VP),
 * catching structural errors that word-pair rules miss:
 *   - Missing accusative -n across intervening prepositional phrases ("Mi donos al vi libro" -> "libron")
 *   - Missing accusative -n in OSV word order ("Bazikaj eraroj vi ne trovas" -> "Bazikajn erarojn")
 *   - Missing finite verb / -a vs -as typo ("ĝi funkcia" -> "ĝi funkcias" / "estas funkcia")
 *   - Standalone greeting without accusative ("Saluto al vi" -> "Saluton al vi")
 */

const PREPOSITIONS = new Set([
  'al', 'de', 'da', 'el', 'en', 'sur', 'sub', 'super', 'inter', 'apud', 'ĉe',
  'kun', 'per', 'por', 'pro', 'pri', 'sen', 'tra', 'trans', 'preter',
  'antaŭ', 'malantaŭ', 'post', 'dum', 'ĝis', 'kontraŭ', 'laŭ', 'malgraŭ',
  'anstataŭ', 'krom', 'je', 'po', 'ekster', 'ĉirkaŭ', 'ekde',
]);

const PERSONAL_NOM_PRONOUNS = new Set(['mi', 'vi', 'li', 'ŝi', 'ĝi', 'ni', 'ili', 'oni', 'ci', 'ri']);
const OTHER_NOM_PRONOUNS = new Set(['tio', 'tiu', 'tiuj', 'kio', 'kiu', 'kiuj', 'ĉio', 'ĉiu', 'ĉiuj', 'io', 'iu', 'iuj', 'nenio', 'neniu']);
const ACC_PRONOUNS = new Set([
  'min', 'vin', 'lin', 'ŝin', 'ĝin', 'nin', 'ilin', 'sin', 'onin', 'rin',
  'tion', 'tiun', 'tiujn', 'kion', 'kiun', 'kiujn', 'ĉion', 'ĉiun', 'ĉiujn', 'ion', 'iun', 'iujn', 'nenion', 'neniun',
]);

const CLAUSE_SPLIT_WORDS = new Set(['kaj', 'sed', 'ĉar', 'ke', 'kvankam', 'se', 'aŭ', 'tamen', 'do']);

// Curated high-confidence transitive verb stems (plus any verb containing causative -ig-)
const TRANSITIVE_STEMS = new Set([
  'am', 'vid', 'aŭd', 'aŭskult', 'rigard', 'spekt', 'kon', 'sci', 'hav', 'ten',
  'help', 'serĉ', 'trov', 'leg', 'skrib', 'verk', 'manĝ', 'trink', 'kuir',
  'aĉet', 'vend', 'pag', 'don', 'donac', 'pren', 'port', 'send', 'ricev', 'akcept',
  'montr', 'lern', 'instru', 'stud', 'korekt', 'kontrol', 'test', 'uz', 'far', 'kre',
  'bezon', 'vol', 'dezir', 'pet', 'demand', 'dir', 'rakont', 'klarig', 'menci',
  'kompren', 'rekon', 'renkont', 'atend', 'ŝat', 'prefer', 'elekt', 'decid',
  'malferm', 'ferm', 'komenc', 'fin', 'daŭrig', 'ĉesig', 'romp', 'ripar', 'konstru',
  'detru', 'lav', 'purig', 'vest', 'met', 'lok', 'forig', 'aldon', 'ŝanĝ',
  'eniras', 'enir', 'forlas', 'vizit', 'sekv', 'gvid', 'invit', 'salut', 'dank',
  'pardon', 'kred', 'pens', 'supoz', 'imag', 'memor', 'forges', 'sent', 'spert',
  'kapt', 'ĵet', 'frap', 'tuŝ', 'kis', 'brakum', 'protekt', 'defend', 'atak',
  'venk', 'gajn', 'perd', 'ŝpar', 'elspez', 'prunt', 'kopi', 'traduk', 'publikig',
]);

const EXCLUDED_NON_NOUNS = new Set([
  'kio', 'tio', 'io', 'ĉio', 'nenio', 'do', 'po', 'ho', 'no', 'so', 'pro', 'tro', 'ko',
]);

const EXCLUDED_NON_ADJS = new Set(['la', 'da', 'ja', 'ha', 'na', 'kaj', 'tra', 'ĉia', 'tia', 'kia', 'ia', 'nenia']);
const NUMERALS = new Set(['du', 'tri', 'kvar', 'kvin', 'ses', 'sep', 'ok', 'naŭ', 'dek', 'cent', 'mil', 'pluraj', 'kelkaj']);

interface CToken {
  text: string;
  lower: string;
  offset: number;
  length: number;
}

interface NPChunk {
  tokens: CToken[];
  isAccusative: boolean;
  isPersonalPronoun: boolean;
  isPronoun: boolean;
  start: number;
  end: number;
}

interface ClauseChunk {
  kind: 'NP' | 'PP' | 'VERB' | 'OTHER';
  tokens: CToken[];
  np?: NPChunk;
  isTransitive?: boolean;
}

function isFiniteVerb(lower: string): boolean {
  return lower.length >= 4 && /(?:as|is|os|us)$/.test(lower);
}

function isInfinitiveVerb(lower: string): boolean {
  return lower.length >= 3 && lower.endsWith('i') && !PERSONAL_NOM_PRONOUNS.has(lower) && !PREPOSITIONS.has(lower) && lower !== 'ĉi' && lower !== 'pli';
}

function isTransitiveStem(stem: string): boolean {
  if (stem.endsWith('iĝ')) return false;
  if (stem.endsWith('ig') && stem.length >= 4) return true;
  if (TRANSITIVE_STEMS.has(stem)) return true;
  for (const pre of ['re', 'mal', 'ek', 'for', 'kun', 'al', 'el', 'en', 'pri', 'dis', 'mis', 'trans', 'sur', 'sub']) {
    if (stem.startsWith(pre) && TRANSITIVE_STEMS.has(stem.slice(pre.length))) {
      return true;
    }
  }
  return false;
}

function isTransitiveVerb(lower: string): boolean {
  if (isFiniteVerb(lower)) return isTransitiveStem(lower.slice(0, -2));
  if (isInfinitiveVerb(lower)) return isTransitiveStem(lower.slice(0, -1));
  return false;
}

function isAdj(lower: string): boolean {
  return lower.length >= 3 && /(?:a|aj|an|ajn)$/.test(lower) && !EXCLUDED_NON_ADJS.has(lower);
}

function isNoun(lower: string): boolean {
  return lower.length >= 3 && /(?:o|oj|on|ojn)$/.test(lower) && !EXCLUDED_NON_NOUNS.has(lower);
}

function isAccusativeToken(lower: string): boolean {
  if (ACC_PRONOUNS.has(lower)) return true;
  return lower.length >= 3 && /(?:on|ojn|an|ajn)$/.test(lower);
}

function addAccusativeToNP(tokens: CToken[]): string {
  return tokens
    .map((tok) => {
      if (tok.lower === 'la') return tok.text;
      if (tok.lower === 'informacio') return tok.text[0] === 'I' ? 'Informon' : 'informon';
      if (tok.lower === 'informacioj') return tok.text[0] === 'I' ? 'Informojn' : 'informojn';
      if (/(?:o|oj|a|aj)$/i.test(tok.text)) return tok.text + 'n';
      return tok.text;
    })
    .join(' ');
}

function tokenizeClause(clauseText: string, baseOffset: number): CToken[] {
  const re = /[a-zA-ZĉĝĥĵŝŭĈĜĤĴŜŬ]+/g;
  const out: CToken[] = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(clauseText)) !== null) {
    out.push({
      text: m[0],
      lower: m[0].toLowerCase(),
      offset: baseOffset + m.index,
      length: m[0].length,
    });
  }
  return out;
}

function chunkClause(tokens: CToken[]): ClauseChunk[] {
  const chunks: ClauseChunk[] = [];
  let i = 0;

  while (i < tokens.length) {
    const t = tokens[i];

    // 1. Prepositional Phrase: PREP + optional ART + optional ADJ* + (NOUN | PRON)
    if (PREPOSITIONS.has(t.lower)) {
      const ppTokens: CToken[] = [t];
      let j = i + 1;
      if (j < tokens.length && tokens[j].lower === 'la') {
        ppTokens.push(tokens[j++]);
      }
      while (j < tokens.length && isAdj(tokens[j].lower)) {
        ppTokens.push(tokens[j++]);
      }
      if (
        j < tokens.length &&
        (isNoun(tokens[j].lower) ||
          PERSONAL_NOM_PRONOUNS.has(tokens[j].lower) ||
          OTHER_NOM_PRONOUNS.has(tokens[j].lower) ||
          ACC_PRONOUNS.has(tokens[j].lower))
      ) {
        ppTokens.push(tokens[j++]);
      }
      chunks.push({ kind: 'PP', tokens: ppTokens });
      i = j;
      continue;
    }

    // 2. Finite Verb or Infinitive Verb (e.g. "volas ricevi viaj mesaĝoj")
    if (isFiniteVerb(t.lower) || isInfinitiveVerb(t.lower)) {
      chunks.push({ kind: 'VERB', tokens: [t], isTransitive: isTransitiveVerb(t.lower) });
      i += 1;
      continue;
    }

    // 3. Pronoun NP
    if (PERSONAL_NOM_PRONOUNS.has(t.lower) || OTHER_NOM_PRONOUNS.has(t.lower) || ACC_PRONOUNS.has(t.lower)) {
      chunks.push({
        kind: 'NP',
        tokens: [t],
        np: {
          tokens: [t],
          isAccusative: ACC_PRONOUNS.has(t.lower),
          isPersonalPronoun: PERSONAL_NOM_PRONOUNS.has(t.lower),
          isPronoun: true,
          start: t.offset,
          end: t.offset + t.length,
        },
      });
      i += 1;
      continue;
    }

    // 4. Lexical NP: (la)? + (NUMERAL)? + (ADJ)* + NOUN
    let j = i;
    const npTokens: CToken[] = [];
    if (tokens[j].lower === 'la') {
      npTokens.push(tokens[j++]);
    }
    if (j < tokens.length && NUMERALS.has(tokens[j].lower)) {
      npTokens.push(tokens[j++]);
    }
    while (j < tokens.length && isAdj(tokens[j].lower)) {
      npTokens.push(tokens[j++]);
    }
    if (j < tokens.length && isNoun(tokens[j].lower)) {
      npTokens.push(tokens[j++]);
      const head = npTokens[npTokens.length - 1];
      chunks.push({
        kind: 'NP',
        tokens: npTokens,
        np: {
          tokens: npTokens,
          isAccusative: isAccusativeToken(head.lower),
          isPersonalPronoun: false,
          isPronoun: false,
          start: npTokens[0].offset,
          end: head.offset + head.length,
        },
      });
      i = j;
      continue;
    }

    chunks.push({ kind: 'OTHER', tokens: [t] });
    i += 1;
  }

  return chunks;
}

/** Splits text into clauses (by punctuation and coordinating conjunctions) preserving exact offsets. */
function splitIntoClauses(text: string, baseOffset: number): Array<{ text: string; offset: number }> {
  const parts: Array<{ text: string; offset: number }> = [];
  const punctRe = /[^.!?,;:…\r\n]+/g;
  let m: RegExpExecArray | null;

  while ((m = punctRe.exec(text)) !== null) {
    const seg = m[0];
    const segOff = baseOffset + m.index;
    // Further split on coordinating conjunctions ("kaj", "sed", "ĉar", "ke", ...)
    const tokens = tokenizeClause(seg, segOff);
    let sliceStart = 0;
    for (const tok of tokens) {
      if (CLAUSE_SPLIT_WORDS.has(tok.lower)) {
        const localIdx = tok.offset - segOff;
        if (localIdx > sliceStart) {
          parts.push({ text: seg.slice(sliceStart, localIdx), offset: segOff + sliceStart });
        }
        sliceStart = localIdx + tok.length;
      }
    }
    if (sliceStart < seg.length) {
      parts.push({ text: seg.slice(sliceStart), offset: segOff + sliceStart });
    }
  }

  return parts;
}

export function runClauseParser(
  segmentText: string,
  baseOffset: number,
  rules: RulePreferences,
  ignoredRules: Set<string>,
  userDictionary?: Set<string>,
): Diagnostic[] {
  if (rules.ignoreGrammar) return [];

  const diagnostics: Diagnostic[] = [];
  const clauses = splitIntoClauses(segmentText, baseOffset);

  for (const clause of clauses) {
    const tokens = tokenizeClause(clause.text, clause.offset);
    if (tokens.length === 0) continue;

    const chunks = chunkClause(tokens);
    const verbs = chunks
      .map((c, idx) => ({ chunk: c, idx }))
      .filter((x) => x.chunk.kind === 'VERB');
    const hasAccusativeAnywhere = tokens.some((t) => isAccusativeToken(t.lower));

    // Rule D: Standalone greeting "Saluto!" / "Saluto al vi." -> "Saluton"
    if (
      verbs.length === 0 &&
      tokens[0].lower === 'saluto' &&
      !ignoredRules.has('EO_SALUTON')
    ) {
      const fix = tokens[0].text + 'n';
      diagnostics.push({
        ruleId: 'EO_SALUTON',
        category: 'grammar',
        offset: tokens[0].offset,
        length: tokens[0].length,
        title: 'Saluto en akuzativo',
        message: `Kiel saluto oni uzas la akuzativon «${fix}» (mallongigo de «Mi deziras al vi saluton»).`,
        replacements: [fix],
        matchedText: tokens[0].text,
        source: 'local',
      });
    }

    // Rule C: Missing finite verb in clause — e.g. "ĝi funkcia" -> "ĝi funkcias" / "ĝi estas funkcia"
    if (verbs.length === 0 && !ignoredRules.has('EO_MISSING_VERB_TYPO')) {
      for (let i = 0; i < tokens.length - 1; i++) {
        const subj = tokens[i];
        const cand = tokens[i + 1];
        if (
          (PERSONAL_NOM_PRONOUNS.has(subj.lower) || OTHER_NOM_PRONOUNS.has(subj.lower)) &&
          isAdj(cand.lower) &&
          cand.lower.endsWith('a') &&
          !cand.lower.endsWith('aj')
        ) {
          // Ensure cand isn't modifying a following noun (e.g. "tiu bona libro")
          const after = tokens[i + 2];
          if (after && isNoun(after.lower)) continue;

          const asVerb = cand.text + 's';
          const replacements: string[] = [];
          if (isValidEsperantoWord(asVerb, userDictionary, true)) {
            replacements.push(asVerb);
          }
          replacements.push(`estas ${cand.text}`);

          diagnostics.push({
            ruleId: 'EO_MISSING_VERB_TYPO',
            category: 'grammar',
            offset: cand.offset,
            length: cand.length,
            title: 'Mankas verbo (-as / esti)',
            message: `En la frazo mankas verbo; ĉu vi celis «${replacements[0]}»?`,
            replacements,
            matchedText: cand.text,
            source: 'local',
          });
        }
      }
    }

    // Clause-level transitive verb accusative rules (Rules A & B)
    // Use the LAST verb in a modal+infinitive chain (e.g. "volas ricevi" -> "ricevi")
    const mainVerbEntry = verbs.length > 0 ? verbs[verbs.length - 1] : null;
    if (mainVerbEntry && mainVerbEntry.chunk.isTransitive && !hasAccusativeAnywhere && !ignoredRules.has('EO_CLAUSE_ACCUSATIVE')) {
      const verbIdx = mainVerbEntry.idx;
      const verbText = mainVerbEntry.chunk.tokens[0].text;
      const npsBefore = chunks.slice(0, verbIdx).filter((c) => c.kind === 'NP' && c.np && !c.np.isAccusative);
      const npsAfter = chunks.slice(verbIdx + 1).filter((c) => c.kind === 'NP' && c.np && !c.np.isAccusative);

      // Rule A: Transitive verb + bare nominative NP after verb (even across a PP like "al vi",
      // or in a coordinated clause after "kaj" like "... kaj helpus homoj")
      // e.g. "Mi donos al vi libro." -> "libron", "renkontis du amikoj" -> "du amikojn"
      const isCoordinatedVerbFirst = npsBefore.length === 0 && verbIdx === 0 && isFiniteVerb(verbText.toLowerCase());
      if ((npsBefore.length >= 1 || isCoordinatedVerbFirst) && npsAfter.length === 1 && npsAfter[0].np && !npsAfter[0].np.isPronoun) {
        const obj = npsAfter[0].np;
        const contentTokens = obj.tokens.filter((t) => t.lower !== 'la');
        if (contentTokens.length > 0) {
          // If adj+noun inside this NP disagree in plural (-j), let EO_AGREEMENT handle it cleanly
          const hasPluralMismatch =
            contentTokens.length >= 2 &&
            isAdj(contentTokens[0].lower) &&
            isNoun(contentTokens[contentTokens.length - 1].lower) &&
            /ajn?$/.test(contentTokens[0].lower) !== /ojn?$/.test(contentTokens[contentTokens.length - 1].lower);
          if (!hasPluralMismatch) {
            const start = contentTokens[0].offset;
            const end = contentTokens[contentTokens.length - 1].offset + contentTokens[contentTokens.length - 1].length;
            const matched = segmentText.slice(start - baseOffset, end - baseOffset);
            const fix = addAccusativeToNP(contentTokens);
            diagnostics.push({
              ruleId: 'EO_CLAUSE_ACCUSATIVE',
              category: 'grammar',
              offset: start,
              length: end - start,
              title: 'Mankas akuzativo (-n)',
              message: `La rekta objekto de «${verbText}» bezonas akuzativon (-n): «${fix}».`,
              replacements: [fix],
              matchedText: matched,
              source: 'local',
            });
          }
        }
      }

      // Rule B: Fronted OSV object + pronoun subject before transitive verb
      // e.g. "Bazikaj eraroj vi ne trovas." -> "Bazikajn erarojn"
      if (
        npsBefore.length === 2 &&
        npsAfter.length === 0 &&
        npsBefore[0].np &&
        !npsBefore[0].np.isPronoun &&
        npsBefore[1].np?.isPersonalPronoun
      ) {
        const obj = npsBefore[0].np;
        const matched = segmentText.slice(obj.start - baseOffset, obj.end - baseOffset);
        const fix = addAccusativeToNP(obj.tokens);
        diagnostics.push({
          ruleId: 'EO_CLAUSE_ACCUSATIVE',
          category: 'grammar',
          offset: obj.start,
          length: obj.end - obj.start,
          title: 'Mankas akuzativo (-n)',
          message: `Ĉar «${npsBefore[1].np.tokens[0].text}» estas la subjekto de «${verbText}», la objekto bezonas akuzativon (-n): «${fix}».`,
          replacements: [fix],
          matchedText: matched,
          source: 'local',
        });
      }
    }
  }

  return diagnostics;
}
