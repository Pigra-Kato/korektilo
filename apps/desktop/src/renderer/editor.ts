import type { CheckMode, CheckResult, Diagnostic } from '@korektilo/eo-core';

type UiLang = 'eo' | 'en';

interface DesktopSettings {
  mode: CheckMode;
  xSystem: boolean;
  uiLang: UiLang;
  autoStart: boolean;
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
  ignoreRule(ruleId: string): Promise<DesktopSettings>;
  getStatus(): Promise<LtStatus>;
  check(text: string): Promise<CheckResult>;
  copy(text: string): Promise<boolean>;
  openExternal(url: string): Promise<void>;
  onStatusChanged(cb: (status: LtStatus) => void): void;
  onSettingsChanged(cb: (settings: DesktopSettings) => void): void;
}

const STRINGS: Record<UiLang, {
  modeAuto: string;
  modeOn: string;
  modeOff: string;
  xSystem: string;
  autoStart: string;
  connected: string;
  basic: string;
  coffee: string;
  placeholder: string;
  copyTitle: string;
  suggestions: string;
  ready: string;
  notEo: string;
  noErrors: string;
  noErrorsBody: string;
  notEoBody: string;
  emptyBody: string;
  wordOne: string;
  wordMany: string;
  sugOne: string;
  sugMany: string;
  addWord: (w: string) => string;
  ignoreRule: string;
}> = {
  eo: {
    modeAuto: 'Reĝimo: Aŭtomata',
    modeOn: 'Reĝimo: Ĉiam',
    modeOff: 'Reĝimo: Malŝaltita',
    xSystem: 'X-sistemo',
    autoStart: 'Aŭtomata lanĉo',
    connected: 'Konektita',
    basic: 'Baza motoro',
    coffee: 'Aĉetu por mi kafon',
    placeholder: 'Tajpu aŭ algluu Esperantan tekston…',
    copyTitle: 'Kopii tekston',
    suggestions: 'Sugestoj',
    ready: 'Preta',
    notEo: 'Ne Esperanto',
    noErrors: 'Neniu eraro',
    noErrorsBody: 'Bonege! Neniu ortografia aŭ gramatika eraro trovita.',
    notEoBody: 'Ĉi tiu teksto ne ŝajnas esti en Esperanto, do Korektilo silente preterpasas ĝin.',
    emptyBody: 'Komencu tajpi en Esperanto. Alilingvaj frazoj estas aŭtomate preterpasataj.',
    wordOne: 'vorto',
    wordMany: 'vortoj',
    sugOne: 'sugesto',
    sugMany: 'sugestoj',
    addWord: (w) => `+ Aldoni "${w}" al vortaro`,
    ignoreRule: 'Ignori ĉi tiun regulon',
  },
  en: {
    modeAuto: 'Mode: Auto',
    modeOn: 'Mode: Always',
    modeOff: 'Mode: Off',
    xSystem: 'X-system',
    autoStart: 'Start on boot',
    connected: 'Connected',
    basic: 'Basic mode',
    coffee: 'Buy me a coffee',
    placeholder: 'Type or paste Esperanto text…',
    copyTitle: 'Copy text',
    suggestions: 'Suggestions',
    ready: 'Ready',
    notEo: 'Not Esperanto',
    noErrors: 'No issues',
    noErrorsBody: 'Looks great! No spelling or grammar issues found.',
    notEoBody: 'This text does not look like Esperanto, so Korektilo silently skips it.',
    emptyBody: 'Start typing in Esperanto. Non-Esperanto sentences are skipped automatically.',
    wordOne: 'word',
    wordMany: 'words',
    sugOne: 'suggestion',
    sugMany: 'suggestions',
    addWord: (w) => `+ Add "${w}" to dictionary`,
    ignoreRule: 'Ignore this rule',
  },
};

const bridge = (window as unknown as { korektilo: KorektiloBridge }).korektilo;

const editor = document.getElementById('editor') as HTMLTextAreaElement;
const wordCounter = document.getElementById('word-counter') as HTMLSpanElement;
const panelTitle = document.getElementById('panel-title') as HTMLSpanElement;
const diagCount = document.getElementById('diag-count') as HTMLSpanElement;
const diagList = document.getElementById('diag-list') as HTMLDivElement;
const btnMode = document.getElementById('btn-mode') as HTMLButtonElement;
const btnX = document.getElementById('btn-x') as HTMLButtonElement;
const btnAutoStart = document.getElementById('btn-autostart') as HTMLButtonElement;
const btnLang = document.getElementById('btn-lang') as HTMLButtonElement;
const btnCopy = document.getElementById('btn-copy') as HTMLButtonElement;
const copySvg = document.getElementById('copy-svg') as unknown as SVGElement;
const checkSvg = document.getElementById('check-svg') as unknown as SVGElement;
const btnCoffee = document.getElementById('btn-coffee') as HTMLButtonElement;
const coffeeLabel = document.getElementById('coffee-label') as HTMLSpanElement;
const statusPill = document.getElementById('status-pill') as HTMLDivElement;
const statusLabel = document.getElementById('status-label') as HTMLSpanElement;

