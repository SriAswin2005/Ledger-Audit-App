'use strict';

/**
 * Abstract base class for all LLM provider implementations.
 *
 * Concrete providers must extend this class and implement:
 *  - extractBillData(pdfBase64, mimeType)
 *  - checkHealth()
 */
class LLMProvider {
  /**
   * @param {object} config - provider-specific configuration object
   */
  constructor(config) {
    this.config = config;
    this.name = 'base';
  }

  /**
   * Extract bill data from a base64-encoded file.
   *
   * @param {string} pdfBase64  - base64-encoded file content
   * @param {string} [mimeType] - MIME type (e.g. 'application/pdf', 'image/jpeg')
   * @returns {Promise<string>} raw text response from the model
   */
  async extractBillData(pdfBase64, mimeType = 'application/pdf') {
    throw new Error('Not implemented');
  }

  /**
   * Check whether this provider is reachable and measure round-trip latency.
   *
   * @returns {Promise<{ available: boolean, latencyMs: number }>}
   */
  async checkHealth() {
    throw new Error('Not implemented');
  }

  /**
   * Returns the human-readable provider name.
   * @returns {string}
   */
  getName() {
    return this.name;
  }
}

module.exports = LLMProvider;
