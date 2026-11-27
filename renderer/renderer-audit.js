/**
 * renderer/renderer-audit.js
 * ─────────────────────────────────────────────────────────────────────────────
 * Audit execution handler for the Intake tab.
 *
 * LOAD ORDER: After renderer-workspace.js (uses evaluateBillValidationStatus,
 *             loadProcessedBills, renderAnalytics, updateQueueUI).
 *
 * Functions (globals)
 *   appendConsole(message, type)  Write a styled line to the audit console.
 *
 * Event Listeners (attached at load time)
 *   btnRunAudit → click    Run the full audit pipeline and auto-save results.
 *   btnCloseConsole → click  Hide the audit console card.
 */

'use strict';

// ===========================================================================
// appendConsole
// ===========================================================================

/**
 * Append a line to the audit console output panel.
 *
 * @param {string} message                             - text to display
 * @param {'info'|'success'|'warning'|'error'} [type] - colour class
 */
function appendConsole(message, type = 'info') {
  if (!consoleOutput) return;
  const div       = document.createElement('div');
  div.className   = `console-line ${type}`;
  div.innerText   = message;
  consoleOutput.appendChild(div);
  consoleOutput.scrollTop = consoleOutput.scrollHeight;
}

// ===========================================================================
// Run Audit button
// ===========================================================================

if (btnRunAudit) {
  btnRunAudit.addEventListener('click', async () => {
    // Guard: API keys required
    const hasKeys = appConfig.geminiKeys && appConfig.geminiKeys.length > 0;
    if (!hasKeys) {
      alert('Please configure at least one Gemini API key in the Settings tab.');
      tabItems.forEach(t => { if (t.getAttribute('data-tab') === 'settings') t.click(); });
      return;
    }

    // Guard: queue must have files
    if (queue.length === 0) {
      alert('Queue is empty. Please add files first.');
      return;
    }

    // ── Lock UI ──────────────────────────────────────────────────────────────
    btnRunAudit.setAttribute('disabled', 'true');
    if (btnClearQueue)    btnClearQueue.setAttribute('disabled', 'true');
    if (auditConsoleCard) auditConsoleCard.classList.remove('hide');
    if (consoleOutput)    consoleOutput.innerHTML = '';

    // Stream audit-status messages from the main process into the console
    const cleanListener = window.api.onAuditStatus((message) => {
      if (!consoleOutput) return;
      const div     = document.createElement('div');
      div.className = 'console-line';
      div.innerText = message;
      consoleOutput.appendChild(div);
      consoleOutput.scrollTop = consoleOutput.scrollHeight;
    });

    try {
      const extractedBills = await window.api.runAudit(queue);

      // Handle mutex-locked error (another audit is running)
      if (extractedBills && extractedBills.error) {
        appendConsole(`⚠️ ${extractedBills.error}`, 'warning');
        return;
      }

      // ── Auto-save and validate each extracted bill ─────────────────────────
      for (const bill of extractedBills) {
        let hasAnomaly = false;

        if (bill.line_items) {
          let calcTotal = 0;
          bill.line_items.forEach(row => {
            row.is_flagged = false;
            if (!evaluateRowMath(row)) {
              row.is_flagged = true;
              hasAnomaly     = true;
            }
            if (row.total != null) calcTotal += parseFloat(row.total);
          });

          // Check page total vs sum of items
          if (bill.page_total != null) {
            const pt          = parseFloat(bill.page_total);
            const bf          = parseFloat(bill.brought_forward || 0);
            const disc        = parseFloat(bill.discount || 0);
            const diffRaw     = Math.abs(pt - calcTotal);
            const diffExtras  = Math.abs(pt - (calcTotal + bf - disc));
            if (diffRaw > 2.0 && diffExtras > 2.0) hasAnomaly = true;
          }
        }

        bill.is_flagged = hasAnomaly;

        const saveRes = await window.api.saveProcessedBill(bill);
        if (saveRes.success) {
          appendConsole(`💾 Saved: Bill ${bill.bill_number || 'unknown'} → ${saveRes.filename}`, 'success');
        } else {
          appendConsole(`⚠️ Save failed for Bill ${bill.bill_number}: ${saveRes.error}`, 'warning');
        }
      }

      showToast(`✅ Audit complete! ${extractedBills.length} bill(s) saved.`, 'success');

      // Clear the queue and navigate to the Workspace tab
      queue = [];
      updateQueueUI();
      setTimeout(() => {
        tabItems.forEach(t => { if (t.getAttribute('data-tab') === 'workspace') t.click(); });
      }, 1200);

    } catch (err) {
      appendConsole(`💥 Fatal: ${err.message}`, 'error');
      showToast('Audit failed. Check console.', 'error');
    } finally {
      cleanListener();
      if (btnRunAudit)   btnRunAudit.removeAttribute('disabled');
      if (btnClearQueue) btnClearQueue.removeAttribute('disabled');
    }
  });
}

// ===========================================================================
// Close Console button
// ===========================================================================

if (btnCloseConsole) {
  btnCloseConsole.addEventListener('click', () => {
    if (auditConsoleCard) auditConsoleCard.classList.add('hide');
  });
}
