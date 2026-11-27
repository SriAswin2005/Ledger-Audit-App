/**
 * renderer/renderer-workspace.js
 * ─────────────────────────────────────────────────────────────────────────────
 * Workspace tab — bill sidebar list and bill editor.
 *
 * LOAD ORDER: After renderer-state.js, renderer-utils.js.
 *             Must be loaded BEFORE renderer-export.js and renderer-audit.js
 *             (they reference evaluateRowMath and evaluateBillValidationStatus).
 *
 * Functions (globals)
 * -------------------
 *   loadProcessedBills()                    Fetch all bills from disk and render sidebar.
 *   renderBillsSidebarList()                Re-render the hierarchical bill tree.
 *   selectBillInWorkspace(bill, idx)        Open a bill in the editor pane.
 *   renderLineItemsTable()                  Render the line items grid for currentBill.
 *   evaluateRowMath(row)                    Returns true if price × qty ≈ total (±2).
 *   evaluateBillValidationStatus(skipSidebar) Update validation badge + trigger auto-save.
 *   triggerAutoSave()                       Debounced 1-second auto-save.
 *   window.updateRowField(rowIdx, field, val) Inline edit handler (called from table HTML).
 *   window.toggleRowFlag(rowIdx)            Toggle the flag on a single line item.
 *
 * Event Listeners (attached at load time)
 * ----------------------------------------
 *   billSearch → input                 Filter the sidebar list.
 *   btnToggleSidebar → click           Collapse the sidebar panel.
 *   btnFlagBill → click                Toggle the bill-level flag.
 *   All edit inputs → input            Sync form values into currentBill.
 *   btnEditRows → click                Open the caution modal to enter Edit Rows mode.
 *   btnEditRowsCancel → click          Dismiss the caution modal.
 *   btnEditRowsConfirm → click         Confirm and activate Edit Rows mode.
 *   btnExitEditRows → click            Exit Edit Rows mode (discards un-saved row changes).
 *   btnAddRow → click                  Add a blank line item row.
 *
 * Edit Rows helpers (module-level)
 * ---------------------------------
 *   exitEditRowsMode()                  Deactivates edit mode and resets all UI.
 *   window.deleteRow(rowIdx)            Remove a row from currentBill.line_items and re-render.
 */

'use strict';

// ---------------------------------------------------------------------------
// Edit Rows mode state
// ---------------------------------------------------------------------------

/** True while the user has confirmed entry into row-edit mode. */
let isEditRowsMode = false;

/**
 * Deactivate Edit Rows mode: hide the banner, hide add-row button,
 * hide delete-col header, remove the active class from the table body,
 * reset the Edit Rows button text, and re-render the table.
 */
function exitEditRowsMode() {
  isEditRowsMode = false;

  const banner        = document.getElementById('edit-rows-banner');
  const addRowCont    = document.getElementById('add-row-container');
  const deleteColHdr  = document.getElementById('delete-col-header');
  const tbody         = document.getElementById('line-items-tbody');
  const btnEditRows   = document.getElementById('btn-edit-rows');

  if (banner)       banner.classList.add('hide');
  if (addRowCont)   addRowCont.classList.add('hide');
  if (deleteColHdr) deleteColHdr.classList.add('hide');
  if (tbody)        tbody.classList.remove('edit-rows-active');
  if (btnEditRows)  btnEditRows.innerHTML = `
    <svg viewBox="0 0 24 24" width="13" height="13" fill="currentColor" style="margin-right:4px;"><path d="M3 17.25V21h3.75L17.81 9.94l-3.75-3.75L3 17.25zM20.71 7.04c.39-.39.39-1.02 0-1.41l-2.34-2.34c-.39-.39-1.02-.39-1.41 0l-1.83 1.83 3.75 3.75 1.83-1.83z"/></svg>
    Edit Rows
  `;

  // Only re-render the table if a bill is currently loaded.
  // When called from selectBillInWorkspace, currentBill hasn't been set yet —
  // the caller will render the table itself after assigning currentBill.
  if (currentBill) renderLineItemsTable();
}

