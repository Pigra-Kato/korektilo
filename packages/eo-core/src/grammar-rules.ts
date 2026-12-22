import type { Diagnostic, RulePreferences } from './types.js';
import { isValidEsperantoWord, suggestCorrections, type ExpectedPos } from './dictionary.js';
import type { UserTypoProfile } from './typo-learner.js';

interface Token {
  text: string;
  lower: string;
  offset: number;
  length: number;
  isSentenceStart: boolean;
}

// Prepositions that NEVER take the accusative -n on their direct object
const NON_ACCUSATIVE_PREPS = new Set([
  'al', 'de', 'da', 'el', 'kun', 'per', 'por', 'pro', 'pri', 'sen',
  'ĝis', 'dum', 'krom', 'laŭ', 'malgraŭ', 'anstataŭ', 'po', 'ekde', 'ĉe',
]);

// Modal & auxiliary verbs normally followed by an infinitive (-i), not a finite verb (-as/-is/-os/-us)
const MODAL_VERBS = new Set([
  'povas', 'povis', 'povos', 'povus',
  'devas', 'devis', 'devos', 'devus',
  'volas', 'volis', 'volos', 'volus',
  'ŝatas', 'ŝatis', 'ŝatos', 'ŝatus',
  'emas', 'emis', 'emos', 'emus',
  'intencas', 'intencis', 'intencos',
  'provas', 'provis', 'provos',
  'komencas', 'komencis', 'komencos',
  'ĉesas', 'ĉesis', 'ĉesos',
  'bezonas', 'bezonis', 'bezonos',
]);

// High-confidence transitive verbs (for catching obvious missing -n on direct objects)
const TRANSITIVE_VERBS = new Set([
  'amas', 'amis', 'amos', 'amus',
  'vidas', 'vidis', 'vidos', 'vidus',
  'aŭdas', 'aŭdis', 'aŭdos',
  'konas', 'konis', 'konos',
  'havas', 'havis', 'havos', 'havus',
  'helpas', 'helpis', 'helpos',
  'serĉas', 'serĉis', 'serĉos',
  'trovas', 'trovis', 'trovos',
  'legas', 'legis', 'legos',
  'skribas', 'skribis', 'skribos',
  'manĝas', 'manĝis', 'manĝos',
  'trinkas', 'trinkis', 'trinkos',
  'aĉetas', 'aĉetis', 'aĉetos',
  'vendas', 'vendis', 'vendos',
  'komprenas', 'komprenis', 'komprenos',
  'demandas', 'demandis', 'demandos',
  'petas', 'petis', 'petos',
  'renkontas', 'renkontis', 'renkontos',
  'atendas', 'atendis', 'atendos',
  'ŝatas', 'ŝatis', 'ŝatos', 'ŝatus',
  'testas', 'testis', 'testos',
  'uzas', 'uzis', 'uzos',
  'faras', 'faris', 'faros',
  'prenas', 'prenis', 'prenos',
  'donas', 'donis', 'donos',
  'sendas', 'sendis', 'sendos',
  'montras', 'montris', 'montros',
  'lernas', 'lernis', 'lernos',
  'instruas', 'instruis', 'instruos',
  'korektas', 'korektis', 'korektos',
  'bezonas', 'bezonis', 'bezonos',
  'volas', 'volis', 'volos',
  'scias', 'sciis', 'scios',
  'kreas', 'kreis', 'kreos',
  'kontrolas', 'kontrolis', 'kontrolos',
  'rekonas', 'rekonis', 'rekonos',
]);

const NOM_PRONOUN_TO_ACC: Record<string, string> = {
  mi: 'min', vi: 'vin', li: 'lin', ŝi: 'ŝin', ĝi: 'ĝin', ni: 'nin', ili: 'ilin', si: 'sin',
};

const COPULA_VERBS = new Set([
  'estas', 'estis', 'estos', 'estus', 'estu', 'esti',
  'fariĝas', 'fariĝis', 'iĝas', 'iĝis', 'ŝajnas', 'ŝajnis',
]);

