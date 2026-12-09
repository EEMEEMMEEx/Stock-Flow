import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { isSafeHttpUrl, getSafeExternalUrl } from './urlSafety.js';

describe('urlSafety', () => {
  describe('isSafeHttpUrl', () => {
    it('accepts valid http and https URLs', () => {
      assert.equal(isSafeHttpUrl('https://stockflowth.online/items?id=1'), true);
      assert.equal(isSafeHttpUrl('http://localhost:5173/dashboard'), true);
      assert.equal(isSafeHttpUrl('https://claims-nu-taupe.vercel.app/tickets?search=TK-001'), true);
    });

    it('accepts uppercase schemes and leading/trailing whitespace', () => {
      assert.equal(isSafeHttpUrl('  HTTPS://EXAMPLE.COM/path?a=1#top  '), true);
      assert.equal(isSafeHttpUrl('\tHTTP://example.org/test\n'), true);
    });

    it('rejects javascript:, data:, vbscript:, file:, mailto:, and blob: schemes', () => {
      assert.equal(isSafeHttpUrl('javascript:alert(1)'), false);
      assert.equal(isSafeHttpUrl('JAVASCRIPT:alert(document.cookie)'), false);
      assert.equal(isSafeHttpUrl('  javascript:void(0)  '), false);
      assert.equal(isSafeHttpUrl('data:text/html,<script>alert(1)</script>'), false);
      assert.equal(isSafeHttpUrl('vbscript:msgbox(1)'), false);
      assert.equal(isSafeHttpUrl('file:///etc/passwd'), false);
      assert.equal(isSafeHttpUrl('mailto:user@example.com'), false);
      assert.equal(isSafeHttpUrl('blob:https://example.com/uuid'), false);
    });

    it('rejects relative, protocol-relative, malformed, and control-char URLs', () => {
      assert.equal(isSafeHttpUrl('/tickets/123'), false);
      assert.equal(isSafeHttpUrl('./relative'), false);
      assert.equal(isSafeHttpUrl('//evil.example.com/phish'), false);
      assert.equal(isSafeHttpUrl('not a url'), false);
      assert.equal(isSafeHttpUrl('https://example.com/\u0000evil'), false);
      assert.equal(isSafeHttpUrl('java\nscript:alert(1)'), false);
    });

    it('rejects null, undefined, empty, and non-string values', () => {
      assert.equal(isSafeHttpUrl(null), false);
      assert.equal(isSafeHttpUrl(undefined), false);
      assert.equal(isSafeHttpUrl(''), false);
      assert.equal(isSafeHttpUrl('   '), false);
      assert.equal(isSafeHttpUrl(12345), false);
      assert.equal(isSafeHttpUrl({ href: 'https://example.com' }), false);
    });
  });

  describe('getSafeExternalUrl', () => {
    it('returns normalized URL for valid http/https inputs', () => {
      assert.equal(
        getSafeExternalUrl('  HTTPS://Example.COM/tickets?id=42  '),
        'https://example.com/tickets?id=42'
      );
      assert.equal(
        getSafeExternalUrl('http://example.com/a'),
        'http://example.com/a'
      );
    });

    it('returns null for unsafe or invalid URLs when no fallback is provided', () => {
      assert.equal(getSafeExternalUrl('javascript:alert(1)'), null);
      assert.equal(getSafeExternalUrl('data:text/html,hi'), null);
      assert.equal(getSafeExternalUrl('/relative/path'), null);
      assert.equal(getSafeExternalUrl(''), null);
      assert.equal(getSafeExternalUrl(null), null);
    });

    it('falls back to a safe fallback URL when primary is unsafe, and null if fallback is also unsafe', () => {
      assert.equal(
        getSafeExternalUrl('javascript:alert(1)', 'https://claims-nu-taupe.vercel.app/tickets?search=1'),
        'https://claims-nu-taupe.vercel.app/tickets?search=1'
      );
      assert.equal(
        getSafeExternalUrl('javascript:alert(1)', 'data:text/plain,bad'),
        null
      );
    });
  });
});