// ---------------------------------------------------------------------------
// Auto-save debounce state (private to this module)
// ---------------------------------------------------------------------------
let autoSaveTimeout = null;

// ===========================================================================
// loadProcessedBills
// ===========================================================================

/**
 * Load all saved bill JSON files from disk via the main process and
 * re-render the sidebar list.
 */
async function loadProcessedBills() {
  processedBills = await window.api.loadProcessedBills();
  renderBillsSidebarList();
}

// ===========================================================================
// renderBillsSidebarList
// ===========================================================================

/**
 * Re-render the hierarchical bill sidebar tree.
 *
 * Groups bills by 1000-range (parent) and 100-range (sub) folder names,
 * computed from the numeric bill number. Preserves the scroll position and
 * the expanded/collapsed state of all folder headers across re-renders.
 *
 * Bills without a valid numeric number are placed in an "Unnumbered" group.
 */
function renderBillsSidebarList() {
  if (!billsSidebarList) return;

  // ── 1. Save scroll + expanded state before clearing ──────────────────────
  const prevScroll      = billsSidebarList.scrollTop;
  const expandedParents = new Set();
  const expandedSubs    = new Set();

  billsSidebarList.querySelectorAll('.folder-header-parent').forEach(el => {
    if (el.nextElementSibling && !el.nextElementSibling.classList.contains('collapsed')) {
      const match = el.innerText.match(/📁\s+([^\s]+)/);
      if (match) expandedParents.add(match[1]);
    }
  });
  billsSidebarList.querySelectorAll('.folder-header-sub').forEach(el => {
    if (el.nextElementSibling && !el.nextElementSibling.classList.contains('collapsed')) {
      const match = el.innerText.match(/🗂️\s+([^\s]+)/);
      if (match) expandedSubs.add(match[1]);
    }
  });

  billsSidebarList.innerHTML = '';

  // ── 2. Filter by search ───────────────────────────────────────────────────
  const searchVal = billSearch ? billSearch.value.toLowerCase().trim() : '';

  const filtered = processedBills.filter(bill => {
    const billNo = String(bill.bill_number || 'unknown').toLowerCase();
    const date   = String(bill.date        || 'unknown').toLowerCase();
    const vendor = String(bill.vendor_name || 'unknown').toLowerCase();
    return billNo.includes(searchVal) || date.includes(searchVal) || vendor.includes(searchVal);
  });

  if (filtered.length === 0) {
    billsSidebarList.innerHTML = '<div class="empty-state-small">No matching bills.</div>';
    return;
  }

  // ── 3. Group by numeric bill_number into 1000-range / 100-range buckets ──
  const parentGroups = {};

  filtered.forEach((billWrapper, idx) => {
    let parent = 'Unknown';
    let sub    = 'Unknown';

    const bNum = billWrapper.bill_number;
    if (bNum != null && String(bNum).trim() !== '') {
      const numVal = parseInt(String(bNum).trim(), 10);
      if (!isNaN(numVal)) {
        const hundredLower  = Math.floor(numVal / 100) * 100;
        const thousandLower = Math.floor(numVal / 1000) * 1000;
        parent = `${thousandLower}-${thousandLower + 999}`;
        sub    = `${hundredLower}-${hundredLower + 99}`;
      }
    } else {
      parent = 'Unnumbered';
      sub    = 'Unnumbered';
    }

    if (!parentGroups[parent])       parentGroups[parent] = {};
    if (!parentGroups[parent][sub])  parentGroups[parent][sub] = [];
    parentGroups[parent][sub].push({ bill: billWrapper, idx });
  });

  // ── 4. Render tree ─────────────────────────────────────────────────────────
  Object.keys(parentGroups).sort().forEach(parentName => {
    const subGroups       = parentGroups[parentName];
    const totalInParent   = Object.values(subGroups).reduce((s, arr) => s + arr.length, 0);
    const isParentExpanded = expandedParents.has(parentName);

    const parentHeader = document.createElement('div');
    parentHeader.className = 'folder-header folder-header-parent';
    parentHeader.innerHTML = `
      <span>📁 ${parentName} <span class="folder-count">(${totalInParent})</span></span>
      <svg class="folder-chevron ${isParentExpanded ? '' : 'rotated'}" viewBox="0 0 24 24" width="14" height="14" fill="currentColor"><path d="M7.41 8.59L12 13.17l4.59-4.58L18 10l-6 6-6-6 1.41-1.41z"/></svg>
    `;

    const parentContents = document.createElement('div');
    parentContents.className = `folder-contents ${isParentExpanded ? '' : 'collapsed'}`;

    parentHeader.addEventListener('click', () => {
      parentContents.classList.toggle('collapsed');
      parentHeader.querySelector('.folder-chevron').classList.toggle('rotated');
    });

    Object.keys(subGroups).sort().forEach(subName => {
      const group         = subGroups[subName];
      if (group.length === 0) return;

      const isSubExpanded = expandedSubs.has(subName);

      const subHeader = document.createElement('div');
      subHeader.className = 'folder-header folder-header-sub';
      subHeader.innerHTML = `
        <span>🗂️ ${subName} <span class="folder-count">(${group.length})</span></span>
        <svg class="folder-chevron ${isSubExpanded ? '' : 'rotated'}" viewBox="0 0 24 24" width="12" height="12" fill="currentColor"><path d="M7.41 8.59L12 13.17l4.59-4.58L18 10l-6 6-6-6 1.41-1.41z"/></svg>
      `;

      const subContents = document.createElement('div');
      subContents.className = `folder-contents ${isSubExpanded ? '' : 'collapsed'}`;

      subHeader.addEventListener('click', (e) => {
        e.stopPropagation(); // don't collapse parent
        subContents.classList.toggle('collapsed');
        subHeader.querySelector('.folder-chevron').classList.toggle('rotated');
      });

      group.forEach(({ bill, idx }) => {
        const isFlagged = bill.data && bill.data.is_flagged === true;
        const li = document.createElement('li');
        li.className = `bill-sidebar-item ${isFlagged ? 'flagged' : ''} ${currentBillIndex === idx ? 'active' : ''}`;
        li.setAttribute('data-idx', idx);
        li.innerHTML = `
          <div class="bill-sidebar-title">
            <span>Bill #${escapeHtml(String(bill.bill_number || 'Unknown'))}</span>
            ${isFlagged ? '<span class="flag-icon">🚩</span>' : ''}
          </div>
          <div class="bill-sidebar-meta">${escapeHtml(bill.date || '—')} · ${escapeHtml(bill.vendor_name || 'Unknown')}</div>
        `;
        li.addEventListener('click', () => selectBillInWorkspace(bill, idx));
        subContents.appendChild(li);
      });

      parentContents.appendChild(subHeader);
      parentContents.appendChild(subContents);
    });

    billsSidebarList.appendChild(parentHeader);
    billsSidebarList.appendChild(parentContents);
  });

  // ── 5. Restore scroll position ────────────────────────────────────────────
  requestAnimationFrame(() => { billsSidebarList.scrollTop = prevScroll; });
}

