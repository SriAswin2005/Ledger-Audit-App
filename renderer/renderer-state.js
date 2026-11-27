/**
 * renderer/renderer-state.js
 * ─────────────────────────────────────────────────────────────────────────────
 * Declares all shared application state and DOM element references as globals.
 *
 * LOAD ORDER: Must be the FIRST renderer script loaded in index.html.
 * Every other renderer module reads/writes these globals directly.
 *
 * Globals exposed
 * ───────────────
 *   State       : queue, processedBills, currentBill, currentBillIndex,
 *                 activeCameraStream, appConfig
 *   DOM (shell) : tabItems, tabContents, pageTitle, pageSubtitle,
 *                 keyStatusBadge
 *   DOM (intake): cameraSelect, cameraStream, cameraPlaceholder,
 *                 btnStartCamera, btnCapture, dropZone, browseFilesLink,
 *                 queueList, queueCount, btnClearQueue, btnRunAudit,
 *                 auditConsoleCard, consoleOutput, btnCloseConsole
 *   DOM (workspace): billSearch, billsSidebarList, emptyWorkspaceState,
 *                 activeWorkspaceContainer, activeFilenameDisplay,
 *                 activeBillImage, activeBillPdf, viewerPdfPlaceholder,
 *                 billValidationBadge, btnFlagBill, editBillNumber,
 *                 editBillDate, editVendorName, lineItemsTbody,
 *                 editBroughtForward, editCarriedForward, editPageTotal,
 *                 editDiscount, editPaid, editBalance, editAnomalies,
 *                 btnExportExcel, displayCalcTotal
 *   DOM (settings): apiKeysList, newKeyInput, newKeyLabel, btnAddKey,
 *                 btnSaveSettings, quotaProgressBar, quotaToday, quotaLimit,
 *                 quotaRemaining, btnResetQuota, btnClearCache, devTrigger,
 *                 devModalOverlay, devModalClose, updateBadge,
 *                 updateBadgeVersion, devAppVersion, devDeviceId,
 *                 currentProviderName, currentModelName, currentKeyLabel,
 *                 headerProviderLabel, headerModelLabel,
 *                 providerStatusIndicator, btnCheckHealth,
 *                 tallyPurchaseLedgerInput, tallyVoucherTypeInput,
 *                 btnSaveTallySettings
 */

'use strict';

// ===========================================================================
// Application State
// ===========================================================================

/** @type {Array} Files queued for the next audit run. */
let queue = [];

/** @type {Array} All bill objects loaded from disk (workspace sidebar). */
let processedBills = [];

/** @type {object|null} The currently selected bill in the workspace editor. */
let currentBill = null;

/** @type {number|null} Index of currentBill in processedBills. */
let currentBillIndex = null;

/** @type {MediaStream|null} Active webcam stream, null when camera is off. */
let activeCameraStream = null;

/** In-memory mirror of the persisted config (geminiKeys, cacheEnabled, etc.). */
let appConfig = {
  geminiKeys:          [],
  cacheEnabled:        true,
  tallyPurchaseLedger: 'Purchase Account',
  tallyVoucherType:    'Purchase'
};

// ===========================================================================
// DOM References — Shell
// ===========================================================================
const tabItems        = document.querySelectorAll('.nav-item');
const tabContents     = document.querySelectorAll('.tab-content');
const pageTitle       = document.getElementById('page-title');
const pageSubtitle    = document.getElementById('page-subtitle');
const keyStatusBadge  = document.getElementById('key-status-badge');

// ===========================================================================
// DOM References — Intake Tab
// ===========================================================================
const cameraSelect      = document.getElementById('camera-select');
const cameraStream      = document.getElementById('camera-stream');
const cameraPlaceholder = document.getElementById('camera-placeholder');
const btnStartCamera    = document.getElementById('btn-start-camera');
const btnCapture        = document.getElementById('btn-capture');
const dropZone          = document.getElementById('drop-zone');
const browseFilesLink   = document.getElementById('browse-files-link');
const queueList         = document.getElementById('queue-list');
const queueCount        = document.getElementById('queue-count');
const btnClearQueue     = document.getElementById('btn-clear-queue');
const btnRunAudit       = document.getElementById('btn-run-audit');
const auditConsoleCard  = document.getElementById('audit-console-card');
const consoleOutput     = document.getElementById('console-output');
const btnCloseConsole   = document.getElementById('btn-close-console');

