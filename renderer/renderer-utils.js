/**
 * renderer/renderer-utils.js
 * ─────────────────────────────────────────────────────────────────────────────
 * Shared utility functions used across all renderer modules.
 *
 * LOAD ORDER: Load after renderer-state.js, before all feature modules.
 *
 * Exports (as globals)
 * --------------------
 *   escapeHtml(str)              → HTML-safe string
 *   showToast(message, type)     → ephemeral toast notification
 */

'use strict';

// ===========================================================================
// escapeHtml
// ===========================================================================

/**
 * Escape a string for safe insertion into HTML content.
 * Converts &, <, >, and " to their HTML entity equivalents.
 *
 * @param {string} str - raw string (may contain user-supplied content)
 * @returns {string} HTML-safe string
 */
function escapeHtml(str) {
  return String(str)
    .replace(/&/g,  '&amp;')
    .replace(/</g,  '&lt;')
    .replace(/>/g,  '&gt;')
    .replace(/"/g,  '&quot;');
}

// ===========================================================================
// showToast
// ===========================================================================

/**
 * Display a self-dismissing toast notification at the bottom of the screen.
 *
 * Types (controls colour):
 *   'success' → green
 *   'error'   → red
 *   'warning' → amber
 *   'info'    → default (neutral)
 *
 * The toast auto-hides after 3.5 seconds with a CSS fade-out transition.
 *
 * @param {string} message - text to display
 * @param {'success'|'error'|'warning'|'info'} [type='info'] - colour variant
 */
function showToast(message, type = 'info') {
  // Lazily create a shared container if it doesn't yet exist
  let toastContainer = document.getElementById('toast-container');
  if (!toastContainer) {
    toastContainer = document.createElement('div');
    toastContainer.id = 'toast-container';
    document.body.appendChild(toastContainer);
  }

  const toast = document.createElement('div');
  toast.className = `toast toast-${type}`;
  toast.innerText = message;
  toastContainer.appendChild(toast);

  // Trigger CSS transition on the next frame
  setTimeout(() => toast.classList.add('visible'), 10);

  // Remove after 3.5 s
  setTimeout(() => {
    toast.classList.remove('visible');
    setTimeout(() => toast.remove(), 300); // wait for fade-out animation
  }, 3500);
}
