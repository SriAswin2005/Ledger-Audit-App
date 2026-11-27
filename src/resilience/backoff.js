'use strict';

/**
 * Base delay for rate-limit (429) retries in milliseconds.
 */
const RATE_LIMIT_BASE_MS = 2000;

/**
 * Base delay for server-busy (503) retries in milliseconds.
 */
const SERVER_BUSY_BASE_MS = 1000;

/**
 * Maximum cap for any computed backoff delay.
 */
const MAX_BACKOFF_MS = 60000;

/**
 * Calculate exponential backoff with uniform jitter.
 *
 * Formula: min(baseMs * 2^attempt + random(0, 1000), maxMs)
 *
 * @param {number} attempt  - zero-indexed attempt number (0, 1, 2, …)
 * @param {number} baseMs   - base delay in milliseconds (default 2000)
 * @param {number} maxMs    - maximum delay cap in milliseconds (default 60000)
 * @returns {number} delay in milliseconds
 */
function calculateBackoff(attempt, baseMs = 2000, maxMs = 60000) {
  const exponential = baseMs * Math.pow(2, attempt);
  const jitter = Math.random() * 1000;
  return Math.min(exponential + jitter, maxMs);
}

/**
 * Return a Promise that resolves after the specified number of milliseconds.
 *
 * @param {number} ms - duration in milliseconds
 * @returns {Promise<void>}
 */
function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

module.exports = {
  calculateBackoff,
  sleep,
  RATE_LIMIT_BASE_MS,
  SERVER_BUSY_BASE_MS,
  MAX_BACKOFF_MS,
};
