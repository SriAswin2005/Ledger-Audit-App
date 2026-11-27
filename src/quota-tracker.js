'use strict';

const fs = require('fs');
const path = require('path');

// ---------------------------------------------------------------------------
// Per-model daily request limits
// ---------------------------------------------------------------------------
const MODEL_DAILY_LIMITS = {
  'gemini-3.5-flash':       20,
  'gemini-2.5-flash':       20,
  'gemini-3.1-flash-lite':  20,
  'gemini-2.5-flash-lite':  20,
};

/** Aggregate daily limit across tracked models: 20+20+500+20 = 560 */
const TOTAL_DAILY_LIMIT = 80;

/**
 * Returns the date string in YYYY-MM-DD format for Pacific Time (Google's timezone).
 * @param {Date} dateObj
 * @returns {string}
 */
function getPacificDateString(dateObj = new Date()) {
  return new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'America/Los_Angeles',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(dateObj);
}

/**
 * Returns true if the given ISO timestamp string is from the same calendar day in Pacific Time.
 * @param {string|null} isoString
 * @returns {boolean}
 */
function isSameDay(isoString) {
  if (!isoString) return false;
  const savedDate = new Date(isoString);
  if (isNaN(savedDate)) return false;
  return getPacificDateString(savedDate) === getPacificDateString(new Date());
}

/**
 * Persistent API call quota tracker.
 *
 * Data is stored in a JSON file and survives process restarts.
 * Daily counters are automatically reset at the start of each new calendar day.
 *
 * Persisted JSON structure:
 * {
 *   lastReset: "<ISO-date-string>",
 *   daily: {
 *     "<modelName>": { "<keyLabel>": <count>, … },
 *     …
 *   },
 *   total: { "<modelName>": <count>, … }
 * }
 */
class QuotaTracker {
  /**
   * @param {string} dataFile  - absolute path to the JSON persistence file
   * @param {number} modelCount - number of available models (used as fallback only)
   */
  constructor(dataFile, modelCount = 6) {
    this.dataFile = dataFile;
    this.modelCount = modelCount;
    this._data = this._load();
    this._maybeResetDaily();
  }

  // ─── Private ────────────────────────────────────────────────────────────────

  _defaultData() {
    return {
      lastReset: new Date().toISOString(),
      daily: {},
      total: {},
    };
  }

  _load() {
    try {
      if (fs.existsSync(this.dataFile)) {
        const raw = fs.readFileSync(this.dataFile, 'utf8');
        const parsed = JSON.parse(raw);
        return {
          lastReset: parsed.lastReset || new Date().toISOString(),
          daily: parsed.daily || {},
          total: parsed.total || {},
        };
      }
    } catch (_err) {
      // Corrupt or missing file — start fresh
    }
    return this._defaultData();
  }

  _save() {
    try {
      const dir = path.dirname(this.dataFile);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
      fs.writeFileSync(
        this.dataFile,
        JSON.stringify(this._data, null, 2),
        'utf8'
      );
    } catch (err) {
      console.error('[QuotaTracker] Failed to save quota data:', err.message);
    }
  }

  /**
   * Reset daily counters if the stored lastReset is from a previous calendar day.
   */
  _maybeResetDaily() {
    if (!isSameDay(this._data.lastReset)) {
      this._data.daily = {};
      this._data.lastReset = new Date().toISOString();
      this._save();
    }
  }

  /**
   * Compute the total number of API calls recorded today.
   * Gemma is explicitly excluded from this total per user requirements.
   * @returns {number}
   */
  _todayTotal() {
    let sum = 0;
    for (const [modelName, keyMap] of Object.entries(this._data.daily)) {
      if (modelName === 'gemma-4-31b-it') continue; // Do not count gemma
      for (const count of Object.values(keyMap)) {
        sum += count;
      }
    }
    return sum;
  }

  // ─── Public API ─────────────────────────────────────────────────────────────

  /**
   * Record a single API call for the given model and key label.
   * Persists immediately to disk.
   *
   * @param {string} modelName - model identifier (e.g. 'gemini-2.5-flash')
   * @param {string} keyLabel  - human-readable API key label
   */
  recordCall(modelName, keyLabel) {
    this._maybeResetDaily();

    if (!this._data.daily[modelName]) {
      this._data.daily[modelName] = {};
    }
    if (!this._data.daily[modelName][keyLabel]) {
      this._data.daily[modelName][keyLabel] = 0;
    }
    this._data.daily[modelName][keyLabel] += 1;

    if (!this._data.total[modelName]) {
      this._data.total[modelName] = 0;
    }
    this._data.total[modelName] += 1;

    this._save();
  }

  /**
   * Return full usage statistics including per-model limits.
   *
   * @returns {{
   *   lastReset: string,
   *   daily: object,
   *   total: object,
   *   todayTotal: number,
   *   dailyLimit: number,
   *   modelLimits: object
   * }}
   */
  getStats() {
    this._maybeResetDaily();
    return {
      lastReset: this._data.lastReset,
      daily: this._data.daily,
      total: this._data.total,
      todayTotal: this._todayTotal(),
      dailyLimit: TOTAL_DAILY_LIMIT,
      modelLimits: MODEL_DAILY_LIMITS,
    };
  }

  /**
   * Returns the aggregate daily request limit across all models.
   * @returns {number}
   */
  getDailyLimit() {
    return TOTAL_DAILY_LIMIT;
  }

  /**
   * Returns the per-model daily limit for a specific model.
   * Falls back to a default if the model is not in the table.
   * @param {string} modelName
   * @returns {number}
   */
  getModelLimit(modelName) {
    return MODEL_DAILY_LIMITS[modelName] || 500;
  }

  /**
   * Returns the total daily calls made for a specific model.
   * @param {string} modelName
   * @returns {number}
   */
  getDailyModelTotal(modelName) {
    this._maybeResetDaily();
    let sum = 0;
    const keyMap = this._data.daily[modelName];
    if (keyMap) {
      for (const count of Object.values(keyMap)) {
        sum += count;
      }
    }
    return sum;
  }

  /**
   * Returns the number of API calls still available today.
   * @returns {number}
   */
  getRemainingQuota() {
    this._maybeResetDaily();
    return Math.max(0, TOTAL_DAILY_LIMIT - this._todayTotal());
  }

  /**
   * Clears today's call counters and updates lastReset to now.
   * Historical totals are preserved.
   */
  reset() {
    this._data.daily = {};
    this._data.lastReset = new Date().toISOString();
    this._save();
  }
}

module.exports = QuotaTracker;
