import type { CheckMode, CheckResult, Diagnostic, RulePreferences } from '@korektilo/eo-core';

interface DesktopSettings {
  mode: CheckMode;
  xSystem: boolean;
  autoStart: boolean;
  highContrast: boolean;
  rules: RulePreferences;
  userDictionary: string[];
  ignoredRules: string[];
}

interface LtStatus {
  running: boolean;
  bundled: boolean;
  port: number;
}

interface KorektiloBridge {
  getSettings(): Promise<DesktopSettings>;
  updateSettings(patch: Partial<DesktopSettings>): Promise<DesktopSettings>;
  addWord(word: string): Promise<DesktopSettings>;
  removeWord(word: string): Promise<DesktopSettings>;
  ignoreRule(ruleId: string): Promise<DesktopSettings>;
  getStatus(): Promise<LtStatus>;
  check(text: string): Promise<CheckResult>;
  copy(text: string): Promise<boolean>;
  openExternal(url: string): Promise<void>;
  onStatusChanged(cb: (status: LtStatus) => void): void;
  onSettingsChanged(cb: (settings: DesktopSettings) => void): void;
}

const bridge = (window as unknown as { korektilo: KorektiloBridge }).korektilo;

const editor = document.getElementById('editor') as HTMLTextAreaElement;
const wordCounter = document.getElementById('word-counter') as HTMLSpanElement;
const diagCount = document.getElementById('diag-count') as HTMLSpanElement;
const diagList = document.getElementById('diag-list') as HTMLDivElement;
const btnMode = document.getElementById('btn-mode') as HTMLButtonElement;
const btnX = document.getElementById('btn-x') as HTMLButtonElement;
const btnSettings = document.getElementById('btn-settings') as HTMLButtonElement;
const btnCopy = document.getElementById('btn-copy') as HTMLButtonElement;
const copySvg = document.getElementById('copy-svg') as unknown as SVGElement;
const checkSvg = document.getElementById('check-svg') as unknown as SVGElement;
const btnCoffee = document.getElementById('btn-coffee') as HTMLButtonElement;
const statusPill = document.getElementById('status-pill') as HTMLDivElement;
const statusLabel = document.getElementById('status-label') as HTMLSpanElement;

// Settings modal elements
const settingsBackdrop = document.getElementById('settings-backdrop') as HTMLDivElement;
const btnSettingsClose = document.getElementById('btn-settings-close') as HTMLButtonElement;
const optAutoStart = document.getElementById('opt-autostart') as HTMLInputElement;
const optContrast = document.getElementById('opt-contrast') as HTMLInputElement;
const optIgnUnknown = document.getElementById('opt-ign-unknown') as HTMLInputElement;
const optIgnCase = document.getElementById('opt-ign-case') as HTMLInputElement;
const optIgnGrammar = document.getElementById('opt-ign-grammar') as HTMLInputElement;
const optIgnPunct = document.getElementById('opt-ign-punct') as HTMLInputElement;
const optIgnApos = document.getElementById('opt-ign-apos') as HTMLInputElement;
const optIgnWordChoice = document.getElementById('opt-ign-wordchoice') as HTMLInputElement;
const dictInput = document.getElementById('dict-input') as HTMLInputElement;
const dictAddBtn = document.getElementById('dict-add-btn') as HTMLButtonElement;
const dictTags = document.getElementById('dict-tags') as HTMLDivElement;

let settings: DesktopSettings = {
  mode: 'auto',
  xSystem: true,
  autoStart: true,
  highContrast: false,
  rules: {},
  userDictionary: [],
  ignoredRules: [],
};
let ltStatus: LtStatus = { running: false, bundled: false, port: 8010 };
let timer: ReturnType<typeof setTimeout> | null = null;
let reqSeq = 0;
let copyResetTimer: ReturnType<typeof setTimeout> | null = null;

function updateWordCounter(): void {
  const words = editor.value.trim() ? editor.value.trim().split(/\s+/).length : 0;
  wordCounter.textContent = `${words} ${words === 1 ? 'vorto' : 'vortoj'}`;
}

function renderDictionary(): void {
  dictTags.textContent = '';
  if (settings.userDictionary.length === 0) {
    const note = document.createElement('span');
    note.style.fontSize = '12px';
    note.style.color = '#7a8680';
    note.textContent = 'Neniu propra vorto ankoraŭ.';
    dictTags.appendChild(note);
    return;
  }
  for (const w of settings.userDictionary) {
    const tag = document.createElement('span');
    tag.className = 'dict-tag';
    tag.append(document.createTextNode(w));
    const del = document.createElement('button');
    del.type = 'button';
    del.textContent = '×';
    del.title = 'Forigi';
    del.addEventListener('click', async () => {
      settings = await bridge.removeWord(w);
      renderDictionary();
      scheduleCheck(40);
    });
    tag.appendChild(del);
    dictTags.appendChild(tag);
  }
}

