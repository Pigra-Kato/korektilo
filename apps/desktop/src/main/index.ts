import {
  app,
  BrowserWindow,
  clipboard,
  ipcMain,
  Menu,
  nativeImage,
  shell,
  Tray,
} from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import {
  checkText,
  DEFAULT_LT_URL,
  type CheckMode,
  type CheckResult,
  type RulePreferences,
} from '@korektilo/eo-core';
import { LanguageToolManager } from './lt-manager.js';
import { NeuralGecManager } from './gec-manager.js';

interface DesktopSettings {
  mode: CheckMode;
  xSystem: boolean;
  autoStart: boolean;
  highContrast: boolean;
  enableNeuralGec: boolean;
  manualCheckOnly: boolean;
  tutorialSeen: boolean;
  rules: RulePreferences;
  userDictionary: string[];
  ignoredRules: string[];
}

const DEFAULT_SETTINGS: DesktopSettings = {
  mode: 'auto',
  xSystem: true,
  autoStart: true,
  highContrast: false,
  enableNeuralGec: false,
  manualCheckOnly: false,
  tutorialSeen: false,
  rules: {},
  userDictionary: [],
  ignoredRules: [],
};

let mainWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
let isQuitting = false;
const ltManager = new LanguageToolManager();
const gecManager = new NeuralGecManager();

function settingsPath(): string {
  return path.join(app.getPath('userData'), 'korektilo-settings.json');
}

function loadSettings(): DesktopSettings {
  try {
    const raw = fs.readFileSync(settingsPath(), 'utf8');
    const parsed = JSON.parse(raw) as Partial<DesktopSettings>;
    return {
      ...DEFAULT_SETTINGS,
      ...parsed,
      rules: { ...(parsed.rules ?? {}) },
      userDictionary: Array.isArray(parsed.userDictionary) ? parsed.userDictionary : [],
      ignoredRules: Array.isArray(parsed.ignoredRules) ? parsed.ignoredRules : [],
    };
  } catch {
    return { ...DEFAULT_SETTINGS, rules: {} };
  }
}

function saveSettings(next: DesktopSettings): void {
  try {
    fs.mkdirSync(path.dirname(settingsPath()), { recursive: true });
    fs.writeFileSync(settingsPath(), JSON.stringify(next, null, 2), 'utf8');
  } catch {
    // Non-fatal
  }
}

function syncAutoStart(enabled: boolean): void {
  try {
    if (app.isPackaged) {
      app.setLoginItemSettings({
        openAtLogin: enabled,
        args: ['--hidden'],
      });
    }
  } catch {
    // Non-fatal on unsupported Linux desktops
  }
}

function getAppIcon() {
  const iconPath = path.resolve(__dirname, '../assets/icon.png');
  if (fs.existsSync(iconPath)) {
    return nativeImage.createFromPath(iconPath);
  }
  return nativeImage.createEmpty();
}

