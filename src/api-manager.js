'use strict';

const fs = require('fs');
const path = require('path');
const os = require('os');

const GeminiProvider = require('./providers/gemini-provider');
const ResponseCache = require('./resilience/cache');
const QuotaTracker = require('./quota-tracker');

// ─── Extraction Prompt ────────────────────────────────────────────────────────

const EXTRACTION_PROMPT = `You are an expert Data Extraction model specialising in handwritten Indian ledger bills.
You will be given an image or scanned PDF of one or more handwritten bills.

=== CRITICAL READING RULES ===

1. BILL HEADER
   Extract the bill number, date, and vendor / shop name from the top of each bill.
   The bill number may be labelled "Bill No.", "No.", or simply a standalone number.
   Dates may be written in various formats (DD/MM/YY, DD-MM-YYYY, etc.).
   IMPORTANT: For continuation bills (e.g., page 2), the vendor name or date might NOT be written. 
   Do NOT guess, carry over, or hallucinate a vendor name or date from previous pages. 
   If it is not explicitly physically written on the current page, you MUST set it to null.

2. LINE ITEMS — PRICE vs QUANTITY ORDER
   In these bills the columns are NOT always in the standard order.
   The value written BEFORE the item name/description is the UNIT PRICE.
   The value written AFTER the item name/description is the QUANTITY.
   Apply this rule strictly for every line item.
   Example:  "12.50  Milk  5"  ->  price = 12.50,  quantity = 5

3. THE /- SYMBOL
   The symbol "/- " or "/-" appearing after a number is a currency/total separator,
   exactly like "=00" or ".00". It does NOT represent the digit 7.
   Example:  "1250/-"  ->  1250.00   (not 12507 or 1257)

4. OPTIONAL FIELDS
   Some bills include lines for Discount, Paid, and Balance at the bottom.
   Extract these if present; set them to null if not present.

5. CONFIDENCE FLAGS
   Note any lines that are smudged, crossed out, or ambiguous.

6. EXTRA CHARGES / ADJUSTMENTS AT BOTTOM
   - VALID CHARGES: Sometimes small adjustments (e.g., bus charges, miscellaneous amounts like "25 rupees") are written at the bottom. Include these as separate entries in the "line_items" array so the final calculations add up correctly.
   - CROSSED-OUT CHARGES: If any charge or item is crossed out or struck through, DO NOT add it to "line_items". The rule to exclude crossed-out items from calculations always takes precedence.

=== KNOWN OCR CORRECTIONS (EXCEPTIONS) ===
- Due to messy handwriting, the unit price for "nails" may look like "1530". 
- If you see "nails" with a price of "1530" or "1550", always output 1550.
- This is an exception to the strict physical rule below for this particular item with this price only.

=== ABSOLUTE NO-CALCULATION RULE ===

NEVER calculate, derive, or infer any numeric value from other values.
Every number you output MUST be physically written somewhere in the bill image.

If a field is not explicitly written in the bill, you MUST set it to null.
It is perfectly acceptable — and correct — to return null for total, balance,
or any other field when that value does not appear in the handwriting.

=== OUTPUT FORMAT ===

IMPORTANT:
- If the input contains MULTIPLE bills (e.g. a multi-page PDF with one bill per page),
  return a JSON ARRAY where each element is one bill object.
- If the input contains only ONE bill, return a single JSON OBJECT (not an array).
- Do NOT wrap output in markdown code fences (no \`\`\`json).
- Do NOT include any text outside the JSON.
- Do NOT use backslash escapes for characters like /-, =, or similar symbols inside strings.

Each bill object must follow this exact structure:
{
  "source_page_index": "integer (1-indexed page number of the bill within the document)",
  "bill_number": "string or null",
  "date": "string (as written) or null",
  "vendor_name": "string or null",
  "line_items": [
    {
      "item_description": "string or null",
      "quantity": 0.0,
      "price": 0.0,
      "total": 0.0
    }
  ],
  "brought_forward": 0.0,
  "carried_forward": 0.0,
  "page_total": 0.0,
  "discount": 0.0,
  "paid": 0.0,
  "balance": 0.0,
  "confidence_flags": {
    "description": "Describe any unreadable, ambiguous, or unusual entries here."
  }
}

Use null (not 0.0) for any field that is not explicitly written in the bill.`;

