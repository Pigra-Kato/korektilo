import type { CheckMode, CheckResult, Diagnostic } from '@korektilo/eo-core';

interface DesktopSettings {
  mode: CheckMode;
  xSystem: boolean;
  includeStyle: boolean;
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
}

const bridge = (window as unknown as { korektilo: KorektiloBridge }).korektilo;

const editor = document.getElementById('editor') as HTMLTextAreaElement;
const stats = document.getElementById('stats') as HTMLSpanElement;
const diagCount = document.getElementById('diag-count') as HTMLSpanElement;
const diagList = document.getElementById('diag-list') as HTMLDivElement;
const btnMode = document.getElementById('btn-mode') as HTMLButtonElement;
const btnX = document.getElementById('btn-x') as HTMLButtonElement;
const btnStyle = document.getElementById('btn-style') as HTMLButtonElement;
const btnCopy = document.getElementById('btn-copy') as HTMLButtonElement;
const btnClear = document.getElementById('btn-clear') as HTMLButtonElement;
const btnDonate = document.getElementById('btn-donate') as HTMLButtonElement;
const statusPill = document.getElementById('status-pill') as HTMLDivElement;
const statusLabel = document.getElementById('status-label') as HTMLSpanElement;

let settings: DesktopSettings = {
  mode: 'auto',
  xSystem: true,
  includeStyle: true,
  userDictionary: [],
  ignoredRules: [],
};
let timer: ReturnType<typeof setTimeout> | null = null;
let reqSeq = 0;

function renderSettings(): void {
  const modeLabels: Record<CheckMode, string> = {
    auto: 'Reĝimo: Aŭtomata',
    on: 'Reĝimo: Ĉiam',
    off: 'Reĝimo: Malŝaltita',
  };
  btnMode.textContent = modeLabels[settings.mode];
  btnMode.classList.toggle('active', settings.mode !== 'off');
  btnX.classList.toggle('active', settings.xSystem);
  btnStyle.classList.toggle('active', settings.includeStyle);
}

function renderStatus(st: LtStatus): void {
  if (st.running) {
    statusPill.classList.add('lt-ok');
    statusLabel.textContent = 'LanguageTool aktiva';
  } else {
    statusPill.classList.remove('lt-ok');
    statusLabel.textContent = 'Loka motoro';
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
      : 'Komencu tajpi en Esperanto. Anglaj aŭ alilingvaj frazoj estas aŭtomate preterpasataj.';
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
      addBtn.textContent = `+ Aldoni "${d.matchedText}" al vortaro`;
      addBtn.addEventListener('click', async () => {
        settings = await bridge.addWord(d.matchedText);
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
  const text = editor.value;
  const words = text.trim() ? text.trim().split(/\s+/).length : 0;
  stats.textContent = `${words} ${words === 1 ? 'vorto' : 'vortoj'} • Rapida kontrolo: Ctrl+Shift+E`;

  const res = await bridge.check(text);
  if (seq !== reqSeq) return;
  renderResult(res);
}

function scheduleCheck(delay = 320): void {
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => void runCheck(), delay);
}

editor.addEventListener('input', () => scheduleCheck(320));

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

btnStyle.addEventListener('click', async () => {
  settings = await bridge.updateSettings({ includeStyle: !settings.includeStyle });
  renderSettings();
  scheduleCheck(50);
});

btnClear.addEventListener('click', () => {
  editor.value = '';
  editor.focus();
  scheduleCheck(20);
});

btnCopy.addEventListener('click', async () => {
  await bridge.copy(editor.value);
  btnCopy.textContent = 'Kopiita!';
  setTimeout(() => {
    btnCopy.textContent = 'Kopii';
  }, 1400);
});

btnDonate.addEventListener('click', () => {
  void bridge.openExternal('https://pigrakato.com');
});

async function init(): Promise<void> {
  settings = await bridge.getSettings();
  renderSettings();
  const st = await bridge.getStatus();
  renderStatus(st);
  bridge.onStatusChanged((nextSt) => renderStatus(nextSt));
}

void init();
