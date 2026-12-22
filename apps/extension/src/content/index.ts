import { getExtApi, type BgRequest, type CheckResult, type Diagnostic } from '../shared.js';
import {
  applyReplacement,
  getEditableText,
  measureDiagnostics,
  UnderlineLayer,
  type DiagnosticRect,
  type EditableElement,
} from './overlay.js';
import { FixPopover } from './popover.js';

const api = getExtApi();
const DEBOUNCE_MS = 420;
const ALLOWED_INPUT_TYPES = new Set(['text', 'search', '']);

let activeElement: EditableElement | null = null;
let lastDiagnostics: Diagnostic[] = [];
let debounceTimer: ReturnType<typeof setTimeout> | null = null;
let checkSeq = 0;

function isEligibleEditable(target: EventTarget | null): target is EditableElement {
  if (!(target instanceof HTMLElement)) return false;
  if (target.closest('#korektilo-overlay-host, #korektilo-popover-host')) return false;

  const allowSpell =
    target.dataset.koOrigSpellcheck !== undefined ||
    target.getAttribute('spellcheck') !== 'false';

  if (target instanceof HTMLTextAreaElement) {
    return !target.readOnly && !target.disabled && allowSpell;
  }
  if (target instanceof HTMLInputElement) {
    const type = (target.type || 'text').toLowerCase();
    return ALLOWED_INPUT_TYPES.has(type) && !target.readOnly && !target.disabled && allowSpell;
  }
  if (target.isContentEditable) {
    return true;
  }
  return false;
}

function setNativeSpellcheckSuppressed(el: EditableElement, suppress: boolean): void {
  if (suppress) {
    if (el.dataset.koOrigSpellcheck === undefined) {
      el.dataset.koOrigSpellcheck = el.getAttribute('spellcheck') ?? 'unset';
    }
    el.spellcheck = false;
    el.setAttribute('spellcheck', 'false');
  } else if (el.dataset.koOrigSpellcheck !== undefined) {
    const orig = el.dataset.koOrigSpellcheck;
    delete el.dataset.koOrigSpellcheck;
    if (orig === 'unset') {
      el.removeAttribute('spellcheck');
    } else {
      el.setAttribute('spellcheck', orig);
    }
  }
}

function getEditableRoot(el: HTMLElement): EditableElement {
  if (el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement) return el;
  let cur: HTMLElement = el;
  while (cur.parentElement && cur.parentElement.isContentEditable) {
    cur = cur.parentElement;
  }
  return cur;
}

function sendMessage<T>(msg: BgRequest): Promise<T | null> {
  return new Promise((resolve) => {
    try {
      api.runtime.sendMessage(msg, (res) => {
        if (api.runtime.lastError) {
          resolve(null);
          return;
        }
        resolve((res as T) ?? null);
      });
    } catch {
      resolve(null);
    }
  });
}

let overlay: UnderlineLayer | null = null;
let popover: FixPopover | null = null;

function ensureUi(): void {
  if (!overlay) {
    overlay = new UnderlineLayer((rect: DiagnosticRect) => {
      popover?.show(rect);
    });
  }
  if (!popover) {
    popover = new FixPopover({
      onApply: (diagnostic, replacement) => {
        if (!activeElement) return;
        const ok = applyReplacement(activeElement, diagnostic, replacement);
        if (ok) {
          scheduleCheck(activeElement, 60);
        }
      },
      onAddWord: async (word) => {
        await sendMessage({ type: 'ADD_WORD', word });
        if (activeElement) scheduleCheck(activeElement, 50);
      },
      onIgnoreRule: async (ruleId) => {
        await sendMessage({ type: 'IGNORE_RULE', ruleId });
        if (activeElement) scheduleCheck(activeElement, 50);
      },
    });
  }
}

function redrawUnderlines(): void {
  if (!activeElement || !overlay || lastDiagnostics.length === 0) {
    overlay?.clear();
    return;
  }
  const rects = measureDiagnostics(activeElement, lastDiagnostics);
  overlay.render(rects);
}

