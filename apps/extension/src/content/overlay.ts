import type { Diagnostic } from '../shared.js';

export type EditableElement = HTMLTextAreaElement | HTMLInputElement | HTMLElement;

export interface DiagnosticRect {
  diagnostic: Diagnostic;
  left: number;
  top: number;
  width: number;
  height: number;
}

const MIRROR_PROPS = [
  'direction', 'boxSizing', 'width', 'height', 'overflowX', 'overflowY',
  'borderTopWidth', 'borderRightWidth', 'borderBottomWidth', 'borderLeftWidth', 'borderStyle',
  'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft',
  'fontStyle', 'fontVariant', 'fontWeight', 'fontStretch', 'fontSize',
  'fontSizeAdjust', 'lineHeight', 'fontFamily', 'textAlign', 'textTransform',
  'textIndent', 'textDecoration', 'letterSpacing', 'wordSpacing', 'tabSize',
] as const;

let mirrorEl: HTMLDivElement | null = null;

function getMirror(): HTMLDivElement {
  if (!mirrorEl || !document.body.contains(mirrorEl)) {
    mirrorEl = document.createElement('div');
    mirrorEl.setAttribute('aria-hidden', 'true');
    mirrorEl.style.position = 'fixed';
    mirrorEl.style.top = '-9999px';
    mirrorEl.style.left = '-9999px';
    mirrorEl.style.visibility = 'hidden';
    mirrorEl.style.pointerEvents = 'none';
    mirrorEl.style.zIndex = '-1';
    document.body.appendChild(mirrorEl);
  }
  return mirrorEl;
}

export function isInputLike(el: EditableElement): el is HTMLTextAreaElement | HTMLInputElement {
  return el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement;
}

const BLOCK_TAGS = new Set(['DIV', 'P', 'LI', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'BLOCKQUOTE', 'PRE']);

interface TextNodeSpan {
  node: Text;
  start: number;
  end: number;
}

/**
 * Extracts text AND exact text-node offset ranges from a contenteditable element
 * using the exact same block-boundary walk so Gmail/Discord/Reddit multi-line
 * paragraphs never drift out of sync.
 */