// ===========================================================================
// selectBillInWorkspace
// ===========================================================================

/**
 * Load a bill into the editor pane and display its source PDF/image.
 *
 * @param {object} billWrapper - item from processedBills array
 * @param {number} idx         - index in processedBills
 */
async function selectBillInWorkspace(billWrapper, idx) {
  // Always exit edit-rows mode when switching to a different bill
  exitEditRowsMode();

  currentBill      = JSON.parse(JSON.stringify(billWrapper.data));
  currentBill.path = billWrapper.path;
  currentBillIndex = idx;

  if (emptyWorkspaceState)      emptyWorkspaceState.classList.add('hide');
  if (activeWorkspaceContainer) activeWorkspaceContainer.classList.remove('hide');
  if (activeFilenameDisplay)    activeFilenameDisplay.innerText = billWrapper.filename;

  // Reset document viewer
  if (activeBillImage)      activeBillImage.classList.add('hide');
  if (activeBillPdf)        activeBillPdf.classList.add('hide');
  if (viewerPdfPlaceholder) viewerPdfPlaceholder.classList.remove('hide');

  const placeholderP = viewerPdfPlaceholder ? viewerPdfPlaceholder.querySelector('p') : null;
  const sourcePath   = currentBill.source_file_path || currentBill.source_image_path;

  if (sourcePath) {
    try {
      const base64Url = await window.api.readImageBase64(sourcePath);
      if (base64Url) {
        const isPdf = sourcePath.toLowerCase().endsWith('.pdf');
        if (isPdf && activeBillPdf) {
          activeBillPdf.src = base64Url;
          activeBillPdf.classList.remove('hide');
          if (viewerPdfPlaceholder) viewerPdfPlaceholder.classList.add('hide');
        } else if (activeBillImage) {
          activeBillImage.src = base64Url;
          activeBillImage.classList.remove('hide');
          if (viewerPdfPlaceholder) viewerPdfPlaceholder.classList.add('hide');
        }
      } else {
        if (placeholderP) placeholderP.innerText = 'Source document not found on disk.';
      }
    } catch (e) {
      if (placeholderP) placeholderP.innerText = 'Error loading source document.';
    }
  } else {
    if (placeholderP) placeholderP.innerText = 'No source document attached.';
  }

  // Populate form fields
  if (editBillNumber)    editBillNumber.value    = currentBill.bill_number || '';
  if (editBillDate)      editBillDate.value      = currentBill.date || '';
  if (editVendorName)    editVendorName.value    = currentBill.vendor_name || '';
  if (editBroughtForward) editBroughtForward.value = currentBill.brought_forward != null ? currentBill.brought_forward : '';
  if (editCarriedForward) editCarriedForward.value = currentBill.carried_forward != null ? currentBill.carried_forward : '';
  if (editPageTotal)     editPageTotal.value     = currentBill.page_total != null ? currentBill.page_total : '';
  if (editDiscount)      editDiscount.value      = currentBill.discount != null ? currentBill.discount : '';
  if (editPaid)          editPaid.value          = currentBill.paid != null ? currentBill.paid : '';
  if (editBalance)       editBalance.value       = currentBill.balance != null ? currentBill.balance : '';
  if (editAnomalies)     editAnomalies.value     = currentBill.confidence_flags ? (currentBill.confidence_flags.description || '') : '';

  renderLineItemsTable();
  evaluateBillValidationStatus(true); // true = skip sidebar re-render

  // Update active highlight in the sidebar without a full re-render
  if (billsSidebarList) {
    billsSidebarList.querySelectorAll('.bill-sidebar-item').forEach(item => {
      item.classList.toggle('active', item.getAttribute('data-idx') == idx);
    });
  }
}

