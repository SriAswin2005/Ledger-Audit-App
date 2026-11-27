'use strict';

const fs   = require('fs');
const path = require('path');

/**
 * src/ipc/ipc-file-ops.js
 * ─────────────────────────────────────────────────────────────────────────────
 * IPC handlers for all file-system operations exposed to the renderer.
 *
 * Registered channels
 * -------------------
 *   open-output-folder        → open the extracted_jsons dir (or a specific subfolder) in Explorer
 *   select-files              → open a file-picker dialog for images/PDFs
 *   read-image-base64         → read a file from disk and return a base64 data-URL
 *   save-captured-image       → save a base64 JPEG from the camera to unprocessed_images/
 *   delete-file               → delete a file from disk
 *   import-image-to-workspace → open a file picker, copy the chosen image into unprocessed_images/
 *
 * Usage
 * -----
 *   const { registerFileOpsIpc } = require('./src/ipc/ipc-file-ops');
 *   registerFileOpsIpc({ ipcMain, dialog, shell, mainWindow, EXTRACTED_DIR, UNPROCESSED_DIR });
 */

/**
 * Register all file-operation IPC handlers.
 *
 * @param {{
 *   ipcMain:        Electron.IpcMain,
 *   dialog:         Electron.Dialog,
 *   shell:          Electron.Shell,
 *   mainWindow:     Electron.BrowserWindow,
 *   EXTRACTED_DIR:  string,   absolute path to the extracted_jsons folder
 *   UNPROCESSED_DIR: string,  absolute path to the unprocessed_images folder
 * }} deps
 */
function registerFileOpsIpc({ ipcMain, dialog, shell, mainWindow, EXTRACTED_DIR, UNPROCESSED_DIR }) {

  // ── open-output-folder ───────────────────────────────────────────────────────
  // Opens `targetPath` (if provided and valid) or the default EXTRACTED_DIR in
  // the system file explorer. Creates the directory if it does not yet exist.
  ipcMain.handle('open-output-folder', async (event, targetPath) => {
    try {
      let dirToOpen = EXTRACTED_DIR;

      // If the caller passes a specific file path (e.g. from the editor pane),
      // open that file's containing directory instead of the root.
      if (targetPath && fs.existsSync(targetPath)) {
        const stat = fs.statSync(targetPath);
        dirToOpen = stat.isDirectory() ? targetPath : path.dirname(targetPath);
      }

      if (!fs.existsSync(dirToOpen)) {
        fs.mkdirSync(dirToOpen, { recursive: true });
      }

      await shell.openPath(dirToOpen);
      return true;
    } catch (err) {
      console.error('[FileOps] Failed to open output folder:', err);
      return false;
    }
  });

  // ── select-files ─────────────────────────────────────────────────────────────
  // Opens the native file-picker allowing multiple files (JPG, PNG, PDF).
  // Returns an array of { name, path, type, size } objects, or [] if cancelled.
  ipcMain.handle('select-files', async () => {
    const result = await dialog.showOpenDialog(mainWindow, {
      properties: ['openFile', 'multiSelections'],
      filters: [{ name: 'Images & PDFs', extensions: ['jpg', 'jpeg', 'png', 'pdf'] }]
    });

    if (result.canceled) return [];

    return result.filePaths.map(filePath => {
      const ext = path.extname(filePath).toLowerCase();
      return {
        name: path.basename(filePath),
        path: filePath,
        type: ext === '.pdf' ? 'pdf' : 'image',
        size: fs.statSync(filePath).size
      };
    });
  });

  // ── read-image-base64 ────────────────────────────────────────────────────────
  // Reads a file from disk and returns a base64 data-URL string.
  // Returns an empty string if the file does not exist or cannot be read.
  ipcMain.handle('read-image-base64', (event, filePath) => {
    if (!fs.existsSync(filePath)) return '';
    try {
      const ext = path.extname(filePath).toLowerCase();
      let mimeType = 'image/jpeg';
      if (ext === '.png') mimeType = 'image/png';
      else if (ext === '.pdf') mimeType = 'application/pdf';

      const data = fs.readFileSync(filePath).toString('base64');
      return `data:${mimeType};base64,${data}`;
    } catch (e) {
      return '';
    }
  });

  // ── save-captured-image ──────────────────────────────────────────────────────
  // Saves a raw base64 JPEG string (from the webcam canvas) into the
  // unprocessed_images/ folder and returns the resulting file object.
  ipcMain.handle('save-captured-image', (event, base64Data) => {
    const filename = `capture_${Date.now()}.jpg`;
    const filePath = path.join(UNPROCESSED_DIR, filename);
    const buffer   = Buffer.from(base64Data, 'base64');
    fs.writeFileSync(filePath, buffer);
    return { name: filename, path: filePath, type: 'image', size: buffer.length };
  });

  // ── delete-file ──────────────────────────────────────────────────────────────
  // Deletes a file from disk. Returns true on success (or if the file is already
  // gone), false on error.
  ipcMain.handle('delete-file', (event, filePath) => {
    if (fs.existsSync(filePath)) {
      try { fs.unlinkSync(filePath); return true; } catch (e) { return false; }
    }
    return true; // already absent — treat as success
  });

  // ── import-image-to-workspace ────────────────────────────────────────────────
  // Opens a file picker for a single image, copies it into unprocessed_images/
  // with a timestamped filename, and returns the resulting file object.
  // Returns null if the user cancels.
  ipcMain.handle('import-image-to-workspace', async () => {
    const result = await dialog.showOpenDialog(mainWindow, {
      properties: ['openFile'],
      filters: [{ name: 'Images', extensions: ['jpg', 'jpeg', 'png'] }],
      title: 'Import Image to Workspace'
    });

    if (result.canceled || result.filePaths.length === 0) return null;

    const srcPath  = result.filePaths[0];
    const ext      = path.extname(srcPath).toLowerCase();
    const filename = `imported_${Date.now()}${ext}`;
    const destPath = path.join(UNPROCESSED_DIR, filename);

    fs.copyFileSync(srcPath, destPath);
    return { name: filename, path: destPath, type: 'image', size: fs.statSync(destPath).size };
  });
}

module.exports = { registerFileOpsIpc };
