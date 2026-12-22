import { checkText, normalizeTypoProfile, recordUserCorrection } from '@korektilo/eo-core';
import {
  DEFAULT_SETTINGS,
  getExtApi,
  storageGet,
  storageSet,
  type BgRequest,
  type ExtensionSettings,
} from './shared.js';

const api = getExtApi();
const STORAGE_KEY = 'korektilo_settings_v1';

async function loadSettings(): Promise<ExtensionSettings> {
  const data = await storageGet(STORAGE_KEY);
  const stored = (data?.[STORAGE_KEY] ?? {}) as Partial<ExtensionSettings>;
  return {
    ...DEFAULT_SETTINGS,
    ...stored,
    rules: { ...(stored.rules ?? {}) },
    userDictionary: Array.isArray(stored.userDictionary) ? stored.userDictionary : [],
    ignoredRules: Array.isArray(stored.ignoredRules) ? stored.ignoredRules : [],
    typoProfile: normalizeTypoProfile(stored.typoProfile),
  };
}

async function handleMessage(msg: BgRequest): Promise<unknown> {
  if (msg.type === 'GET_SETTINGS') {
    const settings = await loadSettings();
    return { ok: true, settings };
  }

  if (msg.type === 'UPDATE_SETTINGS') {
    const current = await loadSettings();
    const updated: ExtensionSettings = {
      ...current,
      ...msg.patch,
      rules: msg.patch.rules ? { ...current.rules, ...msg.patch.rules } : current.rules,
    };
    await storageSet({ [STORAGE_KEY]: updated });
    return { ok: true, settings: updated };
  }

  if (msg.type === 'ADD_WORD') {
    const current = await loadSettings();
    const clean = msg.word.trim().toLowerCase();
    if (clean && !current.userDictionary.includes(clean)) {
      current.userDictionary = [...current.userDictionary, clean];
      await storageSet({ [STORAGE_KEY]: current });
    }
    return { ok: true, settings: current };
  }

  if (msg.type === 'REMOVE_WORD') {
    const current = await loadSettings();
    const clean = msg.word.trim().toLowerCase();
    current.userDictionary = current.userDictionary.filter((w) => w !== clean);
    await storageSet({ [STORAGE_KEY]: current });
    return { ok: true, settings: current };
  }

  if (msg.type === 'IGNORE_RULE') {
    const current = await loadSettings();
    if (msg.ruleId && !current.ignoredRules.includes(msg.ruleId)) {
      current.ignoredRules = [...current.ignoredRules, msg.ruleId];
      await storageSet({ [STORAGE_KEY]: current });
    }
    return { ok: true, settings: current };
  }

  if (msg.type === 'LEARN_TYPO') {
    const current = await loadSettings();
    const updatedProfile = recordUserCorrection(normalizeTypoProfile(current.typoProfile), msg.wrong, msg.right);
    const updated: ExtensionSettings = { ...current, typoProfile: updatedProfile };
    await storageSet({ [STORAGE_KEY]: updated });
    return { ok: true, settings: updated };
  }

  if (msg.type === 'CHECK_TEXT') {
    const settings = await loadSettings();
    const result = await checkText(msg.text, {
      mode: settings.mode,
      xSystem: settings.xSystem,
      includeStyle: true,
      rules: settings.rules,
      userDictionary: settings.userDictionary,
      ignoredRules: settings.ignoredRules,
      typoProfile: settings.typoProfile,
      languageToolUrl: null,
    });
    return { ok: true, result };
  }

  return { ok: false, error: 'Unknown message type' };
}

api.runtime?.onMessage?.addListener((msg: BgRequest, _sender, sendResponse) => {
  handleMessage(msg)
    .then((res) => sendResponse(res))
    .catch((err) => sendResponse({ ok: false, error: String(err) }));
  return true;
});
