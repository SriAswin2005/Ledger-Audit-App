/**
 * renderer/renderer-init.js
 * ─────────────────────────────────────────────────────────────────────────────
 * App initialisation and tab navigation.
 *
 * LOAD ORDER: LAST — must be loaded after ALL other renderer modules because
 *             it calls functions defined in them (initCamera, loadProcessedBills,
 *             renderAnalytics, renderSettingsPage, updateQueueUI, etc.).
 *
 * Functions (globals)
 *   initApp()   Bootstrap the application on DOMContentLoaded.
 *
 * Event Listeners (attached at load time)
 *   tabItems → click            Switch between Intake / Workspace / Analytics / Settings.
 *   btnToggleMainSidebar → click  Collapse the main navigation sidebar.
 */

'use strict';

// ===========================================================================
// initApp
// ===========================================================================

/**
 * Bootstrap the renderer process:
 *  1. Load config from the main process.
 *  2. Set up the resilience/status push listener.
 *  3. Set up the update-available notification listener.
 *  4. Render the initial queue state.
 *  5. Initialise the camera device list.
 */
async function initApp() {
  // 1. Load persisted config
  appConfig = await window.api.getConfig();
  updateKeyStatusBadge();

  // 2. Resilience status push — fires whenever an audit makes an API call
  window.api.onResilienceUpdate((data) => {
    renderStatusDashboard(data);
  });

  // 3. Update availability notification — fires once after startup checks
  window.api.onUpdateStatus((result) => {
    if (!result || !result.hasUpdate) return;
    if (updateBadge) {
      updateBadge.style.display = 'flex';
      if (updateBadgeVersion) updateBadgeVersion.textContent = `v${result.latestVersion}`;
      updateBadge.title = result.releaseNotes
        ? `What's new:\n${result.releaseNotes}`
        : `Version ${result.latestVersion} is available`;
      updateBadge.onclick = () => {
        if (result.downloadUrl) window.api.openExternalUrl(result.downloadUrl);
      };
    }
  });

  // 4. Initial queue render
  updateQueueUI();

  // 5. Camera enumeration (non-blocking)
  initCamera();
}

// ===========================================================================
// Main Sidebar Toggle
// ===========================================================================

const btnToggleMainSidebar = document.getElementById('btn-toggle-main-sidebar');
const mainSidebar          = document.querySelector('.sidebar');

if (btnToggleMainSidebar && mainSidebar) {
  btnToggleMainSidebar.addEventListener('click', () => {
    mainSidebar.classList.toggle('collapsed');
  });
}

// ===========================================================================
// Tab Navigation
// ===========================================================================

/**
 * Handle tab clicks: deactivate all tabs, activate the clicked one,
 * and call the appropriate load/render function for the newly active tab.
 */
tabItems.forEach(item => {
  item.addEventListener('click', (e) => {
    e.preventDefault();
    const tabName = item.getAttribute('data-tab');

    // Toggle active classes
    tabItems.forEach(t => t.classList.remove('active'));
    item.classList.add('active');

    tabContents.forEach(content => {
      content.classList.remove('active');
      if (content.id === `tab-${tabName}`) content.classList.add('active');
    });

    // Per-tab initialisation
    switch (tabName) {
      case 'intake':
        pageTitle.innerText    = 'Intake & Queue';
        pageSubtitle.innerText = 'Capture or import handwritten bills to initiate audit processing.';
        initCamera();
        break;

      case 'workspace':
        pageTitle.innerText    = 'Audit Workspace';
        pageSubtitle.innerText = 'Review digitized bills, resolve flagged items, and sign off.';
        loadProcessedBills();
        break;

      case 'analytics':
        pageTitle.innerText    = 'Business Insights';
        pageSubtitle.innerText = 'Analytics trends, vendor volumes, and summary statistics.';
        renderAnalytics();
        break;

      case 'settings':
        pageTitle.innerText    = 'Settings';
        pageSubtitle.innerText = 'Manage API keys and view provider / quota status.';
        renderSettingsPage();
        break;
    }
  });
});

// ===========================================================================
// Bootstrap — entry point
// ===========================================================================

document.addEventListener('DOMContentLoaded', () => {
  initApp();
});
