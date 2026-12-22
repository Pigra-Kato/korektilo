import type { DetectedSegment, LanguageDetectionResult } from './types.js';
import { xSystemToUnicode } from './x-system.js';

/**
 * CLD-inspired Statistical Language Detector for Esperanto.
 *
 * Instead of brittle static per-sentence rules, this combines:
 *  1. Character n-gram log-likelihood weights (Esperanto vs English/European languages)
 *  2. Esperanto morphological ending density (-oj, -ajn, -as, -is, -os, -us, etc.)
 *  3. High-frequency function-word log-odds (Esperanto vs EN/ES/FR/DE/CA)
 *  4. Multi-level contextual scoring: paragraph/document score serves as a Bayesian
 *     prior for each sentence, so short Esperanto sentences ("Jes, bone!") inside an
 *     Esperanto paragraph are never falsely skipped, while English paragraphs or
 *     clearly English sentences in mixed text ARE silently skipped.
 */

// Strongly Esperanto-distinctive character n-grams (positive log-odds)
const EO_NGRAM_WEIGHTS: Record<string, number> = {
  // Unique Esperanto diacritics (very strong signal)
  'ĉ': 3.6, 'ĝ': 3.6, 'ĥ': 3.8, 'ĵ': 3.8, 'ŝ': 3.6, 'ŭ': 3.6,
  // Characteristic Esperanto bigrams/trigrams
  'aj ': 1.9, 'oj ': 2.1, 'jn ': 2.6, 'ajn': 2.6, 'ojn': 2.7,
  'as ': 1.1, 'is ': 0.8, 'os ': 1.1, 'us ': 1.0,
  'kaj': 2.4, 'est': 0.9, 'sta': 0.7, 'tas': 1.2,
  'iĝ': 3.0, 'igx': 2.5, 'aĵ': 3.0, 'ajx': 2.5,
  'ejo': 1.8, 'ulo': 1.6, 'ilo': 1.6, 'eco': 1.7, 'ebl': 1.9,
  'mal': 1.1, 'ekz': 2.2, 'kv ': 0.6, 'kva': 1.5, 'kvi': 1.5, 'kvo': 1.5,
  'ĉi': 3.2, 'ĝi': 3.2, 'ŝi': 3.2, 'ĉu': 3.4, 'ĉe': 3.0,
  'aŭ': 3.2, 'eŭ': 3.2, 'ank': 1.4, 'pri': 1.1, 'kun': 1.6,
  'sed': 1.3, 'por': 0.8, 'pli': 1.5, 'ple': 1.2, 'tre': 1.1,
  'tio': 1.3, 'tiu': 1.9, 'kio': 1.9, 'kiu': 2.1, 'kie': 1.7, 'kia': 1.9,
  'ĉio': 3.2, 'ĉiu': 3.2, 'nen': 1.2, 'jam': 1.3, 'nun': 1.5,
  'oni': 1.3, 'mia': 1.4, 'via': 1.3, 'lia': 1.5, 'nia': 1.5,
  'bon': 0.9, 'vol': 0.9, 'pov': 1.4, 'dev': 1.1, 'far': 1.0,
  'dir': 0.8, 'vid': 0.8, 'sci': 1.1, 'kom': 0.8, 'lin': 0.7,
};