// Quantity expressions that take "da" (not "de") before an uncountable/indefinite noun
const QUANTITY_WORDS = new Set([
  'multe', 'iom', 'kiom', 'tiom', 'neniom', 'ĉiom', 'kelke', 'sufiĉe', 'tro', 'pli', 'malpli', 'plena',
]);

// Common AU/EU typos missing the breve (ŭ)
const AU_EU_FIXES: Record<string, string> = {
  au: 'aŭ',
  ankau: 'ankaŭ',
  antau: 'antaŭ',
  malantau: 'malantaŭ',
  ambau: 'ambaŭ',
  apenau: 'apenaŭ',
  almenau: 'almenaŭ',
  baldau: 'baldaŭ',
  cirkau: 'ĉirkaŭ',
  ĉirkau: 'ĉirkaŭ',
  hodiau: 'hodiaŭ',
  hierau: 'hieraŭ',
  morgau: 'morgaŭ',
  kontrau: 'kontraŭ',
  kvazau: 'kvazaŭ',
  lau: 'laŭ',
  malgrau: 'malgraŭ',
  anstatau: 'anstataŭ',
  preskau: 'preskaŭ',
  ankorau: 'ankoraŭ',
  adiau: 'adiaŭ',
  europo: 'Eŭropo',
  europa: 'eŭropa',
  euro: 'eŭro',
  neutrale: 'neŭtrale',
  neutra: 'neŭtra',
};

// Pure Esperanto pedagogical false-friend & word-choice guidance (clean-room textbook PMEG rules)
const WORD_CHOICE_HINTS: Record<string, { replacements: string[]; message: string }> = {
  aktuala: {
    replacements: ['efektiva', 'reala', 'nuna'],
    message: 'Falsa amiko: «aktuala» signifas «nuntempa / grava nun», ne «efektiva» aŭ «reala».',
  },
  aktualan: {
    replacements: ['efektivan', 'realan', 'nunan'],
    message: 'Falsa amiko: «aktuala» signifas «nuntempa», ne «efektiva».',
  },
  eventuala: {
    replacements: ['ebla', 'okaza'],
    message: 'Falsa amiko: «eventuala» signifas «ebla / eble okazonta», ne «fina».',
  },
  eventuale: {
    replacements: ['eble', 'fine'],
    message: 'Falsa amiko: «eventuale» signifas «eble / okaze», ne «fine».',
  },
  pretendas: {
    replacements: ['ŝajnigas', 'postulas'],
    message: 'Falsa amiko: «pretendi» signifas «postuli rajton», ne «ŝajnigi».',
  },
  pretendis: {
    replacements: ['ŝajnigis', 'postulis'],
    message: 'Falsa amiko: «pretendi» signifas «postuli rajton», ne «ŝajnigi».',
  },
  novelo: {
    replacements: ['romano', 'rakonto'],
    message: 'Konfuzebla vorto: «novelo» estas mallonga rakonto; por longa libro uzu «romano».',
  },
  parento: {
    replacements: ['gepatro', 'parenco'],
    message: 'Vortelekto: uzu «gepatro» (patro/patrino) aŭ «parenco» (familiano).',
  },
  korekta: {
    replacements: ['ĝusta'],
    message: 'Falsa amiko: «korekta» rilatas al korektado; por senerara/vera uzu «ĝusta».',
  },
  korektan: {
    replacements: ['ĝustan'],
    message: 'Falsa amiko: por senerara/vera uzu «ĝustan» anstataŭ «korektan».',
  },
  korekte: {
    replacements: ['ĝuste'],
    message: 'Falsa amiko: por senerare uzu «ĝuste» anstataŭ «korekte».',
  },
  softvaro: {
    replacements: ['programaro'],
    message: 'Neologismo: en Esperanto oni kutime preferas «programaro».',
  },
  hardvaro: {
    replacements: ['aparataro'],
    message: 'Neologismo: en Esperanto oni kutime preferas «aparataro».',
  },
  bazika: {
    replacements: ['baza'],
    message: 'En Esperanto oni uzas «baza» (el la radiko baz-) anstataŭ «bazika».',
  },
  bazikaj: {
    replacements: ['bazaj'],
    message: 'En Esperanto oni uzas «bazaj» anstataŭ «bazikaj».',
  },
  bazikan: {
    replacements: ['bazan'],
    message: 'En Esperanto oni uzas «bazan» anstataŭ «bazikan».',
  },
  bazikajn: {
    replacements: ['bazajn'],
    message: 'En Esperanto oni uzas «bazajn» anstataŭ «bazikajn».',
  },
};

