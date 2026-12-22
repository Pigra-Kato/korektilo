import { sendBgMessage, type BgRequest, type CheckMode, type ExtensionSettings, type RulePreferences } from '../shared.js';

function send<T>(msg: BgRequest): Promise<T | null> {
  return sendBgMessage<T>(msg);
}

const modeButtons = Array.from(document.querySelectorAll<HTMLButtonElement>('.seg-btn'));
const toggleX = document.getElementById('toggle-x') as HTMLInputElement;
const btnGear = document.getElementById('btn-gear') as HTMLButtonElement;
const viewMain = document.getElementById('view-main') as HTMLDivElement;
const viewSettings = document.getElementById('view-settings') as HTMLDivElement;

const optContrast = document.getElementById('opt-contrast') as HTMLInputElement;
const optIgnUnknown = document.getElementById('opt-ign-unknown') as HTMLInputElement;
const optIgnCompounds = document.getElementById('opt-ign-compounds') as HTMLInputElement;
const optIgnCase = document.getElementById('opt-ign-case') as HTMLInputElement;
const optIgnGrammar = document.getElementById('opt-ign-grammar') as HTMLInputElement;
const optIgnPunct = document.getElementById('opt-ign-punct') as HTMLInputElement;
const optIgnApos = document.getElementById('opt-ign-apos') as HTMLInputElement;
const optIgnWordChoice = document.getElementById('opt-ign-wordchoice') as HTMLInputElement;
const dictInput = document.getElementById('dict-input') as HTMLInputElement;
const dictAddBtn = document.getElementById('dict-add-btn') as HTMLButtonElement;
const dictTags = document.getElementById('dict-tags') as HTMLDivElement;

let currentSettings: ExtensionSettings | null = null;
let showingSettings = false;

function renderDictionary(words: string[]): void {
  dictTags.textContent = '';
  if (words.length === 0) {
    const empty = document.createElement('span');
    empty.style.fontSize = '11.5px';
    empty.style.color = '#7a8680';
    empty.textContent = 'Neniu propra vorto ankoraŭ.';
    dictTags.appendChild(empty);
    return;
  }
  for (const w of words) {
    const tag = document.createElement('span');
    tag.className = 'dict-tag';
    tag.append(document.createTextNode(w));
    const del = document.createElement('button');
    del.type = 'button';
    del.textContent = '×';
    del.title = 'Forigi';
    del.addEventListener('click', async () => {
      const res = await send<{ ok: boolean; settings: ExtensionSettings }>({ type: 'REMOVE_WORD', word: w });
      if (res?.ok) renderSettings(res.settings);
    });
    tag.appendChild(del);
    dictTags.appendChild(tag);
  }
}

function renderSettings(settings: ExtensionSettings): void {
  currentSettings = settings;
  for (const btn of modeButtons) {
    btn.classList.toggle('active', btn.dataset.mode === settings.mode);
  }
  toggleX.checked = settings.xSystem;
  optContrast.checked = Boolean(settings.highContrast);
  optIgnUnknown.checked = Boolean(settings.rules?.ignoreUnknownWithoutSuggestions);
  optIgnCompounds.checked = Boolean(settings.rules?.ignoreCompoundsAndNames);
  optIgnCase.checked = Boolean(settings.rules?.ignoreCase);
  optIgnGrammar.checked = Boolean(settings.rules?.ignoreGrammar);
  optIgnPunct.checked = Boolean(settings.rules?.ignorePunctuation);
  optIgnApos.checked = Boolean(settings.rules?.ignoreApostropheHyphen);
  optIgnWordChoice.checked = Boolean(settings.rules?.ignoreWordChoice);
  renderDictionary(settings.userDictionary ?? []);
}

async function updateRule(patch: Partial<RulePreferences>): Promise<void> {
  const res = await send<{ ok: boolean; settings: ExtensionSettings }>({
    type: 'UPDATE_SETTINGS',
    patch: { rules: { ...(currentSettings?.rules ?? {}), ...patch } },
  });
  if (res?.ok) renderSettings(res.settings);
}

btnGear.addEventListener('click', () => {
  showingSettings = !showingSettings;
  btnGear.classList.toggle('active', showingSettings);
  viewMain.classList.toggle('hidden', showingSettings);
  viewSettings.classList.toggle('hidden', !showingSettings);
});

for (const btn of modeButtons) {
  btn.addEventListener('click', async () => {
    const mode = btn.dataset.mode as CheckMode;
    const res = await send<{ ok: boolean; settings: ExtensionSettings }>({
      type: 'UPDATE_SETTINGS',
      patch: { mode },
    });
    if (res?.ok) renderSettings(res.settings);
  });
}

toggleX.addEventListener('change', async () => {
  const res = await send<{ ok: boolean; settings: ExtensionSettings }>({
    type: 'UPDATE_SETTINGS',
    patch: { xSystem: toggleX.checked },
  });
  if (res?.ok) renderSettings(res.settings);
});

optContrast.addEventListener('change', async () => {
  const res = await send<{ ok: boolean; settings: ExtensionSettings }>({
    type: 'UPDATE_SETTINGS',
    patch: { highContrast: optContrast.checked },
  });
  if (res?.ok) renderSettings(res.settings);
});

optIgnUnknown.addEventListener('change', () => void updateRule({ ignoreUnknownWithoutSuggestions: optIgnUnknown.checked }));
optIgnCompounds.addEventListener('change', () => void updateRule({ ignoreCompoundsAndNames: optIgnCompounds.checked }));
optIgnCase.addEventListener('change', () => void updateRule({ ignoreCase: optIgnCase.checked }));
optIgnGrammar.addEventListener('change', () => void updateRule({ ignoreGrammar: optIgnGrammar.checked }));
optIgnPunct.addEventListener('change', () => void updateRule({ ignorePunctuation: optIgnPunct.checked }));
optIgnApos.addEventListener('change', () => void updateRule({ ignoreApostropheHyphen: optIgnApos.checked }));
optIgnWordChoice.addEventListener('change', () => void updateRule({ ignoreWordChoice: optIgnWordChoice.checked }));

async function addWord(): Promise<void> {
  const word = dictInput.value.trim();
  if (!word) return;
  const res = await send<{ ok: boolean; settings: ExtensionSettings }>({ type: 'ADD_WORD', word });
  if (res?.ok) {
    dictInput.value = '';
    renderSettings(res.settings);
  }
}

dictAddBtn.addEventListener('click', () => void addWord());
dictInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') void addWord();
});

async function init(): Promise<void> {
  const settingsRes = await send<{ ok: boolean; settings: ExtensionSettings }>({ type: 'GET_SETTINGS' });
  if (settingsRes?.ok) {
    renderSettings(settingsRes.settings);
  }
}

void init();
