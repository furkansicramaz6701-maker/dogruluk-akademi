import jsQR from 'jsqr';
import {
  BookletCode,
  ExamSourceMode,
  GradeLevelId,
} from '../types/academy';
import { DEFAULT_INSTITUTIONS } from './institutionCodes';

const DAK2_PREFIX = 'DAK2.';
const STATIC_CIPHER_PEPPER = 'DOGRULUK_AKADEMI_2026_TEACHER_OMR_KEY_V2';

export interface TeacherAnalysisQrPayload {
  bookletCode: BookletCode;
  gradeId: GradeLevelId;
  subjectName?: string;
  questionCount: number;
  answerKey: string;
  examTitle?: string;
  sourceMode?: ExamSourceMode;
  institutionCode8: string;
}

export interface DecodeTeacherAnalysisQrResult {
  valid: boolean;
  token: string;
  payload?: TeacherAnalysisQrPayload;
  institutionMismatch: boolean;
  error?: string;
}

export interface DualQrScanResult {
  karneQrUrl?: string;
  analysisQrToken?: string;
  decodedAnalysis?: DecodeTeacherAnalysisQrResult;
  allDecodedStrings: string[];
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  const b64 = btoa(binary);
  return b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64UrlToBytes(b64url: string): Uint8Array {
  const padded = b64url.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (padded.length % 4)) % 4;
  const fullB64 = padded + '='.repeat(padLen);
  const binary = atob(fullB64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

function fnv1a32(bytes: Uint8Array): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < bytes.length; i += 1) {
    hash ^= bytes[i];
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash >>> 0;
}

function deriveKeystreamByte(secretBytes: Uint8Array, index: number, saltByte: number): number {
  const s1 = secretBytes[index % secretBytes.length];
  const s2 = secretBytes[(index * 7 + 3) % secretBytes.length];
  const mix = (s1 ^ ((s2 + index * 31 + saltByte * 17) & 0xff)) & 0xff;
  return (mix + ((index * 13) & 0xff)) & 0xff;
}

function cleanInstCode8(code?: string): string {
  const digits = (code || '').replace(/\D/g, '');
  return (digits || '48291045').padStart(8, '0').slice(0, 8);
}

function normalizeKeyForQr(raw: string): string {
  return (raw || '')
    .toUpperCase()
    .replace(/[^A-E\-*?_]/g, '')
    .replace(/[*?_]/g, '-');
}

/**
 * Encodes the active booklet answer key and exam scope into an encrypted teacher-only
 * QR token (`DAK2.<base64url>`). Generic phone cameras see only opaque cipher characters,
 * preventing students from reading plaintext answers.
 */
export function encodeTeacherAnalysisQrToken(payload: TeacherAnalysisQrPayload): string {
  const inst8 = cleanInstCode8(payload.institutionCode8);
  const cleanKey = normalizeKeyForQr(payload.answerKey);
  const compact = {
    v: 2,
    b: payload.bookletCode,
    g: payload.gradeId,
    s: (payload.subjectName || '').trim().slice(0, 48),
    q: Math.max(1, Math.min(200, Math.round(payload.questionCount || cleanKey.length || 1))),
    k: cleanKey,
    t: (payload.examTitle || '').trim().slice(0, 64),
    m: payload.sourceMode || 'kurum',
    i: inst8,
  };

  const encoder = new TextEncoder();
  const plainBytes = encoder.encode(JSON.stringify(compact));
  const checksum = fnv1a32(plainBytes);
  const saltByte = checksum & 0xff;

  const secretBytes = encoder.encode(`${inst8}:${STATIC_CIPHER_PEPPER}`);
  const out = new Uint8Array(5 + plainBytes.length);
  out[0] = saltByte;
  out[1] = (checksum >>> 24) & 0xff;
  out[2] = (checksum >>> 16) & 0xff;
  out[3] = (checksum >>> 8) & 0xff;
  out[4] = checksum & 0xff;

  for (let i = 0; i < plainBytes.length; i += 1) {
    const ks = deriveKeystreamByte(secretBytes, i, saltByte);
    out[5 + i] = plainBytes[i] ^ ks;
  }

  return `${DAK2_PREFIX}${bytesToBase64Url(out)}`;
}

export function extractTeacherAnalysisQrTokenFromText(rawText?: string | null): string | null {
  if (!rawText) return null;
  const match = rawText.match(/DAK2\.[A-Za-z0-9_-]{8,}/);
  return match ? match[0] : null;
}

function tryDecryptWithInstCode(
  framed: Uint8Array,
  instCode8: string
): TeacherAnalysisQrPayload | null {
  if (framed.length <= 5) return null;
  const saltByte = framed[0];
  const expectedChecksum =
    ((framed[1] << 24) | (framed[2] << 16) | (framed[3] << 8) | framed[4]) >>> 0;

  const encoder = new TextEncoder();
  const secretBytes = encoder.encode(`${cleanInstCode8(instCode8)}:${STATIC_CIPHER_PEPPER}`);
  const plainBytes = new Uint8Array(framed.length - 5);
  for (let i = 0; i < plainBytes.length; i += 1) {
    const ks = deriveKeystreamByte(secretBytes, i, saltByte);
    plainBytes[i] = framed[5 + i] ^ ks;
  }

  if (fnv1a32(plainBytes) !== expectedChecksum) {
    return null;
  }

  try {
    const jsonText = new TextDecoder().decode(plainBytes);
    const parsed = JSON.parse(jsonText) as Record<string, unknown>;
    if (parsed.v !== 2 || typeof parsed.k !== 'string' || typeof parsed.b !== 'string') {
      return null;
    }
    const booklet = ['A', 'B', 'C', 'D'].includes(parsed.b)
      ? (parsed.b as BookletCode)
      : 'A';
    return {
      bookletCode: booklet,
      gradeId: (typeof parsed.g === 'string' ? parsed.g : '5') as GradeLevelId,
      subjectName: typeof parsed.s === 'string' && parsed.s.trim() ? parsed.s.trim() : undefined,
      questionCount:
        typeof parsed.q === 'number' && Number.isFinite(parsed.q)
          ? parsed.q
          : parsed.k.length,
      answerKey: parsed.k,
      examTitle: typeof parsed.t === 'string' && parsed.t.trim() ? parsed.t.trim() : undefined,
      sourceMode: parsed.m === 'farkli-yayin' ? 'farkli-yayin' : 'kurum',
      institutionCode8:
        typeof parsed.i === 'string' ? cleanInstCode8(parsed.i) : cleanInstCode8(instCode8),
    };
  } catch {
    return null;
  }
}

export function decodeTeacherAnalysisQrToken(
  rawTextOrToken: string,
  preferredInstitutionCode8?: string,
  candidateInstCodes: string[] = []
): DecodeTeacherAnalysisQrResult {
  const token = extractTeacherAnalysisQrTokenFromText(rawTextOrToken);
  if (!token) {
    return {
      valid: false,
      token: '',
      institutionMismatch: false,
      error: 'Geçerli bir şifreli öğretmen analiz karekodu (DAK2) bulunamadı.',
    };
  }

  let framed: Uint8Array;
  try {
    framed = base64UrlToBytes(token.slice(DAK2_PREFIX.length));
  } catch {
    return {
      valid: false,
      token,
      institutionMismatch: false,
      error: 'Analiz karekodu formatı bozuk.',
    };
  }

  const preferredClean = preferredInstitutionCode8
    ? cleanInstCode8(preferredInstitutionCode8)
    : undefined;

  if (preferredClean) {
    const direct = tryDecryptWithInstCode(framed, preferredClean);
    if (direct) {
      return {
        valid: true,
        token,
        payload: direct,
        institutionMismatch: direct.institutionCode8 !== preferredClean,
      };
    }
  }

  const fallbackCodes = Array.from(
    new Set([
      ...candidateInstCodes.map((c) => cleanInstCode8(c)),
      ...DEFAULT_INSTITUTIONS.map((i) => cleanInstCode8(i.code8)),
    ])
  ).filter((c) => c !== preferredClean);

  for (const code of fallbackCodes) {
    const payload = tryDecryptWithInstCode(framed, code);
    if (payload) {
      return {
        valid: true,
        token,
        payload,
        institutionMismatch: Boolean(preferredClean && payload.institutionCode8 !== preferredClean),
      };
    }
  }

  return {
    valid: false,
    token,
    institutionMismatch: false,
    error: 'Analiz karekodu bu kuruma ait şifreyle doğrulanamadı veya okunamadı.',
  };
}

export interface DecodedQrBox {
  data: string;
  location: {
    topLeft: { x: number; y: number };
    bottomRight: { x: number; y: number };
  };
}

function buildContrastEnhancedRgba(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  thresholdOffset: number | null
): Uint8ClampedArray {
  const pixelCount = width * height;
  const luma = new Uint8Array(pixelCount);
  let minL = 255;
  let maxL = 0;

  for (let i = 0, p = 0; i < pixelCount; i += 1, p += 4) {
    // Weighted toward red/green as well so pink/magenta OMR ink (#4c0519 / #be185d) preserves dark strokes
    const y = Math.round(rgba[p] * 0.32 + rgba[p + 1] * 0.52 + rgba[p + 2] * 0.16);
    luma[i] = y;
    if (y < minL) minL = y;
    if (y > maxL) maxL = y;
  }

  const out = new Uint8ClampedArray(rgba.length);
  const span = Math.max(1, maxL - minL);

  let threshold = 128;
  if (thresholdOffset !== null) {
    // Otsu threshold on contrast-stretched luma
    const hist = new Uint32Array(256);
    for (let i = 0; i < pixelCount; i += 1) {
      const stretched = Math.min(255, Math.max(0, Math.round(((luma[i] - minL) * 255) / span)));
      hist[stretched] += 1;
    }
    let sum = 0;
    for (let t = 0; t < 256; t += 1) sum += t * hist[t];
    let sumB = 0;
    let wB = 0;
    let varMax = -1;
    let bestT = 128;
    for (let t = 0; t < 256; t += 1) {
      wB += hist[t];
      if (wB === 0) continue;
      const wF = pixelCount - wB;
      if (wF === 0) break;
      sumB += t * hist[t];
      const mB = sumB / wB;
      const mF = (sum - sumB) / wF;
      const between = wB * wF * (mB - mF) * (mB - mF);
      if (between > varMax) {
        varMax = between;
        bestT = t;
      }
    }
    threshold = Math.min(240, Math.max(15, bestT + thresholdOffset));
  }

  for (let i = 0, p = 0; i < pixelCount; i += 1, p += 4) {
    const stretched = Math.min(255, Math.max(0, Math.round(((luma[i] - minL) * 255) / span)));
    const val = thresholdOffset === null ? stretched : stretched <= threshold ? 0 : 255;
    out[p] = val;
    out[p + 1] = val;
    out[p + 2] = val;
    out[p + 3] = 255;
  }

  return out;
}

function maskBoxWhiteInRgba(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  box: DecodedQrBox['location'],
  pad = 10
): Uint8ClampedArray {
  const copy = new Uint8ClampedArray(rgba);
  const x0 = Math.max(0, Math.floor(Math.min(box.topLeft.x, box.bottomRight.x) - pad));
  const y0 = Math.max(0, Math.floor(Math.min(box.topLeft.y, box.bottomRight.y) - pad));
  const x1 = Math.min(width, Math.ceil(Math.max(box.topLeft.x, box.bottomRight.x) + pad));
  const y1 = Math.min(height, Math.ceil(Math.max(box.topLeft.y, box.bottomRight.y) + pad));
  for (let y = y0; y < y1; y += 1) {
    for (let x = x0; x < x1; x += 1) {
      const idx = (y * width + x) * 4;
      copy[idx] = 255;
      copy[idx + 1] = 255;
      copy[idx + 2] = 255;
      copy[idx + 3] = 255;
    }
  }
  return copy;
}

function cropRgbaRegion(
  rgba: Uint8ClampedArray,
  srcWidth: number,
  rx: number,
  ry: number,
  rw: number,
  rh: number
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(rw * rh * 4);
  for (let y = 0; y < rh; y += 1) {
    const srcStart = ((ry + y) * srcWidth + rx) * 4;
    const dstStart = y * rw * 4;
    out.set(rgba.subarray(srcStart, srcStart + rw * 4), dstStart);
  }
  return out;
}

function buildAdaptiveThresholdRgba(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  radius = 12,
  bias = 8
): Uint8ClampedArray {
  const pixelCount = width * height;
  const luma = new Uint8Array(pixelCount);
  const stride = width + 1;
  const integral = new Uint32Array(stride * (height + 1));

  for (let y = 0; y < height; y += 1) {
    let rowSum = 0;
    const prevRowOff = y * stride;
    const curRowOff = (y + 1) * stride;
    for (let x = 0; x < width; x += 1) {
      const p = (y * width + x) * 4;
      const g = Math.round(rgba[p] * 0.32 + rgba[p + 1] * 0.52 + rgba[p + 2] * 0.16);
      luma[y * width + x] = g;
      rowSum += g;
      integral[curRowOff + x + 1] = integral[prevRowOff + x + 1] + rowSum;
    }
  }

  const out = new Uint8ClampedArray(rgba.length);
  for (let y = 0; y < height; y += 1) {
    const y0 = Math.max(0, y - radius);
    const y1 = Math.min(height - 1, y + radius);
    const topOff = y0 * stride;
    const botOff = (y1 + 1) * stride;
    for (let x = 0; x < width; x += 1) {
      const x0 = Math.max(0, x - radius);
      const x1 = Math.min(width - 1, x + radius);
      const area = (x1 - x0 + 1) * (y1 - y0 + 1);
      const sum =
        integral[botOff + x1 + 1] -
        integral[topOff + x1 + 1] -
        integral[botOff + x0] +
        integral[topOff + x0];
      const localMean = sum / area;
      const idx = y * width + x;
      const val = luma[idx] < localMean - bias ? 0 : 255;
      const p = idx * 4;
      out[p] = val;
      out[p + 1] = val;
      out[p + 2] = val;
      out[p + 3] = 255;
    }
  }
  return out;
}

function scanSingleBufferPasses(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  offsetX: number,
  offsetY: number,
  seen: Set<string>,
  results: DecodedQrBox[],
  quickScan = false
): void {
  const record = (found: ReturnType<typeof jsQR>): DecodedQrBox | null => {
    if (!found || !found.data || !found.data.trim()) return null;
    const clean = found.data.trim();
    const box: DecodedQrBox = {
      data: clean,
      location: {
        topLeft: {
          x: offsetX + found.location.topLeftCorner.x,
          y: offsetY + found.location.topLeftCorner.y,
        },
        bottomRight: {
          x: offsetX + found.location.bottomRightCorner.x,
          y: offsetY + found.location.bottomRightCorner.y,
        },
      },
    };
    if (!seen.has(clean)) {
      seen.add(clean);
      results.push(box);
    }
    return box;
  };

  const tryMaskPass = (buf: Uint8ClampedArray) => {
    const first = record(jsQR(buf, width, height, { inversionAttempts: 'attemptBoth' }));
    if (first) {
      const localLoc: DecodedQrBox['location'] = {
        topLeft: { x: first.location.topLeft.x - offsetX, y: first.location.topLeft.y - offsetY },
        bottomRight: {
          x: first.location.bottomRight.x - offsetX,
          y: first.location.bottomRight.y - offsetY,
        },
      };
      const masked = maskBoxWhiteInRgba(buf, width, height, localLoc, 12);
      const second = record(jsQR(masked, width, height, { inversionAttempts: 'attemptBoth' }));
      if (second) {
        const localLoc2: DecodedQrBox['location'] = {
          topLeft: {
            x: second.location.topLeft.x - offsetX,
            y: second.location.topLeft.y - offsetY,
          },
          bottomRight: {
            x: second.location.bottomRight.x - offsetX,
            y: second.location.bottomRight.y - offsetY,
          },
        };
        const masked2 = maskBoxWhiteInRgba(masked, width, height, localLoc2, 12);
        record(jsQR(masked2, width, height, { inversionAttempts: 'attemptBoth' }));
      }
    }
  };

  tryMaskPass(rgba);
  if (results.length >= 2) return;

  const stretched = buildContrastEnhancedRgba(rgba, width, height, null);
  tryMaskPass(stretched);
  if (results.length >= 2) return;

  if (!quickScan) {
    for (const offset of [0, -18, 18]) {
      const bin = buildContrastEnhancedRgba(rgba, width, height, offset);
      tryMaskPass(bin);
      if (results.length >= 2) return;
    }
  }

  // Local adaptive threshold handles strong shadows / dark desk borders where global Otsu fails
  const adaptive = buildAdaptiveThresholdRgba(rgba, width, height, 14, 7);
  tryMaskPass(adaptive);
}

/**
 * Pure, unit-testable multi-pass QR scanner over raw RGBA pixel buffers.
 * Combines raw RGB, contrast-stretched grayscale, Otsu-binarized passes, and
 * overlapping sub-region crops so both dual QRs (Karne QR + DAK2 QR) decode cleanly
 * even when coexisting in one image on pink/magenta OMR sheets or dimly lit phone photos.
 */
export function scanQrCodesFromRgbaBuffer(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  scanOptions?: {
    includeSubRegions?: boolean;
    quickScan?: boolean;
    deadlineMs?: number;
  }
): DecodedQrBox[] {
  if (width < 12 || height < 12 || rgba.length < width * height * 4) return [];

  const includeSubRegions = scanOptions?.includeSubRegions ?? true;
  const quickScan = scanOptions?.quickScan ?? false;
  const deadlineMs = scanOptions?.deadlineMs ?? Number.POSITIVE_INFINITY;
  const isExpired = () =>
    Number.isFinite(deadlineMs) && typeof performance !== 'undefined' && performance.now() > deadlineMs;

  const results: DecodedQrBox[] = [];
  const seen = new Set<string>();

  scanSingleBufferPasses(rgba, width, height, 0, 0, seen, results, quickScan);
  if (results.length >= 2 || !includeSubRegions || isExpired()) return results;

  // Sub-region slices isolate dual QRs whose co-located finder patterns can confuse full-frame jsQR
  if (width >= 160 && height >= 160) {
    const subRegions: Array<[number, number, number, number]> = [
      // Tight top / middle / bottom vertical bands (isolates closely stacked vertical QRs)
      [0, 0, width, Math.ceil(height * 0.44)],
      [0, Math.floor(height * 0.32), width, Math.ceil(height * 0.56)],
      [0, Math.floor(height * 0.56), width, height - Math.floor(height * 0.56)],
      // Overlapping halves & corners
      [0, 0, width, Math.ceil(height * 0.56)],
      [0, Math.floor(height * 0.42), width, height - Math.floor(height * 0.42)],
      [0, 0, Math.ceil(width * 0.56), height],
      [Math.floor(width * 0.42), 0, width - Math.floor(width * 0.42), height],
      [0, 0, Math.ceil(width * 0.55), Math.ceil(height * 0.5)],
      [0, Math.floor(height * 0.38), Math.ceil(width * 0.55), Math.ceil(height * 0.55)],
    ];
    for (const [rx, ry, rw, rh] of subRegions) {
      if (results.length >= 2 || isExpired()) break;
      const clampedW = Math.min(rw, width - rx);
      const clampedH = Math.min(rh, height - ry);
      if (clampedW < 48 || clampedH < 48) continue;
      const cropped = cropRgbaRegion(rgba, width, rx, ry, clampedW, clampedH);
      scanSingleBufferPasses(cropped, clampedW, clampedH, rx, ry, seen, results, quickScan);
    }
  }

  return results;
}

function readQrFromCanvasRegion(
  sourceCanvas: HTMLCanvasElement,
  sourceCtx: CanvasRenderingContext2D,
  rx: number,
  ry: number,
  rw: number,
  rh: number,
  upscaleFactor = 1,
  scanOptions?: {
    includeSubRegions?: boolean;
    quickScan?: boolean;
    deadlineMs?: number;
  }
): DecodedQrBox[] {
  const x = Math.max(0, Math.floor(rx));
  const y = Math.max(0, Math.floor(ry));
  const w = Math.min(sourceCanvas.width - x, Math.max(1, Math.floor(rw)));
  const h = Math.min(sourceCanvas.height - y, Math.max(1, Math.floor(rh)));
  if (w < 16 || h < 16) return [];

  let buf: Uint8ClampedArray;
  let outW = w;
  let outH = h;

  if (upscaleFactor > 1) {
    outW = Math.round(w * upscaleFactor);
    outH = Math.round(h * upscaleFactor);
    const zoomCanvas = document.createElement('canvas');
    zoomCanvas.width = outW;
    zoomCanvas.height = outH;
    const zctx = zoomCanvas.getContext('2d', { willReadFrequently: true });
    if (!zctx) return [];
    zctx.imageSmoothingEnabled = false;
    zctx.fillStyle = '#ffffff';
    zctx.fillRect(0, 0, outW, outH);
    zctx.drawImage(sourceCanvas, x, y, w, h, 0, 0, outW, outH);
    buf = zctx.getImageData(0, 0, outW, outH).data;
  } else {
    buf = sourceCtx.getImageData(x, y, w, h).data;
  }

  return scanQrCodesFromRgbaBuffer(buf, outW, outH, scanOptions).map((item) => ({
    data: item.data,
    location: {
      topLeft: {
        x: x + item.location.topLeft.x / upscaleFactor,
        y: y + item.location.topLeft.y / upscaleFactor,
      },
      bottomRight: {
        x: x + item.location.bottomRight.x / upscaleFactor,
        y: y + item.location.bottomRight.y / upscaleFactor,
      },
    },
  }));
}

async function tryNativeBarcodeDetector(source: CanvasImageSource): Promise<string[]> {
  try {
    const DetectorCtor = (
      globalThis as unknown as {
        BarcodeDetector?: new (opts?: { formats?: string[] }) => {
          detect: (src: CanvasImageSource) => Promise<Array<{ rawValue?: string }>>;
        };
      }
    ).BarcodeDetector;
    if (!DetectorCtor) return [];
    const detector = new DetectorCtor({ formats: ['qr_code'] });
    const detected = await detector.detect(source);
    return detected
      .map((item) => (item.rawValue || '').trim())
      .filter(Boolean);
  } catch {
    return [];
  }
}

async function decodeDrawableSourceFromFile(file: File): Promise<{
  source: CanvasImageSource;
  width: number;
  height: number;
  cleanup: () => void;
} | null> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file);
      if (bitmap.width > 0 && bitmap.height > 0) {
        return {
          source: bitmap,
          width: bitmap.width,
          height: bitmap.height,
          cleanup: () => bitmap.close?.(),
        };
      }
      bitmap.close?.();
    } catch {
      // Fall back to HTMLImageElement
    }
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Görsel okunamadı'));
      el.src = objectUrl;
    });
    const natW = img.naturalWidth || img.width;
    const natH = img.naturalHeight || img.height;
    if (!natW || !natH) {
      URL.revokeObjectURL(objectUrl);
      return null;
    }
    return {
      source: img,
      width: natW,
      height: natH,
      cleanup: () => URL.revokeObjectURL(objectUrl),
    };
  } catch {
    URL.revokeObjectURL(objectUrl);
    return null;
  }
}

