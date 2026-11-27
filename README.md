# Ledger AI v5 — Smart Bill Extraction

Ledger AI v5 is an AI-powered desktop application built with Electron, specifically designed to extract digitized, structured data from scanned or photographed handwritten Indian ledger bills. 

This simplified, Gemini-only edition provides a robust, high-performance pipeline with local cache resilience, automated math verification, and multi-key API rotation.

---

## Key Features in v5

* **Gemini-Only Architecture:** Simplified processing pipeline using the latest Google Gemini models (`gemini-3.5-flash`, `gemini-2.5-flash`, `gemini-3.1-flash-lite`, `gemini-2.5-flash-lite`, and `gemma-4-31b-it` fallback). No heavy local LLM overhead (e.g. Ollama) is required.
* **Multi-Key & Model Rotation:** Input multiple Gemini API keys. The application dynamically rotates through keys and fallback models if it encounters rate limits (429), server errors (503), or quota exhaustion.
* **Zero-Cost Local Caching:** Automatically computes a hash of input files. Re-processing the same document retrieves the structured data instantly from a local cache, saving API call quota.
* **Dual-Input Mode:** 
  * Drag-and-drop or browse local images (JPG, PNG) and PDFs.
  * Capture physical ledger sheets directly using a connected USB document camera or webcam.
* **Automatic Math Validation:** The app automatically recalculates row totals (`Price × Quantity`) and checks if they sum up to the page totals. Items with arithmetic discrepancies are highlighted with a red flag (🚩) for quick human review.
* **Local Data Storage:** Automatically groups and stores extracted ledger data in subfolders based on bill numbers (e.g., folder `2900-2999`).
* **Structured Export:** Export your reviewed and corrected data directly to **Excel (.xlsx)** or **JSON** formats.

---

## Installation & Setup (For Developers)

### Prerequisites
* [Node.js](https://nodejs.org/) (v18 or higher recommended)
* npm (comes packaged with Node.js)

### Installation Steps
1. Navigate into the application directory:
   ```bash
   cd ledger-desktop-app-v5
   ```
2. Install the application dependencies:
   ```bash
   npm install
   ```
3. Start the application in development mode:
   ```bash
   npm run dev
   ```

---

## Packaging for Deployment (Windows .exe)

To share this application with customers without requiring them to install Node.js, you can build a standalone package. Run one of the following scripts from the directory:

* **Portable Executable (Recommended for quick sharing):**
  ```bash
  npm run build
  ```
  Generates a single standalone `.exe` inside the `dist` folder. The customer can run this immediately without any installation.

* **Windows Installer:**
  ```bash
  npm run build:installer
  ```
  Generates an NSIS setup installer `.exe` inside the `dist` folder.

* **Zip Archive:**
  ```bash
  npm run pack:zip
  ```
  Creates a ready-to-share `LedgerAI-v5-win64.zip` in the `dist` folder containing the application binary and its dependencies.

---

## How to Use Ledger AI v5 (Step-by-Step)

### 1. Configure your API Keys
1. Open the application.
2. Navigate to the **Settings** tab.
3. Obtain one or more free Gemini API keys from [Google AI Studio](https://aistudio.google.com/).
4. Enter a name label (e.g., "Primary Key") and the API key, then click **Add Key**. 
*Note: Your keys are stored locally on your machine and are never shared or sent to any server other than Google's secure generative language API endpoints.*

### 2. Ingest Ledger Bills
1. Go to the **Intake & Queue** tab.
2. **From Files:** Drag and drop your scanned images or PDF invoices directly onto the drop zone, or click **browse files** to select them.
3. **From Camera:** Connect your USB camera. Select your camera source from the dropdown, click **Start Camera**, align the ledger document in the viewport, and click **Capture Image**.
4. Your documents will appear in the **Import & Process Queue** list.

### 3. Run the AI Audit
1. Click the **Run Batch Audit** button.
2. The **Audit Engine Activity Log** console will appear, showing the real-time processing logs. 
3. The engine automatically splits multi-page PDFs, rotates models if rate-limited, queries Gemini for structured data, and auto-saves the extracted results.

### 4. Review and Correct (Workspace)
1. Go to the **Workspace** tab.
2. Select a bill from the **Extracted Bills** sidebar list.
3. The scanned source document (image or PDF) will display on the left, and the AI-extracted digital invoice editor will display on the right.
4. **Check for Flags:** Scan the line items. Any row containing math calculation mismatch will be highlighted in red with a red flag icon (🚩).
5. Double-click and edit any text fields, prices, or quantities directly to make corrections.
6. Click **Save Corrections** to save your edits to the local file database.

### 5. Export Data
1. **Single Bill Export:** Select a bill in the Workspace and click **Export Excel**.
2. **Batch Export:** Click **Export Batch Excel** to export all loaded bills into a multi-sheet workbook, or **Export Batch Tally** to export XML vouchers compatible with Tally ERP9/Prime.
3. Click **Open Folder** to open the local computer directory where all digitized ledger files and original source images are safely archived on your hard drive.
