import { getExtApi, type BgRequest, type CheckMode, type ExtensionSettings } from '../shared.js';

const api = getExtApi();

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
const toggleStyle = document.getElementById('toggle-style') as HTMLInputElement;
const statusPill = document.getElementById('status-pill') as HTMLDivElement;
const statusText = document.getElementById('status-text') as HTMLSpanElement;

function renderSettings(settings: ExtensionSettings): void {
  for (const btn of modeButtons) {
    btn.classList.toggle('active', btn.dataset.mode === settings.mode);
  }
  toggleX.checked = settings.xSystem;
  toggleStyle.checked = settings.includeStyle;
}

async function init(): Promise<void> {
  const settingsRes = await send<{ ok: boolean; settings: ExtensionSettings }>({ type: 'GET_SETTINGS' });
  if (settingsRes?.ok) {
    renderSettings(settingsRes.settings);
  }

  const statusRes = await send<{ ok: boolean; ltConnected: boolean }>({ type: 'GET_STATUS' });
  if (statusRes?.ok && statusRes.ltConnected) {
    statusPill.classList.add('connected');
    statusText.textContent = 'LanguageTool aktiva';
  } else {
    statusPill.classList.remove('connected');
    statusText.textContent = 'Loka motoro';
  }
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

toggleStyle.addEventListener('change', async () => {
  const res = await send<{ ok: boolean; settings: ExtensionSettings }>({
    type: 'UPDATE_SETTINGS',
    patch: { includeStyle: toggleStyle.checked },
  });
  if (res?.ok) renderSettings(res.settings);
});

void init();