/**
 * Decodes BOTH optical sheet QR codes locally on the client via `BarcodeDetector` + multi-pass `jsQR`:
 * 1) Student Digital Karne / Identity QR (`?tab=reports&stu=...`)
 * 2) Encrypted Teacher Analysis QR (`DAK2....`)
 */
export async function extractBothQrCodesFromImageFile(
  file: File,
  options?: {
    preferredInstitutionCode8?: string;
    candidateInstCodes?: string[];
    quickScan?: boolean;
    maxDurationMs?: number;
  }
): Promise<DualQrScanResult> {
  if (
    typeof document === 'undefined' ||
    typeof URL === 'undefined' ||
    typeof URL.createObjectURL !== 'function'
  ) {
    return { allDecodedStrings: [] };
  }

  const mime = (file.type || '').toLowerCase();
  const lowerName = file.name.toLowerCase();
  if (
    mime === 'application/pdf' ||
    lowerName.endsWith('.pdf') ||
    lowerName.endsWith('.xlsx') ||
    lowerName.endsWith('.xls') ||
    lowerName.endsWith('.csv')
  ) {
    return { allDecodedStrings: [] };
  }

  const loaded = await decodeDrawableSourceFromFile(file);
  if (!loaded) return { allDecodedStrings: [] };

  try {
    const quickScan = Boolean(options?.quickScan);
    const maxSide = quickScan ? 1280 : 1600;
    const scale =
      Math.max(loaded.width, loaded.height) > maxSide
        ? maxSide / Math.max(loaded.width, loaded.height)
        : 1;
    const w = Math.max(1, Math.round(loaded.width * scale));
    const h = Math.max(1, Math.round(loaded.height * scale));

    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return { allDecodedStrings: [] };

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(loaded.source, 0, 0, w, h);

    const nowMs = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
    const budgetMs = options?.maxDurationMs ?? (quickScan ? 450 : 2200);
    const deadlineMs = nowMs() + budgetMs;

    const seen = new Set<string>();
    const collectIfUnique = (val?: string | null) => {
      const trimmed = (val || '').trim();
      if (trimmed) seen.add(trimmed);
    };

    // 1. Hardware/Native BarcodeDetector pass (if browser supports it)
    const nativeHits = await tryNativeBarcodeDetector(canvas);
    nativeHits.forEach(collectIfUnique);

    // 2. Full-frame multi-pass jsQR (raw + contrast-stretch + adaptive + optional sub-bands)
    if (seen.size < 2 && nowMs() < deadlineMs) {
      readQrFromCanvasRegion(canvas, ctx, 0, 0, w, h, 1, {
        includeSubRegions: !quickScan,
        quickScan,
        deadlineMs,
      }).forEach((hit) => collectIfUnique(hit.data));
    }

    // 3. Focused & upscaled optical-sheet regions (skip exhaustive tiling in quickScan mode)
    if (!quickScan && seen.size < 2 && nowMs() < deadlineMs) {
      const regions: Array<[number, number, number, number, number]> = [
        [0, 0, w * 0.4, h * 0.36, w < 1200 ? 1.6 : 1],
        [0, 0, w * 0.28, h * 0.22, w < 1400 ? 1.6 : 1.25],
        [0, h * 0.1, w * 0.28, h * 0.24, w < 1400 ? 1.6 : 1.25],
        [w * 0.5, 0, w * 0.5, h * 0.42, 1],
        [0, h * 0.5, w * 0.5, h * 0.5, 1],
        [w * 0.5, h * 0.5, w * 0.5, h * 0.5, 1],
      ];
      for (const [rx, ry, rw, rh, zoom] of regions) {
        if (seen.size >= 2 || nowMs() >= deadlineMs) break;
        readQrFromCanvasRegion(canvas, ctx, rx, ry, rw, rh, zoom, {
          includeSubRegions: false,
          quickScan: true,
          deadlineMs,
        }).forEach((hit) => collectIfUnique(hit.data));
      }
    }

    // 4. Overlapping 3x3 grid tiles for cropped/skewed phone photos where QRs are anywhere in frame
    if (!quickScan && seen.size < 2 && nowMs() < deadlineMs) {
      const tileW = w * 0.45;
      const tileH = h * 0.45;
      const steps = [0, 0.275, 0.55];
      for (const sx of steps) {
        for (const sy of steps) {
          if (seen.size >= 2 || nowMs() >= deadlineMs) break;
          const zoom = tileW < 600 ? 1.5 : 1;
          readQrFromCanvasRegion(canvas, ctx, w * sx, h * sy, tileW, tileH, zoom, {
            includeSubRegions: false,
            quickScan: true,
            deadlineMs,
          }).forEach((hit) => collectIfUnique(hit.data));
        }
      }
    }

    // 5. Rotated passes (90°, 180°, 270°) if phone photo was taken sideways/upside-down
    if (!quickScan && seen.size < 2 && nowMs() < deadlineMs) {
      for (const deg of [90, 180, 270]) {
        if (seen.size >= 2 || nowMs() >= deadlineMs) break;
        const rotCanvas = document.createElement('canvas');
        const swap = deg === 90 || deg === 270;
        rotCanvas.width = swap ? h : w;
        rotCanvas.height = swap ? w : h;
        const rctx = rotCanvas.getContext('2d', { willReadFrequently: true });
        if (!rctx) continue;
        rctx.fillStyle = '#ffffff';
        rctx.fillRect(0, 0, rotCanvas.width, rotCanvas.height);
        rctx.translate(rotCanvas.width / 2, rotCanvas.height / 2);
        rctx.rotate((deg * Math.PI) / 180);
        rctx.drawImage(canvas, -w / 2, -h / 2);
        readQrFromCanvasRegion(
          rotCanvas,
          rctx,
          0,
          0,
          rotCanvas.width * 0.45,
          rotCanvas.height * 0.42,
          1.25,
          {
            includeSubRegions: false,
            quickScan: true,
            deadlineMs,
          }
        ).forEach((hit) => collectIfUnique(hit.data));
      }
    }

    const allDecodedStrings = Array.from(seen);
    const analysisQrToken = allDecodedStrings
      .map((s) => extractTeacherAnalysisQrTokenFromText(s))
      .find((t): t is string => Boolean(t));

    const karneQrUrl = allDecodedStrings.find(
      (s) =>
        !s.startsWith(DAK2_PREFIX) &&
        (s.includes('tab=reports') || s.includes('stu=') || s.startsWith('http'))
    );

    const decodedAnalysis = analysisQrToken
      ? decodeTeacherAnalysisQrToken(
          analysisQrToken,
          options?.preferredInstitutionCode8,
          options?.candidateInstCodes
        )
      : undefined;

    return {
      karneQrUrl,
      analysisQrToken,
      decodedAnalysis,
      allDecodedStrings,
    };
  } catch {
    return { allDecodedStrings: [] };
  } finally {
    loaded.cleanup();
  }
}
