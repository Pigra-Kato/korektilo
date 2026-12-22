import type { Diagnostic, DiagnosticCategory } from './types.js';
import { MODERN_REVO_ROOTS } from './dictionary.js';

export const DEFAULT_LT_URL = 'http://127.0.0.1:8010/v2/check';

interface LtMatch {
  message: string;
  shortMessage?: string;
  offset: number;
  length: number;
  replacements?: Array<{ value: string }>;
  rule?: {
    id?: string;
    description?: string;
    issueType?: string;
    category?: { id?: string; name?: string };
  };
}

interface LtResponse {
  matches?: LtMatch[];
}

// Lightweight reachability cache so offline checks stay < 1 ms without waiting for timeouts
interface ProbeCache {
  url: string;
  available: boolean;
  checkedAt: number;
}

const PROBE_TTL_OK_MS = 15_000;
const PROBE_TTL_FAIL_MS = 8_000;
let lastProbe: ProbeCache | null = null;

function mapCategory(match: LtMatch): DiagnosticCategory {
  const issue = match.rule?.issueType?.toLowerCase() ?? '';
  const cat = match.rule?.category?.id?.toLowerCase() ?? '';
  if (issue === 'misspelling' || cat.includes('typo') || cat.includes('spell')) {
    return 'spelling';
  }
  if (issue === 'style' || issue === 'typographical' || cat.includes('style')) {
    return 'style';
  }
  return 'grammar';
}

export function resetLanguageToolProbeCache(): void {
  lastProbe = null;
}

export async function isLanguageToolAvailable(
  url = DEFAULT_LT_URL,
  timeoutMs = 700,
): Promise<boolean> {
  const now = Date.now();
  if (lastProbe && lastProbe.url === url) {
    const ttl = lastProbe.available ? PROBE_TTL_OK_MS : PROBE_TTL_FAIL_MS;
    if (now - lastProbe.checkedAt < ttl) {
      return lastProbe.available;
    }
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    // LanguageTool /v2/languages is a fast GET endpoint
    const healthUrl = url.replace(/\/v2\/check\/?$/, '/v2/languages');
    const res = await fetch(healthUrl, { method: 'GET', signal: controller.signal });
    const ok = res.ok;
    lastProbe = { url, available: ok, checkedAt: Date.now() };
    return ok;
  } catch {
    lastProbe = { url, available: false, checkedAt: Date.now() };
    return false;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Calls the local LanguageTool HTTP server for Esperanto (`language=eo`).
 * Returns `null` if the server is unavailable or times out so the caller can
 * seamlessly fall back to Korektilo's built-in local engine.
 */
export async function checkWithLanguageTool(
  text: string,
  baseOffset: number,
  url = DEFAULT_LT_URL,
  timeoutMs = 2500,
  userDictionary?: Set<string>,
  ignoredRules?: Set<string>,
  includeStyle = true,
): Promise<Diagnostic[] | null> {
  const available = await isLanguageToolAvailable(url, Math.min(timeoutMs, 600));
  if (!available) return null;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const body = new URLSearchParams({
      text,
      language: 'eo',
    });

    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
        Accept: 'application/json',
      },
      body: body.toString(),
      signal: controller.signal,
    });

    if (!res.ok) {
      lastProbe = { url, available: false, checkedAt: Date.now() };
      return null;
    }

    const data = (await res.json()) as LtResponse;
    const matches = data.matches ?? [];
    const diagnostics: Diagnostic[] = [];

    for (const m of matches) {
      const ruleId = m.rule?.id ?? 'LT_UNKNOWN';
      if (ignoredRules?.has(ruleId)) continue;

      const category = mapCategory(m);
      if (category === 'style' && !includeStyle) continue;

      const matchedText = text.slice(m.offset, m.offset + m.length);

      // Filter out nonsensical LT rules that suggest turning a transitive verb into -iĝ-
      // (e.g. "Mi uzas la akuzativo" -> "uziĝas") when a nominative noun phrase follows;
      // Korektilo's Stage 2 clause parser fixes the actual missing -n on the noun ("akuzativon").
      const lowerMsg = (m.message || '').toLowerCase();
      if (
        (ruleId.includes('VTR_SEN_AKUZ') ||
          ruleId.includes('AKUZ') ||
          lowerMsg.includes('kun akuzativo') ||
          lowerMsg.includes('postulas akuzativon')) &&
        /(?:as|is|os|us|i)$/i.test(matchedText)
      ) {
        continue;
      }

      if (category === 'spelling') {
        const lowerMatch = matchedText.toLowerCase();
        if (userDictionary?.has(lowerMatch)) continue;
        // Accept modern Esperanto / ReVo words even if older Hunspell flags them (e.g. "apo", "retejo", "podkasto")
        const stripped = lowerMatch.replace(/(?:ojn|ajn|oj|aj|on|an|as|is|os|us|o|a|e|i|u)$/, '');
        if (MODERN_REVO_ROOTS.has(stripped) || MODERN_REVO_ROOTS.has(lowerMatch)) {
          continue;
        }
      }

      let replacements = (m.replacements ?? []).slice(0, 5).map((r) => r.value);
      // Enrich missing-accusative rules with a 1-click -n suggestion when none is supplied
      if (
        replacements.length === 0 &&
        (ruleId.includes('NAK') || ruleId.includes('AKUZ'))
      ) {
        if (/(?:o|oj|a|aj)$/i.test(matchedText)) {
          replacements = [matchedText + 'n'];
        } else if (/(?:as|is|os|us|i)$/i.test(matchedText)) {
          // Skip redundant verb-only NAK_VTR_NAK highlight when our clause parser flags the actual noun with a 1-click -n fix
          continue;
        }
      }

      diagnostics.push({
        ruleId,
        category,
        offset: baseOffset + m.offset,
        length: m.length,
        title: m.shortMessage || m.rule?.category?.name || (category === 'spelling' ? 'Ortografio' : 'Gramatiko'),
        message: m.message,
        detail: m.rule?.description && m.rule.description !== m.message ? m.rule.description : undefined,
        replacements,
        matchedText,
        source: 'languagetool',
      });
    }

    return diagnostics;
  } catch {
    lastProbe = { url, available: false, checkedAt: Date.now() };
    return null;
  } finally {
    clearTimeout(timer);
  }
}
