import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  resolveStorageUrl,
  resolveAttachmentUrl,
  extractStorageKey,
  extractFileName,
  getFallbackStorageUrl,
  handleStorageImageError,
  sanitizeStorageFileName,
  buildStorageObjectKey,
  buildStoragePublicUrl,
  canDeleteStorageObject,
  uploadFileWithKey,
  probeAttachmentAvailability,
  clearAttachmentAvailabilityCache,
  STORAGE_PROVIDERS,
  R2_PUBLIC_URL,
  SUPABASE_STORAGE_PUBLIC_URL
} from '../r2Storage.js';

describe('r2Storage helpers', () => {
  describe('resolveStorageUrl', () => {
    it('returns empty string for null, undefined, or empty values', () => {
      assert.equal(resolveStorageUrl(null), '');
      assert.equal(resolveStorageUrl(undefined), '');
      assert.equal(resolveStorageUrl(''), '');
      assert.equal(resolveStorageUrl('   '), '');
    });

    it('returns absolute URLs as-is', () => {
      assert.equal(resolveStorageUrl('https://example.com/photo.jpg'), 'https://example.com/photo.jpg');
      assert.equal(resolveStorageUrl('http://cdn.org/a/b.png'), 'http://cdn.org/a/b.png');
      assert.equal(resolveStorageUrl('data:image/png;base64,abc'), 'data:image/png;base64,abc');
      assert.equal(resolveStorageUrl('blob:https://app.com/uuid'), 'blob:https://app.com/uuid');
    });

    it('resolves relative object key using R2_PUBLIC_URL', () => {
      const key = 'attachments/return_CHK-202611-0007.jpg';
      const expected = `${R2_PUBLIC_URL}/${key}`;
      assert.equal(resolveStorageUrl(key), expected);
      // Handles leading slashes gracefully
      assert.equal(resolveStorageUrl('/' + key), expected);
    });
  });

  describe('getFallbackStorageUrl', () => {
    it('returns empty string for null or empty values', () => {
      assert.equal(getFallbackStorageUrl(null), '');
      assert.equal(getFallbackStorageUrl(''), '');
    });

    it('resolves relative object key using SUPABASE_STORAGE_PUBLIC_URL', () => {
      const key = 'attachments/return_CHK-202611-0007.jpg';
      assert.equal(getFallbackStorageUrl(key), `${SUPABASE_STORAGE_PUBLIC_URL}/${key}`);
    });

    it('returns existing Supabase Storage URL as-is', () => {
      const url = `${SUPABASE_STORAGE_PUBLIC_URL}/attachments/proof.jpg`;
      assert.equal(getFallbackStorageUrl(url), url);
    });

    it('extracts key from R2 URL and converts to Supabase fallback URL', () => {
      const r2Url = `${R2_PUBLIC_URL}/items/drill.png`;
      assert.equal(getFallbackStorageUrl(r2Url), `${SUPABASE_STORAGE_PUBLIC_URL}/items/drill.png`);
    });
  });

  describe('handleStorageImageError', () => {
    it('switches currentTarget.src to fallback URL on error', () => {
      const mockEvent = {
        currentTarget: {
          src: `${R2_PUBLIC_URL}/attachments/missing.jpg`
        }
      };
      handleStorageImageError(mockEvent, 'attachments/missing.jpg');
      assert.equal(mockEvent.currentTarget.src, `${SUPABASE_STORAGE_PUBLIC_URL}/attachments/missing.jpg`);
    });

    it('does not re-assign if already matching fallback', () => {
      const fallback = `${SUPABASE_STORAGE_PUBLIC_URL}/attachments/missing.jpg`;
      const mockEvent = {
        currentTarget: {
          src: fallback
        }
      };
      handleStorageImageError(mockEvent, 'attachments/missing.jpg');
      assert.equal(mockEvent.currentTarget.src, fallback);
    });

    it('handles null event gracefully without throwing', () => {
      assert.doesNotThrow(() => handleStorageImageError(null, 'attachments/missing.jpg'));
    });

    it('leaves currentTarget.src untouched when pathOrUrl is empty or null', () => {
      const mockEvent = { currentTarget: { src: 'https://cdn.example.com/placeholder.png' } };
      handleStorageImageError(mockEvent, null);
      assert.equal(mockEvent.currentTarget.src, 'https://cdn.example.com/placeholder.png');
      handleStorageImageError(mockEvent, '');
      assert.equal(mockEvent.currentTarget.src, 'https://cdn.example.com/placeholder.png');
      handleStorageImageError(mockEvent, '   ');
      assert.equal(mockEvent.currentTarget.src, 'https://cdn.example.com/placeholder.png');
    });

    it('safely handles missing currentTarget on event', () => {
      assert.doesNotThrow(() => handleStorageImageError({}, 'attachments/test.jpg'));
    });

    it('leaves currentTarget.src untouched for blob: or data: URIs', () => {
      const mockEvent = { currentTarget: { src: 'blob:https://app.com/preview-uuid' } };
      handleStorageImageError(mockEvent, 'blob:https://app.com/preview-uuid');
      assert.equal(mockEvent.currentTarget.src, 'blob:https://app.com/preview-uuid');

      const mockDataEvent = { currentTarget: { src: 'data:image/png;base64,abc' } };
      handleStorageImageError(mockDataEvent, 'data:image/png;base64,abc');
      assert.equal(mockDataEvent.currentTarget.src, 'data:image/png;base64,abc');
    });

    it('prevents infinite loop on percent-encoded URLs with Thai characters', () => {
      const key = 'items/เหล็ก_10mm.png';
      const rawFallback = `${SUPABASE_STORAGE_PUBLIC_URL}/${key}`;
      const browserEncodedSrc = encodeURI(rawFallback);

      const mockEvent = {
        currentTarget: {
          src: browserEncodedSrc
        }
      };

      handleStorageImageError(mockEvent, key);
      assert.equal(mockEvent.currentTarget.src, browserEncodedSrc, 'Must not mutate or infinite loop on percent-encoded Thai characters');
    });

    it('prevents infinite loop on percent-encoded URLs with spaces', () => {
      const key = 'items/steel pipe 10.png';
      const rawFallback = `${SUPABASE_STORAGE_PUBLIC_URL}/${key}`;
      const browserEncodedSrc = encodeURI(rawFallback);

      const mockEvent = {
        currentTarget: {
          src: browserEncodedSrc
        }
      };

      handleStorageImageError(mockEvent, key);
      assert.equal(mockEvent.currentTarget.src, browserEncodedSrc, 'Must not mutate or infinite loop on percent-encoded spaces');
    });

    it('stops consecutive error assignments and marks dataset.fallbackAttempted', () => {
      const key = 'items/missing-all.png';
      const mockEl = {
        src: `${R2_PUBLIC_URL}/${key}`,
        dataset: {},
        onerror: () => {}
      };

      // First error: switches to Supabase fallback
      handleStorageImageError({ currentTarget: mockEl }, key);
      assert.equal(mockEl.src, `${SUPABASE_STORAGE_PUBLIC_URL}/${key}`);
      assert.equal(mockEl.dataset.fallbackAttempted, 'true');

      // Second error (fallback also 404s in browser):
      mockEl.src = `${SUPABASE_STORAGE_PUBLIC_URL}/${key}`;
      handleStorageImageError({ currentTarget: mockEl }, key);
      assert.equal(mockEl.src, `${SUPABASE_STORAGE_PUBLIC_URL}/${key}`);
      assert.equal(mockEl.onerror, null, 'Should detach onerror to stop browser retry loops');
    });

    it('triggers onFallbackExhausted callback when fallback is exhausted or unavailable', () => {
      let callbackCount = 0;
      const onFallback = () => { callbackCount++; };

      // Case 1: missing path
      const mockEl1 = { currentTarget: { src: 'https://example.com/test.jpg' } };
      handleStorageImageError(mockEl1, null, onFallback);
      assert.equal(callbackCount, 1);

      // Case 2: already tried fallback
      const mockEl2 = {
        currentTarget: {
          src: `${SUPABASE_STORAGE_PUBLIC_URL}/test.jpg`,
          dataset: { fallbackAttempted: 'true' }
        }
      };
      handleStorageImageError(mockEl2, 'test.jpg', onFallback);
      assert.equal(callbackCount, 2);
    });
  });

  describe('extractStorageKey', () => {
    it('returns empty string for null, empty, or whitespace values', () => {
      assert.equal(extractStorageKey(null), '');
      assert.equal(extractStorageKey(''), '');
      assert.equal(extractStorageKey('   '), '');
    });

    it('returns empty string for blob: and data: URLs', () => {
      assert.equal(extractStorageKey('blob:https://stockflow.app/12345'), '');
      assert.equal(extractStorageKey('data:image/jpeg;base64,xyz123'), '');
    });

    it('extracts object key from Supabase Storage public URLs', () => {
      const supaUrl = 'https://vrnutseacyejnzwcfamv.supabase.co/storage/v1/object/public/stockflow-assets/attachments/5d7384d2-return_CHK-1.jpg?t=17941049';
      assert.equal(extractStorageKey(supaUrl), 'attachments/5d7384d2-return_CHK-1.jpg');
    });

    it('extracts object key from Cloudflare R2 public URLs', () => {
      const r2Url = 'https://pub-275b37eccbba4e63941708ae5dfa46a7.r2.dev/items/item-SKU-100.png?t=12345';
      assert.equal(extractStorageKey(r2Url), 'items/item-SKU-100.png');
    });

    it('returns clean object key when already relative', () => {
      assert.equal(extractStorageKey('attachments/photo.jpg?t=999'), 'attachments/photo.jpg');
      assert.equal(extractStorageKey('/items/tool.png'), 'items/tool.png');
    });
  });

  describe('extractFileName', () => {
    it('returns empty string for empty input', () => {
      assert.equal(extractFileName(''), '');
    });

    it('extracts clean file name from return order photo path', () => {
      const path = 'attachments/2189a89f-de69-4fc4-bba5-6d7c14e1380f-return_CHK-202611-0007_aa6dbebe_1794354353052.jpg';
      const name = extractFileName(path);
      assert.ok(name.includes('return_CHK-202611-0007'), `Expected filename to contain return_CHK-202611-0007, got ${name}`);
      assert.ok(name.endsWith('.jpg'));
    });

    it('strips UUID prefix from generic uploaded file', () => {
      const path = 'documents/5d7384d2-e361-4305-8e5e-e33f1413dae2-staff_signature.png';
      assert.equal(extractFileName(path), 'staff_signature.png');
    });
  });

  describe('shared sanitizeStorageFileName & buildStorageObjectKey', () => {
    it('sanitizes spaces, dots, and parentheses identically and idempotently', () => {
      const raw = 'Quotation_19.11.26_Forth Corp (K.Wiriya)(1).pdf';
      const first = sanitizeStorageFileName(raw);
      assert.equal(first.valid, true);
      assert.equal(first.extension, 'pdf');
      assert.equal(first.baseName, 'Quotation_19_11_26_Forth_Corp__K_Wiriya__1_');
      assert.equal(first.sanitizedFileName, 'Quotation_19_11_26_Forth_Corp__K_Wiriya__1_.pdf');

      const second = sanitizeStorageFileName(first.sanitizedFileName);
      assert.equal(second.valid, true);
      assert.equal(second.sanitizedFileName, first.sanitizedFileName);
    });

    it('rejects path traversal and disallowed extensions', () => {
      assert.equal(sanitizeStorageFileName('../secret.pdf').valid, false);
      assert.equal(sanitizeStorageFileName('dir/file.pdf').valid, false);
      assert.equal(sanitizeStorageFileName('dir\\file.pdf').valid, false);
      assert.equal(sanitizeStorageFileName('script.exe').valid, false);
      assert.equal(sanitizeStorageFileName('noext').valid, false);
    });

    it('supports image and spreadsheet extensions and caps baseName to 80 chars', () => {
      const img = sanitizeStorageFileName('Delivery Photo (Front) 01.02.26.JPG');
      assert.equal(img.valid, true);
      assert.equal(img.extension, 'jpg');
      assert.equal(img.sanitizedFileName, 'Delivery_Photo__Front__01_02_26.jpg');

      const longName = `${'a'.repeat(120)}.pdf`;
      const longRes = sanitizeStorageFileName(longName);
      assert.equal(longRes.valid, true);
      assert.equal(longRes.baseName.length, 80);
    });

    it('builds canonical receipts/<uuid>-<sanitized>.pdf key and read-time URLs per provider', () => {
      const uuid = 'cadccdd8-f7cf-498f-82f1-6debfa7506f2';
      const built = buildStorageObjectKey({
        folder: 'receipts',
        fileName: 'Quotation_19.11.26_Forth Corp (K.Wiriya)(1).pdf',
        uniqueId: uuid,
      });
      assert.equal(built.valid, true);
      assert.equal(
        built.key,
        'receipts/cadccdd8-f7cf-498f-82f1-6debfa7506f2-Quotation_19_11_26_Forth_Corp__K_Wiriya__1_.pdf'
      );

      assert.equal(
        resolveAttachmentUrl({ key: built.key, provider: STORAGE_PROVIDERS.R2 }),
        `${R2_PUBLIC_URL}/${built.key}`
      );
      assert.equal(
        resolveAttachmentUrl({ key: built.key, provider: STORAGE_PROVIDERS.SUPABASE }),
        `${SUPABASE_STORAGE_PUBLIC_URL}/${built.key}`
      );
      assert.equal(
        buildStoragePublicUrl(built.key, {
          provider: STORAGE_PROVIDERS.SUPABASE,
          r2PublicUrl: 'https://cdn.example.r2.dev/',
          supabaseStoragePublicUrl: 'https://proj.supabase.co/storage/v1/object/public/stockflow-assets/',
        }),
        `https://proj.supabase.co/storage/v1/object/public/stockflow-assets/${built.key}`
      );
    });
  });

  describe('uploadFileWithKey verification & failure handling', () => {
    const makeFakeFile = (name, type = 'application/pdf', content = '%PDF-1.4 test') => ({
      name,
      type,
      size: content.length,
      arrayBuffer: async () => new TextEncoder().encode(content).buffer,
    });

    it('fails clearly when server returns 500 and throws when throwOnError is true', async () => {
      const mockFetch = async () => ({
        ok: false,
        status: 500,
        json: async () => ({ success: false, message: 'R2 credentials unauthorized' }),
      });

      const silentResult = await uploadFileWithKey(
        makeFakeFile('Quotation_19.11.26_Forth Corp (K.Wiriya)(1).pdf'),
        'receipts',
        null,
        true,
        { fetchImpl: mockFetch }
      );
      assert.equal(silentResult, null);

      await assert.rejects(
        () =>
          uploadFileWithKey(
            makeFakeFile('Quotation_19.11.26_Forth Corp (K.Wiriya)(1).pdf'),
            'receipts',
            null,
            true,
            { fetchImpl: mockFetch, throwOnError: true }
          ),
        /R2 credentials unauthorized/
      );
    });

    it('fails when presigned PUT succeeds but subsequent verification reports object missing (404)', async () => {
      const calls = [];
      const mockFetch = async (url, init = {}) => {
        calls.push({ url, method: init.method || 'GET', body: init.body });
        if (init.method === 'POST') {
          const body = JSON.parse(init.body || '{}');
          if (body.action === 'verify') {
            return {
              ok: true,
              status: 200,
              json: async () => ({ success: true, exists: false }),
            };
          }
          return {
            ok: true,
            status: 200,
            json: async () => ({
              success: true,
              uploaded: false,
              verified: false,
              uploadUrl: 'https://signed.r2.example/upload',
              publicUrl: `${R2_PUBLIC_URL}/receipts/uuid-doc.pdf`,
              key: 'receipts/uuid-doc.pdf',
              provider: STORAGE_PROVIDERS.R2,
            }),
          };
        }
        if (init.method === 'PUT') {
          return { ok: true, status: 200, statusText: 'OK' };
        }
        return { ok: false, status: 404 };
      };

      await assert.rejects(
        () =>
          uploadFileWithKey(
            makeFakeFile('doc.pdf'),
            'receipts',
            null,
            true,
            { fetchImpl: mockFetch, throwOnError: true }
          ),
        /Upload verification failed/
      );
    });

    it('returns verified key and provider when server uploads and verifies on fallback storage', async () => {
      const expectedKey = 'receipts/11111111-1111-1111-1111-111111111111-Quotation_19_11_26_Forth_Corp__K_Wiriya__1_.pdf';
      const mockFetch = async (_url, init = {}) => {
        const body = JSON.parse(init.body || '{}');
        assert.equal(body.fileName, 'Quotation_19_11_26_Forth_Corp__K_Wiriya__1_.pdf');
        return {
          ok: true,
          status: 200,
          json: async () => ({
            success: true,
            uploaded: true,
            verified: true,
            key: expectedKey,
            provider: STORAGE_PROVIDERS.SUPABASE,
            publicUrl: `${SUPABASE_STORAGE_PUBLIC_URL}/${expectedKey}`,
          }),
        };
      };

      const res = await uploadFileWithKey(
        makeFakeFile('Quotation_19.11.26_Forth Corp (K.Wiriya)(1).pdf'),
        'receipts',
        null,
        true,
        { fetchImpl: mockFetch, throwOnError: true }
      );
      assert.equal(res.key, expectedKey);
      assert.equal(res.provider, STORAGE_PROVIDERS.SUPABASE);
      assert.equal(res.verified, true);
      assert.ok(res.publicUrl.startsWith(`${SUPABASE_STORAGE_PUBLIC_URL}/${expectedKey}`));
    });
  });

  describe('probeAttachmentAvailability & canDeleteStorageObject', () => {
    it('recovers legacy attachment when R2 returns 404 but Supabase Storage returns 200', async () => {
      clearAttachmentAvailabilityCache();
      const key = 'receipts/cadccdd8-f7cf-498f-82f1-6debfa7506f2-Quotation_19_11_26_Forth_Corp__K_Wiriya__1_.pdf';
      const mockFetch = async (url) => {
        if (url.startsWith(R2_PUBLIC_URL)) return { ok: false, status: 404 };
        if (url.startsWith(SUPABASE_STORAGE_PUBLIC_URL)) return { ok: true, status: 200 };
        return { ok: false, status: 404 };
      };

      const probe = await probeAttachmentAvailability({ key }, { fetchImpl: mockFetch, bypassCache: true });
      assert.equal(probe.status, 'available');
      assert.equal(probe.recoveredFromFallback, true);
      assert.equal(probe.provider, STORAGE_PROVIDERS.SUPABASE);
      assert.equal(probe.url, `${SUPABASE_STORAGE_PUBLIC_URL}/${key}`);
    });

    it('marks attachment as missing when both R2 (404) and Supabase Storage (400) lack the object', async () => {
      clearAttachmentAvailabilityCache();
      const key = 'receipts/dead-record.pdf';
      const mockFetch = async (url) => {
        if (url.startsWith(R2_PUBLIC_URL)) return { ok: false, status: 404 };
        return { ok: false, status: 400 };
      };

      const probe = await probeAttachmentAvailability({ key }, { fetchImpl: mockFetch, bypassCache: true });
      assert.equal(probe.status, 'missing');
      assert.equal(probe.statusCode, 404);
    });

    it('blocks deleting an object key while referenced by any draft or receipt', () => {
      const activeKeys = ['receipts/draft-1.pdf', '/receipts/completed-2.png'];
      assert.equal(canDeleteStorageObject('receipts/draft-1.pdf', activeKeys), false);
      assert.equal(canDeleteStorageObject('receipts/completed-2.png', activeKeys), false);
      assert.equal(canDeleteStorageObject('receipts/unreferenced.pdf', activeKeys), true);
    });
  });
});
