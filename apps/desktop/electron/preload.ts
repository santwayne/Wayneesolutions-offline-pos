import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('pos', {
  isElectron: true,
  request: (method: string, path: string, body?: unknown, token?: string) => ipcRenderer.invoke('api', { method, path, body, token }),
  print: (lines: unknown[], printerName?: string) => ipcRenderer.invoke('print', { lines, printerName }),
  listPrinters: () => ipcRenderer.invoke('printers'),
  openDataFolder: () => ipcRenderer.invoke('openDataFolder'),
});
