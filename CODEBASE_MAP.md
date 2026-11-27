# Ledger AI v5.3 — Codebase Map

> **Purpose:** This file is the single navigation guide for this codebase.
> Every AI model, developer, or contributor can answer "where is X?" by reading this file alone.
> Line ranges are exact for v5.3.0. Update them after any structural change.

---

## Project Overview

**Electron desktop app** that extracts structured data from scanned/photographed handwritten bills using the Gemini AI API.

- **Main Process** (`main.js` + `src/`): Node.js, handles files, IPC, AI calls
- **Renderer Process** (`renderer/` + `index.html`): Browser JS, handles all UI
- **Bridge**: `preload.js` exposes a safe `window.api` object via contextBridge

---

## 📁 Root Files

### [`main.js`](./main.js) — 170 lines
Slim orchestrator. Sets up directories, loads modules, registers IPC handlers, creates the window.

| Function | Lines | Description |
|----------|-------|-------------|
| `initModules()` | 33–37 | Lazy-loads ApiManager and configManager after Electron is ready |
| `initApiManager(cb)` | 44–52 | Creates/replaces the ApiManager instance; called on startup and on config save |
| `getApiManager()` | 55 | Returns the current apiManager instance |
| `createWindow()` | 69–95 | Creates the BrowserWindow with security settings |
| `runStartupChecks()` | 102–116 | Heartbeat + update check against Supabase (non-blocking) |
| `registerAllIpc()` | 124–148 | Calls each IPC module's register() function with its required dependencies |

---

## 📁 `src/` — Backend Modules

### [`src/config-manager.js`](./src/config-manager.js)
Persistent config (API keys, Tally settings) stored in Electron userData as JSON.

| Function | Lines | Description |
|----------|-------|-------------|
| `loadConfig()` | ~30 | Read config from disk, return defaults if missing |
| `saveConfig(config)` | ~50 | Write config object to disk |

---

### [`src/api-manager.js`](./src/api-manager.js) — 329 lines
Orchestrates the AI extraction pipeline. Manages provider selection, caching, and quota gating.

| Function / Method | Lines | Description |
|------------------|-------|-------------|
| `constructor(opts)` | 1–80 | Initialise GeminiProvider, ResponseCache, QuotaTracker |
| `processFileWithKey(buffer, filename, stableCacheKey)` | 82–145 | Cache-hit check → quota check → API call with the current provider |
| `computeStableCacheKey(srcDocBytes, batchLabel)` | 147–155 | SHA-256 of the original source bytes + batch label for stable caching |
| `getStatus()` | 157–200 | Returns snapshot of current model/key, quota, cache stats |
| `checkHealth()` | 202–215 | Delegates to GeminiProvider.checkHealth() |
| `clearCache()` | 217–220 | Deletes all .json files from the cache directory |
| `resetQuota()` | 222–225 | Resets today's quota counters |

---

### [`src/providers/gemini-provider.js`](./src/providers/gemini-provider.js) — 363 lines
Low-level Gemini API integration with key/model rotation and exponential backoff retry.

| Function / Method | Lines | Description |
|------------------|-------|-------------|
| `constructor(config)` | 1–60 | Build ordered key+model rotation list from config |
| `extractBillData(fileBuffer, mimeType)` | 62–180 | Send a file to Gemini, retry on 429/503, rotate keys on exhaustion |
| `_buildRotationList(config)` | 182–220 | Create `[{key, label, model}]` rotation array from config keys |
| `_sendRequest(fileBuffer, mimeType, keyObj)` | 222–290 | Single Gemini API HTTP request |
| `checkHealth()` | 292–330 | Lightweight ping to measure API latency |
| `getCurrentState()` | 332–350 | Returns `{currentKey, currentModel}` snapshot |

---

### [`src/providers/base-provider.js`](./src/providers/base-provider.js) — 49 lines
Abstract base class for LLM providers. All providers must implement `extractBillData()` and `checkHealth()`.

---

### [`src/quota-tracker.js`](./src/quota-tracker.js) — 251 lines
Persistent daily API call quota counter, stored as JSON in userData.