function renderSettings(): void {
  btnMode.textContent =
    settings.mode === 'auto'
      ? 'Reĝimo: Aŭtomata'
      : settings.mode === 'on'
        ? 'Reĝimo: Ĉiam'
        : 'Reĝimo: Malŝaltita';
  btnMode.classList.remove('active', 'mode-auto', 'mode-on', 'mode-off');
  btnMode.classList.add(
    settings.mode === 'auto' ? 'mode-auto' : settings.mode === 'on' ? 'mode-on' : 'mode-off',
  );
  btnX.classList.toggle('active', settings.xSystem);
  document.body.classList.toggle('high-contrast', Boolean(settings.highContrast));

  optAutoStart.checked = Boolean(settings.autoStart);
  optContrast.checked = Boolean(settings.highContrast);
  optIgnUnknown.checked = Boolean(settings.rules?.ignoreUnknownWithoutSuggestions);
  optIgnCase.checked = Boolean(settings.rules?.ignoreCase);
  optIgnGrammar.checked = Boolean(settings.rules?.ignoreGrammar);
  optIgnPunct.checked = Boolean(settings.rules?.ignorePunctuation);
  optIgnApos.checked = Boolean(settings.rules?.ignoreApostropheHyphen);
  optIgnWordChoice.checked = Boolean(settings.rules?.ignoreWordChoice);
  renderDictionary();
}

function renderStatus(): void {
  if (ltStatus.running) {
    statusPill.classList.add('lt-ok');
    statusPill.title = 'Konektita';
    statusLabel.textContent = '';
  } else {
    statusPill.classList.remove('lt-ok');
    statusPill.title = 'Nekonektita';
    statusLabel.textContent = 'Nekonektita';
  }
}

function applyFix(d: Diagnostic, replacement: string): void {
  const val = editor.value;
  if (val.slice(d.offset, d.offset + d.length) !== d.matchedText) return;
  editor.value = val.slice(0, d.offset) + replacement + val.slice(d.offset + d.length);
  scheduleCheck(40);
}

function renderResult(res: CheckResult): void {
  diagList.textContent = '';

  if (res.skipped) {
    diagCount.textContent = editor.value.trim() ? 'Ne Esperanto' : 'Preta';
    const empty = document.createElement('div');
    empty.className = 'empty-state';
    empty.textContent = editor.value.trim()
      ? 'Ĉi tiu teksto ne ŝajnas esti en Esperanto, do Korektilo silente preterpasas ĝin.'
      : 'Komencu tajpi en Esperanto. Alilingvaj frazoj estas aŭtomate preterpasataj.';
    diagList.appendChild(empty);
    return;
  }

  if (res.diagnostics.length === 0) {
    diagCount.textContent = 'Neniu eraro';
    const empty = document.createElement('div');
    empty.className = 'empty-state';
    empty.textContent = 'Bonege! Neniu ortografia aŭ gramatika eraro trovita.';
    diagList.appendChild(empty);
    return;
  }

  diagCount.textContent = `${res.diagnostics.length} ${res.diagnostics.length === 1 ? 'sugesto' : 'sugestoj'}`;

  for (const d of res.diagnostics) {
    const item = document.createElement('div');
    item.className = 'diag-item';

    const top = document.createElement('div');
    top.className = 'diag-top';

    const title = document.createElement('span');
    title.className = 'diag-title';
    const dot = document.createElement('span');
    dot.className = `dot ${d.category}`;
    title.append(dot, document.createTextNode(d.title));

    const match = document.createElement('span');
    match.className = 'diag-match';
    match.textContent = d.matchedText;

    top.append(title, match);
    item.appendChild(top);

    const msg = document.createElement('p');
    msg.className = 'diag-msg';
    msg.textContent = d.message;
    item.appendChild(msg);

    if (d.replacements.length > 0) {
      const chips = document.createElement('div');
      chips.className = 'chips';
      for (const rep of d.replacements.slice(0, 4)) {
        const chip = document.createElement('button');
        chip.type = 'button';
        chip.className = 'chip';
        chip.textContent = rep;
        chip.addEventListener('click', () => applyFix(d, rep));
        chips.appendChild(chip);
      }
      item.appendChild(chips);
    }

    const actions = document.createElement('div');
    actions.className = 'diag-actions';
    if (d.category === 'spelling') {
      const addBtn = document.createElement('button');
      addBtn.type = 'button';
      addBtn.className = 'link-btn';
      addBtn.textContent = `+ Aldoni «${d.matchedText}» al vortaro`;
      addBtn.addEventListener('click', async () => {
        settings = await bridge.addWord(d.matchedText);
        renderDictionary();
        scheduleCheck(30);
      });
      actions.appendChild(addBtn);
    } else {
      const ignBtn = document.createElement('button');
      ignBtn.type = 'button';
      ignBtn.className = 'link-btn';
      ignBtn.textContent = 'Ignori ĉi tiun regulon';
      ignBtn.addEventListener('click', async () => {
        settings = await bridge.ignoreRule(d.ruleId);
        scheduleCheck(30);
      });
      actions.appendChild(ignBtn);
    }
    item.appendChild(actions);

    diagList.appendChild(item);
  }
}

