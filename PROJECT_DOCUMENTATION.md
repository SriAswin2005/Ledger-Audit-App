# Ledger AI v5.3 — Complete Project Documentation

> **Purpose:** Single source of truth. Any developer or AI model should understand the entire system, make changes, add features, or debug issues solely by reading this — without reading source code.

---

## Table of Contents

1. [Project Overview](#1-project-overview)
2. [Problem Statement](#2-problem-statement)
3. [Technology Stack](#3-technology-stack)
4. [File Structure](#4-file-structure)
5. [Architecture Deep Dive](#5-architecture-deep-dive)
6. [Module Reference — Backend](#6-module-reference--backend)
7. [Module Reference — Frontend](#7-module-reference--frontend)
8. [The Gemini Extraction Prompt](#8-the-gemini-extraction-prompt)
9. [Data Model — Bill JSON Schema](#9-data-model--bill-json-schema)
10. [File System Layout (Runtime)](#10-file-system-layout-runtime)
11. [UI Layout Reference](#11-ui-layout-reference)

---

## 1. Project Overview

**Ledger AI** is a Windows desktop application built with Electron. It converts scanned/photographed handwritten Indian ledger bills into structured, reviewable, exportable digital data using Google Gemini AI.

**Version:** 5.3 | **Author:** Invariance Automation | **License:** MIT

---

## 2. Problem Statement

Indian shops maintain handwritten ledgers with bills containing: vendor name, bill number, date, line items (price before item, quantity after item), and page totals (B/F, C/F, Page Total, Discount, Paid, Balance).

**Why standard OCR fails:**
- Mixed Hindi/English handwriting
- Non-standard column order: price is written BEFORE the item name, quantity AFTER
- The `/-` currency symbol is misread as digit `7`
- Bills span multiple pages with carry-forward values

**Solution:** Google Gemini vision models with a carefully engineered prompt that enforces correct reading rules, then automatic arithmetic validation flags discrepancies for human review.

---

## 3. Technology Stack

| Layer | Technology | Notes |
|---|---|---|
| Desktop Shell | Electron v42.x | Node.js backend + Chromium frontend |
| Frontend | HTML5 + Vanilla JS + CSS3 | No framework, imperative DOM |
| Fonts | Google Fonts - Outfit | Weights 300-800, via CDN |
| AI Provider | Google Gemini API | REST via fetch(), no SDK |
| PDF | pdf-lib v1.17.x | Split multi-page PDFs, compile images |
| Config/Data | JSON files on disk | All local, nothing in the cloud |
| Packaging | electron-builder v26.x | Portable .exe or NSIS installer |

---

## 4. File Structure

```
ledger-desktop-app-v5.3/
├── main.js                    <- Electron main process, app entry point (slim orchestrator)
├── preload.js                 <- Context bridge: exposes IPC API to renderer
├── index.html                 <- Single HTML page, all UI tabs
├── styles.css                 <- All CSS
├── package.json               <- npm config, scripts, electron-builder config
├── make-icon.js               <- Script to generate build/icon.ico
├── README.md                  <- Quick-start guide
│
├── renderer/                  <- Renderer process modules (12 files)
│   ├── renderer-state.js
│   ├── renderer-utils.js
│   ├── renderer-camera.js
│   ├── renderer-queue.js
│   ├── renderer-workspace.js
│   ├── renderer-export.js
│   ├── renderer-analytics.js
│   ├── renderer-settings.js
│   ├── renderer-status.js
│   ├── renderer-devmodal.js
│   ├── renderer-audit.js
│   └── renderer-init.js
│
├── src/
│   ├── api-manager.js         <- Orchestrates: cache -> Gemini API -> response
│   ├── config-manager.js      <- Loads/saves user config (API keys, Tally settings)
│   ├── quota-tracker.js       <- Tracks daily API usage per model/key
│   ├── update-checker.js      <- Supabase heartbeat + update check
│   │
│   ├── ipc/                   <- IPC handler modules
│   │   ├── ipc-audit.js
│   │   ├── ipc-bills.js
│   │   ├── ipc-config.js
│   │   └── ipc-file-ops.js
│   │
│   ├── providers/
│   │   ├── base-provider.js
│   │   └── gemini-provider.js <- Gemini REST with retry/rotation
│   │
│   ├── resilience/
│   │   ├── backoff.js
│   │   └── cache.js           <- SHA-256 content-addressed disk cache
│   │
│   ├── utils/                 <- Utility modules
│   │   ├── json-utils.js
│   │   └── folder-migrate.js
│   │
│   └── validation/
│       └── preflight.js       <- File validation before API call
│
├── build/icon.ico             <- App icon
├── extracted_jsons/           <- (Runtime) Bill JSON + PDF storage
└── unprocessed_images/        <- (Runtime) Camera captures + temp PDFs
```

---

## 5. Architecture Deep Dive

### 5.1 Electron Three-Layer Model

```
+-----------------------------------------------------+
| RENDERER PROCESS (index.html + renderer/ modules)   |
| - All UI: tabs, forms, table editor, camera         |
| - Can ONLY call window.api.* (no Node.js access)    |
+------------------+---------------------------------+
                   | window.api.* (via contextBridge)
+------------------v---------------------------------+
| PRELOAD SCRIPT (preload.js)                        |
| - Translates window.api.* -> ipcRenderer.invoke()  |
| - Security firewall: exposes only safe methods     |
+------------------+---------------------------------+
                   | ipcMain.handle() responses
+------------------v---------------------------------+
| MAIN PROCESS (main.js + src/)                      |
| - Full Node.js: file system, network, crypto       |
| - Creates BrowserWindow                            |
| - Endpoints registered via src/ipc/ modules        |
| - Calls Gemini API, reads/writes all files         |
+-----------------------------------------------------+
```

**Rule for future changes:** Any new backend operation requires 3 steps:
1. `src/ipc/` - add `ipcMain.handle('channel-name', ...)` in a relevant module.
2. `preload.js` - expose via `contextBridge`.
3. `renderer/` - call via `window.api.methodName()` in a relevant module.

### 5.2 Complete IPC Channel Map (from preload.js)

| Channel | Direction | Description |
|---|---|---|
| `get-config` | R->M | Returns full config object |
| `save-config` | R->M | Saves config; reinitializes ApiManager |
| `get-resilience-status` | R->M | Returns quota, cache stats, active model/key |
| `clear-cache` | R->M | Deletes all cached API responses |
| `reset-quota` | R->M | Resets today's API counters |
| `check-provider-health` | R->M | Sends ping to Gemini, returns latency |
| `select-files` | R->M | Opens OS file picker |
| `save-captured-image` | R->M | Saves base64 JPEG from camera |
| `read-image-base64` | R->M | Reads file, returns base64 data URL |
| `delete-file` | R->M | Deletes file from disk |
| `open-output-folder` | R->M | Opens folder in Explorer |
| `import-image-to-workspace` | R->M | Opens picker, copies image to staging |
| `run-audit` | R->M | **Core pipeline.** Processes queued files |
| `save-processed-bill` | R->M | Saves bill JSON + PDF |
| `load-processed-bills` | R->M | Scans extracted_jsons/, returns all bills |
| `get-device-id` | R->M | Returns the persisted device UUID |
| `open-external-url` | R->M | Opens URL in system browser |
| `audit-status` | M->R | Push: real-time log during audit |
| `resilience-update` | M->R | Push: quota/model update |
| `update-status` | M->R | Push: update available notification |

### 5.3 End-to-End Data Flow

```text
User drops images/PDFs
        |
[1] PREFLIGHT VALIDATION (src/validation/preflight.js)
    - Checks size, existence, magic bytes (JPEG/PNG/PDF).
        |
[2] IMAGE BATCHING (ipc-audit.js)
    - Compiles all stray images into a single temporary PDF batch via pdf-lib.
        |
[3] PER-PDF PAGE-BATCH PROCESSING (ipc-audit.js)
    - Processes each PDF in chunks of 25 pages.
        |
[4] CACHE LOOKUP (api-manager.js + cache.js)
    - Key = SHA-256(original_file_bytes + promptText + batch_label).
    - Cache hit skips API call.
        |
[5] GEMINI API CALL (gemini-provider.js)
    - Auto-rotates keys and models on 429/503 errors. Applies exponential backoff.
        |
[6] JSON PARSING (json-utils.js)
    - 3-attempt resilient JSON parsing.
        |
[7] PAGE EXTRACTION (ipc-audit.js)
    - Extracts single pages from the batch PDF to attach to individual bills.
        |
[8] B/F CONTINUATION MERGE (ipc-audit.js)
    - Detects sequential multi-page bills carrying forward balances.
    - Merges line items and PDFs for genuine continuations (no new vendor/date).
        |
[9] POST-AUDIT VALIDATION (renderer-workspace.js)
    - Frontend auto-validates arithmetic (`price * qty = total`) and page totals.
        |
[10] PERSISTENCE (ipc-bills.js)
    - Saves JSON and PDF to `extracted_jsons/` using `thousandLower-thousandUpper/hundredLower-hundredUpper` folders.
```

---

## 6. Module Reference — Backend

### 6.1 `main.js`
**Role:** Slim orchestrator (~180 lines). Creates window, handles lifecycle, and registers IPCs.
**Key functions:**
- `initModules()`: Lazy-loads ApiManager and ConfigManager.
- `runStartupChecks()`: Calls `update-checker` to ping Supabase silently.
- `registerAllIpc()`: Injects dependencies into the `src/ipc/` handlers.

### 6.2 `src/ipc/` Handlers
- **`ipc-audit.js`**: Core pipeline (`run-audit`). Contains `combinePDFs()` for image batching and `mergeMultiPageBills()` for detecting Brought Forward chains.
- **`ipc-bills.js`**: Handles `save-processed-bill` (persisting to grouped folders) and `load-processed-bills` (recursive loading).
- **`ipc-config.js`**: Exposes config reads/writes, quota resets, cache clearing, health checks, and device ID fetching.
- **`ipc-file-ops.js`**: Handles native file dialogs, file deletions, base64 reading, and Explorer launching.

### 6.3 `src/api-manager.js`
**Role:** Orchestrates the cache, quota tracker, and provider.
- `processFileWithKey(buffer, name, cacheKey)`: Uses a precomputed stable cache key (important when pdf-lib regenerates sub-documents that have new bytes/timestamps, ensuring original file bytes are used for hashing).

### 6.4 `src/update-checker.js`
**Role:** Manages unique device ID generation and checks a remote Supabase instance for app updates or rollout targeting.

### 6.5 `src/quota-tracker.js` & `src/config-manager.js`
- **Config**: Stores API keys, cache flags, and Tally settings (e.g. `tallyPurchaseLedger`, `tallyVoucherType`).
- **Quota**: Daily limits (e.g., 20/day for Flash models) tracked per key and model. Auto-resets if the date changes.

### 6.6 Utilities & Resilience
- **`src/providers/gemini-provider.js`**: Makes the actual HTTP POST to Gemini. Rotates `currentKeyIdx` and `currentModelIdx` based on HTTP status codes.
- **`src/resilience/cache.js`**: SHA-256 content addressing. 24h TTL.
- **`src/resilience/backoff.js`**: Exponential backoff with jitter.
- **`src/utils/json-utils.js`**: `tryParseJson` and `cleanJsonText`.
- **`src/utils/folder-migrate.js`**: One-time structure migration.
- **`src/validation/preflight.js`**: Fast validation (size, magic bytes).

---

## 7. Module Reference — Frontend

The frontend logic resides entirely in the `renderer/` directory across 12 files. Load order matters.

1. **`renderer-state.js`**: (Load FIRST). Holds all global application state (`queue`, `processedBills`, `currentBill`, `appConfig`) and all DOM element references (`getElementById`).
2. **`renderer-utils.js`**: Exports `escapeHtml(str)` and `showToast(msg, type)`.
3. **`renderer-camera.js`**: Manages webcam enumeration, streaming (`navigator.mediaDevices.getUserMedia`), and still-frame capture.
4. **`renderer-queue.js`**: Renders the drag-and-drop queue on the Intake tab and handles item removal.
5. **`renderer-workspace.js`**: Heavy lifting for the Workspace tab. Renders the hierarchical sidebar, populates the editable invoice form, handles the inline "Edit Rows" mode, and executes `evaluateBillValidationStatus()` (math checks).
6. **`renderer-export.js`**: Handles `btnExportExcel` (single bill), `btnExportBatchExcel` (all bills, 2 sheets), and `btnExportBatchTally` (XML payload for Tally ERP9/Prime).
7. **`renderer-analytics.js`**: Computes totals, flags, and product velocity for the Analytics dashboard.
8. **`renderer-settings.js`**: Renders the API keys list and Tally configuration inputs.
9. **`renderer-status.js`**: Polls and renders the provider health status and API quota progress bars.
10. **`renderer-devmodal.js`**: Hidden developer options (triggered by 5-clicking the Gemini badge).
11. **`renderer-audit.js`**: Binds the `Run Audit` button, locks the UI, and appends live status logs to the console from IPC.
12. **`renderer-init.js`**: (Load LAST). Bootstraps the app, fetches config, sets up tab navigation, and registers IPC push listeners.

---

## 8. The Gemini Extraction Prompt

Defined as `EXTRACTION_PROMPT` in `src/api-manager.js`. **Most critical part of the system.**

**Rules Enforced:**
1. **Bill Header**: Bill no, Date, Vendor. (Null if not physically written).
2. **Column Order**: Price is BEFORE item, Quantity is AFTER.
3. **The /- Symbol**: Recognized as `.00` separator, not digit 7.
4. **Optional Fields**: B/F, C/F, Discount, Paid, Balance.
5. **Absolute No-Calculation**: Gemini must NEVER do math. It must only extract physically visible text. Missing fields are `null`.

---

## 9. Data Model — Bill JSON Schema

```json
{
  "source_page_index": 1,
  "bill_number": "2956",
  "date": "15/01/24",
  "vendor_name": "Ravi General Store",
  "line_items": [
    {
      "item_description": "Milk",
      "price": 12.50,
      "quantity": 5,
      "total": 62.50,
      "is_flagged": false
    }
  ],
  "brought_forward": 150.00,
  "carried_forward": 0,
  "page_total": 450.00,
  "discount": null,
  "paid": null,
  "balance": null,
  "confidence_flags": { "description": "Notes on ambiguity" },
  "is_flagged": false,
  "_pages_merged": 2,
  "_cumulative_page_total": 450.00,
  "source_file_path": "C:\\...\\extracted_jsons\\2000-2999\\2900-2999\\bill_2956_15-01-24.pdf",
  "path": "C:\\...\\extracted_jsons\\2000-2999\\2900-2999\\bill_2956_15-01-24.json"
}
```
*Note: `_pages_merged` and `_cumulative_page_total` are added by `ipc-audit.js` during multi-page merges.*

---

## 10. File System Layout (Runtime)

**userData:** `C:\Users\{username}\AppData\Roaming\Ledger AI\`

```
Ledger AI\
├── config-v4.json             <- API keys, Tally settings
├── quota-v5.json              <- Daily call counters
├── device-id.json             <- Unique UUID for updates
│
├── extracted_jsons\           <- Grouped by 1000s / 100s folders
│   ├── 2000-2999\
│   │   ├── 2900-2999\
│   │   │   ├── bill_2950_2024-01-15.json
│   │   │   └── bill_2950_2024-01-15.pdf
│   └── unknown\               <- Unreadable numbers
│
├── unprocessed_images\        <- Temp files (auto-deleted)
└── response-cache\            <- SHA-256 JSON responses (24h TTL)
```

---

## 11. UI Layout Reference

Refer to `renderer-state.js` for the exact ID mappings. Notable additions in v5.3 include:

- **Intake Tab**: Drop zone, camera select, console card.
- **Workspace Tab**: `bills-sidebar-list`, hierarchical folders, `display-calc-total` (live math check UI), `btn-export-batch-excel`, `btn-export-batch-tally` (for accounting integration), and the Edit Rows modal elements (`btn-edit-rows`, `btn-add-row`).
- **Settings Tab**: `tally-purchase-ledger`, `tally-voucher-type` inputs. Dev trigger hidden in header badge.
