import { BookletCode } from '../types/academy';

const VALID_BOOKLET_CODES: ReadonlySet<string> = new Set(['A', 'B', 'C', 'D']);

export interface SafeOmrParseResult {
  ok: boolean;
  status: number;
  answersString: string;
  detectedCount: number;
  rawKeyText?: string;
  formattedKeyText?: string;
  bookletCode?: BookletCode;
  bookletKeys: Partial<Record<BookletCode, string>>;
  detectedSubject?: string;
  detectedStudentNumber?: string;
  detectedQrUrl?: string;
  detectedAnalysisQr?: string;
  notes?: string;
  error?: string;
}

export function inferImageMimeType(file: { type?: string; name?: string }): string {
  const rawType = (file.type || '').trim().toLowerCase();
  if (rawType && rawType !== 'application/octet-stream') {
    return rawType;
  }
  const name = (file.name || '').trim().toLowerCase();
  if (name.endsWith('.png')) return 'image/png';
  if (name.endsWith('.webp')) return 'image/webp';
  if (name.endsWith('.gif')) return 'image/gif';
  if (name.endsWith('.heic')) return 'image/heic';
  if (name.endsWith('.heif')) return 'image/heif';
  if (name.endsWith('.pdf')) return 'application/pdf';
  if (name.endsWith('.jpg') || name.endsWith('.jpeg')) return 'image/jpeg';
  return 'image/jpeg';
}

export function computeTargetDimensions(
  width: number,
  height: number,
  maxSide = 1600
): { width: number; height: number } {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    return { width: maxSide, height: maxSide };
  }
  const longest = Math.max(width, height);
  if (longest <= maxSide) {
    return { width: Math.round(width), height: Math.round(height) };
  }
  const scale = maxSide / longest;
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

export function normalizeBookletCodeCandidate(raw?: string | null): BookletCode | undefined {
  if (!raw) return undefined;
  const cleaned = raw.trim().toUpperCase().replace(/[^A-D]/g, '');
  if (cleaned.length === 1 && VALID_BOOKLET_CODES.has(cleaned)) {
    return cleaned as BookletCode;
  }
  return undefined;
}

/**
 * Resolves which booklet column (A/B/C/D) an uploaded answer key belongs to.
 * When the user explicitly initiates an upload from a specific booklet card (e.g. A),
 * that target MUST never be overwritten by an ambiguous model guess.
 */
export function resolveTargetKeyBooklet(params: {
  explicitBookletCode?: BookletCode;
  detectedBookletCode?: string | null;
  activeBookletCode: BookletCode;
}): BookletCode {
  if (params.explicitBookletCode && VALID_BOOKLET_CODES.has(params.explicitBookletCode)) {
    return params.explicitBookletCode;
  }
  const detected = normalizeBookletCodeCandidate(params.detectedBookletCode);
  if (detected) {
    return detected;
  }
  return params.activeBookletCode;
}

function mapAnswerToken(ch: string, allowed: ReadonlySet<string>): string | null {
  if (allowed.has(ch)) return ch;
  if (ch === '-' || ch === '*' || ch === '?' || ch === '_' || ch === 'X' || ch === 'E') {
    return '-';
  }
  return null;
}

/**
 * Cleans Gemini/OCR answer outputs that may include numbering ("1-A 2.B 3: -", "1 A"),
 * Turkish header prose ("MATEMATIK CEVAP ANAHTARI"), whitespace, or multi-mark placeholders
 * into a contiguous answer string without scraping letters from prose words.
 */