async function runCheck(): Promise<void> {
  const seq = ++reqSeq;
  updateWordCounter();
  const res = await bridge.check(editor.value);
  if (seq !== reqSeq) return;
  renderResult(res);
}

function scheduleCheck(delay = 320): void {
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => void runCheck(), delay);
}

editor.addEventListener('input', (e) => {
  updateWordCounter();
  const ie = e as InputEvent;
  const data = ie.data ?? '';
  // Check immediately on finishing a word (space, punctuation, newline, or paste)
  if (
    ie.inputType === 'insertFromPaste' ||
    ie.inputType === 'insertLineBreak' ||
    /[\s.,!?;:()\[\]"«»]/.test(data) ||
    editor.value.trim().length === 0
  ) {
    scheduleCheck(30);
  } else {
    // Calm fallback if the user stops typing mid-sentence without a trailing space
    scheduleCheck(950);
  }
});

btnMode.addEventListener('click', async () => {
  const order: CheckMode[] = ['auto', 'on', 'off'];
  const next = order[(order.indexOf(settings.mode) + 1) % order.length];
  settings = await bridge.updateSettings({ mode: next });
  renderSettings();
  scheduleCheck(50);
});

btnX.addEventListener('click', async () => {
  settings = await bridge.updateSettings({ xSystem: !settings.xSystem });
  renderSettings();
  scheduleCheck(50);
});

btnCopy.addEventListener('click', async () => {
  await bridge.copy(editor.value);
  btnCopy.classList.add('copied');
  copySvg.style.display = 'none';
  checkSvg.style.display = 'block';
  if (copyResetTimer) clearTimeout(copyResetTimer);
  copyResetTimer = setTimeout(() => {
    btnCopy.classList.remove('copied');
    copySvg.style.display = 'block';
    checkSvg.style.display = 'none';
  }, 1500);
});

btnCoffee.addEventListener('click', () => {
  void bridge.openExternal('https://parolsintezilo.pigrakato.com/?donate=1');
});

// Agordoj modal handlers
btnSettings.addEventListener('click', () => settingsBackdrop.classList.add('open'));
btnSettingsClose.addEventListener('click', () => settingsBackdrop.classList.remove('open'));
settingsBackdrop.addEventListener('click', (e) => {
  if (e.target === settingsBackdrop) settingsBackdrop.classList.remove('open');
});

async function updateRule(patch: Partial<RulePreferences>): Promise<void> {
  settings = await bridge.updateSettings({ rules: { ...settings.rules, ...patch } });
  renderSettings();
  scheduleCheck(40);
}

optAutoStart.addEventListener('change', async () => {
  settings = await bridge.updateSettings({ autoStart: optAutoStart.checked });
  renderSettings();
});
optContrast.addEventListener('change', async () => {
  settings = await bridge.updateSettings({ highContrast: optContrast.checked });
  renderSettings();
});
optIgnUnknown.addEventListener('change', () => void updateRule({ ignoreUnknownWithoutSuggestions: optIgnUnknown.checked }));
optIgnCase.addEventListener('change', () => void updateRule({ ignoreCase: optIgnCase.checked }));
optIgnGrammar.addEventListener('change', () => void updateRule({ ignoreGrammar: optIgnGrammar.checked }));
optIgnPunct.addEventListener('change', () => void updateRule({ ignorePunctuation: optIgnPunct.checked }));
optIgnApos.addEventListener('change', () => void updateRule({ ignoreApostropheHyphen: optIgnApos.checked }));
optIgnWordChoice.addEventListener('change', () => void updateRule({ ignoreWordChoice: optIgnWordChoice.checked }));

async function addDictWord(): Promise<void> {
  const word = dictInput.value.trim();
  if (!word) return;
  settings = await bridge.addWord(word);
  dictInput.value = '';
  renderDictionary();
  scheduleCheck(40);
}
dictAddBtn.addEventListener('click', () => void addDictWord());
dictInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') void addDictWord();
});

async function init(): Promise<void> {
  settings = await bridge.getSettings();
  ltStatus = await bridge.getStatus();
  renderSettings();
  renderStatus();
  bridge.onStatusChanged((nextSt) => {
    ltStatus = nextSt;
    renderStatus();
    if (editor.value.trim()) scheduleCheck(60);
  });
  bridge.onSettingsChanged((nextSettings) => {
    settings = nextSettings;
    renderSettings();
  });
}

void init();
