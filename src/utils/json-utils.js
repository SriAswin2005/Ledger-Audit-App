'use strict';

/**
 * src/utils/json-utils.js
 * ─────────────────────────────────────────────────────────────────────────────
 * Shared JSON parsing helpers used by the audit pipeline.
 *
 * Exports
 * -------
 *   cleanJsonText(text)   Strip markdown code fences and fix invalid escapes.
 *   tryParseJson(text)    Parse JSON with up to 3 fallback strategies.
 *   delay(ms)             Promise-based sleep helper.
 */

/**
 * Strips markdown code fences (```json … ```) from a string and normalises
 * invalid JSON escape sequences so that JSON.parse() can succeed.
 *
 * @param {string} text - raw text that may be wrapped in code fences
 * @returns {string} cleaned text ready for JSON.parse()
 */
function cleanJsonText(text) {
  let cleaned = text.trim();

  // Strip opening fence
  if (cleaned.startsWith('```json')) cleaned = cleaned.slice(7);
  else if (cleaned.startsWith('```'))  cleaned = cleaned.slice(3);

  // Strip closing fence
  if (cleaned.endsWith('```')) cleaned = cleaned.slice(0, -3);

  cleaned = cleaned.trim();

  // Remove invalid backslash escapes (keep only the valid JSON escape characters)
  const validEscapes = new Set(['"', '\\', '/', 'b', 'f', 'n', 'r', 't', 'u']);
  cleaned = cleaned.replace(/\\(.)/g, (match, char) => {
    if (validEscapes.has(char)) return match;
    return char; // drop the backslash, keep the char
  });

  return cleaned;
}

/**
 * Attempts to parse a JSON string using three increasingly lenient strategies:
 *  1. Direct JSON.parse()
 *  2. After cleanJsonText()
 *  3. Extract the first JSON array or object via regex
 *
 * Throws an Error if all three strategies fail.
 *
 * @param {string} text - raw string from the AI model
 * @returns {any} parsed JSON value
 * @throws {Error} if parsing fails after 3 attempts
 */
function tryParseJson(text) {
  // Strategy 1: direct parse
  try {
    return JSON.parse(text);
  } catch (e1) { /* fall through */ }

  // Strategy 2: clean fences + invalid escapes, then parse
  try {
    const cleaned = cleanJsonText(text);
    return JSON.parse(cleaned);
  } catch (e2) { /* fall through */ }

  // Strategy 3: extract first array or object via regex
  try {
    const objMatch = text.match(/(\[[\s\S]*\]|\{[\s\S]*\})/);
    if (objMatch) return JSON.parse(objMatch[1]);
  } catch (e3) { /* fall through */ }

  throw new Error(`JSON parse failed after 3 attempts. Raw preview: ${text.slice(0, 200)}`);
}

/**
 * Returns a Promise that resolves after `ms` milliseconds.
 * Convenience wrapper around setTimeout.
 *
 * @param {number} ms - delay in milliseconds
 * @returns {Promise<void>}
 */
function delay(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

module.exports = { cleanJsonText, tryParseJson, delay };
