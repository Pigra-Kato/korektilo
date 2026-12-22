import { getExtApi, sendBgMessage, type BgRequest, type CheckResult, type Diagnostic } from '../shared.js';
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
let lastEditable: EditableElement | null = null;
let lastDiagnostics: Diagnostic[] = [];
let debounceTimer: ReturnType<typeof setTimeout> | null = null;
let checkSeq = 0;
const IS_FIREFOX = typeof navigator !== 'undefined' && /Firefox/i.test(navigator.userAgent);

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
    const wasSuppressed = el.dataset.koOrigSpellcheck !== undefined;
    if (!wasSuppressed) {
      el.dataset.koOrigSpellcheck = el.getAttribute('spellcheck') ?? 'unset';
    }
    el.spellcheck = false;
    el.setAttribute('spellcheck', 'false');
    el.setAttribute('lang', 'eo');

    // Firefox caches red English squiggles even after spellcheck="false" is set on a focused element.
    // Briefly nudging focus once (preserving exact cursor & scroll) forces Gecko to clear them immediately.
    if (!wasSuppressed && IS_FIREFOX && document.activeElement === el) {
      const scrollTop = el.scrollTop;
      const scrollLeft = el.scrollLeft;
      if (el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement) {
        const start = el.selectionStart;
        const end = el.selectionEnd;
        const dir = el.selectionDirection ?? undefined;
        el.blur();
        el.focus({ preventScroll: true });
        if (start !== null && end !== null) {
          el.setSelectionRange(start, end, dir);
        }
      } else {
        const sel = window.getSelection();
        const savedRange = sel && sel.rangeCount > 0 ? sel.getRangeAt(0).cloneRange() : null;
        el.blur();
        el.focus({ preventScroll: true });
        if (savedRange && sel) {
          sel.removeAllRanges();
          sel.addRange(savedRange);
        }
      }
      el.scrollTop = scrollTop;
      el.scrollLeft = scrollLeft;
    }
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
  return sendBgMessage<T>(msg);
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
          void sendMessage({
            type: 'LEARN_TYPO',
            wrong: diagnostic.matchedText,
            right: replacement,
          });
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
    lastEditable = root;
    ensureUi();
    scheduleCheck(root, 150);
  },
  true,
);

// Suppress Firefox native English squiggles BEFORE pasted Esperanto text hits the DOM
document.addEventListener(
  'paste',
  (e) => {
    if (!isEligibleEditable(e.target)) return;
    const root = getEditableRoot(e.target);
    activeElement = root;
    lastEditable = root;
    const pasted = (e as ClipboardEvent).clipboardData?.getData('text/plain') ?? '';
    if (/[ĉĝĥĵŝŭĈĜĤĴŜŬ]|\b(?:kaj|estas|mi|vi|ili|oni|ke|ĉar|sed|por|kun)\b/i.test(pasted)) {
      root.spellcheck = false;
      root.setAttribute('spellcheck', 'false');
    }
    scheduleCheck(root, 140);
  },
  true,
);

document.addEventListener(
  'input',
  (e) => {
    if (!isEligibleEditable(e.target)) return;
    const root = getEditableRoot(e.target);
    activeElement = root;
    lastEditable = root;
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

// If the user already focused an editable element before the script loaded, attach immediately
if (isEligibleEditable(document.activeElement)) {
  const root = getEditableRoot(document.activeElement);
  activeElement = root;
  lastEditable = root;
  ensureUi();
  scheduleCheck(root, 180);
}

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

// Re-check if settings changed in the popup (even if toolbar popup momentarily stole focus)
api.storage?.onChanged?.addListener(() => {
  const target = activeElement ?? lastEditable;
  if (target && document.contains(target)) {
    activeElement = target;
    scheduleCheck(target, 80);
  }
});
