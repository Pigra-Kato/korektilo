import type { Diagnostic } from '../shared.js';
import type { DiagnosticRect } from './overlay.js';

export interface PopoverCallbacks {
  onApply: (diagnostic: Diagnostic, replacement: string) => void;
  onAddWord: (word: string) => void;
  onIgnoreRule: (ruleId: string) => void;
}

/**
 * Minimalist click-to-fix popover isolated inside a Shadow DOM.
 * Follows the exact pigrakato.com / Parolsintezilo / Transskribilo design tokens:
 *  - Surface: #ffffff, Bg tint: #f6f8f7, Text: #1c2420, Muted: #7a8680
 *  - Accent: #298742 (Esperanto botanical green), Border: rgba(18, 38, 26, 0.08)
 *  - Pill buttons (999px), soft 18px card radius, calm shadows.
 */
export class FixPopover {
  private host: HTMLDivElement;
  private shadow: ShadowRoot;
  private card: HTMLDivElement;
  private visible = false;

  constructor(private callbacks: PopoverCallbacks) {
    this.host = document.createElement('div');
    this.host.id = 'korektilo-popover-host';
    this.host.style.position = 'fixed';
    this.host.style.top = '0';
    this.host.style.left = '0';
    this.host.style.zIndex = '2147483647';
    this.host.style.pointerEvents = 'none';

    this.shadow = this.host.attachShadow({ mode: 'open' });
    const style = document.createElement('style');
    style.textContent = `
      * { box-sizing: border-box; }
      .ko-card {
        position: fixed;
        width: 300px;
        max-width: calc(100vw - 24px);
        background: #ffffff;
        color: #1c2420;
        border: 1px solid rgba(18, 38, 26, 0.10);
        border-radius: 18px;
        padding: 14px 16px;
        box-shadow: 0 12px 36px rgba(12, 32, 20, 0.14);
        font-family: 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
        font-size: 13.5px;
        line-height: 1.45;
        pointer-events: auto;
        display: none;
        flex-direction: column;
        gap: 10px;
        -webkit-font-smoothing: antialiased;
      }
      .ko-card.open { display: flex; }
      .ko-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
      }
      .ko-badge {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        font-size: 12px;
        font-weight: 600;
        color: #1c2420;
      }
      .ko-dot {
        width: 8px;
        height: 8px;
        border-radius: 50%;
      }
      .ko-dot.spelling { background: #e53935; }
      .ko-dot.grammar { background: #d97706; }
      .ko-dot.style { background: #0d9488; }
      .ko-engine {
        font-size: 11px;
        color: #7a8680;
        background: #f6f8f7;
        padding: 2px 8px;
        border-radius: 999px;
      }
      .ko-msg {
        margin: 0;
        color: #1c2420;
        font-size: 13px;
      }
      .ko-detail {
        margin: 0;
        color: #7a8680;
        font-size: 12px;
      }
      .ko-chips {
        display: flex;
        flex-wrap: wrap;
        gap: 6px;
      }
      .ko-chip {
        appearance: none;
        border: 1px solid rgba(41, 135, 66, 0.25);
        background: #f6f8f7;
        color: #1c2420;
        font-family: inherit;
        font-size: 13px;
        font-weight: 600;
        padding: 5px 12px;
        border-radius: 999px;
        cursor: pointer;
        transition: background 0.14s ease, color 0.14s ease, border-color 0.14s ease;
      }
      .ko-chip:hover {
        background: #298742;
        color: #ffffff;
        border-color: #298742;
      }
      .ko-foot {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding-top: 8px;
        border-top: 1px solid rgba(18, 38, 26, 0.08);
        gap: 8px;
      }
      .ko-link {
        appearance: none;
        border: none;
        background: transparent;
        color: #7a8680;
        font-family: inherit;
        font-size: 12px;
        font-weight: 500;
        padding: 3px 6px;
        border-radius: 8px;
        cursor: pointer;
        transition: color 0.14s ease, background 0.14s ease;
      }
      .ko-link:hover {
        color: #1c2420;
        background: #f6f8f7;
      }
    `;

    this.card = document.createElement('div');
    this.card.className = 'ko-card';
    this.shadow.append(style, this.card);
    document.documentElement.appendChild(this.host);

    // Close on outside click or Escape
    document.addEventListener('mousedown', (e) => {
      if (!this.visible) return;
      const path = e.composedPath();
      if (!path.includes(this.card)) {
        this.hide();
      }
    });
    document.addEventListener('keydown', (e) => {
      if (this.visible && e.key === 'Escape') this.hide();
    });
  }

