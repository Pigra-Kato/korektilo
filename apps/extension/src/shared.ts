import type { CheckMode, CheckResult, Diagnostic, RulePreferences, UserTypoProfile } from '@korektilo/eo-core';

export interface ExtensionSettings {
  mode: CheckMode;
  xSystem: boolean;
  highContrast: boolean;
  rules: RulePreferences;
  userDictionary: string[];
  ignoredRules: string[];
  typoProfile?: UserTypoProfile;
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
  | { type: 'GET_SETTINGS' }
  | { type: 'UPDATE_SETTINGS'; patch: Partial<ExtensionSettings> }
  | { type: 'ADD_WORD'; word: string }
  | { type: 'REMOVE_WORD'; word: string }
  | { type: 'IGNORE_RULE'; ruleId: string }
  | { type: 'LEARN_TYPO'; wrong: string; right: string };

export type BgResponse =
  | { ok: true; result: CheckResult }
  | { ok: true; settings: ExtensionSettings }
  | { ok: false; error: string };

export type { CheckMode, CheckResult, Diagnostic, RulePreferences };

interface RawExtApi {
  storage?: {
    local?: {
      get(key: string, cb?: (data: Record<string, unknown>) => void): Promise<Record<string, unknown>> | void;
      set(items: Record<string, unknown>, cb?: () => void): Promise<void> | void;
    };
    onChanged?: {
      addListener(cb: () => void): void;
    };
  };
  runtime?: {
    lastError?: { message?: string };
    sendMessage(message: unknown, cb?: (response: unknown) => void): Promise<unknown> | void;
    onMessage?: {
      addListener(
        cb: (
          message: BgRequest,
          sender: unknown,
          sendResponse: (response: unknown) => void,
        ) => boolean | Promise<unknown> | void,
      ): void;
    };
  };
}

/**
 * Always prefer `chrome` when available (supported in both Chrome and Firefox with callbacks),
 * and also handle Promise-returning `browser.*` seamlessly.
 */
export function getExtApi(): RawExtApi {
  const g = globalThis as unknown as { chrome?: RawExtApi; browser?: RawExtApi };
  return g.chrome ?? g.browser ?? {};
}

export async function storageGet(key: string): Promise<Record<string, unknown>> {
  const api = getExtApi();
  const local = api.storage?.local;
  if (!local) return {};

  return new Promise((resolve) => {
    try {
      let settled = false;
      const done = (val: Record<string, unknown> | undefined) => {
        if (settled) return;
        settled = true;
        resolve(val ?? {});
      };
      const maybePromise = local.get(key, (data) => done(data));
      if (maybePromise && typeof (maybePromise as Promise<Record<string, unknown>>).then === 'function') {
        (maybePromise as Promise<Record<string, unknown>>).then(done, () => done({}));
      }
    } catch {
      resolve({});
    }
  });
}

export async function storageSet(items: Record<string, unknown>): Promise<void> {
  const api = getExtApi();
  const local = api.storage?.local;
  if (!local) return;

  return new Promise((resolve) => {
    try {
      let settled = false;
      const done = () => {
        if (settled) return;
        settled = true;
        resolve();
      };
      const maybePromise = local.set(items, () => done());
      if (maybePromise && typeof (maybePromise as Promise<void>).then === 'function') {
        (maybePromise as Promise<void>).then(done, done);
      }
    } catch {
      resolve();
    }
  });
}

export async function sendBgMessage<T>(msg: BgRequest): Promise<T | null> {
  const api = getExtApi();
  const rt = api.runtime;
  if (!rt?.sendMessage) return null;

  return new Promise((resolve) => {
    try {
      let settled = false;
      const done = (val: unknown) => {
        if (settled) return;
        settled = true;
        resolve((val as T) ?? null);
      };
      const maybePromise = rt.sendMessage(msg, (res) => {
        if (rt.lastError) {
          done(null);
          return;
        }
        done(res);
      });
      if (maybePromise && typeof (maybePromise as Promise<unknown>).then === 'function') {
        (maybePromise as Promise<unknown>).then(done, () => done(null));
      }
    } catch {
      resolve(null);
    }
  });
}