function collectContentEditableMap(root: HTMLElement): { text: string; nodes: TextNodeSpan[] } {
  const nodes: TextNodeSpan[] = [];
  let text = '';

  const walk = (node: Node) => {
    if (node.nodeType === Node.TEXT_NODE) {
      const t = node as Text;
      const val = t.data;
      if (val.length > 0) {
        const start = text.length;
        text += val;
        nodes.push({ node: t, start, end: text.length });
      }
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    const el = node as HTMLElement;
    if (el.tagName === 'BR') {
      text += '\n';
      return;
    }
    const isBlock = el !== root && BLOCK_TAGS.has(el.tagName);
    if (isBlock && text.length > 0 && !text.endsWith('\n')) {
      text += '\n';
    }
    for (let child = el.firstChild; child; child = child.nextSibling) {
      walk(child);
    }
    if (isBlock && text.length > 0 && !text.endsWith('\n')) {
      text += '\n';
    }
  };

  walk(root);
  return { text, nodes };
}

export function getEditableText(el: EditableElement): string {
  if (isInputLike(el)) return el.value;
  return collectContentEditableMap(el).text;
}

/**
 * Measures client-coordinate underline rectangles for diagnostics inside
 * <textarea> or <input> using a synchronized offscreen mirror div.
 */
function measureInputDiagnostics(
  el: HTMLTextAreaElement | HTMLInputElement,
  diagnostics: Diagnostic[],
): DiagnosticRect[] {
  const value = el.value;
  if (!value || diagnostics.length === 0) return [];

  const rect = el.getBoundingClientRect();
  if (rect.width === 0 || rect.height === 0) return [];

  const cs = window.getComputedStyle(el);
  const mirror = getMirror();

  for (const prop of MIRROR_PROPS) {
    mirror.style[prop] = cs[prop];
  }
  mirror.style.width = `${rect.width}px`;
  mirror.style.height = `${rect.height}px`;
  mirror.style.whiteSpace = el instanceof HTMLInputElement ? 'pre' : 'pre-wrap';
  mirror.style.overflowWrap = el instanceof HTMLInputElement ? 'normal' : 'break-word';
  mirror.textContent = '';

  // Build mirror DOM with marker spans for each diagnostic
  const sorted = [...diagnostics].sort((a, b) => a.offset - b.offset);
  const spans: Array<{ span: HTMLSpanElement; diagnostic: Diagnostic }> = [];
  let cursor = 0;

  for (const d of sorted) {
    if (d.offset < cursor || d.offset >= value.length) continue;
    const end = Math.min(value.length, d.offset + d.length);
    if (d.offset > cursor) {
      mirror.appendChild(document.createTextNode(value.slice(cursor, d.offset)));
    }
    const span = document.createElement('span');
    span.textContent = value.slice(d.offset, end);
    mirror.appendChild(span);
    spans.push({ span, diagnostic: d });
    cursor = end;
  }
  if (cursor < value.length) {
    mirror.appendChild(document.createTextNode(value.slice(cursor)));
  }

  const mirrorRect = mirror.getBoundingClientRect();
  const out: DiagnosticRect[] = [];

  for (const { span, diagnostic } of spans) {
    const clientRects = span.getClientRects();
    for (let i = 0; i < clientRects.length; i++) {
      const r = clientRects[i];
      const left = rect.left + (r.left - mirrorRect.left) - el.scrollLeft;
      const top = rect.top + (r.top - mirrorRect.top) - el.scrollTop;
      // Clip to visible bounds of the input box
      if (
        left + r.width < rect.left ||
        left > rect.right ||
        top + r.height < rect.top ||
        top > rect.bottom
      ) {
        continue;
      }
      out.push({
        diagnostic,
        left: Math.max(left, rect.left),
        top,
        width: Math.min(left + r.width, rect.right) - Math.max(left, rect.left),
        height: r.height,
      });
    }
  }

  return out;
}

/**
 * Measures client-coordinate underline rectangles for diagnostics inside a
 * contenteditable element using non-destructive Range.getClientRects().
 */
function measureContentEditableDiagnostics(
  el: HTMLElement,
  diagnostics: Diagnostic[],
): DiagnosticRect[] {
  if (diagnostics.length === 0) return [];
  const elRect = el.getBoundingClientRect();
  if (elRect.width === 0 || elRect.height === 0) return [];

  const { nodes } = collectContentEditableMap(el);

  const out: DiagnosticRect[] = [];
  const range = document.createRange();

  for (const d of diagnostics) {
    const targetStart = d.offset;
    const targetEnd = d.offset + d.length;

    const startEntry = nodes.find((entry) => targetStart >= entry.start && targetStart < entry.end);
    const endEntry = nodes.find((entry) => targetEnd > entry.start && targetEnd <= entry.end);
    if (!startEntry || !endEntry) continue;

    try {
      range.setStart(startEntry.node, targetStart - startEntry.start);
      range.setEnd(endEntry.node, targetEnd - endEntry.start);
      const rects = range.getClientRects();
      for (let i = 0; i < rects.length; i++) {
        const r = rects[i];
        if (r.width <= 0 || r.height <= 0) continue;
        if (r.bottom < elRect.top || r.top > elRect.bottom) continue;
        out.push({
          diagnostic: d,
          left: r.left,
          top: r.top,
          width: r.width,
          height: r.height,
        });
      }
    } catch {
      // Ignore stale range if DOM mutated mid-frame
    }
  }

  return out;
}

export function measureDiagnostics(el: EditableElement, diagnostics: Diagnostic[]): DiagnosticRect[] {
  if (isInputLike(el)) {
    return measureInputDiagnostics(el, diagnostics);
  }
  return measureContentEditableDiagnostics(el, diagnostics);
}

/**
 * Replaces a diagnostic span inside an input, textarea, or contenteditable element
 * while dispatching standard input events so React/Vue/Angular forms stay in sync.
 */
export function applyReplacement(el: EditableElement, diagnostic: Diagnostic, replacement: string): boolean {
  if (isInputLike(el)) {
    const val = el.value;
    const currentSlice = val.slice(diagnostic.offset, diagnostic.offset + diagnostic.length);
    if (currentSlice !== diagnostic.matchedText) return false;

    el.focus();
    el.setSelectionRange(diagnostic.offset, diagnostic.offset + diagnostic.length);
    // Prefer setRangeText so undo history / native value works cleanly
    el.setRangeText(replacement, diagnostic.offset, diagnostic.offset + diagnostic.length, 'end');
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  }

  // Contenteditable: find the exact Range via unified map and use execCommand('insertText') when possible
  const { nodes } = collectContentEditableMap(el);

  const startEntry = nodes.find((e) => diagnostic.offset >= e.start && diagnostic.offset < e.end);
  const endEntry = nodes.find((e) => diagnostic.offset + diagnostic.length > e.start && diagnostic.offset + diagnostic.length <= e.end);
  if (!startEntry || !endEntry) return false;

  const range = document.createRange();
  range.setStart(startEntry.node, diagnostic.offset - startEntry.start);
  range.setEnd(endEntry.node, diagnostic.offset + diagnostic.length - endEntry.start);

  el.focus();
  const sel = window.getSelection();
  if (sel) {
    sel.removeAllRanges();
    sel.addRange(range);
  }

  const inserted = document.execCommand?.('insertText', false, replacement);
  if (!inserted) {
    range.deleteContents();
    range.insertNode(document.createTextNode(replacement));
    el.dispatchEvent(new Event('input', { bubbles: true }));
  }
  return true;
}

/**
 * Shadow DOM isolated underline overlay layer.
 * Never leaks styles into the host page and never gets broken by host CSS.
 */
export class UnderlineLayer {
  private host: HTMLDivElement;
  private shadow: ShadowRoot;
  private container: HTMLDivElement;
  private currentRects: DiagnosticRect[] = [];

  constructor(private onClickDiagnostic: (rect: DiagnosticRect) => void) {
    this.host = document.createElement('div');
    this.host.id = 'korektilo-overlay-host';
    this.host.style.position = 'fixed';
    this.host.style.inset = '0';
    this.host.style.pointerEvents = 'none';
    this.host.style.zIndex = '2147483640';

    this.shadow = this.host.attachShadow({ mode: 'open' });
    const style = document.createElement('style');
    style.textContent = `
      .ko-layer {
        position: fixed;
        inset: 0;
        pointer-events: none;
      }
      .ko-ul {
        position: fixed;
        pointer-events: auto;
        cursor: pointer;
        border-radius: 2px;
        transition: background-color 0.12s ease;
      }
      .ko-ul:hover {
        background-color: rgba(41, 135, 66, 0.08);
      }
      .ko-ul::after {
        content: '';
        position: absolute;
        left: 0;
        right: 0;
        bottom: 0;
        height: 2px;
        border-radius: 2px;
      }
      .ko-ul.spelling::after {
        background: #e53935;
      }
      .ko-ul.grammar::after {
        background: #2563eb;
      }
      .ko-ul.style::after {
        height: 0;
        border-bottom: 2px dotted #16a34a;
      }
      .ko-ul.unknown::after {
        height: 0;
        border-bottom: 2px dotted #d97706;
      }
      .ko-ul.punctuation::after {
        background: #7c3aed;
      }
    `;
    this.container = document.createElement('div');
    this.container.className = 'ko-layer';
    this.shadow.append(style, this.container);
    document.documentElement.appendChild(this.host);
  }

  render(rects: DiagnosticRect[]): void {
    this.currentRects = rects;
    this.container.textContent = '';

    for (const r of rects) {
      if (r.width < 2) continue;
      const hit = document.createElement('div');
      hit.className = `ko-ul ${r.diagnostic.category}`;
      // Position a slim clickable strip along the bottom of the word so normal typing/selection isn't blocked
      const stripHeight = Math.min(6, Math.max(4, r.height * 0.35));
      hit.style.left = `${Math.round(r.left)}px`;
      hit.style.top = `${Math.round(r.top + r.height - stripHeight)}px`;
      hit.style.width = `${Math.round(r.width)}px`;
      hit.style.height = `${Math.round(stripHeight)}px`;
      hit.title = r.diagnostic.message;
      hit.addEventListener('mousedown', (e) => {
        e.preventDefault();
        e.stopPropagation();
        this.onClickDiagnostic(r);
      });
      this.container.appendChild(hit);
    }
  }

  clear(): void {
    this.currentRects = [];
    this.container.textContent = '';
  }

  getRects(): DiagnosticRect[] {
    return this.currentRects;
  }

  destroy(): void {
    this.host.remove();
  }
}