  show(anchor: DiagnosticRect): void {
    const d = anchor.diagnostic;
    this.card.textContent = '';

    // Header
    const head = document.createElement('div');
    head.className = 'ko-head';

    const badge = document.createElement('span');
    badge.className = 'ko-badge';
    const dot = document.createElement('span');
    dot.className = `ko-dot ${d.category}`;
    badge.append(dot, document.createTextNode(d.title));

    const eng = document.createElement('span');
    eng.className = 'ko-engine';
    eng.textContent = d.source === 'languagetool' ? 'LanguageTool' : 'Korektilo';

    head.append(badge, eng);
    this.card.appendChild(head);

    // Message
    const msg = document.createElement('p');
    msg.className = 'ko-msg';
    msg.textContent = d.message;
    this.card.appendChild(msg);

    if (d.detail) {
      const det = document.createElement('p');
      det.className = 'ko-detail';
      det.textContent = d.detail;
      this.card.appendChild(det);
    }

    // Replacement chips
    if (d.replacements.length > 0) {
      const chips = document.createElement('div');
      chips.className = 'ko-chips';
      for (const rep of d.replacements.slice(0, 4)) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'ko-chip';
        btn.textContent = rep;
        btn.addEventListener('click', () => {
          this.callbacks.onApply(d, rep);
          this.hide();
        });
        chips.appendChild(btn);
      }
      this.card.appendChild(chips);
    }

    // Footer actions
    const foot = document.createElement('div');
    foot.className = 'ko-foot';

    if (d.category === 'spelling') {
      const addBtn = document.createElement('button');
      addBtn.type = 'button';
      addBtn.className = 'ko-link';
      addBtn.textContent = `+ Aldoni "${d.matchedText}"`;
      addBtn.addEventListener('click', () => {
        this.callbacks.onAddWord(d.matchedText);
        this.hide();
      });
      foot.appendChild(addBtn);
    } else {
      const ignBtn = document.createElement('button');
      ignBtn.type = 'button';
      ignBtn.className = 'ko-link';
      ignBtn.textContent = 'Ignori regulon';
      ignBtn.addEventListener('click', () => {
        this.callbacks.onIgnoreRule(d.ruleId);
        this.hide();
      });
      foot.appendChild(ignBtn);
    }

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'ko-link';
    closeBtn.textContent = 'Fermi';
    closeBtn.addEventListener('click', () => this.hide());
    foot.appendChild(closeBtn);

    this.card.appendChild(foot);
    this.card.classList.add('open');
    this.visible = true;

    // Position cleanly below (or above if near bottom edge)
    const cardRect = this.card.getBoundingClientRect();
    const margin = 10;
    let left = Math.max(margin, Math.min(anchor.left, window.innerWidth - cardRect.width - margin));
    let top = anchor.top + anchor.height + 6;
    if (top + cardRect.height > window.innerHeight - margin) {
      top = Math.max(margin, anchor.top - cardRect.height - 6);
    }

    this.card.style.left = `${Math.round(left)}px`;
    this.card.style.top = `${Math.round(top)}px`;
  }

  hide(): void {
    this.visible = false;
    this.card.classList.remove('open');
  }

  destroy(): void {
    this.host.remove();
  }
}
