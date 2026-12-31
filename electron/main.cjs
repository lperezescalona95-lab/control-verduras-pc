const { app, BrowserWindow, ipcMain, Tray, Menu, nativeImage, dialog } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const zlib = require('zlib');
const { autoUpdater } = require('electron-updater');
const { startLanServer, getLocalIPv4Addresses } = require('./lanServer.cjs');
const { readA2Folder } = require('./a2Reader.cjs');

let mainWindow = null;
let lanServerHandle = null;
let tray = null;
let forceQuit = false;
let isShuttingDown = false;
let isInstallingUpdate = false;

// Preservar los datos existentes al renombrar la app de "Control Verduras" a "MINI SISTEMA"
try {
  const appDataDir = app.getPath('appData');
  const currentUserData = app.getPath('userData');
  const hasDataInDir = (dir) =>
    fs.existsSync(path.join(dir, 'mercado-data.json')) ||
    fs.existsSync(path.join(dir, 'lan-config.json'));

  if (!hasDataInDir(currentUserData)) {
    const legacyCandidates = [
      path.join(appDataDir, 'Control Verduras'),
      path.join(appDataDir, 'mercado-verduras'),
    ];
    for (const candidate of legacyCandidates) {
      if (hasDataInDir(candidate)) {
        app.setPath('userData', candidate);
        break;
      }
    }
  }
} catch {
  // continuar con la ruta por defecto
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (!mainWindow.isVisible()) mainWindow.show();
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
  minimizeToTray: true,
  lastA2Folder: '',
};

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    c ^= buf[i];
    for (let k = 0; k < 8; k += 1) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function createTrayImage() {
  const size = 32;
  const raw = Buffer.alloc(size * (1 + size * 4));
  const cx = (size - 1) / 2;
  const cy = (size - 1) / 2;

  for (let y = 0; y < size; y += 1) {
    const rowStart = y * (1 + size * 4);
    raw[rowStart] = 0; // PNG filter type 0
    for (let x = 0; x < size; x += 1) {
      const idx = rowStart + 1 + x * 4;
      const dx = x - cx;
      const dy = y - cy;
      const dist = Math.sqrt(dx * dx + dy * dy);

      if (dist <= 14.2) {
        // Leaf-like white mark inside emerald circle
        const leafNorm = Math.abs(dx + dy * 0.45) + Math.abs(dx - dy * 0.85) * 0.35;
        const insideLeaf = dist < 7.5 && leafNorm < 5.2;
        if (insideLeaf) {
          raw[idx] = 240;
          raw[idx + 1] = 253;
          raw[idx + 2] = 244;
          raw[idx + 3] = 255;
        } else {
          // Emerald-600 (#059669)
          raw[idx] = 5;
          raw[idx + 1] = 150;
          raw[idx + 2] = 105;
          raw[idx + 3] = 255;
        }
      } else {
        raw[idx] = 0;
        raw[idx + 1] = 0;
        raw[idx + 2] = 0;
        raw[idx + 3] = 0;
      }
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const idat = zlib.deflateSync(raw);
  const pngBuffer = Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);

  return nativeImage.createFromBuffer(pngBuffer);
}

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

function showMainWindow() {
  if (!mainWindow) {
    createWindow();
    return;
  }
  if (!mainWindow.isVisible()) mainWindow.show();
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.focus();
}

function destroyTray() {
  if (tray) {
    try {
      tray.destroy();
    } catch {
      // ignore
    }
    tray = null;
  }
}

function syncTray(config) {
  const shouldUseTray = config.role === 'host' && config.minimizeToTray !== false;
  if (!shouldUseTray) {
    destroyTray();
    return;
  }

  if (!tray) {
    const icon = createTrayImage();
    tray = new Tray(icon);
    tray.setToolTip('MINI SISTEMA — Servidor LAN activo');
    tray.on('click', () => showMainWindow());
    tray.on('double-click', () => showMainWindow());
  }

  const contextMenu = Menu.buildFromTemplate([
    {
      label: 'Abrir MINI SISTEMA',
      click: () => showMainWindow(),
    },
    {
      label: `Servidor LAN activo (puerto ${Number(config.port) || 4789})`,
      enabled: false,
    },
    { type: 'separator' },
    {
      label: 'Salir completamente',
      click: () => {
        forceQuit = true;
        destroyTray();
        app.quit();
      },
    },
  ]);
  tray.setContextMenu(contextMenu);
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

  syncTray(config);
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
    title: 'MINI SISTEMA',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  mainWindow.on('close', (event) => {
    const cfg = loadConfig();
    if (!forceQuit && !isShuttingDown && cfg.role === 'host' && cfg.minimizeToTray !== false) {
      event.preventDefault();
      mainWindow.hide();
    }
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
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

  ipcMain.handle('select-a2-folder', async (_event, defaultPath) => {
    const cfg = loadConfig();
    if (cfg.role !== 'host' || !lanServerHandle) {
      throw new Error('Solo la PC Principal (Servidor) puede actualizar la data.');
    }
    const initialPath =
      typeof defaultPath === 'string' && defaultPath.trim() && fs.existsSync(defaultPath.trim())
        ? defaultPath.trim()
        : undefined;
    const result = await dialog.showOpenDialog(mainWindow, {
      title: 'Seleccionar carpeta con archivos de datos',
      defaultPath: initialPath,
      properties: ['openDirectory'],
    });
    if (result.canceled || !result.filePaths || result.filePaths.length === 0) {
      return { canceled: true, folderPath: '' };
    }
    return { canceled: false, folderPath: result.filePaths[0] };
  });

  ipcMain.handle('import-a2-folder', async (_event, payload) => {
    const cfg = loadConfig();
    if (cfg.role !== 'host' || !lanServerHandle) {
      throw new Error('Solo la PC Principal (Servidor) puede actualizar la data.');
    }

    const folderPath = payload && typeof payload.folderPath === 'string' ? payload.folderPath.trim() : '';
    const storeId =
      payload && typeof payload.storeId === 'string' && payload.storeId.trim()
        ? payload.storeId.trim()
        : 'europa';
    if (!folderPath) {
      throw new Error('No se seleccionó ninguna carpeta.');
    }

    const parsed = readA2Folder(folderPath);
    if (storeId === 'europa') {
      const mergedCfg = {
        ...DEFAULT_CONFIG,
        ...cfg,
        lastA2Folder: folderPath,
      };
      saveConfigToDisk(mergedCfg);
    }

    // En PC Principal (Servidor): importar catalogo + ventas + compras directo en la tienda elegida
    const imported = lanServerHandle.importA2Catalog({
      storeId,
      folderPath,
      items: parsed.items,
      meta: parsed.meta,
      sales: parsed.sales,
      purchases: parsed.purchases,
    });
    return {
      ok: true,
      storeId: imported.storeId || storeId,
      stores: imported.stores || [],
      meta: imported.meta,
      salesMeta: imported.salesMeta || null,
      purchasesMeta: imported.purchasesMeta || null,
      verdurasItems: imported.verdurasItems,
      comparisonsUpdated: Boolean(imported.comparisonsUpdated),
      lastA2Folder: folderPath,
    };
  });

  ipcMain.handle('check-for-updates', async () => {
    await checkUpdatesSafely();
  });

  ipcMain.handle('install-update', async () => {
    if (app.isPackaged) {
      forceQuit = true;
      isShuttingDown = true;
      isInstallingUpdate = true;
      destroyTray();
      await stopLanServerFast();
      for (const win of BrowserWindow.getAllWindows()) {
        win.removeAllListeners('close');
        win.hide();
      }
      setImmediate(() => {
        autoUpdater.quitAndInstall(true, true);
        for (const win of BrowserWindow.getAllWindows()) {
          if (!win.isDestroyed()) {
            win.destroy();
          }
        }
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
  forceQuit = true;
  destroyTray();
  if (lanServerHandle && !isShuttingDown) {
    event.preventDefault();
    isShuttingDown = true;
    stopLanServerFast().finally(() => {
      app.quit();
    });
  }
});

app.on('window-all-closed', () => {
  if (isInstallingUpdate) {
    return;
  }
  const cfg = loadConfig();
  if (!forceQuit && cfg.role === 'host' && cfg.minimizeToTray !== false) {
    return;
  }
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