// ─── Default Gemini model list ────────────────────────────────────────────────
//
// Per-model daily free-tier limits:
//   gemini-3.5-flash      →   20 / day
//   gemini-2.5-flash      →   20 / day
//   gemini-3.1-flash-lite →  500 / day
//   gemini-2.5-flash-lite →   20 / day
//   gemma-4-31b-it        →  unlimited/untracked in UI
//   ─────────────────────────────────
//   Total daily budget    →  560 / day

const DEFAULT_MODEL_LIST = [
  'gemini-3.5-flash',             // Primary
  'gemini-2.5-flash',             // Fallback 1
  'gemini-3.1-flash-lite',        // Fallback 2
  'gemini-2.5-flash-lite',        // Fallback 3
  'gemma-4-31b-it',               // Fallback 4 (Quota untracked)
];

// ─── ApiManager ───────────────────────────────────────────────────────────────

/**
 * Simplified orchestrator for the ledger extraction pipeline:
 *   cache lookup → Gemini API (with key/model rotation) → cache write → quota tracking
 */
class ApiManager {
  /**
   * @param {{
   *   config: object,
   *   cacheDir: string,
   *   quotaFile: string,
   *   onStatusUpdate?: (message: string) => void
   * }} options
   */
  constructor({ config, cacheDir, quotaFile, onStatusUpdate }) {
    this.config = config;
    this.onStatusUpdate = typeof onStatusUpdate === 'function' ? onStatusUpdate : () => { };

    // Persistent API quota tracker
    const modelCount = DEFAULT_MODEL_LIST.length;
    this.quotaTracker = new QuotaTracker(quotaFile, modelCount);

    // Gemini provider — model list and keys come from config
    this.geminiProvider = new GeminiProvider({
      apiKeys: Array.isArray(config.geminiKeys) ? config.geminiKeys : [],
      modelList: DEFAULT_MODEL_LIST,
      prompt: EXTRACTION_PROMPT,
      onStatusUpdate: this.onStatusUpdate,
      quotaTracker: this.quotaTracker,
    });

    // Content-addressed on-disk response cache
    this.cache = new ResponseCache(cacheDir);
  }

  // ─── Private ────────────────────────────────────────────────────────────────

  _emit(message) {
    try {
      this.onStatusUpdate(message);
    } catch (_) { }
  }

  // ─── Public API ─────────────────────────────────────────────────────────────