// ===========================================================================
// renderLineItemsTable
// ===========================================================================

/**
 * Render the line items <tbody> for currentBill.
 * Each row shows: description, price, quantity, total, math check, and flag button.
 * Rows with a math error (price × qty ≠ total by >2) are highlighted.
 */
function renderLineItemsTable() {
  if (!lineItemsTbody) return;
  lineItemsTbody.innerHTML = '';

  if (!currentBill.line_items || currentBill.line_items.length === 0) {
    lineItemsTbody.innerHTML = '<tr><td colspan="6" class="empty-table-cell">No line items found.</td></tr>';
    return;
  }

  // Propagate edit-mode class onto tbody so CSS shows delete buttons
  if (isEditRowsMode) {
    lineItemsTbody.classList.add('edit-rows-active');
  } else {
    lineItemsTbody.classList.remove('edit-rows-active');
  }

  currentBill.line_items.forEach((row, rowIdx) => {
    const isMathValid  = evaluateRowMath(row);
    const isRowFlagged = row.is_flagged === true || !isMathValid;

    let expectedMathText  = '';
    let expectedMathClass = 'color: var(--text-muted);';

    if (row.price != null && row.quantity != null) {
      const calcTotal = (row.price * row.quantity).toFixed(2);
      expectedMathText = `Math: ${calcTotal}`;
      if (!isMathValid) expectedMathClass = 'color: var(--danger); font-weight: 600;';
    }

    const tr = document.createElement('tr');
    if (isRowFlagged) tr.classList.add('row-flagged-style');

    tr.innerHTML = `
      <td><input type="text" class="invoice-input" value="${escapeHtml(String(row.item_description || ''))}" onchange="updateRowField(${rowIdx}, 'item_description', this.value)"></td>
      <td><input type="number" step="0.01" class="invoice-input number-input" value="${row.price != null ? row.price : ''}" oninput="updateRowField(${rowIdx}, 'price', this.value)"></td>
      <td><input type="number" step="0.01" class="invoice-input number-input" value="${row.quantity != null ? row.quantity : ''}" oninput="updateRowField(${rowIdx}, 'quantity', this.value)"></td>
      <td>
        <input type="number" step="0.01" class="invoice-input number-input bold-input" value="${row.total != null ? row.total : ''}" oninput="updateRowField(${rowIdx}, 'total', this.value)">
        ${expectedMathText ? `<div style="font-size: 11px; margin-top: 4px; text-align: right; ${expectedMathClass}">${expectedMathText}</div>` : ''}
      </td>
      <td class="text-center">
        <button class="row-flag-btn ${isRowFlagged ? 'flagged' : ''}" onclick="toggleRowFlag(${rowIdx})">${isRowFlagged ? '🚩' : '🏳️'}</button>
      </td>
      <td class="text-center edit-rows-only">
        <button class="btn-delete-row" onclick="deleteRow(${rowIdx})" title="Delete this row">🗑️</button>
      </td>
    `;
    lineItemsTbody.appendChild(tr);
  });
}