async function runCheck(el: EditableElement): Promise<void> {
  const seq = ++checkSeq;
  const text = getEditableText(el);
  if (text.trim().length < 3) {
    lastDiagnostics = [];
    overlay?.clear();
    return;
  }

  const response = await sendMessage<{ ok: boolean; result?: CheckResult }>({
    type: 'CHECK_TEXT',
    text,
  });

  if (seq !== checkSeq || el !== activeElement) return;
  if (!response?.ok || !response.result || response.result.skipped) {
    setNativeSpellcheckSuppressed(el, false);
    lastDiagnostics = [];
    overlay?.clear();
    return;
  }

  // Suppress Firefox/Chrome's built-in English red squiggles while Esperanto is active
  setNativeSpellcheckSuppressed(el, true);
  ensureUi();
  lastDiagnostics = response.result.diagnostics;
  redrawUnderlines();
}

function scheduleCheck(el: EditableElement, delay = DEBOUNCE_MS): void {
  if (debounceTimer) clearTimeout(debounceTimer);
  debounceTimer = setTimeout(() => {
    void runCheck(el);
  }, delay);
}

// Attach only when the user focuses or types in an editable field (never touches static articles)
document.addEventListener(
  'focusin',
  (e) => {
    if (!isEligibleEditable(e.target)) {
      if (activeElement) {
        activeElement = null;
        lastDiagnostics = [];
        overlay?.clear();
      }
      return;
    }
    const root = getEditableRoot(e.target);
    activeElement = root;
    ensureUi();
    scheduleCheck(root, 180);
  },
  true,
);

document.addEventListener(
  'input',
  (e) => {
    if (!isEligibleEditable(e.target)) return;
    const root = getEditableRoot(e.target);
    activeElement = root;
    popover?.hide();
    const ie = e as InputEvent;
    const data = ie.data ?? '';
    // Wait calmly after finishing a word/sentence so underlines never flash on and off mid-word
    if (ie.inputType === 'insertFromPaste') {
      scheduleCheck(root, 180);
    } else if (ie.inputType === 'insertLineBreak' || /[\s.,!?;:()\[\]"«»]/.test(data)) {
      scheduleCheck(root, 650);
    } else {
      // Do not trigger while actively mid-word; wait for a full typing pause
      scheduleCheck(root, 1400);
    }
  },
  true,
);

// Support Slate.js / Discord Web editors that sometimes dispatch keyup without standard InputEvent.data
document.addEventListener(
  'keyup',
  (e) => {
    if (!isEligibleEditable(e.target)) return;
    const root = getEditableRoot(e.target);
    activeElement = root;
    if (e.key === ' ' || e.key === 'Enter' || /^[.,!?;:]$/.test(e.key)) {
      scheduleCheck(root, 650);
    }
  },
  true,
);

// Open click-to-fix popover when clicking ANYWHERE on an underlined word (not just the bottom 4px line)
document.addEventListener(
  'click',
  (e) => {
    if (!activeElement || !overlay || lastDiagnostics.length === 0) return;
    const sel = window.getSelection();
    if (sel && !sel.isCollapsed) return; // Don't pop up while user is dragging to select text

    const x = e.clientX;
    const y = e.clientY;
    const rects = overlay.getRects();
    for (const r of rects) {
      if (x >= r.left - 2 && x <= r.left + r.width + 2 && y >= r.top - 2 && y <= r.top + r.height + 4) {
        ensureUi();
        popover?.show(r);
        return;
      }
    }
  },
  true,
);

// Keep underline positions synced on scroll/resize
const syncPosition = () => {
  if (activeElement && lastDiagnostics.length > 0) {
    requestAnimationFrame(redrawUnderlines);
  }
};
window.addEventListener('scroll', syncPosition, true);
window.addEventListener('resize', syncPosition, { passive: true });

// Re-check if settings changed in the popup
api.storage?.onChanged?.addListener(() => {
  if (activeElement) {
    scheduleCheck(activeElement, 100);
  }
});
