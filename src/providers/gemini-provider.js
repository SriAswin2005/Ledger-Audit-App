'use strict';

const LLMProvider = require('./base-provider');
const {
  calculateBackoff,
  sleep,
  RATE_LIMIT_BASE_MS,
  SERVER_BUSY_BASE_MS,
} = require('../resilience/backoff');

/** Maximum per-model retry attempts before rotating to the next model. */
const MAX_RETRIES = 2;

/**
 * Thrown when every API key / model combination has been exhausted.
 */
class AllProvidersExhaustedError extends Error {
  constructor() {
    super('AllProvidersExhausted');
    this.name = 'AllProvidersExhaustedError';
  }
}

/**
 * Gemini REST API provider.
 *
 * Key design decisions:
 *  - `currentKeyIdx` and `currentModelIdx` are PERSISTENT across calls.
 *    This means if the app processes 100 files sequentially, each failed
 *    rotation carries over to the next file — preventing wasted quota on
 *    already-known-bad keys or models.
 *  - Model rotation happens first; only when all models under a key are
 *    exhausted does the key rotate.
 */
class GeminiProvider extends LLMProvider {
  /**
   * @param {{
   *   apiKeys: Array<{ key: string, label: string }>,
   *   modelList: string[],
   *   prompt: string,
   *   onStatusUpdate?: (msg: string) => void
   * }} config
   */
  constructor(config) {
    super(config);
    this.name = 'gemini';
    this.apiKeys = Array.isArray(config.apiKeys) ? config.apiKeys : [];
    this.modelList = Array.isArray(config.modelList)
      ? config.modelList
      : ['gemini-2.5-flash'];
    this.prompt = config.prompt || '';
    this._statusCb = typeof config.onStatusUpdate === 'function' ? config.onStatusUpdate : () => {};
    this.quotaTracker = config.quotaTracker || null;

    // Persistent rotation indices
    this.currentKeyIdx = 0;
    this.currentModelIdx = 0;
  }

  _emit(msg) {
    try { this._statusCb(msg); } catch (_) {}
  }

  // ─── Private helpers ────────────────────────────────────────────────────────

  _getCurrentKey() {
    return this.apiKeys[this.currentKeyIdx] || null;
  }

  _getCurrentModel() {
    return this.modelList[this.currentModelIdx] || null;
  }

  /**
   * Advance to the next model.  If all models under the current key are
   * exhausted, advance to the next key and reset the model index.
   * Throws AllProvidersExhaustedError when there are no more combinations.
   */
  _rotateModel() {
    this.currentModelIdx += 1;

    if (this.currentModelIdx >= this.modelList.length) {
      // All models for this key are done — rotate key
      this.currentModelIdx = 0;
      this.currentKeyIdx += 1;

      if (this.currentKeyIdx >= this.apiKeys.length) {
        throw new AllProvidersExhaustedError();
      }
    }
  }