// ===========================================================================
// evaluateRowMath
// ===========================================================================

/**
 * Check whether a line item's recorded total matches price × quantity.
 * Returns true if all values are null (no check needed) or if the
 * difference is within ±2 rupees (rounding tolerance).
 *
 * @param {{price: number|null, quantity: number|null, total: number|null}} row
 * @returns {boolean}
 */
function evaluateRowMath(row) {
  if (row.price == null || row.quantity == null || row.total == null) return true;
  const expected = parseFloat((row.price * row.quantity).toFixed(2));
  const actual   = parseFloat(parseFloat(row.total).toFixed(2));
  return Math.abs(expected - actual) <= 2.0;
}

// ===========================================================================
// updateRowField (window-exposed, called from table inline onchange/oninput)
// ===========================================================================

/**
 * Update a single field on a line item, recalculate totals, and refresh
 * the row's visual state without re-rendering the whole table.
 *
 * @param {number} rowIdx - zero-based row index
 * @param {string} field  - 'item_description' | 'price' | 'quantity' | 'total'
 * @param {string} val    - new value from the input element
 */
window.updateRowField = (rowIdx, field, val) => {
  if (!currentBill || !currentBill.line_items) return;
  const row = currentBill.line_items[rowIdx];

  if (field === 'item_description') {
    row[field] = val;
  } else {
    row[field] = val === '' ? null : parseFloat(val);

    // Auto-calculate total when price or quantity changes
    if ((field === 'price' || field === 'quantity') && row.price != null && row.quantity != null) {
      row.total = parseFloat((row.price * row.quantity).toFixed(2));
    }
  }

  // Patch only the affected table row for performance
  const rows = lineItemsTbody.querySelectorAll('tr');
  const tr   = rows[rowIdx];
  if (!tr) return;

  const isMathValid  = evaluateRowMath(row);
  const isRowFlagged = row.is_flagged === true || !isMathValid;

  if (field === 'price' || field === 'quantity') {
    const totalInput = tr.cells[3].querySelector('input');
    if (totalInput) totalInput.value = row.total != null ? row.total : '';
  }

  tr.classList.toggle('row-flagged-style', isRowFlagged);
  const flagBtn = tr.querySelector('.row-flag-btn');
  if (flagBtn) {
    flagBtn.classList.toggle('flagged', isRowFlagged);
    flagBtn.innerText = isRowFlagged ? '🚩' : '🏳️';
  }

  evaluateBillValidationStatus();
};

