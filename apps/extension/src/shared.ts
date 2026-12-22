import type { CheckMode, CheckResult, Diagnostic, RulePreferences } from '@korektilo/eo-core';

export interface ExtensionSettings {
  mode: CheckMode;
  xSystem: boolean;
  highContrast: boolean;
  rules: RulePreferences;
  userDictionary: string[];
  ignoredRules: string[];
}

export const DEFAULT_SETTINGS: ExtensionSettings = {
  mode: 'auto',
  xSystem: true,
  highContrast: false,
  rules: {},
  userDictionary: [],
  ignoredRules: [],
};

export type BgRequest =
  | { type: 'CHECK_TEXT'; text: string }
  | { type: 'GET_STATUS' }
  | { type: 'GET_SETTINGS' }
  | { type: 'UPDATE_SETTINGS'; patch: Partial<ExtensionSettings> }
  | { type: 'ADD_WORD'; word: string }
  | { type: 'REMOVE_WORD'; word: string }
  | { type: 'IGNORE_RULE'; ruleId: string };

export type BgResponse =
  | { ok: true; result: CheckResult }
  | { ok: true; ltConnected: boolean }
  | { ok: true; settings: ExtensionSettings }
  | { ok: false; error: string };

export type { CheckMode, CheckResult, Diagnostic, RulePreferences };

export interface WebExtApi {
  storage: {
    local: {
      get(key: string, cb: (data: Record<string, unknown>) => void): void;
      set(items: Record<string, unknown>, cb?: () => void): void;
    };
    onChanged?: {
      addListener(cb: () => void): void;
    };
  };
  runtime: {
    lastError?: { message?: string };
    sendMessage(message: unknown, cb: (response: unknown) => void): void;
    onMessage: {
      addListener(
        cb: (
          message: BgRequest,
          sender: unknown,
          sendResponse: (response: unknown) => void,
        ) => boolean | void,
      ): void;
    };
  };
}

/** Minimal cross-browser WebExtension API accessor (Chrome + Firefox MV3). */
export function getExtApi(): WebExtApi {
  const g = globalThis as unknown as { browser?: WebExtApi; chrome?: WebExtApi };
  return (g.browser ?? g.chrome)!;
}