const SKIP_SPAN_RE = /(?:https?:\/\/\S+|www\.\S+|\S+@\S+\.\S+|@\w+|#\w+)/gi;
const WORD_TOKEN_RE = /[a-zA-ZĉĝĥĵŝŭĈĜĤĴŜŬ]+/g;

function getIgnoredRanges(text: string): Array<[number, number]> {
  const ranges: Array<[number, number]> = [];
  let m: RegExpExecArray | null;
  SKIP_SPAN_RE.lastIndex = 0;
  while ((m = SKIP_SPAN_RE.exec(text)) !== null) {
    ranges.push([m.index, m.index + m[0].length]);
  }
  return ranges;
}

function isInsideRanges(offset: number, length: number, ranges: Array<[number, number]>): boolean {
  const end = offset + length;
  for (const [s, e] of ranges) {
    if (offset >= s && end <= e) return true;
  }
  return false;
}

function tokenize(text: string): Token[] {
  const ignored = getIgnoredRanges(text);
  const tokens: Token[] = [];
  WORD_TOKEN_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  let prevEnd = 0;

  while ((m = WORD_TOKEN_RE.exec(text)) !== null) {
    const offset = m.index;
    const length = m[0].length;
    if (isInsideRanges(offset, length, ignored)) {
      prevEnd = offset + length;
      continue;
    }

    const between = text.slice(prevEnd, offset);
    const isSentenceStart = tokens.length === 0 || /[.!?…\n\r]/.test(between);

    tokens.push({
      text: m[0],
      lower: m[0].toLowerCase(),
      offset,
      length,
      isSentenceStart,
    });
    prevEnd = offset + length;
  }

  return tokens;
}

function isSimpleGap(text: string, a: Token, b: Token): boolean {
  const between = text.slice(a.offset + a.length, b.offset);
  return /^[ \t]+$/.test(between);
}

function stripAccusative(word: string): string {
  if (word.endsWith('jn')) return word.slice(0, -1);
  if (word.endsWith('n')) return word.slice(0, -1);
  return word;
}

function isAccusativeNounOrAdj(lower: string): boolean {
  return lower.length >= 3 && /(?:on|ojn|an|ajn)$/.test(lower);
}

function isAdjective(lower: string): boolean {
  return lower.length >= 3 && /(?:a|aj|an|ajn)$/.test(lower) && lower !== 'la' && lower !== 'da' && lower !== 'ja' && lower !== 'ĉia';
}

function isNoun(lower: string): boolean {
  return lower.length >= 3 && /(?:o|oj|on|ojn)$/.test(lower) && !/^(?:kio|tio|io|ĉio|nenio|do|po|ho|no|so)$/.test(lower);
}

function matchCase(template: string, replacement: string): string {
  if (template[0] === template[0].toUpperCase() && template[0] !== template[0].toLowerCase()) {
    return replacement[0].toUpperCase() + replacement.slice(1);
  }
  return replacement;
}

export interface LocalCheckParams {
  includeStyle: boolean;
  rules: RulePreferences;
  userDictionary: Set<string>;
  ignoredRules: Set<string>;
  typoProfile?: UserTypoProfile;
  /** When true, skip local spelling (because full engine already handles Hunspell spelling) */
  skipSpelling?: boolean;
}

const NOM_PRONOUNS_SET = new Set(['mi', 'vi', 'li', 'ŝi', 'ĝi', 'ni', 'ili', 'oni']);
const POSSESSIVE_TO_NOM: Record<string, string> = {
  mia: 'mi', via: 'vi', lia: 'li', ŝia: 'ŝi', ĝia: 'ĝi', nia: 'ni', ilia: 'ili',
};
const ENGLISH_PRONOUN_SLIPS: Record<string, string> = {
  we: 'ni',
  you: 'vi',
  they: 'ili',
  he: 'li',
  she: 'ŝi',
};
const NOUN_ONLY_VERB_TYPOS: Record<string, string[]> = {
  aferos: ['aferojn', 'aferon'],
  eraros: ['erarojn', 'eraron'],
  libros: ['librojn', 'libron'],
  vortos: ['vortojn', 'vorton'],
};

/**
 * Runs Korektilo's fast Esperanto spellchecker + grammar + word-choice rules.
 * All titles and messages are in clear, natural Esperanto.
 */
export function runLocalRules(segmentText: string, baseOffset: number, params: LocalCheckParams): Diagnostic[] {
  const diagnostics: Diagnostic[] = [];
  const tokens = tokenize(segmentText);
  const rules = params.rules;

  // 1. AU/EU missing breve + Spelling check (with contextual ending preference)
  if (!params.skipSpelling && !params.ignoredRules.has('EO_SPELL')) {
    for (let i = 0; i < tokens.length; i++) {
      const tok = tokens[i];
      const next = tokens[i + 1];
      const auFix = AU_EU_FIXES[tok.lower];
      if (auFix) {
        const rep = matchCase(tok.text, auFix);
        diagnostics.push({
          ruleId: 'EO_AU_EU_BREVE',
          category: 'spelling',
          offset: baseOffset + tok.offset,
          length: tok.length,
          title: 'Mankas hoketo (ŭ)',
          message: `Uzu «${rep}» kun hoketo (ŭ) anstataŭ «${tok.text}».`,
          replacements: [rep],
          matchedText: tok.text,
          source: 'local',
        });
        continue;
      }

      // Handle single-letter typo "u" before a pronoun ("Aŭ u vi..." -> "ĉu")
      if (tok.lower === 'u' && next && isSimpleGap(segmentText, tok, next) && NOM_PRONOUNS_SET.has(next.lower)) {
        const rep = matchCase(tok.text, 'ĉu');
        diagnostics.push({
          ruleId: 'EO_SPELL',
          category: 'spelling',
          offset: baseOffset + tok.offset,
          length: tok.length,
          title: 'Ortografio',
          message: `Ĉu vi celis «${rep}»?`,
          replacements: [rep],
          matchedText: tok.text,
          source: 'local',
        });
        continue;
      }

      // Handle English pronoun slip before Esperanto verb ("ke eble we eraris" -> "ni")
      if (
        ENGLISH_PRONOUN_SLIPS[tok.lower] &&
        next &&
        isSimpleGap(segmentText, tok, next) &&
        /(?:as|is|os|us)$/.test(next.lower)
      ) {
        const rep = matchCase(tok.text, ENGLISH_PRONOUN_SLIPS[tok.lower]);
        diagnostics.push({
          ruleId: 'EO_SPELL',
          category: 'spelling',
          offset: baseOffset + tok.offset,
          length: tok.length,
          title: 'Ortografio',
          message: `Ĉu vi celis «${rep}»?`,
          replacements: [rep],
          matchedText: tok.text,
          source: 'local',
        });
        continue;
      }

      if (!isValidEsperantoWord(tok.text, params.userDictionary, tok.isSentenceStart)) {
        const prev = tokens[i - 1];
        let expectedPos: ExpectedPos | undefined;
        let preferredEnding: string | undefined;

        if (next && isSimpleGap(segmentText, tok, next) && isNoun(next.lower)) {
          if (next.lower.endsWith('ojn')) { expectedPos = 'adj_ajn'; preferredEnding = 'ajn'; }
          else if (next.lower.endsWith('oj')) { expectedPos = 'adj_aj'; preferredEnding = 'aj'; }
          else if (next.lower.endsWith('on')) { expectedPos = 'adj_an'; preferredEnding = 'an'; }
          else if (next.lower.endsWith('o')) { expectedPos = 'adj_a'; preferredEnding = 'a'; }
        } else if (next && isSimpleGap(segmentText, tok, next) && NOUN_ONLY_VERB_TYPOS[next.lower]) {
          expectedPos = 'adj_ajn';
          preferredEnding = 'ajn';
        } else if (prev && isSimpleGap(segmentText, prev, tok) && MODAL_VERBS.has(prev.lower)) {
          expectedPos = 'verb_inf';
        } else if (
          prev &&
          isSimpleGap(segmentText, prev, tok) &&
          (NOM_PRONOUNS_SET.has(prev.lower) || POSSESSIVE_TO_NOM[prev.lower])
        ) {
          expectedPos = 'verb_fin';
        } else if (
          prev &&
          isSimpleGap(segmentText, prev, tok) &&
          !isValidEsperantoWord(prev.text, params.userDictionary, prev.isSentenceStart) &&
          /(?:vol|pov|dev|ŝat)/.test(prev.lower)
        ) {
          // e.g. "Ĉu vi vols hepi min?" -> after mistyped modal "vols", expect infinitive "helpi"!
          expectedPos = 'verb_inf';
        }

        const suggestions = suggestCorrections(tok.text, params.userDictionary, 4, {
          expectedPos,
          preferredEnding,
          typoProfile: params.typoProfile,
        });
        if (rules.ignoreUnknownWithoutSuggestions && suggestions.length === 0) {
          continue;
        }
        diagnostics.push({
          ruleId: 'EO_SPELL',
          category: 'spelling',
          offset: baseOffset + tok.offset,
          length: tok.length,
          title: 'Ortografio',
          message: `La vorto «${tok.text}» ne troviĝas en la Esperanta vortaro.`,
          replacements: suggestions,
          matchedText: tok.text,
          source: 'local',
        });
      }
    }
  }

  // 2. Grammar rules
  if (!rules.ignoreGrammar) {
    for (let i = 0; i < tokens.length; i++) {
      const cur = tokens[i];
      const next = tokens[i + 1];
      const next2 = tokens[i + 2];

      // 2a. Repeated word ("la la", "kaj kaj")
      if (
        next &&
        cur.lower === next.lower &&
        isSimpleGap(segmentText, cur, next) &&
        !params.ignoredRules.has('EO_REPEATED_WORD')
      ) {
        const spanOffset = cur.offset;
        const spanLen = next.offset + next.length - cur.offset;
        diagnostics.push({
          ruleId: 'EO_REPEATED_WORD',
          category: 'grammar',
          offset: baseOffset + spanOffset,
          length: spanLen,
          title: 'Ripetita vorto',
          message: `La vorto «${cur.text}» estas ripetita dufoje sinsekve.`,
          replacements: [cur.text],
          matchedText: segmentText.slice(spanOffset, spanOffset + spanLen),
          source: 'local',
        });
      }

      // 2a-bis. Possessive pronoun directly before a finite verb ("Mia mistajpas" -> "Mi mistajpas")
      if (
        POSSESSIVE_TO_NOM[cur.lower] &&
        next &&
        isSimpleGap(segmentText, cur, next) &&
        /(?:as|is|os|us)$/.test(next.lower) &&
        !params.ignoredRules.has('EO_POSSESSIVE_BEFORE_VERB')
      ) {
        const fix = matchCase(cur.text, POSSESSIVE_TO_NOM[cur.lower]);
        diagnostics.push({
          ruleId: 'EO_POSSESSIVE_BEFORE_VERB',
          category: 'grammar',
          offset: baseOffset + cur.offset,
          length: cur.length,
          title: 'Pronomo anstataŭ posesivo',
          message: `Antaŭ verbo oni uzas «${fix}» anstataŭ «${cur.text}».`,
          replacements: [fix],
          matchedText: cur.text,
          source: 'local',
        });
      }

      // 2a-ter. Noun mistyped as future verb ("aferos" -> "aferojn" / "aferon")
      if (
        NOUN_ONLY_VERB_TYPOS[cur.lower] &&
        !params.ignoredRules.has('EO_NOUN_AS_VERB_TYPO')
      ) {
        const reps = NOUN_ONLY_VERB_TYPOS[cur.lower].map((r) => matchCase(cur.text, r));
        diagnostics.push({
          ruleId: 'EO_NOUN_AS_VERB_TYPO',
          category: 'grammar',
          offset: baseOffset + cur.offset,
          length: cur.length,
          title: 'Substantivo anstataŭ verbo',
          message: `Ĉu vi celis «${reps[0]}» anstataŭ «${cur.text}»?`,
          replacements: reps,
          matchedText: cur.text,
          source: 'local',
        });
      }

      // 2b. Reflexive possessive "sia/siaj/sian" cannot be the sentence subject
      if (
        cur.isSentenceStart &&
        /^(?:sia|siaj)$/.test(cur.lower) &&
        next &&
        isSimpleGap(segmentText, cur, next) &&
        isNoun(next.lower) &&
        !next.lower.endsWith('n') &&
        !params.ignoredRules.has('EO_REFLEXIVE_SUBJECT')
      ) {
        const plural = cur.lower.endsWith('j') ? 'j' : '';
        diagnostics.push({
          ruleId: 'EO_REFLEXIVE_SUBJECT',
          category: 'grammar',
          offset: baseOffset + cur.offset,
          length: cur.length,
          title: 'Refleksivo en subjekto',
          message: `«${cur.text}» ne povas esti parto de la subjekto; uzu «Lia${plural}», «Ŝia${plural}» aŭ «Ilia${plural}».`,
          replacements: [`Lia${plural}`, `Ŝia${plural}`, `Ilia${plural}`],
          matchedText: cur.text,
          source: 'local',
        });
      }

      // 2c. Quantity word + "de" + bare noun -> "da" ("multe de akvo" -> "multe da akvo")
      if (
        QUANTITY_WORDS.has(cur.lower) &&
        next &&
        next.lower === 'de' &&
        next2 &&
        isSimpleGap(segmentText, cur, next) &&
        isSimpleGap(segmentText, next, next2) &&
        isNoun(next2.lower) &&
        !params.ignoredRules.has('EO_DA_DE')
      ) {
        diagnostics.push({
          ruleId: 'EO_DA_DE',
          category: 'grammar',
          offset: baseOffset + next.offset,
          length: next.length,
          title: 'Prepozicio «da» anstataŭ «de»',
          message: `Post kvantovorto «${cur.text}» antaŭ nedifinita substantivo oni uzas «da».`,
          replacements: ['da'],
          matchedText: next.text,
          source: 'local',
        });
      }

      // 2d. Non-motion preposition + accusative (-n)
      if (
        NON_ACCUSATIVE_PREPS.has(cur.lower) &&
        next &&
        isSimpleGap(segmentText, cur, next) &&
        !params.ignoredRules.has('EO_PREP_ACCUSATIVE')
      ) {
        const accToNom: Record<string, string> = {
          min: 'mi', vin: 'vi', lin: 'li', ŝin: 'ŝi', ĝin: 'ĝi', nin: 'ni', ilin: 'ili', sin: 'si',
        };
        if (accToNom[next.lower]) {
          const fix = matchCase(next.text, accToNom[next.lower]);
          diagnostics.push({
            ruleId: 'EO_PREP_ACCUSATIVE',
            category: 'grammar',
            offset: baseOffset + next.offset,
            length: next.length,
            title: 'Akuzativo post prepozicio',
            message: `Post la prepozicio «${cur.text}» oni ne uzas akuzativon (-n).`,
            replacements: [fix],
            matchedText: next.text,
            source: 'local',
          });
        } else if (isAccusativeNounOrAdj(next.lower)) {
          const fix = stripAccusative(next.text);
          diagnostics.push({
            ruleId: 'EO_PREP_ACCUSATIVE',
            category: 'grammar',
            offset: baseOffset + next.offset,
            length: next.length,
            title: 'Akuzativo post prepozicio',
            message: `Post la prepozicio «${cur.text}» oni ne uzas akuzativon (-n).`,
            replacements: [fix],
            matchedText: next.text,
            source: 'local',
          });
        } else if (
          next.lower === 'la' &&
          next2 &&
          isSimpleGap(segmentText, next, next2) &&
          isAccusativeNounOrAdj(next2.lower)
        ) {
          const fix = stripAccusative(next2.text);
          diagnostics.push({
            ruleId: 'EO_PREP_ACCUSATIVE',
            category: 'grammar',
            offset: baseOffset + next2.offset,
            length: next2.length,
            title: 'Akuzativo post prepozicio',
            message: `Post «${cur.text} la» oni ne uzas akuzativon (-n).`,
            replacements: [fix],
            matchedText: next2.text,
            source: 'local',
          });
        }
      }

      // 2e. Modal verb + finite verb instead of infinitive (-i)
      if (
        MODAL_VERBS.has(cur.lower) &&
        next &&
        isSimpleGap(segmentText, cur, next) &&
        /(?:as|is|os|us)$/.test(next.lower) &&
        next.lower.length >= 4 &&
        !params.ignoredRules.has('EO_MODAL_INFINITIVE')
      ) {
        const inf = next.text.slice(0, -2) + 'i';
        diagnostics.push({
          ruleId: 'EO_MODAL_INFINITIVE',
          category: 'grammar',
          offset: baseOffset + next.offset,
          length: next.length,
          title: 'Infinitivo (-i)',
          message: `Post «${cur.text}» la sekva verbo devas finiĝi per -i («${inf}»).`,
          replacements: [inf],
          matchedText: next.text,
          source: 'local',
        });
      }

      // 2f. Copula ("estas") + accusative predicate
      if (
        COPULA_VERBS.has(cur.lower) &&
        next &&
        isSimpleGap(segmentText, cur, next) &&
        isAccusativeNounOrAdj(next.lower) &&
        !params.ignoredRules.has('EO_ESTI_ACCUSATIVE')
      ) {
        const fix = stripAccusative(next.text);
        diagnostics.push({
          ruleId: 'EO_ESTI_ACCUSATIVE',
          category: 'grammar',
          offset: baseOffset + next.offset,
          length: next.length,
          title: 'Ne uzu -n post «esti»',
          message: `Post «${cur.text}» la predikativo ne havas akuzativon (-n).`,
          replacements: [fix],
          matchedText: next.text,
          source: 'local',
        });
      }

      // 2g. Transitive verb + missing accusative (-n) on pronoun or direct-object noun
      if (
        TRANSITIVE_VERBS.has(cur.lower) &&
        next &&
        isSimpleGap(segmentText, cur, next)
      ) {
        if (NOM_PRONOUN_TO_ACC[next.lower] && !params.ignoredRules.has('EO_MISSING_ACCUSATIVE_PRONOUN')) {
          const fix = matchCase(next.text, NOM_PRONOUN_TO_ACC[next.lower]);
          diagnostics.push({
            ruleId: 'EO_MISSING_ACCUSATIVE_PRONOUN',
            category: 'grammar',
            offset: baseOffset + next.offset,
            length: next.length,
            title: 'Mankas akuzativo (-n)',
            message: `La rekta objekto post «${cur.text}» bezonas akuzativon: «${fix}».`,
            replacements: [fix],
            matchedText: next.text,
            source: 'local',
          });
        } else if (
          !params.ignoredRules.has('EO_MISSING_ACCUSATIVE') &&
          next.lower === 'la' &&
          next2 &&
          isSimpleGap(segmentText, next, next2) &&
          isNoun(next2.lower) &&
          !next2.lower.endsWith('n')
        ) {
          const fix = next2.text + 'n';
          diagnostics.push({
            ruleId: 'EO_MISSING_ACCUSATIVE',
            category: 'grammar',
            offset: baseOffset + next2.offset,
            length: next2.length,
            title: 'Mankas akuzativo (-n)',
            message: `La rekta objekto post «${cur.text} la» bezonas akuzativon: «${fix}».`,
            replacements: [fix],
            matchedText: next2.text,
            source: 'local',
          });
        } else if (
          !params.ignoredRules.has('EO_MISSING_ACCUSATIVE') &&
          isNoun(next.lower) &&
          !next.lower.endsWith('n') &&
          !cur.isSentenceStart
        ) {
          const fix = next.text + 'n';
          diagnostics.push({
            ruleId: 'EO_MISSING_ACCUSATIVE',
            category: 'grammar',
            offset: baseOffset + next.offset,
            length: next.length,
            title: 'Mankas akuzativo (-n)',
            message: `La rekta objekto post «${cur.text}» bezonas akuzativon: «${fix}».`,
            replacements: [fix],
            matchedText: next.text,
            source: 'local',
          });
        }
      }

      // 2h. Adjective + Noun agreement (-j plural & -n accusative)
      if (
        next &&
        isSimpleGap(segmentText, cur, next) &&
        isAdjective(cur.lower) &&
        isNoun(next.lower) &&
        !params.ignoredRules.has('EO_AGREEMENT')
      ) {
        const adjPlural = /ajn?$/.test(cur.lower);
        const nounPlural = /ojn?$/.test(next.lower);
        const adjAcc = /n$/.test(cur.lower);
        const nounAcc = /n$/.test(next.lower);

        if (adjPlural !== nounPlural || adjAcc !== nounAcc) {
          const adjBase = cur.text.replace(/ajn?$|an?$/i, '');
          const nounBase = next.text.replace(/ojn?$|on?$/i, '');
          const targetAdj = `${adjBase}a${nounPlural ? 'j' : ''}${nounAcc ? 'n' : ''}`;
          const targetNoun = `${nounBase}o${adjPlural ? 'j' : ''}${adjAcc ? 'n' : ''}`;

          const spanOffset = cur.offset;
          const spanLen = next.offset + next.length - cur.offset;
          const replacements = Array.from(
            new Set([`${targetAdj} ${next.text}`, `${cur.text} ${targetNoun}`]),
          );

          diagnostics.push({
            ruleId: 'EO_AGREEMENT',
            category: 'grammar',
            offset: baseOffset + spanOffset,
            length: spanLen,
            title: 'Akordo de adjektivo kaj substantivo',
            message: `Adjektivo («${cur.text}») kaj substantivo («${next.text}») devas akordi pri -j kaj -n.`,
            replacements,
            matchedText: segmentText.slice(spanOffset, spanOffset + spanLen),
            source: 'local',
          });
        }
      }
    }
  }

  // 3. Word choice & false friends (always on unless explicitly ignored in Agordoj)
  if (params.includeStyle && !rules.ignoreWordChoice && !params.ignoredRules.has('EO_FALSE_FRIEND')) {
    for (const tok of tokens) {
      const hint = WORD_CHOICE_HINTS[tok.lower];
      if (hint) {
        diagnostics.push({
          ruleId: 'EO_FALSE_FRIEND',
          category: 'style',
          offset: baseOffset + tok.offset,
          length: tok.length,
          title: 'Vortelekto / falsa amiko',
          message: hint.message,
          replacements: hint.replacements.map((r) => matchCase(tok.text, r)),
          matchedText: tok.text,
          source: 'local',
        });
      }
    }
  }

  return diagnostics;
}