// ===========================================================================
// toggleRowFlag (window-exposed, called from table row flag button)
// ===========================================================================

/**
 * Flip the is_flagged state on a single line item and refresh the table.
 *
 * @param {number} rowIdx - zero-based row index
 */
window.toggleRowFlag = (rowIdx) => {
  if (!currentBill || !currentBill.line_items) return;
  currentBill.line_items[rowIdx].is_flagged = !currentBill.line_items[rowIdx].is_flagged;
  renderLineItemsTable();
  evaluateBillValidationStatus();
};

// ===========================================================================
// deleteRow (window-exposed, called from delete button in Edit Rows mode)
// ===========================================================================

/**
 * Remove a single line item by index, re-render the table, and re-validate.
 * Only callable when isEditRowsMode is true (buttons are hidden otherwise).
 *
 * @param {number} rowIdx - zero-based row index to remove
 */
window.deleteRow = (rowIdx) => {
  if (!currentBill || !currentBill.line_items) return;
  currentBill.line_items.splice(rowIdx, 1);
  renderLineItemsTable();
  evaluateBillValidationStatus();
};

// ===========================================================================
// triggerAutoSave
// ===========================================================================

/**
 * Schedule a debounced auto-save (1-second delay after the last change).
 * Cancels any pending save before scheduling a new one.
 * After saving, updates the in-memory processedBills list and refreshes
 * the sidebar and analytics views.
 */
function triggerAutoSave() {
  if (autoSaveTimeout) clearTimeout(autoSaveTimeout);

  autoSaveTimeout = setTimeout(async () => {
    if (!currentBill) return;

    const result = await window.api.saveProcessedBill(currentBill);
    if (result.success) {
      // Update the in-memory copy so the sidebar reflects the new state
      const idx = processedBills.findIndex(b => b.path === currentBill.path);
      if (idx !== -1) {
        processedBills[idx].data = JSON.parse(JSON.stringify(currentBill));
      }
      renderBillsSidebarList();
      renderAnalytics();
    }
  }, 1000);
}

// ===========================================================================
// evaluateBillValidationStatus
// ===========================================================================

/**
 * Determine whether the current bill passes all validation checks and update:
 *  - The validation badge (Approved / Flagged: reason)
 *  - The Flag button text and style
 *  - The live Calculated Total display
 *
 * Also triggers the auto-save debounce on every call.
 *
 * Validation checks (in priority order):
 *  1. Bill-level manual flag (is_flagged)
 *  2. Row-level flag or math discrepancy (price × qty ≠ total)
 *  3. Page total mismatch (sum of items ≠ page_total, ±2 tolerance)
 *
 * @param {boolean} [skipSidebarUpdate=false] - pass true to skip sidebar re-render
 */
