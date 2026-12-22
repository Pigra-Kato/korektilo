import {
  app,
  BrowserWindow,
  clipboard,
  globalShortcut,
  ipcMain,
  Menu,
  nativeImage,
  screen,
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
} from '@korektilo/eo-core';
import { LanguageToolManager } from './lt-manager.js';

interface DesktopSettings {
  mode: CheckMode;
  xSystem: boolean;
  includeStyle: boolean;
  userDictionary: string[];
  ignoredRules: string[];
}

const DEFAULT_SETTINGS: DesktopSettings = {
  mode: 'auto',
  xSystem: true,
  includeStyle: true,
  userDictionary: [],
  ignoredRules: [],
};

let mainWindow: BrowserWindow | null = null;
let quickWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
let isQuitting = false;
const ltManager = new LanguageToolManager();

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
      userDictionary: Array.isArray(parsed.userDictionary) ? parsed.userDictionary : [],
      ignoredRules: Array.isArray(parsed.ignoredRules) ? parsed.ignoredRules : [],
    };
  } catch {
    return { ...DEFAULT_SETTINGS };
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

function getAppIcon() {
  const iconPath = path.resolve(__dirname, '../assets/icon.png');
  if (fs.existsSync(iconPath)) {
    return nativeImage.createFromPath(iconPath);
  }
  return nativeImage.createEmpty();
}

function createMainWindow(): BrowserWindow {
  const win = new BrowserWindow({
    width: 960,
    height: 660,
    minWidth: 680,
    minHeight: 500,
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

  // Minimize to system tray on close so localhost:8010 stays alive for the browser extension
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
    mainWindow = createMainWindow();
  }
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

function openQuickPopup(): void {
  const clipText = clipboard.readText().trim();
  const cursor = screen.getCursorScreenPoint();
  const display = screen.getDisplayNearestPoint(cursor);
  const { workArea } = display;
  const width = 460;
  const height = 420;
  const x = Math.max(workArea.x + 12, Math.min(cursor.x - width / 2, workArea.x + workArea.width - width - 12));
  const y = Math.max(workArea.y + 12, Math.min(cursor.y + 16, workArea.y + workArea.height - height - 12));

  if (!quickWindow || quickWindow.isDestroyed()) {
    quickWindow = new BrowserWindow({
      width,
      height,
      x: Math.round(x),
      y: Math.round(y),
      frame: false,
      resizable: true,
      alwaysOnTop: true,
      skipTaskbar: true,
      backgroundColor: '#f6f8f7',
      webPreferences: {
        preload: path.resolve(__dirname, '../preload/index.js'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
      },
    });
    void quickWindow.loadFile(path.resolve(__dirname, '../renderer/quick.html'));
    quickWindow.on('blur', () => {
      if (quickWindow && !quickWindow.isDestroyed()) {
        quickWindow.hide();
      }
    });
    quickWindow.webContents.once('did-finish-load', () => {
      quickWindow?.webContents.send('quick:text', clipText);
    });
  } else {
    quickWindow.setPosition(Math.round(x), Math.round(y));
    quickWindow.show();
    quickWindow.focus();
    quickWindow.webContents.send('quick:text', clipText);
  }
}

function updateTrayMenu(): void {
  if (!tray) return;
  const st = ltManager.getStatus();
  const statusLabel = st.running
    ? 'LanguageTool aktiva (localhost:8010)'
    : 'Loka motoro (LanguageTool malŝaltita)';

  const menu = Menu.buildFromTemplate([
    { label: 'Korektilo', enabled: false },
    { label: statusLabel, enabled: false },
    { type: 'separator' },
    { label: 'Malfermi redaktilon', click: () => showEditor() },
    { label: 'Kontroli tondujon (Ctrl+Shift+E)', click: () => openQuickPopup() },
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
    const updated = { ...loadSettings(), ...patch };
    saveSettings(updated);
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
    return checkText(text, {
      mode: settings.mode,
      xSystem: settings.xSystem,
      includeStyle: settings.includeStyle,
      userDictionary: settings.userDictionary,
      ignoredRules: settings.ignoredRules,
      languageToolUrl: DEFAULT_LT_URL,
      languageToolTimeoutMs: 2500,
    });
  });

  ipcMain.handle('korektilo:copy', (_e, text: string) => {
    clipboard.writeText(text);
    return true;
  });

  ipcMain.handle('korektilo:closeQuick', () => {
    quickWindow?.hide();
  });

  ipcMain.handle('korektilo:openExternal', (_e, url: string) => {
    if (url.startsWith('https://')) {
      void shell.openExternal(url);
    }
  });
}

// Ensure single instance so port 8010 and tray icon don't duplicate
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => showEditor());

  void app.whenReady().then(async () => {
    setupIpc();
    setupTray();
    mainWindow = createMainWindow();

    // Global hotkey to check clipboard/selected text from any native app
    globalShortcut.register('CommandOrControl+Shift+E', () => {
      openQuickPopup();
    });

    // Boot bundled LanguageTool Esperanto server in the background
    void ltManager.start().then(() => {
      updateTrayMenu();
      mainWindow?.webContents.send('status:changed', ltManager.getStatus());
    });
  });

  app.on('before-quit', () => {
    isQuitting = true;
    globalShortcut.unregisterAll();
    ltManager.stop();
  });

  app.on('activate', () => showEditor());
}
