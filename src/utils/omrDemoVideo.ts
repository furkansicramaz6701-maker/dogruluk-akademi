import {
  BookletCode,
  BookletDistributionPattern,
  ExamQuestion,
  ExamSourceMode,
  GradeProfile,
  PenaltyDivisor,
} from '../types/academy';
import {
  BOOKLET_CODES,
  normalizeExternalAnswerKeyString,
  resolveActiveAnswerKeyByMode,
} from './bookletDistribution';

export interface OmrDemoQuestionItem {
  number: number;
  subject: string;
  correctAnswer: string;
  studentAnswer: string | null;
  status: 'dogru' | 'yanlis' | 'bos';
}

export interface OmrDemoScene {
  index: 0 | 1 | 2 | 3;
  id: string;
  title: string;
  shortLabel: string;
  subtitle: string;
  start01: number;
  end01: number;
}

export interface OmrDemoSummary {
  totalQuestions: number;
  correct: number;
  wrong: number;
  blank: number;
  net: number;
  score: number;
  successPct: number;
}

export interface OmrDemoTimeline {
  institutionName: string;
  examTitle: string;
  studentName: string;
  studentNumber: string;
  classroom: string;
  bookletCode: BookletCode;
  bookletNumber: string;
  bookletPattern: BookletDistributionPattern;
  optionCount: 4 | 5;
  penaltyDivisor: PenaltyDivisor;
  baseScore: number;
  maxScore: number;
  isUsingLiveData: boolean;
  questions: OmrDemoQuestionItem[];
  scenes: OmrDemoScene[];
  finalSummary: OmrDemoSummary;
}

export interface OmrDemoFrameState {
  progress01: number;
  sceneIndex: 0 | 1 | 2 | 3;
  scene: OmrDemoScene;
  qrLockProgress01: number;
  scanBeamProgress01: number;
  formulaProgress01: number;
  karneProgress01: number;
  scannedCount: number;
  activeQuestionIndex: number;
  running: OmrDemoSummary;
}

export function getBookletPatternLabel(pattern: BookletDistributionPattern): string {
  if (pattern === 'A') return 'Tek (A)';
  if (pattern === 'AB') return 'A - B';
  return 'A - B - C - D';
}

/**
 * Resolves all 4 booklet answer keys (A, B, C, D) consistently for batch evaluation and preview,
 * supporting both Kurum mode (deterministic variant keys) and Farklı Yayın mode (external keys).
 */
export function buildResolvedBookletKeysMap(params: {
  examSourceMode: ExamSourceMode;
  baseQuestions: ExamQuestion[];
  orderSeed?: number;
  externalKeys?: Partial<Record<BookletCode, string>>;
  optionCount?: 4 | 5;
  fallbackKey?: string;
}): Record<BookletCode, string> {
  const result = {} as Record<BookletCode, string>;
  for (const code of BOOKLET_CODES) {
    result[code] = resolveActiveAnswerKeyByMode({
      examSourceMode: params.examSourceMode,
      bookletCode: code,
      baseQuestions: params.baseQuestions,
      orderSeed: params.orderSeed,
      externalKeys: params.externalKeys,
      optionCount: params.optionCount,
      fallbackKey: params.fallbackKey,
    });
  }
  return result;
}

function parseRawAnswersForDemo(raw: string, count: number, optionCount: 4 | 5): Array<string | null> {
  const tokens = (raw || '')
    .toUpperCase()
    .replace(/\s+/g, '')
    .split('');
  const allowed = optionCount === 4 ? /^[ABCD]$/ : /^[ABCDE]$/;
  const out: Array<string | null> = [];
  for (let i = 0; i < count; i++) {
    const ch = tokens[i] || '';
    if (allowed.test(ch)) {
      out.push(ch);
    } else {
      out.push(null);
    }
  }
  return out;
}

export function computeOmrDemoSummary(
  items: OmrDemoQuestionItem[],
  penaltyDivisor: PenaltyDivisor,
  baseScore: number,
  maxScore: number
): OmrDemoSummary {
  const totalQuestions = items.length;
  let correct = 0;
  let wrong = 0;
  let blank = 0;

  for (const q of items) {
    if (q.status === 'dogru') correct += 1;
    else if (q.status === 'yanlis') wrong += 1;
    else blank += 1;
  }

  const rawNet = penaltyDivisor > 0 ? correct - wrong / penaltyDivisor : correct;
  const net = Number(Math.max(0, rawNet).toFixed(2));
  const ratio = totalQuestions > 0 ? Math.max(0, Math.min(1, net / totalQuestions)) : 0;
  const score = Number((baseScore + ratio * Math.max(1, maxScore - baseScore)).toFixed(1));
  const successPct = Math.max(0, Math.min(100, Math.round(ratio * 100)));

  return {
    totalQuestions,
    correct,
    wrong,
    blank,
    net,
    score,
    successPct,
  };
}

