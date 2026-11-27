'use strict';

const fs   = require('fs');
const path = require('path');
const { PDFDocument } = require('pdf-lib');
const { tryParseJson } = require('../utils/json-utils');

/**
 * src/ipc/ipc-audit.js
 * ─────────────────────────────────────────────────────────────────────────────
 * The core audit pipeline IPC handler.
 *
 * Registered channel
 * ------------------
 *   run-audit   → accepts an array of file objects, runs the full pipeline,
 *                 and returns an array of extracted bill objects.
 *
 * Pipeline stages
 * ---------------
 *   Stage 1 — Pre-flight validation     (src/validation/preflight.js)
 *   Stage 2 — Image-to-PDF compilation  (embed images into a single PDF batch)
 *   Stage 3 — Per-PDF page-batch API    (25 pages per Gemini call)
 *   Stage 4 — Multi-page bill merge     (detect B/F chains, merge continuation pages)
 *
 * Usage
 * -----
 *   const { registerAuditIpc } = require('./src/ipc/ipc-audit');
 *   registerAuditIpc({ ipcMain, getApiManager, UNPROCESSED_DIR });
 */

// ---------------------------------------------------------------------------
// Module-level mutex — only one audit can run at a time
// ---------------------------------------------------------------------------
let auditInProgress = false;

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Combine multiple single-page PDFs into one multi-page PDF using pdf-lib.
 * Pages that cannot be read are silently skipped.
 *
 * @param {string[]} pdfPaths - array of absolute paths to source PDFs
 * @returns {Promise<string>} path to the combined PDF (written to UNPROCESSED_DIR)
 */
async function combinePDFs(pdfPaths, UNPROCESSED_DIR) {
  const combined = await PDFDocument.create();

  for (const p of pdfPaths) {
    if (!p || !fs.existsSync(p)) continue;
    try {
      const bytes = fs.readFileSync(p);
      const src   = await PDFDocument.load(bytes);
      const pages = await combined.copyPages(src, src.getPageIndices());
      pages.forEach(pg => combined.addPage(pg));
    } catch (e) {
      // Skip unreadable pages rather than aborting the whole merge
    }
  }

  const outBytes = await combined.save();
  const outPath  = path.join(
    UNPROCESSED_DIR,
    `_merged_${Date.now()}_${Math.random().toString(36).substr(2, 5)}.pdf`
  );
  fs.writeFileSync(outPath, outBytes);
  return outPath;
}

/**
 * Merge bills that are sequential continuations of each other.
 *
 * Detection rules (ALL must be true to merge):
 *   1. Next bill has `brought_forward != null`   (carries a balance from previous page)
 *   2. Next bill's numeric number === previous + 1 (strict sequential)
 *   3. Next bill has NO vendor_name AND NO date   (genuine continuation page —
 *      Gemini leaves these blank when the page is a direct continuation of the
 *      same bill). If the next bill has its own vendor or date it is a NEW
 *      standalone bill that merely wrote a "previous balance" at the bottom,
 *      and must NOT be merged.
 *
 * Rejection gate:
 *   If `carried_forward` is set on the previous page AND differs from the next
 *   page's `brought_forward` by more than ±5 rupees → do NOT merge.
 *
 * The merged master bill keeps the first bill's header fields (number, date,
 * vendor) and accumulates line items from all continuation pages.
 * All pages' source PDFs are combined into one multi-page PDF.
 *
 * @param {Array}    bills         - extracted bill objects (any order)
 * @param {Function} sendStatus    - status callback for progress messages
 * @param {string}   UNPROCESSED_DIR - folder where temp PDFs are written
 * @returns {Promise<Array>}       merged bills array
 */