// Strongly non-Esperanto character n-grams (English & major European languages; negative log-odds)
const NON_EO_NGRAM_WEIGHTS: Record<string, number> = {
  // Letters/sequences that do not exist in standard Esperanto orthography
  'q': -2.8, 'w': -2.8, 'y': -2.4,
  'th': -2.3, 'the': -3.2, 'wh': -2.4, 'sh': -2.2, 'ch': -1.9,
  'ck': -2.1, 'gh': -2.1, 'ph': -1.9, 'ng ': -2.2, 'ing': -2.5,
  'tion': -2.6, 'ght': -2.6, 'ould': -2.8, 'you': -2.6, 'and': -2.2,
  'for ': -1.5, 'with': -2.6, 'that': -2.6, 'this': -2.6, 'have': -2.5,
  'from': -2.4, 'they': -2.7, 'were': -2.4, 'what': -2.7, 'when': -2.6,
  'your': -2.6, 'will': -2.3, 'just': -2.0, 'like': -2.2, 'about': -2.5,
  "'t": -2.8, "'s": -2.2, "'m": -2.6, "'re": -2.8, "'ve": -2.8, "'ll": -2.8,
  // Non-EO diacritics (Spanish, French, German, Catalan, etc.)
  'ñ': -3.5, 'á': -2.5, 'é': -2.5, 'í': -2.5, 'ó': -2.5, 'ú': -2.5,
  'à': -2.5, 'è': -2.5, 'ì': -2.5, 'ò': -2.5, 'ù': -2.5,
  'ç': -3.0, 'ü': -3.0, 'ö': -3.0, 'ä': -3.0, 'ß': -3.8, '·': -2.5,
};

// High-frequency Esperanto function/core words
const EO_FUNCTION_WORDS = new Set([
  'la', 'kaj', 'de', 'en', 'al', 'estas', 'estis', 'estos', 'estus', 'estu', 'esti',
  'ne', 'ke', 'mi', 'vi', 'li', 'ŝi', 'ĝi', 'ni', 'ili', 'oni', 'si',
  'min', 'vin', 'lin', 'ŝin', 'ĝin', 'nin', 'ilin', 'sin',
  'mia', 'via', 'lia', 'ŝia', 'ĝia', 'nia', 'ilia', 'sia',
  'por', 'kun', 'sed', 'pri', 'el', 'sur', 'sub', 'per', 'pro', 'sen', 'ĉe', 'dum', 'post', 'antaŭ',
  'pli', 'plej', 'tre', 'jam', 'nun', 'ankaŭ', 'nur', 'eĉ', 'tamen', 'do', 'ĉar', 'se', 'ĉu', 'aŭ',
  'kio', 'kiu', 'kie', 'kiam', 'kiel', 'kial', 'kiom', 'kia', 'kies',
  'tio', 'tiu', 'tie', 'tiam', 'tiel', 'tial', 'tiom', 'tia', 'ties',
  'ĉio', 'ĉiu', 'ĉie', 'ĉiam', 'ĉiel', 'ĉial', 'ĉiom', 'ĉia', 'ĉies',
  'io', 'iu', 'ie', 'iam', 'iel', 'ial', 'iom', 'ia', 'ies',
  'nenio', 'neniu', 'nenie', 'neniam', 'neniel', 'nenial', 'neniom', 'nenia', 'nenies',
  'jes', 'dankon', 'saluton', 'bonvolu', 'pardonu', 'ĝis', 'hodiaŭ', 'hieraŭ', 'morgaŭ',
  'havas', 'havis', 'povas', 'povis', 'devas', 'devis', 'volas', 'volis', 'faras', 'faris',
  'diras', 'diris', 'scias', 'scii', 'vidas', 'vidis', 'iras', 'iris', 'venas', 'venis',
  'bone', 'bona', 'bonan', 'granda', 'malgranda', 'multe', 'multaj', 'kelkaj', 'ĉi',
]);

