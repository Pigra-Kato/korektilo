import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('korektilo', {
  getSettings: () => ipcRenderer.invoke('korektilo:getSettings'),
  updateSettings: (patch: Record<string, unknown>) => ipcRenderer.invoke('korektilo:updateSettings', patch),
  addWord: (word: string) => ipcRenderer.invoke('korektilo:addWord', word),
  ignoreRule: (ruleId: string) => ipcRenderer.invoke('korektilo:ignoreRule', ruleId),
  getStatus: () => ipcRenderer.invoke('korektilo:getStatus'),
  check: (text: string) => ipcRenderer.invoke('korektilo:check', text),
  copy: (text: string) => ipcRenderer.invoke('korektilo:copy', text),
  closeQuick: () => ipcRenderer.invoke('korektilo:closeQuick'),
  openExternal: (url: string) => ipcRenderer.invoke('korektilo:openExternal', url),
  onStatusChanged: (cb: (status: unknown) => void) => {
    ipcRenderer.on('status:changed', (_e, status) => cb(status));
  },
  onQuickText: (cb: (text: string) => void) => {
    ipcRenderer.on('quick:text', (_e, text: string) => cb(text));
  },
});