async function mergeMultiPageBills(bills, sendStatus, UNPROCESSED_DIR) {
  if (!bills || bills.length < 2) return bills;

  const CF_TOLERANCE = 5.0; // rupee tolerance for the rejection gate

  /** Extract a numeric bill number for sorting / comparison. */
  function billNum(bill) {
    const raw = String(bill.bill_number || '').replace(/\D/g, '');
    return raw ? parseInt(raw, 10) : NaN;
  }

  /**
   * Returns true if this bill looks like a genuine continuation page.
   * A continuation page has NO vendor name and NO date — Gemini leaves
   * those fields blank/null because the page is clearly a continuation of
   * the same bill. If either field is present the page is a standalone bill.
   */
  function isContinuationPage(bill) {
    const hasVendor = bill.vendor_name != null &&
                      String(bill.vendor_name).trim() !== '';
    const hasDate   = bill.date != null &&
                      String(bill.date).trim() !== '';
    return !hasVendor && !hasDate;
  }

  // Step 1: Sort bills by numeric bill number (order-independent chain detection)
  const sorted = [...bills].sort((a, b) => {
    const na = billNum(a), nb = billNum(b);
    if (isNaN(na) && isNaN(nb)) return 0;
    if (isNaN(na)) return 1;
    if (isNaN(nb)) return -1;
    return na - nb;
  });

  const merged = [];
  let i = 0;

  while (i < sorted.length) {
    const current    = sorted[i];
    const masterBill = JSON.parse(JSON.stringify(current));
    if (!masterBill.line_items) masterBill.line_items = [];
    masterBill._pages_merged            = 1;
    masterBill._cumulative_page_total   = parseFloat(current.page_total) || 0;

    // Collect source PDFs for all pages in the chain
    const sourcePages = [];
    if (current._tmp_source_path) sourcePages.push(current._tmp_source_path);

    let chainEnd = i + 1;
    let didMerge = false;

    while (chainEnd < sorted.length) {
      const prev    = sorted[chainEnd - 1];
      const next    = sorted[chainEnd];
      const prevNum = billNum(prev);
      const nextNum = billNum(next);

      // Rule 1: next bill must have a brought_forward value
      const hasBF = next.brought_forward != null && next.brought_forward !== '';
      if (!hasBF) break;

      // Rule 2: bill numbers must be exactly +1
      const isSequential = !isNaN(prevNum) && !isNaN(nextNum) && nextNum === prevNum + 1;
      if (!isSequential) break;

      // Rule 3: next bill must be a genuine continuation page (no vendor, no date).
      // Bills that have their own vendor/date are new standalone bills that merely
      // wrote a "previous balance" as brought_forward — do NOT merge them.
      if (!isContinuationPage(next)) {
        sendStatus && sendStatus(
          `   ℹ️  Bill ${nextNum} has B/F but also has its own vendor/date` +
          ` — treating as standalone bill (previous balance, not continuation).`
        );
        break;
      }

      // Rejection gate: if previous page has C/F, the values must match within tolerance
      if (prev.carried_forward != null && prev.carried_forward !== '') {
        const cfVal = parseFloat(prev.carried_forward);
        const bfVal = parseFloat(next.brought_forward);
        if (!isNaN(cfVal) && !isNaN(bfVal) && Math.abs(cfVal - bfVal) > CF_TOLERANCE) {
          sendStatus && sendStatus(
            `   ⚠️  Bill ${nextNum} has B/F=${bfVal} but Bill ${prevNum} C/F=${cfVal}` +
            ` (diff=${Math.abs(cfVal - bfVal).toFixed(2)}) — mismatch, stopping chain.`
          );
          break;
        }
      }

      // ── Passed all checks: this is a continuation page ──
      const bfVal = parseFloat(next.brought_forward);
      sendStatus && sendStatus(
        `   ↳ Bill ${nextNum} (B/F=${bfVal}) is continuation of Bill ${prevNum}` +
        ` — merging (${(next.line_items || []).length} items)`
      );

      // Accumulate line items
      (next.line_items || []).forEach(item => masterBill.line_items.push(item));

      // Accumulate page totals
      masterBill._cumulative_page_total += parseFloat(next.page_total) || 0;
      masterBill._pages_merged = (masterBill._pages_merged || 1) + 1;

      // Take the last page's terminal fields
      masterBill.carried_forward = next.carried_forward;
      if (next.page_total != null) masterBill.page_total = next.page_total;
      if (next.discount != null && masterBill.discount == null) masterBill.discount = next.discount;
      if (next.paid    != null && masterBill.paid    == null) masterBill.paid    = next.paid;
      if (next.balance != null && masterBill.balance == null) masterBill.balance = next.balance;

      if (next._tmp_source_path) sourcePages.push(next._tmp_source_path);

      didMerge = true;
      chainEnd++;
    }

    // Combine all source PDFs in this chain into one multi-page file
    if (didMerge && sourcePages.length > 1) {
      try {
        masterBill._tmp_source_path = await combinePDFs(sourcePages, UNPROCESSED_DIR);
        sendStatus && sendStatus(
          `   📄 Combined ${sourcePages.length} source page(s) into one PDF for Bill ${billNum(masterBill)}`
        );
      } catch (e) {
        sendStatus && sendStatus(`   ⚠️  Could not combine source PDFs: ${e.message}`);
      }
    }

    if (didMerge) {
      sendStatus && sendStatus(
        `   ✅ Bill ${billNum(masterBill)}: merged ${chainEnd - i} page(s),` +
        ` ${masterBill.line_items.length} total items`
      );
    }

    merged.push(masterBill);
    i = chainEnd;
  }

  if (merged.length !== bills.length) {
    sendStatus && sendStatus(
      `📋 Multi-page merge complete: ${bills.length} page(s) → ${merged.length} bill(s).`
    );
  }

  return merged;
}


