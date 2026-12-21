import { app, BrowserWindow, ipcMain, shell } from 'electron';
import { ChildProcessWithoutNullStreams, spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createInterface, Interface } from 'node:readline';

interface PendingCall {
  resolve: (value: unknown) => void;
  reject: (err: Error) => void;
  timer: NodeJS.Timeout;
}

const ALLOWED_METHODS = new Set([
  'ping',
  'listDevices',
  'getDeviceInfo',
  'writePhyConfig',
  'getSecureBootStatus',
  'readPhyConfig',
  'enableSecureBoot',
  'fidoReset',
  'hsmGetDetails',
  'hsmInitialize',
  'hsmVerifyPin',
  'hsmChangePin',
  'hsmUnblockPin',
  'hsmSetOptions',
  'hsmSyncRtc',
  'hsmGetRandom',
  'hsmDeleteObject',
  'hsmImportDkekShare',
  'hsmGenerateKeypair',
  'hsmWrapKey',
  'hsmUnwrapKey',
  'oathGetStatus',
  'oathValidatePassword',
  'oathSetPassword',
  'oathCalculateOne',
  'oathPutAccount',
  'oathDeleteAccount',
  'oathReset',
  'pivGetInfo',
  'pivVerifyPin',
  'pivChangePin',
  'pivGenerateKeypair',
  'pivPutCertificate',
  'pivAuthMgmtKey',
  'openPgpGetInfo',
  'openPgpVerifyPin',
  'openPgpChangePin',
  'openPgpGenerateKeypair',
  'openPgpUpdateMetadata',
  'fidoHidGetInfo',
  'fidoHidReset',
  'fidoHidListCredentials',
  'fidoHidDeleteCredential',
  'fidoHidSetPin',
]);

class RustCoreClient {
  private proc: ChildProcessWithoutNullStreams | null = null;
  private rl: Interface | null = null;
  private pending = new Map<string, PendingCall>();
  private seq = 0;

  private resolveBinaryPath(): string {
    const ext = process.platform === 'win32' ? '.exe' : '';
    const binName = `boku_no_key_core${ext}`;

    const candidates = [
      join(process.resourcesPath, 'bin', binName),
      resolve(__dirname, '../../core/target/release', binName),
      resolve(__dirname, '../../core/target/debug', binName),
      resolve(process.cwd(), '../core/target/release', binName),
      resolve(process.cwd(), '../core/target/debug', binName),
    ];

    for (const p of candidates) {
      if (existsSync(p)) {
        return p;
      }
    }

    throw new Error(
      `找不到 Rust 核心執行檔 (${binName})。請先執行 "npm run build:core" 編譯 core 模組。`,
    );
  }

  private rejectAllPending(reason: Error) {
    for (const [id, entry] of this.pending.entries()) {
      clearTimeout(entry.timer);
      entry.reject(reason);
      this.pending.delete(id);
    }
  }

  private ensureStarted(): ChildProcessWithoutNullStreams {
    if (this.proc && !this.proc.killed && this.proc.exitCode === null) {
      return this.proc;
    }

    const binPath = this.resolveBinaryPath();
    const child = spawn(binPath, [], {
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
    });

    const rl = createInterface({ input: child.stdout });
    rl.on('line', (line) => {
      const trimmed = line.trim();
      if (!trimmed) return;
      try {
        const msg = JSON.parse(trimmed) as { id?: string };
        if (msg.id && this.pending.has(msg.id)) {
          const entry = this.pending.get(msg.id)!;
          this.pending.delete(msg.id);
          clearTimeout(entry.timer);
          entry.resolve(msg);
        }
      } catch (err) {
        console.error('[core] JSON parse error:', err, trimmed);
      }
    });

    child.stderr.on('data', (chunk) => {
      console.error('[core stderr]', chunk.toString());
    });

    child.on('exit', (code, signal) => {
      if (this.proc !== child) return;
      this.rl?.close();
      this.rl = null;
      this.proc = null;
      this.rejectAllPending(new Error(`Rust 核心異常結束 (code=${code}, signal=${signal})`));
    });

    child.on('error', (err) => {
      if (this.proc !== child) return;
      this.rl?.close();
      this.rl = null;
      this.proc = null;
      this.rejectAllPending(err);
    });

    this.rl = rl;
    this.proc = child;
    return child;
  }

  async call(method: string, params?: Record<string, unknown>, timeoutMs = 20000): Promise<unknown> {
    const id = `req-${++this.seq}`;
    if (!ALLOWED_METHODS.has(method)) {
      return {
        id,
        ok: false,
        error: `不允許的核心指令: ${method}`,
        apduLog: [],
      };
    }

    try {
      const proc = this.ensureStarted();
      const payload = params ? { id, method, params } : { id, method };

      return await new Promise((resolvePromise, rejectPromise) => {
        const timer = setTimeout(() => {
          this.pending.delete(id);
          // Recycle sidecar on timeout so a wedged PC/SC call never blocks future requests
          this.dispose();
          rejectPromise(new Error(`核心操作逾時 (${method})`));
        }, timeoutMs);

        this.pending.set(id, {
          resolve: resolvePromise,
          reject: rejectPromise,
          timer,
        });

        proc.stdin.write(`${JSON.stringify(payload)}\n`, (err) => {
          if (err) {
            clearTimeout(timer);
            this.pending.delete(id);
            rejectPromise(err);
          }
        });
      });
    } catch (err) {
      return {
        id,
        ok: false,
        error: err instanceof Error ? err.message : String(err),
        apduLog: [],
      };
    }
  }

