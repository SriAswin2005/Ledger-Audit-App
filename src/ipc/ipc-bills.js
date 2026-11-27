'use strict';

const fs   = require('fs');
const path = require('path');

/**
 * src/ipc/ipc-bills.js
 * ─────────────────────────────────────────────────────────────────────────────
 * IPC handlers for bill persistence: saving extracted bills to disk and
 * loading them back into the workspace sidebar.
 *
 * Folder Hierarchy
 * ────────────────
 *   extracted_jsons/
 *     <1000-range>/      e.g. "2000-2999"
 *       <100-range>/     e.g. "2000-2099"
 *         bill_2045_01-01-2025.json
 *         bill_2045_01-01-2025.pdf   (source scan, if available)
 *
 * Registered channels
 * -------------------
 *   save-processed-bill  → persist a single bill object + optional source PDF
 *   load-processed-bills → recursively read all bill JSONs and return a list
 *
 * Usage
 * -----
 *   const { registerBillsIpc } = require('./src/ipc/ipc-bills');
 *   registerBillsIpc({ ipcMain, EXTRACTED_DIR });
 */

/**
 * Register bill-persistence IPC handlers.
 *
 * @param {{
 *   ipcMain:       Electron.IpcMain,
 *   EXTRACTED_DIR: string   absolute path to the extracted_jsons root folder
 * }} deps
 */
function registerBillsIpc({ ipcMain, EXTRACTED_DIR }) {

  // ── save-processed-bill ──────────────────────────────────────────────────────
  // Saves a single bill object to disk.
  //
  // Steps:
  //  1. Compute the two-level folder from the numeric bill number.
  //  2. Copy the temporary source PDF (if any) into the final folder.
  //  3. Write the bill JSON (stripping _tmp_source_path before saving).
  //  4. Return { success, path, filename } or { success: false, error }.
  ipcMain.handle('save-processed-bill', async (event, billData) => {
    try {
      const billNum  = billData.bill_number;
      const billDate = billData.date
        ? billData.date.trim().replace(/[\\/:*?"<>|]/g, '_')
        : 'unknown_date';

      // ── Compute two-level folder hierarchy ──────────────────────────────────
      // Level 1 (1000-range):  e.g. "2000-2999"
      // Level 2 (100-range):   e.g. "2000-2099"
      // Bills without a valid number go into "unknown/unknown".
      let parentFolder = 'unknown';
      let childFolder  = 'unknown';

      if (billNum !== null && billNum !== undefined && String(billNum).trim() !== '') {
        const numVal = parseInt(String(billNum).trim(), 10);
        if (!isNaN(numVal)) {
          const hundredLower  = Math.floor(numVal / 100) * 100;
          const thousandLower = Math.floor(numVal / 1000) * 1000;
          parentFolder = `${thousandLower}-${thousandLower + 999}`;
          childFolder  = `${hundredLower}-${hundredLower + 99}`;
        }
      }

      const folderPath = path.join(EXTRACTED_DIR, parentFolder, childFolder);
      if (!fs.existsSync(folderPath)) fs.mkdirSync(folderPath, { recursive: true });

      // Build a safe base filename: bill_<number>_<date>
      const safeBillNum  = billNum
        ? String(billNum).trim().replace(/[\\/:*?"<>|]/g, '_')
        : `unknown_${Date.now()}`;
      const baseFilename = `bill_${safeBillNum}_${billDate}`;

      // ── Copy source PDF into the final folder ────────────────────────────────
      if (billData._tmp_source_path && fs.existsSync(billData._tmp_source_path)) {
        const finalPdfPath = path.join(folderPath, `${baseFilename}.pdf`);
        fs.copyFileSync(billData._tmp_source_path, finalPdfPath);
        billData.source_file_path = finalPdfPath;

        // Clean up the temp file
        try { fs.unlinkSync(billData._tmp_source_path); } catch (e) { /* ignore */ }
      }

      // ── Write JSON (strip internal temp path before saving) ─────────────────
      const { _tmp_source_path, ...cleanBillData } = billData;

      const outputPath = path.join(folderPath, `${baseFilename}.json`);
      fs.writeFileSync(outputPath, JSON.stringify(cleanBillData, null, 2), 'utf8');

      return { success: true, path: outputPath, filename: `${baseFilename}.json` };
    } catch (err) {
      return { success: false, error: err.message };
    }
  });

  // ── load-processed-bills ─────────────────────────────────────────────────────
  // Recursively scans EXTRACTED_DIR for .json files and returns a flat list.
  //
  // Each item in the returned array:
  //   { filename, path, folder, subFolder, bill_number, date, vendor_name, data }
  //
  // `folder`    = 1000-range group label (used in the sidebar tree)
  // `subFolder` = 100-range label
  // `data`      = full parsed bill object
  ipcMain.handle('load-processed-bills', () => {
    const list = [];
    if (!fs.existsSync(EXTRACTED_DIR)) return [];

    /**
     * Walk the directory tree, collecting bill metadata.
     * @param {string} dir
     * @param {string|null} parentFolder - name of the 1000-range parent directory
     */
    const readDirRecursive = (dir, parentFolder) => {
      const entries = fs.readdirSync(dir);
      for (const entry of entries) {
        const fullPath = path.join(dir, entry);
        const stat = fs.statSync(fullPath);

        if (stat.isDirectory()) {
          // One level down from EXTRACTED_DIR becomes the parentFolder
          const nextParent = parentFolder || entry;
          readDirRecursive(fullPath, nextParent);
        } else if (entry.endsWith('.json') && !entry.startsWith('.')) {
          try {
            const content = JSON.parse(fs.readFileSync(fullPath, 'utf8'));
            list.push({
              filename:    entry,
              path:        fullPath,
              folder:      parentFolder || path.basename(dir), // 1000-range label
              subFolder:   path.basename(dir),                  // 100-range label
              bill_number: content.bill_number,
              date:        content.date,
              vendor_name: content.vendor_name,
              data:        content
            });
          } catch (e) { /* skip corrupt JSON files */ }
        }
      }
    };

    readDirRecursive(EXTRACTED_DIR, null);
    return list;
  });
}

module.exports = { registerBillsIpc };
