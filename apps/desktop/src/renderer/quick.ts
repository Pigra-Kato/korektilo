import type { CheckResult, Diagnostic } from '@korektilo/eo-core';

interface QuickBridge {
  check(text: string): Promise<CheckResult>;
  copy(text: string): Promise<boolean>;
  closeQuick(): Promise<void>;
  onQuickText(cb: (text: string) => void): void;
}

const bridge = (window as unknown as { korektilo: QuickBridge }).korektilo;
const input = document.getElementById('quick-input') as HTMLTextAreaElement;
const list = document.getElementById('quick-list') as HTMLDivElement;
const btnFixCopy = document.getElementById('btn-fix-copy') as HTMLButtonElement;
const btnClose = document.getElementById('btn-close') as HTMLButtonElement;

let lastDiagnostics: Diagnostic[] = [];

async function runCheck(): Promise<void> {
  const res = await bridge.check(input.value);
  lastDiagnostics = res.diagnostics;
  list.textContent = '';

  if (res.skipped || res.diagnostics.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'empty';
    empty.textContent = res.skipped
      ? 'Ne Esperanta teksto (preterpasita).'
      : 'Neniu eraro trovita!';
    list.appendChild(empty);
    return;
  }

  for (const d of res.diagnostics) {
    const item = document.createElement('div');
    item.className = 'item';

    const msg = document.createElement('p');
    msg.className = 'msg';
    msg.textContent = `${d.matchedText}: ${d.message}`;
    item.appendChild(msg);

    if (d.replacements.length > 0) {
      const chips = document.createElement('div');
      chips.className = 'chips';
      for (const rep of d.replacements.slice(0, 3)) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'chip';
        btn.textContent = rep;
        btn.addEventListener('click', () => {
          const v = input.value;
          if (v.slice(d.offset, d.offset + d.length) === d.matchedText) {
            input.value = v.slice(0, d.offset) + rep + v.slice(d.offset + d.length);
            void runCheck();
          }
        });
        chips.appendChild(btn);
      }
      item.appendChild(chips);
    }

    list.appendChild(item);
  }
}

input.addEventListener('input', () => void runCheck());

btnFixCopy.addEventListener('click', async () => {
  // Apply highest-ranked replacements from right to left so offsets stay valid
  let text = input.value;
  const sorted = [...lastDiagnostics].sort((a, b) => b.offset - a.offset);
  for (const d of sorted) {
    if (d.replacements.length > 0 && text.slice(d.offset, d.offset + d.length) === d.matchedText) {
      text = text.slice(0, d.offset) + d.replacements[0] + text.slice(d.offset + d.length);
    }
  }
  input.value = text;
  await bridge.copy(text);
  await bridge.closeQuick();
});

btnClose.addEventListener('click', () => void bridge.closeQuick());

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') void bridge.closeQuick();
});

bridge.onQuickText((text) => {
  input.value = text;
  void runCheck();
});