  dispose() {
    this.rl?.close();
    this.rl = null;
    if (this.proc && !this.proc.killed) {
      try {
        this.proc.stdin.end();
      } catch {
        // ignore
      }
      const target = this.proc;
      const killTimer = setTimeout(() => {
        if (!target.killed && target.exitCode === null) {
          target.kill();
        }
      }, 300);
      killTimer.unref();
    }
    this.proc = null;
  }
}

const coreClient = new RustCoreClient();
let mainWindow: BrowserWindow | null = null;

function createMainWindow() {
  mainWindow = new BrowserWindow({
    width: 1160,
    height: 780,
    minWidth: 920,
    minHeight: 620,
    backgroundColor: '#242933',
    title: 'PicoKeys Config GUI',
    icon: join(__dirname, '../dist/icon.png'),
    autoHideMenuBar: true,
    titleBarStyle: 'hidden',
    titleBarOverlay: {
      color: '#242933',
      symbolColor: '#cbd5e1',
      height: 44,
    },
    webPreferences: {
      preload: join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  const devUrl = process.env.VITE_DEV_SERVER_URL;

  // Hardening: deny unexpected popups and block navigation to arbitrary external origins
  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  mainWindow.webContents.on('will-navigate', (event, url) => {
    const allowedDev = devUrl && url.startsWith(devUrl);
    if (!allowedDev && !url.startsWith('file://')) {
      event.preventDefault();
    }
  });

  if (devUrl) {
    mainWindow.loadURL(devUrl);
  } else {
    mainWindow.loadFile(join(__dirname, '../dist/index.html'));
  }

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

// Enforce single instance so multiple windows don't fight over PC/SC handles
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  const SLOW_METHODS = new Set([
    'fidoReset',
    'fidoHidReset',
    'hsmGenerateKeypair',
    'pivGenerateKeypair',
    'openPgpGenerateKeypair',
  ]);

  ipcMain.handle('core:call', async (_event, method: string, params?: Record<string, unknown>) => {
    const timeoutMs =
      method === 'listDevices' ? 45000 : SLOW_METHODS.has(method) ? 60000 : 25000;
    return coreClient.call(method, params, timeoutMs);
  });

  ipcMain.handle(
    'ui:setTitleBar',
    (_event, theme: { color?: unknown; symbolColor?: unknown }) => {
      const hexColor = /^#[0-9a-fA-F]{6}$/;
      if (
        typeof theme?.color !== 'string' ||
        typeof theme?.symbolColor !== 'string' ||
        !hexColor.test(theme.color) ||
        !hexColor.test(theme.symbolColor)
      ) {
        return false;
      }
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.setBackgroundColor(theme.color);
        if (typeof mainWindow.setTitleBarOverlay === 'function') {
          mainWindow.setTitleBarOverlay({
            color: theme.color,
            symbolColor: theme.symbolColor,
            height: 44,
          });
        }
      }
      return true;
    },
  );

  const ALLOWED_EXTERNAL_URLS = new Set([
    'https://webauthn.io/profile',
    'https://www.picokeys.com/',
  ]);

  ipcMain.handle('ui:openExternalLink', async (_event, url: unknown) => {
    if (typeof url === 'string' && ALLOWED_EXTERNAL_URLS.has(url)) {
      await shell.openExternal(url);
      return true;
    }
    return false;
  });

  ipcMain.handle('ui:openSecurityKeySettings', async () => {
    if (process.platform === 'win32') {
      await shell.openExternal('ms-settings:signinoptions-securitykey');
      return true;
    }
    return false;
  });

  ipcMain.handle('ui:relaunchAsAdmin', async () => {
    if (process.platform !== 'win32') {
      return false;
    }

    const portableExe = process.env.PORTABLE_EXECUTABLE_FILE;
    const targetExe = portableExe || process.execPath;
    const quotePs = (s: string) => `'${s.replace(/'/g, "''")}'`;
    const extraArgs =
      !portableExe && process.defaultApp && process.argv.length >= 2
        ? [resolve(process.argv[1])]
        : [];
    const argList = extraArgs.length
      ? ` -ArgumentList ${extraArgs.map(quotePs).join(',')}`
      : '';
    const workDir = portableExe
      ? quotePs(process.env.PORTABLE_EXECUTABLE_DIR || process.cwd())
      : quotePs(process.cwd());

    // Run synchronously so Windows shows the UAC prompt immediately while the app is still alive.
    // Release the single-instance lock beforehand so the elevated instance doesn't exit immediately.
    const psCommand = `try { Start-Process -FilePath ${quotePs(targetExe)}${argList} -WorkingDirectory ${workDir} -Verb RunAs -ErrorAction Stop; exit 0 } catch { exit 1 }`;

    app.releaseSingleInstanceLock();
    const ok = await new Promise<boolean>((resolvePromise) => {
      const child = spawn('powershell.exe', ['-NoProfile', '-Command', psCommand], {
        stdio: 'ignore',
      });
      child.on('error', () => resolvePromise(false));
      child.on('exit', (code) => resolvePromise(code === 0));
    });

    if (ok) {
      coreClient.dispose();
      app.quit();
      return true;
    }

    // User cancelled UAC or launch failed — keep the current window alive
    app.requestSingleInstanceLock();
    return false;
  });

  app.whenReady().then(() => {
    createMainWindow();

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) {
        createMainWindow();
      }
    });
  });

  app.on('window-all-closed', () => {
    coreClient.dispose();
    if (process.platform !== 'darwin') {
      app.quit();
    }
  });

  app.on('before-quit', () => {
    coreClient.dispose();
  });
}
