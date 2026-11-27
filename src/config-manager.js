'use strict';

const fs = require('fs');
const path = require('path');
const { app } = require('electron');

const CONFIG_FILENAME = 'config-v4.json';

/**
 * Default configuration for v4 (simplified — Gemini only, no Ollama, no circuit breaker).
 */
const DEFAULT_CONFIG = {
  /** Array of { key: string, label: string } Gemini API key objects. */
  geminiKeys: [],

  /**
   * When true, responses are stored on disk and reused for identical
   * file+prompt combinations (content-addressed, 24-hour TTL).
   */
  cacheEnabled: true,

  /**
   * The Gemini model index that was active at the end of the last session.
   */
  sessionModelIdx: 0,

  /**
   * The Gemini API key index that was active at the end of the last session.
   */
  sessionKeyIdx: 0,
};

// ─── Internal helpers ────────────────────────────────────────────────────────

function getConfigPath() {
  return path.join(app.getPath('userData'), CONFIG_FILENAME);
}

// ─── Public API ──────────────────────────────────────────────────────────────

function loadConfig() {
  const configPath = getConfigPath();
  try {
    if (fs.existsSync(configPath)) {
      const raw = fs.readFileSync(configPath, 'utf8');
      const stored = JSON.parse(raw);
      return Object.assign({}, DEFAULT_CONFIG, stored);
    }
  } catch (err) {
    console.error('[ConfigManager] Failed to load config, using defaults:', err.message);
  }
  return Object.assign({}, DEFAULT_CONFIG);
}

function saveConfig(config) {
  const configPath = getConfigPath();
  const dir = path.dirname(configPath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  fs.writeFileSync(configPath, JSON.stringify(config, null, 2), 'utf8');
}

function getGeminiKeys() {
  const config = loadConfig();
  return Array.isArray(config.geminiKeys) ? config.geminiKeys : [];
}

function addGeminiKey(key, label) {
  const config = loadConfig();
  if (!Array.isArray(config.geminiKeys)) {
    config.geminiKeys = [];
  }
  config.geminiKeys.push({ key, label });
  saveConfig(config);
}

function removeGeminiKey(index) {
  const config = loadConfig();
  if (!Array.isArray(config.geminiKeys) || index < 0 || index >= config.geminiKeys.length) {
    return;
  }
  config.geminiKeys.splice(index, 1);
  saveConfig(config);
}

function updateSessionState(modelIdx, keyIdx) {
  const config = loadConfig();
  config.sessionModelIdx = modelIdx;
  config.sessionKeyIdx = keyIdx;
  saveConfig(config);
}

function getSessionState() {
  const config = loadConfig();
  return {
    sessionModelIdx: typeof config.sessionModelIdx === 'number' ? config.sessionModelIdx : 0,
    sessionKeyIdx: typeof config.sessionKeyIdx === 'number' ? config.sessionKeyIdx : 0,
  };
}

module.exports = {
  loadConfig,
  saveConfig,
  getGeminiKeys,
  addGeminiKey,
  removeGeminiKey,
  updateSessionState,
  getSessionState,
};