export function normalizeDetectedAnswersString(
  raw: string,
  expectedCount: number,
  optionCount: 4 | 5
): string {
  const allowed =
    optionCount === 4 ? new Set(['A', 'B', 'C', 'D']) : new Set(['A', 'B', 'C', 'D', 'E']);
  const source = (raw || '').toLocaleUpperCase('tr-TR').trim();
  if (!source) return '';

  // Match numbered answer pairs like "1-A", "2.B", "3:C", "4) D", "1 A", "SORU 5: B"
  const numberedPairRegex =
    /(?:^|[\s,;|/])(?:SORU\s*)?\d{1,3}\s*(?:[.):\-–|]|\s+)\s*([A-E\-*X?_])(?=$|[\s,;|./)])/g;
  const numberedTokens: string[] = [];
  let match: RegExpExecArray | null;
  while ((match = numberedPairRegex.exec(source)) !== null) {
    const mapped = mapAnswerToken(match[1], allowed);
    if (mapped) numberedTokens.push(mapped);
  }

  // Always prefer explicit numbered tokens when at least 2 numbered items exist,
  // even if the photographed key has fewer items than expectedCount.
  if (numberedTokens.length >= 2) {
    const result = numberedTokens.join('');
    return expectedCount > 0 ? result.slice(0, expectedCount) : result;
  }

  // Remove Turkish prose/header words that contain non-answer letters (e.g. MATEMATIK, CEVAP, ANAHTARI)
  // while keeping pure answer runs ("ABCDABCD") and single-letter tokens ("a", "b", "-").
  const nonAnswerWordCheck =
    optionCount === 4 ? /^[A-E\-*?_]+$/ : /^[A-E\-*?_]+$/;
  const cleanedWords = source
    .replace(/(?:^|[\s,;|])\d{1,3}\s*[.):\-–]?\s*(?=[A-E\-*?_])/g, ' ')
    .split(/[\s,;|]+/)
    .map((token) => (token.length > 1 ? token.replace(/^[:.)\-–]+|[:.)\-–]+$/g, '') : token))
    .filter((token) => {
      if (!token) return false;
      if (token.length === 1) {
        return mapAnswerToken(token, allowed) !== null;
      }
      // Multi-char token is kept ONLY if every character is an answer/blank symbol
      return nonAnswerWordCheck.test(token);
    });

  const out: string[] = [];
  for (const word of cleanedWords) {
    for (const ch of word) {
      if (allowed.has(ch)) {
        out.push(ch);
      } else if (ch === '-' || ch === '*' || ch === '?' || ch === '_') {
        out.push('-');
      } else if (optionCount === 4 && ch === 'E') {
        out.push('-');
      }
    }
  }

  const result = out.join('');
  return expectedCount > 0 ? result.slice(0, expectedCount) : result;
}

/**
 * Formats a normalized answer key string into human-readable numbered text
 * (e.g. "1-A  2-B  3-C ..."), optionally grouped by subject sections.
 */
export function formatAnswerKeyAsReadableText(
  answersString: string,
  options?: {
    bookletCode?: BookletCode;
    subjectName?: string;
    subjectSlices?: Array<{ name: string; count: number }>;
    perLine?: number;
  }
): string {
  const clean = (answersString || '')
    .toUpperCase()
    .replace(/[^A-E\-*?_]/g, '')
    .replace(/[*?_]/g, '-');
  if (!clean) return '';

  const perLine = Math.max(4, Math.min(10, options?.perLine ?? 5));
  const lines: string[] = [];

  if (options?.bookletCode || options?.subjectName) {
    const headerParts: string[] = [];
    if (options.bookletCode) headerParts.push(`${options.bookletCode} Kitapçığı`);
    if (options.subjectName) headerParts.push(options.subjectName);
    lines.push(`[${headerParts.join(' · ')} — ${clean.length} Soru]`);
  }

  const formatChunk = (slice: string, startNumber: number): string[] => {
    const chunkLines: string[] = [];
    for (let i = 0; i < slice.length; i += perLine) {
      const rowItems: string[] = [];
      for (let j = i; j < Math.min(i + perLine, slice.length); j += 1) {
        rowItems.push(`${startNumber + j}-${slice[j]}`);
      }
      chunkLines.push(rowItems.join('  '));
    }
    return chunkLines;
  };

  if (options?.subjectSlices && options.subjectSlices.length > 0 && !options.subjectName) {
    let cursor = 0;
    for (const sec of options.subjectSlices) {
      if (cursor >= clean.length) break;
      const take = Math.min(sec.count, clean.length - cursor);
      if (take <= 0) continue;
      lines.push(`${sec.name} (${cursor + 1}-${cursor + take}):`);
      lines.push(...formatChunk(clean.slice(cursor, cursor + take), cursor + 1));
      cursor += take;
    }
    if (cursor < clean.length) {
      lines.push(`Diğer (${cursor + 1}-${clean.length}):`);
      lines.push(...formatChunk(clean.slice(cursor), cursor + 1));
    }
  } else {
    lines.push(...formatChunk(clean, 1));
  }

  return lines.join('\n');
}

