import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeTargetDimensions,
  formatAnswerKeyAsReadableText,
  inferImageMimeType,
  normalizeDetectedAnswersString,
  parseFormattedAnswerKeyText,
  resolveTargetKeyBooklet,
  safeParseOmrApiResponse,
} from './omrImagePrep';

test('inferImageMimeType handles missing mobile picker mime types cleanly', () => {
  assert.equal(inferImageMimeType({ type: '', name: 'IMG_20261125.JPG' }), 'image/jpeg');
  assert.equal(inferImageMimeType({ type: 'application/octet-stream', name: 'Screenshot.png' }), 'image/png');
  assert.equal(inferImageMimeType({ type: '', name: 'cevap_anahtari.pdf' }), 'application/pdf');
  assert.equal(inferImageMimeType({ type: 'image/webp', name: 'scan.webp' }), 'image/webp');
});

test('computeTargetDimensions scales down large mobile photos while preserving aspect ratio', () => {
  assert.deepEqual(computeTargetDimensions(4000, 3000, 1600), { width: 1600, height: 1200 });
  assert.deepEqual(computeTargetDimensions(1080, 2400, 1600), { width: 720, height: 1600 });
  assert.deepEqual(computeTargetDimensions(800, 600, 1600), { width: 800, height: 600 });
});

test('resolveTargetKeyBooklet respects explicit booklet A upload over ambiguous model detection', () => {
  assert.equal(
    resolveTargetKeyBooklet({
      explicitBookletCode: 'A',
      detectedBookletCode: 'B',
      activeBookletCode: 'C',
    }),
    'A'
  );
  assert.equal(
    resolveTargetKeyBooklet({
      explicitBookletCode: undefined,
      detectedBookletCode: 'D',
      activeBookletCode: 'A',
    }),
    'D'
  );
  assert.equal(
    resolveTargetKeyBooklet({
      explicitBookletCode: undefined,
      detectedBookletCode: '',
      activeBookletCode: 'B',
    }),
    'B'
  );
});

test('normalizeDetectedAnswersString strips question numbers, restricts options, and ignores Turkish prose headers', () => {
  const numbered = '1-A 2.B 3:C 4) D 5- - 6-E 7-A 8-B 9-C 10-D 11-A 12-B';
  assert.equal(normalizeDetectedAnswersString(numbered, 12, 4), 'ABCD--ABCDAB');
  assert.equal(normalizeDetectedAnswersString('a b c d e - a b c d e a', 12, 5), 'ABCDE-ABCDEA');
  assert.equal(normalizeDetectedAnswersString('ABCDEABCD', 12, 4), 'ABCD-ABCD');

  // Partial key (< 25% of expectedCount=70) must NOT scrape letters from MATEMATIK / CEVAP ANAHTARI
  const partialWithProse =
    'MATEMATİK CEVAP ANAHTARI\n1 A 2 B 3 C 4 D 5 A 6 B 7 C 8 D 9 A 10 B';
  assert.equal(normalizeDetectedAnswersString(partialWithProse, 70, 4), 'ABCDABCDAB');

  const headerWithRun = 'DENEME CEVAP ANAHTARI: ABCDABCD';
  assert.equal(normalizeDetectedAnswersString(headerWithRun, 70, 4), 'ABCDABCD');
});

test('formatAnswerKeyAsReadableText and parseFormattedAnswerKeyText round-trip cleanly', () => {
  const formatted = formatAnswerKeyAsReadableText('ABCDABCDAB', {
    bookletCode: 'A',
    subjectName: 'Matematik',
    perLine: 5,
  });
  assert.match(formatted, /\[A Kitapçığı · Matematik — 10 Soru\]/);
  assert.match(formatted, /1-A\s+2-B\s+3-C\s+4-D\s+5-A/);
  assert.equal(parseFormattedAnswerKeyText(formatted, 20, 4), 'ABCDABCDAB');

  const sectioned = formatAnswerKeyAsReadableText('ABCDDCBA', {
    subjectSlices: [
      { name: 'Türkçe', count: 4 },
      { name: 'Matematik', count: 4 },
    ],
  });
  assert.match(sectioned, /Türkçe \(1-4\):/);
  assert.match(sectioned, /Matematik \(5-8\):/);
  assert.equal(parseFormattedAnswerKeyText(sectioned, 20, 4), 'ABCDDCBA');
});

test('safeParseOmrApiResponse gracefully reports HTML 413/502 errors and parses rawKeyText', () => {
  const html413 = safeParseOmrApiResponse(413, '<html><body>413 Request Entity Too Large</body></html>');
  assert.equal(html413.ok, false);
  assert.match(html413.error || '', /413/);

  const json503 = safeParseOmrApiResponse(503, JSON.stringify({ error: 'Servis geçici meşgul' }));
  assert.equal(json503.ok, false);
  assert.equal(json503.error, 'Servis geçici meşgul');

  const valid = safeParseOmrApiResponse(
    200,
    JSON.stringify({
      rawKeyText: 'Matematik:\n1-A 2-B 3-C 4-D',
      answersString: 'ABCDABCDABCD',
      detectedCount: 12,
      bookletCode: 'A',
      bookletKeys: { A: 'ABCDABCDABCD', B: 'BCDABCDABCDA' },
    })
  );
  assert.equal(valid.ok, true);
  assert.equal(valid.bookletCode, 'A');
  assert.equal(valid.bookletKeys.B, 'BCDABCDABCDA');
  assert.equal(valid.rawKeyText, 'Matematik:\n1-A 2-B 3-C 4-D');
});
