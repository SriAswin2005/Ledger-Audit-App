const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('api', {
  // Configuration
  getConfig: () => ipcRenderer.invoke('get-config'),
  saveConfig: (config) => ipcRenderer.invoke('save-config', config),

  // Status / resilience controls
  getResilienceStatus: () => ipcRenderer.invoke('get-resilience-status'),
  clearCache: () => ipcRenderer.invoke('clear-cache'),
  resetQuota: () => ipcRenderer.invoke('reset-quota'),
  checkProviderHealth: () => ipcRenderer.invoke('check-provider-health'),

  // File operations
  selectFiles: () => ipcRenderer.invoke('select-files'),
  saveCapturedImage: (base64Data) => ipcRenderer.invoke('save-captured-image', base64Data),
  readImageBase64: (filePath) => ipcRenderer.invoke('read-image-base64', filePath),
  deleteFile: (filePath) => ipcRenderer.invoke('delete-file', filePath),
  openOutputFolder: (targetPath) => ipcRenderer.invoke('open-output-folder', targetPath),
  importImageToWorkspace: () => ipcRenderer.invoke('import-image-to-workspace'),

  // Audit
  runAudit: (fileObjects) => ipcRenderer.invoke('run-audit', fileObjects),

  // Bill management
  saveProcessedBill: (billData) => ipcRenderer.invoke('save-processed-bill', billData),
  loadProcessedBills: () => ipcRenderer.invoke('load-processed-bills'),

  // Update system
  getDeviceId: () => ipcRenderer.invoke('get-device-id'),
  openExternalUrl: (url) => ipcRenderer.invoke('open-external-url', url),

  // Event listeners
  onAuditStatus: (callback) => {
    const handler = (event, message) => callback(message);
    ipcRenderer.on('audit-status', handler);
    return () => ipcRenderer.removeListener('audit-status', handler);
  },
  onResilienceUpdate: (callback) => {
    const handler = (event, data) => callback(data);
    ipcRenderer.on('resilience-update', handler);
    return () => ipcRenderer.removeListener('resilience-update', handler);
  },
  onUpdateStatus: (callback) => {
    const handler = (event, data) => callback(data);
    ipcRenderer.on('update-status', handler);
    return () => ipcRenderer.removeListener('update-status', handler);
  },
});
