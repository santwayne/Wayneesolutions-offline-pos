import { app, BrowserWindow, ipcMain, shell } from 'electron';
import { fork, type ChildProcess } from 'child_process';
import path from 'path';

const API_PORT = Number(process.env.POS_PORT || 4310);
const API = `http://127.0.0.1:${API_PORT}/api/v1`;
let apiProc: ChildProcess | null = null;
let quitting = false;
let restarts = 0;
let win: BrowserWindow | null = null;

async function apiHealthy(timeoutMs = 1500): Promise<boolean> {
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), timeoutMs);
    const r = await fetch(`${API}/health`, { signal: ctrl.signal });
    clearTimeout(t);
    return r.ok;
  } catch {
    return false;
  }
}

/**
 * The local API normally runs as a Windows service (see deployment/windows). If it is not running,
 * the desktop app starts it itself as a supervised child process and restarts it if it crashes.
 */
function spawnApi() {
  const entry = require.resolve('@pos/local-api/dist/server.js').replace('app.asar', 'app.asar.unpacked');
  apiProc = fork(entry, [], {
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', POS_PORT: String(API_PORT) },
    stdio: 'ignore',
  });
  apiProc.on('exit', (code) => {
    apiProc = null;
    if (quitting) return;
    restarts++;
    const delay = Math.min(30_000, 1000 * 2 ** Math.min(restarts, 5));
    console.error(`local API exited (${code}); restarting in ${delay} ms`);
    setTimeout(spawnApi, delay);
  });
  apiProc.on('message', (m: any) => {
    if (m?.type === 'ready') restarts = 0;
  });
}

async function ensureApi() {
  if (await apiHealthy()) return;
  spawnApi();
  for (let i = 0; i < 40; i++) {
    if (await apiHealthy(500)) return;
    await new Promise((r) => setTimeout(r, 250));
  }
}

function createWindow() {
  win = new BrowserWindow({
    width: 1366,
    height: 820,
    minWidth: 1100,
    minHeight: 700,
    backgroundColor: '#f4f6fb',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
    },
  });
  win.maximize();
  // The POS never navigates anywhere or opens pop-ups.
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  const dev = process.env.VITE_DEV_SERVER_URL;
  if (dev) win.loadURL(dev);
  else win.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
}

// ---------------------------------------------------------------- IPC

ipcMain.handle('api', async (_e, req: { method: string; path: string; body?: unknown; token?: string }) => {
  if (!/^\/[\w\-/?=&.%:]*$/.test(req.path) || req.path.includes('..')) return { status: 400, data: { message: 'Bad path' } };
  if (!['GET', 'POST', 'PUT', 'PATCH'].includes(req.method)) return { status: 400, data: { message: 'Bad method' } };
  try {
    const r = await fetch(API + req.path, {
      method: req.method,
      headers: { 'Content-Type': 'application/json', ...(req.token ? { Authorization: `Bearer ${req.token}` } : {}) },
      body: req.body === undefined ? undefined : JSON.stringify(req.body),
    });
    const text = await r.text();
    return { status: r.status, data: text ? JSON.parse(text) : null };
  } catch {
    return { status: 503, data: { message: 'Local billing service is not running' } };
  }
});

interface Line { text: string; align?: string; bold?: boolean; big?: boolean }
function receiptHtml(lines: Line[]) {
  const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
  const body = lines
    .map((l) => `<div style="text-align:${l.align || 'left'};font-weight:${l.bold ? 700 : 400};font-size:${l.big ? 15 : 11}px">${esc(l.text) || '&nbsp;'}</div>`)
    .join('');
  return `<!doctype html><html><head><meta charset="utf-8"><style>@page{margin:0}body{margin:4mm;width:72mm;font-family:'Courier New',monospace;white-space:pre}</style></head><body>${body}</body></html>`;
}

ipcMain.handle('print', async (_e, req: { lines: Line[]; printerName?: string }) => {
  const pw = new BrowserWindow({ show: false, webPreferences: { sandbox: true, javascript: false } });
  await pw.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(receiptHtml(req.lines)));
  return new Promise((resolve) => {
    pw.webContents.print({ silent: !!req.printerName, deviceName: req.printerName || undefined, margins: { marginType: 'none' } }, (ok, err) => {
      pw.destroy();
      resolve({ ok, error: ok ? null : err });
    });
  });
});

ipcMain.handle('printers', async () => (win ? (await win.webContents.getPrintersAsync()).map((p) => p.name) : []));
ipcMain.handle('openDataFolder', async () => {
  const dir = path.join(process.env.ProgramData || 'C:\\ProgramData', 'OfflinePOS');
  await shell.openPath(dir);
});

// ---------------------------------------------------------------- lifecycle

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (win) {
      if (win.isMinimized()) win.restore();
      win.focus();
    }
  });
  app.whenReady().then(async () => {
    await ensureApi();
    createWindow();
  });
}

app.on('before-quit', () => {
  quitting = true;
  if (apiProc) apiProc.send('shutdown');
});
app.on('window-all-closed', () => app.quit());
