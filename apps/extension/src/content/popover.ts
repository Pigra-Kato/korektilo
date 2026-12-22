import type { Diagnostic } from '../shared.js';
import type { DiagnosticRect } from './overlay.js';

export interface PopoverCallbacks {
  onApply: (diagnostic: Diagnostic, replacement: string) => void;
  onAddWord: (word: string) => void;
  onIgnoreRule: (ruleId: string) => void;
}

/**
 * Ultra-minimalist sprouting suggestion bubble isolated inside a Shadow DOM.
 * Solid white surface + clean drop shadow, zero border outlines, zero button clutter.
 * Clicking a chip applies the fix immediately; clicking anywhere outside dismisses it.
 */
export class FixPopover {
  private host: HTMLDivElement;
  private shadow: ShadowRoot;
  private bubble: HTMLDivElement;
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
      @keyframes ko-sprout {
        from { opacity: 0; transform: translateY(3px) scale(0.94); }
        to { opacity: 1; transform: translateY(0) scale(1); }
      }
      .ko-bubble {
        position: fixed;
        background: #ffffff;
        color: #1c2420;
        border: none;
        border-radius: 999px;
        padding: 5px;
        box-shadow: 0 10px 28px rgba(12, 32, 20, 0.18), 0 2px 8px rgba(12, 32, 20, 0.08);
        font-family: 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
        pointer-events: auto;
        display: none;
        align-items: center;
        gap: 4px;
        -webkit-font-smoothing: antialiased;
      }
      .ko-bubble.open {
        display: inline-flex;
        animation: ko-sprout 0.13s ease-out;
      }
      .ko-chip {
        appearance: none;
        border: none;
        background: #f2f6f3;
        color: #1c2420;
        font-family: inherit;
        font-size: 13px;
        font-weight: 600;
        padding: 6px 13px;
        border-radius: 999px;
        cursor: pointer;
        white-space: nowrap;
        transition: background 0.13s ease, color 0.13s ease, transform 0.12s ease;
      }
      .ko-chip.primary {
        background: #298742;
        color: #ffffff;
      }
      .ko-chip.primary:hover {
        background: #217036;
      }
      .ko-chip:not(.primary):hover {
        background: #298742;
        color: #ffffff;
      }
      .ko-empty {
        font-size: 12px;
        color: #7a8680;
        padding: 5px 10px;
        white-space: nowrap;
      }
    `;

    this.bubble = document.createElement('div');
    this.bubble.className = 'ko-bubble';
    this.shadow.append(style, this.bubble);
    document.documentElement.appendChild(this.host);

    document.addEventListener('mousedown', (e) => {
      if (!this.visible) return;
      const path = e.composedPath();
      if (!path.includes(this.bubble)) {
        this.hide();
      }
    });
    document.addEventListener('keydown', (e) => {
      if (this.visible && e.key === 'Escape') this.hide();
    });
  }

  show(anchor: DiagnosticRect): void {
    const d = anchor.diagnostic;
    this.bubble.textContent = '';

    if (d.replacements.length > 0) {
      d.replacements.slice(0, 3).forEach((rep, idx) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = idx === 0 ? 'ko-chip primary' : 'ko-chip';
        btn.textContent = rep;
        btn.title = d.message;
        btn.addEventListener('mousedown', (e) => {
          e.preventDefault();
          e.stopPropagation();
        });
        btn.addEventListener('click', (e) => {
          e.preventDefault();
          e.stopPropagation();
          this.callbacks.onApply(d, rep);
          this.hide();
        });
        this.bubble.appendChild(btn);
      });
    } else {
      const empty = document.createElement('span');
      empty.className = 'ko-empty';
      empty.textContent = d.title;
      empty.title = d.message;
      this.bubble.appendChild(empty);
    }

    this.bubble.classList.add('open');
    this.visible = true;

    const bRect = this.bubble.getBoundingClientRect();
    const margin = 8;
    const left = Math.max(margin, Math.min(anchor.left, window.innerWidth - bRect.width - margin));
    let top = anchor.top - bRect.height - 7;
    if (top < margin) {
      top = Math.min(window.innerHeight - bRect.height - margin, anchor.top + anchor.height + 6);
    }

    this.bubble.style.left = `${Math.round(left)}px`;
    this.bubble.style.top = `${Math.round(top)}px`;
  }

  hide(): void {
    this.visible = false;
    this.bubble.classList.remove('open');
  }

  destroy(): void {
    this.host.remove();
  }
}