  /**
   * Full extraction pipeline for a single file buffer.
   *
   * @param {Buffer} fileBuffer  - raw file bytes
   * @param {string} filename    - original filename (used in status messages)
   * @returns {Promise<string>}  raw text from the model
   */
  async processFile(fileBuffer, filename) {
    if (!fileBuffer || fileBuffer.length === 0) {
      throw new Error(`Empty buffer passed for "${filename}" — skipping.`);
    }
    const sizekb = (fileBuffer.length / 1024).toFixed(1);
    this._emit(`[Pipeline] "${filename}" — ${sizekb} KB`);

    // Cache key
    const cacheKey = this.cache.getCacheKey(fileBuffer, EXTRACTION_PROMPT);

    // Cache lookup
    if (this.config.cacheEnabled !== false) {
      const cached = this.cache.get(cacheKey);
      if (cached) {
        this._emit(`⚡ [Cache] Hit for "${filename}" — zero API calls used`);
        return cached.response;
      }
      this._emit(`[Cache] Miss — calling API for "${filename}"`);
    }

    // Detect MIME type from magic bytes
    let mimeType = 'application/pdf';
    if (fileBuffer.length >= 4) {
      const b = fileBuffer;
      if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) {
        mimeType = 'image/png';
      } else if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) {
        mimeType = 'image/jpeg';
      }
    }

    const pdfBase64 = fileBuffer.toString('base64');

    let rawText;

    this._emit(`[Gemini] Sending "${filename}" to API...`);
    rawText = await this.geminiProvider.extractBillData(pdfBase64, mimeType);

    const status = this.geminiProvider.getCurrentStatus();
    this._emit(
      `[Gemini] Extraction complete — model: ${status.currentModel}, key: ${status.currentKey}`
    );

    // Cache result
    if (this.config.cacheEnabled !== false) {
      this.cache.set(cacheKey, rawText);
      this._emit(`[Cache] Result stored for "${filename}"`);
    }

    return rawText;
  }

  /**
   * Compute a stable cache key from source bytes that don't change between
   * runs (e.g. the original PDF file bytes) plus a disambiguating label
   * (e.g. a page-range string).  Use this instead of hashing re-saved
   * pdf-lib sub-documents, which embed a fresh creation timestamp each run.
   *
   * @param {Buffer} stableBuffer - bytes that are identical across runs (original file)
   * @param {string} label        - e.g. "pages 1–25" to differentiate batches
   * @returns {string} SHA-256 hex digest
   */
  computeStableCacheKey(stableBuffer, label) {
    return this.cache.getCacheKey(
      stableBuffer,
      EXTRACTION_PROMPT + '\x00' + label  // null-byte separator avoids collisions
    );
  }

  /**
   * Like processFile() but accepts a pre-computed cache key.
   * Use with computeStableCacheKey() when the buffer that will be sent to the
   * API was re-created by pdf-lib (and therefore has a different hash each run)
   * but a stable key can be derived from the original source bytes.
   *
   * @param {Buffer} fileBuffer  - actual bytes to send to the API on a cache miss
   * @param {string} filename    - display name for status messages
   * @param {string} cacheKey   - pre-computed stable cache key
   * @returns {Promise<string>}  raw text from model (or from cache)
   */
  async processFileWithKey(fileBuffer, filename, cacheKey) {
    if (!fileBuffer || fileBuffer.length === 0) {
      throw new Error(`Empty buffer passed for "${filename}" — skipping.`);
    }
    const sizekb = (fileBuffer.length / 1024).toFixed(1);
    this._emit(`[Pipeline] "${filename}" — ${sizekb} KB`);

    // Cache lookup with stable key
    if (this.config.cacheEnabled !== false) {
      const cached = this.cache.get(cacheKey);
      if (cached) {
        this._emit(`⚡ [Cache] Hit for "${filename}" — zero API calls used`);
        return cached.response;
      }
      this._emit(`[Cache] Miss — calling API for "${filename}"`);
    }

    // Detect MIME type from magic bytes
    let mimeType = 'application/pdf';
    if (fileBuffer.length >= 4) {
      const b = fileBuffer;
      if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) {
        mimeType = 'image/png';
      } else if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) {
        mimeType = 'image/jpeg';
      }
    }

    const pdfBase64 = fileBuffer.toString('base64');

    this._emit(`[Gemini] Sending "${filename}" to API...`);
    const rawText = await this.geminiProvider.extractBillData(pdfBase64, mimeType);

    const status = this.geminiProvider.getCurrentStatus();
    this._emit(
      `[Gemini] Extraction complete — model: ${status.currentModel}, key: ${status.currentKey}`
    );

    // Store result under stable key
    if (this.config.cacheEnabled !== false) {
      this.cache.set(cacheKey, rawText);
      this._emit(`[Cache] Result stored for "${filename}"`);
    }

    return rawText;
  }

  /**
   * Returns a snapshot of component states for the UI.
   */
  getStatus() {
    return {
      cache: this.cache.getStats(),
      quota: this.quotaTracker.getStats(),
      gemini: this.geminiProvider.getCurrentStatus(),
    };
  }

  /**
   * Delete all on-disk cache entries.
   */
  clearCache() {
    this.cache.clear();
    this._emit('[Cache] All cached entries cleared');
  }

  /**
   * Reset the daily quota counters for all models and keys.
   */
  resetQuota() {
    this.quotaTracker.reset();
    this._emit('[Quota] Daily counters reset to zero');
  }

  /**
   * Check the health of the Gemini provider.
   */
  async checkHealth() {
    const result = {};
    try {
      result.gemini = await this.geminiProvider.checkHealth();
    } catch (e) {
      result.gemini = { available: false, latencyMs: 0, error: e.message };
    }
    return result;
  }
}

module.exports = ApiManager;