export function buildOmrAnalysisDemoTimeline(params: {
  institutionName: string;
  examTitle: string;
  studentName?: string;
  studentNumber?: string;
  classroom?: string;
  bookletCode: BookletCode;
  bookletNumber?: string;
  bookletPattern: BookletDistributionPattern;
  gradeProfile: GradeProfile;
  penaltyDivisor: PenaltyDivisor;
  answerKeyRaw?: string;
  studentAnswersRaw?: string;
  subjectNamesByIndex?: string[];
}): OmrDemoTimeline {
  const optionCount = params.gradeProfile.optionCount;
  const cleanKey = normalizeExternalAnswerKeyString(params.answerKeyRaw ?? '', optionCount);
  const cleanStuRaw = (params.studentAnswersRaw ?? '').replace(/\s+/g, '');
  const hasLiveAnswers = cleanKey.length >= 5 && cleanStuRaw.length >= 3;

  const demoCount = hasLiveAnswers ? Math.min(20, cleanKey.length) : 20;
  const defaultPatternKey =
    optionCount === 4
      ? 'ABCDACBDADBCABCDACBD'
      : 'ABCDEBADCECABDEACEDB';
  // Deterministic illustrative student vector with 14 correct, 4 wrong, 2 blank
  const sampleOffsets: Array<'ok' | 'wrong' | 'blank'> = [
    'ok', 'ok', 'ok', 'wrong', 'ok',
    'ok', 'blank', 'ok', 'ok', 'ok',
    'wrong', 'ok', 'ok', 'ok', 'wrong',
    'ok', 'blank', 'ok', 'wrong', 'ok',
  ];

  const keyStr = hasLiveAnswers
    ? cleanKey.slice(0, demoCount)
    : defaultPatternKey.slice(0, demoCount);

  const parsedStu = hasLiveAnswers
    ? parseRawAnswersForDemo(cleanStuRaw, demoCount, optionCount)
    : [];

  const letters = optionCount === 4 ? ['A', 'B', 'C', 'D'] : ['A', 'B', 'C', 'D', 'E'];
  const defaultSubjects =
    params.gradeProfile.subjects.length > 0
      ? params.gradeProfile.subjects.map((s) => s.name)
      : ['Türkçe', 'Matematik', 'Fen Bilimleri', 'Sosyal'];

  const questions: OmrDemoQuestionItem[] = [];
  for (let i = 0; i < demoCount; i++) {
    const correctAnswer = keyStr[i] || 'A';
    let studentAnswer: string | null = null;
    if (hasLiveAnswers) {
      studentAnswer = parsedStu[i] ?? null;
    } else {
      const mode = sampleOffsets[i % sampleOffsets.length];
      if (mode === 'ok') {
        studentAnswer = correctAnswer;
      } else if (mode === 'wrong') {
        const idx = letters.indexOf(correctAnswer);
        studentAnswer = letters[(idx + 1) % letters.length];
      } else {
        studentAnswer = null;
      }
    }

    const status: OmrDemoQuestionItem['status'] =
      studentAnswer === null
        ? 'bos'
        : studentAnswer === correctAnswer
          ? 'dogru'
          : 'yanlis';

    const subject =
      params.subjectNamesByIndex?.[i] ??
      defaultSubjects[Math.floor((i / demoCount) * defaultSubjects.length)] ??
      'Genel';

    questions.push({
      number: i + 1,
      subject,
      correctAnswer,
      studentAnswer,
      status,
    });
  }

  const finalSummary = computeOmrDemoSummary(
    questions,
    params.penaltyDivisor,
    params.gradeProfile.baseScore,
    params.gradeProfile.maxScore
  );

  const penaltyText =
    params.penaltyDivisor > 0
      ? `${params.penaltyDivisor} Yanlış 1 Doğruyu Götürür`
      : 'Yanlış Doğruyu Götürmez';

  const scenes: OmrDemoScene[] = [
    {
      index: 0,
      id: 'booklet-lock',
      title: '1. Kitapçık & Karekod Eşleştirme',
      shortLabel: '1. Kitapçık Kilidi',
      subtitle: `${params.bookletCode} kitapçığı (${getBookletPatternLabel(params.bookletPattern)}) ve 6 haneli numara algılanıp doğru cevap anahtarına kilitlenir.`,
      start01: 0,
      end01: 0.22,
    },
    {
      index: 1,
      id: 'optical-scan',
      title: '2. Optik Baloncuk & Anahtar Tarama',
      shortLabel: '2. Optik Tarama',
      subtitle: `Her sorudaki öğrenci işareti ${params.bookletCode} cevap anahtarıyla anlık eşleştirilir (Yeşil: Doğru, Kırmızı: Yanlış, Gri: Boş).`,
      start01: 0.22,
      end01: 0.64,
    },
    {
      index: 2,
      id: 'net-score',
      title: '3. Doğru-Yanlış & Net Puan Hesabı',
      shortLabel: '3. Net & Puan',
      subtitle: `${penaltyText} kuralıyla ${finalSummary.net.toFixed(2)} Net ve ${finalSummary.score.toFixed(1)} Puan hesaplanır.`,
      start01: 0.64,
      end01: 0.84,
    },
    {
      index: 3,
      id: 'karne-rank',
      title: '4. Kurum Sıralaması & Dijital Karne',
      shortLabel: '4. Karne & Sıra',
      subtitle: `Sonuç sınıf/kurum sıralamasına eklenir; QR kodlu Karne ve Veli Bilgilendirme PDF'i otomatik oluşur.`,
      start01: 0.84,
      end01: 1,
    },
  ];

  return {
    institutionName: params.institutionName || 'Kurum Akademi',
    examTitle: params.examTitle || `${params.gradeProfile.shortLabel} Deneme Sınavı`,
    studentName: (params.studentName || '').trim() || 'Zeynep Yılmaz (Örnek)',
    studentNumber: (params.studentNumber || '').trim() || '80001024',
    classroom: (params.classroom || '').trim() || `${params.gradeProfile.id}-A`,
    bookletCode: params.bookletCode,
    bookletNumber: (params.bookletNumber || '').trim() || '050001',
    bookletPattern: params.bookletPattern,
    optionCount,
    penaltyDivisor: params.penaltyDivisor,
    baseScore: params.gradeProfile.baseScore,
    maxScore: params.gradeProfile.maxScore,
    isUsingLiveData: hasLiveAnswers,
    questions,
    scenes,
    finalSummary,
  };
}

