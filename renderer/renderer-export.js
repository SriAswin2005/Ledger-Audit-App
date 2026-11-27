/**
 * renderer/renderer-export.js
 * ─────────────────────────────────────────────────────────────────────────────
 * Export and bill persistence handlers.
 *
 * LOAD ORDER: After renderer-workspace.js (uses evaluateRowMath).
 *
 * Functions (globals / helpers)
 * -----------------------------
 *   computeCalcTotal(bill)          Sum of all line-item totals.
 *   billIsFlagged(billWrapper)      Returns true if a bill has any math error or flag.
 *
 * Event Listeners (attached at load time)
 * ----------------------------------------
 *   btnExportExcel → click          Export current bill as Excel (.xlsx).
 *   btnOpenFolderSidebar → click    Open the root extracted_jsons folder in Explorer.
 *   btnExportBatchExcel → click     Export all bills as a multi-sheet Excel.
 *   btnExportBatchTally → click     Export all bills as Tally-compatible XML.
 */

'use strict';

// ===========================================================================
// computeCalcTotal
// ===========================================================================

/**
 * Compute the sum of all line-item `total` fields for a bill.
 *
 * @param {object} bill - bill data object with optional line_items array
 * @returns {number}
 */
function computeCalcTotal(bill) {
  if (!bill || !bill.line_items) return 0;
  return bill.line_items.reduce((s, r) => s + (parseFloat(r.total) || 0), 0);
}

// ===========================================================================
// billIsFlagged
// ===========================================================================

/**
 * Returns true if a bill has any detectable issue:
 *  - is_flagged is set
 *  - Any row has a math error
 *  - Page total doesn't match the sum of items (±2 tolerance)
 *
 * @param {object} billWrapper - item from processedBills (has `.data` property)
 * @returns {boolean}
 */
function billIsFlagged(billWrapper) {
  if (!billWrapper.data) return false;
  const b = billWrapper.data;
  if (b.is_flagged) return true;

  let mathErr = false;
  if (b.line_items) {
    let sum = 0;
    b.line_items.forEach(r => {
      if (!evaluateRowMath(r)) mathErr = true;
      sum += (parseFloat(r.total) || 0);
    });
    if (b.page_total != null) {
      const pt   = parseFloat(b.page_total);
      const bf   = parseFloat(b.brought_forward || 0);
      const disc = parseFloat(b.discount || 0);
      if (Math.abs(pt - sum) > 2.0 && Math.abs(pt - (sum + bf - disc)) > 2.0) mathErr = true;
    }
  }
  return mathErr;
}







// ===========================================================================
// Export Excel (single bill — two sheets)
// ===========================================================================