function evaluateBillValidationStatus(skipSidebarUpdate = false) {
  triggerAutoSave();
  if (!currentBill) return;

  let approved = true;
  let message  = 'Approved';

  // Check 1: bill-level manual flag
  if (currentBill.is_flagged) { approved = false; message = 'Flagged manually'; }

  // Check 2: row-level math or manual flag
  if (currentBill.line_items) {
    for (const row of currentBill.line_items) {
      if (row.is_flagged || !evaluateRowMath(row)) {
        approved = false;
        message  = 'Row discrepancy detected';
        break;
      }
    }
  }

  // Check 3: page total mismatch
  if (currentBill.line_items && currentBill.page_total != null) {
    const sum  = currentBill.line_items.reduce((s, r) => {
      if (r.price != null && r.quantity != null) return s + (r.price * r.quantity);
      return s + (parseFloat(r.total) || 0);
    }, 0);
    const pt   = parseFloat(currentBill.page_total);
    const bf   = parseFloat(currentBill.brought_forward || 0);
    const disc = parseFloat(currentBill.discount || 0);

    if (Math.abs(pt - sum) > 2.0 && Math.abs(pt - (sum + bf - disc)) > 2.0) {
      approved = false;
      message  = 'Page total mismatch';
    }
  }

  // ── Live Calculated Total display ────────────────────────────────────────
  if (displayCalcTotal) {
    if (currentBill.line_items && currentBill.line_items.length > 0) {
      const calcSum = currentBill.line_items.reduce((s, r) => {
        if (r.price != null && r.quantity != null) return s + (r.price * r.quantity);
        return s + (parseFloat(r.total) || 0);
      }, 0);

      displayCalcTotal.innerText = `₹${calcSum.toFixed(2)}`;

      if (currentBill.page_total != null) {
        const pt         = parseFloat(currentBill.page_total);
        const diff       = Math.abs(pt - calcSum);
        const diffExtras = Math.abs(pt - (calcSum + parseFloat(currentBill.brought_forward || 0) - parseFloat(currentBill.discount || 0)));
        displayCalcTotal.className = (diff > 2.0 && diffExtras > 2.0)
          ? 'calc-total-display calc-total-mismatch'
          : 'calc-total-display calc-total-ok';
      } else {
        displayCalcTotal.className = 'calc-total-display';
      }
    } else {
      displayCalcTotal.innerText    = '—';
      displayCalcTotal.className = 'calc-total-display';
    }
  }

  // ── Validation badge ──────────────────────────────────────────────────────
  if (billValidationBadge) {
    billValidationBadge.innerText   = approved ? 'Approved' : `Flagged: ${message}`;
    billValidationBadge.className   = `badge ${approved ? 'badge-success' : 'badge-danger'}`;
  }

  // ── Flag button ────────────────────────────────────────────────────────────
  if (btnFlagBill) {
    btnFlagBill.innerText   = currentBill.is_flagged ? '🏳️ Unflag Bill' : '🚩 Flag Entire Bill';
    btnFlagBill.className   = `btn btn-outline btn-flag ${currentBill.is_flagged ? 'flagged' : ''}`;
  }
}

// ===========================================================================
// Event Listeners
// ===========================================================================

// Search box — filter sidebar on every keystroke
if (billSearch) billSearch.addEventListener('input', renderBillsSidebarList);

// Sidebar collapse / reopen toggle
const btnToggleSidebar = document.getElementById('btn-toggle-sidebar');
const billsSidebarCard = document.getElementById('bills-sidebar-card');

if (btnToggleSidebar && billsSidebarCard) {
  btnToggleSidebar.addEventListener('click', () => {
    billsSidebarCard.classList.add('sidebar-collapsed');

    let btnReopen = document.getElementById('btn-reopen-sidebar');
    if (!btnReopen) {
      btnReopen = document.createElement('button');
      btnReopen.id        = 'btn-reopen-sidebar';
      btnReopen.className = 'btn-reopen-sidebar';
      btnReopen.title     = 'Open Sidebar';
      btnReopen.innerHTML = '›';
      const grid = document.querySelector('.workspace-grid');
      if (grid) grid.appendChild(btnReopen);

      btnReopen.addEventListener('click', () => {
        billsSidebarCard.classList.remove('sidebar-collapsed');
        btnReopen.classList.add('hide');
      });
    } else {
      btnReopen.classList.remove('hide');
    }
  });
}

// Bill-level flag toggle button
if (btnFlagBill) {
  btnFlagBill.addEventListener('click', () => {
    if (!currentBill) return;
    currentBill.is_flagged = !currentBill.is_flagged;
    evaluateBillValidationStatus();
  });
}

