/**
 * renderer/renderer-settings.js
 * ─────────────────────────────────────────────────────────────────────────────
 * Settings tab — API key management, Tally configuration, and key status badge.
 *
 * LOAD ORDER: After renderer-state.js and renderer-utils.js.
 *
 * Functions (globals)
 *   renderSettingsPage()       Render the full settings tab (called on tab switch).
 *   renderApiKeysList()        Re-render the API keys list card.
 *   updateKeyStatusBadge()     Update the header key-status badge (green/red).
 *   window.removeApiKey(idx)   Remove a key by index (called from inline onclick).
 *
 * Event Listeners (attached at load time)
 *   btnAddKey → click          Add a new API key to the config.
 *   btnSaveTallySettings → click  Save Tally ledger name and voucher type.
 */

'use strict';

// ===========================================================================
// renderSettingsPage
// ===========================================================================

/**
 * Render (or re-render) the full Settings tab.
 * Called whenever the user navigates to the Settings tab.
 */
function renderSettingsPage() {
  renderApiKeysList();
  refreshStatusDashboard();

  // Populate Tally settings inputs
  if (tallyPurchaseLedgerInput) tallyPurchaseLedgerInput.value = appConfig.tallyPurchaseLedger || 'Purchase Account';
  if (tallyVoucherTypeInput)    tallyVoucherTypeInput.value    = appConfig.tallyVoucherType    || 'Purchase';
}

// ===========================================================================
// renderApiKeysList
// ===========================================================================

/**
 * Re-render the API keys card with all currently configured Gemini keys.
 * Each key is shown masked (first 6 and last 4 characters visible).
 */
function renderApiKeysList() {
  if (!apiKeysList) return;
  apiKeysList.innerHTML = '';

  const keys = appConfig.geminiKeys || [];

  if (keys.length === 0) {
    apiKeysList.innerHTML = '<div class="empty-state-small">No API keys configured. Add one below.</div>';
    return;
  }

  keys.forEach((keyObj, idx) => {
    const card      = document.createElement('div');
    card.className  = 'api-key-card';

    // Show only first 6 and last 4 characters of the key
    const maskedKey = keyObj.key
      ? `${keyObj.key.slice(0, 6)}...${keyObj.key.slice(-4)}`
      : '(empty)';

    card.innerHTML = `
      <div class="api-key-info">
        <span class="api-key-label">${escapeHtml(keyObj.label || `Key ${idx + 1}`)}</span>
        <span class="api-key-masked">${maskedKey}</span>
      </div>
      <button class="btn btn-danger btn-sm" onclick="removeApiKey(${idx})">Remove</button>
    `;
    apiKeysList.appendChild(card);
  });
}

// ===========================================================================
// removeApiKey (window-exposed, called from inline onclick)
// ===========================================================================

/**
 * Remove a Gemini API key by index, persist the change, and update the UI.
 *
 * @param {number} idx - index of the key in appConfig.geminiKeys
 */
window.removeApiKey = async (idx) => {
  appConfig.geminiKeys.splice(idx, 1);
  renderApiKeysList();
  updateKeyStatusBadge();
  await window.api.saveConfig(appConfig);
};

// ===========================================================================
// updateKeyStatusBadge
// ===========================================================================

/**
 * Update the header API key status badge:
 *   Green + count  — one or more keys are configured
 *   Red + "No API Keys" — no keys configured
 */
function updateKeyStatusBadge() {
  if (!keyStatusBadge) return;
  const hasKeys = appConfig.geminiKeys && appConfig.geminiKeys.length > 0;

  if (hasKeys) {
    keyStatusBadge.innerHTML  = `<span class="status-dot green"></span> ${appConfig.geminiKeys.length} Key(s) Configured`;
    keyStatusBadge.className  = 'key-status-badge configured';
  } else {
    keyStatusBadge.innerHTML  = `<span class="status-dot red"></span> No API Keys`;
    keyStatusBadge.className  = 'key-status-badge missing';
  }
}

// ===========================================================================
// Event Listeners
// ===========================================================================

// Add new API key
if (btnAddKey) {
  btnAddKey.addEventListener('click', async () => {
    const key   = newKeyInput.value.trim();
    const label = newKeyLabel.value.trim() || `Key ${(appConfig.geminiKeys || []).length + 1}`;

    if (!key) {
      alert('Please enter an API key.');
      return;
    }

    if (!appConfig.geminiKeys) appConfig.geminiKeys = [];
    appConfig.geminiKeys.push({ key, label });

    newKeyInput.value = '';
    newKeyLabel.value = '';
    renderApiKeysList();
    updateKeyStatusBadge();

    const result = await window.api.saveConfig(appConfig);
    if (result && result.success) {
      showToast('API key saved!', 'success');
    } else {
      showToast('Key added but failed to save to disk.', 'error');
    }
  });
}

// Save Tally settings (purchase ledger name + voucher type)
if (btnSaveTallySettings) {
  btnSaveTallySettings.addEventListener('click', async () => {
    appConfig.tallyPurchaseLedger = (tallyPurchaseLedgerInput?.value.trim()) || 'Purchase Account';
    appConfig.tallyVoucherType    = (tallyVoucherTypeInput?.value.trim())    || 'Purchase';

    const result = await window.api.saveConfig(appConfig);
    if (result && result.success) {
      showToast('Tally settings saved!', 'success');
    } else {
      showToast('Failed to save settings.', 'error');
    }
  });
}
