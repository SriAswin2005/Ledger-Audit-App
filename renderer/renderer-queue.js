/**
 * renderer/renderer-queue.js
 * ─────────────────────────────────────────────────────────────────────────────
 * File queue management for the Intake tab.
 *
 * LOAD ORDER: After renderer-state.js and renderer-utils.js.
 *
 * Functions (globals)
 * -------------------
 *   updateQueueUI()          Re-render the queue list and enable/disable the audit button.
 *   window.removeQueueItem(index)  Remove one item from the queue (called from inline onclick).
 *
 * Event Listeners (attached at load time)
 * ----------------------------------------
 *   browseFilesLink → click   Open file picker and add results to queue.
 *   dropZone → dragover/dragleave/drop   Drag-and-drop file import.
 *   btnClearQueue → click     Remove all files from queue.
 */

'use strict';

// ===========================================================================
// updateQueueUI
// ===========================================================================

/**
 * Re-render the queue list <ul> to reflect the current `queue` array.
 * Also updates the queue count badge and enables/disables the Run Audit button.
 */
function updateQueueUI() {
  if (!queueList) return;
  queueList.innerHTML = '';

  if (queueCount) queueCount.innerText = `${queue.length} File(s)`;

  if (queue.length === 0) {
    queueList.innerHTML = '<li class="empty-state">No files in queue. Import files above.</li>';
    if (btnRunAudit) btnRunAudit.setAttribute('disabled', 'true');
    return;
  }

  queue.forEach((file, idx) => {
    const li     = document.createElement('li');
    li.className = 'queue-item';
    const sizeKB = Math.round(file.size / 1024);

    li.innerHTML = `
      <div class="queue-file-info">
        <span class="queue-file-icon">${file.type === 'pdf' ? '📄' : '🖼️'}</span>
        <div class="queue-file-details">
          <span class="queue-file-name">${escapeHtml(file.name)}</span>
          <span class="queue-file-meta">${file.type.toUpperCase()} · ${sizeKB} KB</span>
        </div>
      </div>
      <button class="btn-remove-item" onclick="removeQueueItem(${idx})" title="Remove from queue">✕</button>
    `;
    queueList.appendChild(li);
  });

  if (btnRunAudit) btnRunAudit.removeAttribute('disabled');
}

// ===========================================================================
// removeQueueItem (window-exposed, called from inline onclick in the list)
// ===========================================================================

/**
 * Remove one item from the queue by index.
 * Camera captures (prefixed with 'capture_') are also deleted from disk.
 *
 * @param {number} index - zero-based index into the `queue` array
 */
window.removeQueueItem = async (index) => {
  const file = queue[index];
  if (file.name.startsWith('capture_')) {
    await window.api.deleteFile(file.path);
  }
  queue.splice(index, 1);
  updateQueueUI();
};

// ===========================================================================
// Event Listeners
// ===========================================================================

// Browse link — open native file picker
if (browseFilesLink) {
  browseFilesLink.addEventListener('click', async (e) => {
    e.preventDefault();
    const files = await window.api.selectFiles();
    if (files && files.length > 0) {
      queue = queue.concat(files);
      updateQueueUI();
    }
  });
}

// Drag-and-drop zone
if (dropZone) {
  dropZone.addEventListener('dragover', (e) => {
    e.preventDefault();
    dropZone.classList.add('dragover');
  });

  dropZone.addEventListener('dragleave', () => dropZone.classList.remove('dragover'));

  dropZone.addEventListener('drop', (e) => {
    e.preventDefault();
    dropZone.classList.remove('dragover');

    const files = [];
    if (e.dataTransfer.files) {
      for (const f of e.dataTransfer.files) {
        const ext = f.name.split('.').pop().toLowerCase();
        if (['jpg', 'jpeg', 'png', 'pdf'].includes(ext)) {
          files.push({
            name: f.name,
            path: f.path,
            type: ext === 'pdf' ? 'pdf' : 'image',
            size: f.size
          });
        }
      }
    }
    if (files.length > 0) {
      queue = queue.concat(files);
      updateQueueUI();
    }
  });
}

// Clear queue button — also removes camera captures from disk
if (btnClearQueue) {
  btnClearQueue.addEventListener('click', async () => {
    for (const file of queue) {
      if (file.name.startsWith('capture_')) await window.api.deleteFile(file.path);
    }
    queue = [];
    updateQueueUI();
  });
}