// ===========================================================================
// DOM References — Workspace Tab
// ===========================================================================
const billSearch                = document.getElementById('bill-search');
const billsSidebarList          = document.getElementById('bills-sidebar-list');
const emptyWorkspaceState       = document.getElementById('empty-workspace-state');
const activeWorkspaceContainer  = document.getElementById('active-workspace-container');
const activeFilenameDisplay     = document.getElementById('active-filename-display');
const activeBillImage           = document.getElementById('active-bill-image');
const activeBillPdf             = document.getElementById('active-bill-pdf');
const viewerPdfPlaceholder      = document.getElementById('viewer-pdf-placeholder');
const billValidationBadge       = document.getElementById('bill-validation-badge');
const btnFlagBill               = document.getElementById('btn-flag-bill');
const editBillNumber            = document.getElementById('edit-bill-number');
const editBillDate              = document.getElementById('edit-bill-date');
const editVendorName            = document.getElementById('edit-vendor-name');
const lineItemsTbody            = document.getElementById('line-items-tbody');
const editBroughtForward        = document.getElementById('edit-brought-forward');
const editCarriedForward        = document.getElementById('edit-carried-forward');
const editPageTotal             = document.getElementById('edit-page-total');
const editDiscount              = document.getElementById('edit-discount');
const editPaid                  = document.getElementById('edit-paid');
const editBalance               = document.getElementById('edit-balance');
const editAnomalies             = document.getElementById('edit-anomalies');
const btnExportExcel            = document.getElementById('btn-export-excel');
const displayCalcTotal          = document.getElementById('display-calc-total');

// ===========================================================================
// DOM References — Settings Tab
// (API keys + quota + provider status + Tally settings + dev modal)
// ===========================================================================
const apiKeysList             = document.getElementById('api-keys-list');
const newKeyInput             = document.getElementById('new-key-input');
const newKeyLabel             = document.getElementById('new-key-label');
const btnAddKey               = document.getElementById('btn-add-key');
const btnSaveSettings         = document.getElementById('btn-save-settings');
const quotaProgressBar        = document.getElementById('quota-progress-bar');
const quotaToday              = document.getElementById('quota-today');
const quotaLimit              = document.getElementById('quota-limit');
const quotaRemaining          = document.getElementById('quota-remaining');
const btnResetQuota           = document.getElementById('btn-reset-quota');
const btnClearCache           = document.getElementById('btn-clear-cache');
const devTrigger              = document.getElementById('dev-trigger');
const devModalOverlay         = document.getElementById('dev-modal-overlay');
const devModalClose           = document.getElementById('dev-modal-close');
const updateBadge             = document.getElementById('update-badge');
const updateBadgeVersion      = document.getElementById('update-badge-version');
const devAppVersion           = document.getElementById('dev-app-version');
const devDeviceId             = document.getElementById('dev-device-id');
const currentProviderName     = document.getElementById('current-provider-name');
const currentModelName        = document.getElementById('current-model-name');
const currentKeyLabel         = document.getElementById('current-key-label');
const headerProviderLabel     = document.getElementById('header-provider-label');
const headerModelLabel        = document.getElementById('header-model-label');
const providerStatusIndicator = document.getElementById('provider-status');
const btnCheckHealth          = document.getElementById('btn-check-health');
const tallyPurchaseLedgerInput = document.getElementById('tally-purchase-ledger');
const tallyVoucherTypeInput   = document.getElementById('tally-voucher-type');
const btnSaveTallySettings    = document.getElementById('btn-save-tally-settings');
