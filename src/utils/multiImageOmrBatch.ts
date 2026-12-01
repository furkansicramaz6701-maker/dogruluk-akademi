import {
  BookletCode,
  ExamAnalysisResult,
  ExamQuestion,
  GradeProfile,
  PenaltyDivisor,
  PersistedExamRecord,
  StudentRecord,
} from '../types/academy';
import { CohortRankedStudentRow, PublisherCohortSummary } from './cohortPublisherBatch';
import { normalizeClassroomKey } from './cohortRankings';
import { evaluateOmrExam, parseAnswerString } from './examAnalysis';

export interface MultiOmrBatchItem {
  id: string;
  fileName: string;
  previewDataUrl?: string;
  status: 'scanning' | 'ready' | 'error';
  studentName: string;
  studentNumber8: string;
  classroom: string;
  bookletCode: BookletCode;
  rawAnswers: string;
  qrDetected?: boolean;
  errorMessage?: string;
}

export interface MultiOmrEvaluatedEntry {
  itemId: string;
  studentName: string;
  studentNumber8: string;
  classroom: string;
  bookletCode: BookletCode;
  analysis: ExamAnalysisResult;
  persistedRecord: PersistedExamRecord;
  rankedRow: CohortRankedStudentRow;
  top3AcademyBadge: 1 | 2 | 3 | null;
  top3ClassBadge: 1 | 2 | 3 | null;
}

export interface MultiOmrBatchResult {
  entries: MultiOmrEvaluatedEntry[];
  rankedRows: CohortRankedStudentRow[];
  summary: PublisherCohortSummary;
  persistedRecords: PersistedExamRecord[];
}