let settings: DesktopSettings = {
  mode: 'auto',
  xSystem: true,
  uiLang: 'eo',
  autoStart: true,
  userDictionary: [],
  ignoredRules: [],
};
let ltStatus: LtStatus = { running: false, bundled: false, port: 8010 };
let lastResult: CheckResult | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;
let reqSeq = 0;
let copyResetTimer: ReturnType<typeof setTimeout> | null = null;

function t() {
  return STRINGS[settings.uiLang ?? 'eo'];
}

function updateWordCounter(): void {
  const words = editor.value.trim() ? editor.value.trim().split(/\s+/).length : 0;
  wordCounter.textContent = `${words} ${words === 1 ? t().wordOne : t().wordMany}`;
}

function renderSettings(): void {
  const s = t();
  btnMode.textContent =
    settings.mode === 'auto' ? s.modeAuto : settings.mode === 'on' ? s.modeOn : s.modeOff;
  btnMode.classList.toggle('active', settings.mode !== 'off');
  btnX.textContent = s.xSystem;
  btnX.classList.toggle('active', settings.xSystem);
  btnAutoStart.textContent = s.autoStart;
  btnAutoStart.classList.toggle('active', settings.autoStart);
  btnLang.textContent = (settings.uiLang ?? 'eo').toUpperCase();
  coffeeLabel.textContent = s.coffee;
  editor.placeholder = s.placeholder;
  btnCopy.title = s.copyTitle;
  btnCopy.setAttribute('aria-label', s.copyTitle);
  panelTitle.textContent = s.suggestions;
  updateWordCounter();
  renderStatus();
  if (lastResult) renderResult(lastResult);
}

function renderStatus(): void {
  const s = t();
  if (ltStatus.running) {
    statusPill.classList.add('lt-ok');
    statusLabel.textContent = s.connected;
  } else {
    statusPill.classList.remove('lt-ok');
    statusLabel.textContent = s.basic;
  }
}

function applyFix(d: Diagnostic, replacement: string): void {
  const val = editor.value;
  if (val.slice(d.offset, d.offset + d.length) !== d.matchedText) return;
  editor.value = val.slice(0, d.offset) + replacement + val.slice(d.offset + d.length);
  scheduleCheck(40);
}

function renderResult(res: CheckResult): void {
  lastResult = res;
  const s = t();
  diagList.textContent = '';

  if (res.skipped) {
    diagCount.textContent = editor.value.trim() ? s.notEo : s.ready;
    const empty = document.createElement('div');
    empty.className = 'empty-state';
    empty.textContent = editor.value.trim() ? s.notEoBody : s.emptyBody;
    diagList.appendChild(empty);
    return;
  }

  if (res.diagnostics.length === 0) {
    diagCount.textContent = s.noErrors;
    const empty = document.createElement('div');
    empty.className = 'empty-state';
    empty.textContent = s.noErrorsBody;
    diagList.appendChild(empty);
    return;
  }

  diagCount.textContent = `${res.diagnostics.length} ${res.diagnostics.length === 1 ? s.sugOne : s.sugMany}`;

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

    if (d.detail) {
      const det = document.createElement('p');
      det.className = 'diag-detail';
      det.textContent = d.detail;
      item.appendChild(det);
    }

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
      addBtn.textContent = s.addWord(d.matchedText);
      addBtn.addEventListener('click', async () => {
        settings = await bridge.addWord(d.matchedText);
        scheduleCheck(30);
      });
      actions.appendChild(addBtn);
    } else {
      const ignBtn = document.createElement('button');
      ignBtn.type = 'button';
      ignBtn.className = 'link-btn';
      ignBtn.textContent = s.ignoreRule;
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

editor.addEventListener('input', () => {
  updateWordCounter();
  scheduleCheck(320);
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

btnAutoStart.addEventListener('click', async () => {
  settings = await bridge.updateSettings({ autoStart: !settings.autoStart });
  renderSettings();
});

btnLang.addEventListener('click', async () => {
  const next: UiLang = settings.uiLang === 'eo' ? 'en' : 'eo';
  settings = await bridge.updateSettings({ uiLang: next });
  renderSettings();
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
  void bridge.openExternal('https://pigrakato.com/#donate');
});

async function init(): Promise<void> {
  settings = await bridge.getSettings();
  ltStatus = await bridge.getStatus();
  renderSettings();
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
