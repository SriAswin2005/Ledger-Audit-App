'use strict';

const { app } = require('electron');
const fs   = require('fs');
const path = require('path');
const crypto = require('crypto');

// --- Supabase config ----------------------------------------------------------
// Replace these placeholders with your own Supabase project URL and anon key
// to enable device heartbeat and remote version checks.
const SUPABASE_URL      = 'https://YOUR_PROJECT_REF.supabase.co';
const SUPABASE_ANON_KEY = 'YOUR_SUPABASE_ANON_KEY';

const SUPABASE_HEADERS = {
  'apikey':        SUPABASE_ANON_KEY,
  'Authorization': `Bearer ${SUPABASE_ANON_KEY}`,
  'Content-Type':  'application/json',
};

function _isConfigured() {
  return (
    SUPABASE_URL &&
    !SUPABASE_URL.includes('YOUR_PROJECT_REF') &&
    SUPABASE_ANON_KEY &&
    !SUPABASE_ANON_KEY.includes('YOUR_SUPABASE_ANON_KEY')
  );
}

// --- Device ID ----------------------------------------------------------------
const DEVICE_ID_FILE = 'device-id.json';

function generateOrLoadDeviceId() {
  const filePath = path.join(app.getPath('userData'), DEVICE_ID_FILE);
  try {
    if (fs.existsSync(filePath)) {
      const data = JSON.parse(fs.readFileSync(filePath, 'utf8'));
      if (data && data.device_id) return data.device_id;
    }
  } catch (_) {}
  const newId = crypto.randomUUID();
  try { fs.writeFileSync(filePath, JSON.stringify({ device_id: newId }), 'utf8'); } catch (_) {}
  return newId;
}

// --- Heartbeat ----------------------------------------------------------------
async function sendHeartbeat(deviceId, appVersion) {
  if (!_isConfigured()) return;
  try {
    const osName =
      process.platform === 'win32'  ? 'Windows' :
      process.platform === 'darwin' ? 'macOS'   : 'Linux';

    await fetch(`${SUPABASE_URL}/rest/v1/devices`, {
      method:  'POST',
      headers: { ...SUPABASE_HEADERS, 'Prefer': 'resolution=merge-duplicates' },
      body: JSON.stringify({
        device_id:   deviceId,
        app_version: appVersion,
        os:          osName,
        last_seen:   new Date().toISOString(),
      }),
    });
  } catch (_) {}
}

// --- Version comparison -------------------------------------------------------
function _isNewer(remote, current) {
  const parse = v => String(v || '0').replace(/[^\d.]/g, '').split('.').map(n => parseInt(n, 10) || 0);
  const [ra, rb, rc = 0] = parse(remote);
  const [ca, cb, cc = 0] = parse(current);
  if (ra !== ca) return ra > ca;
  if (rb !== cb) return rb > cb;
  return rc > cc;
}

// --- Targeted rollout check ---------------------------------------------------
// target_devices values:
//   "all"                              -> everyone gets the update
//   '["uuid-a","uuid-b"]'             -> only those specific device IDs
//   "" or null                         -> nobody (update paused)

function _isTargeted(targetDevices, deviceId) {
  if (!targetDevices || targetDevices.trim() === '') return false; // paused
  if (targetDevices.trim().toLowerCase() === 'all') return true;
  try {
    const list = JSON.parse(targetDevices);
    if (Array.isArray(list)) return list.includes(deviceId);
  } catch (_) {}
  return false;
}

// --- Update check -------------------------------------------------------------
// Returns { hasUpdate, latestVersion, downloadUrl, releaseNotes } or null on error.
// Pass deviceId so targeted rollouts work correctly.

async function checkForUpdate(currentVersion, deviceId) {
  if (!_isConfigured()) return null;
  try {
    const res = await fetch(
      `${SUPABASE_URL}/rest/v1/app_config?id=eq.1&select=latest_version,download_url,release_notes,target_devices`,
      { headers: SUPABASE_HEADERS }
    );
    if (!res.ok) return null;
    const rows = await res.json();
    if (!rows || !rows[0]) return null;

    const { latest_version, download_url, release_notes, target_devices } = rows[0];

    // Check if this device is in the rollout target
    const targeted = _isTargeted(target_devices, deviceId);
    if (!targeted) return { hasUpdate: false }; // not targeted — no badge

    return {
      hasUpdate:     _isNewer(latest_version, currentVersion),
      latestVersion: latest_version || currentVersion,
      downloadUrl:   download_url   || '',
      releaseNotes:  release_notes  || '',
    };
  } catch (_) {
    return null;
  }
}

module.exports = { generateOrLoadDeviceId, sendHeartbeat, checkForUpdate };
