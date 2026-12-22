import { getExtApi, type BgRequest, type CheckMode, type ExtensionSettings, type UiLang } from '../shared.js';

const api = getExtApi();

const STRINGS: Record<UiLang, {
  connected: string;
  basic: string;
  modeLabel: string;
  auto: string;
  on: string;
  off: string;
  xTitle: string;
  footer: string;
}> = {
  eo: {
    connected: 'Konektita',
    basic: 'Baza motoro',
    modeLabel: 'Reĝimo',
    auto: 'Aŭtomata',
    on: 'Ĉiam',
    off: 'Malŝalt.',
    xTitle: 'X-sistemo',
    footer: 'Senkosta • Pigra Kato',
  },
  en: {
    connected: 'Connected',
    basic: 'Basic mode',
    modeLabel: 'Mode',
    auto: 'Auto',
    on: 'Always',
    off: 'Off',
    xTitle: 'X-system',
    footer: 'Free • Pigra Kato',
  },
};

function send<T>(msg: BgRequest): Promise<T | null> {
  return new Promise((resolve) => {
    api.runtime.sendMessage(msg, (res) => {
      if (api.runtime.lastError) {
        resolve(null);
        return;
      }
      resolve((res as T) ?? null);
    });
  });
}

const modeButtons = Array.from(document.querySelectorAll<HTMLButtonElement>('.seg-btn'));
const toggleX = document.getElementById('toggle-x') as HTMLInputElement;
const statusPill = document.getElementById('status-pill') as HTMLDivElement;
const statusText = document.getElementById('status-text') as HTMLSpanElement;
const langBtn = document.getElementById('lang-btn') as HTMLButtonElement;
const modeLabel = document.getElementById('mode-label') as HTMLDivElement;
const xTitle = document.getElementById('x-title') as HTMLDivElement;
const footerBrand = document.getElementById('footer-brand') as HTMLSpanElement;

let currentLang: UiLang = 'eo';
let isConnected = false;

function applyStrings(): void {
  const s = STRINGS[currentLang];
  langBtn.textContent = currentLang.toUpperCase();
  modeLabel.textContent = s.modeLabel;
  xTitle.textContent = s.xTitle;
  footerBrand.textContent = s.footer;
  for (const btn of modeButtons) {
    const m = btn.dataset.mode as CheckMode;
    btn.textContent = m === 'auto' ? s.auto : m === 'on' ? s.on : s.off;
  }
  statusPill.classList.toggle('connected', isConnected);
  statusText.textContent = isConnected ? s.connected : s.basic;
}

function renderSettings(settings: ExtensionSettings): void {
  currentLang = settings.uiLang ?? 'eo';
  for (const btn of modeButtons) {
    btn.classList.toggle('active', btn.dataset.mode === settings.mode);
  }
  toggleX.checked = settings.xSystem;
  applyStrings();
}

async function init(): Promise<void> {
  const settingsRes = await send<{ ok: boolean; settings: ExtensionSettings }>({ type: 'GET_SETTINGS' });
  if (settingsRes?.ok) {
    renderSettings(settingsRes.settings);
  }

  const statusRes = await send<{ ok: boolean; ltConnected: boolean }>({ type: 'GET_STATUS' });
  isConnected = Boolean(statusRes?.ok && statusRes.ltConnected);
  applyStrings();
}

for (const btn of modeButtons) {
  btn.addEventListener('click', async () => {
    const mode = btn.dataset.mode as CheckMode;
    const res = await send<{ ok: boolean; settings: ExtensionSettings }>({
      type: 'UPDATE_SETTINGS',
      patch: { mode },
    });
    if (res?.ok) renderSettings(res.settings);
  });
}

toggleX.addEventListener('change', async () => {
  const res = await send<{ ok: boolean; settings: ExtensionSettings }>({
    type: 'UPDATE_SETTINGS',
    patch: { xSystem: toggleX.checked },
  });
  if (res?.ok) renderSettings(res.settings);
});

langBtn.addEventListener('click', async () => {
  const next: UiLang = currentLang === 'eo' ? 'en' : 'eo';
  const res = await send<{ ok: boolean; settings: ExtensionSettings }>({
    type: 'UPDATE_SETTINGS',
    patch: { uiLang: next },
  });
  if (res?.ok) renderSettings(res.settings);
});

void init();
