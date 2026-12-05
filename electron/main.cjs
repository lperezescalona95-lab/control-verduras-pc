const { app, BrowserWindow, ipcMain } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { autoUpdater } = require('electron-updater');
const { startLanServer, getLocalIPv4Addresses } = require('./lanServer.cjs');

let mainWindow = null;
let lanServerHandle = null;
let isShuttingDown = false;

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
}

const DEFAULT_CONFIG = {
  role: 'host',
  hostIp: '',
  port: 4789,
  userName: '',
  configured: false,
};

function getConfigPath() {
  return path.join(app.getPath('userData'), 'lan-config.json');
}

function loadConfig() {
  try {
    const cfgPath = getConfigPath();
    if (fs.existsSync(cfgPath)) {
      const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
      return { ...DEFAULT_CONFIG, ...parsed };
    }
  } catch (err) {
    console.error('Error loading lan-config.json:', err);
  }
  return { ...DEFAULT_CONFIG };
}

function saveConfigToDisk(config) {
  const cfgPath = getConfigPath();
  fs.mkdirSync(path.dirname(cfgPath), { recursive: true });
  fs.writeFileSync(cfgPath, JSON.stringify(config, null, 2), 'utf8');
}

function getNetworkInfo(config) {
  return {
    ips: getLocalIPv4Addresses(),
    port: Number(config.port) || 4789,
    serverRunning: Boolean(lanServerHandle),
    version: app.getVersion(),
    hostName: os.hostname(),
  };
}

async function stopLanServerFast() {
  if (!lanServerHandle) return;
  const handle = lanServerHandle;
  lanServerHandle = null;
  try {
    await handle.close();
  } catch (err) {
    console.error('Error stopping LAN server:', err);
  }
}

async function applyServerRole(config) {
  await stopLanServerFast();

  if (config.role === 'host') {
    try {
      lanServerHandle = await startLanServer({
        port: Number(config.port) || 4789,
        dataDir: app.getPath('userData'),
        distDir: path.join(__dirname, '..', 'dist'),
        appVersion: app.getVersion(),
      });
    } catch (err) {
      console.error('Failed to start LAN server:', err);
    }
  }
}

function emitUpdateStatus(status) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('update-status', status);
  }
}

function setupAutoUpdater() {
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;

  autoUpdater.on('checking-for-update', () => {
    emitUpdateStatus({ status: 'checking' });
  });

  autoUpdater.on('update-available', (info) => {
    emitUpdateStatus({ status: 'available', version: info.version });
  });

  autoUpdater.on('update-not-available', () => {
    emitUpdateStatus({ status: 'not-available' });
  });

  autoUpdater.on('download-progress', (progress) => {
    emitUpdateStatus({
      status: 'downloading',
      percent: Math.round(progress.percent || 0),
    });
  });

  autoUpdater.on('update-downloaded', (info) => {
    emitUpdateStatus({ status: 'downloaded', version: info.version });
  });

  autoUpdater.on('error', () => {
    // Offline or LAN-only mode: fail silently without blocking the user
    emitUpdateStatus({ status: 'offline' });
  });
}

async function checkUpdatesSafely() {
  if (!app.isPackaged) {
    emitUpdateStatus({ status: 'not-available' });
    return;
  }
  try {
    await autoUpdater.checkForUpdates();
  } catch {
    emitUpdateStatus({ status: 'offline' });
  }
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 900,
    minHeight: 620,
    autoHideMenuBar: true,
    title: 'Control Verduras',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  const devUrl = process.env.ELECTRON_DEV_URL;
  if (devUrl) {
    mainWindow.loadURL(devUrl);
  } else {
    mainWindow.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
  }
}

app.whenReady().then(async () => {
  const config = loadConfig();
  await applyServerRole(config);

  ipcMain.handle('get-config', () => loadConfig());

  ipcMain.handle('save-config', async (_event, nextConfig) => {
    const merged = {
      ...DEFAULT_CONFIG,
      ...loadConfig(),
      ...nextConfig,
      port: Number(nextConfig.port) || 4789,
    };
    saveConfigToDisk(merged);
    await applyServerRole(merged);
    return {
      config: merged,
      networkInfo: getNetworkInfo(merged),
    };
  });

  ipcMain.handle('get-network-info', () => {
    const cfg = loadConfig();
    return getNetworkInfo(cfg);
  });

  ipcMain.handle('check-for-updates', async () => {
    await checkUpdatesSafely();
  });

  ipcMain.handle('install-update', async () => {
    if (app.isPackaged) {
      isShuttingDown = true;
      await stopLanServerFast();
      for (const win of BrowserWindow.getAllWindows()) {
        win.removeAllListeners('close');
      }
      setImmediate(() => {
        autoUpdater.quitAndInstall(false, true);
      });
    }
  });

  setupAutoUpdater();
  createWindow();

  setTimeout(() => {
    checkUpdatesSafely();
  }, 4000);

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('before-quit', (event) => {
  if (lanServerHandle && !isShuttingDown) {
    event.preventDefault();
    isShuttingDown = true;
    stopLanServerFast().finally(() => {
      app.quit();
    });
  }
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