function clamp01(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return Math.max(0, Math.min(1, v));
}

export function computeOmrDemoVideoFrame(
  timeline: OmrDemoTimeline,
  rawProgress01: number
): OmrDemoFrameState {
  const progress01 = clamp01(rawProgress01);
  const totalQ = timeline.questions.length;

  let sceneIndex: 0 | 1 | 2 | 3 = 0;
  if (progress01 >= timeline.scenes[3].start01) sceneIndex = 3;
  else if (progress01 >= timeline.scenes[2].start01) sceneIndex = 2;
  else if (progress01 >= timeline.scenes[1].start01) sceneIndex = 1;

  const scene = timeline.scenes[sceneIndex];
  const qrLockProgress01 = clamp01(progress01 / Math.max(0.01, timeline.scenes[0].end01));

  const scanStart = timeline.scenes[1].start01;
  const scanSpan = Math.max(0.01, timeline.scenes[1].end01 - scanStart);
  const scanBeamProgress01 =
    progress01 < scanStart ? 0 : progress01 >= timeline.scenes[1].end01 ? 1 : (progress01 - scanStart) / scanSpan;

  const formulaStart = timeline.scenes[2].start01;
  const formulaSpan = Math.max(0.01, timeline.scenes[2].end01 - formulaStart);
  const formulaProgress01 =
    progress01 < formulaStart ? 0 : progress01 >= timeline.scenes[2].end01 ? 1 : (progress01 - formulaStart) / formulaSpan;

  const karneStart = timeline.scenes[3].start01;
  const karneSpan = Math.max(0.01, 1 - karneStart);
  const karneProgress01 = progress01 < karneStart ? 0 : clamp01((progress01 - karneStart) / karneSpan);

  const scannedCount =
    progress01 < scanStart
      ? 0
      : progress01 >= timeline.scenes[1].end01
        ? totalQ
        : Math.min(totalQ, Math.max(1, Math.ceil(scanBeamProgress01 * totalQ)));

  const activeQuestionIndex =
    scannedCount === 0
      ? -1
      : Math.min(totalQ - 1, Math.max(0, scannedCount - 1));

  const running = computeOmrDemoSummary(
    timeline.questions.slice(0, scannedCount),
    timeline.penaltyDivisor,
    timeline.baseScore,
    timeline.maxScore
  );

  return {
    progress01,
    sceneIndex,
    scene,
    qrLockProgress01,
    scanBeamProgress01,
    formulaProgress01,
    karneProgress01,
    scannedCount,
    activeQuestionIndex,
    running,
  };
}
