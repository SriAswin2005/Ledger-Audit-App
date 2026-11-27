'use strict';

/**
 * src/ipc/ipc-config.js
 * ─────────────────────────────────────────────────────────────────────────────
 * IPC handlers for configuration, API status, cache, quota, and update system.
 *
 * Registered channels
 * -------------------
 *   get-config              → returns the current config object
 *   save-config             → persists a new config and reinitialises ApiManager
 *   get-resilience-status   → returns cache + quota + provider status snapshot
 *   clear-cache             → deletes all on-disk cached AI responses
 *   reset-quota             → resets today's API call counters
 *   get-device-id           → returns the persistent device UUID
 *   open-external-url       → opens a URL in the system browser (https:// only)
 *   check-provider-health   → pings the Gemini API and returns latency
 *
 * Usage
 * -----
 *   const { registerConfigIpc } = require('./src/ipc/ipc-config');
 *   registerConfigIpc({ ipcMain, configManager, getApiManager, initApiManager, mainWindow, shell });
 */

/**
 * Register all config/status/update IPC handlers.
 *
 * @param {{
 *   ipcMain:       Electron.IpcMain,
 *   configManager: object,          from src/config-manager.js
 *   getApiManager: () => object,    returns the current apiManager instance
 *   initApiManager: (cb) => void,   creates/reinitialises the apiManager
 *   mainWindow:    Electron.BrowserWindow,
 *   shell:         Electron.Shell
 * }} deps
 */
function registerConfigIpc({ ipcMain, configManager, getApiManager, initApiManager, mainWindow, shell }) {

  // ── get-config ──────────────────────────────────────────────────────────────
  // Returns the full persisted config object to the renderer.
  ipcMain.handle('get-config', () => {
    return configManager.loadConfig();
  });

  // ── save-config ─────────────────────────────────────────────────────────────
  // Persists the new config and immediately reinitialises the ApiManager so the
  // new keys/settings take effect without restarting the app.
  ipcMain.handle('save-config', (event, newConfig) => {
    configManager.saveConfig(newConfig);
    initApiManager((msg) => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('audit-status', msg);
      }
    });
    return { success: true };
  });

  // ── get-resilience-status ────────────────────────────────────────────────────
  // Returns a snapshot of cache stats, quota usage, and current provider state.
  ipcMain.handle('get-resilience-status', () => {
    let mgr = getApiManager();
    if (!mgr) {
      initApiManager(() => {});
      mgr = getApiManager();
    }
    return mgr.getStatus();
  });

  // ── clear-cache ──────────────────────────────────────────────────────────────
  // Deletes all .json files in the response-cache directory.
  ipcMain.handle('clear-cache', () => {
    let mgr = getApiManager();
    if (!mgr) { initApiManager(() => {}); mgr = getApiManager(); }
    mgr.clearCache();
    return { success: true };
  });

  // ── reset-quota ──────────────────────────────────────────────────────────────
  // Resets today's API call counters. Historical totals are preserved.
  ipcMain.handle('reset-quota', () => {
    let mgr = getApiManager();
    if (!mgr) { initApiManager(() => {}); mgr = getApiManager(); }
    mgr.resetQuota();
    return { success: true };
  });

  // ── get-device-id ────────────────────────────────────────────────────────────
  // Returns the persistent device UUID (set on first launch, stored in userData).
  ipcMain.handle('get-device-id', () => {
    return global._deviceId || null;
  });

  // ── open-external-url ────────────────────────────────────────────────────────
  // Opens a URL in the user's default browser. Only https:// and http:// are
  // accepted to prevent arbitrary shell execution.
  ipcMain.handle('open-external-url', (event, url) => {
    if (url && (url.startsWith('https://') || url.startsWith('http://'))) {
      shell.openExternal(url);
    }
  });

  // ── check-provider-health ────────────────────────────────────────────────────
  // Sends a lightweight ping to the Gemini API and returns latency in ms.
  ipcMain.handle('check-provider-health', async () => {
    let mgr = getApiManager();
    if (!mgr) { initApiManager(() => {}); mgr = getApiManager(); }
    return await mgr.checkHealth();
  });
}

module.exports = { registerConfigIpc };