/**
 * Parses an edited photo-to-text transcription back into a contiguous answer key string.
 */
export function parseFormattedAnswerKeyText(
  text: string,
  expectedCount: number,
  optionCount: 4 | 5
): string {
  const withoutBracketHeaders = (text || '')
    .split(/\r?\n/)
    .map((line) => line.replace(/^\[.*\]$/, '').replace(/^[^:\n]+:\s*$/, ''))
    .join('\n');
  return normalizeDetectedAnswersString(withoutBracketHeaders, expectedCount, optionCount);
}

export function safeParseOmrApiResponse(status: number, rawText: string): SafeOmrParseResult {
  const trimmed = (rawText || '').trim();
  if (!trimmed) {
    return {
      ok: false,
      status,
      answersString: '',
      detectedCount: 0,
      bookletKeys: {},
      error:
        status === 413
          ? 'Görsel boyutu sunucu sınırını aştı (413). Lütfen daha küçük veya kırpılmış görsel yükleyin.'
          : `Sunucudan boş yanıt alındı (HTTP ${status}).`,
    };
  }

  let parsed: Record<string, unknown> | null = null;
  try {
    parsed = JSON.parse(trimmed) as Record<string, unknown>;
  } catch {
    const lower = trimmed.toLowerCase();
    let errorMsg = `Sunucu geçerli JSON döndürmedi (HTTP ${status}).`;
    if (status === 413 || lower.includes('entity too large') || lower.includes('413')) {
      errorMsg = 'Yüklenen fotoğraf çok büyük (HTTP 413). Görsel otomatik küçültülerek yeniden denenmelidir.';
    } else if (status === 502 || status === 504 || lower.includes('gateway') || lower.includes('timeout')) {
      errorMsg = `Optik analiz sunucusu zaman aşımına uğradı (HTTP ${status}). Lütfen görseli kırpıp tekrar deneyin.`;
    }
    return {
      ok: false,
      status,
      answersString: '',
      detectedCount: 0,
      bookletKeys: {},
      error: errorMsg,
    };
  }

  if (status < 200 || status >= 300 || typeof parsed.error === 'string') {
    return {
      ok: false,
      status,
      answersString: '',
      detectedCount: 0,
      bookletKeys: {},
      error:
        typeof parsed.error === 'string' && parsed.error.trim()
          ? parsed.error
          : `Optik okuma hatası (HTTP ${status}).`,
    };
  }

  const rawBookletKeys = parsed.bookletKeys as Record<string, unknown> | undefined;
  const bookletKeys: Partial<Record<BookletCode, string>> = {};
  if (rawBookletKeys && typeof rawBookletKeys === 'object') {
    (['A', 'B', 'C', 'D'] as BookletCode[]).forEach((code) => {
      const val = rawBookletKeys[code];
      if (typeof val === 'string' && val.trim()) {
        bookletKeys[code] = val;
      }
    });
  }

  const answersString = typeof parsed.answersString === 'string' ? parsed.answersString : '';
  const detectedCount =
    typeof parsed.detectedCount === 'number' && Number.isFinite(parsed.detectedCount)
      ? parsed.detectedCount
      : answersString.length;

  const rawKeyText =
    typeof parsed.rawKeyText === 'string' && parsed.rawKeyText.trim()
      ? parsed.rawKeyText.trim()
      : undefined;
  const formattedKeyText =
    typeof parsed.formattedKeyText === 'string' && parsed.formattedKeyText.trim()
      ? parsed.formattedKeyText.trim()
      : undefined;

  const rawStudentNo =
    typeof parsed.detectedStudentNumber === 'string'
      ? parsed.detectedStudentNumber.replace(/\D/g, '').slice(0, 8)
      : '';

  return {
    ok: true,
    status,
    answersString,
    detectedCount,
    rawKeyText,
    formattedKeyText,
    bookletCode: normalizeBookletCodeCandidate(
      typeof parsed.bookletCode === 'string' ? parsed.bookletCode : undefined
    ),
    bookletKeys,
    detectedSubject:
      typeof parsed.detectedSubject === 'string' && parsed.detectedSubject.trim()
        ? parsed.detectedSubject.trim()
        : undefined,
    detectedStudentNumber: rawStudentNo.length >= 4 ? rawStudentNo : undefined,
    detectedQrUrl:
      typeof parsed.detectedQrUrl === 'string' && parsed.detectedQrUrl.trim()
        ? parsed.detectedQrUrl.trim()
        : undefined,
    detectedAnalysisQr:
      typeof parsed.detectedAnalysisQr === 'string' && parsed.detectedAnalysisQr.trim()
        ? parsed.detectedAnalysisQr.trim()
        : undefined,
    notes: typeof parsed.notes === 'string' ? parsed.notes : undefined,
  };
}

