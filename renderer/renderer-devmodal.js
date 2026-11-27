/**
 * renderer/renderer-devmodal.js
 * ─────────────────────────────────────────────────────────────────────────────
 * Hidden developer options modal.
 *
 * LOAD ORDER: After renderer-utils.js and renderer-status.js.
 *
 * Trigger: Click the GEMINI header badge 5 times within 3 seconds.
 *
 * The modal shows:
 *   - App version
 *   - Device ID (click to copy)
 *   - Clear Response Cache button
 *
 * To add more developer options: add them below the marked comment inside
 * the initDevModal IIFE.
 */

'use strict';

(function initDevModal() {
  let clickCount = 0;
  let resetTimer = null;

  // ── Trigger: 5 rapid clicks on the GEMINI badge ──────────────────────────
  if (devTrigger) {
    devTrigger.addEventListener('click', () => {
      clickCount++;
      clearTimeout(resetTimer);
      resetTimer = setTimeout(() => { clickCount = 0; }, 3000);

      if (clickCount >= 5) {
        clickCount = 0;
        openDevModal();
      }
    });
  }

  // ── Open the modal ────────────────────────────────────────────────────────
  function openDevModal() {
    if (!devModalOverlay) return;
    devModalOverlay.style.display = 'flex';

    // Populate app version from in-memory config (fallback '5.3.0')
    if (devAppVersion) devAppVersion.textContent = `v${appConfig?.version || '5.3.0'}`;

    // Populate device ID asynchronously from the main process
    if (devDeviceId) {
      window.api.getDeviceId().then(id => {
        if (!id) return;
        devDeviceId.textContent = id;
        devDeviceId.title       = id;
        devDeviceId.onclick     = () => {
          navigator.clipboard.writeText(id)
            .then(() => showToast('Device ID copied.', 'success'));
        };
      });
    }

    // Animate modal in
    const modal = document.getElementById('dev-modal');
    if (modal) {
      modal.style.transform  = 'scale(0.92) translateY(-10px)';
      modal.style.opacity    = '0';
      modal.style.transition = 'transform 0.2s ease, opacity 0.2s ease';
      requestAnimationFrame(() => {
        modal.style.transform = 'scale(1) translateY(0)';
        modal.style.opacity   = '1';
      });
    }
  }

  // ── Close the modal ───────────────────────────────────────────────────────
  function closeDevModal() {
    if (!devModalOverlay) return;
    const modal = document.getElementById('dev-modal');
    if (modal) {
      modal.style.transform = 'scale(0.92) translateY(-10px)';
      modal.style.opacity   = '0';
      setTimeout(() => { devModalOverlay.style.display = 'none'; }, 180);
    } else {
      devModalOverlay.style.display = 'none';
    }
  }

  // Close button inside modal
  if (devModalClose)  devModalClose.addEventListener('click', closeDevModal);

  // Click outside modal to close
  if (devModalOverlay) {
    devModalOverlay.addEventListener('click', (e) => {
      if (e.target === devModalOverlay) closeDevModal();
    });
  }

  // Escape key closes modal
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && devModalOverlay && devModalOverlay.style.display === 'flex') {
      closeDevModal();
    }
  });

  // ── Developer Option: Clear Response Cache ───────────────────────────────
  // Note: btnClearCache is also used by renderer-status.js.
  // Both handlers are registered but only the first click confirmation counts.
  if (btnClearCache) {
    btnClearCache.addEventListener('click', async () => {
      const confirmed = confirm(
        'Clear all cached AI responses?\n\n' +
        'The next audit on the same files will re-call the Gemini API and consume quota.'
      );
      if (!confirmed) return;
      await window.api.clearCache();
      closeDevModal();
      showToast('Response cache cleared. Next audit will call the API fresh.', 'success');
      refreshStatusDashboard();
    });
  }

  // ── Add more developer options below this line ───────────────────────────

}());