// High-frequency non-Esperanto function words (English + common ES/FR/DE/CA)
const NON_EO_FUNCTION_WORDS = new Set([
  // English
  'the', 'be', 'to', 'of', 'and', 'a', 'in', 'that', 'have', 'i', 'it', 'for', 'not', 'on',
  'with', 'he', 'as', 'you', 'at', 'this', 'but', 'his', 'by', 'from', 'they', 'we', 'say',
  'her', 'she', 'or', 'an', 'will', 'my', 'one', 'all', 'would', 'there', 'their', 'what',
  'so', 'up', 'out', 'if', 'about', 'who', 'get', 'which', 'go', 'me', 'when', 'make', 'can',
  'like', 'time', 'no', 'just', 'him', 'know', 'take', 'into', 'year', 'your', 'good', 'some',
  'could', 'them', 'see', 'other', 'than', 'then', 'now', 'look', 'only', 'come', 'its', 'over',
  'think', 'also', 'back', 'after', 'use', 'two', 'how', 'our', 'work', 'first', 'well', 'way',
  'even', 'new', 'want', 'because', 'any', 'these', 'give', 'day', 'most', 'us', 'is', 'are',
  'was', 'were', 'been', 'has', 'had', 'does', 'did', 'should', 'hello', 'thanks', 'thank',
  'please', 'sorry', 'yes', 'okay', 'ok', 'hi', 'hey', 'don\'t', 'doesn\'t', 'didn\'t', 'can\'t',
  'won\'t', 'isn\'t', 'aren\'t', 'wasn\'t', 'weren\'t', 'i\'m', 'you\'re', 'it\'s', 'that\'s',
  // Spanish / Catalan / French / German high-frequency markers
  'que', 'los', 'las', 'una', 'para', 'con', 'pero', 'como', 'más', 'muy', 'está', 'son',
  'les', 'des', 'une', 'dans', 'pour', 'pas', 'avec', 'mais', 'vous', 'nous', 'sont', 'être',
  'der', 'die', 'das', 'und', 'ist', 'nicht', 'ein', 'eine', 'ich', 'sie', 'wir', 'auch', 'mit',
  'els', 'amb', 'però', 'aquest', 'aquesta', 'això',
]);

// Regex to strip URLs, emails, and @handles before language scoring
const NOISE_RE = /(?:https?:\/\/\S+|www\.\S+|\S+@\S+\.\S+|@\w+)/gi;
const WORD_RE = /[a-zA-ZĉĝĥĵŝŭĈĜĤĴŜŬàáâäèéêëìíîïòóôöùúûüñçÀÁÂÄÈÉÊËÌÍÎÏÒÓÔÖÙÚÛÜÑÇ']+/g;
const EO_MORPH_ENDING_RE = /(?:ojn|ajn|oj|aj|on|an|as|is|os|us|en)$/i;

/**
 * Computes raw log-odds score (>0 favors Esperanto, <0 favors non-Esperanto)
 * along with word count so callers can gauge statistical strength.
 */
function scoreTextRaw(rawText: string, allowXSystem: boolean): { score: number; wordCount: number } {
  const cleaned = rawText.replace(NOISE_RE, ' ');
  const text = allowXSystem ? xSystemToUnicode(cleaned).unicode : cleaned;
  const lower = ` ${text.toLowerCase()} `;
  const words = lower.match(WORD_RE) ?? [];
  const wordCount = words.length;

  if (wordCount === 0) {
    return { score: 0, wordCount: 0 };
  }

  let total = 0;

  // 1. Word-level function words & morphological endings
  for (const w of words) {
    if (EO_FUNCTION_WORDS.has(w)) {
      total += 2.6;
    } else if (NON_EO_FUNCTION_WORDS.has(w)) {
      total -= 2.8;
    } else if (w.length >= 4 && EO_MORPH_ENDING_RE.test(w)) {
      // Gentle morphological bonus only if word has no non-EO letters (q, w, y, x)
      if (!/[qwyx]/.test(w)) {
        total += 0.95;
      }
    }
  }

  // 2. Character n-gram log-likelihood (1-grams for unique chars, 2/3/4-grams)
  let ngramSum = 0;
  for (let i = 0; i < lower.length; i++) {
    const c1 = lower[i];
    if (EO_NGRAM_WEIGHTS[c1] !== undefined) ngramSum += EO_NGRAM_WEIGHTS[c1];
    if (NON_EO_NGRAM_WEIGHTS[c1] !== undefined) ngramSum += NON_EO_NGRAM_WEIGHTS[c1];

    if (i + 2 <= lower.length) {
      const c2 = lower.slice(i, i + 2);
      if (EO_NGRAM_WEIGHTS[c2] !== undefined) ngramSum += EO_NGRAM_WEIGHTS[c2];
      if (NON_EO_NGRAM_WEIGHTS[c2] !== undefined) ngramSum += NON_EO_NGRAM_WEIGHTS[c2];
    }
    if (i + 3 <= lower.length) {
      const c3 = lower.slice(i, i + 3);
      if (EO_NGRAM_WEIGHTS[c3] !== undefined) ngramSum += EO_NGRAM_WEIGHTS[c3];
      if (NON_EO_NGRAM_WEIGHTS[c3] !== undefined) ngramSum += NON_EO_NGRAM_WEIGHTS[c3];
    }
    if (i + 4 <= lower.length) {
      const c4 = lower.slice(i, i + 4);
      if (NON_EO_NGRAM_WEIGHTS[c4] !== undefined) ngramSum += NON_EO_NGRAM_WEIGHTS[c4];
    }
  }

  // Normalize by word count so long and short segments sit on a comparable scale
  const normalized = (total + ngramSum * 0.45) / Math.max(1, wordCount);
  return { score: normalized, wordCount };
}

function sigmoid(x: number): number {
  return 1 / (1 + Math.exp(-x));
}

interface RawSpan {
  text: string;
  offset: number;
  length: number;
}

/** Splits text into paragraphs, and splits each paragraph into sentences while preserving exact offsets. */
function splitParagraphs(text: string): RawSpan[] {
  const result: RawSpan[] = [];
  const re = /[^\r\n]+/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    if (m[0].trim().length > 0) {
      result.push({ text: m[0], offset: m.index, length: m[0].length });
    }
  }
  return result;
}

