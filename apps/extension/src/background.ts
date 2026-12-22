import { checkText } from '@korektilo/eo-core';
import {
  DEFAULT_SETTINGS,
  getExtApi,
  type BgRequest,
  type ExtensionSettings,
} from './shared.js';

const api = getExtApi();
const STORAGE_KEY = 'korektilo_settings_v1';

async function loadSettings(): Promise<ExtensionSettings> {
  return new Promise((resolve) => {
    try {
      api.storage.local.get(STORAGE_KEY, (data) => {
        const stored = (data?.[STORAGE_KEY] ?? {}) as Partial<ExtensionSettings>;
        resolve({
          ...DEFAULT_SETTINGS,
          ...stored,
          rules: { ...(stored.rules ?? {}) },
          userDictionary: Array.isArray(stored.userDictionary) ? stored.userDictionary : [],
          ignoredRules: Array.isArray(stored.ignoredRules) ? stored.ignoredRules : [],
        });
      });
    } catch {
      resolve({ ...DEFAULT_SETTINGS });
    }
  });
}

async function saveSettings(settings: ExtensionSettings): Promise<void> {
  return new Promise((resolve) => {
    try {
      api.storage.local.set({ [STORAGE_KEY]: settings }, () => resolve());
    } catch {
      resolve();
    }
  });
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
    await saveSettings(updated);
    return { ok: true, settings: updated };
  }

  if (msg.type === 'ADD_WORD') {
    const current = await loadSettings();
    const clean = msg.word.trim().toLowerCase();
    if (clean && !current.userDictionary.includes(clean)) {
      current.userDictionary = [...current.userDictionary, clean];
      await saveSettings(current);
    }
    return { ok: true, settings: current };
  }

  if (msg.type === 'REMOVE_WORD') {
    const current = await loadSettings();
    const clean = msg.word.trim().toLowerCase();
    current.userDictionary = current.userDictionary.filter((w) => w !== clean);
    await saveSettings(current);
    return { ok: true, settings: current };
  }

  if (msg.type === 'IGNORE_RULE') {
    const current = await loadSettings();
    if (msg.ruleId && !current.ignoredRules.includes(msg.ruleId)) {
      current.ignoredRules = [...current.ignoredRules, msg.ruleId];
      await saveSettings(current);
    }
    return { ok: true, settings: current };
  }

  if (msg.type === 'GET_STATUS') {
    return { ok: true, ltConnected: true };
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
      languageToolUrl: null,
    });
    return { ok: true, result };
  }

  return { ok: false, error: 'Unknown message type' };
}

api.runtime.onMessage.addListener((msg: BgRequest, _sender, sendResponse) => {
  handleMessage(msg)
    .then((res) => sendResponse(res))
    .catch((err) => sendResponse({ ok: false, error: String(err) }));
  return true; // keep async message channel open
});
