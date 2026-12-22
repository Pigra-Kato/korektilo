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
  aktuale: {
    replacements: ['nun', 'nune', 'fakte'],
    message: 'Falsa amiko: «aktuale» signifas «nuntempe», ne «fakte / efektive».',
  },
  korektaj: {
    replacements: ['ĝustaj'],
    message: 'Falsa amiko: por seneraraj/veraj uzu «ĝustaj» anstataŭ «korektaj».',
  },
  korektajn: {
    replacements: ['ĝustajn'],
    message: 'Falsa amiko: por seneraraj/veraj uzu «ĝustajn» anstataŭ «korektajn».',
  },
  informacio: {
    replacements: ['informo'],
    message: 'En Esperanto oni kutime uzas «informo» anstataŭ «informacio».',
  },
  informacion: {
    replacements: ['informon'],
    message: 'En Esperanto oni kutime uzas «informon» anstataŭ «informacion».',
  },
  informacioj: {
    replacements: ['informoj'],
    message: 'En Esperanto oni kutime uzas «informoj» anstataŭ «informacioj».',
  },
  informaciojn: {
    replacements: ['informojn'],
    message: 'En Esperanto oni kutime uzas «informojn» anstataŭ «informaciojn».',
  },
  magazeno: {
    replacements: ['revuo', 'gazeto'],
    message: 'Falsa amiko: «magazeno» estas granda vendejo/stokejo; por periodaĵo uzu «revuo» aŭ «gazeto».',
  },
  magazenon: {
    replacements: ['revuon', 'gazeton'],
    message: 'Falsa amiko: «magazeno» estas granda vendejo/stokejo; por periodaĵo uzu «revuon».',
  },
  sensiva: {
    replacements: ['prudenta', 'sentema'],
    message: 'Falsa amiko: uzu «prudenta» (saĝa) aŭ «sentema» anstataŭ «sensiva».',
  },
  bazikajn: {
    replacements: ['bazajn'],
    message: 'En Esperanto oni uzas «bazajn» anstataŭ «bazikajn».',
  },
  aplikacio: { replacements: ['aplikaĵo', 'apo'], message: 'Anglicismo: en Esperanto oni preferas «aplikaĵo» aŭ «apo».' },
  aplikacion: { replacements: ['aplikaĵon', 'apon'], message: 'Anglicismo: en Esperanto oni preferas «aplikaĵon» aŭ «apon».' },
  futuro: { replacements: ['estonteco'], message: 'Neologismo: en Esperanto oni kutime uzas «estonteco».' },
  futuron: { replacements: ['estontecon'], message: 'Neologismo: en Esperanto oni kutime uzas «estontecon».' },
  implementi: { replacements: ['realigi', 'efektivigi'], message: 'Neologismo: en Esperanto oni preferas «realigi».' },
  implementas: { replacements: ['realigas', 'efektivigas'], message: 'Neologismo: en Esperanto oni preferas «realigas».' },
  implementis: { replacements: ['realigis', 'efektivigis'], message: 'Neologismo: en Esperanto oni preferas «realigis».' },
  impozi: { replacements: ['trudi'], message: 'Neologismo: en Esperanto oni preferas «trudi».' },
  impozas: { replacements: ['trudas'], message: 'Neologismo: en Esperanto oni preferas «trudas».' },
  deskribi: { replacements: ['priskribi'], message: 'Falsa amiko: en Esperanto oni uzas «priskribi».' },
  deskribas: { replacements: ['priskribas'], message: 'Falsa amiko: en Esperanto oni uzas «priskribas».' },
  deskribis: { replacements: ['priskribis'], message: 'Falsa amiko: en Esperanto oni uzas «priskribis».' },
  rekogni: { replacements: ['rekoni'], message: 'Falsa amiko: en Esperanto oni uzas «rekoni».' },
  rekognas: { replacements: ['rekonas'], message: 'Falsa amiko: en Esperanto oni uzas «rekonas».' },
  remplaci: { replacements: ['anstataŭigi'], message: 'Neologismo: en Esperanto oni uzas «anstataŭigi».' },
  remplacas: { replacements: ['anstataŭigas'], message: 'Neologismo: en Esperanto oni uzas «anstataŭigas».' },
  remplacis: { replacements: ['anstataŭigis'], message: 'Neologismo: en Esperanto oni uzas «anstataŭigis».' },
  reserĉi: { replacements: ['esplori'], message: 'Falsa amiko: en Esperanto oni uzas «esplori».' },
  reserĉas: { replacements: ['esploras'], message: 'Falsa amiko: en Esperanto oni uzas «esploras».' },
  reserĉo: { replacements: ['esploro'], message: 'Falsa amiko: en Esperanto oni uzas «esploro».' },
  rekordi: { replacements: ['registri'], message: 'Falsa amiko: «rekordo» estas sporta pinto; por konservi uzu «registri».' },
  rekordas: { replacements: ['registras'], message: 'Falsa amiko: por konservi sonon/datumojn uzu «registras».' },
  returni: { replacements: ['reveni', 'redoni'], message: 'Falsa amiko: en Esperanto oni uzas «reveni» aŭ «redoni».' },
  returnas: { replacements: ['revenas', 'redonas'], message: 'Falsa amiko: en Esperanto oni uzas «revenas» aŭ «redonas».' },
  returnis: { replacements: ['revenis', 'redonis'], message: 'Falsa amiko: en Esperanto oni uzas «revenis» aŭ «redonis».' },
  rezignacii: { replacements: ['rezigni'], message: 'Falsa amiko: en Esperanto oni uzas «rezigni».' },
  ekshibicio: { replacements: ['ekspozicio'], message: 'Falsa amiko: en Esperanto oni uzas «ekspozicio».' },
  parkumo: { replacements: ['parkejo'], message: 'Malĝusta afikso: loko por parki estas «parkejo».' },
  parkumon: { replacements: ['parkejon'], message: 'Malĝusta afikso: loko por parki estas «parkejon».' },
  brosilo: { replacements: ['broso'], message: 'Troa sufikso: la ilo jam nomiĝas «broso».' },
  brosilon: { replacements: ['broson'], message: 'Troa sufikso: la ilo jam nomiĝas «broson».' },
  bedaŭre: { replacements: ['bedaŭrinde'], message: 'Mankanta sufikso: por esprimi bedaŭron oni uzas «bedaŭrinde».' },
  tiranismo: { replacements: ['tiraneco'], message: 'Malĝusta sufikso: en Esperanto oni preferas «tiraneco».' },
  varieco: { replacements: ['variaĵo'], message: 'Malĝusta sufikso: konkreta afero estas «variaĵo».' },
  banknoto: { replacements: ['monbileto'], message: 'En Esperanto oni kutime preferas «monbileto».' },
  banknotoj: { replacements: ['monbiletoj'], message: 'En Esperanto oni kutime preferas «monbiletoj».' },
  daŭriĝi: { replacements: ['daŭri', 'pludaŭri'], message: 'Sufikso-eraro: «daŭri» jam estas netransitiva (aŭ uzu «daŭrigi» kun objekto).' },
  daŭriĝas: { replacements: ['daŭras', 'pludaŭras'], message: 'Sufikso-eraro: «daŭras» jam estas netransitiva.' },
  daŭriĝis: { replacements: ['daŭris', 'pludaŭris'], message: 'Sufikso-eraro: «daŭris» jam estas netransitiva.' },
  komencigi: { replacements: ['ekigi', 'komenci'], message: 'Transitiveco: «komenci» jam estas transitiva; por kaŭzi ekon uzu «ekigi».' },
  komencigas: { replacements: ['ekigas', 'komencas'], message: 'Transitiveco: «komencas» jam estas transitiva.' },
  ŝtopigo: { replacements: ['ŝtopiĝo'], message: 'Transitiveco: kiam io mem blokiĝas, uzu «ŝtopiĝo».' },
  engaĝigo: { replacements: ['engaĝiĝo', 'engaĝo'], message: 'Transitiveco: persona partopreno estas «engaĝiĝo».' },
  plezuri: { replacements: ['ĝui', 'plezurigi'], message: 'Transitiveco: en Esperanto oni uzas «ĝui» aŭ «plezurigi».' },
  plezuras: { replacements: ['ĝuas', 'plezurigas'], message: 'Transitiveco: en Esperanto oni uzas «ĝuas» aŭ «plezurigas».' },
  recikli: { replacements: ['recikligi'], message: 'Transitiveco: en Esperanto oni uzas «recikligi».' },
  reciklas: { replacements: ['recikligas'], message: 'Transitiveco: en Esperanto oni uzas «recikligas».' },
  kliki: { replacements: ['alklaki'], message: 'Komputika vorto: en Esperanto oni preferas «alklaki».' },
  klikas: { replacements: ['alklakas'], message: 'Komputika vorto: en Esperanto oni preferas «alklakas».' },
  klikis: { replacements: ['alklakis'], message: 'Komputika vorto: en Esperanto oni preferas «alklakis».' },
  skroli: { replacements: ['rulumi'], message: 'Komputika vorto: en Esperanto oni preferas «rulumi».' },
  skrolas: { replacements: ['rulumas'], message: 'Komputika vorto: en Esperanto oni preferas «rulumas».' },
  suprenŝuti: { replacements: ['alŝuti'], message: 'Komputika vorto: en Esperanto oni uzas «alŝuti».' },
  suprenŝutas: { replacements: ['alŝutas'], message: 'Komputika vorto: en Esperanto oni uzas «alŝutas».' },
  subŝuti: { replacements: ['elŝuti'], message: 'Komputika vorto: en Esperanto oni uzas «elŝuti».' },
  subŝutas: { replacements: ['elŝutas'], message: 'Komputika vorto: en Esperanto oni uzas «elŝutas».' },
  lingvoĵo: { replacements: ['lingvaĵo'], message: 'Ortografia eraro: la ĝusta formo estas «lingvaĵo».' },
  na: { replacements: ['je'], message: 'Neoficiala prepozicio «na»: preferu akuzativon (-n) aŭ «je».' },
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
  return (
    lower.length >= 3 &&
    /(?:a|aj|an|ajn)$/.test(lower) &&
    lower !== 'la' &&
    lower !== 'da' &&
    lower !== 'ja' &&
    lower !== 'kaj' &&
    lower !== 'tra' &&
    lower !== 'ĉia'
  );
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

      if (
        !WORD_CHOICE_HINTS[tok.lower] &&
        !isValidEsperantoWord(tok.text, params.userDictionary, tok.isSentenceStart)
      ) {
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
        // Check H-system ("ch/gh/hh/jh/sh") spelling slip when word is otherwise invalid
        if (/(?:ch|gh|hh|jh|sh)/i.test(tok.text)) {
          const hFixed = tok.text
            .replace(/ch/g, 'ĉ').replace(/Ch/g, 'Ĉ')
            .replace(/gh/g, 'ĝ').replace(/Gh/g, 'Ĝ')
            .replace(/hh/g, 'ĥ').replace(/Hh/g, 'Ĥ')
            .replace(/jh/g, 'ĵ').replace(/Jh/g, 'Ĵ')
            .replace(/sh/g, 'ŝ').replace(/Sh/g, 'Ŝ');
          if (hFixed !== tok.text && isValidEsperantoWord(hFixed, params.userDictionary, tok.isSentenceStart)) {
            diagnostics.push({
              ruleId: 'EO_H_SYSTEM',
              category: 'spelling',
              offset: baseOffset + tok.offset,
              length: tok.length,
              title: 'H-sistemo anstataŭ ĉapelo',
              message: `Preferu Esperantan supersignon: «${hFixed}».`,
              replacements: [hFixed, ...suggestions.filter((s) => s !== hFixed)].slice(0, 4),
              matchedText: tok.text,
              source: 'local',
            });
            continue;
          }
        }
        const isUnknownNoSuggestion = suggestions.length === 0;
        if (isUnknownNoSuggestion && rules.ignoreCompoundsAndNames) {
          continue;
        }
        diagnostics.push({
          ruleId: 'EO_SPELL',
          category: isUnknownNoSuggestion ? 'unknown' : 'spelling',
          offset: baseOffset + tok.offset,
          length: tok.length,
          title: isUnknownNoSuggestion ? 'Nekonata vorto / propra nomo' : 'Ortografio',
          message: isUnknownNoSuggestion
            ? `La vorto «${tok.text}» ne troviĝas en la vortaro (eble propra nomo aŭ kunmetaĵo).`
            : `La vorto «${tok.text}» ne troviĝas en la Esperanta vortaro.`,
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

      // 2g. Transitive verb + missing accusative (-n) on pronoun, correlative, or direct-object noun
      if (
        TRANSITIVE_VERBS.has(cur.lower) &&
        next &&
        isSimpleGap(segmentText, cur, next)
      ) {
        const nomCorrToAcc: Record<string, string> = {
          neniu: 'neniun', nenio: 'nenion', iu: 'iun', io: 'ion',
          ĉiu: 'ĉiun', ĉio: 'ĉion', tiu: 'tiun', tio: 'tion',
        };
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
          nomCorrToAcc[next.lower] &&
          !(next2 && isSimpleGap(segmentText, next, next2) && isNoun(next2.lower)) &&
          !params.ignoredRules.has('EO_MISSING_ACCUSATIVE_PRONOUN')
        ) {
          const fix = matchCase(next.text, nomCorrToAcc[next.lower]);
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
          // When adjective already has accusative -n (e.g. "interesan libro", "bonan vojaĝo"),
          // prefer adding -n to the noun first instead of stripping -n from the adjective.
          const replacements = Array.from(
            new Set(
              adjAcc && !nounAcc
                ? [`${cur.text} ${targetNoun}`, `${targetAdj} ${next.text}`]
                : [`${targetAdj} ${next.text}`, `${cur.text} ${targetNoun}`],
            ),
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

      // 2i. Double negative ("ne ... neniun/nenion/neniu/nenio") -> "iun/ion/iu/io"
      if (
        cur.lower === 'ne' &&
        !params.ignoredRules.has('EO_DOUBLE_NEGATIVE')
      ) {
        const negMap: Record<string, string> = {
          neniun: 'iun', nenion: 'ion', neniu: 'iu', nenio: 'io', nenian: 'ian', nenia: 'ia',
        };
        for (let k = i + 1; k < Math.min(tokens.length, i + 6); k++) {
          const tk = tokens[k];
          const gapText = segmentText.slice(tokens[k - 1].offset + tokens[k - 1].length, tk.offset);
          if (/[.!?,;:]/.test(gapText) || tk.lower === 'kaj' || tk.lower === 'sed') break;
          if (negMap[tk.lower]) {
            const fix = matchCase(tk.text, negMap[tk.lower]);
            diagnostics.push({
              ruleId: 'EO_DOUBLE_NEGATIVE',
              category: 'style',
              offset: baseOffset + tk.offset,
              length: tk.length,
              title: 'Duobla neo (kunteksta)',
              message: `En Esperanto «ne ... ${tk.text}» laŭvorte nuligas la neon; se vi celis simplan neon, uzu «${fix}» aŭ forigu «ne».`,
              replacements: [fix],
              matchedText: tk.text,
              source: 'local',
            });
            break;
          }
        }
      }

      // 2j. Time/frequency accusative ("ĉiu tago" -> "ĉiun tagon", "ĉiu jaro" -> "ĉiun jaron")
      if (
        cur.lower === 'ĉiu' &&
        next &&
        isSimpleGap(segmentText, cur, next) &&
        /^(?:tago|semajno|monato|jaro|vespero|mateno|nokto|fojo)$/.test(next.lower) &&
        !(i > 0 && NON_ACCUSATIVE_PREPS.has(tokens[i - 1].lower)) &&
        !params.ignoredRules.has('EO_TIME_ACCUSATIVE')
      ) {
        const spanOffset = cur.offset;
        const spanLen = next.offset + next.length - cur.offset;
        const fix = `${cur.text}n ${next.text}n`;
        diagnostics.push({
          ruleId: 'EO_TIME_ACCUSATIVE',
          category: 'grammar',
          offset: baseOffset + spanOffset,
          length: spanLen,
          title: 'Tempo-akuzativo (-n)',
          message: `Por esprimi tempon/oftecon sen prepozicio uzu akuzativon: «${fix}».`,
          replacements: [fix],
          matchedText: segmentText.slice(spanOffset, spanOffset + spanLen),
          source: 'local',
        });
      }

      // 2k. Relative pronoun plural agreement ("La libroj kiun" -> "kiujn")
      if (
        isNoun(cur.lower) &&
        /ojn?$/.test(cur.lower) &&
        next &&
        (next.lower === 'kiun' || next.lower === 'kiu') &&
        isSimpleGap(segmentText, cur, next) &&
        !params.ignoredRules.has('EO_REL_AGREEMENT')
      ) {
        const fix = next.lower === 'kiun' ? 'kiujn' : 'kiuj';
        diagnostics.push({
          ruleId: 'EO_REL_AGREEMENT',
          category: 'grammar',
          offset: baseOffset + next.offset,
          length: next.length,
          title: 'Plurala rilata pronomo',
          message: `Post plurala substantivo «${cur.text}» uzu pluralan «${fix}».`,
          replacements: [matchCase(next.text, fix)],
          matchedText: next.text,
          source: 'local',
        });
      }

      // 2l. Redundant resumptive pronoun in relative clause ("kiujn vi serĉas ilin", "kiun mi legis ĝi")
      if (
        (cur.lower === 'kiun' || cur.lower === 'kiujn' || cur.lower === 'kion') &&
        !params.ignoredRules.has('EO_REDUNDANT_PRONOUN')
      ) {
        const expectedResumptive =
          cur.lower === 'kiujn'
            ? new Set(['ilin', 'ili'])
            : new Set(['lin', 'ŝin', 'ĝin', 'li', 'ŝi', 'ĝi']);
        for (let k = i + 2; k < Math.min(tokens.length, i + 6); k++) {
          const tk = tokens[k];
          const gapText = segmentText.slice(tokens[k - 1].offset + tokens[k - 1].length, tk.offset);
          if (/[.!?,;:]/.test(gapText)) break;
          if (expectedResumptive.has(tk.lower) && /(?:as|is|os|us|i)$/.test(tokens[k - 1].lower)) {
            const prevTk = tokens[k - 1];
            const spanOffset = prevTk.offset;
            const spanLen = tk.offset + tk.length - prevTk.offset;
            diagnostics.push({
              ruleId: 'EO_REDUNDANT_PRONOUN',
              category: 'grammar',
              offset: baseOffset + spanOffset,
              length: spanLen,
              title: 'Superflua pronomo',
              message: `La objekto jam estas esprimita per «${cur.text}»; forigu «${tk.text}».`,
              replacements: [prevTk.text],
              matchedText: segmentText.slice(spanOffset, spanOffset + spanLen),
              source: 'local',
            });
            break;
          }
        }
      }

      // 2m. "Kvankam ..., sed ..." conjunction clash -> remove "sed"
      if (
        cur.lower === 'kvankam' &&
        !params.ignoredRules.has('EO_KVANKAM_SED')
      ) {
        for (let k = i + 2; k < Math.min(tokens.length, i + 12); k++) {
          const tk = tokens[k];
          const gapText = segmentText.slice(tokens[k - 1].offset + tokens[k - 1].length, tk.offset);
          if (/[.!?]/.test(gapText)) break;
          if (tk.lower === 'sed') {
            diagnostics.push({
              ruleId: 'EO_KVANKAM_SED',
              category: 'grammar',
              offset: baseOffset + tk.offset,
              length: tk.length,
              title: 'Superflua «sed» post «kvankam»',
              message: 'En Esperanto oni ne uzas «sed» post «kvankam».',
              replacements: ['tamen', ''],
              matchedText: tk.text,
              source: 'local',
            });
            break;
          }
        }
      }

      // 2n. Transitive "ĉeesti" takes accusative, not "al" ("ĉeestis al grava kunveno" -> "ĉeestis gravan kunvenon")
      if (
        /^ĉeest(?:as|is|os|us|i|u)$/.test(cur.lower) &&
        next &&
        next.lower === 'al' &&
        isSimpleGap(segmentText, cur, next) &&
        !params.ignoredRules.has('EO_CXEESTI_AL')
      ) {
        let j = i + 2;
        const npTokens: Token[] = [];
        if (j < tokens.length && tokens[j].lower === 'la' && isSimpleGap(segmentText, tokens[j - 1], tokens[j])) {
          npTokens.push(tokens[j++]);
        }
        while (j < tokens.length && isAdjective(tokens[j].lower) && isSimpleGap(segmentText, tokens[j - 1], tokens[j])) {
          npTokens.push(tokens[j++]);
        }
        if (j < tokens.length && isNoun(tokens[j].lower) && isSimpleGap(segmentText, tokens[j - 1], tokens[j])) {
          npTokens.push(tokens[j++]);
          const lastTok = npTokens[npTokens.length - 1];
          const spanOffset = cur.offset;
          const spanLen = lastTok.offset + lastTok.length - cur.offset;
          const accNp = npTokens
            .map((t) => (t.lower === 'la' || t.lower.endsWith('n') ? t.text : t.text + 'n'))
            .join(' ');
          const fix = `${cur.text} ${accNp}`;
          diagnostics.push({
            ruleId: 'EO_CXEESTI_AL',
            category: 'grammar',
            offset: baseOffset + spanOffset,
            length: spanLen,
            title: '«ĉeesti» sen «al»',
            message: `«${cur.text}» estas transitiva verbo kaj uzas akuzativon sen «al»: «${fix}».`,
            replacements: [fix],
            matchedText: segmentText.slice(spanOffset, spanOffset + spanLen),
            source: 'local',
          });
        } else {
          const spanOffset = cur.offset;
          const spanLen = next.offset + next.length - cur.offset;
          diagnostics.push({
            ruleId: 'EO_CXEESTI_AL',
            category: 'grammar',
            offset: baseOffset + spanOffset,
            length: spanLen,
            title: '«ĉeesti» sen «al»',
            message: `«${cur.text}» estas transitiva verbo kaj ne bezonas «al» (uzu akuzativon sur la objekto).`,
            replacements: [cur.text],
            matchedText: segmentText.slice(spanOffset, spanOffset + spanLen),
            source: 'local',
          });
        }
      }

      // 2n-bis. "demandi al li" -> "demandi lin" (when not asking a question to someone with an explicit clause object)
      if (
        /^demand(?:as|is|os|us|i|u)$/.test(cur.lower) &&
        next &&
        next.lower === 'al' &&
        next2 &&
        isSimpleGap(segmentText, cur, next) &&
        isSimpleGap(segmentText, next, next2) &&
        NOM_PRONOUN_TO_ACC[next2.lower] &&
        !params.ignoredRules.has('EO_DEMANDI_AL')
      ) {
        const afterPron = tokens[i + 3];
        const hasClauseObj = afterPron && (afterPron.lower === 'ĉu' || afterPron.lower === 'kiam' || afterPron.lower === 'kie' || afterPron.lower === 'kio' || afterPron.lower === 'kion' || afterPron.lower === 'kial');
        if (!hasClauseObj) {
          const spanOffset = cur.offset;
          const spanLen = next2.offset + next2.length - cur.offset;
          const fix = `${cur.text} ${matchCase(next2.text, NOM_PRONOUN_TO_ACC[next2.lower])}`;
          diagnostics.push({
            ruleId: 'EO_DEMANDI_AL',
            category: 'style',
            offset: baseOffset + spanOffset,
            length: spanLen,
            title: '«demandi» kun akuzativo',
            message: `Oni kutime uzas «demandi» rekte kun akuzativo: «${fix}».`,
            replacements: [fix],
            matchedText: segmentText.slice(spanOffset, spanOffset + spanLen),
            source: 'local',
          });
        }
      }

      // 2o. "paroli Esperanto" -> "paroli Esperanton"
      if (
        /^parol(?:as|is|os|us|i|u)$/.test(cur.lower) &&
        next &&
        next.lower === 'esperanto' &&
        isSimpleGap(segmentText, cur, next) &&
        !params.ignoredRules.has('EO_MISSING_ACCUSATIVE')
      ) {
        const fix = next.text + 'n';
        diagnostics.push({
          ruleId: 'EO_MISSING_ACCUSATIVE',
          category: 'grammar',
          offset: baseOffset + next.offset,
          length: next.length,
          title: 'Mankas akuzativo (-n)',
          message: `Post «${cur.text}» la lingvo bezonas akuzativon: «${fix}».`,
          replacements: [fix],
          matchedText: next.text,
          source: 'local',
        });
      }

      // 2p. Volitive -u after wish/preference/care verbs + "ke" ("preferus ke vi venos" -> "venu", "volas ke vi veni" -> "venu")
      if (
        /^(?:prefer|dezir|vol|pet|postul|ordon|zorg)(?:as|is|os|us|i|u)$/.test(cur.lower) &&
        next &&
        next.lower === 'ke' &&
        isSimpleGap(segmentText, cur, next) &&
        !params.ignoredRules.has('EO_VOLITIVE_KE')
      ) {
        for (let k = i + 2; k < Math.min(tokens.length, i + 7); k++) {
          const tk = tokens[k];
          const prevTk = tokens[k - 1];
          const gapText = segmentText.slice(prevTk.offset + prevTk.length, tk.offset);
          if (/[.!?,;:]/.test(gapText)) break;
          if (tk.lower.length >= 4 && /(?:as|os)$/.test(tk.lower)) {
            const fix = tk.text.slice(0, -2) + 'u';
            diagnostics.push({
              ruleId: 'EO_VOLITIVE_KE',
              category: 'grammar',
              offset: baseOffset + tk.offset,
              length: tk.length,
              title: 'Volitivo (-u) post «ke»',
              message: `Post «${cur.text} ke» oni uzas la volitivon (-u): «${fix}».`,
              replacements: [fix],
              matchedText: tk.text,
              source: 'local',
            });
            break;
          }
          if (
            tk.lower.length >= 4 &&
            tk.lower.endsWith('i') &&
            !NOM_PRONOUNS_SET.has(tk.lower) &&
            !MODAL_VERBS.has(prevTk.lower) &&
            (NOM_PRONOUNS_SET.has(prevTk.lower) || isNoun(prevTk.lower))
          ) {
            const fix = tk.text.slice(0, -1) + 'u';
            diagnostics.push({
              ruleId: 'EO_VOLITIVE_KE',
              category: 'grammar',
              offset: baseOffset + tk.offset,
              length: tk.length,
              title: 'Volitivo (-u) anstataŭ infinitivo',
              message: `Post «${cur.text} ke ${prevTk.text}» uzu volitivon (-u): «${fix}».`,
              replacements: [fix],
              matchedText: tk.text,
              source: 'local',
            });
            break;
          }
        }
      }

      // 2r. Plural predicate adjective agreement ("La libroj estas interesa" -> "interesaj")
      if (
        ((isNoun(cur.lower) && cur.lower.endsWith('oj')) ||
          cur.lower === 'ni' ||
          cur.lower === 'ili' ||
          cur.lower === 'tiuj' ||
          cur.lower === 'ĉiuj') &&
        next &&
        COPULA_VERBS.has(next.lower) &&
        isSimpleGap(segmentText, cur, next) &&
        !params.ignoredRules.has('EO_PREDICATE_AGREEMENT')
      ) {
        let adjIdx = i + 2;
        if (adjIdx < tokens.length && /^(?:tre|pli|plej|tro|sufiĉe|ne|tute|ankoraŭ|jam)$/.test(tokens[adjIdx].lower)) {
          adjIdx++;
        }
        const adj = tokens[adjIdx];
        const afterAdj = tokens[adjIdx + 1];
        if (
          adj &&
          isSimpleGap(segmentText, tokens[adjIdx - 1], adj) &&
          isAdjective(adj.lower) &&
          adj.lower.endsWith('a') &&
          !(afterAdj && isSimpleGap(segmentText, adj, afterAdj) && isNoun(afterAdj.lower))
        ) {
          const fix = adj.text + 'j';
          diagnostics.push({
            ruleId: 'EO_PREDICATE_AGREEMENT',
            category: 'grammar',
            offset: baseOffset + adj.offset,
            length: adj.length,
            title: 'Plurala predikativa adjektivo (-aj)',
            message: `Post plurala subjekto «${cur.text}» la adjektivo bezonas pluralon: «${fix}».`,
            replacements: [fix],
            matchedText: adj.text,
            source: 'local',
          });
        }
      }

      // 2s. Conditional consistency ("Se mi havus tempon, mi iros" -> "irus")
      if (
        cur.lower === 'se' &&
        !params.ignoredRules.has('EO_CONDITIONAL_CONSISTENCY')
      ) {
        let sawUs = false;
        let sawComma = false;
        for (let k = i + 1; k < Math.min(tokens.length, i + 14); k++) {
          const tk = tokens[k];
          const gapText = segmentText.slice(tokens[k - 1].offset + tokens[k - 1].length, tk.offset);
          if (/[.!?]/.test(gapText)) break;
          if (/,/.test(gapText)) sawComma = true;
          if (!sawComma && tk.lower.length >= 4 && tk.lower.endsWith('us')) {
            sawUs = true;
          } else if (sawUs && sawComma && tk.lower.length >= 4 && tk.lower.endsWith('os')) {
            const fix = tk.text.slice(0, -2) + 'us';
            diagnostics.push({
              ruleId: 'EO_CONDITIONAL_CONSISTENCY',
              category: 'grammar',
              offset: baseOffset + tk.offset,
              length: tk.length,
              title: 'Kondicionalo (-us)',
              message: `Post kondicionala «Se ... -us» la ĉefverbo ankaŭ uzu kondicionalon: «${fix}».`,
              replacements: [fix],
              matchedText: tk.text,
              source: 'local',
            });
            break;
          }
        }
      }

      // 2t. Personal subject + copula + adverb instead of adjective ("Mi estas pli bone ol li" -> "bona")
      if (
        NOM_PRONOUNS_SET.has(cur.lower) &&
        cur.lower !== 'ĝi' &&
        cur.lower !== 'oni' &&
        next &&
        COPULA_VERBS.has(next.lower) &&
        isSimpleGap(segmentText, cur, next) &&
        !params.ignoredRules.has('EO_COPULA_ADVERB')
      ) {
        let advIdx = i + 2;
        if (advIdx < tokens.length && /^(?:pli|plej|tre|tro|sufiĉe)$/.test(tokens[advIdx].lower)) {
          advIdx++;
        }
        const adv = tokens[advIdx];
        const PRED_ADV_TYPOS = new Set([
          'bone', 'malbone', 'bele', 'feliĉe', 'malfeliĉe', 'rapide', 'malrapide',
          'sane', 'malsane', 'lace', 'forte', 'saĝe', 'inteligente', 'ĝuste',
        ]);
        if (
          adv &&
          isSimpleGap(segmentText, tokens[advIdx - 1], adv) &&
          PRED_ADV_TYPOS.has(adv.lower)
        ) {
          const plural = cur.lower === 'ni' || cur.lower === 'ili';
          const fix = adv.text.slice(0, -1) + (plural ? 'aj' : 'a');
          diagnostics.push({
            ruleId: 'EO_COPULA_ADVERB',
            category: 'grammar',
            offset: baseOffset + adv.offset,
            length: adv.length,
            title: 'Adjektivo (-a) anstataŭ adverbo (-e)',
            message: `Post persona subjekto «${cur.text} ${next.text}» oni uzas adjektivon: «${fix}».`,
            replacements: [fix],
            matchedText: adv.text,
            source: 'local',
          });
        }
      }

      // 2q. Stranded preposition after relative pronoun ("kiu mi parolis kun" -> "kun kiu ...")
      if (
        (cur.lower === 'kiu' || cur.lower === 'kiun' || cur.lower === 'kiuj' || cur.lower === 'kiujn') &&
        !(i > 0 && NON_ACCUSATIVE_PREPS.has(tokens[i - 1].lower)) &&
        !params.ignoredRules.has('EO_STRANDED_PREP')
      ) {
        for (let k = i + 2; k < Math.min(tokens.length, i + 6); k++) {
          const tk = tokens[k];
          const gapText = segmentText.slice(tokens[k - 1].offset + tokens[k - 1].length, tk.offset);
          if (/[.!?,;:]/.test(gapText)) break;
          if (
            (tk.lower === 'kun' || tk.lower === 'pri' || tk.lower === 'al' || tk.lower === 'por') &&
            /(?:as|is|os|us|i)$/.test(tokens[k - 1].lower)
          ) {
            const afterPrep = tokens[k + 1];
            const isStranded =
              !afterPrep ||
              !isSimpleGap(segmentText, tk, afterPrep) ||
              (!isNoun(afterPrep.lower) && !isAdjective(afterPrep.lower) && afterPrep.lower !== 'la' && !NOM_PRONOUNS_SET.has(afterPrep.lower));
            if (isStranded) {
              const spanOffset = cur.offset;
              const spanLen = tk.offset + tk.length - cur.offset;
              const middle = segmentText.slice(cur.offset + cur.length, tk.offset).trim();
              const cleanRel = cur.lower.endsWith('n') ? cur.text.slice(0, -1) : cur.text;
              const fix = `${tk.text} ${cleanRel} ${middle}`;
              diagnostics.push({
                ruleId: 'EO_STRANDED_PREP',
                category: 'grammar',
                offset: baseOffset + spanOffset,
                length: spanLen,
                title: 'Prepozicio antaŭ «kiu»',
                message: `En Esperanto prepozicio staru antaŭ la rilata pronomo: «${fix}».`,
                replacements: [fix],
                matchedText: segmentText.slice(spanOffset, spanOffset + spanLen),
                source: 'local',
              });
              break;
            }
          }
        }
      }

      // 2u. 1st/2nd-person reflexive "si/sin/sia" trap ("Mi lavas sin" -> "min", "Mi amas sia familio" -> "mian familion")
      if (
        (cur.lower === 'mi' || cur.lower === 'vi' || cur.lower === 'ni') &&
        !params.ignoredRules.has('EO_REFLEXIVE_PERSON')
      ) {
        const personAcc: Record<string, string> = { mi: 'min', vi: 'vin', ni: 'nin' };
        const personPoss: Record<string, string> = { mi: 'mia', vi: 'via', ni: 'nia' };
        for (let k = i + 1; k < Math.min(tokens.length, i + 5); k++) {
          const tk = tokens[k];
          const gapText = segmentText.slice(tokens[k - 1].offset + tokens[k - 1].length, tk.offset);
          if (/[.!?,;:]/.test(gapText) || tk.lower === 'kaj' || tk.lower === 'ke') break;
          if (tk.lower === 'sin') {
            const fix = matchCase(tk.text, personAcc[cur.lower]);
            diagnostics.push({
              ruleId: 'EO_REFLEXIVE_PERSON',
              category: 'grammar',
              offset: baseOffset + tk.offset,
              length: tk.length,
              title: 'Refleksiva pronomo «si» nur por 3-a persono',
              message: `«si/sin» estas nur por 3-a persono; post «${cur.text}» uzu «${fix}».`,
              replacements: [fix],
              matchedText: tk.text,
              source: 'local',
            });
            break;
          }
          if (/^sia(j|n|jn)?$/.test(tk.lower)) {
            const suffix = tk.lower.slice(3);
            const fix = matchCase(tk.text, personPoss[cur.lower] + suffix);
            diagnostics.push({
              ruleId: 'EO_REFLEXIVE_PERSON',
              category: 'grammar',
              offset: baseOffset + tk.offset,
              length: tk.length,
              title: 'Refleksiva posesivo «sia» nur por 3-a persono',
              message: `«sia» estas nur por 3-a persono; post «${cur.text}» uzu «${fix}».`,
              replacements: [fix],
              matchedText: tk.text,
              source: 'local',
            });
            break;
          }
        }
      }

      // 2v. Intransitive -iĝ- verb cannot take a direct accusative object ("fariĝis instruiston" -> "instruisto")
      if (
        cur.lower.length >= 6 &&
        /iĝ(?:as|is|os|us|i|u)$/.test(cur.lower) &&
        next &&
        isSimpleGap(segmentText, cur, next) &&
        !params.ignoredRules.has('EO_IGXI_ACCUSATIVE')
      ) {
        const timeAcc = /^(?:tagon|nokton|jaron|monaton|semajnon|horon|minutojn|horojn|tagojn|fojon|fojojn)$/;
        if ((isAccusativeNounOrAdj(next.lower) && !timeAcc.test(next.lower)) || NOM_PRONOUN_TO_ACC[next.lower] === undefined && /^(?:min|vin|lin|ŝin|ĝin|nin|ilin)$/.test(next.lower)) {
          const fix = /^(?:min|vin|lin|ŝin|ĝin|nin|ilin)$/.test(next.lower)
            ? `kun ${stripAccusative(next.text)}`
            : stripAccusative(next.text);
          diagnostics.push({
            ruleId: 'EO_IGXI_ACCUSATIVE',
            category: 'grammar',
            offset: baseOffset + next.offset,
            length: next.length,
            title: 'Netransitiva verbo (-iĝ-) sen akuzativo',
            message: `Verbo kun «-iĝ-» («${cur.text}») estas netransitiva kaj ne prenas rektan objekton (-n).`,
            replacements: [fix],
            matchedText: next.text,
            source: 'local',
          });
        }
      }

      // 2w. English phrasal-verb calques: "serĉi por", "atendi por", "aŭskulti al", "enamiĝi kun"
      if (next && isSimpleGap(segmentText, cur, next) && !params.ignoredRules.has('EO_PHRASAL_CALQUE')) {
        if (
          (/^(?:serĉ|atend)(?:as|is|os|us|i|u)$/.test(cur.lower) && next.lower === 'por') ||
          (/^aŭskult(?:as|is|os|us|i|u)$/.test(cur.lower) && next.lower === 'al')
        ) {
          const spanOffset = cur.offset;
          const spanLen = next.offset + next.length - cur.offset;
          diagnostics.push({
            ruleId: 'EO_PHRASAL_CALQUE',
            category: 'grammar',
            offset: baseOffset + spanOffset,
            length: spanLen,
            title: 'Anglismo kun prepozicio',
            message: `«${cur.text}» jam estas transitiva; ne aldonu «${next.text}» (uzu rekte akuzativon).`,
            replacements: [cur.text],
            matchedText: segmentText.slice(spanOffset, spanOffset + spanLen),
            source: 'local',
          });
        } else if (/^enamiĝ(?:as|is|os|us|i|u)$/.test(cur.lower) && next.lower === 'kun') {
          const spanOffset = cur.offset;
          const spanLen = next.offset + next.length - cur.offset;
          diagnostics.push({
            ruleId: 'EO_PHRASAL_CALQUE',
            category: 'grammar',
            offset: baseOffset + spanOffset,
            length: spanLen,
            title: 'Prepozicio post «enamiĝi»',
            message: 'En Esperanto oni enamiĝas «al» aŭ «en» iu(n), ne «kun».',
            replacements: [`${cur.text} al`, `${cur.text} en`],
            matchedText: segmentText.slice(spanOffset, spanOffset + spanLen),
            source: 'local',
          });
        }
      }

      // 2x. Idiom calques: "fari sencon", "preni foton/bildon", "preni duŝon"
      if (next && isSimpleGap(segmentText, cur, next) && !params.ignoredRules.has('EO_IDIOM_CALQUE')) {
        if (/^far(?:as|is|os|us|i|u)$/.test(cur.lower) && next.lower === 'sencon') {
          const ending = cur.lower.slice(3);
          const fix = `${matchCase(cur.text, 'hav' + ending)} ${next.text}`;
          diagnostics.push({
            ruleId: 'EO_IDIOM_CALQUE',
            category: 'style',
            offset: baseOffset + cur.offset,
            length: next.offset + next.length - cur.offset,
            title: 'Anglismo: «havi sencon»',
            message: `En Esperanto oni diras «${fix}» anstataŭ «${cur.text} ${next.text}».`,
            replacements: [fix],
            matchedText: segmentText.slice(cur.offset, next.offset + next.length),
            source: 'local',
          });
        } else if (/^pren(?:as|is|os|us|i|u)$/.test(cur.lower) && (next.lower === 'foton' || next.lower === 'bildon')) {
          const ending = cur.lower.slice(4);
          const fix = `${matchCase(cur.text, 'far' + ending)} ${next.text}`;
          diagnostics.push({
            ruleId: 'EO_IDIOM_CALQUE',
            category: 'style',
            offset: baseOffset + cur.offset,
            length: next.offset + next.length - cur.offset,
            title: 'Anglismo: «fari foton»',
            message: `En Esperanto oni diras «${fix}» anstataŭ «${cur.text} ${next.text}».`,
            replacements: [fix],
            matchedText: segmentText.slice(cur.offset, next.offset + next.length),
            source: 'local',
          });
        } else if (/^pren(?:as|is|os|us|i|u)$/.test(cur.lower) && next.lower === 'duŝon') {
          const ending = cur.lower.slice(4);
          const fix = `${matchCase(cur.text, 'duŝ' + ending)} sin`;
          diagnostics.push({
            ruleId: 'EO_IDIOM_CALQUE',
            category: 'style',
            offset: baseOffset + cur.offset,
            length: next.offset + next.length - cur.offset,
            title: 'Anglismo: «duŝi sin»',
            message: `En Esperanto oni diras «${fix}» anstataŭ «${cur.text} ${next.text}».`,
            replacements: [fix],
            matchedText: segmentText.slice(cur.offset, next.offset + next.length),
            source: 'local',
          });
        }
      }

      // 2y. Greetings & wishes missing -n ("Bona mateno!" -> "Bonan matenon!", "Feliĉa naskiĝtago!" -> "Feliĉan naskiĝtagon!")
      if (
        cur.isSentenceStart &&
        next &&
        isSimpleGap(segmentText, cur, next) &&
        ((cur.lower === 'bona' && /^(?:mateno|tago|vespero|nokto|apetito|ŝanco|vojaĝo)$/.test(next.lower)) ||
          (cur.lower === 'feliĉa' && /^(?:naskiĝtago|jaro|kristnasko)$/.test(next.lower))) &&
        !(next2 && isSimpleGap(segmentText, next, next2) && /^(?:estas|estis|estos)$/.test(next2.lower)) &&
        !params.ignoredRules.has('EO_GREETING_ACCUSATIVE')
      ) {
        const spanOffset = cur.offset;
        const spanLen = next.offset + next.length - cur.offset;
        const fix = `${cur.text}n ${next.text}n`;
        diagnostics.push({
          ruleId: 'EO_GREETING_ACCUSATIVE',
          category: 'grammar',
          offset: baseOffset + spanOffset,
          length: spanLen,
          title: 'Saluto/bondeziro en akuzativo (-n)',
          message: `Bondeziroj uzas akuzativon: «${fix}».`,
          replacements: [fix],
          matchedText: segmentText.slice(spanOffset, spanOffset + spanLen),
          source: 'local',
        });
      }

      // 2z. "ĉiu" + plural noun ("ĉiu homoj" -> "ĉiuj homoj") and "ĉiuj" + singular noun ("ĉiuj homo" -> "ĉiu homo")
      if (next && isSimpleGap(segmentText, cur, next) && isNoun(next.lower) && !params.ignoredRules.has('EO_CX_AGREEMENT')) {
        if (cur.lower === 'ĉiu' && /ojn?$/.test(next.lower)) {
          const fix = matchCase(cur.text, 'ĉiuj' + (next.lower.endsWith('ojn') ? 'n' : ''));
          diagnostics.push({
            ruleId: 'EO_CX_AGREEMENT',
            category: 'grammar',
            offset: baseOffset + cur.offset,
            length: cur.length,
            title: 'Plurala «ĉiuj»',
            message: `Antaŭ plurala substantivo «${next.text}» uzu «${fix}».`,
            replacements: [fix],
            matchedText: cur.text,
            source: 'local',
          });
        } else if (cur.lower === 'ĉiuj' && /on?$/.test(next.lower) && !/ojn?$/.test(next.lower)) {
          const fix = matchCase(cur.text, 'ĉiu' + (next.lower.endsWith('on') ? 'n' : ''));
          diagnostics.push({
            ruleId: 'EO_CX_AGREEMENT',
            category: 'grammar',
            offset: baseOffset + cur.offset,
            length: cur.length,
            title: 'Singulara «ĉiu»',
            message: `Antaŭ singulara substantivo «${next.text}» uzu «${fix}».`,
            replacements: [fix],
            matchedText: cur.text,
            source: 'local',
          });
        }
      }

      // 2aa. "por" + pronoun + finite verb ("por mi iras" -> "por ke mi iru") & "ke ĉu" redundancy
      if (
        cur.lower === 'por' &&
        next &&
        NOM_PRONOUNS_SET.has(next.lower) &&
        next2 &&
        isSimpleGap(segmentText, cur, next) &&
        isSimpleGap(segmentText, next, next2) &&
        /(?:as|is|os)$/.test(next2.lower) &&
        !params.ignoredRules.has('EO_POR_KE')
      ) {
        const spanOffset = cur.offset;
        const spanLen = next2.offset + next2.length - cur.offset;
        const uVerb = next2.text.slice(0, -2) + 'u';
        const fix = `${cur.text} ke ${next.text} ${uVerb}`;
        diagnostics.push({
          ruleId: 'EO_POR_KE',
          category: 'grammar',
          offset: baseOffset + spanOffset,
          length: spanLen,
          title: '«por ke» kun volitivo (-u)',
          message: `Antaŭ subjekto + verbo uzu «${fix}».`,
          replacements: [fix],
          matchedText: segmentText.slice(spanOffset, spanOffset + spanLen),
          source: 'local',
        });
      }

      if (
        cur.lower === 'ke' &&
        next &&
        next.lower === 'ĉu' &&
        isSimpleGap(segmentText, cur, next) &&
        !params.ignoredRules.has('EO_KE_CXU')
      ) {
        const spanOffset = cur.offset;
        const spanLen = next.offset + next.length - cur.offset;
        diagnostics.push({
          ruleId: 'EO_KE_CXU',
          category: 'grammar',
          offset: baseOffset + spanOffset,
          length: spanLen,
          title: 'Superflua «ke» antaŭ «ĉu»',
          message: 'En Esperanto oni ne uzas «ke» antaŭ «ĉu».',
          replacements: [next.text],
          matchedText: segmentText.slice(spanOffset, spanOffset + spanLen),
          source: 'local',
        });
      }

      // 2ab. "esti" + infinitive ("Mi estas manĝi" -> "Mi manĝas")
      if (
        i > 0 &&
        NOM_PRONOUNS_SET.has(tokens[i - 1].lower) &&
        COPULA_VERBS.has(cur.lower) &&
        next &&
        isSimpleGap(segmentText, cur, next) &&
        next.lower.length >= 4 &&
        next.lower.endsWith('i') &&
        !NOM_PRONOUNS_SET.has(next.lower) &&
        !NON_ACCUSATIVE_PREPS.has(next.lower) &&
        !params.ignoredRules.has('EO_ESTI_INFINITIVE')
      ) {
        const tenseEnd = cur.lower.slice(-2);
        const fix = next.text.slice(0, -1) + (tenseEnd === 'is' || tenseEnd === 'os' || tenseEnd === 'us' ? tenseEnd : 'as');
        const spanOffset = cur.offset;
        const spanLen = next.offset + next.length - cur.offset;
        diagnostics.push({
          ruleId: 'EO_ESTI_INFINITIVE',
          category: 'grammar',
          offset: baseOffset + spanOffset,
          length: spanLen,
          title: 'Verbotempo anstataŭ «esti» + infinitivo',
          message: `En Esperanto oni ne uzas «${cur.text}» + infinitivo; uzu «${fix}».`,
          replacements: [fix],
          matchedText: segmentText.slice(spanOffset, spanOffset + spanLen),
          source: 'local',
        });
      }

      // 2ac. Tense adverb mismatch: "Hieraŭ mi iras" -> "iris"; "Morgaŭ mi iris" -> "iros"
      if (
        (cur.lower === 'hieraŭ' || cur.lower === 'morgaŭ') &&
        next &&
        NOM_PRONOUNS_SET.has(next.lower) &&
        next2 &&
        isSimpleGap(segmentText, cur, next) &&
        isSimpleGap(segmentText, next, next2) &&
        next2.lower.length >= 4 &&
        !params.ignoredRules.has('EO_TENSE_ADVERB')
      ) {
        if (cur.lower === 'hieraŭ' && /(?:as|os)$/.test(next2.lower)) {
          const fix = next2.text.slice(0, -2) + 'is';
          diagnostics.push({
            ruleId: 'EO_TENSE_ADVERB',
            category: 'grammar',
            offset: baseOffset + next2.offset,
            length: next2.length,
            title: 'Pasinteco (-is) kun «hieraŭ»',
            message: `Post «${cur.text}» oni kutime uzas pasintecon (-is): «${fix}».`,
            replacements: [fix],
            matchedText: next2.text,
            source: 'local',
          });
        } else if (cur.lower === 'morgaŭ' && next2.lower.endsWith('is')) {
          const fix = next2.text.slice(0, -2) + 'os';
          diagnostics.push({
            ruleId: 'EO_TENSE_ADVERB',
            category: 'grammar',
            offset: baseOffset + next2.offset,
            length: next2.length,
            title: 'Futuro (-os) kun «morgaŭ»',
            message: `Post «${cur.text}» oni kutime uzas futuron (-os): «${fix}».`,
            replacements: [fix],
            matchedText: next2.text,
            source: 'local',
          });
        }
      }

      // 2ad. Inanimate passive participle ("libro estas leganta" -> "legata", "laboro estas faronta" -> "farota")
      if (
        /^(?:libro|letero|artikolo|teksto|laboro|projekto|mesaĝo|domo|tasko)$/.test(cur.lower) &&
        next &&
        COPULA_VERBS.has(next.lower) &&
        next2 &&
        isSimpleGap(segmentText, cur, next) &&
        isSimpleGap(segmentText, next, next2) &&
        /(?:anta|onta)$/.test(next2.lower) &&
        !params.ignoredRules.has('EO_PARTICIPLE_VOICE')
      ) {
        const fix = next2.text.replace(/([ao])nta$/i, '$1ta');
        diagnostics.push({
          ruleId: 'EO_PARTICIPLE_VOICE',
          category: 'grammar',
          offset: baseOffset + next2.offset,
          length: next2.length,
          title: 'Pasiva participo (-ata/-ota)',
          message: `«${cur.text}» ricevas la agon; uzu pasivan participon «${fix}».`,
          replacements: [fix],
          matchedText: next2.text,
          source: 'local',
        });
      }

      // 2ae. Context-gated confusable: "koni" + "ke" -> "scii"
      if (
        /^kon(?:as|is|os|us|i)$/.test(cur.lower) &&
        next &&
        next.lower === 'ke' &&
        isSimpleGap(segmentText, cur, next) &&
        !params.ignoredRules.has('EO_KONI_SCII')
      ) {
        const fix = matchCase(cur.text, 'sci' + cur.lower.slice(3));
        diagnostics.push({
          ruleId: 'EO_KONI_SCII',
          category: 'grammar',
          offset: baseOffset + cur.offset,
          length: cur.length,
          title: '«scii» anstataŭ «koni» antaŭ «ke»',
          message: `Antaŭ subfrazo «ke ...» oni uzas «${fix}» (scii fakton), ne «koni».`,
          replacements: [fix],
          matchedText: cur.text,
          source: 'local',
        });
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

  // 4. Capitalization checks (unless ignoreCase is enabled)
  if (!rules.ignoreCase && !params.ignoredRules.has('EO_CASE')) {
    for (const tok of tokens) {
      if (
        tok.isSentenceStart &&
        tok.text.length >= 2 &&
        tok.text[0] === tok.text[0].toLowerCase() &&
        tok.text[0] !== tok.text[0].toUpperCase()
      ) {
        const cap = tok.text[0].toUpperCase() + tok.text.slice(1);
        diagnostics.push({
          ruleId: 'EO_CASE',
          category: 'punctuation',
          offset: baseOffset + tok.offset,
          length: tok.length,
          title: 'Majusklo komence de frazo',
          message: `Komencu la frazon per majusklo: «${cap}».`,
          replacements: [cap],
          matchedText: tok.text,
          source: 'local',
        });
      }
    }
  }

  // 5. Punctuation & spacing hygiene (Violkolora — unless ignorePunctuation is enabled)
  if (!rules.ignorePunctuation && !params.ignoredRules.has('EO_PUNCTUATION')) {
    // Space before punctuation: "morgaŭ ?" or "pomojn ,"
    const spaceBeforePunctRe = /([a-zA-ZĉĝĥĵŝŭĈĜĤĴŜŬ0-9])([ \t]+)([.,!?;:])/g;
    let pm: RegExpExecArray | null;
    while ((pm = spaceBeforePunctRe.exec(segmentText)) !== null) {
      const fix = pm[1] + pm[3];
      diagnostics.push({
        ruleId: 'EO_PUNCTUATION',
        category: 'punctuation',
        offset: baseOffset + pm.index,
        length: pm[0].length,
        title: 'Spaco antaŭ interpunkcio',
        message: `Forigu la spacon antaŭ «${pm[3]}».`,
        replacements: [fix],
        matchedText: pm[0],
        source: 'local',
      });
    }

    // Missing question mark on "Ĉu ..." sentence ending with "."
    const cxuDotRe = /(?:^|[.!?]\s+)(Ĉu\b[^.!?]{2,140})\./g;
    while ((pm = cxuDotRe.exec(segmentText)) !== null) {
      const qOffset = pm.index + pm[0].length - 1;
      diagnostics.push({
        ruleId: 'EO_PUNCTUATION',
        category: 'punctuation',
        offset: baseOffset + qOffset,
        length: 1,
        title: 'Mankas demandosigno (?)',
        message: 'Demando komencita per «Ĉu» kutime finiĝas per demandosigno (?).',
        replacements: ['?'],
        matchedText: '.',
        source: 'local',
      });
    }
  }

  return diagnostics;
}