| Function / Method | Lines | Description |
|------------------|-------|-------------|
| `constructor(dataFile, modelCount)` | 66–71 | Load + maybe-reset daily counters |
| `recordCall(modelName, keyLabel)` | 152–169 | Increment daily + total counters and persist |
| `getStats()` | 183–193 | Returns full stats object including todayTotal and limits |
| `getDailyLimit()` | 199–201 | Returns the aggregate daily cap |
| `getModelLimit(modelName)` | 209–211 | Per-model limit (falls back to 500 for unknown models) |
| `getDailyModelTotal(modelName)` | 218–228 | Sum of today's calls for one model across all keys |
| `getRemainingQuota()` | 234–237 | Remaining calls = limit − todayTotal |
| `reset()` | 243–247 | Clear today's counters (preserves historical totals) |

---

### [`src/resilience/cache.js`](./src/resilience/cache.js) — 141 lines
Content-addressed on-disk response cache with a 24-hour TTL.

| Function / Method | Lines | Description |
|------------------|-------|-------------|
| `constructor(cacheDir)` | 22–30 | Create cache directory if needed |
| `getCacheKey(fileBuffer, promptText)` | 39–44 | SHA-256(file + prompt) |
| `get(key)` | 52–77 | Return cached entry or null (miss / expired) |
| `set(key, responseText)` | 85–92 | Write a new cache entry |
| `getStats()` | 99–117 | Return hit/miss counts and total file count |
| `clear()` | 122–137 | Delete all .json files from the cache directory |

---

### [`src/resilience/backoff.js`](./src/resilience/backoff.js) — 51 lines
Exponential backoff utilities for retry logic.

| Function | Lines | Description |
|----------|-------|-------------|
| `calculateBackoff(attempt, baseMs, maxMs)` | 28–32 | Exponential + uniform jitter, capped at maxMs |
| `sleep(ms)` | 40–42 | Promise-based delay |

---

### [`src/validation/preflight.js`](./src/validation/preflight.js) — 149 lines
Pre-flight file validation before an API call.

| Function | Lines | Description |
|----------|-------|-------------|
| `matchesMagic(buf, magic)` | 32–35 | Check leading bytes against a magic-byte pattern |
| `detectType(buf)` | 42–47 | Returns `'JPEG'` / `'PNG'` / `'PDF'` / `null` |
| `countPdfPages(buf)` | 58–65 | Heuristic page count from the first 50 KB |
| `validateFile(filePath)` | 81–146 | Full validation (exists, size, readable, format) → `{valid, reason, fileType}` |

---

### [`src/update-checker.js`](./src/update-checker.js)
Supabase-based update checking and heartbeat.

| Function | Lines | Description |
|----------|-------|-------------|
| `generateOrLoadDeviceId()` | 28–36 | UUID persisted in userData/device-id.json |
| `sendHeartbeat(deviceId, appVersion)` | 39–52 | POST to Supabase `devices` table (upsert) |
| `_isNewer(remote, current)` | 55–61 | Semver comparison |
| `_isTargeted(targetDevices, deviceId)` | 68–75 | Check if this device is in the rollout list |
| `checkForUpdate(currentVersion, deviceId)` | 82–102 | Fetch `app_config` from Supabase, return update info |

---

## 📁 `src/ipc/` — IPC Handler Modules

> Each module exports a `register*({ ipcMain, ...deps })` function.
> Called from `registerAllIpc()` in `main.js`.

### [`src/ipc/ipc-config.js`](./src/ipc/ipc-config.js)
Config, status, cache, quota, and update system IPC.