// ---------------------------------------------------------------------------
// IPC Registration
// ---------------------------------------------------------------------------

/**
 * Register the run-audit IPC handler.
 *
 * @param {{
 *   ipcMain:        Electron.IpcMain,
 *   getApiManager:  () => object,   returns the current apiManager instance
 *   initApiManager: (cb) => void,   creates/reinitialises the apiManager
 *   UNPROCESSED_DIR: string,        folder for temp files during processing
 * }} deps
 */
function registerAuditIpc({ ipcMain, getApiManager, initApiManager, UNPROCESSED_DIR }) {

  // ── run-audit ────────────────────────────────────────────────────────────────
  // Accepts an array of { name, path, type, size } file objects from the renderer.
  // Returns an array of extracted bill objects (with _tmp_source_path set to the
  // source PDF for each bill — callers must persist these).
  ipcMain.handle('run-audit', async (event, fileObjects) => {
    if (auditInProgress) {
      return { error: 'An audit is already in progress. Please wait for it to complete.' };
    }
    auditInProgress = true;

    /** Send a status message to the renderer's audit console. */
    const sendStatus = (msg) => {
      if (event.sender && !event.sender.isDestroyed()) {
        event.sender.send('audit-status', msg);
      }
    };

    /** Push the current provider status to the renderer's resilience display. */
    const sendResilienceUpdate = () => {
      const mgr = getApiManager();
      if (mgr && event.sender && !event.sender.isDestroyed()) {
        event.sender.send('resilience-update', mgr.getStatus());
      }
    };

    initApiManager((msg) => sendStatus(msg));
    const apiManager = getApiManager();

    try {
      sendStatus('🚀 Starting Ledger AI audit pipeline...');

      // ── Stage 1: Pre-flight validation ──────────────────────────────────────
      sendStatus('🔍 Running pre-flight file validation...');
      const { validateFile } = require('../validation/preflight');
      const validFiles = [];

      for (const fileObj of fileObjects) {
        const result = await validateFile(fileObj.path);
        if (result.valid) {
          validFiles.push(fileObj);
          sendStatus(`  ✅ ${fileObj.name} — ${(result.fileSizeBytes / 1024).toFixed(1)} KB`);
        } else {
          sendStatus(`  ❌ Skipping ${fileObj.name}: ${result.reason}`);
        }
      }

      if (validFiles.length === 0) {
        sendStatus('⚠️  No valid files to process after pre-flight check.');
        return [];
      }

      sendStatus(`✅ Pre-flight passed: ${validFiles.length}/${fileObjects.length} file(s) valid.`);
      sendResilienceUpdate();

      // ── Stage 2: Compile images into a PDF batch ─────────────────────────────
      // All image files are embedded into a single PDF so they can be sent in
      // one batched API call rather than one call per image.
      let combinedPdfDoc = await PDFDocument.create();
      let imageCount     = 0;
      let pdfPaths       = [];

      for (const fileObj of validFiles) {
        if (fileObj.type === 'image') {
          try {
            sendStatus(`📷 Embedding image: ${fileObj.name}...`);
            const bytes = fs.readFileSync(fileObj.path);
            let embeddedImage;

            if (fileObj.name.toLowerCase().endsWith('.png')) {
              embeddedImage = await combinedPdfDoc.embedPng(bytes);
            } else {
              embeddedImage = await combinedPdfDoc.embedJpg(bytes);
            }

            const page = combinedPdfDoc.addPage([embeddedImage.width, embeddedImage.height]);
            page.drawImage(embeddedImage, {
              x: 0, y: 0,
              width: embeddedImage.width,
              height: embeddedImage.height
            });
            imageCount++;
          } catch (err) {
            sendStatus(`  ⚠️  Failed to embed ${fileObj.name}: ${err.message}`);
          }
        } else if (fileObj.type === 'pdf') {
          pdfPaths.push(fileObj.path);
        }
      }

      if (imageCount > 0) {
        sendStatus(`📦 Compiling ${imageCount} image(s) into a single PDF batch...`);
        const compiledBytes = await combinedPdfDoc.save();
        const tempPath = path.join(UNPROCESSED_DIR, `_tmp_img_batch_${Date.now()}.pdf`);
        fs.writeFileSync(tempPath, compiledBytes);
        pdfPaths.push(tempPath);
      }

      // ── Stage 3: Process each PDF (25 pages per Gemini call) ────────────────
      let allExtractedBills = [];

      for (const pdfPath of pdfPaths) {
        sendStatus(`\n📄 Processing: ${path.basename(pdfPath)}...`);

        try {
          const srcDocBytes = fs.readFileSync(pdfPath);
          const srcDoc      = await PDFDocument.load(srcDocBytes);
          const totalPages  = srcDoc.getPageCount();
          sendStatus(`   Pages: ${totalPages}`);

          for (let i = 0; i < totalPages; i += 25) {
            const batchSize  = Math.min(25, totalPages - i);
            const batchLabel = `pages ${i + 1}–${i + batchSize}`;
            sendStatus(`\n📤 Sending batch: ${batchLabel}...`);

            // Build sub-document for this page batch
            const subDoc      = await PDFDocument.create();
            const pageIndices = Array.from({ length: batchSize }, (_, idx) => i + idx);
            const copiedPages = await subDoc.copyPages(srcDoc, pageIndices);
            copiedPages.forEach(p => subDoc.addPage(p));
            const subBytes = await subDoc.save();

            // Use ORIGINAL source bytes for the cache key (stable across runs).
            // pdf-lib re-saves embed a fresh timestamp each run → cache miss every time.
            const stableCacheKey = apiManager.computeStableCacheKey(srcDocBytes, batchLabel);

            const rawText = await apiManager.processFileWithKey(
              Buffer.from(subBytes), path.basename(pdfPath), stableCacheKey
            );
            sendResilienceUpdate();

            let parsed;
            try {
              parsed = tryParseJson(rawText);
            } catch (parseErr) {
              sendStatus(`  ⚠️  JSON parse failed for batch ${batchLabel}: ${parseErr.message}`);
              continue;
            }

            if (!parsed) {
              sendStatus(`  ⚠️  Empty response for batch ${batchLabel}, skipping.`);
              continue;
            }

            const billsArray = Array.isArray(parsed) ? parsed : [parsed];
            sendStatus(`  📋 Extracted ${billsArray.length} bill(s) from batch.`);

            // Extract and save each bill's source page as a temp PDF
            for (const bill of billsArray) {
              const pageIndex = (
                bill.source_page_index &&
                bill.source_page_index > 0 &&
                bill.source_page_index <= batchSize
              ) ? bill.source_page_index - 1 : 0;

              try {
                const singlePageDoc = await PDFDocument.create();
                const [copiedPage]  = await singlePageDoc.copyPages(subDoc, [pageIndex]);
                singlePageDoc.addPage(copiedPage);
                const singlePageBytes = await singlePageDoc.save();

                const tmpPath = path.join(
                  UNPROCESSED_DIR,
                  `_tmp_page_${Date.now()}_${Math.random().toString(36).substr(2, 5)}.pdf`
                );
                fs.writeFileSync(tmpPath, singlePageBytes);
                bill._tmp_source_path = tmpPath;
              } catch (pageErr) {
                sendStatus(`  ⚠️  Could not extract source page for bill ${bill.bill_number}: ${pageErr.message}`);
              }

              allExtractedBills.push(bill);
            }
          }
        } catch (err) {
          sendStatus(`❌ Error processing ${path.basename(pdfPath)}: ${err.message}`);
        } finally {
          // Clean up the temporary image-batch PDF (not original user PDFs)
          if (pdfPath.includes('_tmp_img_batch_') && fs.existsSync(pdfPath)) {
            try { fs.unlinkSync(pdfPath); } catch (e) { /* ignore */ }
          }
        }
      }

      sendStatus(`\n✅ Audit complete! Extracted ${allExtractedBills.length} bill(s) before merge.`);

      // ── Stage 4: Merge multi-page bills ─────────────────────────────────────
      sendStatus('\n🔗 Running multi-page bill merge...');
      allExtractedBills = await mergeMultiPageBills(allExtractedBills, sendStatus, UNPROCESSED_DIR);

      sendStatus(`\n✅ Final bill count after merge: ${allExtractedBills.length}.`);
      sendResilienceUpdate();

      return allExtractedBills;

    } catch (err) {
      sendStatus(`\n💥 Fatal audit error: ${err.message}`);
      throw err;
    } finally {
      auditInProgress = false;
    }
  });
}

module.exports = { registerAuditIpc };
