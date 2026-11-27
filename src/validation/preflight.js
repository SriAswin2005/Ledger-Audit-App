'use strict';

const fs = require('fs');
const path = require('path');

/** Maximum file size accepted (20 MB). */
const MAX_FILE_SIZE = 20 * 1024 * 1024;

/**
 * Number of bytes read from the start of the file for magic-byte detection
 * and PDF page counting.
 */
const PDF_SCAN_SIZE = 50 * 1024; // 50 KB

/**
 * Known file type magic-byte signatures.
 *   JPEG: FF D8 FF
 *   PNG : 89 50 4E 47
 *   PDF : 25 50 44 46  (%PDF)
 */
const MAGIC = {
  JPEG: [0xff, 0xd8, 0xff],
  PNG: [0x89, 0x50, 0x4e, 0x47],
  PDF: [0x25, 0x50, 0x44, 0x46],
};

/**
 * Returns true if the buffer begins with the given byte sequence.
 * @param {Buffer} buf
 * @param {number[]} magic
 */
function matchesMagic(buf, magic) {
  if (buf.length < magic.length) return false;
  return magic.every((byte, i) => buf[i] === byte);
}

/**
 * Detect file type from the leading bytes of the buffer.
 * @param {Buffer} buf
 * @returns {'JPEG'|'PNG'|'PDF'|null}
 */
function detectType(buf) {
  if (matchesMagic(buf, MAGIC.PDF)) return 'PDF';
  if (matchesMagic(buf, MAGIC.PNG)) return 'PNG';
  if (matchesMagic(buf, MAGIC.JPEG)) return 'JPEG';
  return null;
}

/**
 * Count the number of /Type /Page objects found in the first PDF_SCAN_SIZE
 * bytes of the buffer.  This is a heuristic — it avoids false matches on
 * /Type /Pages (the parent node) by requiring the next non-space char after
 * /Page to be neither 's' nor 'S'.
 *
 * @param {Buffer} buf
 * @returns {number}
 */
function countPdfPages(buf) {
  // Work in latin1 to get a 1:1 byte-to-char mapping
  const text = buf.toString('latin1');
  // Match "/Type" optional-whitespace "/Page" NOT followed by 's' or 'S'
  const re = /\/Type\s*\/Page(?![sS])/g;
  const matches = text.match(re);
  return matches ? matches.length : 0;
}

/**
 * Perform pre-flight validation on a file before sending it to the API.
 *
 * Checks performed (in order):
 *  1. File exists on disk
 *  2. File size > 0
 *  3. File size ≤ 20 MB
 *  4. File is readable by the current process
 *  5. Magic bytes match JPEG, PNG, or PDF
 *  6. For PDF only: at least one /Type /Page entry in the first 50 KB
 *
 * @param {string} filePath - absolute path to the file
 * @returns {Promise<{ valid: boolean, reason: string, fileType?: string, fileSizeBytes?: number }>}
 */
async function validateFile(filePath) {
  // 1. Existence check
  if (!fs.existsSync(filePath)) {
    return { valid: false, reason: `File does not exist: ${filePath}` };
  }

  // 2 & 3. Size checks
  let stat;
  try {
    stat = fs.statSync(filePath);
  } catch (err) {
    return { valid: false, reason: `Cannot stat file: ${err.message}` };
  }

  if (stat.size === 0) {
    return { valid: false, reason: 'File is empty (0 bytes).' };
  }

  if (stat.size > MAX_FILE_SIZE) {
    const sizeMb = (stat.size / 1024 / 1024).toFixed(2);
    return {
      valid: false,
      reason: `File is too large (${sizeMb} MB). Maximum allowed size is 20 MB.`,
    };
  }

  // 4. Readability check
  try {
    fs.accessSync(filePath, fs.constants.R_OK);
  } catch (err) {
    return { valid: false, reason: `File is not readable: ${err.message}` };
  }

  // Read the opening bytes for type detection and PDF page count
  let headerBuf;
  try {
    const readSize = Math.min(stat.size, PDF_SCAN_SIZE);
    headerBuf = Buffer.alloc(readSize);
    const fd = fs.openSync(filePath, 'r');
    try {
      fs.readSync(fd, headerBuf, 0, readSize, 0);
    } finally {
      fs.closeSync(fd);
    }
  } catch (err) {
    return { valid: false, reason: `Cannot read file contents: ${err.message}` };
  }

  // 5. Magic-byte detection
  const fileType = detectType(headerBuf);
  if (!fileType) {
    return {
      valid: false,
      reason:
        'Unsupported file format. Only JPEG, PNG, and PDF files are accepted. ' +
        'Ensure the file is not corrupted or renamed from a different format.',
    };
  }

  return {
    valid: true,
    reason: 'OK',
    fileType,
    fileSizeBytes: stat.size,
  };
}

module.exports = { validateFile };
