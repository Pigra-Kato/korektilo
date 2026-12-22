import { checkText, type Diagnostic } from '@korektilo/eo-core';

declare const Office: { onReady(cb: () => void): void };
declare const Word: {
  run<T>(cb: (context: {
    document: {
      body: {
        paragraphs: {
          items: Array<{ text: string; search(q: string, opts: { matchCase: boolean }): { items: Array<{ insertText(t: string, loc: string): void }>; load(p: string): void } }>;
          load(p: string): void;
        };
      };
    };
    sync(): Promise<void>;
  }) => Promise<T>): Promise<T>;
};

const btnScan = document.getElementById('btn-scan') as HTMLButtonElement;
const statusEl = document.getElementById('status') as HTMLDivElement;
const listEl = document.getElementById('list') as HTMLDivElement;

async function scanDocument(): Promise<void> {
  statusEl.textContent = 'Kontrolante…';
  listEl.textContent = '';

  await Word.run(async (context) => {
    const paragraphs = context.document.body.paragraphs;
    paragraphs.load('text');
    await context.sync();

    const found: Array<{ pIndex: number; d: Diagnostic }> = [];
    for (let i = 0; i < paragraphs.items.length; i++) {
      const text = paragraphs.items[i].text;
      if (!text.trim()) continue;
      const res = await checkText(text, { mode: 'auto', xSystem: true, includeStyle: true, languageToolUrl: null });
      if (!res.skipped) {
        for (const d of res.diagnostics) {
          found.push({ pIndex: i, d });
        }
      }
    }

    if (found.length === 0) {
      statusEl.textContent = 'Neniu eraro trovita.';
      return;
    }

    statusEl.textContent = `${found.length} ${found.length === 1 ? 'sugesto' : 'sugestoj'}`;
    for (const { pIndex, d } of found) {
      const card = document.createElement('div');
      card.className = `card ${d.category}`;
      const match = document.createElement('div');
      match.className = 'match';
      match.textContent = d.matchedText;
      const msg = document.createElement('p');
      msg.className = 'msg';
      msg.textContent = d.message;
      card.append(match, msg);

      if (d.replacements.length > 0) {
        const chips = document.createElement('div');
        chips.className = 'chips';
        for (const rep of d.replacements.slice(0, 3)) {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'chip';
          btn.textContent = rep;
          btn.addEventListener('click', async () => {
            await Word.run(async (ctx) => {
              const paras = ctx.document.body.paragraphs;
              paras.load('text');
              await ctx.sync();
              const target = paras.items[pIndex];
              if (!target) return;
              const results = target.search(d.matchedText, { matchCase: true });
              results.load('text');
              await ctx.sync();
              if (results.items.length > 0) {
                results.items[0].insertText(rep, 'Replace');
                await ctx.sync();
              }
            });
            void scanDocument();
          });
          chips.appendChild(btn);
        }
        card.appendChild(chips);
      }
      listEl.appendChild(card);
    }
  });
}

Office.onReady(() => {
  btnScan.addEventListener('click', () => void scanDocument());
});
