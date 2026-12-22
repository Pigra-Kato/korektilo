import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('korektilo', {
  getSettings: () => ipcRenderer.invoke('korektilo:getSettings'),
  updateSettings: (patch: Record<string, unknown>) => ipcRenderer.invoke('korektilo:updateSettings', patch),
  addWord: (word: string) => ipcRenderer.invoke('korektilo:addWord', word),
  removeWord: (word: string) => ipcRenderer.invoke('korektilo:removeWord', word),
  ignoreRule: (ruleId: string) => ipcRenderer.invoke('korektilo:ignoreRule', ruleId),
  getStatus: () => ipcRenderer.invoke('korektilo:getStatus'),
  check: (text: string) => ipcRenderer.invoke('korektilo:check', text),
  copy: (text: string) => ipcRenderer.invoke('korektilo:copy', text),
  openExternal: (url: string) => ipcRenderer.invoke('korektilo:openExternal', url),
  onStatusChanged: (cb: (status: unknown) => void) => {
    ipcRenderer.on('status:changed', (_e, status) => cb(status));
  },
  onSettingsChanged: (cb: (settings: unknown) => void) => {
    ipcRenderer.on('settings:changed', (_e, settings) => cb(settings));
  },
});
