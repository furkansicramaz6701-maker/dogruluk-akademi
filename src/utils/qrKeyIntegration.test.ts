import test from 'node:test';
import assert from 'node:assert/strict';
import QRCode from 'qrcode';
import {
  decodeTeacherAnalysisQrToken,
  encodeTeacherAnalysisQrToken,
  extractTeacherAnalysisQrTokenFromText,
  scanQrCodesFromRgbaBuffer,
} from './qrKeyIntegration';

test('encodeTeacherAnalysisQrToken obscures answer key from raw token inspection', () => {
  const answerKey = 'ABCDABCDABCD';
  const token = encodeTeacherAnalysisQrToken({
    bookletCode: 'B',
    gradeId: '7',
    subjectName: 'Matematik',
    questionCount: 12,
    answerKey,
    examTitle: '7. Sınıf Matematik Kazanım',
    sourceMode: 'farkli-yayin',
    institutionCode8: '81767119',
  });

  assert.ok(token.startsWith('DAK2.'));
  assert.equal(token.includes(answerKey), false);
  assert.equal(token.includes('Matematik'), false);
  assert.equal(token.includes('81767119'), false);
});

test('decodeTeacherAnalysisQrToken round-trips with matching institution code', () => {
  const token = encodeTeacherAnalysisQrToken({
    bookletCode: 'A',
    gradeId: '5',
    subjectName: 'Türkçe',
    questionCount: 16,
    answerKey: 'ABCDA-BCDABCDA-B',
    examTitle: '5. Sınıf Türkçe Değerlendirme',
    sourceMode: 'kurum',
    institutionCode8: '48291045',
  });

  const decoded = decodeTeacherAnalysisQrToken(`KOD: ${token} OKUNDU`, '48291045');
  assert.equal(decoded.valid, true);
  assert.equal(decoded.institutionMismatch, false);
  assert.equal(decoded.payload?.bookletCode, 'A');
  assert.equal(decoded.payload?.gradeId, '5');
  assert.equal(decoded.payload?.subjectName, 'Türkçe');
  assert.equal(decoded.payload?.questionCount, 16);
  assert.equal(decoded.payload?.answerKey, 'ABCDA-BCDABCDA-B');
  assert.equal(decoded.payload?.institutionCode8, '48291045');
});

test('decodeTeacherAnalysisQrToken flags cross-institution scan and rejects tampered tokens', () => {
  const token = encodeTeacherAnalysisQrToken({
    bookletCode: 'C',
    gradeId: '8',
    questionCount: 10,
    answerKey: 'DBCABDCAAB',
    institutionCode8: '73910462',
  });

  const crossInst = decodeTeacherAnalysisQrToken(token, '48291045', ['73910462']);
  assert.equal(crossInst.valid, true);
  assert.equal(crossInst.institutionMismatch, true);
  assert.equal(crossInst.payload?.answerKey, 'DBCABDCAAB');

  const tampered = `${token.slice(0, -3)}XYZ`;
  const failed = decodeTeacherAnalysisQrToken(tampered, '73910462');
  assert.equal(failed.valid, false);
  assert.equal(extractTeacherAnalysisQrTokenFromText('no qr here'), null);
});

test('scanQrCodesFromRgbaBuffer decodes both Karne QR and DAK2 QR on pink-tinted low-contrast buffer', () => {
  const karneUrl = 'https://dogruluk.app/?tab=reports&inst=48291045&stu=48192034&cls=5-A&grd=5';
  const dak2Token = encodeTeacherAnalysisQrToken({
    bookletCode: 'B',
    gradeId: '5',
    subjectName: 'Matematik',
    questionCount: 20,
    answerKey: 'ABCDABCDABCDABCDABCD',
    institutionCode8: '48291045',
  });

  const qr1 = QRCode.create(karneUrl, { errorCorrectionLevel: 'M' });
  const qr2 = QRCode.create(dak2Token, { errorCorrectionLevel: 'L' });

  const width = 360;
  const height = 640;
  const rgba = new Uint8ClampedArray(width * height * 4);
  // Fill simulated shadowed pink OMR paper background (#ebd4df)
  for (let i = 0; i < rgba.length; i += 4) {
    rgba[i] = 235;
    rgba[i + 1] = 212;
    rgba[i + 2] = 223;
    rgba[i + 3] = 255;
  }

  const paintQr = (
    qr: ReturnType<typeof QRCode.create>,
    ox: number,
    oy: number,
    scale: number,
    darkRgb: [number, number, number]
  ) => {
    const n = qr.modules.size;
    for (let r = 0; r < n; r += 1) {
      for (let c = 0; c < n; c += 1) {
        if (!qr.modules.get(r, c)) continue;
        for (let dy = 0; dy < scale; dy += 1) {
          for (let dx = 0; dx < scale; dx += 1) {
            const x = ox + c * scale + dx;
            const y = oy + r * scale + dy;
            if (x < 0 || x >= width || y < 0 || y >= height) continue;
            const p = (y * width + x) * 4;
            rgba[p] = darkRgb[0];
            rgba[p + 1] = darkRgb[1];
            rgba[p + 2] = darkRgb[2];
          }
        }
      }
    }
  };

  paintQr(qr1, 32, 32, 4, [55, 25, 42]);
  paintQr(qr2, 32, 310, 4, [76, 5, 25]);

  const found = scanQrCodesFromRgbaBuffer(rgba, width, height);
  const strings = found.map((f) => f.data);
  assert.ok(strings.includes(karneUrl), 'Karne QR should decode');
  assert.ok(strings.includes(dak2Token), 'DAK2 Teacher Analysis QR should decode');

  const decoded = decodeTeacherAnalysisQrToken(
    strings.find((s) => s.startsWith('DAK2.')) || '',
    '48291045'
  );
  assert.equal(decoded.valid, true);
  assert.equal(decoded.payload?.answerKey, 'ABCDABCDABCDABCDABCD');
});
