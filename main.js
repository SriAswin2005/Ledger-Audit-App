/**
 * Ledger Desktop App v5.3 — Main Process
 * Entry point for the Electron main process.
 * IPC handlers are registered from src/ipc/. Utilities live in src/utils/.
 */

'use strict';

const { app, BrowserWindow, ipcMain, shell, Menu } = require('electron');
const path = require('path');

// ---------------------------------------------------------------------------
// Directory Configuration
// ---------------------------------------------------------------------------
// All user data is stored under Electron's userData path (OS-managed, survives
// app updates, and is separated from the install directory).

const EXTRACTED_DIR   = path.join(app.getPath('userData'), 'extracted_jsons');
const UNPROCESSED_DIR = path.join(app.getPath('userData'), 'unprocessed_images');
const CACHE_DIR       = path.join(app.getPath('userData'), 'response-cache');
const QUOTA_FILE      = path.join(app.getPath('userData'), 'quota-v5.json');

// Create required directories on first run
const fs = require('fs');
[EXTRACTED_DIR, UNPROCESSED_DIR, CACHE_DIR].forEach(dir => {
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
});

// ---------------------------------------------------------------------------
// Module References (lazy-loaded after app is ready)
// ---------------------------------------------------------------------------
// These are populated in initModules() once Electron's 'app' is ready.
let ApiManager    = null;
let configManager = null;
let apiManager    = null;  // current ApiManager instance

/** Load all src/ modules (called once Electron is ready). */
function initModules() {
  ApiManager    = require('./src/api-manager');
  configManager = require('./src/config-manager');
}

/**
 * Create (or replace) the ApiManager instance.
 * Called on first use and whenever config is saved.
 *
 * @param {(msg: string) => void} onStatusUpdate - callback for audit-status messages
 */
function initApiManager(onStatusUpdate) {
  const config = configManager.loadConfig();
  apiManager = new ApiManager({
    config,
    cacheDir:  CACHE_DIR,
    quotaFile: QUOTA_FILE,
    onStatusUpdate
  });
}

/** Returns the current ApiManager instance (may be null before first use). */
function getApiManager() { return apiManager; }

// ---------------------------------------------------------------------------
// App Lifecycle
// ---------------------------------------------------------------------------

// Remove the native menu bar (File / Edit / View / Window / Help)
app.on('ready', () => {
  Menu.setApplicationMenu(null);

  // Run the one-time folder structure migration 2 seconds after startup
  // (non-blocking — runs in the background after the window appears)
  setTimeout(() => {
    const { migrateFolderStructure } = require('./src/utils/folder-migrate');
    migrateFolderStructure(EXTRACTED_DIR);
  }, 2000);
});

// ---------------------------------------------------------------------------
// Window Creation
// ---------------------------------------------------------------------------
let mainWindow;

function createWindow() {
  const isDev = process.argv.includes('--dev');

  mainWindow = new BrowserWindow({
    width:  1400,
    height: 880,
    minWidth:  1100,
    minHeight: 700,
    webPreferences: {
      preload:          path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration:  false
    },
    title:           'Ledger AI',
    backgroundColor: '#0a0f1e',
    show:            false
  });

  mainWindow.loadFile('index.html');
  if (isDev) mainWindow.webContents.openDevTools();

  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
    // Heartbeat + update check — runs entirely in the background
    runStartupChecks();
  });
}

/**
 * Send a device heartbeat to Supabase and check for a new app version.
 * Any network failure is silently ignored — this is best-effort only.
 */
async function runStartupChecks() {
  try {
    const { generateOrLoadDeviceId, sendHeartbeat, checkForUpdate } =
      require('./src/update-checker');
    const currentVersion = app.getVersion();

    const deviceId = generateOrLoadDeviceId();
    global._deviceId = deviceId; // cached for the get-device-id IPC handler

    const [, updateResult] = await Promise.all([
      sendHeartbeat(deviceId, currentVersion),
      checkForUpdate(currentVersion, deviceId),
    ]);

    if (updateResult && mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('update-status', updateResult);
    }
  } catch (_) { /* never propagate — startup checks are best-effort */ }
}

// ---------------------------------------------------------------------------
// IPC Registration
// ---------------------------------------------------------------------------
// Each IPC module exports a register*() function and receives only the
// dependencies it needs (explicit injection, no global state leakage).

function registerAllIpc() {
  const { registerConfigIpc }   = require('./src/ipc/ipc-config');
  const { registerFileOpsIpc }  = require('./src/ipc/ipc-file-ops');
  const { registerBillsIpc }    = require('./src/ipc/ipc-bills');
  const { registerAuditIpc }    = require('./src/ipc/ipc-audit');
  const { dialog }              = require('electron');

  registerConfigIpc({
    ipcMain, configManager,
    getApiManager, initApiManager,
    mainWindow, shell
  });

  registerFileOpsIpc({
    ipcMain, dialog, shell, mainWindow,
    EXTRACTED_DIR, UNPROCESSED_DIR
  });

  registerBillsIpc({
    ipcMain, EXTRACTED_DIR
  });

  registerAuditIpc({
    ipcMain, getApiManager, initApiManager,
    UNPROCESSED_DIR
  });
}

// ---------------------------------------------------------------------------
// Electron App Events
// ---------------------------------------------------------------------------

app.whenReady().then(() => {
  initModules();
  registerAllIpc();
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