if (btnExportExcel) {
  btnExportExcel.addEventListener('click', () => {
    if (!currentBill) return;
    const b = currentBill;

    // ── Sheet 1: Bill Summary ────────────────────────────────────────────────
    // Note: for merged (multi-page) bills, page_total on the master bill is the
    // correct final total — it already includes all brought-forward amounts from
    // previous pages. No cumulative summing needed.
    const summaryData = [
      ['Field', 'Value'],
      ['Bill Number',      b.bill_number || ''],
      ['Date',            b.date || ''],
      ['Vendor',          b.vendor_name || ''],
      ['Pages Merged',    b._pages_merged || 1],
      ['Total Items',     (b.line_items || []).length],
      ['Calc. Total (Sum of Items)', computeCalcTotal(b).toFixed(2)],
      ['Page Total (Declared)',      b.page_total != null ? b.page_total : ''],
      ['Brought Forward', b.brought_forward != null ? b.brought_forward : ''],
      ['Carried Forward', b.carried_forward != null ? b.carried_forward : ''],
      ['Discount',        b.discount != null ? b.discount : ''],
      ['Paid',            b.paid != null ? b.paid : ''],
      ['Balance',         b.balance != null ? b.balance : ''],
      ['Flagged',         b.is_flagged ? 'YES' : 'NO'],
      ['Anomalies',       b.anomalies || b.confidence_flags?.description || ''],
    ].filter(row => !(row[0] === '' && row[1] === ''));

    // ── Sheet 2: Line Items ──────────────────────────────────────────────────
    const itemsHeader = ['Bill No', 'Date', 'Vendor', 'Item #', 'Description', 'Qty', 'Unit Price', 'Line Total', 'Row Math OK'];
    const itemsRows   = [];

    if (b.line_items && b.line_items.length > 0) {
      b.line_items.forEach((item, idx) => {
        const mathOk = evaluateRowMath(item) ? 'YES' : 'NO';
        itemsRows.push([
          b.bill_number || '', b.date || '', b.vendor_name || '',
          idx + 1, item.item_description || '',
          item.quantity != null ? item.quantity : '',
          item.price    != null ? item.price    : '',
          item.total    != null ? item.total    : '',
          mathOk
        ]);
      });
    } else {
      itemsRows.push([b.bill_number || '', b.date || '', b.vendor_name || '', '', '(no items)', '', '', '', '']);
    }

    // Build and download workbook
    const wb        = XLSX.utils.book_new();
    const wsSummary = XLSX.utils.aoa_to_sheet(summaryData);
    wsSummary['!cols'] = [{ wch: 28 }, { wch: 40 }];
    XLSX.utils.book_append_sheet(wb, wsSummary, 'Bill Summary');

    const wsItems = XLSX.utils.aoa_to_sheet([itemsHeader, ...itemsRows]);
    wsItems['!cols'] = [
      { wch: 12 }, { wch: 12 }, { wch: 22 }, { wch: 8 },
      { wch: 36 }, { wch: 8 }, { wch: 12 }, { wch: 12 }, { wch: 14 }
    ];
    XLSX.utils.book_append_sheet(wb, wsItems, 'Line Items');

    const safeNum = String(b.bill_number || 'unknown').replace(/[\\/:*?"<>|]/g, '_');
    XLSX.writeFile(wb, `bill_${safeNum}.xlsx`);
  });
}

// ===========================================================================
// Open Folder — root workspace (sidebar)
// ===========================================================================

const btnOpenFolderSidebar = document.getElementById('btn-open-folder-sidebar');

if (btnOpenFolderSidebar) {
  btnOpenFolderSidebar.addEventListener('click', async () => {
    await window.api.openOutputFolder();
  });
}

// ===========================================================================
// Batch Export — Excel (all bills, two sheets)
// ===========================================================================

const btnExportBatchExcel = document.getElementById('btn-export-batch-excel');

if (btnExportBatchExcel) {
  btnExportBatchExcel.addEventListener('click', () => {
    if (!processedBills || processedBills.length === 0) {
      showToast('No bills loaded. Switch to Workspace first.', 'error');
      return;
    }

    // ── Sheet 1: Bill Summary ─────────────────────────────────────────────────
    // Note: for merged (multi-page) bills, page_total on the master bill is the
    // correct final total — it already includes all brought-forward amounts from
    // previous pages. We do NOT sum page_totals across pages.
    const summaryHeader = [
      'Bill No', 'Date', 'Vendor',
      'Pages Merged', 'Items Count',
      'Calc. Total (Sum of Items)', 'Page Total (Declared)',
      'Brought Forward', 'Carried Forward',
      'Discount', 'Paid', 'Balance',
      'Math Error', 'Flagged'
    ];

    const summaryRows = processedBills.map(bw => {
      const b           = bw.data || {};
      const pagesMerged = b._pages_merged || 1;
      const calcTotal   = computeCalcTotal(b).toFixed(2);
      const pageTotal   = b.page_total != null ? b.page_total : '';

      let mathErr = false;
      if (b.line_items) {
        let sum = 0;
        b.line_items.forEach(r => {
          if (!evaluateRowMath(r)) mathErr = true;
          sum += (parseFloat(r.total) || 0);
        });
        if (b.page_total != null) {
          const pt   = parseFloat(b.page_total);
          const bf   = parseFloat(b.brought_forward || 0);
          const disc = parseFloat(b.discount || 0);
          if (Math.abs(pt - sum) > 2.0 && Math.abs(pt - (sum + bf - disc)) > 2.0) mathErr = true;
        }
      }

      return [
        b.bill_number || '', b.date || '', b.vendor_name || '',
        pagesMerged, (b.line_items || []).length,
        calcTotal, pageTotal,
        b.brought_forward != null ? b.brought_forward : '',
        b.carried_forward != null ? b.carried_forward : '',
        b.discount != null ? b.discount : '',
        b.paid     != null ? b.paid     : '',
        b.balance  != null ? b.balance  : '',
        mathErr      ? 'YES' : 'NO',
        b.is_flagged ? 'YES' : 'NO'
      ];
    });

    // ── Sheet 2: Line Items ────────────────────────────────────────────────────
    const itemsHeader = [
      'Bill No', 'Date', 'Vendor',
      'Item #', 'Description', 'Qty', 'Unit Price', 'Line Total', 'Row Math OK'
    ];
    const itemsRows = [];
    processedBills.forEach(bw => {
      const b = bw.data || {};
      if (b.line_items && b.line_items.length > 0) {
        b.line_items.forEach((item, idx) => {
          const mathOk = evaluateRowMath(item) ? 'YES' : 'NO';
          itemsRows.push([
            b.bill_number || '', b.date || '', b.vendor_name || '',
            idx + 1, item.item_description || '',
            item.quantity != null ? item.quantity : '',
            item.price    != null ? item.price    : '',
            item.total    != null ? item.total    : '',
            mathOk
          ]);
        });
      } else {
        itemsRows.push([b.bill_number || '', b.date || '', b.vendor_name || '', '', '(no items)', '', '', '', '']);
      }
    });

    const wb = XLSX.utils.book_new();

    const wsSummary = XLSX.utils.aoa_to_sheet([summaryHeader, ...summaryRows]);
    wsSummary['!cols'] = [
      { wch: 14 }, { wch: 12 }, { wch: 24 }, { wch: 14 }, { wch: 10 },
      { wch: 24 }, { wch: 22 },
      { wch: 16 }, { wch: 16 },
      { wch: 10 }, { wch: 10 }, { wch: 10 }, { wch: 12 }, { wch: 10 }
    ];
    XLSX.utils.book_append_sheet(wb, wsSummary, 'Bill Summary');

    const wsItems = XLSX.utils.aoa_to_sheet([itemsHeader, ...itemsRows]);
    wsItems['!cols'] = [
      { wch: 14 }, { wch: 12 }, { wch: 24 }, { wch: 8 },
      { wch: 36 }, { wch: 8 }, { wch: 12 }, { wch: 12 }, { wch: 14 }
    ];
    XLSX.utils.book_append_sheet(wb, wsItems, 'Line Items');

    const date = new Date().toISOString().slice(0, 10);
    XLSX.writeFile(wb, `ledger_batch_${date}.xlsx`);
    showToast(`✅ Exported ${processedBills.length} bill(s) to Excel (.xlsx).`, 'success');
  });
}

// ===========================================================================
// Batch Export — Tally XML
// ===========================================================================

const btnExportBatchTally = document.getElementById('btn-export-batch-tally');

if (btnExportBatchTally) {
  btnExportBatchTally.addEventListener('click', () => {
    if (!processedBills || processedBills.length === 0) {
      showToast('No bills loaded. Switch to Workspace first.', 'error');
      return;
    }

    const purchaseLedger = (appConfig.tallyPurchaseLedger || 'Purchase Account').trim();
    const voucherType    = (appConfig.tallyVoucherType    || 'Purchase').trim();

    /** Format a date string as YYYYMMDD for Tally. */
    function toTallyDate(raw) {
      if (!raw) return '';
      try {
        const iso = String(raw).trim();
        if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso.replace(/-/g, '');
        const m = iso.match(/(\d{1,2})[\-\/](\d{1,2})[\-\/](\d{2,4})/);
        if (m) {
          const d  = m[1].padStart(2, '0');
          const mo = m[2].padStart(2, '0');
          const y  = m[3].length === 2 ? `20${m[3]}` : m[3];
          return `${y}${mo}${d}`;
        }
      } catch (_) {}
      return '';
    }

    /** Escape a string for XML content. */
    function xmlEsc(str) {
      return String(str == null ? '' : str)
        .replace(/&/g,  '&amp;')
        .replace(/</g,  '&lt;')
        .replace(/>/g,  '&gt;')
        .replace(/"/g,  '&quot;')
        .replace(/'/g,  '&apos;');
    }

    const voucherBlocks = processedBills.map(bw => {
      const b          = bw.data || {};
      const amount     = parseFloat(b.page_total) || computeCalcTotal(b);
      const amtStr     = amount.toFixed(2);
      const partyName  = xmlEsc(b.vendor_name || 'Unknown Party');
      const tallyDate  = toTallyDate(b.date);
      const narration  = xmlEsc(
        `Bill No: ${b.bill_number || 'N/A'}` +
        (b.date ? ` | Date: ${b.date}` : '') +
        ` | Items: ${(b.line_items || []).length}` +
        ` | Calc Total: ${computeCalcTotal(b).toFixed(2)}`
      );

      return `
        <TALLYMESSAGE xmlns:UDF="TallyUDF">
          <VOUCHER VCHTYPE="${xmlEsc(voucherType)}" ACTION="Create">
            <DATE>${tallyDate}</DATE>
            <NARRATION>${narration}</NARRATION>
            <VOUCHERTYPENAME>${xmlEsc(voucherType)}</VOUCHERTYPENAME>
            <REFERENCE>${xmlEsc(b.bill_number || '')}</REFERENCE>
            <!-- Party Ledger (Creditor) — Credit entry -->
            <ALLLEDGERENTRIES.LIST>
              <LEDGERNAME>${partyName}</LEDGERNAME>
              <ISDEEMEDPOSITIVE>No</ISDEEMEDPOSITIVE>
              <AMOUNT>-${amtStr}</AMOUNT>
            </ALLLEDGERENTRIES.LIST>
            <!-- Purchase Ledger — Debit entry -->
            <ALLLEDGERENTRIES.LIST>
              <LEDGERNAME>${xmlEsc(purchaseLedger)}</LEDGERNAME>
              <ISDEEMEDPOSITIVE>Yes</ISDEEMEDPOSITIVE>
              <AMOUNT>${amtStr}</AMOUNT>
            </ALLLEDGERENTRIES.LIST>
          </VOUCHER>
        </TALLYMESSAGE>`;
    }).join('\n');

    const xmlContent =
`<?xml version="1.0" encoding="UTF-8"?>
<ENVELOPE>
  <HEADER>
    <TALLYREQUEST>Import</TALLYREQUEST>
  </HEADER>
  <BODY>
    <IMPORTDATA>
      <REQUESTDESC>
        <REPORTNAME>Vouchers</REPORTNAME>
      </REQUESTDESC>
      <REQUESTDATA>${voucherBlocks}
      </REQUESTDATA>
    </IMPORTDATA>
  </BODY>
</ENVELOPE>`;

    const blob = new Blob([xmlContent], { type: 'text/xml;charset=utf-8;' });
    const url  = URL.createObjectURL(blob);
    const a    = document.createElement('a');
    a.href     = url;
    const date = new Date().toISOString().slice(0, 10);
    a.download = `ledger_tally_${date}.xml`;
    a.click();
    URL.revokeObjectURL(url);
    showToast(`✅ Exported ${processedBills.length} voucher(s) to Tally XML.`, 'success');
  });
}
