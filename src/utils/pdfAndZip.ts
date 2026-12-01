import JSZip from 'jszip';
import QRCode from 'qrcode';
import { PDFDocument, StandardFonts, degrees, rgb } from 'pdf-lib';
import { getGradeProfile } from '../data/curriculum';
import { getLogoPreset } from '../data/logos';
import { ACADEMY_THEMES } from '../data/themes';
import {
  BookletCode,
  CoverConfig,
  CoverLayoutStyleId,
  ExamAnalysisResult,
  ExamQuestion,
  ExamSourceMode,
  GradeLevelId,
  GradeProfile,
  Institution,
  LogoPreset,
  OpenEndedPaperAnalysis,
  OpenEndedQuestion,
  PdfUploadStripOptions,
  QuestionVisualSpec,
  StudentRecord,
  SubjectSpec,
  WeeklyComparisonRow,
} from '../types/academy';
import { buildStudentDigitalKarneUrl } from './digitalKarneQr';
import { encodeTeacherAnalysisQrToken } from './qrKeyIntegration';
import { InstitutionRankingsReport } from './institutionRankings';
import { resolveOpticalSheetLayoutConfig } from './singleSubjectKarne';
import {
  BOOKLET_CODES,
  buildAllBookletsAnswerKeyCsv,
  buildBookletPdfFilename,
  buildBookletVariantQuestions,
  buildOpticalPdfFilename,
  extractGradeLabelFromCover,
  normalizeBookletNumber,
  resolveCoverColorPalette,
  resolveCoverLayoutStyle,
} from './bookletDistribution';
import { computeKeptUploadedPdfIndices } from './examPdfParser';
import {
  canvasToBlobSafe,
  dataUrlToUint8Array,
  normalizeTurkishSlug,
  triggerDownload,
  triggerStaggeredDownloads,
  yieldToMainThread,
} from './downloadHelpers';
import {
  CohortRankedStudentRow,
  PublisherCohortConfig,
  PublisherCohortSummary,
} from './cohortPublisherBatch';
import { buildWeeklyComparisonWorkbookBlob, defaultClassroomForGrade } from './excelExport';
import {
  buildParentInformationReportData,
  ParentReportData,
} from './parentReportPdf';
import { buildSyntheticAnalysisFromPersistedRecord } from './analysisArchive';
import {
  ClassroomScoreSummary,
  InstitutionRosterStudent,
  InstitutionScoreAnalyticsSummary,
} from './institutionScoreAnalytics';
import {
  buildWatermarkDisplayText,
  computeCenteredRotatedPosition,
  computeWatermarkPlacements,
  drawCanvasWatermark,
  resolvePdfWatermarkConfig,
} from './pdfWatermark';
import {
  drawInlineProgressBar,
  drawKarneSuccessBanner,
  drawStarRatingRow,
  drawTierPillBadge,
} from './karnePdfVisuals';
import {
  resolveSubjectProgressVisual,
  resolveTopicProgressVisual,
} from './karneVisualMetrics';
import { buildBatchSourcesSummaryCsv, MultiSourceBreakdown } from './multiPublisherBatch';
import { NextStudySessionSummary } from './weeklyAnalysis';

export { triggerDownload, triggerStaggeredDownloads };

const A4_W = 1240;
const A4_H = 1754;

function toAsciiSafe(text: string): string {
  return text
    .replace(/ğ/g, 'g')
    .replace(/Ğ/g, 'G')
    .replace(/ü/g, 'u')
    .replace(/Ü/g, 'U')
    .replace(/ş/g, 's')
    .replace(/Ş/g, 'S')
    .replace(/ı/g, 'i')
    .replace(/İ/g, 'I')
    .replace(/ö/g, 'o')
    .replace(/Ö/g, 'O')
    .replace(/ç/g, 'c')
    .replace(/Ç/g, 'C')
    .replace(/[^\x20-\x7E]/g, ' ');
}

function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    const test = current ? `${current} ${word}` : word;
    if (ctx.measureText(test).width > maxWidth && current) {
      lines.push(current);
      current = word;
    } else {
      current = test;
    }
  }
  if (current) lines.push(current);
  return lines;
}

function drawFittedSingleLineText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  maxWidth: number,
  weight: string,
  family: string,
  startSizePx: number,
  minSizePx = 10
): void {
  let size = startSizePx;
  ctx.font = `${weight} ${size}px ${family}`;
  while (size > minSizePx && ctx.measureText(text).width > maxWidth) {
    size -= 0.5;
    ctx.font = `${weight} ${size}px ${family}`;
  }
  ctx.fillText(text, x, y, maxWidth);
}

function drawAcademyCrestCanvas(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  r: number,
  preset: LogoPreset
) {
  ctx.save();
  ctx.translate(cx, cy);

  // 3D Extruded Back Plates
  for (let i = 3; i >= 1; i--) {
    ctx.fillStyle = i === 3 ? 'rgba(2,6,23,0.45)' : preset.secondaryColor;
    ctx.beginPath();
    ctx.roundRect(-r + i * 2.5, -r + i * 3, r * 2, r * 2, r * 0.36);
    ctx.fill();
  }

  // Front Beveled Crest Tile
  const grad = ctx.createLinearGradient(-r, -r, r, r);
  grad.addColorStop(0, preset.primaryColor);
  grad.addColorStop(1, preset.secondaryColor);
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.roundRect(-r, -r, r * 2, r * 2, r * 0.36);
  ctx.fill();

  ctx.strokeStyle = preset.goldColor;
  ctx.lineWidth = Math.max(2, r * 0.08);
  ctx.stroke();

  // Inner Shield Outline
  const sr = r * 0.68;
  ctx.fillStyle = 'rgba(255,255,255,0.16)';
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = Math.max(1.8, r * 0.06);
  ctx.beginPath();
  ctx.moveTo(0, -sr);
  ctx.lineTo(sr * 0.85, -sr * 0.55);
  ctx.lineTo(sr * 0.85, sr * 0.15);
  ctx.quadraticCurveTo(sr * 0.72, sr * 0.78, 0, sr);
  ctx.quadraticCurveTo(-sr * 0.72, sr * 0.78, -sr * 0.85, sr * 0.15);
  ctx.lineTo(-sr * 0.85, -sr * 0.55);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Open Book
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.moveTo(0, -sr * 0.12);
  ctx.lineTo(-sr * 0.55, -sr * 0.32);
  ctx.lineTo(-sr * 0.55, sr * 0.32);
  ctx.lineTo(0, sr * 0.52);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = '#dbeafe';
  ctx.beginPath();
  ctx.moveTo(0, -sr * 0.12);
  ctx.lineTo(sr * 0.55, -sr * 0.32);
  ctx.lineTo(sr * 0.55, sr * 0.32);
  ctx.lineTo(0, sr * 0.52);
  ctx.closePath();
  ctx.fill();

  // Gold Apex Star
  ctx.fillStyle = preset.goldColor;
  ctx.beginPath();
  ctx.arc(0, -sr * 0.5, sr * 0.16, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

function draw3DFurkanSignature(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  primaryColor = '#0f2747',
  goldColor = '#f59e0b',
  scale = 0.56
) {
  const drawStrokes = (
    ox: number,
    oy: number,
    strokeStyle: string | CanvasGradient,
    width: number
  ) => {
    ctx.save();
    ctx.translate(x + ox * scale, y + oy * scale);
    ctx.scale(0.92 * scale, 0.92 * scale);
    ctx.strokeStyle = strokeStyle;
    ctx.lineWidth = width;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    // Calligraphic Capital F
    ctx.beginPath();
    ctx.moveTo(18, 32);
    ctx.bezierCurveTo(30, 8, 70, 4, 96, 14);
    ctx.bezierCurveTo(82, 14, 56, 17, 46, 22);
    ctx.bezierCurveTo(39, 42, 34, 62, 23, 82);
    ctx.bezierCurveTo(18, 89, 10, 86, 15, 76);
    ctx.stroke();

    // Sweeping cursive -urkan with flourish tail
    ctx.beginPath();
    ctx.moveTo(22, 48);
    ctx.bezierCurveTo(40, 42, 56, 41, 66, 44);
    ctx.bezierCurveTo(70, 57, 79, 58, 86, 43);
    ctx.bezierCurveTo(88, 55, 95, 57, 102, 45);
    ctx.bezierCurveTo(107, 37, 114, 40, 113, 50);
    ctx.bezierCurveTo(117, 44, 127, 22, 134, 11);
    ctx.bezierCurveTo(138, 5, 131, 44, 127, 58);
    ctx.bezierCurveTo(133, 44, 145, 36, 149, 42);
    ctx.bezierCurveTo(145, 48, 136, 52, 148, 56);
    ctx.bezierCurveTo(158, 58, 169, 40, 178, 44);
    ctx.bezierCurveTo(182, 47, 174, 58, 166, 56);
    ctx.bezierCurveTo(162, 53, 170, 42, 179, 45);
    ctx.bezierCurveTo(181, 53, 185, 57, 193, 45);
    ctx.bezierCurveTo(197, 41, 202, 45, 200, 54);
    ctx.bezierCurveTo(206, 42, 214, 41, 217, 51);
    ctx.bezierCurveTo(221, 57, 238, 46, 260, 40);
    ctx.stroke();

    // Underline flourish
    ctx.lineWidth = Math.max(1.8, width * 0.58);
    ctx.beginPath();
    ctx.moveTo(18, 89);
    ctx.bezierCurveTo(78, 68, 182, 65, 256, 76);
    ctx.bezierCurveTo(222, 81, 148, 86, 94, 94);
    ctx.stroke();
    ctx.restore();
  };

  const inkGrad = ctx.createLinearGradient(x, y, x + 240 * scale, y + 60 * scale);
  inkGrad.addColorStop(0, primaryColor);
  inkGrad.addColorStop(0.55, primaryColor === '#ffffff' ? '#e0f2fe' : '#1d4ed8');
  inkGrad.addColorStop(1, primaryColor);

  const goldGrad = ctx.createLinearGradient(x, y, x + 240 * scale, y + 60 * scale);
  goldGrad.addColorStop(0, '#d97706');
  goldGrad.addColorStop(0.5, '#fde047');
  goldGrad.addColorStop(1, goldColor);

  drawStrokes(4.0, 4.8, 'rgba(15, 23, 42, 0.14)', 6.0);
  drawStrokes(1.4, 1.6, goldGrad, 4.4);
  drawStrokes(0, 0, inkGrad, 3.6);
}

interface KarneGradeTheme {
  headerStart: string;
  headerMid: string;
  headerEnd: string;
  borderColor: string;
  accentColor: string;
  softBg: string;
  goldStripe: string;
  tierBadgeText: string;
  isLgs: boolean;
}

function resolveKarneGradeTheme(gradeId: GradeLevelId): KarneGradeTheme {
  if (gradeId === '7' || gradeId === '8') {
    return {
      headerStart: '#0f172a',
      headerMid: '#1e3a8a',
      headerEnd: '#991b1b',
      borderColor: '#991b1b',
      accentColor: '#b91c1c',
      softBg: '#fef2f2',
      goldStripe: '#f59e0b',
      tierBadgeText:
        gradeId === '8'
          ? 'LGS STANDARTLARINA UYGUN KARNE (3 YANLIŞ 1 DOĞRUYU GÖTÜRÜR)'
          : '7. SINIF LGS HAZIRLIK KARNE STANDARDI',
      isLgs: true,
    };
  }
  if (gradeId === '3' || gradeId === '4') {
    return {
      headerStart: '#0f172a',
      headerMid: '#0369a1',
      headerEnd: '#0d9488',
      borderColor: '#0284c7',
      accentColor: '#0369a1',
      softBg: '#f0f9ff',
      goldStripe: '#f59e0b',
      tierBadgeText: `${gradeId}. SINIF İLKOKUL GELİŞİM KARNESİ`,
      isLgs: false,
    };
  }
  if (gradeId === '5' || gradeId === '6') {
    return {
      headerStart: '#0f172a',
      headerMid: '#4338ca',
      headerEnd: '#0f766e',
      borderColor: '#4338ca',
      accentColor: '#4338ca',
      softBg: '#eef2ff',
      goldStripe: '#f59e0b',
      tierBadgeText: `${gradeId}. SINIF ORTAOKUL SÜREÇ KARNESİ`,
      isLgs: false,
    };
  }
  return {
    headerStart: '#0f172a',
    headerMid: '#1e3a8a',
    headerEnd: '#334155',
    borderColor: '#1e3a8a',
    accentColor: '#1d4ed8',
    softBg: '#eff6ff',
    goldStripe: '#f59e0b',
    tierBadgeText: 'LİSE / YKS AKADEMİK DEĞERLENDİRME KARNESİ',
    isLgs: false,
  };
}

function computeLgsSectionBreakdown(
  subjects: Array<{ subject: string; total: number; correct: number; wrong: number; blank: number; net: number }>
): {
  sozel: { total: number; correct: number; wrong: number; blank: number; net: number };
  sayisal: { total: number; correct: number; wrong: number; blank: number; net: number };
  hasBoth: boolean;
} {
  const sozel = { total: 0, correct: 0, wrong: 0, blank: 0, net: 0 };
  const sayisal = { total: 0, correct: 0, wrong: 0, blank: 0, net: 0 };
  subjects.forEach((s) => {
    const low = s.subject.toLocaleLowerCase('tr-TR');
    const target = /mat|fen|fiz|kim|biy/.test(low) ? sayisal : sozel;
    target.total += s.total;
    target.correct += s.correct;
    target.wrong += s.wrong;
    target.blank += s.blank;
    target.net = Number((target.net + s.net).toFixed(2));
  });
  return {
    sozel,
    sayisal,
    hasBoth: sozel.total > 0 && sayisal.total > 0,
  };
}

function formatCompactSignatureName(rawName?: string): string {
  const clean = (rawName || 'Furkan').trim();
  if (!clean) return 'Furkan';
  const firstWord = clean.split(/\s+/)[0];
  return firstWord.length > 16 ? firstWord.slice(0, 16) : firstWord;
}

function drawTop3MedalCanvas(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  r: number,
  rank: 1 | 2 | 3
) {
  const palette =
    rank === 1
      ? { rim: '#d97706', fill1: '#fef08a', fill2: '#f59e0b', text: '#78350f' }
      : rank === 2
        ? { rim: '#64748b', fill1: '#f8fafc', fill2: '#cbd5e1', text: '#1e293b' }
        : { rim: '#9a3412', fill1: '#fed7aa', fill2: '#ea580c', text: '#431407' };

  ctx.save();
  ctx.fillStyle = 'rgba(15, 23, 42, 0.25)';
  ctx.beginPath();
  ctx.arc(cx + 2, cy + 3, r, 0, Math.PI * 2);
  ctx.fill();

  const grad = ctx.createRadialGradient(cx - r * 0.3, cy - r * 0.3, r * 0.15, cx, cy, r);
  grad.addColorStop(0, palette.fill1);
  grad.addColorStop(1, palette.fill2);
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = palette.rim;
  ctx.lineWidth = Math.max(2, r * 0.16);
  ctx.stroke();

  ctx.fillStyle = palette.text;
  ctx.font = `800 ${Math.round(r * 1.05)}px "Plus Jakarta Sans", sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(String(rank), cx, cy + 1);
  ctx.restore();
}

function drawCoverLayoutGeometry(
  ctx: CanvasRenderingContext2D,
  layoutId: CoverLayoutStyleId,
  preset: LogoPreset,
  isBackCover = false
) {
  ctx.save();
  if (layoutId === 'diyagonal-serit') {
    ctx.globalAlpha = isBackCover ? 0.08 : 0.11;
    ctx.fillStyle = preset.primaryColor;
    ctx.beginPath();
    ctx.moveTo(0, 290);
    ctx.lineTo(A4_W, 110);
    ctx.lineTo(A4_W, 380);
    ctx.lineTo(0, 560);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = preset.goldColor;
    ctx.beginPath();
    ctx.moveTo(0, A4_H - 360);
    ctx.lineTo(A4_W, A4_H - 540);
    ctx.lineTo(A4_W, A4_H - 250);
    ctx.lineTo(0, A4_H - 90);
    ctx.closePath();
    ctx.fill();

    // Angled top-right corner diamond accent
    ctx.globalAlpha = 0.2;
    ctx.fillStyle = preset.goldColor;
    ctx.beginPath();
    ctx.moveTo(A4_W - 240, 0);
    ctx.lineTo(A4_W, 0);
    ctx.lineTo(A4_W, 240);
    ctx.closePath();
    ctx.fill();
  } else if (layoutId === 'geometrik-blok') {
    // Architectural left vertical spine bar + gold inner stripe + geometric blocks
    ctx.fillStyle = preset.primaryColor;
    ctx.fillRect(0, 0, 32, A4_H);
    ctx.fillStyle = preset.goldColor;
    ctx.fillRect(32, 0, 8, A4_H);

    ctx.globalAlpha = 0.1;
    ctx.fillStyle = preset.primaryColor;
    ctx.fillRect(A4_W - 220, 320, 220, 120);
    ctx.fillStyle = preset.goldColor;
    ctx.fillRect(A4_W - 300, A4_H - 360, 300, 140);
  } else if (layoutId === 'akademik-kose') {
    // 4-Corner Ceremonial Ribbon Triangles
    ctx.globalAlpha = 0.85;
    ctx.fillStyle = preset.secondaryColor;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(180, 0);
    ctx.lineTo(0, 180);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = preset.goldColor;
    ctx.beginPath();
    ctx.moveTo(A4_W, 0);
    ctx.lineTo(A4_W - 180, 0);
    ctx.lineTo(A4_W, 180);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = preset.goldColor;
    ctx.beginPath();
    ctx.moveTo(0, A4_H);
    ctx.lineTo(160, A4_H);
    ctx.lineTo(0, A4_H - 160);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = preset.secondaryColor;
    ctx.beginPath();
    ctx.moveTo(A4_W, A4_H);
    ctx.lineTo(A4_W - 160, A4_H);
    ctx.lineTo(A4_W, A4_H - 160);
    ctx.closePath();
    ctx.fill();
  } else {
    // Klasik Çerçeve subtle ribbons
    ctx.globalAlpha = 0.08;
    ctx.fillStyle = preset.primaryColor;
    ctx.beginPath();
    ctx.moveTo(0, 270);
    ctx.lineTo(A4_W, 120);
    ctx.lineTo(A4_W, 380);
    ctx.lineTo(0, 520);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = preset.goldColor;
    ctx.beginPath();
    ctx.moveTo(0, A4_H - 360);
    ctx.lineTo(A4_W, A4_H - 500);
    ctx.lineTo(A4_W, A4_H - 220);
    ctx.lineTo(0, A4_H - 120);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();

  // Outer Institutional 3D Frame
  ctx.strokeStyle = preset.secondaryColor;
  ctx.lineWidth = layoutId === 'geometrik-blok' ? 5 : 8;
  ctx.strokeRect(42, 42, A4_W - 84, A4_H - 84);
  ctx.strokeStyle = preset.goldColor;
  ctx.lineWidth = 3;
  ctx.strokeRect(56, 56, A4_W - 112, A4_H - 112);
}

async function canvasToEncodedBytes(
  canvas: HTMLCanvasElement,
  mimeType: 'image/png' | 'image/jpeg' = 'image/png',
  quality = 0.92
): Promise<Uint8Array> {
  const blob = await canvasToBlobSafe(canvas, mimeType, quality);
  return new Uint8Array(await blob.arrayBuffer());
}

export async function renderCoverCanvasPng(cover: CoverConfig): Promise<Uint8Array> {
  return renderCoverCanvasEncoded(cover, 'image/png');
}

async function renderCoverCanvasEncoded(
  cover: CoverConfig,
  mimeType: 'image/png' | 'image/jpeg'
): Promise<Uint8Array> {
  const basePreset = getLogoPreset(cover.logoStyleId);
  const palette = resolveCoverColorPalette(cover, basePreset);
  const layoutId = resolveCoverLayoutStyle(cover).id;
  const preset: LogoPreset = {
    ...basePreset,
    primaryColor: palette.primaryColor,
    secondaryColor: palette.secondaryColor,
    goldColor: palette.goldColor,
  };
  const gradeLabel = extractGradeLabelFromCover(cover);
  const bookletNum = cover.bookletNumber ? normalizeBookletNumber(cover.bookletNumber) : '';
  const canvas = document.createElement('canvas');
  canvas.width = A4_W;
  canvas.height = A4_H;
  const ctx = canvas.getContext('2d')!;

  // Colorful 3D Academic Paper Base
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, A4_W, A4_H);

  drawCoverLayoutGeometry(ctx, layoutId, preset, false);

  // Colorful Gradient Header Band
  const hGrad = ctx.createLinearGradient(56, 56, A4_W - 56, 280);
  hGrad.addColorStop(0, preset.secondaryColor);
  hGrad.addColorStop(1, preset.primaryColor);
  ctx.fillStyle = hGrad;
  ctx.fillRect(56, 56, A4_W - 112, 222);

  // Gold Accent Strip under Header
  ctx.fillStyle = preset.goldColor;
  ctx.fillRect(56, 278, A4_W - 112, 8);

  // 3D Academy Crest Logo
  drawAcademyCrestCanvas(ctx, 160, 166, 62, preset);

  // Brand & 8-digit Kurum Kodu
  ctx.textAlign = 'left';
  ctx.fillStyle = '#ffffff';
  ctx.font = '800 40px "Plus Jakarta Sans", sans-serif';
  ctx.fillText(cover.academyName.toUpperCase(), 252, 128);
  ctx.fillStyle = '#dbeafe';
  ctx.font = '600 20px "DM Sans", sans-serif';
  ctx.fillText(`${gradeLabel.toUpperCase()} · ${preset.headerSubtitle.toUpperCase()}`, 252, 168);
  ctx.fillStyle = '#fde68a';
  ctx.font = '700 19px "JetBrains Mono", monospace';
  ctx.fillText(
    `KURUM KODU: ${cover.institutionCode8 || '48291045'}${bookletNum ? ` · KİTAPÇIK NO: ${bookletNum}` : ''}`,
    252,
    208
  );

  // 3D Booklet Code Card (A, B, C, or D)
  ctx.fillStyle = 'rgba(2,6,23,0.35)';
  ctx.fillRect(A4_W - 216, 94, 126, 152);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(A4_W - 222, 86, 126, 152);
  ctx.strokeStyle = preset.goldColor;
  ctx.lineWidth = 4;
  ctx.strokeRect(A4_W - 222, 86, 126, 152);
  ctx.fillStyle = preset.secondaryColor;
  ctx.textAlign = 'center';
  ctx.font = '700 17px "DM Sans", sans-serif';
  ctx.fillText('KİTAPÇIK', A4_W - 159, 114);
  ctx.font = '800 68px "Plus Jakarta Sans", sans-serif';
  ctx.fillText(cover.bookletCode, A4_W - 159, 176);
  if (bookletNum) {
    ctx.fillStyle = preset.primaryColor;
    ctx.font = '700 15px "JetBrains Mono", monospace';
    ctx.fillText(`NO:${bookletNum}`, A4_W - 159, 218);
  }

  // Main Title Section
  ctx.textAlign = 'center';
  ctx.fillStyle = '#0f172a';
  ctx.font = '800 48px "Plus Jakarta Sans", sans-serif';
  const titleLines = wrapTextLines(ctx, cover.examTitle, A4_W - 220);
  let y = 395;
  for (const line of titleLines) {
    ctx.fillStyle = 'rgba(15,23,42,0.12)';
    ctx.fillText(line, A4_W / 2 + 3, y + 4);
    ctx.fillStyle = preset.secondaryColor;
    ctx.fillText(line, A4_W / 2, y);
    y += 60;
  }

  ctx.fillStyle = '#475569';
  ctx.font = '600 25px "DM Sans", sans-serif';
  ctx.fillText(`${gradeLabel} · ${cover.subtitle}`, A4_W / 2, y + 18);

  // Colorful 3D Exam Spec Strip
  const boxY = y + 82;
  ctx.fillStyle = 'rgba(15,23,42,0.12)';
  ctx.fillRect(108, boxY + 8, A4_W - 200, 148);
  const specGrad = ctx.createLinearGradient(100, boxY, A4_W - 100, boxY);
  specGrad.addColorStop(0, preset.secondaryColor);
  specGrad.addColorStop(1, preset.primaryColor);
  ctx.fillStyle = specGrad;
  ctx.fillRect(100, boxY, A4_W - 200, 148);

  const showSampleStamp = Boolean(cover.isSampleDemo);
  const cols = [
    { label: 'TOPLAM SORU / SINIF', val: `${cover.questionCount} Soru · ${gradeLabel}` },
    { label: 'SINAV SÜRESİ', val: `${cover.durationMinutes} Dakika` },
    { label: 'KİTAPÇIK / DURUM', val: `${cover.bookletCode}${bookletNum ? ` #${bookletNum}` : ''} · ${showSampleStamp ? 'ÖRNEK' : 'RESMİ'}` },
  ];
  cols.forEach((col, i) => {
    const cx = 100 + ((A4_W - 200) / 3) * (i + 0.5);
    if (i > 0) {
      ctx.strokeStyle = 'rgba(255,255,255,0.28)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(100 + ((A4_W - 200) / 3) * i, boxY + 24);
      ctx.lineTo(100 + ((A4_W - 200) / 3) * i, boxY + 124);
      ctx.stroke();
    }
    ctx.fillStyle = '#dbeafe';
    ctx.font = '700 17px "DM Sans", sans-serif';
    ctx.fillText(col.label, cx, boxY + 48);
    ctx.fillStyle = i === 2 ? '#fde047' : '#ffffff';
    ctx.font = '800 24px "Plus Jakarta Sans", sans-serif';
    ctx.fillText(col.val, cx, boxY + 98);
  });

  // Student Info Box
  const stuY = boxY + 186;
  ctx.fillStyle = '#ffffff';
  ctx.strokeStyle = preset.primaryColor;
  ctx.lineWidth = 2.5;
  ctx.fillRect(100, stuY, A4_W - 200, 150);
  ctx.strokeRect(100, stuY, A4_W - 200, 150);
  ctx.textAlign = 'left';
  ctx.fillStyle = '#1e293b';
  ctx.font = '600 22px "DM Sans", sans-serif';
  ctx.fillText('Öğrenci Adı Soyadı : ______________________________________________', 136, stuY + 54);
  ctx.fillText(
    `Öğrenci No : ____________________  Kitapçık : ${cover.bookletCode}${bookletNum ? ` (No: ${bookletNum})` : ''}  Sınıf : ${gradeLabel}`,
    136,
    stuY + 108
  );

  // Reminders Box
  const remY = stuY + 184;
  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(100, remY, A4_W - 200, 320);
  ctx.strokeStyle = preset.secondaryColor;
  ctx.lineWidth = 2.5;
  ctx.strokeRect(100, remY, A4_W - 200, 320);

  ctx.fillStyle = preset.secondaryColor;
  ctx.font = '800 24px "Plus Jakarta Sans", sans-serif';
  ctx.fillText('ADAYLAR İÇİN SINAV HATIRLATMALARI VE KURALLAR', 136, remY + 46);

  let ry = remY + 92;
  ctx.font = '500 20px "DM Sans", sans-serif';
  ctx.fillStyle = '#1e293b';
  cover.reminders.slice(0, 6).forEach((rem, idx) => {
    const lines = wrapTextLines(ctx, `${idx + 1}. ${rem}`, A4_W - 280);
    for (const line of lines) {
      if (ry < remY + 300) {
        ctx.fillText(line, 136, ry);
        ry += 28;
      }
    }
    ry += 6;
  });

  // 3D Embossed Security Stamp ("ÇOĞALTILAMAZ · ÖRNEKTİR")
  ctx.save();
  ctx.translate(295, 1465);
  ctx.rotate(-0.07);
  ctx.fillStyle = '#4c0519';
  ctx.fillRect(-170, -40, 348, 92);
  const sealGrad = ctx.createLinearGradient(-175, -46, 175, 46);
  sealGrad.addColorStop(0, '#be123c');
  sealGrad.addColorStop(1, '#881337');
  ctx.fillStyle = sealGrad;
  ctx.fillRect(-176, -46, 348, 92);
  ctx.strokeStyle = '#fde047';
  ctx.lineWidth = 3;
  ctx.strokeRect(-176, -46, 348, 92);
  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'center';
  ctx.font = '800 32px "Plus Jakarta Sans", sans-serif';
  ctx.fillText('ÇOĞALTILAMAZ', 0, -6);
  ctx.fillStyle = '#fde68a';
  ctx.font = '700 15px "DM Sans", sans-serif';
  ctx.fillText(
    showSampleStamp ? 'ÖRNEKTİR · İZİNSİZ KOPYALANAMAZ' : 'RESMİ BELGE · İZİNSİZ KOPYALANAMAZ',
    0,
    24
  );
  ctx.restore();

  // 3D Furkan Signature Block
  ctx.textAlign = 'center';
  ctx.fillStyle = '#334155';
  ctx.font = '700 18px "DM Sans", sans-serif';
  ctx.fillText('RESMİ 3D DİJİTAL ONAY VE İMZA', A4_W - 270, 1378);
  draw3DFurkanSignature(ctx, A4_W - 390, 1396, preset.secondaryColor, preset.goldColor);
  ctx.fillStyle = '#0f172a';
  ctx.font = '800 24px "Plus Jakarta Sans", sans-serif';
  ctx.fillText(`${cover.signatureName} (Onaylı)`, A4_W - 270, 1515);
  ctx.fillStyle = '#64748b';
  ctx.font = '600 18px "DM Sans", sans-serif';
  ctx.fillText(cover.signatureTitle, A4_W - 270, 1545);

  // Bottom Copyright / Non-duplication Stripe
  ctx.fillStyle = preset.secondaryColor;
  ctx.fillRect(56, A4_H - 118, A4_W - 112, 62);
  ctx.fillStyle = '#ffffff';
  ctx.font = '700 18px "DM Sans", sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(
    showSampleStamp ? `${cover.securityNotice} · ÖRNEKTİR` : cover.securityNotice,
    A4_W / 2,
    A4_H - 84
  );

  drawCanvasWatermark(ctx, A4_W, A4_H, cover.watermark, {
    colorHex: preset.secondaryColor,
    isSampleDemo: showSampleStamp,
    isCoverOrBack: true,
    headerY: 22,
    footerY: A4_H - 21,
  });

  return canvasToEncodedBytes(canvas, mimeType, 0.92);
}

async function loadCanvasImage(dataUrl: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = dataUrl;
  });
}

async function drawQuestionVisualOnCanvas(
  ctx: CanvasRenderingContext2D,
  visual: QuestionVisualSpec,
  x: number,
  y: number,
  maxW: number,
  maxH: number,
  preset: LogoPreset
): Promise<number> {
  ctx.save();
  ctx.fillStyle = '#f8fafc';
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 2;
  ctx.fillRect(x, y, maxW, maxH);
  ctx.strokeRect(x, y, maxW, maxH);

  ctx.textAlign = 'left';
  ctx.fillStyle = preset.secondaryColor;
  ctx.font = '800 14px "Plus Jakarta Sans", sans-serif';
  ctx.fillText(visual.title.slice(0, 48), x + 12, y + 22);

  if (visual.type === 'chart') {
    const bars = (visual.bars && visual.bars.length > 0 ? visual.bars : [
      { label: 'Pzt', value: 40 },
      { label: 'Sal', value: 55 },
      { label: 'Car', value: 35 },
      { label: 'Per', value: 70 },
    ]).slice(0, 5);
    const maxVal = Math.max(10, ...bars.map((b) => Number(b.value) || 0));
    const baseLineY = y + maxH - 26;
    const chartTopY = y + 36;
    const availH = Math.max(30, baseLineY - chartTopY);
    const slotW = (maxW - 36) / Math.max(1, bars.length);
    const barW = Math.min(44, slotW * 0.56);

    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(x + 18, chartTopY);
    ctx.lineTo(x + 18, baseLineY);
    ctx.lineTo(x + maxW - 14, baseLineY);
    ctx.stroke();

    bars.forEach((b, idx) => {
      const val = Number(b.value) || 0;
      const bh = Math.max(6, Math.round((val / maxVal) * availH));
      const bx = x + 22 + idx * slotW + (slotW - barW) / 2;
      const by = baseLineY - bh;
      ctx.fillStyle = idx % 2 === 0 ? preset.primaryColor : '#0d9488';
      ctx.fillRect(bx, by, barW, bh);
      ctx.fillStyle = '#0f172a';
      ctx.textAlign = 'center';
      ctx.font = '700 12px "JetBrains Mono", monospace';
      ctx.fillText(String(val), bx + barW / 2, by - 4);
      ctx.font = '600 11.5px "DM Sans", sans-serif';
      ctx.fillText(b.label.slice(0, 9), bx + barW / 2, y + maxH - 8);
    });
  } else if (visual.type === 'table') {
    const headers = (visual.headers ?? ['Veri', 'Deger']).slice(0, 4);
    const rows = (visual.rows ?? [['Ornek', '10']]).slice(0, 4);
    const colW = (maxW - 24) / Math.max(1, headers.length);
    let ty = y + 34;
    const rowH = 26;

    ctx.fillStyle = preset.secondaryColor;
    ctx.fillRect(x + 12, ty, maxW - 24, rowH);
    ctx.fillStyle = '#ffffff';
    ctx.font = '700 12.5px "DM Sans", sans-serif';
    headers.forEach((h, ci) => {
      ctx.textAlign = 'left';
      ctx.fillText(h.slice(0, 14), x + 18 + ci * colW, ty + 18);
    });
    ty += rowH;

    rows.forEach((r, ri) => {
      ctx.fillStyle = ri % 2 === 0 ? '#ffffff' : '#eff6ff';
      ctx.fillRect(x + 12, ty, maxW - 24, rowH);
      ctx.strokeStyle = '#cbd5e1';
      ctx.strokeRect(x + 12, ty, maxW - 24, rowH);
      ctx.fillStyle = '#0f172a';
      ctx.font = '600 12px "DM Sans", sans-serif';
      headers.forEach((_, ci) => {
        ctx.fillText((r[ci] ?? '').slice(0, 14), x + 18 + ci * colW, ty + 17);
      });
      ty += rowH;
    });
  } else if (visual.type === 'math') {
    const shape = visual.geometryShape || 'rectangle';
    // Geometry figure on left
    ctx.strokeStyle = preset.primaryColor;
    ctx.fillStyle = 'rgba(29, 78, 216, 0.12)';
    ctx.lineWidth = 2.5;
    const gx = x + 18;
    const gy = y + 40;
    if (shape === 'triangle') {
      ctx.beginPath();
      ctx.moveTo(gx + 10, gy + 72);
      ctx.lineTo(gx + 10, gy + 8);
      ctx.lineTo(gx + 102, gy + 72);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    } else if (shape === 'circle') {
      ctx.beginPath();
      ctx.arc(gx + 54, gy + 40, 34, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    } else if (shape === 'fraction') {
      for (let i = 0; i < 4; i++) {
        ctx.fillStyle = i < 3 ? preset.primaryColor : '#ffffff';
        ctx.fillRect(gx + i * 24, gy + 24, 22, 32);
        ctx.strokeRect(gx + i * 24, gy + 24, 22, 32);
      }
    } else {
      ctx.fillRect(gx + 6, gy + 14, 96, 52);
      ctx.strokeRect(gx + 6, gy + 14, 96, 52);
    }

    const tx = gx + 122;
    const tw = maxW - 148;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(tx, gy + 4, tw, 40);
    ctx.strokeStyle = '#93c5fd';
    ctx.strokeRect(tx, gy + 4, tw, 40);
    ctx.fillStyle = '#0f172a';
    ctx.textAlign = 'left';
    ctx.font = '700 13px "JetBrains Mono", monospace';
    ctx.fillText((visual.formula || '').slice(0, 38), tx + 10, gy + 29);

    ctx.fillStyle = '#475569';
    ctx.font = '500 12px "DM Sans", sans-serif';
    (visual.steps ?? []).slice(0, 2).forEach((st, idx) => {
      ctx.fillText(`• ${st.slice(0, 42)}`, tx, gy + 64 + idx * 18);
    });
  } else if (visual.type === 'image') {
    if (visual.imageDataUrl) {
      const img = await loadCanvasImage(visual.imageDataUrl);
      if (img) {
        const availW = maxW - 24;
        const availH = maxH - 42;
        const scale = Math.min(availW / img.width, availH / img.height);
        const dw = img.width * scale;
        const dh = img.height * scale;
        ctx.drawImage(img, x + (maxW - dw) / 2, y + 32 + (availH - dh) / 2, dw, dh);
      }
    } else {
      const labels = (visual.sceneLabels ?? ['Sunny', 'Windy', 'Rainy', 'Snowy']).slice(0, 4);
      const cardW = (maxW - 36) / Math.max(1, labels.length);
      labels.forEach((lbl, idx) => {
        const cx = x + 12 + idx * (cardW + 4);
        const cy = y + 36;
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(cx, cy, cardW, maxH - 50);
        ctx.strokeStyle = preset.primaryColor;
        ctx.lineWidth = 1.5;
        ctx.strokeRect(cx, cy, cardW, maxH - 50);

        ctx.beginPath();
        ctx.arc(cx + cardW / 2, cy + 28, 16, 0, Math.PI * 2);
        ctx.fillStyle = idx % 2 === 0 ? '#fef08a' : '#bae6fd';
        ctx.fill();
        ctx.strokeStyle = preset.secondaryColor;
        ctx.stroke();

        ctx.fillStyle = '#0f172a';
        ctx.textAlign = 'center';
        ctx.font = '700 11.5px "DM Sans", sans-serif';
        const lines = wrapTextLines(ctx, lbl, cardW - 10).slice(0, 2);
        lines.forEach((ln, li) => {
          ctx.fillText(ln, cx + cardW / 2, cy + 62 + li * 15);
        });
      });
    }
  }

  ctx.restore();
  return maxH + 12;
}

export async function renderBrandedBackCoverCanvasPng(
  cover: CoverConfig
): Promise<Uint8Array> {
  return renderBrandedBackCoverCanvasEncoded(cover, 'image/png');
}

async function renderBrandedBackCoverCanvasEncoded(
  cover: CoverConfig,
  mimeType: 'image/png' | 'image/jpeg'
): Promise<Uint8Array> {
  const basePreset = getLogoPreset(cover.logoStyleId);
  const palette = resolveCoverColorPalette(cover, basePreset);
  const layoutId = resolveCoverLayoutStyle(cover).id;
  const preset: LogoPreset = {
    ...basePreset,
    primaryColor: palette.primaryColor,
    secondaryColor: palette.secondaryColor,
    goldColor: palette.goldColor,
  };
  const gradeLabel = extractGradeLabelFromCover(cover);
  const bookletNum = cover.bookletNumber ? normalizeBookletNumber(cover.bookletNumber) : '';
  const canvas = document.createElement('canvas');
  canvas.width = A4_W;
  canvas.height = A4_H;
  const ctx = canvas.getContext('2d')!;
  const instCode = cover.institutionCode8 || '48291045';
  const showSampleStamp = Boolean(cover.isSampleDemo);

  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(0, 0, A4_W, A4_H);

  drawCoverLayoutGeometry(ctx, layoutId, preset, true);

  // Top Header Strip
  const topGrad = ctx.createLinearGradient(56, 56, A4_W - 56, 220);
  topGrad.addColorStop(0, preset.secondaryColor);
  topGrad.addColorStop(1, preset.primaryColor);
  ctx.fillStyle = topGrad;
  ctx.fillRect(56, 56, A4_W - 112, 160);
  ctx.fillStyle = preset.goldColor;
  ctx.fillRect(56, 216, A4_W - 112, 6);

  drawAcademyCrestCanvas(ctx, 148, 136, 48, preset);
  ctx.textAlign = 'left';
  ctx.fillStyle = '#ffffff';
  ctx.font = '800 32px "Plus Jakarta Sans", sans-serif';
  ctx.fillText(`${cover.academyName.toUpperCase()} — SON SAYFA & İMZA ONAYI`, 220, 120);
  ctx.fillStyle = '#fde68a';
  ctx.font = '700 18px "JetBrains Mono", monospace';
  ctx.fillText(
    `SINIF: ${gradeLabel.toUpperCase()} · KİTAPÇIK ${cover.bookletCode}${bookletNum ? ` (NO: ${bookletNum})` : ''} · KURUM KODU: ${instCode}`,
    220,
    162
  );

  // Center Ownership & Exam Identity Card
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(110, 290, A4_W - 220, 560);
  ctx.strokeStyle = preset.primaryColor;
  ctx.lineWidth = 3;
  ctx.strokeRect(110, 290, A4_W - 220, 560);

  drawAcademyCrestCanvas(ctx, A4_W / 2, 410, 68, preset);

  ctx.textAlign = 'center';
  ctx.fillStyle = preset.secondaryColor;
  ctx.font = '800 38px "Plus Jakarta Sans", sans-serif';
  ctx.fillText(cover.academyName.toUpperCase(), A4_W / 2, 535);

  ctx.fillStyle = '#334155';
  ctx.font = '700 24px "DM Sans", sans-serif';
  ctx.fillText(`${gradeLabel} · ${cover.examTitle}`, A4_W / 2, 582);

  ctx.fillStyle = preset.primaryColor;
  ctx.font = '800 22px "JetBrains Mono", monospace';
  ctx.fillText(
    `${cover.bookletCode} KİTAPÇIĞI${bookletNum ? ` · KİTAPÇIK NO: ${bookletNum}` : ''}`,
    A4_W / 2,
    626
  );

  ctx.fillStyle = '#0f172a';
  ctx.font = '600 19px "DM Sans", sans-serif';
  const ownershipLines = wrapTextLines(
    ctx,
    `Bu deneme sınavı kitapçığı yalnızca ${cover.academyName} (Kurum Kodu: ${instCode}) adına hazırlanmış ve özelleştirilmiştir. Başka kurum, yayınevi veya üçüncü kişiler tarafından izinsiz çoğaltılamaz, dağıtılamaz.`,
    A4_W - 320
  );
  let oy = 682;
  for (const line of ownershipLines) {
    ctx.fillText(line, A4_W / 2, oy);
    oy += 32;
  }

  // Self-evaluation / Student Note Box
  ctx.fillStyle = palette.softBg;
  ctx.fillRect(110, 890, A4_W - 220, 320);
  ctx.strokeStyle = preset.primaryColor;
  ctx.lineWidth = 2;
  ctx.strokeRect(110, 890, A4_W - 220, 320);
  ctx.textAlign = 'left';
  ctx.fillStyle = preset.secondaryColor;
  ctx.font = '800 22px "Plus Jakarta Sans", sans-serif';
  ctx.fillText('SINAV SONRASI KONTROL & OPTİK TESLİM HATIRLATMASI', 148, 940);
  ctx.fillStyle = '#334155';
  ctx.font = '500 19px "DM Sans", sans-serif';
  const checks = [
    `1. Optik formunuzdaki 8 haneli Kurum Kodu (${instCode}) ve Öğrenci Numaranızı kontrol ediniz.`,
    `2. Kitapçık türünü (${cover.bookletCode} Kitapçığı)${bookletNum ? ` ve Kitapçık Numarasını (${bookletNum})` : ''} optik kağıda eksiksiz kodlayınız.`,
    '3. Cevaplarınızı sınav bitiminde gözetmen öğretmene kitapçık ile birlikte teslim ediniz.',
    '4. Sınav sonuç karneniz ve haftalık gelişim analiziniz veli bilgilendirme sistemiyle paylaşılacaktır.',
  ];
  checks.forEach((c, i) => {
    const lines = wrapTextLines(ctx, c, A4_W - 300);
    ctx.fillText(lines[0] || c, 148, 996 + i * 52);
  });

  // Prominent Final Page Signature Box (Kurum Yetkili & Gözetmen / Öğrenci Onay İmzası)
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(110, 1245, A4_W - 220, 330);
  ctx.strokeStyle = preset.goldColor;
  ctx.lineWidth = 3;
  ctx.strokeRect(110, 1245, A4_W - 220, 330);

  ctx.textAlign = 'left';
  ctx.fillStyle = '#9f1239';
  ctx.font = '800 22px "Plus Jakarta Sans", sans-serif';
  ctx.fillText(
    showSampleStamp ? 'SON SAYFA · İMZA & ONAY · ÖRNEKTİR' : 'RESMİ KURUM SON SAYFASI · İMZA & ONAY',
    144,
    1296
  );
  ctx.fillStyle = '#334155';
  ctx.font = '600 18px "DM Sans", sans-serif';
  ctx.fillText(`${cover.academyName} · Kurum Kodu: ${instCode}`, 144, 1334);
  ctx.fillText(`Sınıf: ${gradeLabel} · Kitapçık: ${cover.bookletCode}${bookletNum ? ` · No: ${bookletNum}` : ''}`, 144, 1368);

  // Gözetmen / Öğrenci İmza Satırı
  ctx.fillStyle = '#475569';
  ctx.font = '600 17px "DM Sans", sans-serif';
  ctx.fillText('Öğrenci Adı Soyadı : ________________________', 144, 1442);
  ctx.fillText('Gözetmen / Onay İmza : ______________________', 144, 1492);
  ctx.fillText(`Tarih : ${cover.examDate || new Date().toLocaleDateString('tr-TR')}`, 144, 1538);

  // 3D Furkan Digital Signature on Right of Signature Box
  ctx.textAlign = 'center';
  ctx.fillStyle = preset.secondaryColor;
  ctx.font = '700 16px "DM Sans", sans-serif';
  ctx.fillText('KURUCU / KOORDİNATÖR 3D DİJİTAL İMZA', A4_W - 310, 1296);
  draw3DFurkanSignature(ctx, A4_W - 430, 1320, preset.secondaryColor, preset.goldColor);
  ctx.fillStyle = '#0f172a';
  ctx.font = '800 24px "Plus Jakarta Sans", sans-serif';
  ctx.fillText(`${cover.signatureName} (Onaylı)`, A4_W - 310, 1456);
  ctx.fillStyle = '#64748b';
  ctx.font = '600 18px "DM Sans", sans-serif';
  ctx.fillText(cover.signatureTitle, A4_W - 310, 1490);

  // Bottom Banner
  ctx.fillStyle = preset.secondaryColor;
  ctx.fillRect(56, A4_H - 118, A4_W - 112, 62);
  ctx.fillStyle = '#ffffff';
  ctx.font = '700 18px "DM Sans", sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(
    showSampleStamp ? `${cover.securityNotice} · ÖRNEKTİR` : cover.securityNotice,
    A4_W / 2,
    A4_H - 84
  );

  drawCanvasWatermark(ctx, A4_W, A4_H, cover.watermark, {
    colorHex: preset.secondaryColor,
    isSampleDemo: showSampleStamp,
    isCoverOrBack: true,
    headerY: 22,
    footerY: A4_H - 21,
  });

  return canvasToEncodedBytes(canvas, mimeType, 0.92);
}

async function renderQuestionsPagesEncoded(
  questions: ExamQuestion[],
  cover: CoverConfig,
  mimeType: 'image/png' | 'image/jpeg',
  imageQuality = 0.9
): Promise<Uint8Array[]> {
  const basePreset = getLogoPreset(cover.logoStyleId);
  const palette = resolveCoverColorPalette(cover, basePreset);
  const layoutId = resolveCoverLayoutStyle(cover).id;
  const preset: LogoPreset = {
    ...basePreset,
    primaryColor: palette.primaryColor,
    secondaryColor: palette.secondaryColor,
    goldColor: palette.goldColor,
  };
  const gradeLabel = extractGradeLabelFromCover(cover);
  const bookletNum = cover.bookletNumber ? normalizeBookletNumber(cover.bookletNumber) : '';
  const pages: Uint8Array[] = [];
  const hasAnyVisual = questions.some((q) => Boolean(q.visual));
  const perPage = hasAnyVisual ? 4 : 6;
  const totalPages = Math.max(1, Math.ceil(questions.length / perPage));

  for (let start = 0; start < questions.length; start += perPage) {
    const pageIndex = pages.length + 1;
    const isLastPage = pageIndex === totalPages;
    const slice = questions.slice(start, start + perPage);
    const canvas = document.createElement('canvas');
    canvas.width = A4_W;
    canvas.height = A4_H;
    const ctx = canvas.getContext('2d')!;

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, A4_W, A4_H);

    // Graphical Side & Corner Accent Shapes on EVERY PAGE matching layoutId
    ctx.save();
    ctx.fillStyle = preset.primaryColor;
    ctx.globalAlpha = layoutId === 'geometrik-blok' ? 0.95 : 0.85;
    ctx.fillRect(28, 36, layoutId === 'geometrik-blok' ? 14 : 10, A4_H - 72);
    ctx.fillStyle = preset.goldColor;
    ctx.fillRect(28, 36, layoutId === 'geometrik-blok' ? 14 : 10, 140);
    ctx.globalAlpha = layoutId === 'diyagonal-serit' ? 0.1 : 0.06;
    ctx.fillStyle = preset.primaryColor;
    ctx.beginPath();
    ctx.moveTo(A4_W - 260, 0);
    ctx.lineTo(A4_W, 0);
    ctx.lineTo(A4_W, 240);
    ctx.closePath();
    ctx.fill();
    if (layoutId === 'akademik-kose') {
      ctx.globalAlpha = 0.55;
      ctx.fillStyle = preset.goldColor;
      ctx.beginPath();
      ctx.moveTo(0, A4_H);
      ctx.lineTo(90, A4_H);
      ctx.lineTo(0, A4_H - 90);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();

    // Every-Page Graphical Header Banner: Sınıf + Kitapçık Adı + Kitapçık No + Deneme İsmi
    const hGrad = ctx.createLinearGradient(56, 36, A4_W - 56, 118);
    hGrad.addColorStop(0, preset.secondaryColor);
    hGrad.addColorStop(1, preset.primaryColor);
    ctx.fillStyle = hGrad;
    ctx.fillRect(56, 36, A4_W - 112, 82);
    ctx.fillStyle = preset.goldColor;
    ctx.fillRect(56, 118, A4_W - 112, 5);

    // Drawn Mini Crest Logo on EVERY PAGE
    drawAcademyCrestCanvas(ctx, 102, 77, 25, preset);

    ctx.fillStyle = '#ffffff';
    ctx.font = '800 21px "Plus Jakarta Sans", sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(`${cover.examTitle}`, 142, 69);
    ctx.fillStyle = '#fde68a';
    ctx.font = '700 14.5px "JetBrains Mono", monospace';
    ctx.fillText(
      `SINIF: ${gradeLabel.toUpperCase()} · ${cover.academyName.toUpperCase()} · KURUM KODU: ${cover.institutionCode8 || '48291045'}`,
      142,
      98
    );

    // Right Badge Pill inside Header: Kitapçık A/B/C/D + No + Sayfa
    ctx.fillStyle = 'rgba(255,255,255,0.16)';
    ctx.fillRect(A4_W - 355, 46, 282, 62);
    ctx.strokeStyle = preset.goldColor;
    ctx.lineWidth = 2;
    ctx.strokeRect(A4_W - 355, 46, 282, 62);
    ctx.textAlign = 'right';
    ctx.fillStyle = '#ffffff';
    ctx.font = '800 19px "Plus Jakarta Sans", sans-serif';
    ctx.fillText(
      `${cover.bookletCode} KİTAPÇIĞI${bookletNum ? ` · NO:${bookletNum}` : ''}`,
      A4_W - 88,
      72
    );
    ctx.fillStyle = '#fde68a';
    ctx.font = '700 14px "JetBrains Mono", monospace';
    ctx.fillText(`${gradeLabel} · Sayfa ${pageIndex} / ${totalPages}`, A4_W - 88, 97);

    // Configurable Watermark on EVERY Question Page
    const showSampleStamp = Boolean(cover.isSampleDemo);
    drawCanvasWatermark(ctx, A4_W, A4_H, cover.watermark, {
      colorHex: preset.secondaryColor,
      isSampleDemo: showSampleStamp,
      isCoverOrBack: false,
      headerY: 19,
      footerY: A4_H - 21,
    });

    // Center dividing line
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(A4_W / 2, 142);
    ctx.lineTo(A4_W / 2, isLastPage ? A4_H - 210 : A4_H - 110);
    ctx.stroke();

    const perCol = perPage / 2;
    const rowSpacing = perPage === 4 ? (isLastPage ? 670 : 720) : isLastPage ? 445 : 485;

    for (let idx = 0; idx < slice.length; idx++) {
      const q = slice[idx];
      const col = idx < perCol ? 0 : 1;
      const row = idx % perCol;
      const x = col === 0 ? 74 : A4_W / 2 + 34;
      let y = 164 + row * rowSpacing;
      const maxW = A4_W / 2 - 112;

      ctx.textAlign = 'left';
      ctx.fillStyle = preset.secondaryColor;
      ctx.font = '800 17px "Plus Jakarta Sans", sans-serif';
      const qHeaderText = q.publisherName
        ? `${q.number}. [${q.subject} · ${q.difficulty} · ${q.publisherName}]`
        : `${q.number}. [${q.subject} · ${q.difficulty}]`;
      drawFittedSingleLineText(
        ctx,
        qHeaderText,
        x,
        y,
        maxW,
        '800',
        '"Plus Jakarta Sans", sans-serif',
        17.5,
        12
      );
      y += 26;

      if (q.visual) {
        const usedH = await drawQuestionVisualOnCanvas(ctx, q.visual, x, y, maxW, 172, preset);
        y += usedH;
      }

      ctx.fillStyle = '#0f172a';
      ctx.font = '500 16.5px "DM Sans", sans-serif';
      const stemLines = wrapTextLines(ctx, q.stem, maxW).slice(0, q.visual ? 4 : 5);
      for (const line of stemLines) {
        ctx.fillText(line, x, y);
        y += 22;
      }
      y += 8;

      Object.entries(q.options).forEach(([optKey, optText]) => {
        const optLines = wrapTextLines(ctx, `${optKey}) ${optText}`, maxW - 12).slice(0, 2);
        ctx.font = '600 15.5px "DM Sans", sans-serif';
        ctx.fillStyle = '#334155';
        for (const ol of optLines) {
          ctx.fillText(ol, x + 8, y);
          y += 21;
        }
        y += 3;
      });
    }

    // Final Question Page Closing Banner + 3D Signature
    if (isLastPage) {
      const endY = A4_H - 205;
      ctx.fillStyle = palette.softBg;
      ctx.fillRect(56, endY, A4_W - 112, 108);
      ctx.strokeStyle = preset.primaryColor;
      ctx.lineWidth = 3;
      ctx.strokeRect(56, endY, A4_W - 112, 108);

      drawAcademyCrestCanvas(ctx, 112, endY + 54, 28, preset);

      ctx.textAlign = 'left';
      ctx.fillStyle = preset.secondaryColor;
      ctx.font = '800 22px "Plus Jakarta Sans", sans-serif';
      ctx.fillText(
        showSampleStamp
          ? 'SORULARIN SONU — SONRAKİ SAYFA İMZA VE ONAY SAYFASIDIR · ÖRNEKTİR'
          : 'SORULARIN SONU — SONRAKİ SAYFA KURUMSAL İMZA VE ONAY SAYFASIDIR',
        162,
        endY + 42
      );
      ctx.fillStyle = '#334155';
      ctx.font = '600 17px "DM Sans", sans-serif';
      ctx.fillText(
        `${cover.academyName} · ${gradeLabel} · ${cover.bookletCode} Kitapçığı${bookletNum ? ` (No: ${bookletNum})` : ''}`,
        162,
        endY + 78
      );

      draw3DFurkanSignature(ctx, A4_W - 310, endY + 10, preset.secondaryColor, preset.goldColor);
    }

    // Every-Page Security Footer
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(56, A4_H - 86);
    ctx.lineTo(A4_W - 56, A4_H - 86);
    ctx.stroke();

    ctx.fillStyle = preset.secondaryColor;
    ctx.font = '800 15.5px "DM Sans", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(
      showSampleStamp
        ? `${cover.academyName} · ${gradeLabel} · ${cover.bookletCode} Kitapçığı${bookletNum ? ` #${bookletNum}` : ''} · ÖRNEKTİR · Sayfa ${pageIndex}/${totalPages}`
        : `${cover.academyName} · ${gradeLabel} · ${cover.bookletCode} Kitapçığı${bookletNum ? ` #${bookletNum}` : ''} · ${cover.signatureName} 3D İmzalı · Sayfa ${pageIndex}/${totalPages}`,
      A4_W / 2,
      A4_H - 52
    );

    pages.push(await canvasToEncodedBytes(canvas, mimeType, imageQuality));
    await yieldToMainThread();
  }

  return pages;
}

export async function generateBookletPdf(
  cover: CoverConfig,
  questions: ExamQuestion[],
  uploadedPdfBytes?: Uint8Array | null,
  stripOptions: PdfUploadStripOptions = {
    stripFrontCover: true,
    stripBackCover: true,
    appendBrandedBackPage: true,
  },
  imageQuality = 0.9
): Promise<Uint8Array> {
  const coverJpg = await renderCoverCanvasEncoded(cover, 'image/jpeg');
  const shouldIncludeSignatureLastPage =
    uploadedPdfBytes && uploadedPdfBytes.byteLength > 0
      ? stripOptions.appendBrandedBackPage
      : true;
  const backCoverJpg = shouldIncludeSignatureLastPage
    ? await renderBrandedBackCoverCanvasEncoded(cover, 'image/jpeg')
    : null;
  const gradeLabel = extractGradeLabelFromCover(cover);
  const bookletNum = cover.bookletNumber ? normalizeBookletNumber(cover.bookletNumber) : '';

  if (uploadedPdfBytes && uploadedPdfBytes.byteLength > 0) {
    const loadedPdf = await PDFDocument.load(uploadedPdfBytes, {
      ignoreEncryption: true,
    });
    const outPdf = await PDFDocument.create();
    const helvetica = await outPdf.embedFont(StandardFonts.HelveticaBold);

    const coverImg = await outPdf.embedJpg(coverJpg);
    const coverPage = outPdf.addPage([595.28, 841.89]);
    coverPage.drawImage(coverImg, { x: 0, y: 0, width: 595.28, height: 841.89 });

    const totalRaw = loadedPdf.getPageCount();
    const keptIndices = computeKeptUploadedPdfIndices(totalRaw, stripOptions);
    const copiedPages = await outPdf.copyPages(loadedPdf, keptIndices);
    const totalCopied = copiedPages.length;
    const showSampleStamp = Boolean(cover.isSampleDemo);
    const watermarkCfg = resolvePdfWatermarkConfig(cover.watermark);
    const basePreset = getLogoPreset(cover.logoStyleId);
    const palette = resolveCoverColorPalette(cover, basePreset);

    let watermarkOverlayImg: Awaited<ReturnType<typeof outPdf.embedPng>> | null = null;
    if (watermarkCfg.enabled && typeof document !== 'undefined') {
      try {
        const wmCanvas = document.createElement('canvas');
        wmCanvas.width = A4_W;
        wmCanvas.height = A4_H;
        const wmCtx = wmCanvas.getContext('2d');
        if (wmCtx) {
          wmCtx.clearRect(0, 0, A4_W, A4_H);
          drawCanvasWatermark(wmCtx, A4_W, A4_H, watermarkCfg, {
            colorHex: palette.secondaryColor,
            isSampleDemo: showSampleStamp,
            isCoverOrBack: false,
            headerY: 74,
            footerY: A4_H - 64,
          });
          const wmPngBytes = await canvasToEncodedBytes(wmCanvas, 'image/png');
          watermarkOverlayImg = await outPdf.embedPng(wmPngBytes);
        }
      } catch {
        watermarkOverlayImg = null;
      }
    }

    copiedPages.forEach((p, idx) => {
      const { width, height } = p.getSize();
      const isLast = idx === totalCopied - 1;
      const topMaskH = watermarkCfg.stripExistingMargins ? 54 : 30;
      const bottomMaskH = watermarkCfg.stripExistingMargins ? 46 : 24;
      // Mask top & bottom margins lightly so external institution/publisher headers don't clash
      p.drawRectangle({
        x: 0,
        y: height - topMaskH,
        width,
        height: topMaskH,
        color: watermarkCfg.stripExistingMargins ? rgb(1, 1, 1) : rgb(0.96, 0.98, 1),
      });
      p.drawRectangle({
        x: 0,
        y: 0,
        width,
        height: bottomMaskH,
        color: rgb(1, 1, 1),
      });
      // Top Graphical Header Strip + Bottom Security Notice on every page
      p.drawText(
        toAsciiSafe(
          `${cover.examTitle} | ${gradeLabel} | ${cover.bookletCode} KITAPCIGI${bookletNum ? ` #${bookletNum}` : ''} | ${cover.academyName.toUpperCase()}${showSampleStamp ? ' | ORNEKTIR' : ''}`
        ),
        {
          x: 28,
          y: height - 20,
          size: 8.2,
          font: helvetica,
          color: rgb(0.08, 0.2, 0.45),
        }
      );
      p.drawText(
        toAsciiSafe(
          isLast
            ? `${showSampleStamp ? 'ICERIK SONU - ORNEKTIR | ' : 'ICERIK SONU | '}${cover.signatureName} 3D Imzali | ${cover.academyName} | Sayfa ${idx + 1}/${totalCopied}`
            : `${cover.academyName} | ${cover.signatureName} Imzali | COGALTILAMAZ | Sayfa ${idx + 1}/${totalCopied}`
        ),
        {
          x: 28,
          y: 9,
          size: 8.2,
          font: helvetica,
          color: rgb(0.62, 0.08, 0.22),
        }
      );

      if (watermarkCfg.enabled) {
        if (watermarkOverlayImg) {
          p.drawImage(watermarkOverlayImg, { x: 0, y: 0, width, height });
        } else {
          const wmText = toAsciiSafe(
            buildWatermarkDisplayText(watermarkCfg, { isSampleDemo: showSampleStamp })
          );
          const { drawBackground, drawHeaderFooter } = computeWatermarkPlacements(
            watermarkCfg.placement
          );
          const fontScale = watermarkCfg.fontScale ?? 1;
          const pdfAngle = -(watermarkCfg.angleDeg ?? -32);
          if (drawBackground) {
            const diagSize = Math.round(30 * fontScale);
            const tw = helvetica.widthOfTextAtSize(wmText, diagSize);
            const pos = computeCenteredRotatedPosition({
              centerX: width / 2,
              centerY: height / 2,
              textWidth: tw,
              textHeight: diagSize * 0.72,
              angleDeg: pdfAngle,
            });
            p.drawText(wmText, {
              x: pos.x,
              y: pos.y,
              size: diagSize,
              font: helvetica,
              color: rgb(0.06, 0.15, 0.28),
              opacity: watermarkCfg.opacity,
              rotate: degrees(pdfAngle),
            });
          }
          if (drawHeaderFooter) {
            const hfSize = Math.max(7, Math.round(8.5 * fontScale * 10) / 10);
            const tw = helvetica.widthOfTextAtSize(wmText, hfSize);
            const cx = Math.max(24, (width - tw) / 2);
            p.drawText(wmText, {
              x: cx,
              y: height - 42,
              size: hfSize,
              font: helvetica,
              color: rgb(0.06, 0.15, 0.28),
              opacity: watermarkCfg.opacity,
            });
            p.drawText(wmText, {
              x: cx,
              y: 30,
              size: hfSize,
              font: helvetica,
              color: rgb(0.06, 0.15, 0.28),
              opacity: watermarkCfg.opacity,
            });
          }
        }
      }

      if (width > 120) {
        outPdf.addPage(p);
      }
    });

    if (backCoverJpg) {
      const backImg = await outPdf.embedJpg(backCoverJpg);
      const backPage = outPdf.addPage([595.28, 841.89]);
      backPage.drawImage(backImg, { x: 0, y: 0, width: 595.28, height: 841.89 });
    }

    return outPdf.save();
  }

  const pdfDoc = await PDFDocument.create();
  const coverImg = await pdfDoc.embedJpg(coverJpg);
  const coverPage = pdfDoc.addPage([595.28, 841.89]);
  coverPage.drawImage(coverImg, { x: 0, y: 0, width: 595.28, height: 841.89 });

  const questionPageJpgs = await renderQuestionsPagesEncoded(
    questions,
    cover,
    'image/jpeg',
    imageQuality
  );
  for (const jpgBytes of questionPageJpgs) {
    const img = await pdfDoc.embedJpg(jpgBytes);
    const page = pdfDoc.addPage([595.28, 841.89]);
    page.drawImage(img, { x: 0, y: 0, width: 595.28, height: 841.89 });
  }

  if (backCoverJpg) {
    const backImg = await pdfDoc.embedJpg(backCoverJpg);
    const backPage = pdfDoc.addPage([595.28, 841.89]);
    backPage.drawImage(backImg, { x: 0, y: 0, width: 595.28, height: 841.89 });
  }

  return pdfDoc.save();
}

export async function generateAllBookletsZip(params: {
  cover: CoverConfig;
  baseQuestions: ExamQuestion[];
  orderSeed?: number;
  uploadedPdfBytes?: Uint8Array | null;
  pdfStripOptions?: PdfUploadStripOptions;
}): Promise<Blob> {
  const zip = new JSZip();
  const orderSeed = params.orderSeed ?? 0;

  for (const code of BOOKLET_CODES) {
    const variantQuestions = buildBookletVariantQuestions(params.baseQuestions, code, orderSeed);
    const variantCover: CoverConfig = {
      ...params.cover,
      bookletCode: code,
      questionCount: variantQuestions.length || params.cover.questionCount,
    };
    const pdfBytes = await generateBookletPdf(
      variantCover,
      variantQuestions,
      params.uploadedPdfBytes,
      params.pdfStripOptions,
      0.84
    );
    const pdfName = buildBookletPdfFilename(variantCover, code);
    zip.file(pdfName, pdfBytes);
    await yieldToMainThread();
  }

  zip.file(
    '00_ABCD_Cevap_Anahtari_Karsilastirma.csv',
    buildAllBookletsAnswerKeyCsv(params.baseQuestions, orderSeed)
  );

  return zip.generateAsync({ type: 'blob' });
}

export async function generateConsolidatedBatchBooklets(params: {
  cover: CoverConfig;
  baseQuestions: ExamQuestion[];
  bookletCodes: BookletCode[];
  breakdowns: MultiSourceBreakdown[];
  consolidatedTitle: string;
  orderSeed?: number;
  onProgress?: (progress: { current: number; total: number; code: BookletCode }) => void;
}): Promise<
  | { mode: 'single-pdf'; pdfBytes: Uint8Array; filename: string; totalGenerated: number }
  | { mode: 'zip'; zipBlob: Blob; filename: string; totalGenerated: number }
> {
  const codes = params.bookletCodes.length > 0 ? params.bookletCodes : [params.cover.bookletCode];
  const orderSeed = params.orderSeed ?? 0;

  if (codes.length === 1) {
    const code = codes[0];
    params.onProgress?.({ current: 1, total: 1, code });
    const variantQuestions = buildBookletVariantQuestions(params.baseQuestions, code, orderSeed);
    const variantCover: CoverConfig = {
      ...params.cover,
      bookletCode: code,
      questionCount: variantQuestions.length || params.cover.questionCount,
    };
    const pdfBytes = await generateBookletPdf(variantCover, variantQuestions, null, undefined, 0.88);
    const filename = buildBookletPdfFilename(variantCover, code);
    return { mode: 'single-pdf', pdfBytes, filename, totalGenerated: 1 };
  }

  const zip = new JSZip();
  for (let idx = 0; idx < codes.length; idx += 1) {
    const code = codes[idx];
    params.onProgress?.({ current: idx + 1, total: codes.length, code });
    const variantQuestions = buildBookletVariantQuestions(params.baseQuestions, code, orderSeed);
    const variantCover: CoverConfig = {
      ...params.cover,
      bookletCode: code,
      questionCount: variantQuestions.length || params.cover.questionCount,
    };
    const pdfBytes = await generateBookletPdf(variantCover, variantQuestions, null, undefined, 0.84);
    const pdfName = buildBookletPdfFilename(variantCover, code);
    zip.file(pdfName, pdfBytes);
    await yieldToMainThread();
  }

  zip.file(
    '00_Birlesik_Kaynak_Dagilimi_ve_Cevap_Anahtari.csv',
    buildBatchSourcesSummaryCsv({
      consolidatedTitle: params.consolidatedTitle,
      breakdowns: params.breakdowns,
      questions: params.baseQuestions,
      bookletCodes: codes,
      orderSeed,
    })
  );

  const safeTitle = toAsciiSafe(params.consolidatedTitle)
    .replace(/[^a-zA-Z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 48) || 'Birlesik-Yayin-Paketi';
  const zipBlob = await zip.generateAsync({ type: 'blob' });
  return {
    mode: 'zip',
    zipBlob,
    filename: `${safeTitle}-${codes.join('')}-Toplu-Kitapciklar.zip`,
    totalGenerated: codes.length,
  };
}

export interface OpticalSheetRenderOptions {
  cover: CoverConfig;
  gradeProfile?: GradeProfile;
  studentName?: string;
  studentNumber8?: string;
  institutionCode8?: string;
  classroom?: string;
  totalQuestions?: number;
  optionCount?: 4 | 5;
  selectedSubjectId?: string;
  subjectsOverride?: SubjectSpec[];
  digitalKarneBaseUrl?: string;
  activeAnswerKey?: string;
  examSourceMode?: ExamSourceMode;
}

/**
 * Draws an authentic Turkish OSYM/MEB magenta/pink OMR optical form:
 * - Left black timing track marks
 * - Real scannable QR code pointing to the student's digital report card
 * - 8-digit Kurum Kodu bubble grid, 8-digit Ogrenci No bubble grid, Adi Soyadi A-Z grid
 * - Adaptive single-subject (1-2 cols) or multi-subject (3-4 cols) answer bubble columns
 */
export function drawOpticalFormCanvas(
  canvas: HTMLCanvasElement,
  opts: OpticalSheetRenderOptions
) {
  canvas.width = A4_W;
  canvas.height = A4_H;
  const ctx = canvas.getContext('2d')!;

  const PINK = '#be185d';
  const PINK_LIGHT = '#fbcfe8';
  const PINK_HEADER = '#db2777';
  const instName = opts.cover.academyName || 'Doğruluk Akademi';
  const instCode = (opts.institutionCode8 || opts.cover.institutionCode8 || '48291045').replace(/\D/g, '').padStart(8, '0').slice(0, 8);
  const stuName = (opts.studentName || 'Alihan Sarı').toLocaleUpperCase('tr-TR');
  const stuNum = (opts.studentNumber8 || '48192034').replace(/\D/g, '').padStart(8, '0').slice(0, 8);
  const bookletNoDigits = normalizeBookletNumber(opts.cover.bookletNumber, 1);
  const optionCount = opts.optionCount ?? opts.gradeProfile?.optionCount ?? 5;
  const letters = optionCount === 4 ? ['A', 'B', 'C', 'D'] : ['A', 'B', 'C', 'D', 'E'];

  const totalQ = Math.max(
    1,
    Math.min(
      200,
      opts.totalQuestions ??
        opts.gradeProfile?.subjects.reduce((s, x) => s + x.questionCount, 0) ??
        120
    )
  );
  const layoutConfig = resolveOpticalSheetLayoutConfig({
    totalQuestions: totalQ,
    gradeProfile: opts.gradeProfile,
    selectedSubjectId: opts.selectedSubjectId,
    subjectsOverride: opts.subjectsOverride,
  });

  // Clean White Paper Base
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, A4_W, A4_H);

  // Left-Edge Black Timing Track Rectangles (Authentic OMR scanner sync marks)
  ctx.fillStyle = '#111827';
  for (let ty = 64; ty < A4_H - 54; ty += 34) {
    ctx.fillRect(16, ty, 20, 12);
  }

  // Outer Magenta Frame
  ctx.strokeStyle = PINK;
  ctx.lineWidth = 3;
  ctx.strokeRect(52, 34, A4_W - 84, A4_H - 68);

  // Top Header Title Bar
  ctx.fillStyle = PINK_HEADER;
  ctx.fillRect(52, 34, A4_W - 84, 52);
  ctx.fillStyle = '#ffffff';
  ctx.font = '800 22px "Plus Jakarta Sans", sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  const headerPrefix = layoutConfig.selectedSubjectName
    ? `${instName.toUpperCase()} — ${layoutConfig.selectedSubjectName.toLocaleUpperCase('tr-TR')} OPTİK (${totalQ} SORU)`
    : `${instName.toUpperCase()} — OPTİK CEVAP KAĞIDI`;
  drawFittedSingleLineText(ctx, headerPrefix, 72, 60, A4_W - 520, '800', '"Plus Jakarta Sans", sans-serif', 22, 14);
  ctx.textAlign = 'right';
  ctx.font = '700 14.5px "DM Sans", sans-serif';
  ctx.fillText(
    `${opts.gradeProfile?.shortLabel || '5. Sınıf'} · KİTAPÇIK ${opts.cover.bookletCode} · NO:${bookletNoDigits} · KURUM: ${instCode}`,
    A4_W - 48,
    60
  );

  // 1. Top-Left Real Scannable QR Code Block (links directly to student's digital karne)
  const qrX = 68;
  const qrY = 98;
  const qrBoxSize = 112;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(qrX, qrY, qrBoxSize, qrBoxSize);
  ctx.strokeStyle = '#111827';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(qrX, qrY, qrBoxSize, qrBoxSize);

  const fallbackClass = opts.gradeProfile ? defaultClassroomForGrade(opts.gradeProfile.id) : '5-A';
  const qrTargetUrl = buildStudentDigitalKarneUrl({
    baseUrl: opts.digitalKarneBaseUrl,
    institutionCode8: instCode,
    studentNumber: stuNum,
    studentName: opts.studentName || 'Alihan Sarı',
    classroom: opts.classroom || fallbackClass,
    gradeId: opts.gradeProfile?.id || '5',
    isSampleDemo: Boolean(opts.cover.isSampleDemo),
  });

  try {
    const qrObj = QRCode.create(qrTargetUrl, { errorCorrectionLevel: 'M' });
    const count = qrObj.modules.size;
    const quietModules = 3;
    const totalGrid = count + quietModules * 2;
    const innerSize = qrBoxSize - 6;
    const modulePx = innerSize / totalGrid;
    const startX = qrX + 3 + quietModules * modulePx;
    const startY = qrY + 3 + quietModules * modulePx;
    ctx.fillStyle = '#000000';
    for (let r = 0; r < count; r++) {
      for (let c = 0; c < count; c++) {
        if (qrObj.modules.get(r, c)) {
          ctx.fillRect(
            startX + c * modulePx,
            startY + r * modulePx,
            modulePx + 0.35,
            modulePx + 0.35
          );
        }
      }
    }
  } catch {
    // Fallback text indicator only if QR encoder ever throws unexpectedly
    ctx.fillStyle = '#111827';
    ctx.font = '700 10px "DM Sans", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('KARNE QR', qrX + qrBoxSize / 2, qrY + qrBoxSize / 2);
  }
  ctx.fillStyle = '#831843';
  ctx.font = '700 8.5px "DM Sans", sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('KARNE QR BAĞLANTISI', qrX + qrBoxSize / 2, qrY + qrBoxSize + 9);

  // 1B. Second Real Scannable QR Code (Encrypted Teacher-Only Analysis Key — unreadable by students)
  const qr2X = 68;
  const qr2Y = 224;
  const qr2Size = 112;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(qr2X, qr2Y, qr2Size, qr2Size);
  ctx.strokeStyle = '#831843';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(qr2X, qr2Y, qr2Size, qr2Size);

  const encryptedKeyPayload = (opts.activeAnswerKey || '').trim() || 'A'.repeat(Math.min(40, totalQ));
  const analysisQrToken = encodeTeacherAnalysisQrToken({
    bookletCode: opts.cover.bookletCode,
    gradeId: opts.gradeProfile?.id || '5',
    subjectName: layoutConfig.selectedSubjectName,
    questionCount: totalQ,
    answerKey: encryptedKeyPayload,
    examTitle: opts.cover.examTitle || instName,
    sourceMode: opts.examSourceMode || 'kurum',
    institutionCode8: instCode,
  });

  try {
    const qr2Obj = QRCode.create(analysisQrToken, { errorCorrectionLevel: 'L' });
    const count2 = qr2Obj.modules.size;
    const quiet2 = 3;
    const totalGrid2 = count2 + quiet2 * 2;
    const innerSize2 = qr2Size - 6;
    const modulePx2 = innerSize2 / totalGrid2;
    const startX2 = qr2X + 3 + quiet2 * modulePx2;
    const startY2 = qr2Y + 3 + quiet2 * modulePx2;
    ctx.fillStyle = '#000000';
    for (let r = 0; r < count2; r++) {
      for (let c = 0; c < count2; c++) {
        if (qr2Obj.modules.get(r, c)) {
          ctx.fillRect(
            startX2 + c * modulePx2,
            startY2 + r * modulePx2,
            modulePx2 + 0.35,
            modulePx2 + 0.35
          );
        }
      }
    }
  } catch {
    ctx.fillStyle = '#831843';
    ctx.font = '700 9px "DM Sans", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('ANALİZ QR', qr2X + qr2Size / 2, qr2Y + qr2Size / 2);
  }
  ctx.fillStyle = '#831843';
  ctx.font = '700 8.5px "DM Sans", sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('ANALİZ KODU (ŞİFRELİ)', qr2X + qr2Size / 2, qr2Y + qr2Size + 9);

  // 2. Student Handwritten Info Box (Next to QR)
  const infoX = 192;
  const infoY = 104;
  const infoW = 368;
  ctx.strokeStyle = PINK;
  ctx.lineWidth = 2;
  ctx.strokeRect(infoX, infoY, infoW, 134);
  ctx.fillStyle = '#831843';
  ctx.textAlign = 'left';
  drawFittedSingleLineText(
    ctx,
    `Adı Soyadı : ${stuName}`,
    infoX + 12,
    infoY + 21,
    infoW - 24,
    '700',
    '"DM Sans", sans-serif',
    14,
    9.5
  );
  drawFittedSingleLineText(
    ctx,
    `Öğrenci No : ${stuNum}`,
    infoX + 12,
    infoY + 46,
    infoW - 24,
    '700',
    '"DM Sans", sans-serif',
    13.5,
    10
  );
  drawFittedSingleLineText(
    ctx,
    `Sınıf/Şube : ${opts.classroom || fallbackClass} · Kitapçık: ${opts.cover.bookletCode} (${bookletNoDigits})`,
    infoX + 12,
    infoY + 71,
    infoW - 24,
    '700',
    '"DM Sans", sans-serif',
    13.5,
    10
  );
  drawFittedSingleLineText(
    ctx,
    `Deneme     : ${opts.cover.examTitle || instName}`,
    infoX + 12,
    infoY + 95,
    infoW - 24,
    '700',
    '"DM Sans", sans-serif',
    13.5,
    10
  );
  drawFittedSingleLineText(
    ctx,
    `Kapsam     : ${layoutConfig.selectedSubjectName ? `Tek Ders (${layoutConfig.selectedSubjectName})` : 'Tüm Dersler'} · ${totalQ} Soru · ${optionCount} Şık`,
    infoX + 12,
    infoY + 118,
    infoW - 24,
    '700',
    '"DM Sans", sans-serif',
    12.5,
    9.5
  );

  // Correct Coding Example + Kitapçık Türü Box
  ctx.strokeRect(infoX, 250, 174, 84);
  ctx.fillStyle = PINK_HEADER;
  ctx.fillRect(infoX, 250, 174, 24);
  ctx.fillStyle = '#ffffff';
  ctx.font = '700 12px "DM Sans", sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('DOĞRU KODLAMA', infoX + 87, 262);
  ctx.fillStyle = '#111827';
  ctx.beginPath();
  ctx.arc(infoX + 42, 302, 10, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#831843';
  ctx.font = '600 12px "DM Sans", sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText('Tam Doldurun', infoX + 62, 302);

  // Kitapçık Türü (A B C D) - Otomatik Kodlama
  ctx.strokeStyle = PINK;
  ctx.strokeRect(infoX + 186, 250, 170, 84);
  ctx.fillStyle = PINK_HEADER;
  ctx.fillRect(infoX + 186, 250, 170, 24);
  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'center';
  ctx.font = '700 12px "DM Sans", sans-serif';
  ctx.fillText('KİTAPÇIK TÜRÜ (OTO)', infoX + 271, 262);
  ['A', 'B', 'C', 'D'].forEach((bCode, bi) => {
    const bx = infoX + 210 + bi * 38;
    const by = 304;
    const isSel = opts.cover.bookletCode === bCode;
    ctx.strokeStyle = PINK;
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.arc(bx, by, 12, 0, Math.PI * 2);
    if (isSel) {
      ctx.fillStyle = '#111827';
      ctx.fill();
      ctx.fillStyle = '#ffffff';
    } else {
      ctx.stroke();
      ctx.fillStyle = PINK;
    }
    ctx.font = '700 12px "DM Sans", sans-serif';
    ctx.fillText(bCode, bx, by + 1);
  });

  // Helper: Draw N-Column Numeric Bubble Grid (0-9)
  const drawNumericGrid = (
    gx: number,
    gy: number,
    title: string,
    digits: string,
    cols: number
  ) => {
    const colW = 20;
    const w = cols * colW + 12;
    const h = 320;
    ctx.strokeStyle = PINK;
    ctx.lineWidth = 2;
    ctx.strokeRect(gx, gy, w, h);
    ctx.fillStyle = PINK_HEADER;
    ctx.fillRect(gx, gy, w, 26);
    ctx.fillStyle = '#ffffff';
    ctx.font = '700 11px "DM Sans", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(title, gx + w / 2, gy + 13);

    // Top digit preview boxes
    for (let c = 0; c < cols; c++) {
      const cx = gx + 6 + c * colW + colW / 2;
      ctx.strokeStyle = PINK_LIGHT;
      ctx.strokeRect(gx + 6 + c * colW, gy + 30, colW - 2, 22);
      ctx.fillStyle = '#111827';
      ctx.font = '700 12px "JetBrains Mono", monospace';
      ctx.fillText(digits[c] ?? '0', cx, gy + 41);

      for (let d = 0; d <= 9; d++) {
        const cy = gy + 68 + d * 25;
        const filled = digits[c] === String(d);
        ctx.beginPath();
        ctx.arc(cx, cy, 8.2, 0, Math.PI * 2);
        if (filled) {
          ctx.fillStyle = '#111827';
          ctx.fill();
          ctx.fillStyle = '#ffffff';
        } else {
          ctx.strokeStyle = PINK;
          ctx.lineWidth = 1.3;
          ctx.stroke();
          ctx.fillStyle = PINK;
        }
        ctx.font = '700 9.5px "DM Sans", sans-serif';
        ctx.fillText(String(d), cx, cy + 0.5);
      }
    }
  };

  // 3. ÖĞRENCİ NO (8 Hane) + KURUM KODU (8 Hane) + KİTAPÇIK NO (6 Hane) Bubble Grids
  drawNumericGrid(72, 352, 'ÖĞRENCİ NO (8)', stuNum, 8);
  drawNumericGrid(252, 352, 'KURUM KODU (8)', instCode, 8);
  drawNumericGrid(432, 352, 'KİTAPÇIK NO (6)', bookletNoDigits, 6);

  // 4. Right Top: ADI SOYADI Alphabet Bubble Grid (26 columns so full Turkish names + surnames fit)
  const nameX = 570;
  const nameY = 104;
  const nameW = A4_W - 44 - nameX;
  const nameH = 564;
  ctx.strokeStyle = PINK;
  ctx.lineWidth = 2;
  ctx.strokeRect(nameX, nameY, nameW, nameH);
  ctx.fillStyle = PINK_HEADER;
  ctx.fillRect(nameX, nameY, nameW, 28);
  ctx.fillStyle = '#ffffff';
  ctx.font = '700 12.5px "DM Sans", sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('ADI SOYADI (Ad ve soyad arasında bir boşluk bırakınız)', nameX + nameW / 2, nameY + 14);

  const alpha = 'ABCÇDEFGĞHIİJKLMNOÖPRSŞTUÜVYZ'.split('');
  const colsCount = 26;
  const cellW = (nameW - 14) / colsCount;
  const cleanName = stuName.slice(0, colsCount);

  for (let c = 0; c < colsCount; c++) {
    const ch = cleanName[c] || '';
    const cx = nameX + 7 + c * cellW + cellW / 2;
    ctx.strokeStyle = PINK_LIGHT;
    ctx.strokeRect(nameX + 7 + c * cellW, nameY + 32, cellW - 2, 22);
    ctx.fillStyle = '#111827';
    ctx.font = '700 11px "DM Sans", sans-serif';
    ctx.fillText(ch, cx, nameY + 43);

    alpha.forEach((letter, li) => {
      const ly = nameY + 67 + li * 17;
      const isMatch = ch === letter;
      ctx.beginPath();
      ctx.arc(cx, ly, 5.9, 0, Math.PI * 2);
      if (isMatch) {
        ctx.fillStyle = '#111827';
        ctx.fill();
        ctx.fillStyle = '#ffffff';
      } else {
        ctx.strokeStyle = PINK;
        ctx.lineWidth = 1.1;
        ctx.stroke();
        ctx.fillStyle = PINK;
      }
      ctx.font = '700 7.4px "DM Sans", sans-serif';
      ctx.fillText(letter, cx, ly + 0.5);
    });
  }

  // 5. Bottom Answer Section: Adaptive Single-Subject or Multi-Subject Columns
  const ansTop = 690;
  const ansBottom = A4_H - 96;
  const { numCols, rowsPerCol, columns } = layoutConfig;
  const colGap = numCols === 1 ? 0 : 16;
  const gridLeft = 72;
  const gridTotalW = A4_W - 48 - gridLeft;
  const maxSingleColW = Math.min(gridTotalW, 600);
  const colWidth =
    numCols === 1 ? maxSingleColW : (gridTotalW - colGap * (numCols - 1)) / numCols;
  const colStartLeft =
    numCols === 1 ? gridLeft + (gridTotalW - colWidth) / 2 : gridLeft;
  const maxRowStep = numCols === 1 ? 42 : numCols === 2 ? 32 : 24;
  const rowStep = Math.min(maxRowStep, Math.floor((ansBottom - ansTop - 60) / Math.max(1, rowsPerCol)));
  const bubbleR = numCols === 1 ? 11.5 : numCols === 2 ? 9.8 : 8.5;

  let qCursor = 1;
  for (let colIdx = 0; colIdx < numCols; colIdx++) {
    const cx = colStartLeft + colIdx * (colWidth + colGap);
    ctx.strokeStyle = PINK;
    ctx.lineWidth = 2;
    ctx.strokeRect(cx, ansTop, colWidth, ansBottom - ansTop);

    ctx.fillStyle = PINK_HEADER;
    ctx.fillRect(cx, ansTop, colWidth, 32);
    ctx.fillStyle = '#ffffff';
    ctx.font = '800 13.5px "Plus Jakarta Sans", sans-serif';
    ctx.textAlign = 'center';
    const subjLabel = columns[colIdx]?.title || `BÖLÜM ${colIdx + 1}`;
    drawFittedSingleLineText(
      ctx,
      subjLabel,
      cx + colWidth / 2,
      ansTop + 16,
      colWidth - 16,
      '800',
      '"Plus Jakarta Sans", sans-serif',
      13.5,
      10
    );

    const numColX = numCols === 1 ? cx + 92 : cx + 34;
    const firstBubbleX = numCols === 1 ? cx + 176 : cx + 58;
    const availableBubbleSpan = colWidth - (firstBubbleX - cx) - 24;
    const optSpacing =
      numCols <= 2
        ? Math.min(62, Math.max(34, availableBubbleSpan / Math.max(1, letters.length - 0.3)))
        : optionCount === 4
          ? 42
          : 34;

    if (numCols <= 2) {
      ctx.fillStyle = '#831843';
      ctx.font = '700 10px "DM Sans", sans-serif';
      ctx.textAlign = 'right';
      ctx.fillText('NO', numColX, ansTop + 43);
      ctx.textAlign = 'center';
      letters.forEach((opt, oi) => {
        ctx.fillText(opt, firstBubbleX + oi * optSpacing, ansTop + 43);
      });
    }

    for (let r = 0; r < rowsPerCol && qCursor <= totalQ; r++) {
      const ry = ansTop + (numCols <= 2 ? 60 : 52) + r * rowStep;
      if (r % 2 === 1) {
        ctx.fillStyle = 'rgba(251, 207, 232, 0.22)';
        ctx.fillRect(cx + 2, ry - rowStep / 2 + 1, colWidth - 4, rowStep - 1);
      }

      ctx.fillStyle = '#831843';
      ctx.font = numCols === 1 ? '700 14px "JetBrains Mono", monospace' : '700 12px "JetBrains Mono", monospace';
      ctx.textAlign = 'right';
      ctx.fillText(String(qCursor).padStart(2, '0'), numColX, ry);

      letters.forEach((opt, oi) => {
        const bx = firstBubbleX + oi * optSpacing;
        ctx.strokeStyle = PINK;
        ctx.lineWidth = numCols <= 2 ? 1.8 : 1.5;
        ctx.beginPath();
        ctx.arc(bx, ry, bubbleR, 0, Math.PI * 2);
        ctx.stroke();

        ctx.fillStyle = PINK;
        ctx.font = numCols === 1 ? '700 11.5px "DM Sans", sans-serif' : '700 10px "DM Sans", sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(opt, bx, ry + 0.5);
      });
      qCursor++;
    }
  }

  // Bottom Optical Form Footer
  ctx.fillStyle = '#831843';
  ctx.font = '800 15px "DM Sans", sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(
    `${instName.toUpperCase()} · ${opts.cover.examTitle.toUpperCase()}`,
    A4_W / 2,
    A4_H - 54
  );
}

export async function generateOpticalSheetPdf(
  cover: CoverConfig,
  totalQuestions = 120,
  optionCount: 4 | 5 = 5,
  extra?: Partial<OpticalSheetRenderOptions>
): Promise<Uint8Array> {
  const canvas = document.createElement('canvas');
  drawOpticalFormCanvas(canvas, {
    cover,
    totalQuestions,
    optionCount,
    ...extra,
  });

  const jpgBytes = await canvasToEncodedBytes(canvas, 'image/jpeg', 0.92);
  const pdfDoc = await PDFDocument.create();
  const img = await pdfDoc.embedJpg(jpgBytes);
  const page = pdfDoc.addPage([595.28, 841.89]);
  page.drawImage(img, { x: 0, y: 0, width: 595.28, height: 841.89 });
  return pdfDoc.save();
}

export interface MultiOpticalEntry {
  bookletCode: BookletCode;
  bookletNumber?: string;
  studentName?: string;
  studentNumber8?: string;
  classroom?: string;
}

export async function generateMultiBookletOpticalPdf(params: {
  cover: CoverConfig;
  totalQuestions?: number;
  optionCount?: 4 | 5;
  gradeProfile?: GradeProfile;
  institutionCode8?: string;
  studentName?: string;
  studentNumber8?: string;
  classroom?: string;
  selectedSubjectId?: string;
  subjectsOverride?: SubjectSpec[];
  entries?: MultiOpticalEntry[];
  activeAnswerKey?: string;
  answerKeysByBooklet?: Partial<Record<BookletCode, string>>;
  examSourceMode?: ExamSourceMode;
}): Promise<Uint8Array> {
  const entries: MultiOpticalEntry[] =
    params.entries && params.entries.length > 0
      ? params.entries
      : BOOKLET_CODES.map((code, idx) => ({
          bookletCode: code,
          bookletNumber: params.cover.bookletNumber
            ? normalizeBookletNumber(params.cover.bookletNumber, idx + 1)
            : normalizeBookletNumber(undefined, idx + 1),
          studentName: params.studentName,
          studentNumber8: params.studentNumber8,
          classroom: params.classroom,
        }));

  const pdfDoc = await PDFDocument.create();
  const canvas = document.createElement('canvas');
  const totalQ = Math.max(1, params.totalQuestions ?? 120);
  const optCount = params.optionCount ?? params.gradeProfile?.optionCount ?? 5;

  for (const entry of entries) {
    const resolvedKey =
      params.answerKeysByBooklet?.[entry.bookletCode] || params.activeAnswerKey;
    drawOpticalFormCanvas(canvas, {
      cover: {
        ...params.cover,
        bookletCode: entry.bookletCode,
        bookletNumber: entry.bookletNumber ?? params.cover.bookletNumber,
      },
      gradeProfile: params.gradeProfile,
      studentName: entry.studentName ?? params.studentName ?? '................................',
      studentNumber8: entry.studentNumber8 ?? params.studentNumber8 ?? '00000000',
      institutionCode8: params.institutionCode8 || params.cover.institutionCode8,
      classroom: entry.classroom ?? params.classroom,
      totalQuestions: totalQ,
      optionCount: optCount,
      selectedSubjectId: params.selectedSubjectId,
      subjectsOverride: params.subjectsOverride,
      activeAnswerKey: resolvedKey,
      examSourceMode: params.examSourceMode,
    });
    const jpgBytes = await canvasToEncodedBytes(canvas, 'image/jpeg', 0.9);
    const img = await pdfDoc.embedJpg(jpgBytes);
    const page = pdfDoc.addPage([595.28, 841.89]);
    page.drawImage(img, { x: 0, y: 0, width: 595.28, height: 841.89 });
    await yieldToMainThread();
  }

  return pdfDoc.save();
}

export async function generateAllOpticalFormsZip(params: {
  cover: CoverConfig;
  totalQuestions?: number;
  optionCount?: 4 | 5;
  gradeProfile?: GradeProfile;
  institutionCode8?: string;
  studentName?: string;
  studentNumber8?: string;
  classroom?: string;
  selectedSubjectId?: string;
  subjectsOverride?: SubjectSpec[];
  entries?: MultiOpticalEntry[];
  activeAnswerKey?: string;
  answerKeysByBooklet?: Partial<Record<BookletCode, string>>;
  examSourceMode?: ExamSourceMode;
}): Promise<Blob> {
  const zip = new JSZip();
  const totalQ = Math.max(1, params.totalQuestions ?? 120);
  const optCount = params.optionCount ?? params.gradeProfile?.optionCount ?? 5;

  for (const code of BOOKLET_CODES) {
    const variantCover: CoverConfig = {
      ...params.cover,
      bookletCode: code,
    };
    const pdfBytes = await generateOpticalSheetPdf(variantCover, totalQ, optCount, {
      gradeProfile: params.gradeProfile,
      studentName: params.studentName,
      studentNumber8: params.studentNumber8,
      institutionCode8: params.institutionCode8 || params.cover.institutionCode8,
      classroom: params.classroom,
      selectedSubjectId: params.selectedSubjectId,
      subjectsOverride: params.subjectsOverride,
      activeAnswerKey: params.answerKeysByBooklet?.[code] || params.activeAnswerKey,
      examSourceMode: params.examSourceMode,
    });
    const fileName = buildOpticalPdfFilename(
      variantCover,
      code,
      variantCover.bookletNumber,
      params.studentNumber8
    );
    zip.file(fileName, pdfBytes);
    await yieldToMainThread();
  }

  const combinedPdf = await generateMultiBookletOpticalPdf(params);
  zip.file('00_Tum_ABCD_Optik_Formlari.pdf', combinedPdf);

  return zip.generateAsync({ type: 'blob' });
}

export function buildStandaloneHtmlReport(
  analysis: ExamAnalysisResult,
  cover: CoverConfig
): string {
  const subjectRows = analysis.subjectMetrics
    .map(
      (s) => `
      <tr>
        <td>${s.subject}</td>
        <td>${s.total}</td>
        <td>${s.correct}</td>
        <td>${s.wrong}</td>
        <td>${s.blank}</td>
        <td><strong>${s.net.toFixed(2)}</strong></td>
        <td>${s.classAvgNet.toFixed(2)}</td>
        <td>${s.academyAvgNet.toFixed(2)}</td>
        <td>%${s.accuracyPct}</td>
      </tr>`
    )
    .join('');

  const topicRows = analysis.topicGaps
    .map(
      (t) => `
      <tr>
        <td>${t.subject}</td>
        <td>${t.topic} (${t.gainCode})</td>
        <td>${t.total}</td>
        <td>${t.correct}</td>
        <td>${t.wrong}</td>
        <td>${t.blank}</td>
        <td>%${t.masteryPct}</td>
        <td><strong>${t.status}</strong></td>
      </tr>`
    )
    .join('');

  return `<!doctype html>
<html lang="tr">
<head>
<meta charset="UTF-8" />
<title>${cover.academyName} — 5 Çeşit Analiz Karnesi (${analysis.studentName})</title>
<style>
  body { font-family: system-ui, -apple-system, sans-serif; color: #0f172a; background: #f8fafc; margin: 0; padding: 32px; }
  .sheet { max-width: 1020px; margin: 0 auto; background: #fff; border: 1px solid #cbd5e1; border-radius: 12px; padding: 32px; }
  h1, h2, h3 { color: #0f2747; margin-top: 0; }
  .kpis { display: grid; grid-template-columns: repeat(4, 1fr); gap: 16px; margin: 20px 0 28px; }
  .kpi { background: #f1f5f9; border: 1px solid #cbd5e1; border-radius: 8px; padding: 14px; }
  .kpi small { color: #475569; display: block; margin-bottom: 4px; }
  .kpi strong { font-size: 24px; color: #0f2747; }
  table { width: 100%; border-collapse: collapse; margin: 16px 0 28px; font-size: 13px; }
  th, td { border: 1px solid #cbd5e1; padding: 8px 10px; text-align: left; }
  th { background: #0f2747; color: #fff; }
  .footer { border-top: 2px solid #0f2747; padding-top: 16px; display: flex; justify-content: space-between; font-size: 13px; color: #475569; }
</style>
</head>
<body>
  <div class="sheet">
    <h1>${cover.academyName} — Bütüncül Sınav Analiz Karnesi</h1>
    <p><strong>Kurum Kodu:</strong> ${cover.institutionCode8 || '48291045'} · <strong>Öğrenci:</strong> ${analysis.studentName} (${analysis.studentNumber}) · <strong>Sınıf:</strong> ${analysis.classroom} · <strong>Sınav:</strong> ${analysis.examTitle}</p>
    <div class="kpis">
      <div class="kpi"><small>Toplam Net</small><strong>${analysis.totalNet} / ${analysis.totalQuestions}</strong></div>
      <div class="kpi"><small>Puan</small><strong>${analysis.estimatedScore}</strong></div>
      <div class="kpi"><small>Kurum Sırası</small><strong>${analysis.academyRank} / ${analysis.academySize} Katılımcı</strong></div>
      <div class="kpi"><small>Sınıf Sırası &amp; Dilim</small><strong>${analysis.classRank} / ${analysis.classSize} · %${(analysis.gradePercentile ?? analysis.percentile).toFixed(1)}</strong></div>
    </div>

    <h2>1 & 2. Ders ve Sınıf Karşılaştırmalı Başarı Karnesi</h2>
    <table>
      <thead><tr><th>Ders</th><th>Soru</th><th>Doğru</th><th>Yanlış</th><th>Boş</th><th>Net</th><th>Sınıf Ort.</th><th>Akademi Ort.</th><th>Başarı</th></tr></thead>
      <tbody>${subjectRows}</tbody>
    </table>

    <h2>3. Konu Bazlı Kazanım Matrisi (Tüm Konular)</h2>
    <table>
      <thead><tr><th>Ders</th><th>Konu & Kazanım</th><th>Soru</th><th>Doğru</th><th>Yanlış</th><th>Boş</th><th>Başarı</th><th>Durum</th></tr></thead>
      <tbody>${topicRows}</tbody>
    </table>

    <h2>4. Akademik Değerlendirme &amp; Çalışma Özeti</h2>
    <p>${analysis.aiCoachSummary ?? `Doğru: ${analysis.totalCorrect}, Yanlış: ${analysis.totalWrong}, Boş: ${analysis.totalBlank}. Toplam Net: ${analysis.totalNet}, Puan: ${analysis.estimatedScore}.`}</p>

    <div class="footer">
      <span><strong>${cover.academyName}</strong> · ${analysis.examTitle}${analysis.publisherName ? ` · ${analysis.publisherName}` : ''}</span>
      <span>${cover.signatureName.split(/\s+/)[0] || 'Furkan'}</span>
    </div>
  </div>
</body>
</html>`;
}

export function buildStandalonePrototypeHtml(
  analysis: ExamAnalysisResult,
  cover: CoverConfig,
  questions: ExamQuestion[]
): string {
  const themesJson = JSON.stringify(ACADEMY_THEMES);
  const analysisJson = JSON.stringify(analysis);
  const questionsJson = JSON.stringify(questions.slice(0, 120));

  return `<!doctype html>
<html lang="tr">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${cover.academyName} — Taşınabilir Akademi Sistemi</title>
  <style>
    :root { --bg: #f4f7fb; --card: #ffffff; --side: #0f2747; --text: #0f172a; --muted: #475569; --accent: #1d4ed8; --border: #dce4f0; }
    * { box-sizing: border-box; }
    body { margin: 0; font-family: system-ui, sans-serif; background: var(--bg); color: var(--text); }
    .layout { display: flex; min-height: 100vh; }
    aside { width: 250px; background: var(--side); color: #fff; padding: 24px; flex-shrink: 0; }
    main { flex: 1; padding: 28px; }
    .btn3d { background: var(--accent); color: #fff; border: 0; border-bottom: 4px solid rgba(0,0,0,0.3); padding: 10px 16px; border-radius: 8px; cursor: pointer; font-weight: 700; transition: transform .12s; }
    .btn3d:active { transform: translateY(2px); border-bottom-width: 2px; }
    .card { background: var(--card); border: 1px solid var(--border); border-radius: 12px; padding: 20px; margin-bottom: 20px; }
    .grid4 { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 16px; margin-bottom: 20px; }
    table { width: 100%; border-collapse: collapse; font-size: 14px; }
    th, td { border-bottom: 1px solid var(--border); padding: 10px; text-align: left; }
    select { padding: 8px 12px; border-radius: 8px; border: 1px solid var(--border); }
  </style>
</head>
<body>
  <div class="layout">
    <aside>
      <h2 style="margin:0 0 6px">${cover.academyName}</h2>
      <p style="margin:0 0 24px;opacity:.75;font-size:13px">Kurum: ${cover.institutionCode8 || '48291045'} · ${cover.signatureName} İmzalı</p>
      <label style="font-size:12px;display:block;margin-bottom:6px">10 Akademi Teması</label>
      <select id="themeSelect" style="width:100%;margin-bottom:20px"></select>
      <div style="font-size:12px;opacity:.85;line-height:1.5">
        <strong>Sınav:</strong> ${cover.examTitle}<br/>
        <strong>Soru Sayısı:</strong> ${questions.length}<br/>
        <strong>Süre:</strong> ${cover.durationMinutes} dk
      </div>
    </aside>
    <main>
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:20px">
        <h1 style="margin:0">${analysis.examTitle}</h1>
        <button class="btn3d" onclick="window.print()">Karneleri Yazdır</button>
      </div>
      <div class="grid4">
        <div class="card"><small>Öğrenci (${analysis.studentNumber})</small><div style="font-size:20px;font-weight:700">${analysis.studentName}</div></div>
        <div class="card"><small>Toplam Net</small><div style="font-size:24px;font-weight:800">${analysis.totalNet}</div></div>
        <div class="card"><small>Puan</small><div style="font-size:24px;font-weight:800">${analysis.estimatedScore}</div></div>
        <div class="card"><small>Kurum Sırası</small><div style="font-size:24px;font-weight:800">${analysis.academyRank} / ${analysis.academySize}</div></div>
      </div>
      <div class="card">
        <h3>Ders Bazlı Net ve Karşılaştırma</h3>
        <table id="subjTable"></table>
      </div>
      <div class="card">
        <h3>Konu Bazlı Kazanım Matrisi</h3>
        <table id="topicTable"></table>
      </div>
      <div class="card">
        <h3>Soru & Cevap Anahtarı Önizleme (${questions.length} Soru)</h3>
        <div id="qPreview" style="max-height:320px;overflow:auto;font-size:13px;line-height:1.6"></div>
      </div>
    </main>
  </div>
  <script>
    const themes = ${themesJson};
    const analysis = ${analysisJson};
    const questions = ${questionsJson};
    const sel = document.getElementById('themeSelect');
    themes.forEach(t => {
      const opt = document.createElement('option');
      opt.value = t.id;
      opt.textContent = t.name;
      sel.appendChild(opt);
    });
    sel.addEventListener('change', (e) => {
      const th = themes.find(x => x.id === e.target.value);
      if (!th) return;
      document.documentElement.style.setProperty('--bg', th.vars['--bg-canvas']);
      document.documentElement.style.setProperty('--card', th.vars['--bg-surface']);
      document.documentElement.style.setProperty('--side', th.vars['--bg-sidebar']);
      document.documentElement.style.setProperty('--text', th.vars['--text-primary']);
      document.documentElement.style.setProperty('--accent', th.vars['--accent-primary']);
      document.documentElement.style.setProperty('--border', th.vars['--border-subtle']);
    });
    const tbl = document.getElementById('subjTable');
    tbl.innerHTML = '<tr><th>Ders</th><th>Doğru</th><th>Yanlış</th><th>Boş</th><th>Net</th><th>Sınıf Ort.</th></tr>' +
      analysis.subjectMetrics.map(s => '<tr><td>'+s.subject+'</td><td>'+s.correct+'</td><td>'+s.wrong+'</td><td>'+s.blank+'</td><td><strong>'+s.net+'</strong></td><td>'+s.classAvgNet+'</td></tr>').join('');
    const tTbl = document.getElementById('topicTable');
    tTbl.innerHTML = '<tr><th>Ders</th><th>Konu</th><th>Kazanım</th><th>Doğru/Soru</th><th>Başarı</th><th>Durum</th></tr>' +
      analysis.topicGaps.map(t => '<tr><td>'+t.subject+'</td><td>'+t.topic+'</td><td>'+t.gainCode+'</td><td>'+t.correct+'/'+t.total+'</td><td><strong>%'+t.masteryPct+'</strong></td><td>'+t.status+'</td></tr>').join('');
    document.getElementById('qPreview').innerHTML = questions.map(q => '<div><strong>'+q.number+'. ['+q.subject+']</strong> '+q.stem+' <em>(Cevap: '+q.correctOption+')</em></div>').join('');
  </script>
</body>
</html>`;
}

async function renderPosterSummaryPng(
  cover: CoverConfig,
  analysis: ExamAnalysisResult
): Promise<Uint8Array> {
  const preset = getLogoPreset(cover.logoStyleId);
  const W = 1200;
  const H = 1600;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;

  const bgGrad = ctx.createLinearGradient(0, 0, W, H);
  bgGrad.addColorStop(0, preset.secondaryColor);
  bgGrad.addColorStop(1, preset.primaryColor);
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, W, H);

  ctx.strokeStyle = 'rgba(255,255,255,0.28)';
  ctx.lineWidth = 4;
  ctx.strokeRect(48, 48, W - 96, H - 96);

  drawAcademyCrestCanvas(ctx, 144, 146, 52, preset);

  ctx.textAlign = 'left';
  ctx.fillStyle = '#ffffff';
  ctx.font = '800 40px "Plus Jakarta Sans", sans-serif';
  ctx.fillText(cover.academyName.toUpperCase(), 220, 130);
  ctx.fillStyle = '#fde68a';
  ctx.font = '600 22px "DM Sans", sans-serif';
  ctx.fillText(`KURUM KODU: ${cover.institutionCode8 || '48291045'} · ÖLÇME VE ANALİZ MERKEZİ`, 220, 170);

  ctx.font = '800 58px "Plus Jakarta Sans", sans-serif';
  const titleLines = wrapTextLines(ctx, cover.examTitle.toUpperCase(), W - 200).slice(0, 4);
  let y = 380;
  for (const line of titleLines) {
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    ctx.fillText(line, 98, y + 6);
    ctx.fillStyle = '#ffffff';
    ctx.fillText(line, 92, y);
    y += 82;
  }

  ctx.fillStyle = '#e2e8f0';
  ctx.font = '500 28px "DM Sans", sans-serif';
  ctx.fillText(cover.subtitle.slice(0, 68), 92, y + 36);

  const cardY = 1020;
  ctx.fillStyle = 'rgba(15, 23, 42, 0.86)';
  ctx.fillRect(92, cardY, W - 184, 240);
  ctx.strokeStyle = preset.goldColor;
  ctx.lineWidth = 2;
  ctx.strokeRect(92, cardY, W - 184, 240);

  const specs = [
    { label: 'SORU SAYISI', val: `${cover.questionCount} Soru` },
    { label: 'SINAV SÜRESİ', val: `${cover.durationMinutes} Dakika` },
    { label: cover.isSampleDemo ? 'ÖRNEK NET / PUAN' : 'ÖĞRENCİ NET / PUAN', val: `${analysis.totalNet.toFixed(1)}n / ${analysis.estimatedScore.toFixed(0)}p` },
  ];
  specs.forEach((sp, i) => {
    const cx = 92 + ((W - 184) / 3) * (i + 0.5);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#93c5fd';
    ctx.font = '700 20px "DM Sans", sans-serif';
    ctx.fillText(sp.label, cx, cardY + 75);
    ctx.fillStyle = '#ffffff';
    ctx.font = '800 38px "Plus Jakarta Sans", sans-serif';
    ctx.fillText(sp.val, cx, cardY + 145);
  });

  draw3DFurkanSignature(ctx, 100, 1380, '#ffffff', preset.goldColor);
  ctx.textAlign = 'left';
  ctx.fillStyle = '#ffffff';
  ctx.font = '700 24px "Plus Jakarta Sans", sans-serif';
  ctx.fillText(`${cover.signatureName} · ${cover.signatureTitle}`, 360, 1440);
  ctx.fillStyle = '#fda4af';
  ctx.font = '700 18px "DM Sans", sans-serif';
  ctx.fillText(
    cover.isSampleDemo
      ? `${cover.securityNotice.slice(0, 58)} · ÖRNEKTİR`
      : cover.securityNotice.slice(0, 68),
    360,
    1480
  );

  return canvasToEncodedBytes(canvas, 'image/png');
}

async function canvasToPngBytes(canvas: HTMLCanvasElement): Promise<Uint8Array> {
  return canvasToEncodedBytes(canvas, 'image/png');
}

async function drawQrBadgeOnCanvas(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
  qrDataUrl?: string,
  caption = 'Dijital Karne QR'
): Promise<void> {
  if (!qrDataUrl) return;
  const img = await new Promise<HTMLImageElement | null>((resolve) => {
    let settled = false;
    const finish = (val: HTMLImageElement | null) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      resolve(val);
    };
    const timer = window.setTimeout(() => finish(null), 1500);
    const image = new Image();
    image.onload = () => finish(image);
    image.onerror = () => finish(null);
    image.src = qrDataUrl;
  });
  if (!img) return;

  const pad = 8;
  const labelH = 18;
  ctx.save();
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(x, y, size + pad * 2, size + pad * 2 + labelH);
  ctx.strokeStyle = '#94a3b8';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(x, y, size + pad * 2, size + pad * 2 + labelH);
  ctx.drawImage(img, x + pad, y + pad, size, size);
  ctx.fillStyle = '#0f172a';
  ctx.font = '700 10.5px "DM Sans", sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(caption, x + (size + pad * 2) / 2, y + size + pad * 2 + 12, size + pad * 2 - 6);
  ctx.restore();
}

export interface ReportPdfOptions {
  qrCodeDataUrl?: string;
  digitalKarneUrl?: string;
  previewOnly?: boolean;
}

/**
 * Profesyonel 2 Sayfalık Renkli 3D A4 PDF Öğrenci Karne Analizi (Önizleme dahil)
 */
export async function generateStudentReportCardPdfWithPreview(
  analysis: ExamAnalysisResult,
  cover: CoverConfig,
  gradeProfile: GradeProfile,
  options?: ReportPdfOptions
): Promise<{ bytes: Uint8Array; pageDataUrls: string[] }> {
  // Always resolve exact grade profile from analysis.gradeId so 5. Sınıf never displays TYT
  const effectiveProfile = getGradeProfile(analysis.gradeId ?? gradeProfile.id);
  const preset = getLogoPreset(cover.logoStyleId);
  const gradeTheme = resolveKarneGradeTheme(effectiveProfile.id);
  const shortSig = formatCompactSignatureName(cover.signatureName);
  const penaltyText =
    analysis.penaltyDivisor === 0
      ? 'Yanlış Doğruyu Götürmez'
      : `${analysis.penaltyDivisor} Yanlış 1 Doğruyu Götürür`;

  // ---------- SAYFA 1: SINIF DÜZEYİNE ÖZEL RENKLİ KARNE, DERS NET TABLOSU & GRAFİK ----------
  const c1 = document.createElement('canvas');
  c1.width = A4_W;
  c1.height = A4_H;
  const ctx1 = c1.getContext('2d')!;

  ctx1.fillStyle = '#f8fafc';
  ctx1.fillRect(0, 0, A4_W, A4_H);
  ctx1.fillStyle = '#ffffff';
  ctx1.fillRect(24, 24, A4_W - 48, A4_H - 48);
  ctx1.strokeStyle = gradeTheme.borderColor;
  ctx1.lineWidth = 4;
  ctx1.strokeRect(34, 34, A4_W - 68, A4_H - 68);

  // Grade-Differentiated Header Band
  const hGrad1 = ctx1.createLinearGradient(34, 34, A4_W - 34, 178);
  hGrad1.addColorStop(0, gradeTheme.headerStart);
  hGrad1.addColorStop(0.55, gradeTheme.headerMid);
  hGrad1.addColorStop(1, gradeTheme.headerEnd);
  ctx1.fillStyle = hGrad1;
  ctx1.fillRect(34, 34, A4_W - 68, 144);
  ctx1.fillStyle = gradeTheme.goldStripe;
  ctx1.fillRect(34, 178, A4_W - 68, 6);

  drawAcademyCrestCanvas(ctx1, 108, 106, 42, preset);

  const isSingleSubjKarne = analysis.subjectMetrics.length === 1 && analysis.totalQuestions > 0;
  ctx1.textAlign = 'left';
  ctx1.fillStyle = '#ffffff';
  ctx1.font = '800 30px "Plus Jakarta Sans", sans-serif';
  ctx1.fillText(
    gradeTheme.isLgs
      ? `${cover.academyName.toUpperCase()} — ${effectiveProfile.id === '8' ? '8. SINIF LGS KARNESİ' : '7. SINIF LGS HAZIRLIK KARNESİ'}`
      : isSingleSubjKarne
        ? `${cover.academyName.toUpperCase()} — DERS KARNE ANALİZİ`
        : `${cover.academyName.toUpperCase()} — ÖĞRENCİ KARNE ANALİZİ`,
    172,
    90,
    A4_W - 230
  );
  ctx1.fillStyle = '#e0f2fe';
  ctx1.font = '700 17.5px "DM Sans", sans-serif';
  const pubTag = analysis.publisherName?.trim() ? `Yayın: ${analysis.publisherName.trim()} · ` : '';
  ctx1.fillText(
    `${pubTag}${analysis.examTitle} · ${effectiveProfile.shortLabel} (${penaltyText})`,
    172,
    125,
    A4_W - 230
  );
  ctx1.fillStyle = '#fde68a';
  ctx1.font = '700 15px "JetBrains Mono", monospace';
  ctx1.fillText(`${gradeTheme.tierBadgeText} · TARİH: ${cover.examDate}`, 172, 155, A4_W - 230);

  // Clean Student Identity Card
  ctx1.fillStyle = 'rgba(15, 23, 42, 0.05)';
  ctx1.fillRect(62, 210, A4_W - 116, 118);
  ctx1.fillStyle = '#f8fafc';
  ctx1.fillRect(58, 206, A4_W - 116, 118);
  ctx1.fillStyle = gradeTheme.accentColor;
  ctx1.fillRect(58, 206, A4_W - 116, 4);
  ctx1.strokeStyle = '#cbd5e1';
  ctx1.lineWidth = 1.5;
  ctx1.strokeRect(58, 206, A4_W - 116, 118);

  const summaryTextMaxW = options?.qrCodeDataUrl
    ? analysis.academyRank >= 1 && analysis.academyRank <= 3 && analysis.academySize > 1
      ? A4_W - 355
      : A4_W - 275
    : A4_W - 250;
  ctx1.textAlign = 'left';
  ctx1.fillStyle = '#0f172a';
  ctx1.font = '800 28px "Plus Jakarta Sans", sans-serif';
  ctx1.fillText(analysis.studentName || 'Kayıtlı Öğrenci', 86, 248, summaryTextMaxW);
  ctx1.fillStyle = '#334155';
  ctx1.font = '600 17.5px "DM Sans", sans-serif';
  ctx1.fillText(
    `Öğrenci No: ${analysis.studentNumber || '—'}   ·   Sınıf/Şube: ${analysis.classroom}   ·   Düzey: ${effectiveProfile.shortLabel}`,
    86,
    282,
    summaryTextMaxW
  );
  ctx1.fillStyle = gradeTheme.accentColor;
  ctx1.font = '700 16px "DM Sans", sans-serif';
  ctx1.fillText(
    `Deneme: ${analysis.examTitle}${analysis.publisherName ? ` · ${analysis.publisherName}` : ''}`,
    86,
    308,
    summaryTextMaxW
  );

  if (analysis.academyRank >= 1 && analysis.academyRank <= 3 && analysis.academySize > 1) {
    drawTop3MedalCanvas(
      ctx1,
      options?.qrCodeDataUrl ? A4_W - 210 : A4_W - 116,
      265,
      32,
      analysis.academyRank as 1 | 2 | 3
    );
  }
  await drawQrBadgeOnCanvas(ctx1, A4_W - 160, 211, 80, options?.qrCodeDataUrl, 'Optik Analiz QR');

  // 4 Crisp KPI Cards: TOPLAM NET, PUAN, KURUM SIRASI, SINIF SIRASI & DİLİM (No Tahmini / No İlk Kayıt / No İlk Ölçüm)
  const kpiW = (A4_W - 116 - 48) / 4;
  const isTop3Academy = analysis.academySize > 1 && analysis.academyRank >= 1 && analysis.academyRank <= 3;
  const acadAvgScore = Number((analysis.academyAvgScore ?? analysis.estimatedScore).toFixed(1));
  const resolvedGradeRank = Math.max(1, analysis.gradeRank ?? analysis.classRank ?? 1);
  const resolvedGradeSize = Math.max(analysis.classSize || 1, analysis.gradeSize ?? analysis.classSize ?? 1);
  const resolvedGradePct = Number((analysis.gradePercentile ?? analysis.percentile ?? 50).toFixed(1));
  const kpis = [
    {
      label: 'TOPLAM NET',
      value: `${analysis.totalNet.toFixed(2)}`,
      sub: `${analysis.totalCorrect}D · ${analysis.totalWrong}Y · ${analysis.totalBlank}B`,
      bg: '#eff6ff',
      accent: '#1d4ed8',
      shadow: '#bfdbfe',
    },
    {
      label: 'PUAN',
      value: `${analysis.estimatedScore.toFixed(1)}`,
      sub: `Kurum Ort: ${acadAvgScore.toFixed(1)} · Maks: ${analysis.maxScore}`,
      bg: '#ecfdf5',
      accent: '#059669',
      shadow: '#a7f3d0',
    },
    {
      label: 'KURUM SIRASI',
      value: `${analysis.academyRank}. / ${Math.max(1, analysis.academySize)}`,
      sub: isTop3Academy
        ? `Kurum ${analysis.academyRank === 1 ? '1.si' : analysis.academyRank === 2 ? '2.si' : '3.sü'} · ${Math.max(1, analysis.academySize)} Katılımcı`
        : `${Math.max(1, analysis.academySize)} Katılımcı (Tüm Sınıflar)`,
      bg: isTop3Academy ? '#fffbeb' : '#eef2ff',
      accent: isTop3Academy ? '#d97706' : '#4338ca',
      shadow: isTop3Academy ? '#fde68a' : '#c7d2fe',
    },
    {
      label: 'SINIF SIRASI & DİLİM',
      value: `${analysis.classRank}. / ${Math.max(1, analysis.classSize)}`,
      sub: `${effectiveProfile.shortLabel}: ${resolvedGradeRank}. / ${resolvedGradeSize} · Dilim: %${resolvedGradePct}`,
      bg: '#f0fdfa',
      accent: '#0f766e',
      shadow: '#99f6e4',
    },
  ];
  kpis.forEach((k, idx) => {
    const kx = 58 + idx * (kpiW + 16);
    const ky = 346;
    ctx1.fillStyle = k.shadow;
    ctx1.fillRect(kx + 5, ky + 6, kpiW, 114);
    ctx1.fillStyle = k.bg;
    ctx1.fillRect(kx, ky, kpiW, 114);
    ctx1.fillStyle = k.accent;
    ctx1.fillRect(kx, ky, kpiW, 7);
    ctx1.strokeStyle = k.accent;
    ctx1.lineWidth = 2;
    ctx1.strokeRect(kx, ky, kpiW, 114);

    ctx1.fillStyle = '#334155';
    ctx1.font = '700 13.5px "DM Sans", sans-serif';
    ctx1.textAlign = 'left';
    ctx1.fillText(k.label, kx + 16, ky + 34);
    ctx1.fillStyle = k.accent;
    ctx1.font = '800 30px "Plus Jakarta Sans", sans-serif';
    ctx1.fillText(k.value, kx + 16, ky + 74);
    ctx1.fillStyle = '#475569';
    ctx1.font = '600 12.5px "DM Sans", sans-serif';
    ctx1.fillText(k.sub, kx + 16, ky + 100, kpiW - 28);
  });

  // Overall Exam Success Progress Bar + 5-Star Rating Banner
  const overallSuccessPct =
    analysis.totalQuestions > 0
      ? Math.max(0, Math.round((analysis.totalNet / analysis.totalQuestions) * 100))
      : 0;
  drawKarneSuccessBanner(ctx1, {
    x: 58,
    y: 476,
    w: A4_W - 116,
    h: 78,
    successPct: overallSuccessPct,
    hasExamData: analysis.totalQuestions > 0,
    title: 'SINAV BAŞARI İLERLEMESİ & YILDIZ PUANI',
  });

  // Subject Performance Table
  let y1 = 584;
  ctx1.fillStyle = '#0f172a';
  ctx1.font = '800 21px "Plus Jakarta Sans", sans-serif';
  ctx1.textAlign = 'left';
  ctx1.fillText('1. DERS BAZLI NET, İLERLEME ÇUBUĞU VE YILDIZ DEĞERLENDİRMESİ', 58, y1);
  y1 += 14;

  const colOffsets = [58, 250, 312, 376, 440, 504, 582, 682, 796, 1182];
  const headers = [
    'Ders Adı',
    'Soru',
    'Doğru',
    'Yanlış',
    'Boş',
    'Net',
    'Sınıf Ort.',
    'Kurum Ort.',
    'İlerleme, Yıldız & Durum',
  ];

  const tblGrad = ctx1.createLinearGradient(58, y1, A4_W - 58, y1 + 38);
  tblGrad.addColorStop(0, gradeTheme.headerMid);
  tblGrad.addColorStop(1, gradeTheme.headerEnd);
  ctx1.fillStyle = tblGrad;
  ctx1.fillRect(58, y1, A4_W - 116, 38);
  ctx1.fillStyle = '#ffffff';
  ctx1.font = '700 14px "DM Sans", sans-serif';
  headers.forEach((h, i) => {
    const isLeft = i === 0 || i === 8;
    ctx1.textAlign = isLeft ? 'left' : 'right';
    const tx = i === 0 ? colOffsets[0] + 14 : i === 8 ? colOffsets[8] + 12 : colOffsets[i + 1] - 10;
    ctx1.fillText(h, tx, y1 + 24);
  });
  y1 += 38;

  analysis.subjectMetrics.slice(0, 7).forEach((s, idx) => {
    const rowH = 42;
    ctx1.fillStyle = idx % 2 === 0 ? '#ffffff' : '#f8fafc';
    ctx1.fillRect(58, y1, A4_W - 116, rowH);
    ctx1.strokeStyle = '#cbd5e1';
    ctx1.lineWidth = 1;
    ctx1.strokeRect(58, y1, A4_W - 116, rowH);

    ctx1.fillStyle = '#0f172a';
    ctx1.font = '700 14.5px "DM Sans", sans-serif';
    ctx1.textAlign = 'left';
    ctx1.fillText(s.subject.slice(0, 22), colOffsets[0] + 14, y1 + 26);

    const vals = [
      String(s.total),
      String(s.correct),
      String(s.wrong),
      String(s.blank),
      s.net.toFixed(2),
      s.classAvgNet.toFixed(2),
      s.academyAvgNet.toFixed(2),
    ];
    vals.forEach((v, vi) => {
      ctx1.textAlign = 'right';
      ctx1.fillStyle =
        vi === 4 ? '#1d4ed8' : vi === 1 ? '#059669' : vi === 2 ? '#e11d48' : '#334155';
      ctx1.font = vi === 4 ? '800 14.5px "JetBrains Mono", monospace' : '600 14px "JetBrains Mono", monospace';
      ctx1.fillText(v, colOffsets[vi + 2] - 10, y1 + 26);
    });

    const subjVisual = resolveSubjectProgressVisual(s.accuracyPct, s.total > 0);
    drawInlineProgressBar(ctx1, {
      x: colOffsets[8] + 12,
      y: y1 + 7,
      w: 118,
      h: 9,
      pct: s.accuracyPct,
      visual: subjVisual,
    });
    ctx1.textAlign = 'left';
    ctx1.fillStyle = subjVisual.accentColor;
    ctx1.font = '800 13px "JetBrains Mono", monospace';
    ctx1.fillText(`%${s.accuracyPct}`, colOffsets[8] + 138, y1 + 16);

    drawStarRatingRow(ctx1, {
      x: colOffsets[8] + 12,
      cy: y1 + 31,
      stars: subjVisual.stars,
      maxStars: 5,
      radius: 5.5,
      gap: 3,
      fillColor: subjVisual.starFillColor,
      emptyColor: subjVisual.starEmptyColor,
      label: `${subjVisual.stars}/5`,
      labelColor: '#475569',
      labelFont: '700 11.5px "JetBrains Mono", monospace',
    });

    drawTierPillBadge(ctx1, {
      x: colOffsets[9] - 172,
      y: y1 + 10,
      w: 160,
      h: 22,
      visual: subjVisual,
      text: subjVisual.label.toUpperCase(),
      fontSize: 10.5,
    });

    y1 += rowH;
  });

  // LGS Sözel / Sayısal Section Subtotal Strip for 7th & 8th Grades
  if (gradeTheme.isLgs) {
    const lgsSections = computeLgsSectionBreakdown(analysis.subjectMetrics);
    if (lgsSections.hasBoth) {
      y1 += 10;
      const secW = (A4_W - 116 - 16) / 2;
      const boxes = [
        {
          title: 'LGS SÖZEL BÖLÜM TOPLAMI',
          data: lgsSections.sozel,
          bg: '#eff6ff',
          border: '#1d4ed8',
        },
        {
          title: 'LGS SAYISAL BÖLÜM TOPLAMI',
          data: lgsSections.sayisal,
          bg: '#fef2f2',
          border: '#991b1b',
        },
      ];
      boxes.forEach((b, bi) => {
        const bx = 58 + bi * (secW + 16);
        ctx1.fillStyle = b.bg;
        ctx1.fillRect(bx, y1, secW, 44);
        ctx1.strokeStyle = b.border;
        ctx1.lineWidth = 1.5;
        ctx1.strokeRect(bx, y1, secW, 44);
        ctx1.textAlign = 'left';
        ctx1.fillStyle = b.border;
        ctx1.font = '800 12.5px "Plus Jakarta Sans", sans-serif';
        ctx1.fillText(b.title, bx + 14, y1 + 18);
        ctx1.fillStyle = '#0f172a';
        ctx1.font = '700 13px "JetBrains Mono", monospace';
        ctx1.fillText(
          `${b.data.total} Soru · ${b.data.correct}D ${b.data.wrong}Y ${b.data.blank}B · ${b.data.net.toFixed(2)} Net`,
          bx + 14,
          y1 + 36
        );
      });
      y1 += 48;
    }
  }

  // Bar Chart Comparison: Single-Subject Topic Mastery OR Multi-Subject vs Kurum Ortalaması
  y1 += 24;
  ctx1.fillStyle = '#0f172a';
  ctx1.font = '800 20px "Plus Jakarta Sans", sans-serif';
  ctx1.textAlign = 'left';
  ctx1.fillText(
    isSingleSubjKarne
      ? `2. ${analysis.subjectMetrics[0].subject.toLocaleUpperCase('tr-TR')} KONU BAZLI KAZANIM PERFORMANSI`
      : '2. ÖĞRENCİ NETİ VS KURUM ORTALAMASI GRAFİĞİ',
    58,
    y1
  );
  y1 += 14;

  const chartRowCount = isSingleSubjKarne
    ? Math.max(1, Math.min(6, analysis.topicGaps.length))
    : Math.max(1, Math.min(6, analysis.subjectMetrics.length));
  const chartBoxH = Math.min(260, 42 + chartRowCount * 36);
  ctx1.fillStyle = '#f8fafc';
  ctx1.fillRect(58, y1, A4_W - 116, chartBoxH);
  ctx1.strokeStyle = '#93c5fd';
  ctx1.lineWidth = 2;
  ctx1.strokeRect(58, y1, A4_W - 116, chartBoxH);

  if (isSingleSubjKarne) {
    ctx1.fillStyle = '#0d9488';
    ctx1.fillRect(76, y1 + 12, 16, 12);
    ctx1.fillStyle = '#334155';
    ctx1.font = '600 13.5px "DM Sans", sans-serif';
    ctx1.fillText('Konu Hakimiyeti (%)', 100, y1 + 23);

    const subjPalette = ['#2563eb', '#0d9488', '#7c3aed', '#d97706', '#e11d48', '#0284c7'];
    analysis.topicGaps.slice(0, 6).forEach((t, idx) => {
      const ry = y1 + 40 + idx * 36;
      const barColor =
        t.status === 'Tam Hakimiyet'
          ? '#10b981'
          : t.status === 'Geliştirilmeli'
            ? '#f59e0b'
            : subjPalette[idx % subjPalette.length];
      ctx1.fillStyle = '#0f172a';
      ctx1.font = '700 13px "DM Sans", sans-serif';
      ctx1.textAlign = 'left';
      ctx1.fillText(t.topic.slice(0, 26), 76, ry + 18);

      const barStart = 320;
      const barMaxW = 680;
      const fillW = Math.max(8, (Math.max(0, Math.min(100, t.masteryPct)) / 100) * barMaxW);
      ctx1.fillStyle = '#e2e8f0';
      ctx1.fillRect(barStart, ry + 6, barMaxW, 13);
      ctx1.fillStyle = barColor;
      ctx1.fillRect(barStart, ry + 6, fillW, 13);

      ctx1.textAlign = 'right';
      ctx1.fillStyle = '#0f172a';
      ctx1.font = '700 13px "JetBrains Mono", monospace';
      ctx1.fillText(`${t.correct}/${t.total} (%${t.masteryPct})`, A4_W - 76, ry + 18);
    });
  } else {
    ctx1.fillStyle = '#1d4ed8';
    ctx1.fillRect(76, y1 + 12, 16, 12);
    ctx1.fillStyle = '#334155';
    ctx1.font = '600 13.5px "DM Sans", sans-serif';
    ctx1.fillText('Öğrenci Neti', 100, y1 + 23);

    ctx1.fillStyle = '#10b981';
    ctx1.fillRect(220, y1 + 12, 16, 12);
    ctx1.fillStyle = '#334155';
    ctx1.fillText('Kurum Ortalaması', 244, y1 + 23);

    const subjPalette = ['#2563eb', '#0d9488', '#7c3aed', '#d97706', '#e11d48', '#0284c7'];
    const maxSubjQ = Math.max(1, ...analysis.subjectMetrics.map((s) => s.total));
    analysis.subjectMetrics.slice(0, 6).forEach((s, idx) => {
      const ry = y1 + 40 + idx * 36;
      const barColor = subjPalette[idx % subjPalette.length];
      ctx1.fillStyle = '#0f172a';
      ctx1.font = '700 13.5px "DM Sans", sans-serif';
      ctx1.textAlign = 'left';
      ctx1.fillText(s.subject.slice(0, 22), 76, ry + 16);

      const barStart = 290;
      const barMaxW = 720;
      const stuW = Math.max(8, (Math.max(0, s.net) / maxSubjQ) * barMaxW);
      const avgW = Math.max(8, (Math.max(0, s.academyAvgNet) / maxSubjQ) * barMaxW);

      ctx1.fillStyle = '#e2e8f0';
      ctx1.fillRect(barStart, ry + 2, barMaxW, 11);
      ctx1.fillStyle = barColor;
      ctx1.fillRect(barStart, ry + 2, stuW, 11);

      ctx1.fillStyle = '#e2e8f0';
      ctx1.fillRect(barStart, ry + 17, barMaxW, 8);
      ctx1.fillStyle = '#10b981';
      ctx1.fillRect(barStart, ry + 17, avgW, 8);

      ctx1.textAlign = 'right';
      ctx1.fillStyle = '#0f172a';
      ctx1.font = '700 13px "JetBrains Mono", monospace';
      ctx1.fillText(`${s.net.toFixed(1)} / Ort: ${s.academyAvgNet.toFixed(1)}`, A4_W - 76, ry + 16);
    });
  }

  // Difficulty & Error Type Colorful 3D Cards
  const bottomBlockY = Math.min(Math.max(y1 + chartBoxH + 18, 1290), A4_H - 90 - 252);
  const halfW = (A4_W - 116 - 20) / 2;

  ctx1.fillStyle = '#dbeafe';
  ctx1.fillRect(63, bottomBlockY + 5, halfW, 244);
  ctx1.fillStyle = '#eff6ff';
  ctx1.fillRect(58, bottomBlockY, halfW, 244);
  ctx1.strokeStyle = '#3b82f6';
  ctx1.lineWidth = 2;
  ctx1.strokeRect(58, bottomBlockY, halfW, 244);
  ctx1.textAlign = 'left';
  ctx1.fillStyle = '#1e3a8a';
  ctx1.font = '800 18px "Plus Jakarta Sans", sans-serif';
  ctx1.fillText('3. ZORLUK DÜZEYİ BAŞARISI', 78, bottomBlockY + 34);

  const diffColors = ['#10b981', '#2563eb', '#f59e0b'];
  analysis.difficultyMetrics.forEach((d, idx) => {
    const dy = bottomBlockY + 68 + idx * 54;
    const dc = diffColors[idx % diffColors.length];
    ctx1.fillStyle = '#0f172a';
    ctx1.font = '700 15px "DM Sans", sans-serif';
    ctx1.textAlign = 'left';
    ctx1.fillText(`${d.difficulty} (${d.correct}D / ${d.total} Soru)`, 78, dy);
    ctx1.textAlign = 'right';
    ctx1.fillStyle = dc;
    ctx1.fillText(`%${d.successPct}`, 58 + halfW - 22, dy);

    ctx1.fillStyle = '#dbeafe';
    ctx1.fillRect(78, dy + 10, halfW - 44, 12);
    ctx1.fillStyle = dc;
    ctx1.fillRect(78, dy + 10, ((halfW - 44) * d.successPct) / 100, 12);
  });

  const rightX = 58 + halfW + 20;
  ctx1.fillStyle = '#fecdd3';
  ctx1.fillRect(rightX + 5, bottomBlockY + 5, halfW, 244);
  ctx1.fillStyle = '#fff1f2';
  ctx1.fillRect(rightX, bottomBlockY, halfW, 244);
  ctx1.strokeStyle = '#e11d48';
  ctx1.lineWidth = 2;
  ctx1.strokeRect(rightX, bottomBlockY, halfW, 244);
  ctx1.textAlign = 'left';
  ctx1.fillStyle = '#9f1239';
  ctx1.font = '800 18px "Plus Jakarta Sans", sans-serif';
  ctx1.fillText('4. HATA TİPİ VE ÇELDİRİCİ DAĞILIMI', rightX + 20, bottomBlockY + 34);

  const errEntries = Object.entries(analysis.errorBreakdown);
  const errDenom = Math.max(1, analysis.totalWrong + analysis.totalBlank);
  errEntries.slice(0, 4).forEach(([label, count], idx) => {
    const dy = bottomBlockY + 68 + idx * 42;
    const pct = Math.round((count / errDenom) * 100);
    ctx1.fillStyle = '#0f172a';
    ctx1.font = '600 14.5px "DM Sans", sans-serif';
    ctx1.textAlign = 'left';
    ctx1.fillText(label, rightX + 20, dy);
    ctx1.textAlign = 'right';
    ctx1.fillStyle = '#be123c';
    ctx1.fillText(`${count} soru (%${pct})`, rightX + halfW - 22, dy);

    ctx1.fillStyle = '#ffe4e6';
    ctx1.fillRect(rightX + 20, dy + 8, halfW - 42, 10);
    ctx1.fillStyle = '#e11d48';
    ctx1.fillRect(rightX + 20, dy + 8, ((halfW - 42) * pct) / 100, 10);
  });

  // Clean Minimal Footer Page 1 (Kurum Adı · Deneme Adı)
  ctx1.fillStyle = '#0f172a';
  ctx1.fillRect(34, A4_H - 90, A4_W - 68, 56);
  ctx1.fillStyle = '#ffffff';
  ctx1.font = '700 15.5px "DM Sans", sans-serif';
  ctx1.textAlign = 'center';
  ctx1.fillText(
    `${cover.academyName} · ${analysis.examTitle}${analysis.publisherName ? ` · ${analysis.publisherName}` : ''} · Sayfa 1 / 2`,
    A4_W / 2,
    A4_H - 56
  );

  // ---------- SAYFA 2: KONU BAZLI KAZANIM MATRİSİ, ÇALIŞMA PLANI & KÜÇÜK İMZA ----------
  const c2 = document.createElement('canvas');
  c2.width = A4_W;
  c2.height = A4_H;
  const ctx2 = c2.getContext('2d')!;

  ctx2.fillStyle = '#ffffff';
  ctx2.fillRect(0, 0, A4_W, A4_H);
  ctx2.strokeStyle = gradeTheme.borderColor;
  ctx2.lineWidth = 4;
  ctx2.strokeRect(34, 34, A4_W - 68, A4_H - 68);

  const hGrad2 = ctx2.createLinearGradient(34, 34, A4_W - 34, 120);
  hGrad2.addColorStop(0, gradeTheme.headerStart);
  hGrad2.addColorStop(0.55, gradeTheme.headerMid);
  hGrad2.addColorStop(1, gradeTheme.headerEnd);
  ctx2.fillStyle = hGrad2;
  ctx2.fillRect(34, 34, A4_W - 68, 86);
  drawAcademyCrestCanvas(ctx2, 88, 77, 28, preset);

  ctx2.textAlign = 'left';
  ctx2.fillStyle = '#ffffff';
  ctx2.font = '800 24px "Plus Jakarta Sans", sans-serif';
  ctx2.fillText(`${(analysis.studentName || 'ÖĞRENCİ').toUpperCase()} — KONU BAZLI KAZANIM MATRİSİ`, 134, 72, A4_W - 190);
  ctx2.fillStyle = '#fde68a';
  ctx2.font = '700 14.5px "JetBrains Mono", monospace';
  ctx2.fillText(
    `${cover.academyName} · ${analysis.examTitle} · ${effectiveProfile.shortLabel} (${analysis.classroom})`,
    134,
    100,
    A4_W - 190
  );

  let y2 = 160;
  ctx2.fillStyle = gradeTheme.headerMid;
  ctx2.font = '800 21px "Plus Jakarta Sans", sans-serif';
  ctx2.fillText('5. KONU BAZLI KAZANIM MATRİSİ (ÖNCELİKLİ SIRALAMA)', 58, y2);
  y2 += 16;

  const tCols = [58, 225, 535, 635, 690, 745, 800, 855, 1020, 1182];
  const tHeaders = ['Ders', 'Konu / Kazanım', 'Kod', 'Soru', 'D', 'Y', 'B', 'İlerleme %', 'Başarı Durumu'];
  ctx2.fillStyle = gradeTheme.headerMid;
  ctx2.fillRect(58, y2, A4_W - 116, 38);
  ctx2.fillStyle = '#ffffff';
  ctx2.font = '700 13.5px "DM Sans", sans-serif';
  tHeaders.forEach((h, idx) => {
    const alignRight = idx >= 3 && idx <= 6;
    ctx2.textAlign = alignRight ? 'right' : 'left';
    const tx = alignRight ? tCols[idx + 1] - 10 : tCols[idx] + 10;
    ctx2.fillText(h, tx, y2 + 24);
  });
  y2 += 38;

  const sortedTopics = [...analysis.topicGaps]
    .sort((a, b) => a.masteryPct - b.masteryPct)
    .slice(0, 18);

  sortedTopics.forEach((t, idx) => {
    const rowH = 36;
    ctx2.fillStyle = idx % 2 === 0 ? '#ffffff' : '#f8fafc';
    ctx2.fillRect(58, y2, A4_W - 116, rowH);
    ctx2.strokeStyle = '#e2e8f0';
    ctx2.lineWidth = 1;
    ctx2.strokeRect(58, y2, A4_W - 116, rowH);

    ctx2.textAlign = 'left';
    ctx2.fillStyle = '#0f172a';
    ctx2.font = '700 13px "DM Sans", sans-serif';
    ctx2.fillText(t.subject.slice(0, 18), tCols[0] + 10, y2 + 23);
    ctx2.font = '500 13px "DM Sans", sans-serif';
    ctx2.fillText(t.topic.slice(0, 38), tCols[1] + 10, y2 + 23);
    ctx2.fillStyle = '#64748b';
    ctx2.font = '600 12.5px "JetBrains Mono", monospace';
    ctx2.fillText(t.gainCode.slice(0, 12), tCols[2] + 10, y2 + 23);

    const nums = [String(t.total), String(t.correct), String(t.wrong), String(t.blank)];
    nums.forEach((nv, ni) => {
      ctx2.textAlign = 'right';
      ctx2.fillStyle = ni === 1 ? '#047857' : ni === 2 ? '#be123c' : '#0f172a';
      ctx2.font = '700 13px "JetBrains Mono", monospace';
      ctx2.fillText(nv, tCols[ni + 4] - 10, y2 + 23);
    });

    const topicVisual = resolveTopicProgressVisual(t.masteryPct);
    drawInlineProgressBar(ctx2, {
      x: tCols[7] + 10,
      y: y2 + 13,
      w: 92,
      h: 9,
      pct: t.masteryPct,
      visual: topicVisual,
    });
    ctx2.textAlign = 'right';
    ctx2.fillStyle = topicVisual.accentColor;
    ctx2.font = '800 13px "JetBrains Mono", monospace';
    ctx2.fillText(`%${t.masteryPct}`, tCols[8] - 10, y2 + 22);

    drawTierPillBadge(ctx2, {
      x: tCols[8] + 10,
      y: y2 + 7,
      w: 142,
      h: 22,
      visual: topicVisual,
      text: topicVisual.label.toUpperCase(),
      fontSize: 9.8,
    });

    y2 += rowH;
  });

  // Academic Coach Evaluation & Action Plan
  const coachY = Math.max(y2 + 30, 910);
  ctx2.fillStyle = '#f8fafc';
  ctx2.fillRect(58, coachY, A4_W - 116, 370);
  ctx2.strokeStyle = gradeTheme.borderColor;
  ctx2.lineWidth = 2.5;
  ctx2.strokeRect(58, coachY, A4_W - 116, 370);

  ctx2.textAlign = 'left';
  ctx2.fillStyle = gradeTheme.headerMid;
  ctx2.font = '800 20px "Plus Jakarta Sans", sans-serif';
  ctx2.fillText('6. SINAV DEĞERLENDİRMESİ VE ÇALIŞMA PLANI', 82, coachY + 42);

  const strongest = [...analysis.subjectMetrics].sort((a, b) => b.accuracyPct - a.accuracyPct)[0];
  const weakest = [...analysis.subjectMetrics].sort((a, b) => a.accuracyPct - b.accuracyPct)[0];
  const criticalList = analysis.topicGaps.filter((t) => t.status === 'Kritik Eksik').slice(0, 3);
  const coachBody =
    analysis.aiCoachSummary ||
    `${analysis.studentName || 'Öğrencimiz'}, ${analysis.examTitle} (${effectiveProfile.shortLabel}) sınavında ${analysis.totalQuestions} soruda ${analysis.totalCorrect} doğru, ${analysis.totalWrong} yanlış, ${analysis.totalBlank} boş ile ${analysis.totalNet.toFixed(2)} net ve ${analysis.estimatedScore.toFixed(1)} puan elde etti. Kurum sırası ${analysis.academyRank}/${Math.max(1, analysis.academySize)}, sınıf sırası ${analysis.classRank}/${Math.max(1, analysis.classSize)} (yüzdelik dilim %${resolvedGradePct}) olarak hesaplandı. En güçlü alan %${strongest?.accuracyPct ?? 0} ile ${strongest?.subject ?? 'Türkçe'} olurken; ${weakest?.subject ?? 'Matematik'} (%${weakest?.accuracyPct ?? 0}) alanında öncelikli tekrar planı önerilmektedir. Öncelikli konular: ${criticalList.map((t) => t.topic).join(', ') || 'Temel kazanım tekrarları'}.`;

  ctx2.fillStyle = '#1e293b';
  ctx2.font = '500 17px "DM Sans", sans-serif';
  let cy = coachY + 82;
  const paragraphs = coachBody.split(/\n+/);
  for (const para of paragraphs) {
    const lines = wrapTextLines(ctx2, para, A4_W - 168);
    for (const ln of lines) {
      if (cy < coachY + 345) {
        ctx2.fillText(ln, 82, cy);
        cy += 27;
      }
    }
    cy += 8;
  }

  // Subtle Bottom Area: Kurum + Deneme Adı + QR + Compact Short Signature
  const sigY = 1385;
  ctx2.textAlign = 'left';
  ctx2.fillStyle = gradeTheme.headerMid;
  ctx2.font = '700 18px "Plus Jakarta Sans", sans-serif';
  ctx2.fillText(`${cover.academyName}`, 68, sigY + 42);
  ctx2.fillStyle = '#475569';
  ctx2.font = '600 15px "DM Sans", sans-serif';
  ctx2.fillText(
    `${analysis.examTitle}${analysis.publisherName ? ` · ${analysis.publisherName}` : ''} · ${cover.examDate}`,
    68,
    sigY + 70
  );

  await drawQrBadgeOnCanvas(
    ctx2,
    A4_W - 430,
    sigY - 6,
    84,
    options?.qrCodeDataUrl,
    'Optik Analiz QR'
  );

  draw3DFurkanSignature(ctx2, A4_W - 235, sigY + 6, '#0f172a', '#f59e0b', 0.52);
  ctx2.textAlign = 'center';
  ctx2.fillStyle = '#475569';
  ctx2.font = '700 14px "DM Sans", sans-serif';
  ctx2.fillText(shortSig, A4_W - 170, sigY + 78);

  ctx2.fillStyle = '#0f172a';
  ctx2.fillRect(34, A4_H - 90, A4_W - 68, 56);
  ctx2.fillStyle = '#ffffff';
  ctx2.font = '700 15.5px "DM Sans", sans-serif';
  ctx2.fillText(
    `${cover.academyName} · ${analysis.examTitle}${analysis.publisherName ? ` · ${analysis.publisherName}` : ''} · Sayfa 2 / 2`,
    A4_W / 2,
    A4_H - 56
  );

  if (options?.previewOnly) {
    return {
      bytes: new Uint8Array(0),
      pageDataUrls: [c1.toDataURL('image/jpeg', 0.92), c2.toDataURL('image/jpeg', 0.92)],
    };
  }
  const pageDataUrls = [c1.toDataURL('image/png'), c2.toDataURL('image/png')];
  const pdfDoc = await PDFDocument.create();
  for (const dataUrl of pageDataUrls) {
    const pngBytes = dataUrlToUint8Array(dataUrl);
    const img = await pdfDoc.embedPng(pngBytes);
    const page = pdfDoc.addPage([595.28, 841.89]);
    page.drawImage(img, { x: 0, y: 0, width: 595.28, height: 841.89 });
  }
  return { bytes: await pdfDoc.save(), pageDataUrls };
}

/**
 * Profesyonel 2 Sayfalık Renkli 3D A4 PDF Öğrenci Karne Analizi
 */
export async function generateStudentReportCardPdf(
  analysis: ExamAnalysisResult,
  cover: CoverConfig,
  gradeProfile: GradeProfile,
  options?: ReportPdfOptions
): Promise<Uint8Array> {
  const { bytes } = await generateStudentReportCardPdfWithPreview(
    analysis,
    cover,
    gradeProfile,
    options
  );
  return bytes;
}

/**
 * Kurum Listesi Profesyonel A4 PDF Çıktısı
 */
export async function generateInstitutionsListPdf(
  institutions: Institution[],
  students: StudentRecord[],
  cover: CoverConfig
): Promise<Uint8Array> {
  const preset = getLogoPreset(cover.logoStyleId);
  const perPage = 24;
  const totalPages = Math.max(1, Math.ceil(institutions.length / perPage));
  const pdfDoc = await PDFDocument.create();

  for (let p = 0; p < totalPages; p++) {
    const slice = institutions.slice(p * perPage, (p + 1) * perPage);
    const canvas = document.createElement('canvas');
    canvas.width = A4_W;
    canvas.height = A4_H;
    const ctx = canvas.getContext('2d')!;

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, A4_W, A4_H);
    ctx.strokeStyle = preset.secondaryColor;
    ctx.lineWidth = 4;
    ctx.strokeRect(36, 36, A4_W - 72, A4_H - 72);

    const hGrad = ctx.createLinearGradient(36, 36, A4_W - 36, 152);
    hGrad.addColorStop(0, preset.secondaryColor);
    hGrad.addColorStop(1, preset.primaryColor);
    ctx.fillStyle = hGrad;
    ctx.fillRect(36, 36, A4_W - 72, 116);
    drawAcademyCrestCanvas(ctx, 102, 94, 34, preset);

    ctx.textAlign = 'left';
    ctx.fillStyle = '#ffffff';
    ctx.font = '800 28px "Plus Jakarta Sans", sans-serif';
    ctx.fillText(`${cover.academyName.toUpperCase()} — KAYITLI KURUMLAR LİSTESİ`, 156, 86);
    ctx.fillStyle = '#fde68a';
    ctx.font = '700 16px "DM Sans", sans-serif';
    ctx.fillText(
      `Toplam ${institutions.length} Kurum · 8 Haneli Lisans & Giriş Kodları · Sayfa ${p + 1}/${totalPages}`,
      156,
      122
    );

    let y = 188;
    const cols = [58, 120, 320, 770, 940, 1070, 1182];
    const heads = ['#', 'Kurum Kodu (8H)', 'Kurum Adı', 'Şehir', 'Öğrenci', 'Kayıt Tarihi'];
    ctx.fillStyle = preset.secondaryColor;
    ctx.fillRect(58, y, A4_W - 116, 42);
    ctx.fillStyle = '#ffffff';
    ctx.font = '700 15px "DM Sans", sans-serif';
    heads.forEach((h, i) => {
      ctx.textAlign = i === 4 ? 'right' : 'left';
      ctx.fillText(h, i === 4 ? cols[5] - 12 : cols[i] + 10, y + 26);
    });
    y += 42;

    slice.forEach((inst, idx) => {
      const rowH = 52;
      const stuCount = students.filter((s) => s.institutionId === inst.id).length;
      ctx.fillStyle = idx % 2 === 0 ? '#ffffff' : '#f8fafc';
      ctx.fillRect(58, y, A4_W - 116, rowH);
      ctx.strokeStyle = '#e2e8f0';
      ctx.strokeRect(58, y, A4_W - 116, rowH);

      ctx.textAlign = 'left';
      ctx.fillStyle = '#64748b';
      ctx.font = '700 15px "JetBrains Mono", monospace';
      ctx.fillText(String(p * perPage + idx + 1), cols[0] + 12, y + 32);

      ctx.fillStyle = preset.primaryColor;
      ctx.font = '800 16px "JetBrains Mono", monospace';
      ctx.fillText(inst.code8, cols[1] + 10, y + 32);

      ctx.fillStyle = '#0f172a';
      ctx.font = '700 16px "DM Sans", sans-serif';
      ctx.fillText(inst.name.slice(0, 34), cols[2] + 10, y + 32);

      ctx.fillStyle = '#334155';
      ctx.font = '600 15px "DM Sans", sans-serif';
      ctx.fillText(inst.city.slice(0, 14), cols[3] + 10, y + 32);

      ctx.textAlign = 'right';
      ctx.fillStyle = '#0f172a';
      ctx.font = '700 15px "JetBrains Mono", monospace';
      ctx.fillText(String(stuCount), cols[5] - 12, y + 32);

      ctx.textAlign = 'left';
      ctx.fillStyle = '#64748b';
      ctx.font = '600 14px "DM Sans", sans-serif';
      ctx.fillText(inst.createdAt, cols[5] + 12, y + 32);
      y += rowH;
    });

    draw3DFurkanSignature(ctx, A4_W - 220, A4_H - 175, preset.secondaryColor, preset.goldColor, 0.5);
    ctx.fillStyle = preset.secondaryColor;
    ctx.fillRect(36, A4_H - 92, A4_W - 72, 56);
    ctx.fillStyle = '#ffffff';
    ctx.font = '700 15px "DM Sans", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(
      `${cover.academyName} · Kurum Listesi · Sayfa ${p + 1}/${totalPages}`,
      A4_W / 2,
      A4_H - 58
    );

    const img = await pdfDoc.embedPng(await canvasToPngBytes(canvas));
    const page = pdfDoc.addPage([595.28, 841.89]);
    page.drawImage(img, { x: 0, y: 0, width: 595.28, height: 841.89 });
  }

  return pdfDoc.save();
}

/**
 * Öğrenci Listesi Profesyonel A4 PDF Çıktısı
 */
export async function generateStudentsListPdf(
  students: StudentRecord[],
  activeInstitution: Institution,
  cover: CoverConfig
): Promise<Uint8Array> {
  const preset = getLogoPreset(cover.logoStyleId);
  const perPage = 24;
  const totalPages = Math.max(1, Math.ceil(students.length / perPage));
  const pdfDoc = await PDFDocument.create();

  for (let p = 0; p < totalPages; p++) {
    const slice = students.slice(p * perPage, (p + 1) * perPage);
    const canvas = document.createElement('canvas');
    canvas.width = A4_W;
    canvas.height = A4_H;
    const ctx = canvas.getContext('2d')!;

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, A4_W, A4_H);
    ctx.strokeStyle = preset.secondaryColor;
    ctx.lineWidth = 4;
    ctx.strokeRect(36, 36, A4_W - 72, A4_H - 72);

    const hGrad = ctx.createLinearGradient(36, 36, A4_W - 36, 152);
    hGrad.addColorStop(0, preset.secondaryColor);
    hGrad.addColorStop(1, preset.primaryColor);
    ctx.fillStyle = hGrad;
    ctx.fillRect(36, 36, A4_W - 72, 116);
    drawAcademyCrestCanvas(ctx, 102, 94, 34, preset);

    ctx.textAlign = 'left';
    ctx.fillStyle = '#ffffff';
    ctx.font = '800 28px "Plus Jakarta Sans", sans-serif';
    ctx.fillText(`${activeInstitution.name.toUpperCase()} — ÖĞRENCİ KÜTÜĞÜ`, 156, 86);
    ctx.fillStyle = '#fde68a';
    ctx.font = '700 16px "DM Sans", sans-serif';
    ctx.fillText(
      `Kurum Kodu: ${activeInstitution.code8} · Toplam ${students.length} Öğrenci · Sayfa ${p + 1}/${totalPages}`,
      156,
      122
    );

    let y = 188;
    const cols = [58, 116, 290, 620, 860, 1055, 1182];
    const heads = ['#', 'Öğrenci No (8H)', 'Adı Soyadı', 'Sınıf / Sınav Düzeyi', 'Şube', 'Kayıt Tarihi'];
    ctx.fillStyle = preset.secondaryColor;
    ctx.fillRect(58, y, A4_W - 116, 42);
    ctx.fillStyle = '#ffffff';
    ctx.font = '700 15px "DM Sans", sans-serif';
    heads.forEach((h, i) => {
      ctx.textAlign = 'left';
      ctx.fillText(h, cols[i] + 10, y + 26);
    });
    y += 42;

    slice.forEach((stu, idx) => {
      const rowH = 52;
      const gradeLabel = getGradeProfile(stu.gradeId).shortLabel;
      ctx.fillStyle = idx % 2 === 0 ? '#ffffff' : '#f8fafc';
      ctx.fillRect(58, y, A4_W - 116, rowH);
      ctx.strokeStyle = '#e2e8f0';
      ctx.strokeRect(58, y, A4_W - 116, rowH);

      ctx.textAlign = 'left';
      ctx.fillStyle = '#64748b';
      ctx.font = '700 15px "JetBrains Mono", monospace';
      ctx.fillText(String(p * perPage + idx + 1), cols[0] + 10, y + 32);

      ctx.fillStyle = preset.primaryColor;
      ctx.font = '800 16px "JetBrains Mono", monospace';
      ctx.fillText(stu.studentNumber8, cols[1] + 10, y + 32);

      ctx.fillStyle = '#0f172a';
      drawFittedSingleLineText(
        ctx,
        stu.fullName,
        cols[2] + 10,
        y + 32,
        cols[3] - cols[2] - 18,
        '700',
        '"DM Sans", sans-serif',
        16,
        11
      );

      ctx.fillStyle = '#047857';
      ctx.font = '700 15px "DM Sans", sans-serif';
      ctx.fillText(gradeLabel, cols[3] + 10, y + 32);

      ctx.fillStyle = '#334155';
      ctx.font = '600 15px "DM Sans", sans-serif';
      ctx.fillText(stu.classroom.slice(0, 16), cols[4] + 10, y + 32);

      ctx.fillStyle = '#64748b';
      ctx.font = '600 14px "DM Sans", sans-serif';
      ctx.fillText(stu.createdAt, cols[5] + 10, y + 32);
      y += rowH;
    });

    draw3DFurkanSignature(ctx, A4_W - 220, A4_H - 175, preset.secondaryColor, preset.goldColor, 0.5);
    ctx.fillStyle = preset.secondaryColor;
    ctx.fillRect(36, A4_H - 92, A4_W - 72, 56);
    ctx.fillStyle = '#ffffff';
    ctx.font = '700 15px "DM Sans", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(
      `${activeInstitution.name} · Öğrenci Listesi · Sayfa ${p + 1}/${totalPages}`,
      A4_W / 2,
      A4_H - 58
    );

    const img = await pdfDoc.embedPng(await canvasToPngBytes(canvas));
    const page = pdfDoc.addPage([595.28, 841.89]);
    page.drawImage(img, { x: 0, y: 0, width: 595.28, height: 841.89 });
  }

  return pdfDoc.save();
}

export async function generateCompleteSystemZip(params: {
  cover: CoverConfig;
  questions: ExamQuestion[];
  baseQuestions?: ExamQuestion[];
  orderSeed?: number;
  analysis: ExamAnalysisResult;
  uploadedPdfBytes?: Uint8Array | null;
  pdfStripOptions?: PdfUploadStripOptions;
  optionCount: 4 | 5;
  gradeProfile?: GradeProfile;
  studentName?: string;
  studentNumber8?: string;
  classroom?: string;
}): Promise<Blob> {
  const zip = new JSZip();
  const sourceBase = params.baseQuestions && params.baseQuestions.length > 0 ? params.baseQuestions : params.questions;
  const orderSeed = params.orderSeed ?? 0;

  const bookletPdf = await generateBookletPdf(
    params.cover,
    params.questions,
    params.uploadedPdfBytes,
    params.pdfStripOptions
  );
  const opticalPdf = await generateOpticalSheetPdf(
    params.cover,
    Math.max(params.questions.length, 120),
    params.optionCount,
    {
      gradeProfile: params.gradeProfile,
      studentName: params.studentName || params.analysis.studentName,
      studentNumber8: params.studentNumber8 || params.analysis.studentNumber,
      institutionCode8: params.cover.institutionCode8,
      classroom: params.classroom || params.analysis.classroom,
    }
  );
  const posterPng = await renderPosterSummaryPng(params.cover, params.analysis);
  const activeProfile = params.gradeProfile ?? getGradeProfile(params.analysis.gradeId);
  const reportCardPdf = await generateStudentReportCardPdf(
    params.analysis,
    params.cover,
    activeProfile
  );

  const csvRows = [
    'SoruNo,Ders,Konu,KazanimKodu,Zorluk,DogruCevap,Kaynak',
    ...params.questions.map(
      (q) =>
        `${q.number},"${q.subject}","${q.topic}","${q.gainCode}","${q.difficulty}","${q.correctOption}","${q.source}"`
    ),
  ].join('\n');

  const topicMatrixCsv = [
    'Ders,Konu,KazanimKodu,SoruSayisi,Dogru,Yanlis,Bos,BasariYuzdesi,Durum',
    ...params.analysis.topicGaps.map(
      (t) =>
        `"${t.subject}","${t.topic}","${t.gainCode}",${t.total},${t.correct},${t.wrong},${t.blank},${t.masteryPct},"${t.status}"`
    ),
  ].join('\n');

  zip.file('01_Dogruluk_Akademi_Panel.html', buildStandalonePrototypeHtml(params.analysis, params.cover, params.questions));
  zip.file('02_Deneme_Kitapcigi_Furkan_Imzali.pdf', bookletPdf);
  for (const code of BOOKLET_CODES) {
    if (code === params.cover.bookletCode) {
      zip.file(`Kitapciklar/${code}_Kitapcigi.pdf`, bookletPdf);
    } else {
      const varQ = buildBookletVariantQuestions(sourceBase, code, orderSeed);
      const varPdf = await generateBookletPdf(
        {
          ...params.cover,
          bookletCode: code,
          questionCount: varQ.length || params.cover.questionCount,
        },
        varQ,
        params.uploadedPdfBytes,
        params.pdfStripOptions,
        0.84
      );
      zip.file(`Kitapciklar/${code}_Kitapcigi.pdf`, varPdf);
    }
    await yieldToMainThread();
  }
  zip.file('03_Optik_Form_Sablonu.pdf', opticalPdf);
  for (const code of BOOKLET_CODES) {
    if (code === params.cover.bookletCode) {
      zip.file(`Optik_Formlar/Optik_${code}.pdf`, opticalPdf);
    } else {
      const optPdf = await generateOpticalSheetPdf(
        { ...params.cover, bookletCode: code },
        Math.max(params.questions.length, 120),
        params.optionCount,
        {
          gradeProfile: params.gradeProfile,
          studentName: params.studentName || params.analysis.studentName,
          studentNumber8: params.studentNumber8 || params.analysis.studentNumber,
          institutionCode8: params.cover.institutionCode8,
          classroom: params.classroom || params.analysis.classroom,
        }
      );
      zip.file(`Optik_Formlar/Optik_${code}.pdf`, optPdf);
    }
    await yieldToMainThread();
  }
  zip.file(
    '04_Cevap_Anahtari_ve_Sorular.json',
    JSON.stringify({ cover: params.cover, questions: params.questions, analysis: params.analysis }, null, 2)
  );
  zip.file('05_Cevap_Anahtari.csv', '\uFEFF' + csvRows);
  zip.file('05b_ABCD_Cevap_Anahtarlari.csv', buildAllBookletsAnswerKeyCsv(sourceBase, orderSeed));
  zip.file('06_5_Cesit_Analiz_Karnesi.html', buildStandaloneHtmlReport(params.analysis, params.cover));
  zip.file('07_Konu_Kazanim_Matrisi.csv', '\uFEFF' + topicMatrixCsv);
  zip.file('08_Dogruluk_Akademi_3D_Afis.png', posterPng);
  zip.file('09_Ogrenci_Karne_Analizi.pdf', reportCardPdf);
  zip.file(
    'OKU_BENI.txt',
    `DOĞRULUK AKADEMİ — TAM SINAV VE ANALİZ PAKETİ
====================================================
Kurum: ${params.cover.academyName} (Kurum Kodu: ${params.cover.institutionCode8 || '48291045'})
Sınav: ${params.cover.examTitle}
Onay & İmza: ${params.cover.signatureName} (${params.cover.signatureTitle})
Güvenlik: ${params.cover.isSampleDemo ? `${params.cover.securityNotice} · ÖRNEKTİR` : params.cover.securityNotice}

Paket İçeriği:
1. 01_Dogruluk_Akademi_Panel.html : 10 temalı taşınabilir HTML yönetim paneli
2. 02_Deneme_Kitapcigi_Furkan_Imzali.pdf + Kitapciklar/{A,B,C,D}_Kitapcigi.pdf : Tüm A-B-C-D kitapçık PDF'leri
3. 03_Optik_Form_Sablonu.pdf : Kurum kodu & 8 haneli öğrenci no kodlamalı pembe/magenta OMR optik form
4. 04_Cevap_Anahtari_ve_Sorular.json : Yapılandırılmış soru bankası ve analiz verisi
5. 05_Cevap_Anahtari.csv & 05b_ABCD_Cevap_Anahtarlari.csv : Excel uyumlu A-B-C-D cevap anahtarı tabloları
6. 06_5_Cesit_Analiz_Karnesi.html : Yazdırılabilir 5 çeşit karne ve Konu Kazanım Matrisi
7. 07_Konu_Kazanim_Matrisi.csv : Konu bazlı kazanım başarı yüzdeleri tablosu (Excel uyumlu)
8. 08_Dogruluk_Akademi_3D_Afis.png : Yüksek çözünürlüklü kurumsal duyuru afişi
9. 09_Ogrenci_Karne_Analizi.pdf : 2 sayfalık profesyonel A4 öğrenci karne analizi PDF dosyası
`
  );

  return zip.generateAsync({ type: 'blob' });
}

/**
 * Panoya Asmalık Renkli 3D Sıralı Haftalık Karşılaştırma Listesi (KTS-1 vs KTS-2) PDF
 */
export async function generateWeeklyRankingPdf(params: {
  rows: WeeklyComparisonRow[];
  academyName: string;
  institutionCode8: string;
  kts1Name: string;
  kts2Name: string;
  kts1QuestionCount: number;
  kts2QuestionCount: number;
  gradeProfile: GradeProfile;
  cover: CoverConfig;
}): Promise<Uint8Array> {
  const preset = getLogoPreset(params.cover.logoStyleId);
  const perPage = 16;
  const totalPages = Math.max(1, Math.ceil(params.rows.length / perPage));
  const pdfDoc = await PDFDocument.create();

  for (let p = 0; p < totalPages; p++) {
    const slice = params.rows.slice(p * perPage, (p + 1) * perPage);
    const canvas = document.createElement('canvas');
    canvas.width = A4_W;
    canvas.height = A4_H;
    const ctx = canvas.getContext('2d')!;

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, A4_W, A4_H);
    ctx.strokeStyle = '#1e3a8a';
    ctx.lineWidth = 4;
    ctx.strokeRect(34, 34, A4_W - 68, A4_H - 68);

    // Vibrant 3D Header
    const hGrad = ctx.createLinearGradient(34, 34, A4_W - 34, 178);
    hGrad.addColorStop(0, '#0f172a');
    hGrad.addColorStop(0.5, '#1d4ed8');
    hGrad.addColorStop(1, '#0d9488');
    ctx.fillStyle = hGrad;
    ctx.fillRect(34, 34, A4_W - 68, 142);
    ctx.fillStyle = '#f59e0b';
    ctx.fillRect(34, 176, A4_W - 68, 6);

    drawAcademyCrestCanvas(ctx, 108, 105, 40, preset);

    ctx.textAlign = 'left';
    ctx.fillStyle = '#ffffff';
    ctx.font = '800 30px "Plus Jakarta Sans", sans-serif';
    ctx.fillText(`${params.academyName.toUpperCase()} — HAFTALIK DENEME SIRALAMASI`, 170, 90);
    ctx.fillStyle = '#e0f2fe';
    ctx.font = '700 18px "DM Sans", sans-serif';
    ctx.fillText(
      `${params.gradeProfile.shortLabel} · ${params.kts1Name} (${params.kts1QuestionCount} Soru) vs ${params.kts2Name} (${params.kts2QuestionCount} Soru)`,
      170,
      124
    );
    ctx.fillStyle = '#fde68a';
    ctx.font = '700 15px "JetBrains Mono", monospace';
    ctx.fillText(
      `KURUM KODU: ${params.institutionCode8} · TOPLAM ${params.rows.length} ÖĞRENCİ · SAYFA ${p + 1}/${totalPages}`,
      170,
      154
    );

    // Top 3 Podium Strip on Page 1
    let y = 204;
    if (p === 0 && params.rows.length > 0) {
      const top3 = params.rows.slice(0, 3);
      const cardW = (A4_W - 116 - 32) / 3;
      top3.forEach((row, idx) => {
        const cx = 58 + idx * (cardW + 16);
        const bgColors = ['#fffbeb', '#f8fafc', '#fff7ed'];
        const borderColors = ['#f59e0b', '#94a3b8', '#ea580c'];
        ctx.fillStyle = 'rgba(15,23,42,0.1)';
        ctx.fillRect(cx + 4, y + 4, cardW, 110);
        ctx.fillStyle = bgColors[idx];
        ctx.fillRect(cx, y, cardW, 110);
        ctx.strokeStyle = borderColors[idx];
        ctx.lineWidth = 2.5;
        ctx.strokeRect(cx, y, cardW, 110);

        drawTop3MedalCanvas(ctx, cx + 44, y + 55, 26, (idx + 1) as 1 | 2 | 3);

        ctx.textAlign = 'left';
        ctx.fillStyle = '#0f172a';
        drawFittedSingleLineText(
          ctx,
          row.studentName,
          cx + 84,
          y + 42,
          cardW - 96,
          '800',
          '"Plus Jakarta Sans", sans-serif',
          19,
          12
        );
        ctx.fillStyle = '#475569';
        ctx.font = '600 14px "DM Sans", sans-serif';
        ctx.fillText(`${row.classroom} · No: ${row.studentNumber8}`, cx + 84, y + 66);
        ctx.fillStyle = borderColors[idx];
        ctx.font = '800 16px "JetBrains Mono", monospace';
        ctx.fillText(
          `${row.kts2Score.toFixed(1)} Puan · ${row.kts2Net.toFixed(1)} Net (%${row.successPct})`,
          cx + 84,
          y + 92
        );
      });
      y += 134;
    }

    // Table Header
    const cols = [58, 126, 405, 535, 665, 790, 910, 1020, 1182];
    const heads = ['Sıra', 'Öğrenci Adı (8H No)', 'KTS-1', 'KTS-2', 'Fark', 'Başarı', 'Durum', 'Öneri'];

    const tblGrad = ctx.createLinearGradient(58, y, A4_W - 58, y + 44);
    tblGrad.addColorStop(0, '#1e3a8a');
    tblGrad.addColorStop(1, '#0f766e');
    ctx.fillStyle = tblGrad;
    ctx.fillRect(58, y, A4_W - 116, 44);
    ctx.fillStyle = '#ffffff';
    ctx.font = '700 14.5px "DM Sans", sans-serif';
    heads.forEach((h, i) => {
      const rightAlign = i >= 2 && i <= 5;
      ctx.textAlign = rightAlign ? 'right' : 'left';
      ctx.fillText(h, rightAlign ? cols[i + 1] - 10 : cols[i] + 10, y + 27);
    });
    y += 44;

    slice.forEach((row, idx) => {
      const rowH = 66;
      ctx.fillStyle = idx % 2 === 0 ? '#ffffff' : '#f8fafc';
      ctx.fillRect(58, y, A4_W - 116, rowH);
      ctx.strokeStyle = '#cbd5e1';
      ctx.lineWidth = 1;
      ctx.strokeRect(58, y, A4_W - 116, rowH);

      if (row.top3Badge) {
        drawTop3MedalCanvas(ctx, cols[0] + 34, y + rowH / 2, 18, row.top3Badge);
      } else {
        ctx.textAlign = 'center';
        ctx.fillStyle = '#475569';
        ctx.font = '800 16px "JetBrains Mono", monospace';
        ctx.fillText(`${row.rank}.`, cols[0] + 34, y + rowH / 2 + 1);
      }

      ctx.textAlign = 'left';
      ctx.fillStyle = '#0f172a';
      drawFittedSingleLineText(
        ctx,
        row.studentName,
        cols[1] + 10,
        y + 26,
        cols[2] - cols[1] - 18,
        '800',
        '"Plus Jakarta Sans", sans-serif',
        16,
        11
      );
      ctx.fillStyle = '#64748b';
      ctx.font = '600 13px "JetBrains Mono", monospace';
      ctx.fillText(`${row.studentNumber8} · ${row.classroom}`, cols[1] + 10, y + 48);

      ctx.textAlign = 'right';
      ctx.fillStyle = '#334155';
      ctx.font = '700 14.5px "JetBrains Mono", monospace';
      ctx.fillText(`${row.kts1Score.toFixed(0)}p (${row.kts1Net.toFixed(1)}n)`, cols[3] - 10, y + 38);

      ctx.fillStyle = '#1d4ed8';
      ctx.font = '800 15px "JetBrains Mono", monospace';
      ctx.fillText(`${row.kts2Score.toFixed(0)}p (${row.kts2Net.toFixed(1)}n)`, cols[4] - 10, y + 38);

      const sign = row.scoreDelta >= 0 ? '+' : '';
      ctx.fillStyle = row.scoreDelta >= 0 ? '#059669' : '#e11d48';
      ctx.fillText(`${sign}${row.scoreDelta.toFixed(1)}p`, cols[5] - 10, y + 38);

      ctx.fillStyle = '#0f172a';
      ctx.fillText(`%${row.successPct}`, cols[6] - 10, y + 38);

      ctx.textAlign = 'left';
      ctx.fillStyle =
        row.status === 'Üstün Başarı'
          ? '#059669'
          : row.status === 'İyi Gelişim'
            ? '#2563eb'
            : row.status === 'Destek Gerekiyor'
              ? '#d97706'
              : '#be123c';
      ctx.font = '800 13.5px "DM Sans", sans-serif';
      ctx.fillText(row.status, cols[6] + 10, y + 38);

      ctx.fillStyle = '#475569';
      ctx.font = '500 12.5px "DM Sans", sans-serif';
      ctx.fillText((row.weakTopicNote || row.focusAdvice).slice(0, 26), cols[7] + 10, y + 38);

      y += rowH;
    });

    draw3DFurkanSignature(ctx, A4_W - 220, A4_H - 175, '#0f172a', '#f59e0b', 0.5);
    ctx.textAlign = 'left';
    ctx.fillStyle = '#334155';
    ctx.font = '700 15px "DM Sans", sans-serif';
    ctx.fillText(
      `${params.academyName} · Pano Sıralaması · ${formatCompactSignatureName(params.cover.signatureName)}`,
      58,
      A4_H - 135
    );

    ctx.fillStyle = '#0f172a';
    ctx.fillRect(34, A4_H - 90, A4_W - 68, 56);
    ctx.fillStyle = '#ffffff';
    ctx.font = '700 15px "DM Sans", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(
      `${params.academyName} · Sıralama Listesi · Sayfa ${p + 1}/${totalPages}`,
      A4_W / 2,
      A4_H - 56
    );

    const img = await pdfDoc.embedPng(await canvasToPngBytes(canvas));
    const page = pdfDoc.addPage([595.28, 841.89]);
    page.drawImage(img, { x: 0, y: 0, width: 595.28, height: 841.89 });
  }

  return pdfDoc.save();
}

/**
 * Bilgisayarda Herhangi Bir Tarayıcıda Açılabilen İnteraktif Haftalık Karşılaştırma & Veli Karnesi HTML Dosyası
 */
export function buildWeeklyPcStandaloneHtml(params: {
  rows: WeeklyComparisonRow[];
  academyName: string;
  institutionCode8: string;
  kts1Name: string;
  kts2Name: string;
  kts1QuestionCount: number;
  kts2QuestionCount: number;
  gradeLabel: string;
  signatureName: string;
}): string {
  const rowsJson = JSON.stringify(params.rows);
  return `<!doctype html>
<html lang="tr">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${params.academyName} — Haftalık Liste Analizi (${params.kts1Name} vs ${params.kts2Name})</title>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; margin: 0; padding: 28px; background: #f1f5f9; color: #0f172a; }
    .wrap { max-width: 1180px; margin: 0 auto; background: #fff; border-radius: 16px; border: 1px solid #cbd5e1; padding: 28px; box-shadow: 0 12px 28px rgba(15,23,42,.08); }
    .hero { background: linear-gradient(135deg,#0f172a,#1d4ed8,#0d9488); color:#fff; padding:24px; border-radius:12px; margin-bottom:22px; display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:16px; }
    .podium { display:grid; grid-template-columns:repeat(auto-fit,minmax(240px,1fr)); gap:14px; margin-bottom:22px; }
    .pod-card { border-radius:12px; padding:16px; border:2px solid #cbd5e1; background:#f8fafc; display:flex; align-items:center; gap:12px; }
    .medal { width:44px; height:44px; border-radius:999px; display:flex; align-items:center; justify-content:center; font-weight:800; font-size:18px; flex-shrink:0; }
    .m1 { background:linear-gradient(135deg,#fef08a,#f59e0b); color:#78350f; border:2px solid #d97706; }
    .m2 { background:linear-gradient(135deg,#f8fafc,#cbd5e1); color:#1e293b; border:2px solid #64748b; }
    .m3 { background:linear-gradient(135deg,#fed7aa,#ea580c); color:#431407; border:2px solid #9a3412; }
    .toolbar { display:flex; justify-content:space-between; gap:12px; flex-wrap:wrap; margin-bottom:14px; }
    input { padding:10px 14px; border-radius:8px; border:1px solid #cbd5e1; min-width:260px; font-size:14px; }
    button { background:#1d4ed8; color:#fff; border:0; padding:10px 16px; border-radius:8px; font-weight:700; cursor:pointer; }
    table { width:100%; border-collapse:collapse; font-size:13.5px; }
    th, td { border-bottom:1px solid #e2e8f0; padding:10px 12px; text-align:left; }
    th { background:#0f172a; color:#fff; }
    .pos { color:#059669; font-weight:700; }
    .neg { color:#e11d48; font-weight:700; }
    .foot { margin-top:24px; padding-top:14px; border-top:1px solid #cbd5e1; display:flex; justify-content:space-between; font-size:12.5px; color:#475569; }
    @media print { .toolbar button, input { display:none; } body { padding:0; background:#fff; } .wrap { box-shadow:none; border:none; } }
  </style>
</head>
<body>
  <div class="wrap">
    <div class="hero">
      <div>
        <h1 style="margin:0 0 6px;font-size:24px">${params.academyName} — Haftalık Sıralı Liste Analizi</h1>
        <div style="opacity:.9;font-size:14px">${params.gradeLabel} · ${params.kts1Name} (${params.kts1QuestionCount} Soru) vs ${params.kts2Name} (${params.kts2QuestionCount} Soru) · Kurum: ${params.institutionCode8}</div>
      </div>
      <div style="font-weight:700">Onay: ${params.signatureName}</div>
    </div>
    <div id="podium" class="podium"></div>
    <div class="toolbar">
      <input id="searchBox" type="text" placeholder="Öğrenci adı, no veya durum ara..." />
      <button onclick="window.print()">Pano İçin Yazdır / PDF Yap</button>
    </div>
    <table>
      <thead>
        <tr>
          <th>Sıra</th><th>Öğrenci</th><th>Şube</th><th>${params.kts1Name}</th><th>${params.kts2Name}</th><th>Fark</th><th>Başarı %</th><th>Durum & Tavsiye</th>
        </tr>
      </thead>
      <tbody id="tbody"></tbody>
    </table>
    <div class="foot">
      <span>${params.academyName}</span>
      <span>${params.kts2Name}</span>
    </div>
  </div>
  <script>
    const rows = ${rowsJson};
    const podium = document.getElementById('podium');
    podium.innerHTML = rows.slice(0,3).map((r,i) =>
      '<div class="pod-card"><div class="medal m'+(i+1)+'">'+(i+1)+'</div><div><strong>'+r.studentName+'</strong><div style="font-size:12px;color:#475569">'+r.classroom+' · '+r.kts2Score.toFixed(1)+' Puan · '+r.kts2Net.toFixed(1)+' Net</div></div></div>'
    ).join('');
    function render(filter) {
      const q = (filter || '').toLowerCase();
      const filtered = rows.filter(r => !q || r.studentName.toLowerCase().includes(q) || r.studentNumber8.includes(q) || r.status.toLowerCase().includes(q));
      document.getElementById('tbody').innerHTML = filtered.map(r => {
        const badge = r.top3Badge ? '<span class="medal m'+r.top3Badge+'" style="width:28px;height:28px;font-size:13px">'+r.top3Badge+'</span>' : '<strong>'+r.rank+'.</strong>';
        const dCls = r.scoreDelta >= 0 ? 'pos' : 'neg';
        const sign = r.scoreDelta >= 0 ? '+' : '';
        return '<tr><td>'+badge+'</td><td><strong>'+r.studentName+'</strong><br><small>'+r.studentNumber8+'</small></td><td>'+r.classroom+'</td><td>'+r.kts1Score.toFixed(1)+'p ('+r.kts1Net.toFixed(1)+'n)</td><td><strong>'+r.kts2Score.toFixed(1)+'p ('+r.kts2Net.toFixed(1)+'n)</strong></td><td class="'+dCls+'">'+sign+r.scoreDelta.toFixed(1)+'p</td><td><strong>%'+r.successPct+'</strong></td><td><strong>'+r.status+'</strong><br><small>'+r.focusAdvice+'</small></td></tr>';
      }).join('');
    }
    render('');
    document.getElementById('searchBox').addEventListener('input', e => render(e.target.value));
  </script>
</body>
</html>`;
}

/**
 * Bilgisayarda Açılabilir Tam Haftalık Paket ZIP (Pano PDF + Excel + PC HTML + Veli Mesajları)
 */
export async function generateWeeklyFullPcZip(params: {
  rows: WeeklyComparisonRow[];
  academyName: string;
  institutionCode8: string;
  kts1Name: string;
  kts2Name: string;
  kts1QuestionCount: number;
  kts2QuestionCount: number;
  gradeProfile: GradeProfile;
  cover: CoverConfig;
  parentMessagesText: string;
}): Promise<Blob> {
  const zip = new JSZip();
  const rankingPdf = await generateWeeklyRankingPdf(params);
  const excelBlob = buildWeeklyComparisonWorkbookBlob({
    rows: params.rows,
    academyName: params.academyName,
    kts1Name: params.kts1Name,
    kts2Name: params.kts2Name,
    gradeLabel: params.gradeProfile.shortLabel,
  });
  const htmlStr = buildWeeklyPcStandaloneHtml({
    rows: params.rows,
    academyName: params.academyName,
    institutionCode8: params.institutionCode8,
    kts1Name: params.kts1Name,
    kts2Name: params.kts2Name,
    kts1QuestionCount: params.kts1QuestionCount,
    kts2QuestionCount: params.kts2QuestionCount,
    gradeLabel: params.gradeProfile.shortLabel,
    signatureName: params.cover.signatureName,
  });

  zip.file('01_Haftalik_Liste_Bilgisayarda_Ac.html', htmlStr);
  zip.file('02_Pano_Asma_Sirali_Liste.pdf', rankingPdf);
  zip.file('03_Haftalik_Karsilastirma_Excel.xlsx', excelBlob);
  zip.file('04_Toplu_Veli_Mesajlari.txt', '\uFEFF' + params.parentMessagesText);

  return zip.generateAsync({ type: 'blob' });
}

/**
 * 3D Başarı Rozeti & Onur Kartı PNG Oluşturucu (Velilere Paylaşım & Pano İçin)
 */
export async function generateAchievementBadgePng(params: {
  row: WeeklyComparisonRow;
  academyName: string;
  institutionCode8: string;
  kts1Name: string;
  kts2Name: string;
  gradeLabel: string;
  cover: CoverConfig;
  isRisingStar?: boolean;
}): Promise<Blob> {
  const { row, academyName, institutionCode8, kts1Name, kts2Name, gradeLabel, cover, isRisingStar } = params;
  const preset = getLogoPreset(cover.logoStyleId);
  const W = 1200;
  const H = 760;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;

  // Rich ceremonial gradient backdrop
  const bg = ctx.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, '#0f172a');
  bg.addColorStop(0.55, preset.secondaryColor);
  bg.addColorStop(1, preset.primaryColor);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  // Ornamental gold border
  ctx.strokeStyle = '#fbbf24';
  ctx.lineWidth = 6;
  ctx.strokeRect(28, 28, W - 56, H - 56);
  ctx.strokeStyle = 'rgba(255,255,255,0.28)';
  ctx.lineWidth = 2;
  ctx.strokeRect(42, 42, W - 84, H - 84);

  // Left circular medal or star emblem
  drawAcademyCrestCanvas(ctx, 130, 118, 42, preset);
  ctx.textAlign = 'left';
  ctx.fillStyle = '#ffffff';
  ctx.font = '800 30px "Plus Jakarta Sans", sans-serif';
  ctx.fillText(academyName.toUpperCase(), 196, 108);
  ctx.fillStyle = '#fde68a';
  ctx.font = '700 18px "JetBrains Mono", monospace';
  ctx.fillText(`${gradeLabel} · KURUM KODU: ${institutionCode8}`, 196, 142);

  // Right Top Ribbon Tag
  const badgeTitle = row.top3Badge
    ? `${row.top3Badge}. DERECE BAŞARI ROZETİ`
    : isRisingStar
      ? 'HAFTANIN YÜKSELİŞ YILDIZI'
      : 'ÜSTÜN GAYRET & GELİŞİM ROZETİ';

  ctx.fillStyle = '#f59e0b';
  ctx.fillRect(W - 430, 80, 360, 56);
  ctx.fillStyle = '#0f172a';
  ctx.textAlign = 'center';
  ctx.font = '800 20px "Plus Jakarta Sans", sans-serif';
  ctx.fillText(badgeTitle, W - 250, 115);

  // Center Medal Circle + Student Name
  const medalRank = row.top3Badge ?? 1;
  if (row.top3Badge) {
    drawTop3MedalCanvas(ctx, 185, 360, 86, medalRank);
  } else {
    ctx.beginPath();
    ctx.arc(185, 360, 82, 0, Math.PI * 2);
    ctx.fillStyle = '#fbbf24';
    ctx.fill();
    ctx.lineWidth = 6;
    ctx.strokeStyle = '#ffffff';
    ctx.stroke();
    ctx.fillStyle = '#0f172a';
    ctx.font = '800 42px "Plus Jakarta Sans", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`${row.rank}.`, 185, 374);
  }

  ctx.textAlign = 'left';
  ctx.fillStyle = '#fde68a';
  ctx.font = '700 20px "DM Sans", sans-serif';
  ctx.fillText('BAŞARI VE ONUR BELGESİ SAHİBİ', 310, 275);

  ctx.fillStyle = '#ffffff';
  drawFittedSingleLineText(
    ctx,
    row.studentName.toLocaleUpperCase('tr-TR'),
    310,
    336,
    820,
    '800',
    '"Plus Jakarta Sans", sans-serif',
    50,
    24
  );

  ctx.fillStyle = '#cbd5e1';
  ctx.font = '700 22px "JetBrains Mono", monospace';
  ctx.fillText(`Öğrenci No: ${row.studentNumber8} · Şube: ${row.classroom}`, 310, 378);

  // Metrics Box
  ctx.fillStyle = 'rgba(255,255,255,0.12)';
  ctx.fillRect(310, 415, 815, 130);
  ctx.strokeStyle = 'rgba(253, 224, 71, 0.5)';
  ctx.lineWidth = 2;
  ctx.strokeRect(310, 415, 815, 130);

  const deltaSign = row.scoreDelta >= 0 ? '+' : '';
  const stats = [
    { k: kts1Name.slice(0, 16), v: `${row.kts1Score.toFixed(1)} Puan (${row.kts1Net.toFixed(1)}n)` },
    { k: kts2Name.slice(0, 16), v: `${row.kts2Score.toFixed(1)} Puan (${row.kts2Net.toFixed(1)}n)` },
    { k: 'GELİŞİM & BAŞARI', v: `${deltaSign}${row.scoreDelta.toFixed(1)}p · %${row.successPct}` },
  ];
  stats.forEach((st, i) => {
    const sx = 338 + i * 268;
    ctx.textAlign = 'left';
    ctx.fillStyle = '#93c5fd';
    ctx.font = '700 16px "DM Sans", sans-serif';
    ctx.fillText(st.k.toUpperCase(), sx, 456);
    ctx.fillStyle = '#ffffff';
    ctx.font = '800 26px "JetBrains Mono", monospace';
    ctx.fillText(st.v, sx, 505);
  });

  // Bottom signature & security note
  draw3DFurkanSignature(ctx, 880, 580, '#ffffff', '#fbbf24');
  ctx.textAlign = 'left';
  ctx.fillStyle = '#e2e8f0';
  ctx.font = '600 18px "DM Sans", sans-serif';
  ctx.fillText(`Durum: ${row.status} · ${row.focusAdvice.slice(0, 62)}`, 74, 640);
  ctx.fillStyle = '#fde68a';
  ctx.font = '700 16px "DM Sans", sans-serif';
  ctx.fillText(`${cover.signatureName} (${cover.signatureTitle}) · ${academyName}`, 74, 684);

  return canvasToBlobSafe(canvas, 'image/png');
}

export async function generateOpenEndedExamPdf(params: {
  cover: CoverConfig;
  gradeProfile: GradeProfile;
  questions: OpenEndedQuestion[];
  includeSolutionKey?: boolean;
}): Promise<Uint8Array> {
  const { cover, gradeProfile, questions, includeSolutionKey = true } = params;
  const preset = getLogoPreset(cover.logoStyleId);
  const pdfDoc = await PDFDocument.create();

  const renderPage = async (chunk: OpenEndedQuestion[], pageNum: number, isKeyPage: boolean) => {
    const canvas = document.createElement('canvas');
    canvas.width = A4_W;
    canvas.height = A4_H;
    const ctx = canvas.getContext('2d')!;

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, A4_W, A4_H);

    // Header bar
    ctx.fillStyle = preset.primaryColor;
    ctx.fillRect(0, 0, A4_W, 118);
    drawAcademyCrestCanvas(ctx, 74, 59, 32, preset);

    ctx.textAlign = 'left';
    ctx.fillStyle = '#ffffff';
    ctx.font = '800 28px "Plus Jakarta Sans", sans-serif';
    ctx.fillText(
      `${cover.academyName} — ${gradeProfile.shortLabel} ${isKeyPage ? 'Açık Uçlu Çözüm & Rubrik Anahtarı' : '10 Soruluk Açık Uçlu Yazılı'}`,
      128,
      54
    );
    ctx.fillStyle = '#dbeafe';
    ctx.font = '600 17px "DM Sans", sans-serif';
    ctx.fillText(
      `Ad Soyad: ........................................   Öğrenci No: ....................   Kurum Kodu: ${cover.institutionCode8 || '--------'}`,
      128,
      92
    );

    let y = 160;
    chunk.forEach((q) => {
      ctx.fillStyle = '#f8fafc';
      ctx.strokeStyle = '#cbd5e1';
      ctx.lineWidth = 1.5;
      const boxH = isKeyPage ? 210 : 275;
      ctx.beginPath();
      ctx.roundRect(60, y, A4_W - 120, boxH, 12);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = preset.primaryColor;
      ctx.font = '800 19px "Plus Jakarta Sans", sans-serif';
      ctx.fillText(`Soru ${q.number} (${q.subject} · ${q.maxPoints} Puan)`, 84, y + 34);

      ctx.fillStyle = '#0f172a';
      ctx.font = '500 18px "DM Sans", sans-serif';
      const stemLines = wrapTextLines(ctx, q.prompt, A4_W - 168).slice(0, 4);
      stemLines.forEach((line, li) => {
        ctx.fillText(line, 84, y + 66 + li * 25);
      });

      if (isKeyPage) {
        ctx.fillStyle = '#065f46';
        ctx.font = '700 16px "DM Sans", sans-serif';
        ctx.fillText('Örnek Çözüm / Puanlama Rubriği:', 84, y + 148);
        ctx.fillStyle = '#047857';
        ctx.font = '500 16px "DM Sans", sans-serif';
        const ansLines = wrapTextLines(ctx, q.modelAnswer, A4_W - 168).slice(0, 2);
        ansLines.forEach((line, li) => {
          ctx.fillText(line, 84, y + 174 + li * 22);
        });
      } else {
        ctx.strokeStyle = '#cbd5e1';
        ctx.lineWidth = 1;
        for (let lineIdx = 0; lineIdx < 3; lineIdx++) {
          const ly = y + 175 + lineIdx * 32;
          ctx.beginPath();
          ctx.moveTo(84, ly);
          ctx.lineTo(A4_W - 84, ly);
          ctx.stroke();
        }
      }

      y += boxH + 22;
    });

    // Footer
    ctx.fillStyle = '#64748b';
    ctx.font = '600 15px "DM Sans", sans-serif';
    ctx.fillText(
      `${cover.signatureName} (${cover.signatureTitle}) · ${cover.securityNotice} · Sayfa ${pageNum}`,
      60,
      A4_H - 42
    );

    drawCanvasWatermark(ctx, A4_W, A4_H, cover.watermark, {
      colorHex: preset.secondaryColor,
      isSampleDemo: Boolean(cover.isSampleDemo),
      isCoverOrBack: false,
      headerY: 138,
      footerY: A4_H - 18,
    });

    const pngBytes = await canvasToEncodedBytes(canvas, 'image/png');
    const img = await pdfDoc.embedPng(pngBytes);
    const page = pdfDoc.addPage([595.28, 841.89]);
    page.drawImage(img, { x: 0, y: 0, width: 595.28, height: 841.89 });
    await yieldToMainThread();
  };

  let pNum = 1;
  for (let i = 0; i < questions.length; i += 5) {
    await renderPage(questions.slice(i, i + 5), pNum++, false);
  }
  if (includeSolutionKey) {
    for (let i = 0; i < questions.length; i += 6) {
      await renderPage(questions.slice(i, i + 6), pNum++, true);
    }
  }

  return await pdfDoc.save();
}

export interface ParentInformationReportPdfInput {
  analysis: ExamAnalysisResult;
  cover: CoverConfig;
  gradeProfile: GradeProfile;
  hasLiveAnalysis?: boolean;
  institutionName?: string;
  institutionCode8?: string;
  openEndedAnalysis?: OpenEndedPaperAnalysis | null;
  nextStudyEvent?: NextStudySessionSummary | null;
  parentMessage?: string;
  qrCodeDataUrl?: string;
  digitalKarneUrl?: string;
  previewOnly?: boolean;
}

/**
 * Kapsamlı 2 Sayfalık A4 Veli Bilgilendirme Raporu (PDF)
 */
export async function generateParentInformationReportPdf(
  input: ParentInformationReportPdfInput
): Promise<{
  bytes: Uint8Array;
  filename: string;
  report: ParentReportData;
  pageDataUrls: string[];
}> {
  const {
    analysis,
    cover,
    gradeProfile,
    hasLiveAnalysis = true,
    institutionName,
    institutionCode8,
    openEndedAnalysis = null,
    nextStudyEvent = null,
    parentMessage,
    qrCodeDataUrl,
  } = input;

  const effectiveInstitution = (institutionName || cover.academyName || 'Doğruluk Akademi').trim();
  const effectiveCode8 = (institutionCode8 || cover.institutionCode8 || '48291045').trim();
  const preset = getLogoPreset(cover.logoStyleId);
  const effectiveProfile = getGradeProfile(analysis.gradeId ?? gradeProfile.id);
  const gradeTheme = resolveKarneGradeTheme(effectiveProfile.id);
  const shortSig = formatCompactSignatureName(cover.signatureName);

  const report = buildParentInformationReportData({
    analysis,
    gradeProfile: effectiveProfile,
    institutionName: effectiveInstitution,
    institutionCode8: effectiveCode8,
    examDate: cover.examDate,
    hasLiveAnalysis,
    openEndedAnalysis,
    nextStudyEvent,
    parentMessage,
  });

  // ==================== SAYFA 1: VELİ ÖZETİ, DERS PERFORMANSI & TEK/ÇOKLU SINAV GRAFİĞİ ====================
  const c1 = document.createElement('canvas');
  c1.width = A4_W;
  c1.height = A4_H;
  const ctx1 = c1.getContext('2d')!;

  ctx1.fillStyle = '#f8fafc';
  ctx1.fillRect(0, 0, A4_W, A4_H);
  ctx1.fillStyle = '#ffffff';
  ctx1.fillRect(24, 24, A4_W - 48, A4_H - 48);
  ctx1.strokeStyle = gradeTheme.borderColor;
  ctx1.lineWidth = 4;
  ctx1.strokeRect(34, 34, A4_W - 68, A4_H - 68);

  // Header band (grade-tier themed)
  const hGrad1 = ctx1.createLinearGradient(34, 34, A4_W - 34, 178);
  hGrad1.addColorStop(0, gradeTheme.headerStart);
  hGrad1.addColorStop(0.55, gradeTheme.headerMid);
  hGrad1.addColorStop(1, gradeTheme.isLgs ? gradeTheme.headerEnd : '#047857');
  ctx1.fillStyle = hGrad1;
  ctx1.fillRect(34, 34, A4_W - 68, 144);
  ctx1.fillStyle = gradeTheme.goldStripe;
  ctx1.fillRect(34, 178, A4_W - 68, 6);

  drawAcademyCrestCanvas(ctx1, 108, 106, 42, preset);

  ctx1.textAlign = 'left';
  ctx1.fillStyle = '#ffffff';
  ctx1.font = '800 29px "Plus Jakarta Sans", sans-serif';
  ctx1.fillText(
    gradeTheme.isLgs
      ? `${report.institutionName.toUpperCase()} — ${report.gradeShortLabel.includes('8') ? '8. SINIF LGS VELİ RAPORU' : '7. SINIF LGS HAZIRLIK VELİ RAPORU'}`
      : `${report.institutionName.toUpperCase()} — VELİ BİLGİLENDİRME RAPORU`,
    172,
    90,
    A4_W - 230
  );
  ctx1.fillStyle = '#d1fae5';
  ctx1.font = '700 17px "DM Sans", sans-serif';
  ctx1.fillText(
    `${report.publisherName ? `Yayın: ${report.publisherName} · ` : ''}${report.examTitle} · ${report.penaltyRuleText}`,
    172,
    124,
    A4_W - 230
  );
  ctx1.fillStyle = '#fde68a';
  ctx1.font = '700 15px "JetBrains Mono", monospace';
  ctx1.fillText(
    `${gradeTheme.tierBadgeText} · TARİH: ${report.examDate}`,
    172,
    154,
    A4_W - 230
  );

  // Parent greeting & student summary box
  ctx1.fillStyle = 'rgba(15, 23, 42, 0.05)';
  ctx1.fillRect(62, 208, A4_W - 116, 130);
  ctx1.fillStyle = gradeTheme.isLgs ? '#fef2f2' : '#f0fdf4';
  ctx1.fillRect(58, 204, A4_W - 116, 130);
  ctx1.fillStyle = gradeTheme.isLgs ? '#991b1b' : '#059669';
  ctx1.fillRect(58, 204, A4_W - 116, 4);
  ctx1.strokeStyle = gradeTheme.isLgs ? '#fecaca' : '#86efac';
  ctx1.lineWidth = 1.5;
  ctx1.strokeRect(58, 204, A4_W - 116, 130);

  const parentSummaryMaxW = qrCodeDataUrl
    ? report.metrics.academyRank >= 1 && report.metrics.academyRank <= 3 && hasLiveAnalysis && report.metrics.academySize > 1
      ? A4_W - 360
      : A4_W - 280
    : A4_W - 260;

  ctx1.textAlign = 'left';
  ctx1.fillStyle = gradeTheme.isLgs ? '#991b1b' : '#065f46';
  ctx1.font = '700 14.5px "DM Sans", sans-serif';
  ctx1.fillText('SAYIN VELİMİZ, ÖĞRENCİMİZİN SINAV SONUÇ VE SIRALAMA BİLGİLENDİRMESİ', 86, 234, parentSummaryMaxW);

  ctx1.fillStyle = '#0f172a';
  ctx1.font = '800 28px "Plus Jakarta Sans", sans-serif';
  ctx1.fillText(report.studentName, 86, 270, parentSummaryMaxW);

  ctx1.fillStyle = '#334155';
  ctx1.font = '600 17px "DM Sans", sans-serif';
  ctx1.fillText(
    `Öğrenci No: ${report.studentNumber}   ·   Sınıf/Şube: ${report.classroom}   ·   Düzey: ${report.gradeShortLabel}   ·   Durum: ${report.developmentStatus}`,
    86,
    300,
    parentSummaryMaxW
  );
  ctx1.fillStyle = gradeTheme.isLgs ? '#b91c1c' : '#047857';
  ctx1.font = '700 15.5px "DM Sans", sans-serif';
  ctx1.fillText(
    `Deneme: ${report.examTitle}${report.publisherName ? ` · Yayın: ${report.publisherName}` : ''}`,
    86,
    324,
    parentSummaryMaxW
  );

  if (report.metrics.academyRank >= 1 && report.metrics.academyRank <= 3 && hasLiveAnalysis && report.metrics.academySize > 1) {
    drawTop3MedalCanvas(
      ctx1,
      qrCodeDataUrl ? A4_W - 216 : A4_W - 116,
      269,
      32,
      report.metrics.academyRank as 1 | 2 | 3
    );
  }
  await drawQrBadgeOnCanvas(ctx1, A4_W - 164, 211, 86, qrCodeDataUrl, 'Optik Analiz QR');

  // 4 Key KPI Cards: TOPLAM NET, PUAN, KURUM SIRALAMASI, SINIF SIRASI & DİLİM (No Tahmini / No Sonraki Hedef / No İlk Kayıt)
  const kpiW = (A4_W - 116 - 48) / 4;
  const hasMultiHistory = report.trendSeries.filter((t) => !t.isProjected).length > 1;
  const netSign = report.metrics.netDelta >= 0 ? '+' : '';
  const scoreSign = report.metrics.scoreDelta >= 0 ? '+' : '';
  const isTop3AcademyParent =
    report.metrics.academySize > 1 &&
    report.metrics.academyRank >= 1 &&
    report.metrics.academyRank <= 3;

  const kpis = [
    {
      label: 'TOPLAM NET',
      value: report.metrics.totalNet.toFixed(2),
      sub: hasMultiHistory
        ? `${report.metrics.totalCorrect}D · ${report.metrics.totalWrong}Y · ${report.metrics.totalBlank}B (${netSign}${report.metrics.netDelta.toFixed(2)})`
        : `${report.metrics.totalCorrect} Doğru · ${report.metrics.totalWrong} Yanlış · ${report.metrics.totalBlank} Boş`,
      bg: '#eff6ff',
      accent: '#1d4ed8',
      shadow: '#bfdbfe',
    },
    {
      label: 'PUAN',
      value: `${report.metrics.estimatedScore.toFixed(1)}`,
      sub: hasMultiHistory
        ? `Kurum Ort: ${report.metrics.academyAvgScore.toFixed(1)} (${scoreSign}${report.metrics.scoreDelta.toFixed(1)}p)`
        : `Kurum Ort: ${report.metrics.academyAvgScore.toFixed(1)} · Maks ${report.metrics.maxScore}`,
      bg: '#ecfdf5',
      accent: '#059669',
      shadow: '#a7f3d0',
    },
    {
      label: 'KURUM SIRALAMASI',
      value:
        report.metrics.academySize > 0
          ? `${report.metrics.academyRank}. / ${report.metrics.academySize}`
          : `%${report.metrics.successPct}`,
      sub: isTop3AcademyParent
        ? `Kurum ${report.metrics.academyRank === 1 ? '1.si' : report.metrics.academyRank === 2 ? '2.si' : '3.sü'} · ${report.metrics.academySize} Katılımcı`
        : `${report.metrics.academySize} Katılımcı · Başarı: %${report.metrics.successPct}`,
      bg: isTop3AcademyParent ? '#fffbeb' : '#eef2ff',
      accent: isTop3AcademyParent ? '#d97706' : '#4338ca',
      shadow: isTop3AcademyParent ? '#fde68a' : '#c7d2fe',
    },
    {
      label: 'SINIF SIRASI & DİLİM',
      value:
        report.metrics.classSize > 0
          ? `${report.metrics.classRank}. / ${report.metrics.classSize}`
          : `%${report.metrics.gradePercentile.toFixed(1)}`,
      sub:
        report.metrics.gradeSize > 0
          ? `${report.gradeShortLabel}: ${report.metrics.gradeRank}. / ${report.metrics.gradeSize} · Dilim: %${report.metrics.gradePercentile.toFixed(1)}`
          : `Sınıf Ort: ${report.metrics.classAvgScore.toFixed(1)} P`,
      bg: '#f0fdfa',
      accent: '#0f766e',
      shadow: '#99f6e4',
    },
  ];

  kpis.forEach((k, idx) => {
    const kx = 58 + idx * (kpiW + 16);
    const ky = 356;
    ctx1.fillStyle = k.shadow;
    ctx1.fillRect(kx + 4, ky + 5, kpiW, 114);
    ctx1.fillStyle = k.bg;
    ctx1.fillRect(kx, ky, kpiW, 114);
    ctx1.fillStyle = k.accent;
    ctx1.fillRect(kx, ky, kpiW, 7);
    ctx1.strokeStyle = k.accent;
    ctx1.lineWidth = 2;
    ctx1.strokeRect(kx, ky, kpiW, 114);

    ctx1.fillStyle = '#334155';
    ctx1.font = '700 13.5px "DM Sans", sans-serif';
    ctx1.textAlign = 'left';
    ctx1.fillText(k.label, kx + 16, ky + 32);
    ctx1.fillStyle = k.accent;
    ctx1.font = '800 30px "Plus Jakarta Sans", sans-serif';
    ctx1.fillText(k.value, kx + 16, ky + 72);
    ctx1.fillStyle = '#475569';
    ctx1.font = '600 12.5px "DM Sans", sans-serif';
    ctx1.fillText(k.sub, kx + 16, ky + 99, kpiW - 28);
  });

  // Overall Exam Success Progress Bar + 5-Star Rating Banner
  const hasAnyEvaluatedData = hasLiveAnalysis || Boolean(!hasLiveAnalysis && openEndedAnalysis);
  drawKarneSuccessBanner(ctx1, {
    x: 58,
    y: 482,
    w: A4_W - 116,
    h: 78,
    successPct: report.metrics.successPct,
    hasExamData: hasAnyEvaluatedData,
    title: 'SINAV BAŞARI İLERLEMESİ & YILDIZ PUANI',
  });

  // 1. Ders Bazlı Başarı Tablosu
  let y1 = 590;
  ctx1.fillStyle = '#0f172a';
  ctx1.font = '800 20px "Plus Jakarta Sans", sans-serif';
  ctx1.textAlign = 'left';
  ctx1.fillText('1. DERS BAZLI BAŞARI, İLERLEME ÇUBUĞU VE YILDIZ DEĞERLENDİRMESİ', 58, y1);
  y1 += 14;

  const colOffsets = [58, 252, 314, 378, 442, 506, 586, 690, 862, 1182];
  const headers = [
    'Ders Adı',
    'Soru',
    'Doğru',
    'Yanlış',
    'Boş',
    'Net',
    'Kurum Ort.',
    'Başarı & İlerleme',
    'Yıldız & Durum',
  ];
  const tblGrad = ctx1.createLinearGradient(58, y1, A4_W - 58, y1 + 38);
  tblGrad.addColorStop(0, gradeTheme.headerStart);
  tblGrad.addColorStop(1, gradeTheme.isLgs ? gradeTheme.headerEnd : '#047857');
  ctx1.fillStyle = tblGrad;
  ctx1.fillRect(58, y1, A4_W - 116, 38);
  ctx1.fillStyle = '#ffffff';
  ctx1.font = '700 13.5px "DM Sans", sans-serif';
  headers.forEach((h, i) => {
    const isTextCol = i === 0 || i === 7 || i === 8;
    ctx1.textAlign = isTextCol ? 'left' : 'right';
    const tx = i === 0 ? colOffsets[0] + 12 : i === 7 || i === 8 ? colOffsets[i] + 12 : colOffsets[i + 1] - 10;
    ctx1.fillText(h, tx, y1 + 24);
  });
  y1 += 38;

  report.subjectRows.slice(0, 7).forEach((s, idx) => {
    const rowH = 38;
    ctx1.fillStyle = idx % 2 === 0 ? '#ffffff' : '#f8fafc';
    ctx1.fillRect(58, y1, A4_W - 116, rowH);
    ctx1.strokeStyle = '#cbd5e1';
    ctx1.lineWidth = 1;
    ctx1.strokeRect(58, y1, A4_W - 116, rowH);

    ctx1.fillStyle = '#0f172a';
    ctx1.font = '700 14px "DM Sans", sans-serif';
    ctx1.textAlign = 'left';
    ctx1.fillText(s.subject.slice(0, 21), colOffsets[0] + 12, y1 + 24);

    const vals = [
      String(s.total),
      String(s.correct),
      String(s.wrong),
      String(s.blank),
      s.net.toFixed(2),
      s.academyAvgNet.toFixed(2),
    ];
    vals.forEach((v, vi) => {
      ctx1.textAlign = 'right';
      ctx1.fillStyle =
        vi === 4 ? '#1d4ed8' : vi === 1 ? '#059669' : vi === 2 ? '#e11d48' : '#334155';
      ctx1.font = vi === 4 ? '800 14px "JetBrains Mono", monospace' : '600 14px "JetBrains Mono", monospace';
      ctx1.fillText(v, colOffsets[vi + 2] - 10, y1 + 24);
    });

    const subjVisual = resolveSubjectProgressVisual(s.accuracyPct, hasAnyEvaluatedData);

    drawInlineProgressBar(ctx1, {
      x: colOffsets[7] + 12,
      y: y1 + 14,
      w: 98,
      h: 10,
      pct: s.accuracyPct,
      visual: subjVisual,
    });
    ctx1.textAlign = 'right';
    ctx1.fillStyle = subjVisual.accentColor;
    ctx1.font = '800 13.5px "JetBrains Mono", monospace';
    ctx1.fillText(`%${s.accuracyPct}`, colOffsets[8] - 10, y1 + 24);

    drawStarRatingRow(ctx1, {
      x: colOffsets[8] + 12,
      cy: y1 + 19,
      stars: subjVisual.stars,
      maxStars: 5,
      radius: 5.5,
      gap: 3,
      fillColor: subjVisual.starFillColor,
      emptyColor: subjVisual.starEmptyColor,
      label: `${subjVisual.stars}/5`,
      labelColor: '#475569',
      labelFont: '700 11.5px "JetBrains Mono", monospace',
    });

    drawTierPillBadge(ctx1, {
      x: colOffsets[9] - 166,
      y: y1 + 8,
      w: 154,
      h: 22,
      visual: subjVisual,
      text: subjVisual.label.toUpperCase(),
      fontSize: 10,
    });

    y1 += rowH;
  });

  // LGS Sözel / Sayısal Subtotal Strip for 7th & 8th Grades
  if (gradeTheme.isLgs) {
    const lgsSections = computeLgsSectionBreakdown(report.subjectRows);
    if (lgsSections.hasBoth) {
      y1 += 8;
      const secW = (A4_W - 116 - 16) / 2;
      const boxes = [
        { title: 'LGS SÖZEL BÖLÜM TOPLAMI', data: lgsSections.sozel, bg: '#eff6ff', border: '#1d4ed8' },
        { title: 'LGS SAYISAL BÖLÜM TOPLAMI', data: lgsSections.sayisal, bg: '#fef2f2', border: '#991b1b' },
      ];
      boxes.forEach((b, bi) => {
        const bx = 58 + bi * (secW + 16);
        ctx1.fillStyle = b.bg;
        ctx1.fillRect(bx, y1, secW, 42);
        ctx1.strokeStyle = b.border;
        ctx1.lineWidth = 1.5;
        ctx1.strokeRect(bx, y1, secW, 42);
        ctx1.textAlign = 'left';
        ctx1.fillStyle = b.border;
        ctx1.font = '800 12px "Plus Jakarta Sans", sans-serif';
        ctx1.fillText(b.title, bx + 14, y1 + 17);
        ctx1.fillStyle = '#0f172a';
        ctx1.font = '700 12.5px "JetBrains Mono", monospace';
        ctx1.fillText(
          `${b.data.total} Soru · ${b.data.correct}D ${b.data.wrong}Y ${b.data.blank}B · ${b.data.net.toFixed(2)} Net`,
          bx + 14,
          y1 + 35
        );
      });
      y1 += 46;
    }
  }

  // 2. Tek Sınav -> Ders Bazlı Net & Kurum Ort. Grafiği | Çoklu Sınav -> Dönemsel Gelişim Grafiği
  y1 += 24;
  ctx1.fillStyle = '#0f172a';
  ctx1.font = '800 19.5px "Plus Jakarta Sans", sans-serif';
  ctx1.textAlign = 'left';
  const isSingleSubjParent = report.subjectRows.length <= 1;
  ctx1.fillText(
    report.isSingleExam
      ? isSingleSubjParent
        ? '2. KONU HAKİMİYETİ DAĞILIMI VE ÖNCELİKLİ KONU EKSİKLERİ'
        : '2. DERS BAZLI NET VS KURUM ORTALAMASI VE ÖNCELİKLİ KONULAR'
      : '2. DENEME BAZLI NET GELİŞİMİ VE ÖNCELİKLİ KONU EKSİKLERİ',
    58,
    y1
  );
  y1 += 14;

  const totalAvailBoxH = Math.max(260, A4_H - 115 - y1);
  const weakTopicsPreview = report.prioritizedTopics
    .filter((t) => t.status !== 'Tam Hakimiyet')
    .slice(0, 4);
  const hasTopicPreviewStrip = weakTopicsPreview.length > 0 && totalAvailBoxH >= 400;
  const chartBoxY = y1;
  const chartBoxH = hasTopicPreviewStrip ? totalAvailBoxH - 174 : totalAvailBoxH;

  ctx1.fillStyle = '#f8fafc';
  ctx1.fillRect(58, chartBoxY, A4_W - 116, chartBoxH);
  ctx1.strokeStyle = '#cbd5e1';
  ctx1.lineWidth = 2;
  ctx1.strokeRect(58, chartBoxY, A4_W - 116, chartBoxH);

  const plotX = 128;
  const plotY = chartBoxY + 54;
  const plotW = A4_W - 116 - 112;
  const plotH = Math.max(115, chartBoxH - 102);

  if (report.isSingleExam) {
    if (isSingleSubjParent && report.prioritizedTopics.length > 0) {
      ctx1.fillStyle = '#0d9488';
      ctx1.fillRect(82, chartBoxY + 18, 18, 12);
      ctx1.fillStyle = '#0f172a';
      ctx1.font = '700 14px "DM Sans", sans-serif';
      ctx1.fillText('Konu Hakimiyet Oranı (%)', 108, chartBoxY + 29);

      const topicBars = report.prioritizedTopics.slice(0, 6);
      for (let gi = 0; gi <= 4; gi++) {
        const val = gi * 25;
        const gy = plotY + plotH - (gi / 4) * plotH;
        ctx1.strokeStyle = '#e2e8f0';
        ctx1.lineWidth = 1;
        ctx1.beginPath();
        ctx1.moveTo(plotX, gy);
        ctx1.lineTo(plotX + plotW, gy);
        ctx1.stroke();
        ctx1.fillStyle = '#64748b';
        ctx1.font = '600 12px "JetBrains Mono", monospace';
        ctx1.textAlign = 'right';
        ctx1.fillText(`%${val}`, plotX - 10, gy + 4);
      }

      const slotW = plotW / Math.max(1, topicBars.length);
      const barW = Math.min(54, slotW * 0.45);
      topicBars.forEach((tb, idx) => {
        const cx = plotX + idx * slotW + slotW / 2;
        const barH = Math.max(6, (tb.masteryPct / 100) * plotH);
        ctx1.fillStyle =
          tb.masteryPct >= 75 ? '#10b981' : tb.masteryPct >= 45 ? '#f59e0b' : '#e11d48';
        ctx1.fillRect(cx - barW / 2, plotY + plotH - barH, barW, barH);
        ctx1.fillStyle = '#0f172a';
        ctx1.font = '800 13px "JetBrains Mono", monospace';
        ctx1.textAlign = 'center';
        ctx1.fillText(`%${tb.masteryPct}`, cx, plotY + plotH - barH - 8);
        ctx1.fillStyle = '#334155';
        ctx1.font = '600 11.5px "DM Sans", sans-serif';
        ctx1.fillText(tb.topic.slice(0, 16), cx, plotY + plotH + 22);
      });
    } else {
      ctx1.fillStyle = '#1d4ed8';
      ctx1.fillRect(82, chartBoxY + 18, 18, 12);
      ctx1.fillStyle = '#0f172a';
      ctx1.font = '700 14px "DM Sans", sans-serif';
      ctx1.fillText('Öğrenci Neti', 108, chartBoxY + 29);

      ctx1.fillStyle = '#10b981';
      ctx1.fillRect(240, chartBoxY + 18, 18, 12);
      ctx1.fillStyle = '#0f172a';
      ctx1.fillText('Kurum Ortalaması', 266, chartBoxY + 29);

      const subjBars = report.subjectRows.slice(0, 6);
      const maxSubjNet = Math.max(
        5,
        ...subjBars.map((s) => Math.max(s.total, s.net, s.academyAvgNet))
      );

      for (let gi = 0; gi <= 4; gi++) {
        const val = (maxSubjNet * gi) / 4;
        const gy = plotY + plotH - (gi / 4) * plotH;
        ctx1.strokeStyle = '#e2e8f0';
        ctx1.lineWidth = 1;
        ctx1.beginPath();
        ctx1.moveTo(plotX, gy);
        ctx1.lineTo(plotX + plotW, gy);
        ctx1.stroke();
        ctx1.fillStyle = '#64748b';
        ctx1.font = '600 12px "JetBrains Mono", monospace';
        ctx1.textAlign = 'right';
        ctx1.fillText(val.toFixed(0), plotX - 10, gy + 4);
      }

      const slotW = plotW / Math.max(1, subjBars.length);
      const barW = Math.min(40, slotW * 0.28);
      subjBars.forEach((sb, idx) => {
        const cx = plotX + idx * slotW + slotW / 2;
        const stuH = Math.max(4, (Math.max(0, sb.net) / maxSubjNet) * plotH);
        const avgH = Math.max(4, (Math.max(0, sb.academyAvgNet) / maxSubjNet) * plotH);

        ctx1.fillStyle = '#1d4ed8';
        ctx1.fillRect(cx - barW - 3, plotY + plotH - stuH, barW, stuH);

        ctx1.fillStyle = '#10b981';
        ctx1.fillRect(cx + 3, plotY + plotH - avgH, barW, avgH);

        ctx1.fillStyle = '#0f172a';
        ctx1.font = '800 12.5px "JetBrains Mono", monospace';
        ctx1.textAlign = 'center';
        ctx1.fillText(sb.net.toFixed(1), cx - barW / 2 - 3, plotY + plotH - stuH - 7);

        ctx1.fillStyle = '#334155';
        ctx1.font = '700 12px "DM Sans", sans-serif';
        ctx1.fillText(sb.subject.slice(0, 14), cx, plotY + plotH + 22);
      });
    }
  } else {
    ctx1.fillStyle = '#1d4ed8';
    ctx1.fillRect(82, chartBoxY + 18, 18, 12);
    ctx1.fillStyle = '#0f172a';
    ctx1.font = '700 14px "DM Sans", sans-serif';
    ctx1.fillText('Öğrenci Neti', 108, chartBoxY + 29);

    ctx1.fillStyle = '#10b981';
    ctx1.fillRect(240, chartBoxY + 18, 18, 12);
    ctx1.fillStyle = '#0f172a';
    ctx1.fillText('Kurum Ortalaması', 266, chartBoxY + 29);

    const maxChartNet = Math.max(
      10,
      report.metrics.totalQuestions,
      ...report.trendSeries.map((t) => Math.max(t.studentNet, t.academyAvgNet))
    );

    for (let gi = 0; gi <= 4; gi++) {
      const val = (maxChartNet * gi) / 4;
      const gy = plotY + plotH - (gi / 4) * plotH;
      ctx1.strokeStyle = '#e2e8f0';
      ctx1.lineWidth = 1;
      ctx1.beginPath();
      ctx1.moveTo(plotX, gy);
      ctx1.lineTo(plotX + plotW, gy);
      ctx1.stroke();

      ctx1.fillStyle = '#64748b';
      ctx1.font = '600 12.5px "JetBrains Mono", monospace';
      ctx1.textAlign = 'right';
      ctx1.fillText(val.toFixed(0), plotX - 12, gy + 4);
    }

    const count = Math.max(1, report.trendSeries.length);
    const slotW = plotW / count;
    const barW = Math.min(44, slotW * 0.28);

    report.trendSeries.forEach((pt, idx) => {
      const cx = plotX + idx * slotW + slotW / 2;
      const stuH = Math.max(4, (pt.studentNet / maxChartNet) * plotH);
      const avgH = Math.max(4, (pt.academyAvgNet / maxChartNet) * plotH);

      ctx1.fillStyle = pt.isCurrent ? '#0f172a' : '#1d4ed8';
      ctx1.fillRect(cx - barW - 3, plotY + plotH - stuH, barW, stuH);

      ctx1.fillStyle = '#10b981';
      ctx1.fillRect(cx + 3, plotY + plotH - avgH, barW, avgH);

      ctx1.fillStyle = '#0f172a';
      ctx1.font = '800 13px "JetBrains Mono", monospace';
      ctx1.textAlign = 'center';
      ctx1.fillText(pt.studentNet.toFixed(1), cx - barW / 2 - 3, plotY + plotH - stuH - 8);

      ctx1.fillStyle = pt.isCurrent ? '#0f172a' : '#475569';
      ctx1.font = pt.isCurrent ? '800 13px "DM Sans", sans-serif' : '600 12.5px "DM Sans", sans-serif';
      ctx1.fillText(pt.label.slice(0, 26), cx, plotY + plotH + 22);
    });
  }

  if (hasTopicPreviewStrip) {
    const gapBoxY = chartBoxY + chartBoxH + 14;
    const gapBoxH = 158;
    ctx1.fillStyle = '#fff1f2';
    ctx1.fillRect(58, gapBoxY, A4_W - 116, gapBoxH);
    ctx1.fillStyle = '#e11d48';
    ctx1.fillRect(58, gapBoxY, A4_W - 116, 4);
    ctx1.strokeStyle = '#fecdd3';
    ctx1.lineWidth = 1.5;
    ctx1.strokeRect(58, gapBoxY, A4_W - 116, gapBoxH);

    ctx1.textAlign = 'left';
    ctx1.fillStyle = '#9f1239';
    ctx1.font = '800 15px "Plus Jakarta Sans", sans-serif';
    ctx1.fillText('ÖNCELİKLİ KONU EKSİKLERİ VE TELAFİ ODAĞI (SAYFA 1 ÖZETİ)', 78, gapBoxY + 26);

    const cardCols = 2;
    const tCardW = (A4_W - 116 - 48) / cardCols;
    weakTopicsPreview.forEach((t, idx) => {
      const col = idx % 2;
      const row = Math.floor(idx / 2);
      const tx = 76 + col * (tCardW + 16);
      const ty = gapBoxY + 42 + row * 52;
      ctx1.fillStyle = '#ffffff';
      ctx1.fillRect(tx, ty, tCardW, 44);
      ctx1.strokeStyle = '#fda4af';
      ctx1.lineWidth = 1;
      ctx1.strokeRect(tx, ty, tCardW, 44);

      ctx1.fillStyle = '#0f172a';
      ctx1.font = '700 12.5px "DM Sans", sans-serif';
      ctx1.fillText(`${t.subject}: ${t.topic}`.slice(0, 42), tx + 10, ty + 18);

      ctx1.fillStyle = '#be123c';
      ctx1.font = '700 11.5px "JetBrains Mono", monospace';
      ctx1.fillText(
        `Hakimiyet: %${t.masteryPct} · ${t.wrong}Y ${t.blank}B · ${t.status}`,
        tx + 10,
        ty + 35
      );
    });
  }

  // Clean Minimal Footer Page 1
  ctx1.fillStyle = '#0f172a';
  ctx1.fillRect(34, A4_H - 90, A4_W - 68, 56);
  ctx1.fillStyle = '#ffffff';
  ctx1.font = '700 15.5px "DM Sans", sans-serif';
  ctx1.textAlign = 'center';
  ctx1.fillText(
    `${report.institutionName} · ${report.examTitle}${report.publisherName ? ` · ${report.publisherName}` : ''} · Sayfa 1 / 2`,
    A4_W / 2,
    A4_H - 56
  );

  // ==================== SAYFA 2: KONU EKSİKLERİ, ETÜT TAKVİMİ & EVDE ÇALIŞMA PLANI ====================
  const c2 = document.createElement('canvas');
  c2.width = A4_W;
  c2.height = A4_H;
  const ctx2 = c2.getContext('2d')!;

  ctx2.fillStyle = '#ffffff';
  ctx2.fillRect(0, 0, A4_W, A4_H);
  ctx2.strokeStyle = gradeTheme.borderColor;
  ctx2.lineWidth = 4;
  ctx2.strokeRect(34, 34, A4_W - 68, A4_H - 68);

  const hGrad2 = ctx2.createLinearGradient(34, 34, A4_W - 34, 120);
  hGrad2.addColorStop(0, gradeTheme.headerStart);
  hGrad2.addColorStop(0.55, gradeTheme.headerMid);
  hGrad2.addColorStop(1, gradeTheme.isLgs ? gradeTheme.headerEnd : '#047857');
  ctx2.fillStyle = hGrad2;
  ctx2.fillRect(34, 34, A4_W - 68, 86);
  drawAcademyCrestCanvas(ctx2, 88, 77, 28, preset);

  ctx2.textAlign = 'left';
  ctx2.fillStyle = '#ffffff';
  ctx2.font = '800 23px "Plus Jakarta Sans", sans-serif';
  ctx2.fillText(
    `${report.studentName.toUpperCase()} — KONU EKSİKLERİ VE VELİ REHBERİ`,
    134,
    72,
    A4_W - 190
  );
  ctx2.fillStyle = '#fde68a';
  ctx2.font = '700 14.5px "JetBrains Mono", monospace';
  ctx2.fillText(
    `${report.institutionName} · ${report.examTitle} · ${report.gradeShortLabel} (${report.classroom})`,
    134,
    100,
    A4_W - 190
  );

  // 3. Konu Eksikleri ve Kazanım Analizi Tablosu
  let y2 = 158;
  ctx2.fillStyle = '#0f172a';
  ctx2.font = '800 20px "Plus Jakarta Sans", sans-serif';
  ctx2.fillText('3. ÖNCELİKLİ KONU EKSİKLERİ VE KAZANIM ANALİZİ', 58, y2);
  y2 += 14;

  const tCols = [58, 225, 535, 645, 705, 765, 825, 1005, 1182];
  const tHeaders = ['Ders', 'Konu / Kazanım Başlığı', 'Kod', 'D', 'Y', 'B', 'İlerleme %', 'Başarı Durumu'];
  ctx2.fillStyle = '#0f172a';
  ctx2.fillRect(58, y2, A4_W - 116, 36);
  ctx2.fillStyle = '#ffffff';
  ctx2.font = '700 13.5px "DM Sans", sans-serif';
  tHeaders.forEach((h, idx) => {
    const isNum = idx >= 3 && idx <= 5;
    ctx2.textAlign = isNum ? 'right' : 'left';
    const tx = isNum ? tCols[idx + 1] - 10 : tCols[idx] + 10;
    ctx2.fillText(h, tx, y2 + 23);
  });
  y2 += 36;

  if (report.prioritizedTopics.length === 0) {
    const emptyRowH = 44;
    ctx2.fillStyle = '#f8fafc';
    ctx2.fillRect(58, y2, A4_W - 116, emptyRowH);
    ctx2.strokeStyle = '#e2e8f0';
    ctx2.lineWidth = 1;
    ctx2.strokeRect(58, y2, A4_W - 116, emptyRowH);
    ctx2.textAlign = 'center';
    ctx2.fillStyle = '#475569';
    ctx2.font = '600 14px "DM Sans", sans-serif';
    ctx2.fillText(
      'Henüz değerlendirilen deneme sınavı olmadığı için öncelikli konu eksiği kaydı bulunmamaktadır.',
      A4_W / 2,
      y2 + 27
    );
    y2 += emptyRowH;
  } else {
    report.prioritizedTopics.slice(0, 8).forEach((t, idx) => {
      const rowH = 38;
      ctx2.fillStyle = idx % 2 === 0 ? '#ffffff' : '#f8fafc';
      ctx2.fillRect(58, y2, A4_W - 116, rowH);
      ctx2.strokeStyle = '#e2e8f0';
      ctx2.lineWidth = 1;
      ctx2.strokeRect(58, y2, A4_W - 116, rowH);

      ctx2.textAlign = 'left';
      ctx2.fillStyle = '#0f172a';
      ctx2.font = '700 13.5px "DM Sans", sans-serif';
      ctx2.fillText(t.subject.slice(0, 18), tCols[0] + 10, y2 + 24);
      ctx2.font = '500 13.5px "DM Sans", sans-serif';
      ctx2.fillText(t.topic.slice(0, 38), tCols[1] + 10, y2 + 24);
      ctx2.fillStyle = '#64748b';
      ctx2.font = '600 12.5px "JetBrains Mono", monospace';
      ctx2.fillText(t.gainCode.slice(0, 13), tCols[2] + 10, y2 + 24);

      const nums = [String(t.correct), String(t.wrong), String(t.blank)];
      nums.forEach((nv, ni) => {
        ctx2.textAlign = 'right';
        ctx2.fillStyle = ni === 0 ? '#047857' : ni === 1 ? '#be123c' : '#0f172a';
        ctx2.font = '700 13.5px "JetBrains Mono", monospace';
        ctx2.fillText(nv, tCols[ni + 4] - 10, y2 + 24);
      });

      const topicVisual = resolveTopicProgressVisual(t.masteryPct);
      drawInlineProgressBar(ctx2, {
        x: tCols[6] + 10,
        y: y2 + 14,
        w: 102,
        h: 10,
        pct: t.masteryPct,
        visual: topicVisual,
      });
      ctx2.textAlign = 'right';
      ctx2.fillStyle = topicVisual.accentColor;
      ctx2.font = '800 13.5px "JetBrains Mono", monospace';
      ctx2.fillText(`%${t.masteryPct}`, tCols[7] - 10, y2 + 24);

      drawTierPillBadge(ctx2, {
        x: tCols[7] + 12,
        y: y2 + 8,
        w: 152,
        h: 22,
        visual: topicVisual,
        text: topicVisual.label.toUpperCase(),
        fontSize: 10,
      });

      y2 += rowH;
    });
  }

  // 4 & 5 Side-by-side: Zorluk/Hata Profili + Etüt Takvimi & Evde Çalışma Planı
  const midY = Math.max(y2 + 28, 540);
  const colW = (A4_W - 116 - 24) / 2;
  const midH = 390;

  ctx2.fillStyle = '#eff6ff';
  ctx2.fillRect(58, midY, colW, midH);
  ctx2.strokeStyle = '#3b82f6';
  ctx2.lineWidth = 2;
  ctx2.strokeRect(58, midY, colW, midH);

  ctx2.textAlign = 'left';
  ctx2.fillStyle = '#1e3a8a';
  ctx2.font = '800 18px "Plus Jakarta Sans", sans-serif';
  ctx2.fillText('4. ZORLUK DÜZEYİ VE HATA PROFİLİ', 78, midY + 34);

  const diffColors = ['#10b981', '#2563eb', '#f59e0b'];
  report.difficultyMetrics.slice(0, 3).forEach((d, idx) => {
    const dy = midY + 68 + idx * 46;
    const dc = diffColors[idx % diffColors.length];
    ctx2.fillStyle = '#0f172a';
    ctx2.font = '700 14px "DM Sans", sans-serif';
    ctx2.textAlign = 'left';
    ctx2.fillText(`${d.difficulty} Sorular (${d.correct}/${d.total} Doğru)`, 78, dy);
    ctx2.textAlign = 'right';
    ctx2.fillStyle = dc;
    ctx2.fillText(`%${d.successPct}`, 58 + colW - 22, dy);

    ctx2.fillStyle = '#dbeafe';
    ctx2.fillRect(78, dy + 8, colW - 44, 10);
    ctx2.fillStyle = dc;
    ctx2.fillRect(78, dy + 8, ((colW - 44) * d.successPct) / 100, 10);
  });

  ctx2.textAlign = 'left';
  ctx2.fillStyle = '#9f1239';
  ctx2.font = '800 16px "Plus Jakarta Sans", sans-serif';
  ctx2.fillText('Hata Nedenleri Özeti:', 78, midY + 225);

  report.errorDistribution.slice(0, 4).forEach((er, idx) => {
    const ey = midY + 255 + idx * 31;
    ctx2.fillStyle = '#334155';
    ctx2.font = '600 14px "DM Sans", sans-serif';
    ctx2.textAlign = 'left';
    ctx2.fillText(`• ${er.label}`, 80, ey);
    ctx2.textAlign = 'right';
    ctx2.fillStyle = '#be123c';
    ctx2.font = '700 14px "JetBrains Mono", monospace';
    ctx2.fillText(`${er.count} soru (%${er.pct})`, 58 + colW - 22, ey);
  });

  const rightCardX = 58 + colW + 24;
  ctx2.fillStyle = '#ecfdf5';
  ctx2.fillRect(rightCardX, midY, colW, midH);
  ctx2.strokeStyle = '#059669';
  ctx2.lineWidth = 2;
  ctx2.strokeRect(rightCardX, midY, colW, midH);

  ctx2.textAlign = 'left';
  ctx2.fillStyle = '#065f46';
  ctx2.font = '800 18px "Plus Jakarta Sans", sans-serif';
  ctx2.fillText('5. ETÜT TAKVİMİ VE EVDE DESTEK PLANI', rightCardX + 20, midY + 34);

  ctx2.fillStyle = '#ffffff';
  ctx2.fillRect(rightCardX + 18, midY + 50, colW - 36, 76);
  ctx2.strokeStyle = '#10b981';
  ctx2.lineWidth = 1.5;
  ctx2.strokeRect(rightCardX + 18, midY + 50, colW - 36, 76);

  ctx2.fillStyle = '#047857';
  ctx2.font = '800 13.5px "DM Sans", sans-serif';
  ctx2.fillText('ETÜT / TELAFİ PLANLAMASI:', rightCardX + 32, midY + 74);
  ctx2.fillStyle = '#0f172a';
  ctx2.font = '700 14px "DM Sans", sans-serif';
  const etutLines = wrapTextLines(ctx2, report.nextStudySession.summaryLine, colW - 64).slice(0, 2);
  etutLines.forEach((el, idx) => {
    ctx2.fillText(el, rightCardX + 32, midY + 98 + idx * 18);
  });

  ctx2.fillStyle = '#065f46';
  ctx2.font = '800 15px "Plus Jakarta Sans", sans-serif';
  ctx2.fillText('Velimiz İçin 4 Adımlık Destek Rehberi:', rightCardX + 20, midY + 154);

  let py = midY + 180;
  report.homeActionPlan.forEach((step, idx) => {
    ctx2.fillStyle = '#1e293b';
    ctx2.font = '500 13.5px "DM Sans", sans-serif';
    const lines = wrapTextLines(ctx2, `${idx + 1}. ${step}`, colW - 44).slice(0, 3);
    lines.forEach((ln) => {
      if (py < midY + midH - 14) {
        ctx2.fillText(ln, rightCardX + 20, py);
        py += 19;
      }
    });
    py += 6;
  });

  // 6. Veliye Özel Akademik Değerlendirme Notu
  const noteY = midY + midH + 26;
  const noteH = 380;
  ctx2.fillStyle = '#f8fafc';
  ctx2.fillRect(58, noteY, A4_W - 116, noteH);
  ctx2.strokeStyle = gradeTheme.borderColor;
  ctx2.lineWidth = 2.5;
  ctx2.strokeRect(58, noteY, A4_W - 116, noteH);

  ctx2.textAlign = 'left';
  ctx2.fillStyle = gradeTheme.headerMid;
  ctx2.font = '800 19px "Plus Jakarta Sans", sans-serif';
  ctx2.fillText('6. VELİYE ÖZEL AKADEMİK DEĞERLENDİRME VE BİLGİLENDİRME NOTU', 80, noteY + 38);

  ctx2.fillStyle = '#1e293b';
  ctx2.font = '500 16px "DM Sans", sans-serif';
  let ny = noteY + 76;
  const noteParagraphs = report.parentNote.split(/\n+/);
  for (const para of noteParagraphs) {
    const trimmed = para.trim();
    if (!trimmed) continue;
    const lines = wrapTextLines(ctx2, trimmed, A4_W - 164);
    for (const ln of lines) {
      if (ny < noteY + noteH - 22) {
        ctx2.fillText(ln, 80, ny);
        ny += 25;
      }
    }
    ny += 6;
  }

  // Subtle Bottom Area: Kurum + Deneme Adı + QR + Compact Short Signature
  const sigY = 1395;
  ctx2.textAlign = 'left';
  ctx2.fillStyle = gradeTheme.headerMid;
  ctx2.font = '700 18px "Plus Jakarta Sans", sans-serif';
  ctx2.fillText(`${report.institutionName}`, 64, sigY + 38);
  ctx2.fillStyle = '#475569';
  ctx2.font = '600 15px "DM Sans", sans-serif';
  ctx2.fillText(
    `${report.examTitle}${report.publisherName ? ` · ${report.publisherName}` : ''} · ${report.examDate}`,
    64,
    sigY + 66
  );

  await drawQrBadgeOnCanvas(ctx2, A4_W - 430, sigY - 8, 86, qrCodeDataUrl, 'Optik Analiz QR');

  draw3DFurkanSignature(ctx2, A4_W - 235, sigY + 4, '#0f172a', '#f59e0b', 0.52);
  ctx2.textAlign = 'center';
  ctx2.fillStyle = '#475569';
  ctx2.font = '700 14px "DM Sans", sans-serif';
  ctx2.fillText(shortSig, A4_W - 170, sigY + 76);

  ctx2.fillStyle = '#0f172a';
  ctx2.fillRect(34, A4_H - 90, A4_W - 68, 56);
  ctx2.fillStyle = '#ffffff';
  ctx2.font = '700 15.5px "DM Sans", sans-serif';
  ctx2.fillText(
    `${report.institutionName} · ${report.examTitle}${report.publisherName ? ` · ${report.publisherName}` : ''} · Sayfa 2 / 2`,
    A4_W / 2,
    A4_H - 56
  );

  if (input.previewOnly) {
    return {
      bytes: new Uint8Array(0),
      filename: report.safeFilename,
      report,
      pageDataUrls: [c1.toDataURL('image/jpeg', 0.92), c2.toDataURL('image/jpeg', 0.92)],
    };
  }

  const pageDataUrls = [c1.toDataURL('image/png'), c2.toDataURL('image/png')];
  const pdfDoc = await PDFDocument.create();
  for (const dataUrl of pageDataUrls) {
    const pngBytes = dataUrlToUint8Array(dataUrl);
    const img = await pdfDoc.embedPng(pngBytes);
    const page = pdfDoc.addPage([595.28, 841.89]);
    page.drawImage(img, { x: 0, y: 0, width: 595.28, height: 841.89 });
  }

  return {
    bytes: await pdfDoc.save(),
    filename: report.safeFilename,
    report,
    pageDataUrls,
  };
}

/**
 * Generates a structured multi-section Global Institution Ranking PDF report
 * designed for sharing with school administrators:
 * Page 1: Executive KPI summary, Institution Overview, Grade-Level Comparison Bars, Classroom Breakdown
 * Page 2+: Full Comparative Student Leaderboard
 */
export async function generateGlobalInstitutionRankingPdf(params: {
  report: InstitutionRankingsReport;
  institutionName: string;
  institutionCode8: string;
  periodLabel: string;
  sourceLabel: string;
  signatureName: string;
  logoStyleId?: CoverConfig['logoStyleId'];
}): Promise<Uint8Array> {
  const { report, institutionName, institutionCode8, periodLabel, sourceLabel, signatureName } = params;
  const preset = getLogoPreset(params.logoStyleId);
  const pdfDoc = await PDFDocument.create();

  const createA4Canvas = () => {
    const c = document.createElement('canvas');
    c.width = A4_W;
    c.height = A4_H;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, A4_W, A4_H);
    return { c, ctx };
  };

  const drawHeader = (ctx: CanvasRenderingContext2D, title: string, subtitle: string, pageNum: number, totalPages: number) => {
    ctx.fillStyle = preset.primaryColor;
    ctx.fillRect(36, 36, A4_W - 72, 108);
    ctx.fillStyle = preset.goldColor;
    ctx.fillRect(36, 138, A4_W - 72, 6);

    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    drawFittedSingleLineText(ctx, title, 58, 74, A4_W - 360, '800', '"Plus Jakarta Sans", sans-serif', 24, 15);
    ctx.fillStyle = '#e2e8f0';
    ctx.font = '600 13.5px "DM Sans", sans-serif';
    ctx.fillText(subtitle, 58, 108);

    ctx.textAlign = 'right';
    ctx.fillStyle = '#ffffff';
    ctx.font = '700 13px "JetBrains Mono", monospace';
    ctx.fillText(`KURUM: ${institutionCode8}`, A4_W - 58, 72);
    ctx.font = '600 12px "DM Sans", sans-serif';
    ctx.fillText(`${new Date().toLocaleDateString('tr-TR')} · Sayfa ${pageNum}/${totalPages}`, A4_W - 58, 106);
  };

  const drawFooter = (ctx: CanvasRenderingContext2D) => {
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(36, A4_H - 76, A4_W - 72, 42);
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.font = '700 12px "DM Sans", sans-serif';
    ctx.fillText(
      `${institutionName.toUpperCase()} · KÜRESEL KURUM & SINIF BAŞARI SIRALAMASI YÖNETİCİ RAPORU`,
      56,
      A4_H - 55
    );
    ctx.textAlign = 'right';
    ctx.fillText(`İmza: ${signatureName}`, A4_W - 56, A4_H - 55);
  };

  const rowsPerLeaderboardPage = 24;
  const studentChunks: typeof report.overallRanking[] = [];
  for (let i = 0; i < report.overallRanking.length; i += rowsPerLeaderboardPage) {
    studentChunks.push(report.overallRanking.slice(i, i + rowsPerLeaderboardPage));
  }
  const totalPages = Math.max(2, 1 + Math.max(1, studentChunks.length));

  // PAGE 1: Executive Summary + Institution Summaries + Grade Comparison Bars + Classroom Breakdown
  const p1 = createA4Canvas();
  drawHeader(
    p1.ctx,
    'KÜRESEL KURUM & SINIF BAŞARI SIRALAMASI',
    `${institutionName} · Dönem: ${periodLabel} · Kapsam: ${sourceLabel}`,
    1,
    totalPages
  );

  // KPI Strip (4 boxes)
  const kpis = [
    { label: 'TOPLAM ÖLÇÜM', val: String(report.totalEntries) },
    { label: 'ORTALAMA NET', val: report.avgNet.toFixed(2) },
    { label: 'ORTALAMA PUAN', val: report.avgScore.toFixed(1) },
    { label: 'GENEL BAŞARI', val: `%${report.avgSuccessPct}` },
  ];
  const kpiW = (A4_W - 72 - 36) / 4;
  kpis.forEach((k, idx) => {
    const kx = 36 + idx * (kpiW + 12);
    p1.ctx.fillStyle = '#f8fafc';
    p1.ctx.fillRect(kx, 164, kpiW, 82);
    p1.ctx.strokeStyle = '#cbd5e1';
    p1.ctx.lineWidth = 1.5;
    p1.ctx.strokeRect(kx, 164, kpiW, 82);

    p1.ctx.fillStyle = '#475569';
    p1.ctx.textAlign = 'left';
    p1.ctx.font = '700 11px "DM Sans", sans-serif';
    p1.ctx.fillText(k.label, kx + 14, 186);

    p1.ctx.fillStyle = preset.primaryColor;
    p1.ctx.font = '800 26px "JetBrains Mono", monospace';
    p1.ctx.fillText(k.val, kx + 14, 222);
  });

  // Section A: Grade-Level Comparison Side-by-Side Bars
  let curY = 276;
  p1.ctx.fillStyle = '#0f172a';
  p1.ctx.font = '800 15px "Plus Jakarta Sans", sans-serif';
  p1.ctx.textAlign = 'left';
  p1.ctx.fillText('1. SINIF DÜZEYLERİ KARŞILAŞTIRMA ÖZETİ (NET & BAŞARI %)', 36, curY);
  curY += 22;

  const gradeRows = report.stackedGradeRankings.slice(0, 6);
  const maxAvgNet = Math.max(1, ...gradeRows.map((g) => g.avgNet));
  gradeRows.forEach((g) => {
    p1.ctx.fillStyle = '#f8fafc';
    p1.ctx.fillRect(36, curY, A4_W - 72, 40);
    p1.ctx.strokeStyle = '#e2e8f0';
    p1.ctx.strokeRect(36, curY, A4_W - 72, 40);

    p1.ctx.fillStyle = '#0f172a';
    p1.ctx.font = '700 13px "DM Sans", sans-serif';
    p1.ctx.textAlign = 'left';
    p1.ctx.fillText(`${g.gradeLabel} (${g.studentCount} Kayıt · ${g.classroomCount} Şube)`, 50, curY + 20);

    const barX = 400;
    const barW = 360;
    p1.ctx.fillStyle = '#e2e8f0';
    p1.ctx.fillRect(barX, curY + 12, barW, 16);
    p1.ctx.fillStyle = preset.primaryColor;
    p1.ctx.fillRect(barX, curY + 12, Math.max(8, (g.avgNet / maxAvgNet) * barW), 16);

    p1.ctx.fillStyle = '#0f172a';
    p1.ctx.font = '700 12.5px "JetBrains Mono", monospace';
    p1.ctx.textAlign = 'right';
    p1.ctx.fillText(
      `Ort: ${g.avgNet.toFixed(2)} Net · ${g.avgScore.toFixed(1)} P · %${g.avgSuccessPct}`,
      A4_W - 50,
      curY + 20
    );
    curY += 46;
  });

  // Section B: Institution Summary Table
  curY += 16;
  p1.ctx.fillStyle = '#0f172a';
  p1.ctx.font = '800 15px "Plus Jakarta Sans", sans-serif';
  p1.ctx.textAlign = 'left';
  p1.ctx.fillText('2. KURUM BAZLI GENEL PERFORMANS ÖZETİ', 36, curY);
  curY += 18;

  p1.ctx.fillStyle = preset.primaryColor;
  p1.ctx.fillRect(36, curY, A4_W - 72, 32);
  p1.ctx.fillStyle = '#ffffff';
  p1.ctx.font = '700 11.5px "DM Sans", sans-serif';
  p1.ctx.fillText('KURUM ADI', 50, curY + 16);
  p1.ctx.fillText('KOD', 370, curY + 16);
  p1.ctx.fillText('ÖLÇÜM', 490, curY + 16);
  p1.ctx.fillText('ORT. NET', 600, curY + 16);
  p1.ctx.fillText('ORT. PUAN', 720, curY + 16);
  p1.ctx.fillText('BAŞARI %', 840, curY + 16);
  p1.ctx.fillText('LİDER ÖĞRENCİ', 945, curY + 16);
  curY += 32;

  report.institutionSummaries.slice(0, 5).forEach((inst, idx) => {
    p1.ctx.fillStyle = idx % 2 === 0 ? '#ffffff' : '#f8fafc';
    p1.ctx.fillRect(36, curY, A4_W - 72, 34);
    p1.ctx.strokeStyle = '#e2e8f0';
    p1.ctx.strokeRect(36, curY, A4_W - 72, 34);

    p1.ctx.fillStyle = '#0f172a';
    p1.ctx.font = '700 12px "DM Sans", sans-serif';
    p1.ctx.fillText(inst.institutionName.slice(0, 32), 50, curY + 17);
    p1.ctx.font = '600 12px "JetBrains Mono", monospace';
    p1.ctx.fillText(inst.institutionCode8, 370, curY + 17);
    p1.ctx.fillText(String(inst.evaluationCount), 490, curY + 17);
    p1.ctx.fillText(inst.avgNet.toFixed(2), 600, curY + 17);
    p1.ctx.fillText(inst.avgScore.toFixed(1), 720, curY + 17);
    p1.ctx.fillText(`%${inst.avgSuccessPct}`, 840, curY + 17);
    p1.ctx.font = '600 11.5px "DM Sans", sans-serif';
    p1.ctx.fillText(inst.topStudentName.slice(0, 22), 945, curY + 17);
    curY += 34;
  });

  // Section C: Classroom Performance Breakdown
  curY += 22;
  p1.ctx.fillStyle = '#0f172a';
  p1.ctx.font = '800 15px "Plus Jakarta Sans", sans-serif';
  p1.ctx.textAlign = 'left';
  p1.ctx.fillText('3. SINIF / ŞUBE BAZLI KARŞILAŞTIRMALI SIRALAMA', 36, curY);
  curY += 18;

  p1.ctx.fillStyle = '#1e293b';
  p1.ctx.fillRect(36, curY, A4_W - 72, 32);
  p1.ctx.fillStyle = '#ffffff';
  p1.ctx.font = '700 11.5px "DM Sans", sans-serif';
  p1.ctx.fillText('SIRA', 50, curY + 16);
  p1.ctx.fillText('ŞUBE', 110, curY + 16);
  p1.ctx.fillText('DÜZEY', 220, curY + 16);
  p1.ctx.fillText('KURUM', 350, curY + 16);
  p1.ctx.fillText('ÖĞRENCİ', 600, curY + 16);
  p1.ctx.fillText('ORT. NET', 700, curY + 16);
  p1.ctx.fillText('ORT. PUAN', 820, curY + 16);
  p1.ctx.fillText('BAŞARI %', 950, curY + 16);
  curY += 32;

  report.classroomRankings.slice(0, 14).forEach((cls, idx) => {
    if (curY > A4_H - 125) return;
    p1.ctx.fillStyle = idx % 2 === 0 ? '#ffffff' : '#f8fafc';
    p1.ctx.fillRect(36, curY, A4_W - 72, 32);
    p1.ctx.strokeStyle = '#e2e8f0';
    p1.ctx.strokeRect(36, curY, A4_W - 72, 32);

    p1.ctx.fillStyle = '#0f172a';
    p1.ctx.font = '700 12px "JetBrains Mono", monospace';
    p1.ctx.fillText(`#${idx + 1}`, 50, curY + 16);
    p1.ctx.font = '800 12.5px "DM Sans", sans-serif';
    p1.ctx.fillText(cls.classroom, 110, curY + 16);
    p1.ctx.font = '600 12px "DM Sans", sans-serif';
    p1.ctx.fillText(cls.gradeLabel, 220, curY + 16);
    p1.ctx.fillText(cls.institutionName.slice(0, 26), 350, curY + 16);
    p1.ctx.font = '600 12px "JetBrains Mono", monospace';
    p1.ctx.fillText(String(cls.studentCount), 600, curY + 16);
    p1.ctx.fillText(cls.avgNet.toFixed(2), 700, curY + 16);
    p1.ctx.fillText(cls.avgScore.toFixed(1), 820, curY + 16);
    p1.ctx.fillText(`%${cls.avgSuccessPct}`, 950, curY + 16);
    curY += 32;
  });

  drawFooter(p1.ctx);
  const pageCanvases: HTMLCanvasElement[] = [p1.c];

  // PAGE 2+: Full Student Leaderboard
  const effectiveChunks = studentChunks.length > 0 ? studentChunks : [[]];
  effectiveChunks.forEach((chunk, chunkIdx) => {
    const p = createA4Canvas();
    drawHeader(
      p.ctx,
      'KÜRESEL ÖĞRENCİ LİDERLİK TABLOSU',
      `${institutionName} · Tüm Sınıf Düzeyleri & Kurum Karşılaştırması (${periodLabel})`,
      chunkIdx + 2,
      totalPages
    );

    let y = 172;
    p.ctx.fillStyle = preset.primaryColor;
    p.ctx.fillRect(36, y, A4_W - 72, 36);
    p.ctx.fillStyle = '#ffffff';
    p.ctx.textAlign = 'left';
    p.ctx.font = '700 11.5px "DM Sans", sans-serif';
    p.ctx.fillText('SIRA', 48, y + 18);
    p.ctx.fillText('ÖĞRENCİ ADI SOYADI', 108, y + 18);
    p.ctx.fillText('DÜZEY / ŞUBE', 380, y + 18);
    p.ctx.fillText('KURUM', 540, y + 18);
    p.ctx.fillText('DENEME / KAYNAK', 720, y + 18);
    p.ctx.fillText('NET', 945, y + 18);
    p.ctx.fillText('PUAN', 1025, y + 18);
    p.ctx.fillText('BAŞARI', 1110, y + 18);
    y += 36;

    if (chunk.length === 0) {
      p.ctx.fillStyle = '#64748b';
      p.ctx.font = '600 14px "DM Sans", sans-serif';
      p.ctx.fillText('Seçilen filtre için henüz değerlendirilmiş deneme kaydı bulunmuyor.', 56, y + 48);
    } else {
      chunk.forEach((row, idx) => {
        p.ctx.fillStyle = idx % 2 === 0 ? '#ffffff' : '#f8fafc';
        p.ctx.fillRect(36, y, A4_W - 72, 48);
        p.ctx.strokeStyle = '#e2e8f0';
        p.ctx.strokeRect(36, y, A4_W - 72, 48);

        p.ctx.fillStyle = row.overallRank <= 3 ? preset.primaryColor : '#0f172a';
        p.ctx.font = '800 13px "JetBrains Mono", monospace';
        p.ctx.fillText(`#${row.overallRank}`, 48, y + 24);

        p.ctx.fillStyle = '#0f172a';
        p.ctx.font = '700 12.5px "DM Sans", sans-serif';
        p.ctx.fillText(row.studentName.slice(0, 26), 108, y + 24);

        p.ctx.fillStyle = '#334155';
        p.ctx.font = '600 12px "DM Sans", sans-serif';
        p.ctx.fillText(`${row.gradeLabel} · ${row.normalizedClassroom}`, 380, y + 24);
        p.ctx.fillText(row.institutionName.slice(0, 20), 540, y + 24);
        p.ctx.fillText(`${row.examTitle.slice(0, 22)}`, 720, y + 17);
        p.ctx.fillStyle = '#64748b';
        p.ctx.font = '600 10.5px "DM Sans", sans-serif';
        p.ctx.fillText(row.sourceLabel.slice(0, 24), 720, y + 34);

        p.ctx.fillStyle = '#0f172a';
        p.ctx.font = '800 12.5px "JetBrains Mono", monospace';
        p.ctx.fillText(row.totalNet.toFixed(2), 945, y + 24);
        p.ctx.fillText(row.estimatedScore.toFixed(1), 1025, y + 24);
        p.ctx.fillStyle = '#047857';
        p.ctx.fillText(`%${row.successPct}`, 1110, y + 24);
        y += 48;
      });
    }

    drawFooter(p.ctx);
    pageCanvases.push(p.c);
  });

  for (const canvasEl of pageCanvases) {
    const jpgBytes = await canvasToEncodedBytes(canvasEl, 'image/jpeg', 0.92);
    const img = await pdfDoc.embedJpg(jpgBytes);
    const page = pdfDoc.addPage([595.28, 841.89]);
    page.drawImage(img, { x: 0, y: 0, width: 595.28, height: 841.89 });
    await yieldToMainThread();
  }

  return pdfDoc.save();
}

/**
 * 30 Kişilik Farklı Yayın Denemesi Kurumsal Sıralama & Yayın Başarı Tanıtım PDF'i
 */
export async function generatePublisherCohortRankingPdf(params: {
  rows: CohortRankedStudentRow[];
  summary: PublisherCohortSummary;
  config: PublisherCohortConfig;
  academyName: string;
  institutionCode8: string;
  gradeProfile: GradeProfile;
  cover: CoverConfig;
}): Promise<Uint8Array> {
  const { rows, summary, config, academyName, institutionCode8, gradeProfile, cover } = params;
  const preset = getLogoPreset(cover.logoStyleId);
  const publisherLabel = config.publisherName.trim() || 'Özel Yayın Denemesi';
  const dateLabel = config.examDate.trim() || new Date().toLocaleDateString('tr-TR');
  const rowsPage1 = 15;
  const rowsOtherPages = 21;

  const chunks: CohortRankedStudentRow[][] = [];
  if (rows.length <= rowsPage1) {
    chunks.push(rows);
  } else {
    chunks.push(rows.slice(0, rowsPage1));
    for (let i = rowsPage1; i < rows.length; i += rowsOtherPages) {
      chunks.push(rows.slice(i, i + rowsOtherPages));
    }
  }
  const totalPages = Math.max(1, chunks.length);
  const pdfDoc = await PDFDocument.create();

  for (let p = 0; p < totalPages; p++) {
    const slice = chunks[p] || [];
    const canvas = document.createElement('canvas');
    canvas.width = A4_W;
    canvas.height = A4_H;
    const ctx = canvas.getContext('2d')!;

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, A4_W, A4_H);
    ctx.strokeStyle = preset.primaryColor;
    ctx.lineWidth = 4;
    ctx.strokeRect(32, 32, A4_W - 64, A4_H - 64);

    // Branded Header matching active institution theme & crest logo
    const hGrad = ctx.createLinearGradient(32, 32, A4_W - 32, 184);
    hGrad.addColorStop(0, '#0f172a');
    hGrad.addColorStop(0.55, preset.primaryColor);
    hGrad.addColorStop(1, preset.secondaryColor);
    ctx.fillStyle = hGrad;
    ctx.fillRect(32, 32, A4_W - 64, 150);
    ctx.fillStyle = preset.goldColor;
    ctx.fillRect(32, 182, A4_W - 64, 6);

    drawAcademyCrestCanvas(ctx, 106, 107, 42, preset);

    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#ffffff';
    drawFittedSingleLineText(
      ctx,
      `${academyName.toLocaleUpperCase('tr-TR')} — KURUMSAL DENEME SIRALAMASI`,
      172,
      78,
      A4_W - 230,
      '800',
      '"Plus Jakarta Sans", sans-serif',
      26,
      16
    );
    ctx.fillStyle = '#e0f2fe';
    drawFittedSingleLineText(
      ctx,
      `${config.examTitle} · Yayın: ${publisherLabel} · Tarih: ${dateLabel}`,
      172,
      116,
      A4_W - 230,
      '700',
      '"DM Sans", sans-serif',
      18,
      12
    );
    ctx.fillStyle = '#fde68a';
    ctx.font = '700 14px "JetBrains Mono", monospace';
    ctx.fillText(
      `${gradeProfile.shortLabel} · ${config.questionCount} SORU · ${summary.participantCount} ÖĞRENCİ · KURUM KODU: ${institutionCode8} · SAYFA ${p + 1}/${totalPages}`,
      172,
      152
    );

    let y = 204;

    // Page 1: Publisher Showcase & Institution Success Highlight + Top 3 Podium
    if (p === 0) {
      // Publisher Showcase Box
      ctx.fillStyle = '#f8fafc';
      ctx.fillRect(54, y, A4_W - 108, 128);
      ctx.strokeStyle = preset.goldColor;
      ctx.lineWidth = 2;
      ctx.strokeRect(54, y, A4_W - 108, 128);

      ctx.fillStyle = preset.primaryColor;
      ctx.fillRect(54, y, 8, 128);

      ctx.textAlign = 'left';
      ctx.fillStyle = '#0f172a';
      ctx.font = '800 16px "Plus Jakarta Sans", sans-serif';
      ctx.fillText(
        `YAYIN & KURUM BAŞARI ÖZETİ: ${publisherLabel.toLocaleUpperCase('tr-TR')}`,
        78,
        y + 26
      );
      ctx.fillStyle = '#475569';
      ctx.font = '600 13.5px "DM Sans", sans-serif';
      const promoLine =
        config.publisherPromoNote.trim() ||
        `${academyName} öğrencilerimizin ${publisherLabel} denemesindeki kurum başarı ve sıralama performansıdır.`;
      ctx.fillText(promoLine.slice(0, 96), 78, y + 50);

      const statW = (A4_W - 156 - 36) / 4;
      const stats = [
        { k: 'KATILIMCI', v: `${summary.participantCount} Öğrenci` },
        { k: 'KURUM ORT. NET', v: `${summary.avgNet.toFixed(2)} Net` },
        { k: 'KURUM ORT. PUAN', v: `${summary.avgScore.toFixed(1)} P` },
        { k: 'KURUM BAŞARI / ZİRVE', v: `%${summary.avgSuccessPct} · ${summary.topScore.toFixed(1)} P` },
      ];
      stats.forEach((st, idx) => {
        const sx = 78 + idx * (statW + 12);
        const sy = y + 68;
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(sx, sy, statW, 48);
        ctx.strokeStyle = '#cbd5e1';
        ctx.lineWidth = 1;
        ctx.strokeRect(sx, sy, statW, 48);

        ctx.fillStyle = '#64748b';
        ctx.font = '700 10.5px "DM Sans", sans-serif';
        ctx.fillText(st.k, sx + 10, sy + 16);

        ctx.fillStyle = preset.primaryColor;
        ctx.font = '800 15px "JetBrains Mono", monospace';
        ctx.fillText(st.v, sx + 10, sy + 36);
      });
      y += 146;

      // Top 3 Podium
      if (rows.length > 0) {
        const top3 = rows.slice(0, 3);
        const cardW = (A4_W - 108 - 28) / 3;
        top3.forEach((row, idx) => {
          const cx = 54 + idx * (cardW + 14);
          const bgColors = ['#fffbeb', '#f8fafc', '#fff7ed'];
          const borderColors = ['#f59e0b', '#94a3b8', '#ea580c'];
          ctx.fillStyle = bgColors[idx];
          ctx.fillRect(cx, y, cardW, 98);
          ctx.strokeStyle = borderColors[idx];
          ctx.lineWidth = 2.2;
          ctx.strokeRect(cx, y, cardW, 98);

          drawTop3MedalCanvas(ctx, cx + 40, y + 49, 24, (idx + 1) as 1 | 2 | 3);

          ctx.textAlign = 'left';
          ctx.fillStyle = '#0f172a';
          drawFittedSingleLineText(
            ctx,
            row.studentName,
            cx + 76,
            y + 28,
            cardW - 88,
            '800',
            '"Plus Jakarta Sans", sans-serif',
            17,
            11
          );
          ctx.fillStyle = '#475569';
          ctx.font = '600 13px "DM Sans", sans-serif';
          ctx.fillText(`${row.classroom} · ${row.correct}D ${row.wrong}Y ${row.blank}B`, cx + 76, y + 52);
          ctx.fillStyle = borderColors[idx];
          ctx.font = '800 15px "JetBrains Mono", monospace';
          ctx.fillText(`${row.net.toFixed(2)} Net · ${row.score.toFixed(1)} Puan`, cx + 76, y + 77);
        });
        y += 116;
      }
    }

    // Table Header (with both Kurum Sıra and Sınıf Sıra)
    const cols = [54, 118, 200, 488, 594, 678, 762, 846, 956, 1072, 1186];
    const heads = ['Kurum', 'Sınıf Sıra', 'Öğrenci Adı Soyadı', 'Sınıf', 'Doğru', 'Yanlış', 'Boş', 'Net', 'Puan', 'Başarı'];
    const tblGrad = ctx.createLinearGradient(54, y, A4_W - 54, y + 40);
    tblGrad.addColorStop(0, preset.primaryColor);
    tblGrad.addColorStop(1, preset.secondaryColor);
    ctx.fillStyle = tblGrad;
    ctx.fillRect(54, y, A4_W - 108, 40);

    ctx.fillStyle = '#ffffff';
    ctx.font = '700 13px "DM Sans", sans-serif';
    heads.forEach((h, i) => {
      const rightAlign = i >= 4;
      const centerAlign = i === 0 || i === 1;
      ctx.textAlign = rightAlign ? 'right' : centerAlign ? 'center' : 'left';
      const tx = rightAlign
        ? cols[i + 1] - 10
        : centerAlign
          ? (cols[i] + cols[i + 1]) / 2
          : cols[i] + 10;
      ctx.fillText(h, tx, y + 20);
    });
    y += 40;

    const rowH = 52;
    slice.forEach((row, idx) => {
      ctx.fillStyle = idx % 2 === 0 ? '#ffffff' : '#f8fafc';
      ctx.fillRect(54, y, A4_W - 108, rowH);
      ctx.strokeStyle = '#cbd5e1';
      ctx.lineWidth = 1;
      ctx.strokeRect(54, y, A4_W - 108, rowH);

      if (row.top3Badge) {
        drawTop3MedalCanvas(ctx, (cols[0] + cols[1]) / 2, y + rowH / 2, 16, row.top3Badge);
      } else {
        ctx.textAlign = 'center';
        ctx.fillStyle = '#334155';
        ctx.font = '800 15px "JetBrains Mono", monospace';
        ctx.fillText(`${row.rank}.`, (cols[0] + cols[1]) / 2, y + rowH / 2);
      }

      // Sınıf Sırası
      ctx.textAlign = 'center';
      ctx.fillStyle = row.classRank === 1 ? '#047857' : '#334155';
      ctx.font = '800 13px "JetBrains Mono", monospace';
      ctx.fillText(
        `${row.classRank ?? row.rank}./${row.classSize ?? summary.participantCount}`,
        (cols[1] + cols[2]) / 2,
        y + rowH / 2
      );

      ctx.textAlign = 'left';
      ctx.fillStyle = '#0f172a';
      drawFittedSingleLineText(
        ctx,
        row.studentName,
        cols[2] + 10,
        y + 20,
        cols[3] - cols[2] - 18,
        '800',
        '"Plus Jakarta Sans", sans-serif',
        15,
        11
      );
      ctx.fillStyle = '#64748b';
      ctx.font = '600 11.5px "JetBrains Mono", monospace';
      ctx.fillText(`No: ${row.studentNumber8}`, cols[2] + 10, y + 39);

      ctx.fillStyle = '#334155';
      ctx.font = '700 13.5px "DM Sans", sans-serif';
      ctx.fillText(row.classroom, cols[3] + 10, y + rowH / 2);

      ctx.textAlign = 'right';
      ctx.font = '700 14px "JetBrains Mono", monospace';
      ctx.fillStyle = '#059669';
      ctx.fillText(String(row.correct), cols[5] - 10, y + rowH / 2);
      ctx.fillStyle = '#e11d48';
      ctx.fillText(String(row.wrong), cols[6] - 10, y + rowH / 2);
      ctx.fillStyle = '#64748b';
      ctx.fillText(String(row.blank), cols[7] - 10, y + rowH / 2);

      ctx.fillStyle = preset.primaryColor;
      ctx.font = '800 14.5px "JetBrains Mono", monospace';
      ctx.fillText(row.net.toFixed(2), cols[8] - 10, y + rowH / 2);

      ctx.fillStyle = '#0f172a';
      ctx.fillText(row.score.toFixed(1), cols[9] - 10, y + rowH / 2);

      ctx.fillStyle = row.successPct >= 75 ? '#047857' : row.successPct >= 50 ? '#1d4ed8' : '#b45309';
      ctx.fillText(`%${row.successPct}`, cols[10] - 10, y + rowH / 2);

      y += rowH;
    });

    // Footer & Signature
    draw3DFurkanSignature(ctx, A4_W - 328, A4_H - 186, '#0f172a', preset.goldColor);
    ctx.textAlign = 'left';
    ctx.fillStyle = '#334155';
    ctx.font = '700 13.5px "DM Sans", sans-serif';
    ctx.fillText(
      `${academyName} · ${publisherLabel} Kurumsal Deneme Raporu · ${dateLabel}`,
      54,
      A4_H - 104
    );
    ctx.fillStyle = '#64748b';
    ctx.font = '600 12px "DM Sans", sans-serif';
    ctx.fillText(
      `Götürme Kuralı: ${config.penaltyDivisor > 0 ? `${config.penaltyDivisor} Yanlış 1 Doğruyu Götürür` : 'Yanlış Götürmez'}`,
      54,
      A4_H - 80
    );

    const jpgBytes = await canvasToEncodedBytes(canvas, 'image/jpeg', 0.92);
    const img = await pdfDoc.embedJpg(jpgBytes);
    const page = pdfDoc.addPage([595.28, 841.89]);
    page.drawImage(img, { x: 0, y: 0, width: 595.28, height: 841.89 });
    await yieldToMainThread();
  }

  return pdfDoc.save();
}

/**
 * Veliye Hızlı Paylaşım Tekil Öğrenci Karne PDF'i (30 Kişilik Farklı Yayın Denemesi)
 */
export async function generateCohortStudentParentPdf(params: {
  row: CohortRankedStudentRow;
  totalCount: number;
  config: PublisherCohortConfig;
  summary: PublisherCohortSummary;
  academyName: string;
  institutionCode8: string;
  gradeProfile: GradeProfile;
  cover: CoverConfig;
}): Promise<Uint8Array> {
  const { row, totalCount, config, summary, academyName, institutionCode8, gradeProfile, cover } = params;
  const preset = getLogoPreset(cover.logoStyleId);
  const publisherLabel = config.publisherName.trim() || 'Özel Yayın Denemesi';
  const dateLabel = config.examDate.trim() || new Date().toLocaleDateString('tr-TR');

  const canvas = document.createElement('canvas');
  canvas.width = A4_W;
  canvas.height = A4_H;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, A4_W, A4_H);
  ctx.strokeStyle = preset.primaryColor;
  ctx.lineWidth = 4;
  ctx.strokeRect(36, 36, A4_W - 72, A4_H - 72);

  // Header
  const hGrad = ctx.createLinearGradient(36, 36, A4_W - 36, 210);
  hGrad.addColorStop(0, '#0f172a');
  hGrad.addColorStop(0.55, preset.primaryColor);
  hGrad.addColorStop(1, preset.secondaryColor);
  ctx.fillStyle = hGrad;
  ctx.fillRect(36, 36, A4_W - 72, 174);
  ctx.fillStyle = preset.goldColor;
  ctx.fillRect(36, 210, A4_W - 72, 7);

  drawAcademyCrestCanvas(ctx, 118, 123, 46, preset);

  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#ffffff';
  drawFittedSingleLineText(
    ctx,
    `${academyName.toLocaleUpperCase('tr-TR')}`,
    190,
    82,
    A4_W - 260,
    '800',
    '"Plus Jakarta Sans", sans-serif',
    30,
    18
  );
  ctx.fillStyle = '#fde68a';
  ctx.font = '800 18px "DM Sans", sans-serif';
  ctx.fillText('VELİ DENEME BAŞARI & SIRALAMA KARNESİ', 190, 122);
  ctx.fillStyle = '#e0f2fe';
  ctx.font = '600 15px "DM Sans", sans-serif';
  ctx.fillText(
    `${config.examTitle} · Yayın: ${publisherLabel} · Tarih: ${dateLabel} · Kod: ${institutionCode8}`,
    190,
    162
  );

  // Student Banner
  let y = 248;
  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(64, y, A4_W - 128, 134);
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 2;
  ctx.strokeRect(64, y, A4_W - 128, 134);

  if (row.top3Badge) {
    drawTop3MedalCanvas(ctx, 124, y + 67, 32, row.top3Badge);
  }

  const textLeft = row.top3Badge ? 178 : 92;
  ctx.fillStyle = '#0f172a';
  drawFittedSingleLineText(
    ctx,
    row.studentName,
    textLeft,
    y + 42,
    620,
    '800',
    '"Plus Jakarta Sans", sans-serif',
    28,
    18
  );
  ctx.fillStyle = '#475569';
  ctx.font = '600 16px "DM Sans", sans-serif';
  ctx.fillText(
    `Sınıf: ${row.classroom} · Düzey: ${gradeProfile.shortLabel} · Öğrenci No: ${row.studentNumber8}`,
    textLeft,
    y + 82
  );

  // Kurum + Sınıf Rank Badges on right
  ctx.fillStyle = preset.primaryColor;
  ctx.fillRect(A4_W - 436, y + 20, 174, 94);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#fde68a';
  ctx.font = '700 12.5px "DM Sans", sans-serif';
  ctx.fillText('KURUM SIRALAMASI', A4_W - 349, y + 46);
  ctx.fillStyle = '#ffffff';
  ctx.font = '800 28px "JetBrains Mono", monospace';
  ctx.fillText(`${row.rank}. / ${totalCount}`, A4_W - 349, y + 84);

  ctx.fillStyle = '#0f766e';
  ctx.fillRect(A4_W - 252, y + 20, 174, 94);
  ctx.fillStyle = '#ccfbf1';
  ctx.font = '700 12.5px "DM Sans", sans-serif';
  ctx.fillText('SINIF SIRALAMASI', A4_W - 165, y + 46);
  ctx.fillStyle = '#ffffff';
  ctx.font = '800 28px "JetBrains Mono", monospace';
  ctx.fillText(
    `${row.classRank ?? row.rank}. / ${row.classSize ?? totalCount}`,
    A4_W - 165,
    y + 84
  );

  // 5 KPI Metrics Cards
  y += 168;
  const kpis = [
    { label: 'DOĞRU', val: String(row.correct), color: '#059669' },
    { label: 'YANLIŞ', val: String(row.wrong), color: '#e11d48' },
    { label: 'BOŞ', val: String(row.blank), color: '#64748b' },
    { label: 'NET', val: row.net.toFixed(2), color: preset.primaryColor },
    { label: 'PUAN', val: row.score.toFixed(1), color: '#0f172a' },
  ];
  const cardW = (A4_W - 128 - 48) / 5;
  kpis.forEach((k, idx) => {
    const kx = 64 + idx * (cardW + 12);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(kx, y, cardW, 118);
    ctx.strokeStyle = k.color;
    ctx.lineWidth = 2.2;
    ctx.strokeRect(kx, y, cardW, 118);

    ctx.textAlign = 'center';
    ctx.fillStyle = '#475569';
    ctx.font = '700 13px "DM Sans", sans-serif';
    ctx.fillText(k.label, kx + cardW / 2, y + 34);

    ctx.fillStyle = k.color;
    ctx.font = '800 32px "JetBrains Mono", monospace';
    ctx.fillText(k.val, kx + cardW / 2, y + 80);
  });

  // Comparison Bars: Student vs Institution Average vs Cohort Peak
  y += 160;
  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(64, y, A4_W - 128, 280);
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(64, y, A4_W - 128, 280);

  ctx.textAlign = 'left';
  ctx.fillStyle = '#0f172a';
  ctx.font = '800 18px "Plus Jakarta Sans", sans-serif';
  ctx.fillText(`BAŞARI KARŞILAŞTIRMASI — ${publisherLabel.toLocaleUpperCase('tr-TR')}`, 92, y + 40);

  const bars = [
    {
      label: `${row.studentName} (${row.net.toFixed(2)} Net · ${row.score.toFixed(1)} Puan)`,
      pct: row.successPct,
      color: preset.primaryColor,
    },
    {
      label: `${academyName} Kurum Ortalaması (${summary.avgNet.toFixed(2)} Net · ${summary.avgScore.toFixed(1)} Puan)`,
      pct: summary.avgSuccessPct,
      color: '#0d9488',
    },
    {
      label: `Kurum Zirvesi — ${summary.topStudentName} (${summary.topNet.toFixed(2)} Net · ${summary.topScore.toFixed(1)} Puan)`,
      pct: Math.round((summary.topNet / Math.max(1, config.questionCount)) * 100),
      color: '#d97706',
    },
  ];
  bars.forEach((b, idx) => {
    const by = y + 82 + idx * 62;
    ctx.fillStyle = '#1e293b';
    ctx.font = '700 14px "DM Sans", sans-serif';
    ctx.fillText(b.label, 92, by);

    const trackW = A4_W - 240;
    ctx.fillStyle = '#e2e8f0';
    ctx.fillRect(92, by + 18, trackW, 20);
    ctx.fillStyle = b.color;
    ctx.fillRect(92, by + 18, Math.max(10, (Math.min(100, Math.max(0, b.pct)) / 100) * trackW), 20);

    ctx.textAlign = 'right';
    ctx.fillStyle = '#0f172a';
    ctx.font = '800 14px "JetBrains Mono", monospace';
    ctx.fillText(`%${b.pct}`, A4_W - 92, by + 28);
    ctx.textAlign = 'left';
  });

  // Publisher Promo & Parent Guidance Box
  y += 320;
  ctx.fillStyle = '#fffbeb';
  ctx.fillRect(64, y, A4_W - 128, 220);
  ctx.strokeStyle = preset.goldColor;
  ctx.lineWidth = 2;
  ctx.strokeRect(64, y, A4_W - 128, 220);

  ctx.fillStyle = '#92400e';
  ctx.font = '800 17px "Plus Jakarta Sans", sans-serif';
  ctx.fillText('YAYIN TANITIM & VELİ DEĞERLENDİRME NOTU', 92, y + 38);

  const noteBody = [
    `Kurumumuz tarafından uygulanan ${publisherLabel} — "${config.examTitle}" sınavında toplam ${totalCount} öğrenci arasından ${row.rank}. sırada yer alan öğrencimiz %${row.successPct} başarı düzeyi (${row.tierLabel}) sergilemiştir.`,
    config.publisherPromoNote.trim() ||
      `${publisherLabel} deneme serisi, güncel müfredat kazanımlarına ve yeni nesil soru kurgusuna tam uyumlu ölçme sağlamaktadır.`,
    `Sayın Veli, eksik kazanımların telafisi ve bir sonraki denemede daha üst sıralara çıkış için haftalık etüt takibimiz devam etmektedir.`,
  ];

  ctx.fillStyle = '#1e293b';
  ctx.font = '500 14.5px "DM Sans", sans-serif';
  let ny = y + 76;
  noteBody.forEach((paragraph) => {
    const wrapped = wrapTextLines(ctx, paragraph, A4_W - 184);
    wrapped.forEach((line) => {
      ctx.fillText(line, 92, ny);
      ny += 24;
    });
    ny += 8;
  });

  // Footer & Signature
  draw3DFurkanSignature(ctx, A4_W - 340, A4_H - 220, '#0f172a', preset.goldColor);
  ctx.textAlign = 'left';
  ctx.fillStyle = '#334155';
  ctx.font = '700 15px "DM Sans", sans-serif';
  ctx.fillText(`${academyName} Ölçme & Değerlendirme Birimi`, 64, A4_H - 135);
  ctx.fillStyle = '#64748b';
  ctx.font = '600 13px "DM Sans", sans-serif';
  ctx.fillText(`Düzenleme Tarihi: ${dateLabel} · Kurum Kodu: ${institutionCode8}`, 64, A4_H - 108);

  const pdfDoc = await PDFDocument.create();
  const jpgBytes = await canvasToEncodedBytes(canvas, 'image/jpeg', 0.93);
  const img = await pdfDoc.embedJpg(jpgBytes);
  const page = pdfDoc.addPage([595.28, 841.89]);
  page.drawImage(img, { x: 0, y: 0, width: 595.28, height: 841.89 });
  return pdfDoc.save();
}

export async function generateCohortAllParentsZip(params: {
  rows: CohortRankedStudentRow[];
  summary: PublisherCohortSummary;
  config: PublisherCohortConfig;
  academyName: string;
  institutionCode8: string;
  gradeProfile: GradeProfile;
  cover: CoverConfig;
}): Promise<Blob> {
  const zip = new JSZip();
  const rankingBytes = await generatePublisherCohortRankingPdf(params);
  const examSlug = normalizeTurkishSlug(params.config.examTitle || 'deneme');
  zip.file(`00-Kurumsal-Siralama-${examSlug}.pdf`, rankingBytes);

  for (const row of params.rows) {
    const parentPdf = await generateCohortStudentParentPdf({
      row,
      totalCount: params.rows.length,
      config: params.config,
      summary: params.summary,
      academyName: params.academyName,
      institutionCode8: params.institutionCode8,
      gradeProfile: params.gradeProfile,
      cover: params.cover,
    });
    const stuSlug = normalizeTurkishSlug(row.studentName || 'ogrenci');
    const rankPad = String(row.rank).padStart(2, '0');
    zip.file(`Veli-Karnesi-${rankPad}-${stuSlug}.pdf`, parentPdf);
    await yieldToMainThread();
  }

  return zip.generateAsync({ type: 'blob' });
}

/**
 * Kurum Puan Listesi A4 PDF:
 * Sayfa 1+: Kurum geneli tüm sınıfların puan/net ortalamaları ve her sınıftan ilk 3 öğrenci
 * Sonraki Sayfalar: Kurum geneli puan sıralı tam öğrenci listesi
 */
export async function generateKurumPuanListesiPdf(params: {
  summary: InstitutionScoreAnalyticsSummary;
  academyName: string;
  institutionCode8: string;
  gradeProfile: GradeProfile;
  cover: CoverConfig;
  examTitle: string;
  publisherName?: string;
}): Promise<Uint8Array> {
  const { summary, academyName, institutionCode8, gradeProfile, cover, examTitle, publisherName } = params;
  const preset = getLogoPreset(cover.logoStyleId);
  const pdfDoc = await PDFDocument.create();
  const dateLabel = cover.examDate || new Date().toLocaleDateString('tr-TR');
  const titleLabel = (examTitle || 'Kurum Deneme Sınavı').trim();
  const pubText = publisherName?.trim() ? `Yayın: ${publisherName.trim()} · ` : '';

  const drawHeader = (ctx: CanvasRenderingContext2D, subtitle: string, pageTag: string) => {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, A4_W, A4_H);
    ctx.strokeStyle = '#1e3a8a';
    ctx.lineWidth = 4;
    ctx.strokeRect(32, 32, A4_W - 64, A4_H - 64);

    const hGrad = ctx.createLinearGradient(32, 32, A4_W - 32, 174);
    hGrad.addColorStop(0, '#0f172a');
    hGrad.addColorStop(0.55, '#1d4ed8');
    hGrad.addColorStop(1, '#0d9488');
    ctx.fillStyle = hGrad;
    ctx.fillRect(32, 32, A4_W - 64, 140);
    ctx.fillStyle = preset.goldColor;
    ctx.fillRect(32, 172, A4_W - 64, 6);

    drawAcademyCrestCanvas(ctx, 104, 102, 38, preset);

    ctx.textAlign = 'left';
    ctx.fillStyle = '#ffffff';
    drawFittedSingleLineText(
      ctx,
      `${academyName.toLocaleUpperCase('tr-TR')} — KURUM PUAN LİSTESİ`,
      164,
      86,
      A4_W - 210,
      '800',
      '"Plus Jakarta Sans", sans-serif',
      29,
      18
    );
    ctx.fillStyle = '#e0f2fe';
    drawFittedSingleLineText(
      ctx,
      `${pubText}${gradeProfile.shortLabel} · ${titleLabel} · ${subtitle}`,
      164,
      120,
      A4_W - 210,
      '700',
      '"DM Sans", sans-serif',
      17,
      12
    );
    ctx.fillStyle = '#fde68a';
    ctx.font = '700 14.5px "JetBrains Mono", monospace';
    ctx.fillText(
      `KURUM KODU: ${institutionCode8} · TARİH: ${dateLabel} · ${pageTag}`,
      164,
      150
    );
  };

  // Part A: Class Averages & Automatic Top-3 per Class (5 classes per page)
  const classList: ClassroomScoreSummary[] = summary.classrooms;
  const classesPerPage = 5;
  const classPages = Math.max(1, Math.ceil(classList.length / classesPerPage));

  for (let cp = 0; cp < classPages; cp++) {
    const classSlice = classList.slice(cp * classesPerPage, (cp + 1) * classesPerPage);
    const canvas = document.createElement('canvas');
    canvas.width = A4_W;
    canvas.height = A4_H;
    const ctx = canvas.getContext('2d')!;

    drawHeader(
      ctx,
      'Sınıf Ortalamaları ve Sınıf İlk 3 Öğrenci Listesi',
      `BÖLÜM 1 · SAYFA ${cp + 1}/${classPages}`
    );

    let y = 198;
    if (cp === 0) {
      // Executive KPI strip
      const kpis = [
        { label: 'TOPLAM SINIF', value: `${summary.totalClassrooms} Şube`, sub: 'Aktif Sınıf Ortalamaları', bg: '#eff6ff', accent: '#1d4ed8' },
        { label: 'TOPLAM ÖĞRENCİ', value: `${summary.totalStudents} Kişi`, sub: `Başarı Ort: %${summary.institutionAvgSuccessPct}`, bg: '#f0fdf4', accent: '#059669' },
        { label: 'KURUM PUAN ORT.', value: summary.institutionAvgScore.toFixed(1), sub: `Ort. Net: ${summary.institutionAvgNet.toFixed(2)}`, bg: '#eef2ff', accent: '#4338ca' },
        {
          label: 'KURUM 1.Sİ',
          value: summary.topStudent ? summary.topStudent.studentName : '—',
          sub: summary.topStudent ? `${summary.topStudent.score.toFixed(1)} Puan · ${summary.topStudent.classroom}` : 'Veri bekleniyor',
          bg: '#fffbeb',
          accent: '#d97706',
        },
      ];
      const cardW = (A4_W - 116 - 48) / 4;
      kpis.forEach((k, idx) => {
        const x = 58 + idx * (cardW + 16);
        ctx.fillStyle = k.bg;
        ctx.fillRect(x, y, cardW, 92);
        ctx.strokeStyle = k.accent;
        ctx.lineWidth = 2;
        ctx.strokeRect(x, y, cardW, 92);
        ctx.fillStyle = '#475569';
        ctx.font = '700 12px "DM Sans", sans-serif';
        ctx.textAlign = 'left';
        ctx.fillText(k.label, x + 14, y + 24);
        ctx.fillStyle = k.accent;
        drawFittedSingleLineText(
          ctx,
          k.value,
          x + 14,
          y + 55,
          cardW - 24,
          '800',
          '"Plus Jakarta Sans", sans-serif',
          22,
          13
        );
        ctx.fillStyle = '#334155';
        ctx.font = '600 12px "DM Sans", sans-serif';
        ctx.fillText(k.sub, x + 14, y + 78);
      });
      y += 114;
    }

    // Section title
    ctx.fillStyle = '#0f172a';
    ctx.font = '800 18px "Plus Jakarta Sans", sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('SINIF ORTALAMALARI VE SINIF İÇİ İLK 3 DERECE ÖĞRENCİLER', 58, y + 14);
    y += 30;

    if (classSlice.length === 0) {
      ctx.fillStyle = '#f8fafc';
      ctx.fillRect(58, y, A4_W - 116, 120);
      ctx.strokeStyle = '#cbd5e1';
      ctx.strokeRect(58, y, A4_W - 116, 120);
      ctx.fillStyle = '#475569';
      ctx.font = '600 16px "DM Sans", sans-serif';
      ctx.fillText('Henüz sınıf bazlı puan kaydı bulunmuyor.', 84, y + 66);
    }

    for (const cls of classSlice) {
      const boxH = 236;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(58, y, A4_W - 116, boxH);
      ctx.strokeStyle = '#cbd5e1';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(58, y, A4_W - 116, boxH);

      // Class header strip
      const cGrad = ctx.createLinearGradient(58, y, A4_W - 58, y + 54);
      cGrad.addColorStop(0, '#f1f5f9');
      cGrad.addColorStop(1, '#e0f2fe');
      ctx.fillStyle = cGrad;
      ctx.fillRect(58, y, A4_W - 116, 54);
      ctx.strokeStyle = '#cbd5e1';
      ctx.strokeRect(58, y, A4_W - 116, 54);

      ctx.textAlign = 'left';
      ctx.fillStyle = '#0f172a';
      ctx.font = '800 19px "Plus Jakarta Sans", sans-serif';
      ctx.fillText(
        `${cls.classRankByAvg}. ${cls.classroom} (${cls.studentCount} Öğrenci)`,
        76,
        y + 34
      );

      ctx.textAlign = 'right';
      ctx.fillStyle = '#1d4ed8';
      ctx.font = '800 17px "JetBrains Mono", monospace';
      ctx.fillText(
        `Sınıf Ort: ${cls.avgScore.toFixed(1)} Puan · ${cls.avgNet.toFixed(2)} Net · %${cls.avgSuccessPct} · En Yüksek: ${cls.highestScore.toFixed(1)}`,
        A4_W - 76,
        y + 34
      );

      // Top 3 student cards inside the class box
      const top3CardW = (A4_W - 116 - 48 - 24) / 3;
      const medalBgs = ['#fffbeb', '#f8fafc', '#fff7ed'];
      const medalBorders = ['#f59e0b', '#94a3b8', '#ea580c'];

      for (let t = 0; t < 3; t++) {
        const stu = cls.top3Students[t];
        const sx = 74 + t * (top3CardW + 12);
        const sy = y + 70;
        const sh = 148;
        ctx.fillStyle = stu ? medalBgs[t] : '#f8fafc';
        ctx.fillRect(sx, sy, top3CardW, sh);
        ctx.strokeStyle = stu ? medalBorders[t] : '#e2e8f0';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(sx, sy, top3CardW, sh);

        if (stu) {
          drawTop3MedalCanvas(ctx, sx + 34, sy + 38, 18, (t + 1) as 1 | 2 | 3);
          ctx.textAlign = 'left';
          ctx.fillStyle = '#0f172a';
          drawFittedSingleLineText(
            ctx,
            stu.studentName,
            sx + 62,
            sy + 34,
            top3CardW - 76,
            '800',
            '"Plus Jakarta Sans", sans-serif',
            16,
            11
          );
          ctx.fillStyle = '#64748b';
          ctx.font = '600 12.5px "JetBrains Mono", monospace';
          ctx.fillText(`No: ${stu.studentNumber8} · Kurum ${stu.academyRank}.si`, sx + 62, sy + 56);

          ctx.fillStyle = medalBorders[t];
          ctx.font = '800 21px "JetBrains Mono", monospace';
          ctx.fillText(`${stu.score.toFixed(1)} Puan`, sx + 18, sy + 102);

          ctx.fillStyle = '#334155';
          ctx.font = '700 13.5px "JetBrains Mono", monospace';
          ctx.fillText(
            `${stu.net.toFixed(2)} Net · ${stu.correct}D/${stu.wrong}Y · %${stu.successPct}`,
            sx + 18,
            sy + 128
          );
        } else {
          ctx.textAlign = 'center';
          ctx.fillStyle = '#94a3b8';
          ctx.font = '600 13px "DM Sans", sans-serif';
          ctx.fillText(`${t + 1}. sıra boş`, sx + top3CardW / 2, sy + sh / 2);
        }
      }

      y += boxH + 18;
    }

    draw3DFurkanSignature(ctx, A4_W - 210, A4_H - 115, '#0f172a', preset.goldColor, 0.48);
    ctx.textAlign = 'left';
    ctx.fillStyle = '#475569';
    ctx.font = '700 14px "DM Sans", sans-serif';
    ctx.fillText(`${academyName} · Kurum Puan Listesi (Sınıf Ortalamaları & İlk 3)`, 58, A4_H - 60);

    const jpgBytes = await canvasToEncodedBytes(canvas, 'image/jpeg', 0.92);
    const img = await pdfDoc.embedJpg(jpgBytes);
    const page = pdfDoc.addPage([595.28, 841.89]);
    page.drawImage(img, { x: 0, y: 0, width: 595.28, height: 841.89 });
    await yieldToMainThread();
  }

  // Part B: Landscape A4 "KURUM - PUAN SIRALI ÖĞRENCİ LİSTESİ" (Reference-matched D|Y|N Subject Matrix + Kurum Ortalama Row)
  if (summary.roster.length > 0) {
    const L_W = 1754;
    const L_H = 1240;
    const perPage = 18;
    const totalRosterPages = Math.ceil(summary.roster.length / perPage);
    const subjCols = summary.subjectColumns.slice(0, 6);

    for (let rp = 0; rp < totalRosterPages; rp++) {
      const slice = summary.roster.slice(rp * perPage, (rp + 1) * perPage);
      const canvas = document.createElement('canvas');
      canvas.width = L_W;
      canvas.height = L_H;
      const ctx = canvas.getContext('2d')!;

      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, L_W, L_H);
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 3;
      ctx.strokeRect(28, 28, L_W - 56, L_H - 56);

      // Institutional Top Banner (matching reference header grid)
      const hGrad = ctx.createLinearGradient(28, 28, L_W - 28, 96);
      hGrad.addColorStop(0, '#0f172a');
      hGrad.addColorStop(1, '#1e3a8a');
      ctx.fillStyle = hGrad;
      ctx.fillRect(28, 28, L_W - 56, 68);
      drawAcademyCrestCanvas(ctx, 74, 62, 24, preset);
      ctx.textAlign = 'center';
      ctx.fillStyle = '#ffffff';
      ctx.font = '800 24px "Plus Jakarta Sans", sans-serif';
      ctx.fillText('KURUM — PUAN SIRALI ÖĞRENCİ LİSTESİ', L_W / 2, 70);

      // Metadata Grid Row (KURUM | SINAV | KATILIM)
      const my = 102;
      const mh = 62;
      ctx.strokeStyle = '#334155';
      ctx.lineWidth = 1.5;
      ctx.fillStyle = '#f1f5f9';
      ctx.fillRect(38, my, L_W - 76, 26);
      ctx.strokeRect(38, my, L_W - 76, mh);

      const metaBounds = [38, 188, 660, 1440, 1580, L_W - 38];
      metaBounds.slice(1, -1).forEach((bx) => {
        ctx.beginPath();
        ctx.moveTo(bx, my);
        ctx.lineTo(bx, my + mh);
        ctx.stroke();
      });
      ctx.beginPath();
      ctx.moveTo(38, my + 26);
      ctx.lineTo(L_W - 38, my + 26);
      ctx.stroke();

      ctx.fillStyle = '#0f172a';
      ctx.font = '700 13px "DM Sans", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('KURUM KODU', (metaBounds[0] + metaBounds[1]) / 2, my + 18);
      ctx.fillText('KURUM ADI', (metaBounds[1] + metaBounds[2]) / 2, my + 18);
      ctx.fillText('SINAV / YAYIN ADI', (metaBounds[2] + metaBounds[3]) / 2, my + 18);
      ctx.fillText('SINIF', (metaBounds[3] + metaBounds[4]) / 2, my + 18);
      ctx.fillText('KURUM KATILIM', (metaBounds[4] + metaBounds[5]) / 2, my + 18);

      ctx.font = '800 14.5px "JetBrains Mono", monospace';
      ctx.fillText(institutionCode8, (metaBounds[0] + metaBounds[1]) / 2, my + 49);
      drawFittedSingleLineText(
        ctx,
        academyName.toLocaleUpperCase('tr-TR'),
        (metaBounds[1] + metaBounds[2]) / 2,
        my + 49,
        metaBounds[2] - metaBounds[1] - 18,
        '800',
        '"Plus Jakarta Sans", sans-serif',
        15,
        10
      );
      drawFittedSingleLineText(
        ctx,
        `${pubText}${gradeProfile.shortLabel} | ${titleLabel}`,
        (metaBounds[2] + metaBounds[3]) / 2,
        my + 49,
        metaBounds[3] - metaBounds[2] - 20,
        '800',
        '"Plus Jakarta Sans", sans-serif',
        14.5,
        10
      );
      ctx.font = '800 15px "JetBrains Mono", monospace';
      ctx.fillText(`${summary.totalClassrooms}`, (metaBounds[3] + metaBounds[4]) / 2, my + 49);
      ctx.fillText(`${summary.totalStudents}`, (metaBounds[4] + metaBounds[5]) / 2, my + 49);

      // Compute exact dynamic X columns for subject matrix
      const tableLeft = 38;
      const tableRight = L_W - 38;
      const rankW = 48;
      const nameW = 240;
      const classW = 64;
      const totalBlockW = 148; // D | Y | N
      const scoreW = 78;
      const krmRankW = 66;
      const subRankW = 66;
      const fixedW = rankW + nameW + classW + totalBlockW + scoreW + krmRankW + subRankW;
      const availSubjW = tableRight - tableLeft - fixedW;
      const oneSubjW = subjCols.length > 0 ? Math.floor(availSubjW / subjCols.length) : 0;

      const yHead = 176;
      const hRow1 = 28;
      const hRow2 = 24;
      const totalHeadH = hRow1 + hRow2;

      ctx.fillStyle = '#e2e8f0';
      ctx.fillRect(tableLeft, yHead, tableRight - tableLeft, totalHeadH);
      ctx.strokeStyle = '#334155';
      ctx.lineWidth = 1.2;
      ctx.strokeRect(tableLeft, yHead, tableRight - tableLeft, totalHeadH);

      let cx = tableLeft;
      const drawHeaderCell = (x: number, w: number, label: string, subLabels?: [string, string, string]) => {
        ctx.strokeStyle = '#475569';
        ctx.strokeRect(x, yHead, w, totalHeadH);
        ctx.fillStyle = '#0f172a';
        ctx.textAlign = 'center';
        if (!subLabels) {
          ctx.font = '800 12.5px "DM Sans", sans-serif';
          ctx.fillText(label, x + w / 2, yHead + totalHeadH / 2 + 4);
        } else {
          ctx.font = '800 11.5px "DM Sans", sans-serif';
          drawFittedSingleLineText(
            ctx,
            label,
            x + w / 2,
            yHead + 19,
            w - 6,
            '800',
            '"DM Sans", sans-serif',
            11.5,
            8.5
          );
          ctx.beginPath();
          ctx.moveTo(x, yHead + hRow1);
          ctx.lineTo(x + w, yHead + hRow1);
          ctx.stroke();
          const sw3 = w / 3;
          subLabels.forEach((sl, sIdx) => {
            const sx = x + sIdx * sw3;
            if (sIdx > 0) {
              ctx.beginPath();
              ctx.moveTo(sx, yHead + hRow1);
              ctx.lineTo(sx, yHead + totalHeadH);
              ctx.stroke();
            }
            ctx.font = '800 11px "JetBrains Mono", monospace';
            ctx.fillText(sl, sx + sw3 / 2, yHead + hRow1 + 16);
          });
        }
      };

      const xRank = cx; cx += rankW;
      const xName = cx; cx += nameW;
      const xClass = cx; cx += classW;
      const subjXs: number[] = [];
      subjCols.forEach(() => {
        subjXs.push(cx);
        cx += oneSubjW;
      });
      const xTotal = cx; cx += totalBlockW;
      const xScore = cx; cx += scoreW;
      const xKrm = cx; cx += krmRankW;
      const xSube = cx;

      drawHeaderCell(xRank, rankW, 'Sıra');
      drawHeaderCell(xName, nameW, 'Öğrenci Bilgileri');
      drawHeaderCell(xClass, classW, 'Snf/Şb');
      subjCols.forEach((sc, sIdx) => {
        drawHeaderCell(subjXs[sIdx], oneSubjW, sc.shortLabel, ['D', 'Y', 'N']);
      });
      drawHeaderCell(xTotal, totalBlockW, 'TOPLAM', ['D', 'Y', 'N']);
      drawHeaderCell(xScore, scoreW, 'PUAN');
      drawHeaderCell(xKrm, krmRankW, 'Kurum Sıra');
      drawHeaderCell(xSube, tableRight - xSube, 'Şube Sıra');

      let y = yHead + totalHeadH;
      const rowH = 44;

      slice.forEach((stu, idx) => {
        // Alternating soft cyan-tint & white rows matching reference photo
        ctx.fillStyle = idx % 2 === 1 ? '#cffafe' : '#ffffff';
        ctx.fillRect(tableLeft, y, tableRight - tableLeft, rowH);
        ctx.strokeStyle = '#64748b';
        ctx.lineWidth = 0.9;

        const drawVal = (x: number, w: number, text: string, bold = false, align: 'left' | 'center' | 'right' = 'center', color = '#0f172a') => {
          ctx.strokeRect(x, y, w, rowH);
          ctx.fillStyle = color;
          ctx.textAlign = align;
          ctx.font = `${bold ? '800' : '600'} 12.5px "JetBrains Mono", monospace`;
          const px = align === 'left' ? x + 8 : align === 'right' ? x + w - 6 : x + w / 2;
          ctx.fillText(text, px, y + 27);
        };

        drawVal(xRank, rankW, `${stu.academyRank}`, true);

        ctx.strokeRect(xName, y, nameW, rowH);
        ctx.fillStyle = '#0f172a';
        ctx.textAlign = 'left';
        drawFittedSingleLineText(
          ctx,
          `${stu.studentNumber8} - ${stu.studentName}`,
          xName + 7,
          y + 27,
          nameW - 14,
          '700',
          '"DM Sans", sans-serif',
          12.5,
          9
        );

        drawVal(xClass, classW, stu.classroom, true);

        subjCols.forEach((sc, sIdx) => {
          const sx = subjXs[sIdx];
          const w3 = oneSubjW / 3;
          const cell = stu.subjectBreakdown.find((b) => b.subject === sc.subject);
          drawVal(sx, w3, `${cell?.correct ?? 0}`);
          drawVal(sx + w3, w3, `${cell?.wrong ?? 0}`);
          drawVal(sx + 2 * w3, oneSubjW - 2 * w3, `${(cell?.net ?? 0).toFixed(2)}`, true);
        });

        const tw3 = totalBlockW / 3;
        drawVal(xTotal, tw3, `${stu.correct}`, true);
        drawVal(xTotal + tw3, tw3, `${stu.wrong}`);
        drawVal(xTotal + 2 * tw3, totalBlockW - 2 * tw3, `${stu.net.toFixed(2)}`, true, 'center', '#1d4ed8');
        drawVal(xScore, scoreW, stu.score.toFixed(2), true, 'center', '#0f172a');
        drawVal(xKrm, krmRankW, `${stu.academyRank}`, true);
        drawVal(xSube, tableRight - xSube, `${stu.classRank}`, true);

        y += rowH;
      });

      // Bottom "Kurum Ortalama" summary row (on every page or last page — great on every page for wall posting!)
      const avgRowH = 48;
      ctx.fillStyle = '#f1f5f9';
      ctx.fillRect(tableLeft, y, tableRight - tableLeft, avgRowH);
      ctx.strokeStyle = '#334155';
      ctx.lineWidth = 1.4;
      ctx.strokeRect(tableLeft, y, tableRight - tableLeft, avgRowH);

      ctx.fillStyle = '#0f172a';
      ctx.textAlign = 'right';
      ctx.font = '800 13.5px "Plus Jakarta Sans", sans-serif';
      ctx.fillText('Kurum Ortalama', xClass + classW - 10, y + 30);

      subjCols.forEach((sc, sIdx) => {
        const sx = subjXs[sIdx];
        const avgCell = summary.institutionSubjectAverages.find((a) => a.subject === sc.subject);
        ctx.strokeRect(sx, y, oneSubjW, avgRowH);
        ctx.fillStyle = '#1d4ed8';
        ctx.textAlign = 'center';
        ctx.font = '800 13px "JetBrains Mono", monospace';
        ctx.fillText(`${(avgCell?.avgNet ?? 0).toFixed(2)}`, sx + oneSubjW / 2, y + 30);
      });

      ctx.strokeRect(xTotal, y, totalBlockW, avgRowH);
      ctx.fillStyle = '#0f172a';
      ctx.textAlign = 'center';
      ctx.font = '800 13px "JetBrains Mono", monospace';
      ctx.fillText(`${summary.institutionAvgNet.toFixed(2)}`, xTotal + totalBlockW / 2, y + 30);

      ctx.strokeRect(xScore, y, scoreW, avgRowH);
      ctx.fillStyle = '#1d4ed8';
      ctx.font = '800 13.5px "JetBrains Mono", monospace';
      ctx.fillText(`${summary.institutionAvgScore.toFixed(2)}`, xScore + scoreW / 2, y + 30);

      // Footer
      draw3DFurkanSignature(ctx, L_W - 290, L_H - 110, '#0f172a', preset.goldColor);
      ctx.textAlign = 'left';
      ctx.fillStyle = '#475569';
      ctx.font = '700 13.5px "DM Sans", sans-serif';
      ctx.fillText(
        `${academyName} · Kurum Kodu: ${institutionCode8} · Tarih: ${dateLabel} · Sayfa ${rp + 1}/${totalRosterPages}`,
        38,
        L_H - 46
      );

      const jpgBytes = await canvasToEncodedBytes(canvas, 'image/jpeg', 0.92);
      const img = await pdfDoc.embedJpg(jpgBytes);
      const page = pdfDoc.addPage([841.89, 595.28]);
      page.drawImage(img, { x: 0, y: 0, width: 841.89, height: 595.28 });
      await yieldToMainThread();
    }
  }

  return pdfDoc.save();
}

/**
 * Toplu ZIP İndirme:
 * Kurumdaki tüm öğrenciler için Karne Analizi PDF + Veli Bilgilendirme Raporu PDF + Kurum Puan Listesi PDF
 */
export async function generateBulkKarneAndParentZip(params: {
  summary: InstitutionScoreAnalyticsSummary;
  activeAnalysis: ExamAnalysisResult;
  hasLiveAnalysis: boolean;
  cover: CoverConfig;
  gradeProfile: GradeProfile;
  academyName: string;
  institutionCode8: string;
  examTitle: string;
  publisherName?: string;
  embedQr?: boolean;
  qrBaseUrl?: string;
  onProgress?: (done: number, total: number, studentName: string) => void;
}): Promise<{ blob: Blob; filename: string; studentCount: number }> {
  const {
    summary,
    activeAnalysis,
    hasLiveAnalysis,
    cover,
    gradeProfile,
    academyName,
    institutionCode8,
    examTitle,
    publisherName,
    embedQr = true,
    qrBaseUrl,
    onProgress,
  } = params;

  const zip = new JSZip();
  const examSlug = normalizeTurkishSlug(examTitle || 'kurum-denemesi');

  // 1. Add Kurum Puan Listesi PDF at root
  const kurumListBytes = await generateKurumPuanListesiPdf({
    summary,
    academyName,
    institutionCode8,
    gradeProfile,
    cover,
    examTitle,
    publisherName,
  });
  zip.file(`00-Kurum-Puan-Listesi-${examSlug}.pdf`, kurumListBytes);

  // Build target student list (fallback to activeAnalysis if roster is empty)
  const targetRoster: InstitutionRosterStudent[] =
    summary.roster.length > 0
      ? summary.roster
      : [
          {
            key: activeAnalysis.studentNumber || activeAnalysis.studentName || 'ogrenci-1',
            studentId: 'active-1',
            studentName: activeAnalysis.studentName || 'Öğrenci',
            studentNumber8: activeAnalysis.studentNumber || '20260001',
            classroom: activeAnalysis.classroom || defaultClassroomForGrade(gradeProfile.id),
            gradeId: activeAnalysis.gradeId,
            examTitle: examTitle || activeAnalysis.examTitle,
            examDate: cover.examDate || new Date().toLocaleDateString('tr-TR'),
            publisherName: publisherName || activeAnalysis.publisherName,
            score: activeAnalysis.estimatedScore,
            maxScore: activeAnalysis.maxScore,
            net: activeAnalysis.totalNet,
            correct: activeAnalysis.totalCorrect,
            wrong: activeAnalysis.totalWrong,
            blank: activeAnalysis.totalBlank,
            totalQuestions: activeAnalysis.totalQuestions,
            successPct: Math.max(
              0,
              Math.min(
                100,
                Math.round(
                  (Math.max(0, activeAnalysis.totalNet) /
                    Math.max(1, activeAnalysis.totalQuestions)) *
                    100
                )
              )
            ),
            academyRank: activeAnalysis.academyRank,
            classRank: activeAnalysis.classRank,
            classSize: activeAnalysis.classSize,
            subjectBreakdown: activeAnalysis.subjectMetrics.map((sm) => ({
              subject: sm.subject,
              shortLabel: sm.subject.slice(0, 10).toLocaleUpperCase('tr-TR'),
              correct: sm.correct,
              wrong: sm.wrong,
              blank: sm.blank,
              net: sm.net,
            })),
          },
        ];

  const allSourceRecords = targetRoster
    .map((r) => r.sourceRecord)
    .filter((r): r is NonNullable<typeof r> => Boolean(r));

  const activeStuKey = (
    activeAnalysis.studentNumber?.trim() ||
    activeAnalysis.studentName?.trim() ||
    ''
  ).toLocaleLowerCase('tr-TR');

  const gradeGroupsMap = new Map<string, InstitutionRosterStudent[]>();
  targetRoster.forEach((row) => {
    const gid = row.gradeId || gradeProfile.id;
    const arr = gradeGroupsMap.get(gid) ?? [];
    arr.push(row);
    gradeGroupsMap.set(gid, arr);
  });
  const gradeRankLookup = new Map<string, { gradeRank: number; gradeSize: number; gradePercentile: number }>();
  gradeGroupsMap.forEach((groupRows) => {
    const sortedGroup = [...groupRows].sort((a, b) => b.score - a.score || b.net - a.net);
    const gSize = Math.max(1, sortedGroup.length);
    sortedGroup.forEach((row, gIdx) => {
      const gRank = gIdx + 1;
      const gPct = gSize > 1
        ? Number(Math.max(0.5, Math.min(99.5, (gRank / gSize) * 100)).toFixed(1))
        : Number(Math.max(1, Math.min(99, 100 - ((Math.max(0, row.score - 100) / 400) * 95))).toFixed(1));
      gradeRankLookup.set(row.key || row.studentId, {
        gradeRank: gRank,
        gradeSize: gSize,
        gradePercentile: gPct,
      });
    });
  });

  for (let i = 0; i < targetRoster.length; i++) {
    const stu = targetRoster[i];
    onProgress?.(i + 1, targetRoster.length, stu.studentName);
    const gPos = gradeRankLookup.get(stu.key || stu.studentId) ?? {
      gradeRank: stu.classRank,
      gradeSize: stu.classSize,
      gradePercentile: 10,
    };

    const isActiveLiveMatch =
      hasLiveAnalysis &&
      activeStuKey.length > 0 &&
      (stu.studentNumber8.trim().toLocaleLowerCase('tr-TR') === activeStuKey ||
        stu.studentName.trim().toLocaleLowerCase('tr-TR') === activeStuKey);

    let studentAnalysis: ExamAnalysisResult;
    if (isActiveLiveMatch) {
      studentAnalysis = {
        ...activeAnalysis,
        academyRank: stu.academyRank,
        academySize: Math.max(1, targetRoster.length),
        academyAvgScore: summary.institutionAvgScore || activeAnalysis.academyAvgScore,
        gradeRank: gPos.gradeRank,
        gradeSize: gPos.gradeSize,
        gradePercentile: gPos.gradePercentile,
        percentile: gPos.gradePercentile,
        classRank: stu.classRank,
        classSize: stu.classSize,
        publisherName: stu.publisherName || publisherName || activeAnalysis.publisherName,
      };
    } else if (stu.sourceRecord) {
      const synthetic = buildSyntheticAnalysisFromPersistedRecord(
        stu.sourceRecord,
        gradeProfile,
        allSourceRecords,
        allSourceRecords
      );
      studentAnalysis = {
        ...synthetic,
        academyRank: stu.academyRank,
        academySize: Math.max(1, targetRoster.length),
        academyAvgScore: summary.institutionAvgScore || synthetic.academyAvgScore,
        gradeRank: gPos.gradeRank,
        gradeSize: gPos.gradeSize,
        gradePercentile: gPos.gradePercentile,
        percentile: gPos.gradePercentile,
        classRank: stu.classRank,
        classSize: stu.classSize,
        publisherName: stu.publisherName || publisherName || synthetic.publisherName,
      };
    } else {
      // Weekly-only fallback synthetic ExamAnalysisResult
      const basePerSubj = Math.max(1, Math.round(stu.totalQuestions / Math.max(1, gradeProfile.subjects.length)));
      const subjMetrics = gradeProfile.subjects.map((sub, idx) => {
        const subQ = idx === gradeProfile.subjects.length - 1
          ? Math.max(1, stu.totalQuestions - basePerSubj * idx)
          : basePerSubj;
        const ratio = stu.successPct / 100;
        const c = Math.round(subQ * ratio);
        const w = Math.max(0, subQ - c);
        const net = Number(Math.max(0, c - (gradeProfile.penaltyDivisor > 0 ? w / gradeProfile.penaltyDivisor : 0)).toFixed(2));
        return {
          subject: sub.name,
          total: subQ,
          correct: c,
          wrong: w,
          blank: 0,
          net,
          accuracyPct: stu.successPct,
          academyAvgNet: Number((net * 0.9).toFixed(2)),
          classAvgNet: Number((net * 0.93).toFixed(2)),
          turkeyAvgNet: Number((net * 0.8).toFixed(2)),
          recommendedStudyMinutes: stu.successPct < 60 ? 60 : 25,
        };
      });
      studentAnalysis = {
        ...activeAnalysis,
        studentName: stu.studentName,
        studentNumber: stu.studentNumber8,
        classroom: stu.classroom,
        examTitle: stu.examTitle || examTitle,
        gradeId: stu.gradeId,
        totalQuestions: stu.totalQuestions,
        totalCorrect: stu.correct,
        totalWrong: stu.wrong,
        totalBlank: stu.blank,
        totalNet: stu.net,
        estimatedScore: stu.score,
        maxScore: stu.maxScore,
        academyRank: stu.academyRank,
        academySize: Math.max(1, targetRoster.length),
        academyAvgScore: summary.institutionAvgScore || stu.score,
        gradeRank: gPos.gradeRank,
        gradeSize: gPos.gradeSize,
        gradePercentile: gPos.gradePercentile,
        percentile: gPos.gradePercentile,
        classRank: stu.classRank,
        classSize: stu.classSize,
        publisherName: stu.publisherName || publisherName,
        subjectMetrics: subjMetrics,
      };
    }

    const stuCover: CoverConfig = {
      ...cover,
      academyName,
      institutionCode8,
      examTitle: stu.examTitle || examTitle || cover.examTitle,
      isSampleDemo: false,
    };

    const qDetails = studentAnalysis.questionDetails ?? [];
    const encodedStuAns = qDetails.map((q) => q.studentAnswer || '-').join('');
    const encodedKeyAns = qDetails.map((q) => q.correctAnswer || '-').join('');

    const digitalUrl = buildStudentDigitalKarneUrl({
      institutionCode8,
      gradeId: stu.gradeId || gradeProfile.id,
      studentNumber: stu.studentNumber8,
      studentName: stu.studentName,
      classroom: stu.classroom,
      baseUrl: qrBaseUrl,
      isSampleDemo: false,
      studentAnswers: encodedStuAns,
      answerKey: encodedKeyAns,
      bookletCode: stuCover.bookletCode,
      examTitle: stuCover.examTitle,
      penaltyDivisor: studentAnalysis.penaltyDivisor ?? gradeProfile.penaltyDivisor,
    });

    let qrDataUrlForStu: string | undefined;
    if (embedQr) {
      try {
        qrDataUrlForStu = await QRCode.toDataURL(digitalUrl, {
          width: 240,
          margin: 1,
          errorCorrectionLevel: digitalUrl.length > 180 ? 'L' : 'M',
        });
      } catch {
        qrDataUrlForStu = undefined;
      }
    }

    const karneRes = await generateStudentReportCardPdfWithPreview(
      studentAnalysis,
      stuCover,
      gradeProfile,
      {
        qrCodeDataUrl: qrDataUrlForStu,
        digitalKarneUrl: digitalUrl,
      }
    );

    const parentRes = await generateParentInformationReportPdf({
      analysis: studentAnalysis,
      cover: stuCover,
      gradeProfile,
      hasLiveAnalysis: true,
      institutionName: academyName,
      institutionCode8,
      qrCodeDataUrl: qrDataUrlForStu,
      digitalKarneUrl: digitalUrl,
    });

    const rankPad = String(stu.academyRank).padStart(2, '0');
    const stuSlug = normalizeTurkishSlug(stu.studentName || `ogrenci-${i + 1}`);
    const clsSlug = normalizeTurkishSlug(stu.classroom || 'sinif');

    zip.file(`Karneler/${rankPad}-${clsSlug}-${stuSlug}-Karne-Analizi.pdf`, karneRes.bytes);
    zip.file(`Veli-Raporlari/${rankPad}-${clsSlug}-${stuSlug}-Veli-Bilgilendirme.pdf`, parentRes.bytes);
    await yieldToMainThread();
  }

  const blob = await zip.generateAsync({ type: 'blob' });
  return {
    blob,
    filename: `Toplu-Karne-ve-Veli-Raporlari-${examSlug}.zip`,
    studentCount: targetRoster.length,
  };
}





