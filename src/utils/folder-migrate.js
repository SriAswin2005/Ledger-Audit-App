'use strict';

const fs   = require('fs');
const path = require('path');

/**
 * src/utils/folder-migrate.js
 * ─────────────────────────────────────────────────────────────────────────────
 * One-time (idempotent) migration that reorganises old flat bill JSON files
 * into the two-level numeric folder hierarchy used since v5.
 *
 * Hierarchy:
 *   extracted_jsons/
 *     <1000-range>/        e.g. "2000-2999"
 *       <100-range>/       e.g. "2000-2099"
 *         bill_2045_….json
 *         bill_2045_….pdf
 *
 * The migration runs 2 seconds after the app window appears (see main.js).
 * It is safe to run multiple times — bills already in the correct location
 * are skipped.
 *
 * Exports
 * -------
 *   migrateFolderStructure(extractedDir)   Run the migration for a given root.
 */

/**
 * Recursively collect all .json files under `dir`.
 *
 * @param {string} dir - directory to scan
 * @returns {string[]} array of absolute paths to .json files
 */
function findJsonFiles(dir) {
  let results = [];
  const entries = fs.readdirSync(dir);
  for (const entry of entries) {
    const fullPath = path.join(dir, entry);
    const stat = fs.statSync(fullPath);
    if (stat.isDirectory()) {
      results = results.concat(findJsonFiles(fullPath));
    } else if (entry.endsWith('.json') && !entry.startsWith('.')) {
      results.push(fullPath);
    }
  }
  return results;
}

/**
 * Remove empty directories bottom-up within `dir`.
 * The root `dir` itself is never removed.
 *
 * @param {string} dir        - directory to clean up
 * @param {string} extractedDir - root directory (never deleted)
 */
function deleteEmptyFoldersRecursive(dir, extractedDir) {
  if (!fs.existsSync(dir)) return;
  const entries = fs.readdirSync(dir);

  // Recurse into subdirectories first (bottom-up)
  for (const entry of entries) {
    const fullPath = path.join(dir, entry);
    if (fs.statSync(fullPath).isDirectory()) {
      deleteEmptyFoldersRecursive(fullPath, extractedDir);
    }
  }

  // Remove this directory if it is now empty (but never remove the root)
  if (dir !== extractedDir) {
    const remaining = fs.readdirSync(dir);
    if (remaining.length === 0) {
      try { fs.rmdirSync(dir); } catch (e) { /* ignore locked/race condition */ }
    }
  }
}

/**
 * Migrate old flat bill files into the nested folder structure.
 *
 * For each JSON file found:
 *  - Reads the bill_number field
 *  - Computes the target nested folder (thousandLower/hundredLower)
 *  - Moves the JSON (and its linked PDF if any) to the target folder
 *  - Updates source_file_path inside the JSON when the PDF moves
 *
 * @param {string} extractedDir - absolute path to the extracted_jsons root
 */
function migrateFolderStructure(extractedDir) {
  if (!fs.existsSync(extractedDir)) return;

  const jsonFiles = findJsonFiles(extractedDir);
  let migrated = 0;

  for (const jsonPath of jsonFiles) {
    try {
      const content = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
      const billNum = content.bill_number;

      // Skip bills with no usable number
      if (billNum == null || String(billNum).trim() === '') continue;
      const numVal = parseInt(String(billNum).trim(), 10);
      if (isNaN(numVal)) continue;

      // Compute target folder names
      const hundredLower  = Math.floor(numVal / 100) * 100;
      const thousandLower = Math.floor(numVal / 1000) * 1000;
      const parentFolder  = `${thousandLower}-${thousandLower + 999}`;
      const childFolder   = `${hundredLower}-${hundredLower + 99}`;

      const targetDir  = path.join(extractedDir, parentFolder, childFolder);
      const currentDir = path.dirname(jsonPath);

      // Already in the right place — skip
      if (currentDir === targetDir) continue;

      if (!fs.existsSync(targetDir)) fs.mkdirSync(targetDir, { recursive: true });

      // Move JSON file
      const targetJsonPath = path.join(targetDir, path.basename(jsonPath));
      fs.renameSync(jsonPath, targetJsonPath);

      // Move the companion PDF (if it exists) and update its path in the JSON
      if (content.source_file_path && fs.existsSync(content.source_file_path)) {
        const targetPdfPath = path.join(targetDir, path.basename(content.source_file_path));
        fs.renameSync(content.source_file_path, targetPdfPath);
        content.source_file_path = targetPdfPath;
        fs.writeFileSync(targetJsonPath, JSON.stringify(content, null, 2), 'utf8');
      }

      migrated++;
    } catch (err) {
      console.error('[FolderMigrate] Error migrating', jsonPath, err.message);
    }
  }

  if (migrated > 0) {
    console.log(`[FolderMigrate] ✅ Migrated ${migrated} bill(s) to nested folder structure.`);
  }

  // Clean up any empty directories left behind
  deleteEmptyFoldersRecursive(extractedDir, extractedDir);
}

module.exports = { migrateFolderStructure };