| IPC Channel | Handler Location | Description |
|-------------|-----------------|-------------|
| `get-config` | line 36 | Returns the full config object |
| `save-config` | line 41 | Saves config + reinitialises ApiManager |
| `get-resilience-status` | line 52 | Returns status snapshot (cache + quota + provider) |
| `clear-cache` | line 63 | Deletes all cached responses |
| `reset-quota` | line 71 | Resets today's call counters |
| `get-device-id` | line 79 | Returns the persisted device UUID |
| `open-external-url` | line 85 | Opens URL in system browser (https:// only) |
| `check-provider-health` | line 93 | Pings Gemini API, returns latency |

---

### [`src/ipc/ipc-file-ops.js`](./src/ipc/ipc-file-ops.js)
All file-system operations.

| IPC Channel | Handler Location | Description |
|-------------|-----------------|-------------|
| `open-output-folder` | line 42 | Opens extracted_jsons (or specific subfolder) in Explorer |
| `select-files` | line 60 | Native file picker → `[{name, path, type, size}]` |
| `read-image-base64` | line 78 | Read a file and return a base64 data-URL |
| `save-captured-image` | line 92 | Save camera capture JPEG to unprocessed_images/ |
| `delete-file` | line 100 | Delete a file from disk |
| `import-image-to-workspace` | line 112 | File picker + copy to unprocessed_images/ |

---

### [`src/ipc/ipc-bills.js`](./src/ipc/ipc-bills.js)
Bill persistence (save and load).

| IPC Channel | Handler Location | Description |
|-------------|-----------------|-------------|
| `save-processed-bill` | line 55 | Compute folder hierarchy, copy source PDF, write JSON |
| `load-processed-bills` | line 107 | Recursive scan of extracted_jsons → flat list |

---

### [`src/ipc/ipc-audit.js`](./src/ipc/ipc-audit.js)
The full audit pipeline.

| Function / Channel | Lines | Description |
|-------------------|-------|-------------|
| `combinePDFs(pdfPaths, UNPROCESSED_DIR)` | 42–62 | Merge multiple PDFs into one using pdf-lib |
| `mergeMultiPageBills(bills, sendStatus, UNPROCESSED_DIR)` | 69–215 | Detect B/F continuation chains and merge pages. Three rules must ALL pass: (1) next bill has brought_forward, (2) bill numbers are sequential (+1), (3) next bill has NO vendor_name AND NO date (genuine continuation page — if it has its own vendor/date it is a new standalone bill with a previous balance written, not a continuation). Rejection gate: C/F vs B/F mismatch > ±5 rupees stops the chain. |
| `run-audit` IPC handler | 205–310 | Stage 1: preflight → Stage 2: image→PDF → Stage 3: batch API → Stage 4: merge |

---

## 📁 `src/utils/` — Utility Modules

### [`src/utils/json-utils.js`](./src/utils/json-utils.js)
JSON parsing helpers for AI responses.

| Function | Lines | Description |
|----------|-------|-------------|
| `cleanJsonText(text)` | 24–45 | Strip code fences and fix invalid escape sequences |
| `tryParseJson(text)` | 55–72 | Parse JSON with 3 fallback strategies |
| `delay(ms)` | 80–82 | Promise-based sleep |

---

### [`src/utils/folder-migrate.js`](./src/utils/folder-migrate.js)
One-time idempotent migration to the two-level numeric folder hierarchy.

| Function | Lines | Description |
|----------|-------|-------------|
| `findJsonFiles(dir)` | 38–50 | Recursively list all .json files under a directory |
| `deleteEmptyFoldersRecursive(dir, extractedDir)` | 58–72 | Remove empty directories bottom-up |
| `migrateFolderStructure(extractedDir)` | 86–130 | Move old flat bill files into thousandLower/hundredLower hierarchy |

---

## 📁 `renderer/` — Renderer Modules

> All loaded as plain `<script>` tags in `index.html` (line 682+).
> **Load order is strict** — see comment block in `index.html`.
> All modules share globals declared in `renderer-state.js`.

---

### [`renderer/renderer-state.js`](./renderer/renderer-state.js) — LOAD FIRST
Global state variables and all ~60 DOM element references.

| Global | Type | Description |
|--------|------|-------------|
| `queue` | `Array` | Files waiting for the next audit |
| `processedBills` | `Array` | All bills loaded from disk (workspace sidebar) |
| `currentBill` | `object\|null` | Currently open bill in the editor |
| `currentBillIndex` | `number\|null` | Index of currentBill in processedBills |
| `activeCameraStream` | `MediaStream\|null` | Active webcam stream |
| `appConfig` | `object` | In-memory mirror of persisted config |

---

### [`renderer/renderer-utils.js`](./renderer/renderer-utils.js)
Shared utility functions.

| Function | Lines | Description |
|----------|-------|-------------|
| `escapeHtml(str)` | 24–30 | HTML-encode user content for safe insertion |
| `showToast(message, type)` | 44–65 | Self-dismissing toast notification (3.5 s) |

---

### [`renderer/renderer-camera.js`](./renderer/renderer-camera.js)
Webcam capture for the Intake tab.

| Function | Lines | Description |
|----------|-------|-------------|
| `initCamera()` | 33–57 | Enumerate video devices, populate select, restore preference |
| `startStream(deviceId)` | 66–88 | Request camera access, attach stream to `<video>` |
| `stopCamera()` | 97–110 | Stop all tracks, reset UI to placeholder state |
| Event listeners | 116–145 | cameraSelect change, btnStartCamera click, btnCapture click |

---

### [`renderer/renderer-queue.js`](./renderer/renderer-queue.js)
File queue management for the Intake tab.

| Function | Lines | Description |
|----------|-------|-------------|
| `updateQueueUI()` | 28–52 | Re-render the queue list and update button/count state |
| `window.removeQueueItem(index)` | 62–69 | Remove one item from queue (also deletes captures from disk) |
| Event listeners | 74–116 | browseFilesLink click, dropZone drag/drop, btnClearQueue click |

---

### [`renderer/renderer-workspace.js`](./renderer/renderer-workspace.js) — LOAD BEFORE export + audit
Bill sidebar tree and editor pane.

| Function | Lines | Description |
|----------|-------|-------------|
| `loadProcessedBills()` | 33–37 | Fetch all bills from IPC, call renderBillsSidebarList |
| `renderBillsSidebarList()` | 45–153 | Hierarchical 1000/100-range folder tree with expand/collapse and search |
| `selectBillInWorkspace(bill, idx)` | 162–225 | Load bill into editor, show source PDF/image, populate form |
| `renderLineItemsTable()` | 234–275 | Render the editable line items grid with math-check indicators |
| `evaluateRowMath(row)` | 284–292 | Returns true if price×qty ≈ total (±2 rupee tolerance) |
| `window.updateRowField(rowIdx, field, val)` | 302–340 | Inline edit: update field, auto-calc total, patch row style |
| `window.toggleRowFlag(rowIdx)` | 349–354 | Toggle is_flagged on one line item |
| `window.deleteRow(rowIdx)` | 400–415 | Remove line item by index, re-render, and re-validate |
| `triggerAutoSave()` | 418–435 | Debounced 1-second auto-save after any change (including row edits) |
| `evaluateBillValidationStatus(skipSidebarUpdate)` | 440–510 | 3-check validation → badge + flag button + auto-save trigger |
| Event listeners | 515–600 | billSearch, sidebar toggle, btnFlagBill, all edit inputs |
| Edit Rows Mode | 600–760 | btnEditRows, btnEditRowsCancel, btnEditRowsConfirm, btnExitEditRows, btnAddRow |

---

### [`renderer/renderer-export.js`](./renderer/renderer-export.js) — LOAD AFTER workspace
All export and persistence handlers.

| Function | Lines | Description |
|----------|-------|-------------|
| `computeCalcTotal(bill)` | 25–30 | Sum of all line-item total fields |
| `billIsFlagged(billWrapper)` | 38–63 | Returns true if bill has any math error or flag |
| btnExportExcel listener | 88–155 | Two-sheet .xlsx: Bill Summary (uses page_total as final total) + Line Items |
| btnOpenFolderSidebar listener | 160–165 | Open the root extracted_jsons folder in Explorer |
| btnExportBatchExcel listener | 170–265 | All bills → two-sheet .xlsx. Summary cols: Bill No, Date, Vendor, Pages Merged, Items Count, Calc. Total (sum of line items), Page Total (Declared — correct final total for single and merged bills), B/F, C/F, Discount, Paid, Balance, Math Error, Flagged. Uses `processedBills` directly — no merge chain re-detection. |
| btnExportBatchTally listener | 270–380 | All bills → Tally-compatible XML. Uses `page_total` as voucher amount (correct final total). |

---

### [`renderer/renderer-analytics.js`](./renderer/renderer-analytics.js)
Analytics tab rendering.

| Function | Lines | Description |
|----------|-------|-------------|
| `renderAnalytics()` | 20–115 | Stat cards, top-5 vendors, top-5 products, flagged bills table |

---

### [`renderer/renderer-settings.js`](./renderer/renderer-settings.js)
Settings tab: API key management + Tally config.

| Function | Lines | Description |
|----------|-------|-------------|
| `renderSettingsPage()` | 28–36 | Render the settings tab (calls renderApiKeysList + refreshStatusDashboard) |
| `renderApiKeysList()` | 44–65 | Show all API keys (masked) with remove button |
| `window.removeApiKey(idx)` | 74–80 | Remove key from config, persist, update badge |
| `updateKeyStatusBadge()` | 88–97 | Green/red badge in the header showing key count |
| Event listeners | 103–135 | btnAddKey click, btnSaveTallySettings click |

---

### [`renderer/renderer-status.js`](./renderer/renderer-status.js)
Provider health and quota status dashboard.

| Function | Lines | Description |
|----------|-------|-------------|
| `refreshStatusDashboard()` | 24–32 | Fetch status via IPC, call renderStatusDashboard |
| `renderStatusDashboard(status)` | 44–120 | Fill header labels, provider row, quota bar, per-model breakdown |
| Event listeners | 125–155 | btnCheckHealth, btnResetQuota, btnClearCache |

---

### [`renderer/renderer-devmodal.js`](./renderer/renderer-devmodal.js)
Hidden developer options modal (5-click trigger on Gemini badge).

| Function | Lines | Description |
|----------|-------|-------------|
| `openDevModal()` | 28–52 | Show modal, populate app version and device ID |
| `closeDevModal()` | 55–65 | Animate-close the modal |
| Event listeners | 68–90 | devModalClose, overlay click, Escape key, 5-click trigger |

---

### [`renderer/renderer-audit.js`](./renderer/renderer-audit.js) — LOAD AFTER workspace
Audit UI handler for the Intake tab.

| Function | Lines | Description |
|----------|-------|-------------|
| `appendConsole(message, type)` | 24–32 | Append a styled line to the audit console |
| btnRunAudit listener | 38–95 | Lock UI → call IPC → auto-validate + save each bill → navigate to Workspace |
| btnCloseConsole listener | 99–103 | Hide the console card |

---

### [`renderer/renderer-init.js`](./renderer/renderer-init.js) — LOAD LAST
App bootstrap and tab navigation.

| Function | Lines | Description |
|----------|-------|-------------|
| `initApp()` | 24–55 | Load config, set up push listeners (status, update), init queue + camera |
| Tab navigation listeners | 70–108 | Switch tabs, update title/subtitle, call per-tab loaders |
| `DOMContentLoaded` | 114 | Calls `initApp()` |

---

## 📁 Root Config Files

### [`preload.js`](./preload.js) — 50 lines
Context bridge — exposes `window.api.*` to renderer. **This is the complete IPC channel list available to all renderer modules.**

### [`package.json`](./package.json)
- **version**: `5.3.0`
- **appId**: `com.invariance.ledger-ai` (stable — no version suffix)
- **build**: electron-builder portable + NSIS installer
- **scripts**: `npm start`, `npm run build:installer`, `npm run pack`, `npm run pack:zip`

### [`index.html`](./index.html) — ~700 lines
Single-page HTML shell. All UI structure. Script tags at line ~682 load renderer modules in order.

### [`styles.css`](./styles.css)
Global stylesheet — dark theme, layout, components, animations.

---

## IPC Channel Quick Reference

| Channel | Direction | Module | Description |
|---------|-----------|--------|-------------|
| `get-config` | renderer → main | `ipc-config.js` | Load persisted config |
| `save-config` | renderer → main | `ipc-config.js` | Save config + reinit API |
| `get-resilience-status` | renderer → main | `ipc-config.js` | Status snapshot |
| `clear-cache` | renderer → main | `ipc-config.js` | Delete cached responses |
| `reset-quota` | renderer → main | `ipc-config.js` | Reset today's quota |
| `get-device-id` | renderer → main | `ipc-config.js` | Device UUID |
| `open-external-url` | renderer → main | `ipc-config.js` | Open URL in browser |
| `check-provider-health` | renderer → main | `ipc-config.js` | Ping Gemini API |
| `select-files` | renderer → main | `ipc-file-ops.js` | File picker dialog |
| `read-image-base64` | renderer → main | `ipc-file-ops.js` | File → base64 URL |
| `save-captured-image` | renderer → main | `ipc-file-ops.js` | Save camera JPEG |
| `delete-file` | renderer → main | `ipc-file-ops.js` | Delete file from disk |
| `open-output-folder` | renderer → main | `ipc-file-ops.js` | Open folder in Explorer |
| `import-image-to-workspace` | renderer → main | `ipc-file-ops.js` | Picker + copy to unprocessed/ |
| `save-processed-bill` | renderer → main | `ipc-bills.js` | Persist bill JSON + PDF |
| `load-processed-bills` | renderer → main | `ipc-bills.js` | Recursive bill list |
| `run-audit` | renderer → main | `ipc-audit.js` | Full 4-stage audit pipeline |
| `audit-status` | main → renderer | `ipc-audit.js` | Live console messages |
| `resilience-update` | main → renderer | `ipc-config.js` | Status push after API call |
| `update-status` | main → renderer | `main.js` | Update-available notification |

---

## Folder Structure

```
ledger-desktop-app-v5.3/
├── main.js                    ← Slim orchestrator (~170 lines)
├── preload.js                 ← Context bridge (IPC exposure)
├── index.html                 ← Single-page UI shell
├── styles.css                 ← Global dark theme stylesheet
├── package.json               ← version 5.3.0, appId: com.invariance.ledger-ai
│
├── renderer/                  ← Renderer process modules (12 files)
│   ├── renderer-state.js      ← Shared state + DOM refs (load FIRST)
│   ├── renderer-utils.js      ← escapeHtml, showToast
│   ├── renderer-camera.js     ← Webcam capture
│   ├── renderer-queue.js      ← File queue (intake tab)
│   ├── renderer-workspace.js  ← Bill editor + sidebar
│   ├── renderer-export.js     ← Save, Excel, JSON, Tally XML
│   ├── renderer-analytics.js  ← Analytics tab
│   ├── renderer-settings.js   ← API keys + Tally config
│   ├── renderer-status.js     ← Provider health + quota display
│   ├── renderer-devmodal.js   ← Hidden dev modal
│   ├── renderer-audit.js      ← Run audit UI handler
│   └── renderer-init.js       ← App init + tab nav (load LAST)
│
├── src/
│   ├── api-manager.js         ← Pipeline orchestrator
│   ├── config-manager.js      ← Config persistence
│   ├── quota-tracker.js       ← Daily API call counter
│   ├── update-checker.js      ← Supabase heartbeat + update check
│   │
│   ├── ipc/                   ← IPC handler modules
│   │   ├── ipc-config.js      ← Config/status/cache/quota IPC
│   │   ├── ipc-file-ops.js    ← File operation IPC
│   │   ├── ipc-bills.js       ← Bill save/load IPC
│   │   └── ipc-audit.js       ← Full audit pipeline IPC
│   │
│   ├── providers/
│   │   ├── base-provider.js   ← Abstract LLM provider base class
│   │   └── gemini-provider.js ← Gemini API + retry/rotation logic
│   │
│   ├── resilience/
│   │   ├── cache.js           ← On-disk response cache (24h TTL)
│   │   └── backoff.js         ← Exponential backoff helpers
│   │
│   ├── utils/
│   │   ├── json-utils.js      ← cleanJsonText, tryParseJson, delay
│   │   └── folder-migrate.js  ← One-time folder hierarchy migration
│   │
│   └── validation/
│       └── preflight.js       ← File validation (size, type, magic bytes)
│
└── build/
    └── icon.ico               ← App icon for installer + taskbar
```

---

*Last updated: v5.3.0*
