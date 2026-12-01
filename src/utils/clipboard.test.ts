import assert from 'node:assert/strict';
import test from 'node:test';
import { copyTextSafely } from './clipboard.ts';

test('copyTextSafely returns false for empty text', async () => {
  const ok = await copyTextSafely('');
  assert.equal(ok, false);
});

test('copyTextSafely uses navigator clipboard when available and resolves true', async () => {
  let written = '';
  let fallbackCalled = false;
  const ok = await copyTextSafely('Merhaba Akademi', {
    navigatorClipboardWriteText: async (text) => {
      written = text;
    },
    execCommandCopy: () => {
      fallbackCalled = true;
      return true;
    },
  });
  assert.equal(ok, true);
  assert.equal(written, 'Merhaba Akademi');
  assert.equal(fallbackCalled, false);
});

test('copyTextSafely falls back to execCommandCopy when navigator clipboard rejects', async () => {
  let fallbackText = '';
  const ok = await copyTextSafely('Kopyala Beni', {
    navigatorClipboardWriteText: async () => {
      throw new Error('NotAllowedError');
    },
    execCommandCopy: (text) => {
      fallbackText = text;
      return true;
    },
  });
  assert.equal(ok, true);
  assert.equal(fallbackText, 'Kopyala Beni');
});

test('copyTextSafely returns false when both clipboard API and fallback fail', async () => {
  const ok = await copyTextSafely('Test Metin', {
    navigatorClipboardWriteText: async () => {
      throw new Error('Blocked');
    },
    execCommandCopy: () => false,
  });
  assert.equal(ok, false);
});