function readFileAsDataUrl(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Dosya okunamadı.'));
    reader.readAsDataURL(file);
  });
}

function loadImageFromBlobUrl(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Görsel çözümlenemedi.'));
    img.src = url;
  });
}

export async function prepareImageForOmrUpload(
  file: File,
  maxSide = 1600,
  quality = 0.86
): Promise<{
  base64: string;
  mimeType: string;
  width?: number;
  height?: number;
  compressed: boolean;
}> {
  const mimeType = inferImageMimeType(file);
  if (mimeType === 'application/pdf' || !mimeType.startsWith('image/')) {
    const dataUrl = await readFileAsDataUrl(file);
    return {
      base64: dataUrl.split(',')[1] || '',
      mimeType,
      compressed: false,
    };
  }

  if (typeof document !== 'undefined' && typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
    const objectUrl = URL.createObjectURL(file);
    try {
      const img = await loadImageFromBlobUrl(objectUrl);
      const naturalW = img.naturalWidth || img.width;
      const naturalH = img.naturalHeight || img.height;
      const target = computeTargetDimensions(naturalW, naturalH, maxSide);
      const canvas = document.createElement('canvas');
      canvas.width = target.width;
      canvas.height = target.height;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        // Fill white paper background in case user uploads a transparent PNG screenshot
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, target.width, target.height);
        ctx.drawImage(img, 0, 0, target.width, target.height);
        const jpegDataUrl = canvas.toDataURL('image/jpeg', quality);
        const base64 = jpegDataUrl.split(',')[1] || '';
        if (base64.length > 0) {
          return {
            base64,
            mimeType: 'image/jpeg',
            width: target.width,
            height: target.height,
            compressed: true,
          };
        }
      }
    } catch {
      // Fall back to direct file read (e.g., if browser cannot decode HEIC on canvas)
    } finally {
      URL.revokeObjectURL(objectUrl);
    }
  }

  const fallbackDataUrl = await readFileAsDataUrl(file);
  return {
    base64: fallbackDataUrl.split(',')[1] || '',
    mimeType,
    compressed: false,
  };
}
