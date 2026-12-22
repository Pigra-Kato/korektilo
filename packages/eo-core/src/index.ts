import type { CheckOptions, CheckResult, Diagnostic, EngineSource } from './types.js';
import { detectEsperanto } from './lang-detect.js';
import { xSystemToUnicode, unicodeToXSystem, mapSpanToOriginal } from './x-system.js';
import { runLocalRules } from './grammar-rules.js';
import { runClauseParser } from './clause-parser.js';
import { checkWithLanguageTool, DEFAULT_LT_URL } from './lt-client.js';

export * from './types.js';
export * from './x-system.js';
export * from './lang-detect.js';
export * from './dictionary.js';
export * from './grammar-rules.js';
export * from './clause-parser.js';
export * from './typo-learner.js';
export * from './lt-client.js';

function deduplicateDiagnostics(items: Diagnostic[]): Diagnostic[] {
  const sorted = [...items].sort((a, b) => a.offset - b.offset || b.length - a.length);
  const kept: Diagnostic[] = [];
  let lastEnd = -1;

  for (const d of sorted) {
    if (d.offset >= lastEnd) {
      kept.push(d);
      lastEnd = d.offset + d.length;
    }
  }
  return kept;
}

/**
 * Checks Esperanto spelling and grammar.
 *
 * - Runs fast statistical language detection per paragraph/sentence in 'auto' mode,
 *   silently skipping non-Esperanto text.
 * - Supports optional x-system input (cx/gx/hx/jx/sx/ux) with exact offset mapping.
 * - Automatically upgrades to a local LanguageTool server (http://localhost:8010/v2/check)
 *   when running, and falls back instantly to the built-in JS engine otherwise.
 */
export async function checkText(text: string, options: CheckOptions = {}): Promise<CheckResult> {
  const t0 = performance.now();
  const mode = options.mode ?? 'auto';
  const xSystem = options.xSystem ?? true;
  const includeStyle = options.includeStyle ?? true;
  const rules = options.rules ?? {};
  const ltUrl = options.languageToolUrl === undefined ? DEFAULT_LT_URL : options.languageToolUrl;
  const ltTimeoutMs = options.languageToolTimeoutMs ?? 2000;

  const userDict = new Set<string>();
  if (options.userDictionary) {
    for (const w of options.userDictionary) {
      const clean = w.trim().toLowerCase();
      if (clean) userDict.add(clean);
    }
  }

  const ignoredRules = new Set<string>(options.ignoredRules ?? []);

  if (mode === 'off' || !text.trim()) {
    return {
      diagnostics: [],
      engine: 'local',
      language: { isEsperanto: false, confidence: 0, score: 0, segments: [] },
      skipped: true,
      elapsedMs: performance.now() - t0,
    };
  }

  const language = detectEsperanto(text, xSystem);
  const targetSegments =
    mode === 'on'
      ? [{ text, offset: 0, length: text.length, isEsperanto: true, confidence: 1, score: 1 }]
      : language.segments.filter((s) => s.isEsperanto);

  if (targetSegments.length === 0) {
    return {
      diagnostics: [],
      engine: 'local',
      language,
      skipped: true,
      elapsedMs: performance.now() - t0,
    };
  }

  const allDiagnostics: Diagnostic[] = [];
  let engineUsed: EngineSource = 'local';

  for (const seg of targetSegments) {
    const conv = xSystem ? xSystemToUnicode(seg.text) : null;
    const unicodeSeg = conv ? conv.unicode : seg.text;

    let segDiags: Diagnostic[] = [];
    let ltDiags: Diagnostic[] | null = null;
    if (ltUrl) {
      ltDiags = await checkWithLanguageTool(
        unicodeSeg,
        0,
        ltUrl,
        ltTimeoutMs,
        userDict,
        ignoredRules,
        includeStyle && !rules.ignoreWordChoice,
      );
      if (ltDiags !== null) {
        engineUsed = 'languagetool';
        // Apply user rule-category filters to full-engine results too
        segDiags = ltDiags.filter((d) => {
          const rid = d.ruleId.toUpperCase();
          if (rules.ignoreGrammar && d.category === 'grammar') return false;
          if (rules.ignoreCase && (rid.includes('UPPERCASE') || rid.includes('MAJUSKL') || rid.includes('CASE'))) return false;
          if (rules.ignorePunctuation && (rid.includes('COMMA') || rid.includes('KOMO') || rid.includes('PUNCT') || rid.includes('WHITESPACE'))) return false;
          if (rules.ignoreUnknownWithoutSuggestions && d.category === 'spelling' && d.replacements.length === 0) return false;
          if (rules.ignoreApostropheHyphen && (rid.includes('APOSTROF') || rid.includes('STREK') || rid.includes('HYPHEN'))) return false;
          if (rules.ignoreWordChoice && d.category === 'style') return false;
          return true;
        });
      }
    }

    // Always layer Korektilo's own Esperanto grammar, clause-parser & false-friend rules on top
    // (skipping local spelling if the full Hunspell engine already checked spelling)
    const localDiags = runLocalRules(unicodeSeg, 0, {
      includeStyle,
      rules,
      userDictionary: userDict,
      ignoredRules,
      typoProfile: options.typoProfile,
      skipSpelling: ltDiags !== null,
    });
    const clauseDiags = runClauseParser(unicodeSeg, 0, rules, ignoredRules, userDict);
    segDiags = [...segDiags, ...clauseDiags, ...localDiags];

    for (const d of segDiags) {
      if (conv && conv.hadXSystem) {
        const mapped = mapSpanToOriginal(d.offset, d.length, conv.toOriginalOffset);
        allDiagnostics.push({
          ...d,
          offset: seg.offset + mapped.offset,
          length: mapped.length,
          matchedText: text.slice(seg.offset + mapped.offset, seg.offset + mapped.offset + mapped.length),
          replacements:
            d.ruleId === 'EO_AU_EU_BREVE'
              ? d.replacements
              : d.replacements.map((r) => unicodeToXSystem(r)),
        });
      } else {
        allDiagnostics.push({
          ...d,
          offset: seg.offset + d.offset,
          matchedText: text.slice(seg.offset + d.offset, seg.offset + d.offset + d.length),
        });
      }
    }
  }

  return {
    diagnostics: deduplicateDiagnostics(allDiagnostics),
    engine: engineUsed,
    language,
    skipped: false,
    elapsedMs: performance.now() - t0,
  };
}
