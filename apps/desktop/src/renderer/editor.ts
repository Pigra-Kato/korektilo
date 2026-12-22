import type { CheckMode, CheckResult, Diagnostic, RulePreferences } from '@korektilo/eo-core';

interface DesktopSettings {
  mode: CheckMode;
  xSystem: boolean;
  autoStart: boolean;
  highContrast: boolean;
  enableNeuralGec: boolean;
  manualCheckOnly: boolean;
  tutorialSeen: boolean;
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
const backdrop = document.getElementById('editor-backdrop') as HTMLDivElement;
const wordCounter = document.getElementById('word-counter') as HTMLSpanElement;
const diagCount = document.getElementById('diag-count') as HTMLSpanElement;
const diagList = document.getElementById('diag-list') as HTMLDivElement;
const btnMode = document.getElementById('btn-mode') as HTMLButtonElement;
const btnX = document.getElementById('btn-x') as HTMLButtonElement;
const btnSettings = document.getElementById('btn-settings') as HTMLButtonElement;
const btnTutorial = document.getElementById('btn-tutorial') as HTMLButtonElement;
const btnCopy = document.getElementById('btn-copy') as HTMLButtonElement;
const btnManualCheck = document.getElementById('btn-manual-check') as HTMLButtonElement;
const copySvg = document.getElementById('copy-svg') as unknown as SVGElement;
const checkSvg = document.getElementById('check-svg') as unknown as SVGElement;
const btnCoffee = document.getElementById('btn-coffee') as HTMLButtonElement;
const btnHome = document.getElementById('btn-home') as HTMLButtonElement;
const statusPill = document.getElementById('status-pill') as HTMLDivElement;
const statusLabel = document.getElementById('status-label') as HTMLSpanElement;

// Modals
const settingsBackdrop = document.getElementById('settings-backdrop') as HTMLDivElement;
const btnSettingsClose = document.getElementById('btn-settings-close') as HTMLButtonElement;
const tutorialBackdrop = document.getElementById('tutorial-backdrop') as HTMLDivElement;
const btnTutorialClose = document.getElementById('btn-tutorial-close') as HTMLButtonElement;
const btnTutorialDone = document.getElementById('btn-tutorial-done') as HTMLButtonElement;

// Settings inputs
const optAutoStart = document.getElementById('opt-autostart') as HTMLInputElement;
const optManual = document.getElementById('opt-manual') as HTMLInputElement;
const optContrast = document.getElementById('opt-contrast') as HTMLInputElement;
const optNeural = document.getElementById('opt-neural') as HTMLInputElement;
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
  enableNeuralGec: false,
  manualCheckOnly: false,
  tutorialSeen: false,
  rules: {},
  userDictionary: [],
  ignoredRules: [],
};
let ltStatus: LtStatus = { running: false, bundled: false, port: 8010 };
let lastDiagnostics: Diagnostic[] = [];
let timer: ReturnType<typeof setTimeout> | null = null;
let reqSeq = 0;
let copyResetTimer: ReturnType<typeof setTimeout> | null = null;