  /**
   * Execute a single Gemini REST request.
   *
   * @param {string} pdfBase64
   * @param {string} mimeType
   * @returns {Promise<string | { status: number, body: string }>}
   *   Returns a string on success, or an error descriptor object on HTTP error.
   */
  async _makeRequest(pdfBase64, mimeType) {
    const keyEntry = this._getCurrentKey();
    if (!keyEntry) throw new AllProvidersExhaustedError();

    const model = this._getCurrentModel();
    if (!model) {
      // Model list is empty or exhausted; rotate
      this._rotateModel();
      return this._makeRequest(pdfBase64, mimeType);
    }

    if (this.quotaTracker) {
      const dailyTotal = this.quotaTracker.getDailyModelTotal(model);
      const limit = this.quotaTracker.getModelLimit(model);
      if (dailyTotal >= limit) {
        this._emit(`  [Gemini] Model ${model} reached local RPD limit (${limit}). Autoskipping.`);
        this._rotateModel();
        return this._makeRequest(pdfBase64, mimeType);
      }
    }

    const url =
      `https://generativelanguage.googleapis.com/v1beta/models/` +
      `${model}:generateContent?key=${keyEntry.key}`;

    const requestBody = {
      contents: [
        {
          parts: [
            { text: this.prompt },
            {
              inlineData: {
                mimeType: mimeType || 'application/pdf',
                data: pdfBase64,
              },
            },
          ],
        },
      ],
    };

    if (this.quotaTracker) {
      this.quotaTracker.recordCall(model, keyEntry.label);
    }

    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(requestBody),
    });

    if (response.ok) {
      const json = await response.json();
      // Extract text from the first candidate part
      const parts = json?.candidates?.[0]?.content?.parts;
      if (Array.isArray(parts)) {
        return parts.map((p) => p.text || '').join('');
      }
      return '';
    }

    // Return error descriptor for caller to handle
    const body = await response.text();
    return { status: response.status, body };
  }

  // ─── Public API ─────────────────────────────────────────────────────────────

  /**
   * Extract bill data using the Gemini REST API.
   * Implements automatic retry with exponential backoff and model/key rotation.
   *
   * @param {string} pdfBase64
   * @param {string} [mimeType='application/pdf']
   * @returns {Promise<string>} raw text from the model
   * @throws {AllProvidersExhaustedError} when no keys/models remain
   */
  async extractBillData(pdfBase64, mimeType = 'application/pdf') {
    if (this.apiKeys.length === 0) {
      throw new Error('No Gemini API keys configured. Go to Settings tab and add one.');
    }

    let attempt = 0;

    // eslint-disable-next-line no-constant-condition
    while (true) {
      if (!this._getCurrentKey()) throw new AllProvidersExhaustedError();

      const keyEntry = this._getCurrentKey();
      const model = this._getCurrentModel();
      this._emit(`  [Gemini] Using model: ${model} | key: ${keyEntry.label} (attempt ${attempt + 1})`);

      let result;

      try {
        result = await this._makeRequest(pdfBase64, mimeType);
      } catch (err) {
        if (err instanceof AllProvidersExhaustedError) throw err;

        // Network-level error (DNS failure, connection refused, fetch abort)
        this._emit(`  [Gemini] Network error: ${err.message}`);
        if (attempt < MAX_RETRIES) {
          const delay = calculateBackoff(attempt, SERVER_BUSY_BASE_MS);
          this._emit(`  [Gemini] Retrying in ${(delay / 1000).toFixed(1)}s...`);
          await sleep(delay);
          attempt += 1;
          continue;
        }
        throw err;
      }

      // ── Success ────────────────────────────────────────────────────────────
      if (typeof result === 'string') {
        this._emit(`  [Gemini] ✅ Response received from ${model}`);
        return result;
      }

      // ── HTTP error handling ─────────────────────────────────────────────────
      const { status, body } = result;
      const lowerBody = body.toLowerCase();

      this._emit(`  [Gemini] HTTP ${status} from ${model}`);

      // 429 — rate limited OR daily quota exhausted
      if (status === 429) {
        // Gemini uses 429 + RESOURCE_EXHAUSTED for daily quota too
        if (lowerBody.includes('resource_exhausted') || lowerBody.includes('quota')) {
          this._emit(`  [Gemini] Daily quota exhausted on ${model} — rotating model`);
          this._rotateModel();
          attempt = 0;
          continue;
        }
        // Regular per-minute rate limit — back off then retry
        if (attempt < MAX_RETRIES) {
          const delay = calculateBackoff(attempt, RATE_LIMIT_BASE_MS);
          this._emit(`  [Gemini] Rate limited — waiting ${(delay / 1000).toFixed(1)}s...`);
          await sleep(delay);
          attempt += 1;
          continue;
        }
        this._emit(`  [Gemini] Rate limit retries exhausted — rotating model`);
        this._rotateModel();
        attempt = 0;
        continue;
      }

      // 503 — service unavailable / server busy
      if (status === 503) {
        if (attempt < MAX_RETRIES) {
          const delay = calculateBackoff(attempt, SERVER_BUSY_BASE_MS);
          this._emit(`  [Gemini] Server busy (503) — waiting ${(delay / 1000).toFixed(1)}s...`);
          await sleep(delay);
          attempt += 1;
          continue;
        }
        this._emit(`  [Gemini] Server busy retries exhausted — rotating model`);
        this._rotateModel();
        attempt = 0;
        continue;
      }

      // 404 — model not found / not available
      if (status === 404) {
        this._emit(`  [Gemini] Model not available (404) — rotating to next model`);
        this._rotateModel();
        attempt = 0;
        continue;
      }

      // 400 — bad request (malformed payload, etc.)
      if (status === 400) {
        if (lowerBody.includes('quota') || lowerBody.includes('resource_exhausted') || lowerBody.includes('daily limit')) {
          this._emit(`  [Gemini] Quota exceeded (400) — rotating model`);
          this._rotateModel();
          attempt = 0;
          continue;
        }
        // Genuine bad request
        throw new Error(`Gemini API 400 Bad Request: ${body.slice(0, 300)}`);
      }

      // 500 / 502 / 504 — transient server errors
      if (status === 500 || status === 502 || status === 504) {
        if (attempt < MAX_RETRIES) {
          const delay = calculateBackoff(attempt, SERVER_BUSY_BASE_MS);
          this._emit(`  [Gemini] Server error (${status}) — waiting ${(delay / 1000).toFixed(1)}s...`);
          await sleep(delay);
          attempt += 1;
          continue;
        }
        this._emit(`  [Gemini] Server error retries exhausted — rotating model`);
        this._rotateModel();
        attempt = 0;
        continue;
      }

      // Any unrecognised error — surface immediately with full body
      throw new Error(`Gemini API error ${status}: ${body.slice(0, 300)}`);
    }
  }

  /**
   * Lightweight health check: sends a short text-only request and measures latency.
   *
   * @returns {Promise<{ available: boolean, latencyMs: number }>}
   */
  async checkHealth() {
    const keyEntry = this._getCurrentKey();
    if (!keyEntry) return { available: false, latencyMs: 0 };

    const model = this._getCurrentModel() || this.modelList[0];
    if (!model) return { available: false, latencyMs: 0 };

    const url =
      `https://generativelanguage.googleapis.com/v1beta/models/` +
      `${model}:generateContent?key=${keyEntry.key}`;

    const body = {
      contents: [{ parts: [{ text: 'ping' }] }],
    };

    const start = Date.now();
    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const latencyMs = Date.now() - start;
      // 200 OK or any non-503/429 is considered "available" for health purposes
      const available = response.status !== 503 && response.status !== 0;
      return { available, latencyMs };
    } catch (err) {
      return { available: false, latencyMs: Date.now() - start };
    }
  }

  /**
   * Return the current rotation state for display in the UI or logs.
   *
   * @returns {{ currentKey: string, currentModel: string, keyIdx: number, modelIdx: number }}
   */
  getCurrentStatus() {
    const keyEntry = this._getCurrentKey();
    return {
      currentKey: keyEntry ? keyEntry.label : 'none',
      currentModel: this._getCurrentModel() || 'none',
      keyIdx: this.currentKeyIdx,
      modelIdx: this.currentModelIdx,
    };
  }

  /**
   * Reset rotation indices to the beginning (first key, first model).
   */
  resetState() {
    this.currentKeyIdx = 0;
    this.currentModelIdx = 0;
  }
}

module.exports = GeminiProvider;
