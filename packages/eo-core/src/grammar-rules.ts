import type { Diagnostic } from './types.js';
import { isValidEsperantoWord, suggestCorrections } from './dictionary.js';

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
  mi: 'min',
  vi: 'vin',
  li: 'lin',
  ŝi: 'ŝin',
  ĝi: 'ĝin',
  ni: 'nin',
  ili: 'ilin',
  si: 'sin',
};

const COPULA_VERBS = new Set(['estas', 'estis', 'estos', 'estus', 'estu', 'esti', 'fariĝas', 'fariĝis', 'iĝas', 'iĝis', 'ŝajnas', 'ŝajnis']);

// Pedagogical false friends (Falsaj amikoj) — optional 'style' category
const FALSE_FRIENDS: Record<string, { replacements: string[]; message: string; detail: string }> = {
  aktuala: {
    replacements: ['nuna', 'nuntempa'],
    message: 'Falsa amiko: "aktuala" signifas "nuntempa / grava nun", ne "reala / efektiva".',
    detail: 'If you meant English "actual", use "efektiva" or "reala". If you meant "current", "aktuala" is fine!',
  },
  aktualan: {
    replacements: ['efektivan', 'realan'],
    message: 'Falsa amiko: "aktuala" signifas "nuntempa", ne "efektiva".',
    detail: 'Use "efektivan" or "realan" for English "actual".',
  },
  eventuala: {
    replacements: ['ebla', 'okaza'],
    message: 'Falsa amiko: "eventuala" signifas "ebla / eble okazonta", ne "fina".',
    detail: 'For English "eventual", use "fina" or "posta".',
  },
  eventuale: {
    replacements: ['eble', 'fine'],
    message: 'Falsa amiko: "eventuale" signifas "eble / okaze", ne "fine".',
    detail: 'For English "eventually", use "fine" or "poste".',
  },
  pretendas: {
    replacements: ['ŝajnigas', 'postulas'],
    message: 'Falsa amiko: "pretendi" signifas "postuli rajton", ne "ŝajnigi".',
    detail: 'For English "pretend", use "ŝajnigi".',
  },
  pretendis: {
    replacements: ['ŝajnigis', 'postulis'],
    message: 'Falsa amiko: "pretendi" signifas "postuli rajton", ne "ŝajnigi".',
    detail: 'For English "pretended", use "ŝajnigis".',
  },
  kontrolas: {
    replacements: ['ekzamenas', 'regas'],
    message: 'Falsa amiko: "kontroli" signifas "ekzameni / certigi", ne "regi".',
    detail: 'For English "control" (to direct/govern), use "regi" or "stiri".',
  },
  novelo: {
    replacements: ['romano', 'rakonto'],
    message: 'Falsa amiko: "novelo" estas mallonga rakonto; por longa libro uzu "romano".',
    detail: 'English "novel" = Esperanto "romano".',
  },
  parento: {
    replacements: ['gepatro', 'parenco'],
    message: 'En Esperanto oni uzas "gepatro" (patro/patrino) aŭ "parenco" (familiano).',
    detail: 'English "parent" = "gepatro" / "patro" / "patrino"; "relative" = "parenco".',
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
    const isSentenceStart =
      tokens.length === 0 || /[.!?…\n\r]/.test(between);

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
  userDictionary: Set<string>;
  ignoredRules: Set<string>;
}

/**
 * Runs Korektilo's fast built-in Esperanto spellchecker + high-confidence grammar
 * rules over a single Esperanto text segment (in Unicode form).
 */
export function runLocalRules(segmentText: string, baseOffset: number, params: LocalCheckParams): Diagnostic[] {
  const diagnostics: Diagnostic[] = [];
  const tokens = tokenize(segmentText);

  // 1. Spelling check (morphological Esperanto lexicon)
  if (!params.ignoredRules.has('EO_SPELL')) {
    for (const tok of tokens) {
      if (!isValidEsperantoWord(tok.text, params.userDictionary, tok.isSentenceStart)) {
        const suggestions = suggestCorrections(tok.text, params.userDictionary, 4);
        diagnostics.push({
          ruleId: 'EO_SPELL',
          category: 'spelling',
          offset: baseOffset + tok.offset,
          length: tok.length,
          title: 'Ortografio',
          message: `La vorto "${tok.text}" ne troviĝas en la Esperanta vortaro.`,
          detail: suggestions.length > 0 ? `Ĉu vi celis: ${suggestions.join(', ')}?` : undefined,
          replacements: suggestions,
          matchedText: tok.text,
          source: 'local',
        });
      }
    }
  }

  // 2. Grammar & pedagogical rules over adjacent tokens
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
        message: `La vorto "${cur.text}" estas ripetita dufoje sinsekve.`,
        replacements: [cur.text],
        matchedText: segmentText.slice(spanOffset, spanOffset + spanLen),
        source: 'local',
      });
    }

    // 2b. Non-motion preposition + accusative (-n)
    //     e.g. "kun amikon" -> "kun amiko", "por vin" -> "por vi", "de la libron" -> "de la libro"
    if (
      NON_ACCUSATIVE_PREPS.has(cur.lower) &&
      next &&
      isSimpleGap(segmentText, cur, next) &&
      !params.ignoredRules.has('EO_PREP_ACCUSATIVE')
    ) {
      // Case 1: prep + accusative pronoun ("por vin", "kun min")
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
          message: `Post la prepozicio "${cur.text}" oni ne uzas akuzativon (-n).`,
          detail: `Use nominative "${fix}" after "${cur.text}".`,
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
          message: `Post la prepozicio "${cur.text}" oni ne uzas akuzativon (-n).`,
          detail: `Prepositions like "${cur.text}" take the nominative form ("${fix}").`,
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
          message: `Post "${cur.text} la" oni ne uzas akuzativon (-n).`,
          detail: `Use "${cur.text} la ${fix}".`,
          replacements: [fix],
          matchedText: next2.text,
          source: 'local',
        });
      }
    }

    // 2c. Modal verb + finite verb instead of infinitive (-i)
    //     e.g. "mi povas faras" -> "mi povas fari"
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
        message: `Post "${cur.text}" la sekva verbo devas finiĝi per -i ("${inf}").`,
        detail: `Modal verbs like "${cur.text}" require an infinitive ending in -i.`,
        replacements: [inf],
        matchedText: next.text,
        source: 'local',
      });
    }

    // 2d. Copula ("estas") + accusative predicate ("mi estas instruiston" -> "mi estas instruisto")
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
        title: 'Ne uzu -n post "esti"',
        message: `Post "${cur.text}" la predikativo ne havas akuzativon (-n).`,
        detail: `"Esti" links subject and predicate without -n: use "${fix}".`,
        replacements: [fix],
        matchedText: next.text,
        source: 'local',
      });
    }

    // 2e. High-confidence transitive verb + missing accusative (-n) on pronoun or direct-object noun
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
          message: `La rekta objekto post "${cur.text}" bezonas akuzativon: "${fix}".`,
          detail: `Direct objects in Esperanto take -n ("${cur.text} ${fix}").`,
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
          message: `La rekta objekto post "${cur.text} la" bezonas akuzativon: "${fix}".`,
          detail: `Direct objects take -n: "${cur.text} la ${fix}".`,
          replacements: [fix],
          matchedText: next2.text,
          source: 'local',
        });
      } else if (
        !params.ignoredRules.has('EO_MISSING_ACCUSATIVE') &&
        isNoun(next.lower) &&
        !next.lower.endsWith('n') &&
        // Avoid flagging inverted VSO subject (when preceded by no subject at sentence start)
        !cur.isSentenceStart
      ) {
        const fix = next.text + 'n';
        diagnostics.push({
          ruleId: 'EO_MISSING_ACCUSATIVE',
          category: 'grammar',
          offset: baseOffset + next.offset,
          length: next.length,
          title: 'Mankas akuzativo (-n)',
          message: `La rekta objekto post "${cur.text}" bezonas akuzativon: "${fix}".`,
          detail: `Direct objects take -n: "${cur.text} ${fix}".`,
          replacements: [fix],
          matchedText: next.text,
          source: 'local',
        });
      }
    }

    // 2f. Adjective + Noun agreement (-j plural & -n accusative)
    //     e.g. "granda domoj" -> "grandaj domoj", "bonan libro" -> "bonan libron" / "bona libro"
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
          message: `Adjektivo ("${cur.text}") kaj substantivo ("${next.text}") devas akordi pri -j kaj -n.`,
          detail: 'Adjectives must match their noun in plural (-j) and accusative (-n).',
          replacements,
          matchedText: segmentText.slice(spanOffset, spanOffset + spanLen),
          source: 'local',
        });
      }
    }

    // 2g. Optional False Friends (Falsaj amikoj)
    if (params.includeStyle && !params.ignoredRules.has('EO_FALSE_FRIEND')) {
      const ff = FALSE_FRIENDS[cur.lower];
      if (ff) {
        diagnostics.push({
          ruleId: 'EO_FALSE_FRIEND',
          category: 'style',
          offset: baseOffset + cur.offset,
          length: cur.length,
          title: 'Ebla falsa amiko',
          message: ff.message,
          detail: ff.detail,
          replacements: ff.replacements.map((r) => matchCase(cur.text, r)),
          matchedText: cur.text,
          source: 'local',
        });
      }
    }
  }

  return diagnostics;
}
