/**
 * renderer/renderer-analytics.js
 * ─────────────────────────────────────────────────────────────────────────────
 * Analytics tab rendering.
 *
 * LOAD ORDER: After renderer-workspace.js (uses evaluateRowMath, selectBillInWorkspace).
 *
 * Functions (globals)
 *   renderAnalytics()   Fill the analytics tab with stats, vendor table,
 *                       product table, and flagged bills table.
 */

'use strict';

// ===========================================================================
// renderAnalytics
// ===========================================================================

/**
 * Render the Analytics tab from the current `processedBills` array.
 *
 * Fills:
 *   - Summary stat cards (total bills, total items, flagged count, avg total)
 *   - Top 5 vendors by spend (₹)
 *   - Top 5 products by quantity
 *   - Flagged bills table (clickable rows navigate to Workspace)
 */
function renderAnalytics() {
  const totalBills = processedBills.length || 0;
  const totalItems = processedBills.reduce((s, b) =>
    s + ((b.data && b.data.line_items) ? b.data.line_items.length : 0), 0);

  // ── Determine flagged bills ──────────────────────────────────────────────
  const flaggedList = processedBills.filter(b => {
    if (!b.data) return false;
    if (b.data.is_flagged) return true;

    let mathErr = false;
    if (b.data.line_items) {
      let sum = 0;
      b.data.line_items.forEach(r => {
        if (!evaluateRowMath(r)) mathErr = true;
        sum += (r.total || 0);
      });
      if (b.data.page_total != null) {
        const pt   = parseFloat(b.data.page_total);
        const bf   = parseFloat(b.data.brought_forward || 0);
        const disc = parseFloat(b.data.discount || 0);
        const diffRaw    = Math.abs(pt - sum);
        const diffExtras = Math.abs(pt - (sum + bf - disc));
        if (diffRaw > 2.0 && diffExtras > 2.0) mathErr = true;
      }
    }
    return mathErr;
  });

  const flaggedBills = flaggedList.length;
  const totals       = processedBills.map(b => b.data && b.data.page_total ? parseFloat(b.data.page_total) : 0);
  const avgTotal     = totalBills > 0
    ? (totals.reduce((a, b) => a + b, 0) / totalBills).toFixed(2)
    : '0.00';

  // ── Stat cards ───────────────────────────────────────────────────────────
  const setVal = (id, val) => {
    const el = document.getElementById(id);
    if (el) el.innerText = val;
  };
  setVal('stat-total-bills-val',  totalBills);
  setVal('stat-total-items-val',  totalItems);
  setVal('stat-flagged-bills-val', flaggedBills);
  setVal('stat-avg-total-val',    `₹${avgTotal}`);

  // ── Aggregate vendor totals and product quantities ───────────────────────
  const vendorTotals      = {};
  const productQuantities = {};

  processedBills.forEach(b => {
    if (!b.data) return;
    const vendor    = b.data.vendor_name || 'Unknown';
    const billTotal = parseFloat(b.data.page_total) || 0;
    vendorTotals[vendor] = (vendorTotals[vendor] || 0) + billTotal;

    if (b.data.line_items) {
      b.data.line_items.forEach(item => {
        const prod = item.item_description || 'Unknown';
        const qty  = parseFloat(item.quantity) || 0;
        productQuantities[prod] = (productQuantities[prod] || 0) + qty;
      });
    }
  });

  // ── Top 5 vendors ────────────────────────────────────────────────────────
  const vendorsBody = document.getElementById('analytics-vendors-body');
  if (vendorsBody) {
    const sortedVendors = Object.entries(vendorTotals).sort((a, b) => b[1] - a[1]).slice(0, 5);
    vendorsBody.innerHTML = sortedVendors.length === 0
      ? `<tr><td colspan="2" class="text-muted text-center">No data available</td></tr>`
      : sortedVendors.map(([v, amt]) =>
          `<tr><td>${escapeHtml(v)}</td><td class="text-right">₹${amt.toFixed(2)}</td></tr>`
        ).join('');
  }

  // ── Top 5 products ───────────────────────────────────────────────────────
  const productsBody = document.getElementById('analytics-products-body');
  if (productsBody) {
    const sortedProducts = Object.entries(productQuantities).sort((a, b) => b[1] - a[1]).slice(0, 5);
    productsBody.innerHTML = sortedProducts.length === 0
      ? `<tr><td colspan="2" class="text-muted text-center">No data available</td></tr>`
      : sortedProducts.map(([p, qty]) =>
          `<tr><td>${escapeHtml(p)}</td><td class="text-right">${qty}</td></tr>`
        ).join('');
  }

  // ── Flagged bills table ──────────────────────────────────────────────────
  const flaggedBody = document.getElementById('analytics-flagged-body');
  if (flaggedBody) {
    if (flaggedList.length === 0) {
      flaggedBody.innerHTML = `<tr><td colspan="4" class="text-muted text-center">No flagged bills</td></tr>`;
    } else {
      flaggedBody.innerHTML = flaggedList.map(b => {
        const num    = b.data.bill_number || 'Unknown';
        const vendor = b.data.vendor_name || 'Unknown';
        const date   = b.data.date || '-';
        const amt    = parseFloat(b.data.page_total) || 0;
        return `<tr>
          <td><a href="#" class="view-flagged-bill" data-idx="${processedBills.indexOf(b)}">#${escapeHtml(num)}</a></td>
          <td>${escapeHtml(vendor)}</td>
          <td>${escapeHtml(date)}</td>
          <td class="text-right">₹${amt.toFixed(2)}</td>
        </tr>`;
      }).join('');

      // Click a flagged bill row → navigate to Workspace and open that bill
      flaggedBody.querySelectorAll('.view-flagged-bill').forEach(a => {
        a.addEventListener('click', (e) => {
          e.preventDefault();
          const idx = parseInt(e.target.getAttribute('data-idx'));
          selectBillInWorkspace(processedBills[idx], idx);

          // Switch to the Workspace tab
          document.querySelectorAll('.tab-content').forEach(c => c.classList.remove('active'));
          document.getElementById('tab-workspace').classList.add('active');
          document.querySelectorAll('.nav-item').forEach(n => n.classList.remove('active'));
          document.getElementById('nav-workspace').classList.add('active');
        });
      });
    }
  }
}
