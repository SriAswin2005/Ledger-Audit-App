'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

/** Cache entries are considered stale after 24 hours. */
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;

/**
 * Content-addressed on-disk response cache.
 *
 * Each entry is stored as <cacheDir>/<sha256-key>.json with the shape:
 *   { timestamp: <unix-ms>, response: <raw-text> }
 *
 * Hit/miss counters are tracked in memory for the lifetime of the process.
 */
class ResponseCache {
  /**
   * @param {string} cacheDir - directory used to store cache files
   */
  constructor(cacheDir) {
    this.cacheDir = cacheDir;
    this._hitCount = 0;
    this._missCount = 0;

    if (!fs.existsSync(cacheDir)) {
      fs.mkdirSync(cacheDir, { recursive: true });
    }
  }

  /**
   * Derive a cache key from the raw file bytes and the prompt string.
   *
   * @param {Buffer} fileBuffer   - raw file content
   * @param {string} promptText   - extraction prompt text
   * @returns {string} SHA-256 hex digest
   */
  getCacheKey(fileBuffer, promptText) {
    const hash = crypto.createHash('sha256');
    hash.update(fileBuffer);
    hash.update(promptText);
    return hash.digest('hex');
  }

  /**
   * Retrieve a cached entry if it exists and has not expired.
   *
   * @param {string} key - hex cache key from getCacheKey()
   * @returns {object|null} parsed JSON entry or null on miss / expiry
   */
  get(key) {
    const filePath = path.join(this.cacheDir, `${key}.json`);

    if (!fs.existsSync(filePath)) {
      this._missCount += 1;
      return null;
    }

    let entry;
    try {
      const raw = fs.readFileSync(filePath, 'utf8');
      entry = JSON.parse(raw);
    } catch (err) {
      this._missCount += 1;
      return null;
    }

    // Expire stale entries
    if (Date.now() - entry.timestamp > CACHE_TTL_MS) {
      this._missCount += 1;
      return null;
    }

    this._hitCount += 1;
    return entry;
  }

  /**
   * Persist a response in the cache.
   *
   * @param {string} key          - hex cache key
   * @param {string} responseText - raw response text to cache
   */
  set(key, responseText) {
    const filePath = path.join(this.cacheDir, `${key}.json`);
    const entry = {
      timestamp: Date.now(),
      response: responseText,
    };
    fs.writeFileSync(filePath, JSON.stringify(entry, null, 2), 'utf8');
  }

  /**
   * Return cache usage statistics.
   *
   * @returns {{ totalEntries: number, hitCount: number, missCount: number, hitRate: number }}
   */
  getStats() {
    let totalEntries = 0;
    try {
      const files = fs.readdirSync(this.cacheDir);
      totalEntries = files.filter((f) => f.endsWith('.json')).length;
    } catch (_) {
      totalEntries = 0;
    }

    const totalRequests = this._hitCount + this._missCount;
    const hitRate = totalRequests === 0 ? 0 : this._hitCount / totalRequests;

    return {
      totalEntries,
      hitCount: this._hitCount,
      missCount: this._missCount,
      hitRate,
    };
  }

  /**
   * Delete all .json cache files from the cache directory.
   */
  clear() {
    try {
      const files = fs.readdirSync(this.cacheDir);
      for (const file of files) {
        if (file.endsWith('.json')) {
          try {
            fs.unlinkSync(path.join(this.cacheDir, file));
          } catch (_) {
            // Skip files that cannot be deleted
          }
        }
      }
    } catch (_) {
      // Ignore errors when listing the directory
    }
  }
}

module.exports = ResponseCache;
