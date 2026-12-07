import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

const LEGACY_KEY = 'stockflow_gemini_api_key';

// Mock localStorage and window in node test environment
const mockStorage = new Map();
globalThis.localStorage = {
  getItem: (key) => mockStorage.get(key) || null,
  setItem: (key, val) => mockStorage.set(key, String(val)),
  removeItem: (key) => mockStorage.delete(key),
  clear: () => mockStorage.clear()
};

let eventDispatched = null;
globalThis.CustomEvent = class CustomEvent {
  constructor(name, options) {
    this.name = name;
    this.detail = options?.detail;
  }
};
globalThis.window = {
  dispatchEvent: (ev) => {
    eventDispatched = ev;
    return true;
  }
};

const {
  getGeminiApiKey,
  saveGeminiApiKey,
  getGeminiApiKeyDetails
} = await import('../geminiCopilot.js');

describe('Gemini API Key Client Isolation (Server-Only Proxy)', () => {
  beforeEach(() => {
    mockStorage.clear();
    eventDispatched = null;
    delete process.env.VITE_GEMINI_API_KEY;
  });

  it('never exposes a client-side API key even when VITE_GEMINI_API_KEY or legacy localStorage exists', () => {
    process.env.VITE_GEMINI_API_KEY = 'AIzaSy_should_never_be_exposed_client_side';
    mockStorage.set(LEGACY_KEY, 'AIzaSy_legacy_browser_key');

    const key = getGeminiApiKey();
    assert.equal(key, '');
    assert.equal(mockStorage.has(LEGACY_KEY), false, 'Legacy localStorage key must be purged');
  });

  it('reports server-managed details without exposing activeKey or localKey', () => {
    mockStorage.set(LEGACY_KEY, 'AIzaSy_legacy_browser_key');

    const details = getGeminiApiKeyDetails();
    assert.equal(details.hasKey, false);
    assert.equal(details.source, 'server');
    assert.equal(details.managedByServer, true);
    assert.equal(details.endpoint, '/api/gemini-copilot');
    assert.equal(details.activeKey, '');
    assert.equal(details.localKey, '');
    assert.equal(details.hasEnvKey, false);
    assert.equal(mockStorage.has(LEGACY_KEY), false, 'Legacy localStorage key must be purged');
  });

  it('refuses to persist API keys in localStorage and purges any existing legacy key', () => {
    mockStorage.set(LEGACY_KEY, 'AIzaSy_old_key');

    const result = saveGeminiApiKey('AIzaSy_new_key_attempt');
    assert.equal(result, false);
    assert.equal(mockStorage.has(LEGACY_KEY), false);
    assert.equal(getGeminiApiKey(), '');

    assert.ok(eventDispatched, 'Should dispatch stockflow:gemini-key-updated');
    assert.equal(eventDispatched.name, 'stockflow:gemini-key-updated');
    assert.equal(eventDispatched.detail.hasKey, false);
    assert.equal(eventDispatched.detail.mode, 'server');
  });

  it('handles empty or null saveGeminiApiKey calls safely', () => {
    mockStorage.set(LEGACY_KEY, 'AIzaSy_temp_key');

    assert.equal(saveGeminiApiKey(null), false);
    assert.equal(mockStorage.has(LEGACY_KEY), false);
    assert.equal(getGeminiApiKeyDetails().source, 'server');
  });
});