export function parseFileNameStudentHint(
  fileName: string,
  students: StudentRecord[],
  defaultClassroom: string,
  fallbackIndex = 1
): {
  studentName: string;
  studentNumber8: string;
  classroom: string;
  bookletCode?: BookletCode;
} {
  const base = (fileName || '')
    .replace(/\.[^.]+$/, '')
    .replace(/[_-]+/g, ' ')
    .trim();

  // Check for 8-digit student number inside filename
  const noMatch = base.match(/\b(\d{6,10})\b/);
  if (noMatch) {
    const matchedByNo = students.find((s) => s.studentNumber8 === noMatch[1]);
    if (matchedByNo) {
      return {
        studentName: matchedByNo.fullName,
        studentNumber8: matchedByNo.studentNumber8,
        classroom: matchedByNo.classroom,
        bookletCode: matchedByNo.assignedBookletCode,
      };
    }
  }

  // Check for classroom like 8A, 8-A, 7B, 5-C
  const classMatch = base.match(/\b(\d{1,2})\s*[- ]?\s*([A-ZÇĞİÖŞÜ])\b/i);
  const detectedClassroom = classMatch
    ? `${classMatch[1]}-${classMatch[2].toLocaleUpperCase('tr-TR')}`
    : defaultClassroom;

  // Check booklet letter token if isolated like "A", "Kitapcik B"
  const bookletMatch = base.match(/(?:^|\s)(?:kitap[cç][ıi]k\s*)?([ABCD])(?:\s|$)/i);
  const detectedBooklet = bookletMatch
    ? (bookletMatch[1].toUpperCase() as BookletCode)
    : undefined;

  // Check student full name match
  const normBase = base.toLocaleLowerCase('tr-TR');
  const matchedByName = students.find((s) =>
    normBase.includes(s.fullName.trim().toLocaleLowerCase('tr-TR'))
  );
  if (matchedByName) {
    return {
      studentName: matchedByName.fullName,
      studentNumber8: matchedByName.studentNumber8,
      classroom: matchedByName.classroom,
      bookletCode: detectedBooklet ?? matchedByName.assignedBookletCode,
    };
  }

  // Clean student name from remaining non-numeric filename text
  const strippedName = base
    .replace(/\b\d{4,10}\b/g, ' ')
    .replace(/\b\d{1,2}\s*[- ]?\s*[A-ZÇĞİÖŞÜ]\b/gi, ' ')
    .replace(/\b(optik|form|sayfa|img|photo|scan|karekodsiz)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const looksGeneric =
    !strippedName ||
    /^(image|dsc|pxl|whatsapp|cam|screenshot|file|sheet|\d+)$/i.test(strippedName) ||
    strippedName.length < 3;

  return {
    studentName: looksGeneric ? `Öğrenci ${fallbackIndex}` : strippedName,
    studentNumber8: noMatch?.[1] || String(26000000 + fallbackIndex),
    classroom: detectedClassroom,
    bookletCode: detectedBooklet,
  };
}

export function evaluateMultiImageOmrBatch(params: {
  items: MultiOmrBatchItem[];
  gradeProfile: GradeProfile;
  questions: ExamQuestion[];
  answerKeysByBooklet: Partial<Record<BookletCode, string>>;
  fallbackAnswerKey: string;
  penaltyDivisor: PenaltyDivisor;
  examTitle: string;
  examDate: string;
  publisherName?: string;
  institutionId: string;
  subjectScopeId?: string;
  subjectScopeName?: string;
}): MultiOmrBatchResult {
  const {
    items,
    gradeProfile,
    questions,
    answerKeysByBooklet,
    fallbackAnswerKey,
    penaltyDivisor,
    examTitle,
    examDate,
    publisherName,
    institutionId,
    subjectScopeId = 'all',
    subjectScopeName,
  } = params;

  const validItems = items.filter((item) => item.rawAnswers.trim().length > 0);
  if (validItems.length === 0) {
    return {
      entries: [],
      rankedRows: [],
      summary: {
        participantCount: 0,
        avgNet: 0,
        avgScore: 0,
        avgSuccessPct: 0,
        topNet: 0,
        topScore: 0,
        topStudentName: '—',
        highAchieverCount: 0,
      },
      persistedRecords: [],
    };
  }

  const rawEvaluations = validItems.map((item) => {
    const bookletKeyRaw =
      answerKeysByBooklet[item.bookletCode]?.trim() ||
      fallbackAnswerKey.trim() ||
      answerKeysByBooklet.A?.trim() ||
      '';

    const stuArr = parseAnswerString(
      item.rawAnswers,
      questions.length,
      gradeProfile.optionCount,
      { subjectName: subjectScopeName }
    );
    const keyArr = parseAnswerString(
      bookletKeyRaw,
      questions.length,
      gradeProfile.optionCount,
      { subjectName: subjectScopeName }
    );

    const baseAnalysis = evaluateOmrExam({
      studentName: item.studentName.trim() || 'Öğrenci',
      studentNumber: item.studentNumber8.trim() || '—',
      classroom: item.classroom.trim() || `${gradeProfile.shortLabel} - A`,
      examTitle,
      gradeId: gradeProfile.id,
      penaltyDivisor,
      studentAnswers: stuArr,
      answerKey: keyArr,
      questions,
      bookletCode: item.bookletCode,
      bookletAnswerKeys: bookletKeyRaw ? { [item.bookletCode]: bookletKeyRaw } : undefined,
      enforceQuestionBounds: true,
      publisherName,
    });

    return { item, bookletKeyRaw, baseAnalysis };
  });

  // Sort descending by estimatedScore, then totalNet, then totalCorrect
  rawEvaluations.sort((a, b) => {
    if (b.baseAnalysis.estimatedScore !== a.baseAnalysis.estimatedScore) {
      return b.baseAnalysis.estimatedScore - a.baseAnalysis.estimatedScore;
    }
    if (b.baseAnalysis.totalNet !== a.baseAnalysis.totalNet) {
      return b.baseAnalysis.totalNet - a.baseAnalysis.totalNet;
    }
    if (b.baseAnalysis.totalCorrect !== a.baseAnalysis.totalCorrect) {
      return b.baseAnalysis.totalCorrect - a.baseAnalysis.totalCorrect;
    }
    return a.item.studentName.localeCompare(b.item.studentName, 'tr-TR');
  });

  const academySize = rawEvaluations.length;
  const academyAvgScore = Number(
    (
      rawEvaluations.reduce((acc, e) => acc + e.baseAnalysis.estimatedScore, 0) /
      Math.max(1, academySize)
    ).toFixed(1)
  );
  const academyAvgNet = Number(
    (
      rawEvaluations.reduce((acc, e) => acc + e.baseAnalysis.totalNet, 0) /
      Math.max(1, academySize)
    ).toFixed(2)
  );

  // Per-classroom stats
  const classBuckets = new Map<
    string,
    { scores: number[]; nets: number[]; count: number; assigned: number }
  >();
  rawEvaluations.forEach((entry) => {
    const ck = normalizeClassroomKey(entry.baseAnalysis.classroom);
    const existing = classBuckets.get(ck) ?? { scores: [], nets: [], count: 0, assigned: 0 };
    existing.scores.push(entry.baseAnalysis.estimatedScore);
    existing.nets.push(entry.baseAnalysis.totalNet);
    existing.count += 1;
    classBuckets.set(ck, existing);
  });

  const subjectAvgBySubject = new Map<string, number>();
  const firstSubjects = rawEvaluations[0]?.baseAnalysis.subjectMetrics ?? [];
  firstSubjects.forEach((subjSpec) => {
    const avgSubjNet =
      rawEvaluations.reduce((sum, entry) => {
        const found = entry.baseAnalysis.subjectMetrics.find(
          (m) => m.subject === subjSpec.subject
        );
        return sum + (found?.net ?? 0);
      }, 0) / Math.max(1, academySize);
    subjectAvgBySubject.set(subjSpec.subject, Number(avgSubjNet.toFixed(2)));
  });

  const nowIso = new Date().toISOString();
  const entries: MultiOmrEvaluatedEntry[] = rawEvaluations.map((entry, idx) => {
    const academyRank = idx + 1;
    const ck = normalizeClassroomKey(entry.baseAnalysis.classroom);
    const bucket = classBuckets.get(ck)!;
    bucket.assigned += 1;
    const classRank = bucket.assigned;
    const classSize = bucket.count;
    const classAvgScore = Number(
      (bucket.scores.reduce((s, v) => s + v, 0) / Math.max(1, classSize)).toFixed(1)
    );
    const classAvgNet = Number(
      (bucket.nets.reduce((s, v) => s + v, 0) / Math.max(1, classSize)).toFixed(2)
    );

    const sameGradeEntries = rawEvaluations.filter(
      (e) => e.baseAnalysis.gradeId === entry.baseAnalysis.gradeId
    );
    const gradeSize = Math.max(1, sameGradeEntries.length);
    const gradeRank = Math.max(
      1,
      sameGradeEntries.findIndex((e) => e.item.id === entry.item.id) + 1
    );
    const gradePercentile =
      gradeSize <= 1
        ? entry.baseAnalysis.gradePercentile ?? entry.baseAnalysis.percentile
        : Number(
            Math.max(
              0.5,
              Math.min(99.5, (gradeRank / gradeSize) * 100)
            ).toFixed(1)
          );

    const enrichedSubjectMetrics = entry.baseAnalysis.subjectMetrics.map((m) => ({
      ...m,
      academyAvgNet: subjectAvgBySubject.get(m.subject) ?? m.academyAvgNet,
      classAvgNet: classSize <= 1 ? m.net : Number((classAvgNet * (m.total / Math.max(1, entry.baseAnalysis.totalQuestions))).toFixed(2)),
    }));

    const enrichedAnalysis: ExamAnalysisResult = {
      ...entry.baseAnalysis,
      academyRank,
      academySize,
      academyAvgScore,
      gradeRank,
      gradeSize,
      gradePercentile,
      classRank,
      classSize,
      classAvgScore,
      percentile: gradePercentile,
      publisherName,
      subjectMetrics: enrichedSubjectMetrics,
      historicalTrend: entry.baseAnalysis.historicalTrend.map((pt, pIdx, arr) =>
        pIdx === arr.length - 1
          ? { ...pt, academyAvgNet }
          : pt
      ),
    };

    const successPct =
      enrichedAnalysis.totalQuestions > 0
        ? Math.max(
            0,
            Math.min(
              100,
              Math.round((enrichedAnalysis.totalNet / enrichedAnalysis.totalQuestions) * 100)
            )
          )
        : 0;

    const tierLabel: CohortRankedStudentRow['tierLabel'] =
      successPct >= 80
        ? 'Üstün Başarı'
        : successPct >= 65
          ? 'İyi Gelişim'
          : successPct >= 45
            ? 'Geliştirilmeli'
            : 'Destek Gerekiyor';

    const rankedRow: CohortRankedStudentRow = {
      id: entry.item.id,
      studentName: enrichedAnalysis.studentName,
      studentNumber8: enrichedAnalysis.studentNumber,
      classroom: enrichedAnalysis.classroom,
      correct: enrichedAnalysis.totalCorrect,
      wrong: enrichedAnalysis.totalWrong,
      blank: enrichedAnalysis.totalBlank,
      rank: academyRank,
      top3Badge: academyRank <= 3 ? (academyRank as 1 | 2 | 3) : null,
      classRank,
      classSize,
      classAvgScore,
      net: enrichedAnalysis.totalNet,
      score: enrichedAnalysis.estimatedScore,
      successPct,
      tierLabel,
    };

    const persistedRecord: PersistedExamRecord = {
      id: `batch-omr-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
      institutionId,
      studentId: enrichedAnalysis.studentNumber || enrichedAnalysis.studentName,
      studentName: enrichedAnalysis.studentName,
      studentNumber8: enrichedAnalysis.studentNumber,
      classroom: enrichedAnalysis.classroom,
      gradeId: gradeProfile.id,
      examTitle,
      examDate,
      createdAt: nowIso,
      bookletCode: entry.item.bookletCode,
      subjectScopeId,
      subjectScopeName,
      examSource: publisherName ? 'farkli-yayin' : 'kurum',
      publisherName,
      totalQuestions: enrichedAnalysis.totalQuestions,
      totalCorrect: enrichedAnalysis.totalCorrect,
      totalWrong: enrichedAnalysis.totalWrong,
      totalBlank: enrichedAnalysis.totalBlank,
      totalNet: enrichedAnalysis.totalNet,
      estimatedScore: enrichedAnalysis.estimatedScore,
      maxScore: enrichedAnalysis.maxScore,
      studentAnswersRaw: entry.item.rawAnswers,
      answerKeyRaw: entry.bookletKeyRaw,
      penaltyDivisor,
      subjectMetrics: enrichedAnalysis.subjectMetrics.map((m) => ({
        subject: m.subject,
        total: m.total,
        correct: m.correct,
        wrong: m.wrong,
        blank: m.blank,
        net: m.net,
        accuracyPct: m.accuracyPct,
      })),
    };

    return {
      itemId: entry.item.id,
      studentName: enrichedAnalysis.studentName,
      studentNumber8: enrichedAnalysis.studentNumber,
      classroom: enrichedAnalysis.classroom,
      bookletCode: entry.item.bookletCode,
      analysis: enrichedAnalysis,
      persistedRecord,
      rankedRow,
      top3AcademyBadge: academyRank <= 3 ? (academyRank as 1 | 2 | 3) : null,
      top3ClassBadge: classRank <= 3 ? (classRank as 1 | 2 | 3) : null,
    };
  });

  const rankedRows = entries.map((e) => e.rankedRow);
  const avgSuccessPct = Math.round(
    rankedRows.reduce((s, r) => s + r.successPct, 0) / Math.max(1, rankedRows.length)
  );

  return {
    entries,
    rankedRows,
    persistedRecords: entries.map((e) => e.persistedRecord),
    summary: {
      participantCount: rankedRows.length,
      avgNet: academyAvgNet,
      avgScore: academyAvgScore,
      avgSuccessPct,
      topNet: rankedRows[0]?.net ?? 0,
      topScore: rankedRows[0]?.score ?? 0,
      topStudentName: rankedRows[0]?.studentName ?? '—',
      highAchieverCount: rankedRows.filter((r) => r.successPct >= 75).length,
    },
  };
}