function updateWordCounter(): void {
  const words = editor.value.trim() ? editor.value.trim().split(/\s+/).length : 0;
  wordCounter.textContent = `${words} ${words === 1 ? 'vorto' : 'vortoj'}`;
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

/** Renders synchronized colored underlines inside the editor backdrop. */
function renderBackdrop(text: string, diagnostics: Diagnostic[]): void {
  if (!text || diagnostics.length === 0) {
    backdrop.textContent = text;
    return;
  }
  const sorted = [...diagnostics].sort((a, b) => a.offset - b.offset);
  let html = '';
  let cursor = 0;
  for (const d of sorted) {
    if (d.offset < cursor || d.offset >= text.length) continue;
    const end = Math.min(text.length, d.offset + d.length);
    if (d.offset > cursor) {
      html += escapeHtml(text.slice(cursor, d.offset));
    }
    html += `<mark class="hl ${d.category}">${escapeHtml(text.slice(d.offset, end))}</mark>`;
    cursor = end;
  }
  if (cursor < text.length) {
    html += escapeHtml(text.slice(cursor));
  }
  // Trailing space keeps line-break scroll height aligned with textarea
  if (text.endsWith('\n')) html += ' ';
  backdrop.innerHTML = html;
  backdrop.scrollTop = editor.scrollTop;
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
  optManual.checked = Boolean(settings.manualCheckOnly);
  btnManualCheck.classList.toggle('visible', Boolean(settings.manualCheckOnly));
  optContrast.checked = Boolean(settings.highContrast);
  optNeural.checked = Boolean(settings.enableNeuralGec);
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
    statusLabel.textContent = 'Konektita';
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
  scheduleCheck(30);
}

function renderResult(res: CheckResult): void {
  lastDiagnostics = res.skipped ? [] : res.diagnostics;
  renderBackdrop(editor.value, lastDiagnostics);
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

  // Sort by severity: spelling (red) -> grammar (blue) -> style (amber), then by offset
  const sevRank: Record<string, number> = { spelling: 0, grammar: 1, style: 2 };
  const sorted = [...res.diagnostics].sort(
    (a, b) => (sevRank[a.category] ?? 3) - (sevRank[b.category] ?? 3) || a.offset - b.offset,
  );

  diagCount.textContent = `${sorted.length} ${sorted.length === 1 ? 'sugesto' : 'sugestoj'}`;

  for (const d of sorted) {
    const item = document.createElement('div');
    item.className = `diag-item ${d.category}`;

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

function scheduleCheck(delay = 280): void {
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => void runCheck(), delay);
}

editor.addEventListener('scroll', () => {
  backdrop.scrollTop = editor.scrollTop;
});

editor.addEventListener('input', (e) => {
  updateWordCounter();
  backdrop.textContent = editor.value;
  backdrop.scrollTop = editor.scrollTop;

  if (settings.manualCheckOnly) return;

  const ie = e as InputEvent;
  const data = ie.data ?? '';
  if (ie.inputType === 'insertFromPaste' || editor.value.trim().length === 0) {
    scheduleCheck(150);
  } else if (ie.inputType === 'insertLineBreak' || /[\s.,!?;:()\[\]"«»]/.test(data)) {
    scheduleCheck(600);
  } else {
    scheduleCheck(1300);
  }
});

btnManualCheck.addEventListener('click', () => {
  void runCheck();
});

btnMode.addEventListener('click', async () => {
  const order: CheckMode[] = ['auto', 'on', 'off'];
  const next = order[(order.indexOf(settings.mode) + 1) % order.length];
  settings = await bridge.updateSettings({ mode: next });
  renderSettings();
  scheduleCheck(40);
});

btnX.addEventListener('click', async () => {
  settings = await bridge.updateSettings({ xSystem: !settings.xSystem });
  renderSettings();
  scheduleCheck(40);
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
  void bridge.openExternal('https://pigrakato.com/donate/?lang=eo');
});
btnHome.addEventListener('click', () => {
  void bridge.openExternal('https://pigrakato.com');
});

// Agordoj modal
btnSettings.addEventListener('click', () => settingsBackdrop.classList.add('open'));
btnSettingsClose.addEventListener('click', () => settingsBackdrop.classList.remove('open'));
settingsBackdrop.addEventListener('click', (e) => {
  if (e.target === settingsBackdrop) settingsBackdrop.classList.remove('open');
});

// Gvidilo (Tutorial) modal
function closeTutorial(): void {
  tutorialBackdrop.classList.remove('open');
  if (!settings.tutorialSeen) {
    void bridge.updateSettings({ tutorialSeen: true }).then((s) => {
      settings = s;
    });
  }
}
btnTutorial.addEventListener('click', () => tutorialBackdrop.classList.add('open'));
btnTutorialClose.addEventListener('click', closeTutorial);
btnTutorialDone.addEventListener('click', closeTutorial);
tutorialBackdrop.addEventListener('click', (e) => {
  if (e.target === tutorialBackdrop) closeTutorial();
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
optManual.addEventListener('change', async () => {
  settings = await bridge.updateSettings({ manualCheckOnly: optManual.checked });
  renderSettings();
});
optContrast.addEventListener('change', async () => {
  settings = await bridge.updateSettings({ highContrast: optContrast.checked });
  renderSettings();
});
optNeural.addEventListener('change', async () => {
  settings = await bridge.updateSettings({ enableNeuralGec: optNeural.checked });
  renderSettings();
  scheduleCheck(40);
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
  if (!settings.tutorialSeen) {
    tutorialBackdrop.classList.add('open');
  }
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
