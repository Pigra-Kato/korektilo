export type DiagnosticCategory = 'spelling' | 'grammar' | 'style';

export type CheckMode = 'auto' | 'on' | 'off';

export type EngineSource = 'local' | 'languagetool';

export interface Diagnostic {
  /** Stable identifier for the rule (e.g. "EO_SPELL", "EO_PREP_ACCUSATIVE", or LanguageTool rule ID) */
  ruleId: string;
  category: DiagnosticCategory;
  /** Character offset in the caller's original text (UTF-16 index) */
  offset: number;
  /** Character length in the caller's original text */
  length: number;
  /** Short title shown in the popover header */
  title: string;
  /** Concise 1-sentence pedagogical explanation (Esperanto) */
  message: string;
  /** Optional English gloss or deeper grammar tip */
  detail?: string;
  /** Ranked replacement suggestions (best first) */
  replacements: string[];
  /** Original matched substring */
  matchedText: string;
  /** Which engine produced this diagnostic */
  source: EngineSource;
}

export interface DetectedSegment {
  text: string;
  offset: number;
  length: number;
  isEsperanto: boolean;
  confidence: number;
  score: number;
}

export interface LanguageDetectionResult {
  isEsperanto: boolean;
  confidence: number;
  score: number;
  segments: DetectedSegment[];
}

export interface CheckOptions {
  /** 'auto' skips non-Esperanto text; 'on' forces Esperanto checking; 'off' returns empty */
  mode?: CheckMode;
  /** Support x-system input (cx/gx/hx/jx/sx/ux) */
  xSystem?: boolean;
  /** Include optional style / false-friend hints */
  includeStyle?: boolean;
  /** User-added custom words (case-insensitive) */
  userDictionary?: Iterable<string>;
  /** Rule IDs the user chose to ignore */
  ignoredRules?: Iterable<string>;
  /** Optional LanguageTool endpoint (default: http://localhost:8010/v2/check). Pass null to stay strictly local. */
  languageToolUrl?: string | null;
  /** Timeout in ms when contacting local LanguageTool server */
  languageToolTimeoutMs?: number;
}

export interface CheckResult {
  diagnostics: Diagnostic[];
  engine: EngineSource;
  language: LanguageDetectionResult;
  skipped: boolean;
  elapsedMs: number;
}