// Form input bindings — sync typed values back into currentBill
[
  editBillNumber, editBillDate, editVendorName,
  editBroughtForward, editCarriedForward, editPageTotal,
  editDiscount, editPaid, editBalance, editAnomalies
].forEach(input => {
  if (!input) return;
  input.addEventListener('input', () => {
    if (!currentBill) return;
    const id     = input.id;
    const numVal = input.value === '' ? null : parseFloat(input.value);
    switch (id) {
      case 'edit-bill-number':    currentBill.bill_number  = input.value; break;
      case 'edit-bill-date':      currentBill.date         = input.value; break;
      case 'edit-vendor-name':    currentBill.vendor_name  = input.value; break;
      case 'edit-anomalies':
        if (!currentBill.confidence_flags) currentBill.confidence_flags = {};
        currentBill.confidence_flags.description = input.value;
        break;
      case 'edit-brought-forward': currentBill.brought_forward = numVal; break;
      case 'edit-carried-forward': currentBill.carried_forward = numVal; break;
      case 'edit-page-total':      currentBill.page_total      = numVal; break;
      case 'edit-discount':        currentBill.discount        = numVal; break;
      case 'edit-paid':            currentBill.paid            = numVal; break;
      case 'edit-balance':         currentBill.balance         = numVal; break;
    }
    evaluateBillValidationStatus();
  });
});
// ===========================================================================
// Edit Rows — modal, activate, add row, exit
// ===========================================================================

const btnEditRows        = document.getElementById('btn-edit-rows');
const editRowsModalOverlay = document.getElementById('edit-rows-modal-overlay');
const btnEditRowsCancel  = document.getElementById('btn-edit-rows-cancel');
const btnEditRowsConfirm = document.getElementById('btn-edit-rows-confirm');
const btnExitEditRows    = document.getElementById('btn-exit-edit-rows');
const btnAddRow          = document.getElementById('btn-add-row');

// Open caution modal
if (btnEditRows) {
  btnEditRows.addEventListener('click', () => {
    if (!currentBill) {
      showToast('Open a bill first before editing rows.', 'error');
      return;
    }
    if (editRowsModalOverlay) editRowsModalOverlay.style.display = 'flex';
  });
}

// Cancel — close modal without entering edit mode
if (btnEditRowsCancel) {
  btnEditRowsCancel.addEventListener('click', () => {
    if (editRowsModalOverlay) editRowsModalOverlay.style.display = 'none';
  });
}

// Confirm — activate edit mode
if (btnEditRowsConfirm) {
  btnEditRowsConfirm.addEventListener('click', () => {
    if (editRowsModalOverlay) editRowsModalOverlay.style.display = 'none';
    isEditRowsMode = true;

    const banner       = document.getElementById('edit-rows-banner');
    const addRowCont   = document.getElementById('add-row-container');
    const deleteColHdr = document.getElementById('delete-col-header');

    if (banner)       banner.classList.remove('hide');
    if (addRowCont)   addRowCont.classList.remove('hide');
    if (deleteColHdr) deleteColHdr.classList.remove('hide');
    if (lineItemsTbody) lineItemsTbody.classList.add('edit-rows-active');

    // Update the Edit Rows button label
    if (btnEditRows) btnEditRows.innerHTML = `
      <svg viewBox="0 0 24 24" width="13" height="13" fill="currentColor" style="margin-right:4px;"><path d="M19 6.41L17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z"/></svg>
      Editing Rows
    `;

    renderLineItemsTable();
    showToast('⚠️ Row edit mode active.', 'warning');
  });
}

// Exit edit mode
if (btnExitEditRows) {
  btnExitEditRows.addEventListener('click', () => {
    exitEditRowsMode();
    showToast('Exited row edit mode.', 'info');
  });
}

// Add a blank row at the bottom
if (btnAddRow) {
  btnAddRow.addEventListener('click', () => {
    if (!currentBill) return;
    if (!currentBill.line_items) currentBill.line_items = [];
    currentBill.line_items.push({
      item_description: '',
      quantity: null,
      price: null,
      total: null,
      is_flagged: false
    });
    renderLineItemsTable();
    evaluateBillValidationStatus();
    // Scroll to the new row
    if (lineItemsTbody) {
      const rows = lineItemsTbody.querySelectorAll('tr');
      if (rows.length) rows[rows.length - 1].scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  });
}