function splitSentences(para: RawSpan): RawSpan[] {
  const result: RawSpan[] = [];
  // Split after sentence-ending punctuation followed by whitespace
  const re = /[^.!?…]+(?:[.!?…]+(?=\s|$)|$)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(para.text)) !== null) {
    if (m[0].trim().length > 0) {
      result.push({
        text: m[0],
        offset: para.offset + m.index,
        length: m[0].length,
      });
    }
  }
  return result.length > 0 ? result : [para];
}

/**
 * Detects Esperanto at document, paragraph, and sentence levels using a
 * Bayesian hierarchical prior so short/ambiguous sentences inherit their
 * paragraph's language unless they carry strong counter-evidence.
 */
export function detectEsperanto(text: string, allowXSystem = true): LanguageDetectionResult {
  const trimmed = text.trim();
  if (!trimmed) {
    return { isEsperanto: false, confidence: 0, score: 0, segments: [] };
  }

  const docStats = scoreTextRaw(text, allowXSystem);
  const paragraphs = splitParagraphs(text);
  const segments: DetectedSegment[] = [];

  for (const para of paragraphs) {
    const paraStats = scoreTextRaw(para.text, allowXSystem);
    // Paragraph prior blends paragraph evidence with gentle document context
    const paraScore = paraStats.score + docStats.score * 0.15;
    const sentences = splitSentences(para);

    for (const sent of sentences) {
      const sentStats = scoreTextRaw(sent.text, allowXSystem);
      // Weight paragraph prior stronger when the sentence is short (< 5 words)
      const priorWeight = sentStats.wordCount < 5 ? 0.55 : 0.25;
      const combinedScore =
        sentStats.wordCount === 0
          ? paraScore
          : sentStats.score * (1 - priorWeight) + paraScore * priorWeight;

      // Require clear positive evidence to mark as Esperanto (precision-first: never annoy English typists)
      const isEo =
        sentStats.wordCount <= 1
          ? combinedScore > 0.75
          : combinedScore > 0.35;

      segments.push({
        text: sent.text,
        offset: sent.offset,
        length: sent.length,
        isEsperanto: isEo,
        confidence: sigmoid(combinedScore * 1.4),
        score: combinedScore,
      });
    }
  }

  const anyEo = segments.some((s) => s.isEsperanto);
  return {
    isEsperanto: anyEo,
    confidence: sigmoid(docStats.score * 1.4),
    score: docStats.score,
    segments,
  };
}