function createMainWindow(startHidden = false): BrowserWindow {
  const win = new BrowserWindow({
    width: 960,
    height: 640,
    minWidth: 680,
    minHeight: 480,
    show: !startHidden,
    title: 'Korektilo',
    backgroundColor: '#f6f8f7',
    icon: getAppIcon(),
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.resolve(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  void win.loadFile(path.resolve(__dirname, '../renderer/index.html'));

  // Minimize to system tray on close so the local engine stays connected for Chrome & Firefox
  win.on('close', (e) => {
    if (!isQuitting) {
      e.preventDefault();
      win.hide();
    }
  });

  return win;
}

function showEditor(): void {
  if (!mainWindow || mainWindow.isDestroyed()) {
    mainWindow = createMainWindow(false);
  }
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

function updateTrayMenu(): void {
  if (!tray) return;
  const settings = loadSettings();
  const st = ltManager.getStatus();
  const statusLabel = st.running ? 'Stato: Konektita' : 'Stato: Baza motoro';

  const menu = Menu.buildFromTemplate([
    { label: 'Korektilo', enabled: false },
    { label: statusLabel, enabled: false },
    { type: 'separator' },
    { label: 'Malfermi Korektilon', click: () => showEditor() },
    {
      label: 'Lanĉi aŭtomate ĉe starto',
      type: 'checkbox',
      checked: settings.autoStart,
      click: (item) => {
        const updated = { ...loadSettings(), autoStart: item.checked };
        saveSettings(updated);
        syncAutoStart(updated.autoStart);
        mainWindow?.webContents.send('settings:changed', updated);
      },
    },
    { type: 'separator' },
    { label: 'pigrakato.com', click: () => void shell.openExternal('https://pigrakato.com') },
    {
      label: 'Eliri',
      click: () => {
        isQuitting = true;
        app.quit();
      },
    },
  ]);
  tray.setContextMenu(menu);
}

function setupTray(): void {
  const icon = getAppIcon().resize({ width: 16, height: 16 });
  tray = new Tray(icon);
  tray.setToolTip('Korektilo — Esperanta ortografia kaj gramatika kontrolilo');
  tray.on('click', () => showEditor());
  updateTrayMenu();
}

function setupIpc(): void {
  ipcMain.handle('korektilo:getSettings', () => loadSettings());

  ipcMain.handle('korektilo:updateSettings', (_e, patch: Partial<DesktopSettings>) => {
    const current = loadSettings();
    const updated: DesktopSettings = {
      ...current,
      ...patch,
      rules: patch.rules ? { ...current.rules, ...patch.rules } : current.rules,
    };
    saveSettings(updated);
    if (patch.autoStart !== undefined) {
      syncAutoStart(updated.autoStart);
    }
    updateTrayMenu();
    return updated;
  });

  ipcMain.handle('korektilo:addWord', (_e, word: string) => {
    const current = loadSettings();
    const clean = word.trim().toLowerCase();
    if (clean && !current.userDictionary.includes(clean)) {
      current.userDictionary = [...current.userDictionary, clean];
      saveSettings(current);
    }
    return current;
  });

  ipcMain.handle('korektilo:removeWord', (_e, word: string) => {
    const current = loadSettings();
    const clean = word.trim().toLowerCase();
    current.userDictionary = current.userDictionary.filter((w) => w !== clean);
    saveSettings(current);
    return current;
  });

  ipcMain.handle('korektilo:ignoreRule', (_e, ruleId: string) => {
    const current = loadSettings();
    if (ruleId && !current.ignoredRules.includes(ruleId)) {
      current.ignoredRules = [...current.ignoredRules, ruleId];
      saveSettings(current);
    }
    return current;
  });

  ipcMain.handle('korektilo:getStatus', () => ltManager.getStatus());

  ipcMain.handle('korektilo:check', async (_e, text: string): Promise<CheckResult> => {
    const settings = loadSettings();
    const res = await checkText(text, {
      mode: settings.mode,
      xSystem: settings.xSystem,
      includeStyle: true,
      rules: settings.rules,
      userDictionary: settings.userDictionary,
      ignoredRules: settings.ignoredRules,
      languageToolUrl: DEFAULT_LT_URL,
      languageToolTimeoutMs: 2500,
    });

    // Stage 3: Only run local CPU ONNX neural GEC when explicitly enabled in Agordoj
    // so typing stays instant (< 10ms) on machines without a dedicated GPU
    if (
      settings.enableNeuralGec &&
      !res.skipped &&
      !settings.rules?.ignoreGrammar &&
      gecManager.getStatus().available
    ) {
      try {
        const neuralDiags = await gecManager.checkText(text);
        if (neuralDiags.length > 0) {
          const existing = res.diagnostics;
          for (const nd of neuralDiags) {
            const overlaps = existing.some(
              (ed) => nd.offset < ed.offset + ed.length && nd.offset + nd.length > ed.offset,
            );
            if (!overlaps) {
              existing.push(nd);
            }
          }
          existing.sort((a, b) => a.offset - b.offset);
        }
      } catch {
        // Never fail a check if neural model encounters an edge case
      }
    }

    return res;
  });

  ipcMain.handle('korektilo:copy', (_e, text: string) => {
    clipboard.writeText(text);
    return true;
  });

  ipcMain.handle('korektilo:openExternal', (_e, url: string) => {
    if (url.startsWith('https://')) {
      void shell.openExternal(url);
    }
  });
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => showEditor());

  void app.whenReady().then(async () => {
    const settings = loadSettings();
    syncAutoStart(settings.autoStart);

    setupIpc();
    setupTray();

    const startHidden = process.argv.includes('--hidden');
    mainWindow = createMainWindow(startHidden);

    void ltManager.start().then(() => {
      updateTrayMenu();
      mainWindow?.webContents.send('status:changed', ltManager.getStatus());
    });
  });

  app.on('before-quit', () => {
    isQuitting = true;
    ltManager.stop();
  });

  app.on('activate', () => showEditor());
}
