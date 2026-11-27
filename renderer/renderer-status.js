/**
 * renderer/renderer-status.js
 * ─────────────────────────────────────────────────────────────────────────────
 * Provider health, quota, and status dashboard (shown in the Settings tab).
 *
 * LOAD ORDER: After renderer-state.js and renderer-utils.js.
 *
 * Functions (globals)
 *   refreshStatusDashboard()       Fetch status from main and render.
 *   renderStatusDashboard(status)  Render provider health + quota display.
 *
 * Event Listeners (attached at load time)
 *   btnCheckHealth → click    Ping the Gemini API and show latency.
 *   btnResetQuota → click     Reset today's quota counters.
 *   btnClearCache → click     Delete all cached AI responses (with confirm).
 */

'use strict';

// ===========================================================================
// refreshStatusDashboard
// ===========================================================================

/**
 * Fetch the latest provider/quota status from the main process and
 * render it in the settings tab dashboard.
 * Errors are silently suppressed (best-effort display).
 */
async function refreshStatusDashboard() {
  try {
    const status = await window.api.getResilienceStatus();
    renderStatusDashboard(status);
  } catch (e) {
    console.error('[Status] Failed to fetch status:', e);
  }
}

// ===========================================================================
// renderStatusDashboard
// ===========================================================================

/**
 * Render all status dashboard components from a status snapshot object.
 *
 * Updates:
 *  - Header provider/model badge labels
 *  - Settings tab provider info row
 *  - Quota progress bar and counts
 *  - Per-model quota breakdown list
 *
 * @param {{
 *   gemini?: { currentKey: string, currentModel: string },
 *   quota?:  { todayTotal: number, dailyLimit: number, daily: object, modelLimits: object }
 * }} status
 */
function renderStatusDashboard(status) {
  if (!status) return;

  // ── Header badge labels (provider name + active model) ───────────────────
  if (status.gemini) {
    const isNone = status.gemini.currentKey === 'none' || status.gemini.currentModel === 'none';

    if (headerProviderLabel) headerProviderLabel.innerText = isNone ? 'Provider: None' : 'Provider: Gemini';
    if (headerModelLabel)    headerModelLabel.innerText    = status.gemini.currentModel !== 'none'
      ? status.gemini.currentModel
      : 'No API Active';
    if (currentModelName)    currentModelName.innerText    = status.gemini.currentModel !== 'none'
      ? status.gemini.currentModel
      : 'No API Active';

    // Colour the status dot (green = active, red = no key/model)
    if (providerStatusIndicator) {
      const dot = providerStatusIndicator.querySelector('.status-dot');
      if (dot) {
        dot.style.background  = isNone ? '#e74c3c' : '#2ecc71';
        dot.style.boxShadow   = isNone
          ? '0 0 8px rgba(231, 76, 60, 0.4)'
          : '0 0 8px rgba(46, 204, 113, 0.4)';
      }
    }
  }

  // ── Provider info row in Settings ────────────────────────────────────────
  if (status.gemini) {
    const g = status.gemini;
    if (currentProviderName) currentProviderName.innerText = 'Gemini';
    if (currentModelName)    currentModelName.innerText    = g.currentModel || '—';
    if (currentKeyLabel)     currentKeyLabel.innerText     = g.currentKey   || '—';
  }

  // ── Quota progress bar and counts ────────────────────────────────────────
  if (status.quota) {
    const q          = status.quota;
    const todayTotal = q.todayTotal || 0;
    const limit      = q.dailyLimit || 1500;
    const remaining  = Math.max(0, limit - todayTotal);
    const pct        = Math.min(100, Math.round((todayTotal / limit) * 100));

    if (quotaProgressBar) {
      quotaProgressBar.style.width = `${pct}%`;
      quotaProgressBar.className   = `progress-fill ${
        pct >= 80 ? 'progress-fill-red' : pct >= 50 ? 'progress-fill-yellow' : 'progress-fill-green'
      }`;
    }

    if (quotaToday)     quotaToday.innerText     = todayTotal;
    if (quotaLimit)     quotaLimit.innerText     = limit;
    if (quotaRemaining) quotaRemaining.innerText = remaining;

    // ── Per-model quota breakdown ──────────────────────────────────────────
    const perModelContainer = document.getElementById('per-model-quota-list');
    if (perModelContainer && q.modelLimits) {
      perModelContainer.innerHTML = '';

      for (const [model, modelLimit] of Object.entries(q.modelLimits)) {
        // Sum calls across all keys for this model today
        let modelDailyTotal = 0;
        if (q.daily && q.daily[model]) {
          for (const count of Object.values(q.daily[model])) {
            modelDailyTotal += count;
          }
        }

        const modelPct    = Math.min(100, Math.round((modelDailyTotal / modelLimit) * 100));
        const colorClass  = modelPct >= 100 ? 'progress-fill-red'
                          : modelPct >= 80  ? 'progress-fill-yellow'
                          : 'progress-fill-green';

        perModelContainer.innerHTML += `
          <div style="font-size: 0.85rem;">
            <div style="display: flex; justify-content: space-between; margin-bottom: 0.2rem; color: #e2e8f0;">
              <span>${escapeHtml(model)}</span>
              <span>${modelDailyTotal} / ${modelLimit}</span>
            </div>
            <div class="progress-track" style="height: 4px;">
              <div class="progress-fill ${colorClass}" style="width: ${modelPct}%;"></div>
            </div>
          </div>
        `;
      }
    }
  }
}

// ===========================================================================
// Event Listeners
// ===========================================================================

// Check Health button — ping Gemini and show latency
if (btnCheckHealth) {
  btnCheckHealth.addEventListener('click', async () => {
    btnCheckHealth.innerText = 'Checking...';
    btnCheckHealth.setAttribute('disabled', 'true');
    try {
      const health = await window.api.checkProviderHealth();
      renderStatusDashboard({ gemini: health.gemini });
      showToast('Health check complete!', 'success');
    } catch (e) {
      showToast(`Health check failed: ${e.message}`, 'error');
    } finally {
      btnCheckHealth.innerText = 'Check Health';
      btnCheckHealth.removeAttribute('disabled');
    }
  });
}

// Reset Quota button
if (btnResetQuota) {
  btnResetQuota.addEventListener('click', async () => {
    await window.api.resetQuota();
    showToast('Daily quota counter reset.', 'success');
    refreshStatusDashboard();
  });
}

// Clear Cache button (also appears inside the dev modal — both share the same element ID)
if (btnClearCache) {
  btnClearCache.addEventListener('click', async () => {
    const confirmed = confirm(
      'Clear all cached AI responses?\n\n' +
      'The next audit on the same files will re-call the Gemini API and use quota.'
    );
    if (!confirmed) return;
    await window.api.clearCache();
    showToast('Response cache cleared. Next audit will call the API fresh.', 'success');
    refreshStatusDashboard();
  });
}
