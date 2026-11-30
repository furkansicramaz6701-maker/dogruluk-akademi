import {
  ExamAnalysisResult,
  GradeLevelId,
  GradeProfile,
  PenaltyDivisor,
  PersistedExamRecord,
  WeeklyStudentScore,
} from '../types/academy';
import { normalizeClassroomKey } from './cohortRankings';
import { defaultClassroomForGrade } from './excelExport';

export interface SubjectScoreCell {
  subject: string;
  shortLabel: string;
  correct: number;
  wrong: number;
  blank: number;
  net: number;
}

export interface SubjectAverageCell {
  subject: string;
  shortLabel: string;
  avgCorrect: number;
  avgWrong: number;
  avgNet: number;
}

export interface InstitutionRosterStudent {
  key: string;
  studentId: string;
  studentName: string;
  studentNumber8: string;
  classroom: string;
  gradeId: GradeLevelId;
  examTitle: string;
  examDate: string;
  publisherName?: string;
  score: number;
  maxScore: number;
  net: number;
  correct: number;
  wrong: number;
  blank: number;
  totalQuestions: number;
  successPct: number;
  academyRank: number;
  classRank: number;
  classSize: number;
  subjectBreakdown: SubjectScoreCell[];
  sourceRecord?: PersistedExamRecord;
}

export interface ClassroomScoreSummary {
  classroom: string;
  studentCount: number;
  avgScore: number;
  avgNet: number;
  avgCorrect: number;
  avgWrong: number;
  avgSuccessPct: number;
  highestScore: number;
  lowestScore: number;
  classRankByAvg: number;
  subjectAverages: SubjectAverageCell[];
  top3Students: InstitutionRosterStudent[];
  allStudents: InstitutionRosterStudent[];
}

export interface ScoreHistogramBin {
  binId: string;
  label: string;
  minScore: number;
  maxScore: number;
  totalCount: number;
  [classroomOrField: string]: string | number;
}

export interface ClassroomAverageChartRow {
  classroom: string;
  avgScore: number;
  avgNet: number;
  avgSuccessPct: number;
  studentCount: number;
  highestScore: number;
}

export interface InstitutionScoreAnalyticsSummary {
  roster: InstitutionRosterStudent[];
  classrooms: ClassroomScoreSummary[];
  classroomNames: string[];
  subjectColumns: Array<{ subject: string; shortLabel: string }>;
  institutionSubjectAverages: SubjectAverageCell[];
  histogramBins: ScoreHistogramBin[];
  classroomAvgChartData: ClassroomAverageChartRow[];
  maxScoreScale: number;
  totalStudents: number;
  totalClassrooms: number;
  institutionAvgScore: number;
  institutionAvgNet: number;
  institutionAvgCorrect: number;
  institutionAvgWrong: number;
  institutionAvgSuccessPct: number;
  topStudent: InstitutionRosterStudent | null;
  topClassroom: ClassroomScoreSummary | null;
}

export interface BuildInstitutionScoreAnalyticsInput {
  examHistory: PersistedExamRecord[];
  weeklyEntries?: WeeklyStudentScore[];
  weeklyQuestionCount?: number;
  gradeProfile: GradeProfile;
  penaltyDivisor?: PenaltyDivisor;
  liveAnalysis?: {
    hasLiveAnalysis: boolean;
    analysis: ExamAnalysisResult;
    examTitle: string;
    examDate?: string;
    publisherName?: string;
  };
}

function round1(value: number): number {
  return Number((Number.isFinite(value) ? value : 0).toFixed(1));
}

function round2(value: number): number {
  return Number((Number.isFinite(value) ? value : 0).toFixed(2));
}

export function shortenSubjectHeader(name: string): string {
  const n = (name || '').trim();
  const lower = n.toLocaleLowerCase('tr-TR');
  if (lower.includes('türkçe') || lower.includes('edebiyat')) return 'TÜRKÇE';
  if (lower.includes('matematik')) return 'MATEMATİK';
  if (lower.includes('fen')) return 'FEN BİLİM.';
  if (lower.includes('inkılap') || lower.includes('tarih')) return 'TARİH';
  if (lower.includes('din')) return 'DİN KÜLT.';
  if (lower.includes('ingilizce') || lower.includes('yabancı')) return 'İNGİLİZCE';
  if (lower.includes('sosyal')) return 'SOSYAL BİL.';
  if (lower.includes('fizik')) return 'FİZİK';
  if (lower.includes('kimya')) return 'KİMYA';
  if (lower.includes('biyoloji')) return 'BİYOLOJİ';
  if (lower.includes('coğrafya')) return 'COĞRAFYA';
  if (lower.includes('felsefe')) return 'FELSEFE';
  return n.slice(0, 10).toLocaleUpperCase('tr-TR');
}

function buildStudentIdentityKey(
  studentNumber8?: string,
  studentName?: string,
  fallbackId?: string
): string {
  const num = (studentNumber8 || '').trim();
  if (num) return num.toLocaleLowerCase('tr-TR');
  const name = (studentName || '').trim().toLocaleLowerCase('tr-TR');
  if (name) return `name:${name}`;
  return fallbackId || `row-${Math.random().toString(36).slice(2, 8)}`;
}

function resolveDisplayClassroom(raw: string | undefined, fallback: string): string {
  const trimmed = (raw || '').trim();
  return trimmed.length > 0 ? trimmed : fallback;
}

function getProfileTotalQuestions(gradeProfile: GradeProfile): number {
  const sum = gradeProfile.subjects.reduce((acc, s) => acc + (s.questionCount || 0), 0);
  return Math.max(1, sum);
}

function buildProportionalSubjectBreakdown(params: {
  gradeProfile: GradeProfile;
  totalCorrect: number;
  totalWrong: number;
  totalBlank: number;
  totalQuestions: number;
  penaltyDivisor: PenaltyDivisor;
}): SubjectScoreCell[] {
  const { gradeProfile, totalCorrect, totalWrong, totalBlank, totalQuestions, penaltyDivisor } = params;
  const subjects = gradeProfile.subjects;
  if (subjects.length === 0) return [];
  const profileQ = getProfileTotalQuestions(gradeProfile);
  const divisor = penaltyDivisor === 3 ? 3 : 4;

  let remC = totalCorrect;
  let remW = totalWrong;
  let remB = totalBlank;

  return subjects.map((sub, idx) => {
    const isLast = idx === subjects.length - 1;
    const weight = sub.questionCount / profileQ;
    const subTotal = isLast
      ? Math.max(0, totalQuestions - subjects.slice(0, idx).reduce((a, s) => a + Math.round((s.questionCount / profileQ) * totalQuestions), 0))
      : Math.max(0, Math.round(weight * totalQuestions));

    let c = isLast ? Math.max(0, remC) : Math.min(subTotal, Math.max(0, Math.round(totalCorrect * weight)));
    let w = isLast ? Math.max(0, remW) : Math.min(Math.max(0, subTotal - c), Math.max(0, Math.round(totalWrong * weight)));
    let b = isLast ? Math.max(0, remB) : Math.max(0, subTotal - c - w);
    if (!isLast) {
      b = Math.min(remB, b);
      remC = Math.max(0, remC - c);
      remW = Math.max(0, remW - w);
      remB = Math.max(0, remB - b);
    }

    const net = round2(c - w / divisor);
    return {
      subject: sub.name,
      shortLabel: shortenSubjectHeader(sub.name),
      correct: c,
      wrong: w,
      blank: b,
      net,
    };
  });
}

function computeHistogramDefinitions(maxScoreScale: number): Array<{
  binId: string;
  label: string;
  minScore: number;
  maxScore: number;
}> {
  if (maxScoreScale <= 110) {
    return [
      { binId: 'bin-0-44', label: '0–44', minScore: 0, maxScore: 44.99 },
      { binId: 'bin-45-59', label: '45–59', minScore: 45, maxScore: 59.99 },
      { binId: 'bin-60-74', label: '60–74', minScore: 60, maxScore: 74.99 },
      { binId: 'bin-75-89', label: '75–89', minScore: 75, maxScore: 89.99 },
      { binId: 'bin-90-100', label: '90–100', minScore: 90, maxScore: 1000 },
    ];
  }
  return [
    { binId: 'bin-0-249', label: '0–249', minScore: 0, maxScore: 249.99 },
    { binId: 'bin-250-324', label: '250–324', minScore: 250, maxScore: 324.99 },
    { binId: 'bin-325-399', label: '325–399', minScore: 325, maxScore: 399.99 },
    { binId: 'bin-400-449', label: '400–449', minScore: 400, maxScore: 449.99 },
    { binId: 'bin-450-500', label: '450–500', minScore: 450, maxScore: 1000 },
  ];
}

export function findScoreHistogramBinLabel(
  score: number,
  maxScoreScale: number
): string {
  const defs = computeHistogramDefinitions(maxScoreScale);
  const safeScore = Math.max(0, Number.isFinite(score) ? score : 0);
  const matched = defs.find((d) => safeScore >= d.minScore && safeScore <= d.maxScore);
  return matched ? matched.label : defs[defs.length - 1].label;
}

function computeSubjectAveragesForGroup(
  students: InstitutionRosterStudent[],
  subjectColumns: Array<{ subject: string; shortLabel: string }>
): SubjectAverageCell[] {
  const count = Math.max(1, students.length);
  return subjectColumns.map((col) => {
    let sumC = 0;
    let sumW = 0;
    let sumN = 0;
    for (const stu of students) {
      const match = stu.subjectBreakdown.find((s) => s.subject === col.subject);
      if (match) {
        sumC += match.correct;
        sumW += match.wrong;
        sumN += match.net;
      }
    }
    return {
      subject: col.subject,
      shortLabel: col.shortLabel,
      avgCorrect: round2(sumC / count),
      avgWrong: round2(sumW / count),
      avgNet: round2(sumN / count),
    };
  });
}

/**
 * Aggregates institution-wide student scores from PersistedExamRecord history,
 * active live analysis, and (if examHistory has < 2 distinct students) weeklyEntries fallback.
 * Computes academy ranks, per-classroom averages, automatic Top-3 per class,
 * subject-by-subject D/Y/N breakdowns, and Recharts histogram bins.
 */
export function buildInstitutionScoreAnalytics(
  input: BuildInstitutionScoreAnalyticsInput
): InstitutionScoreAnalyticsSummary {
  const {
    examHistory,
    weeklyEntries = [],
    weeklyQuestionCount = 20,
    gradeProfile,
    penaltyDivisor = gradeProfile.penaltyDivisor,
    liveAnalysis,
  } = input;

  const fallbackClassroom = defaultClassroomForGrade(gradeProfile.id) || 'Sınıf-1';
  const profileQuestionTotal = getProfileTotalQuestions(gradeProfile);
  const liveTitleNorm = (liveAnalysis?.examTitle || '')
    .trim()
    .toLocaleLowerCase('tr-TR');

  const gradeMatched = examHistory.filter((r) => r.gradeId === gradeProfile.id);
  const baseHistory = gradeMatched.length > 0 ? gradeMatched : examHistory;

  const titleCohort =
    liveTitleNorm.length > 0
      ? baseHistory.filter(
          (r) =>
            (r.examTitle || '').trim().toLocaleLowerCase('tr-TR') === liveTitleNorm
        )
      : [];

  const distinctTitleStudents = new Set(
    titleCohort.map((r) =>
      buildStudentIdentityKey(r.studentNumber8, r.studentName, r.studentId || r.id)
    )
  );
  const selectedHistory =
    distinctTitleStudents.size >= 2 ? titleCohort : baseHistory;

  const rosterMap = new Map<
    string,
    Omit<InstitutionRosterStudent, 'academyRank' | 'classRank' | 'classSize'>
  >();

  const sortedHistory = [...selectedHistory].sort((a, b) =>
    (a.createdAt || a.examDate || '').localeCompare(b.createdAt || b.examDate || '')
  );

  for (const rec of sortedHistory) {
    const key = buildStudentIdentityKey(
      rec.studentNumber8,
      rec.studentName,
      rec.studentId || rec.id
    );
    const totalQ = Math.max(1, rec.totalQuestions || profileQuestionTotal);
    const net = round2(rec.totalNet ?? 0);
    const successPct = Math.max(
      0,
      Math.min(100, Math.round((Math.max(0, net) / totalQ) * 100))
    );
    const subjectBreakdown: SubjectScoreCell[] =
      rec.subjectMetrics && rec.subjectMetrics.length > 0
        ? rec.subjectMetrics.map((sm) => ({
            subject: sm.subject,
            shortLabel: shortenSubjectHeader(sm.subject),
            correct: sm.correct,
            wrong: sm.wrong,
            blank: sm.blank,
            net: round2(sm.net),
          }))
        : buildProportionalSubjectBreakdown({
            gradeProfile,
            totalCorrect: rec.totalCorrect ?? 0,
            totalWrong: rec.totalWrong ?? 0,
            totalBlank: rec.totalBlank ?? 0,
            totalQuestions: totalQ,
            penaltyDivisor: rec.penaltyDivisor ?? penaltyDivisor,
          });

    rosterMap.set(key, {
      key,
      studentId: rec.studentId || rec.id,
      studentName: rec.studentName || 'Öğrenci',
      studentNumber8: rec.studentNumber8 || '—',
      classroom: resolveDisplayClassroom(rec.classroom, fallbackClassroom),
      gradeId: rec.gradeId,
      examTitle: rec.examTitle || 'Kurum Deneme Sınavı',
      examDate: rec.examDate || new Date().toLocaleDateString('tr-TR'),
      publisherName: rec.publisherName,
      score: round1(rec.estimatedScore ?? 0),
      maxScore: rec.maxScore || gradeProfile.maxScore,
      net,
      correct: rec.totalCorrect ?? 0,
      wrong: rec.totalWrong ?? 0,
      blank: rec.totalBlank ?? 0,
      totalQuestions: totalQ,
      successPct,
      subjectBreakdown,
      sourceRecord: rec,
    });
  }

  if (
    liveAnalysis?.hasLiveAnalysis &&
    (liveAnalysis.analysis.studentName?.trim() ||
      liveAnalysis.analysis.studentNumber?.trim())
  ) {
    const a = liveAnalysis.analysis;
    const key = buildStudentIdentityKey(
      a.studentNumber,
      a.studentName,
      'active-live-student'
    );
    const totalQ = Math.max(1, a.totalQuestions || profileQuestionTotal);
    const net = round2(a.totalNet ?? 0);
    const successPct = Math.max(
      0,
      Math.min(100, Math.round((Math.max(0, net) / totalQ) * 100))
    );
    const existing = rosterMap.get(key);
    const subjectBreakdown: SubjectScoreCell[] =
      a.subjectMetrics && a.subjectMetrics.length > 0
        ? a.subjectMetrics.map((sm) => ({
            subject: sm.subject,
            shortLabel: shortenSubjectHeader(sm.subject),
            correct: sm.correct,
            wrong: sm.wrong,
            blank: sm.blank,
            net: round2(sm.net),
          }))
        : existing?.subjectBreakdown ||
          buildProportionalSubjectBreakdown({
            gradeProfile,
            totalCorrect: a.totalCorrect ?? 0,
            totalWrong: a.totalWrong ?? 0,
            totalBlank: a.totalBlank ?? 0,
            totalQuestions: totalQ,
            penaltyDivisor: a.penaltyDivisor ?? penaltyDivisor,
          });

    rosterMap.set(key, {
      key,
      studentId: existing?.studentId || key,
      studentName: a.studentName?.trim() || existing?.studentName || 'Öğrenci',
      studentNumber8: a.studentNumber?.trim() || existing?.studentNumber8 || '—',
      classroom: resolveDisplayClassroom(
        a.classroom,
        existing?.classroom || fallbackClassroom
      ),
      gradeId: a.gradeId,
      examTitle:
        liveAnalysis.examTitle ||
        a.examTitle ||
        existing?.examTitle ||
        'Kurum Deneme Sınavı',
      examDate:
        liveAnalysis.examDate ||
        existing?.examDate ||
        new Date().toLocaleDateString('tr-TR'),
      publisherName:
        liveAnalysis.publisherName || a.publisherName || existing?.publisherName,
      score: round1(a.estimatedScore ?? 0),
      maxScore: a.maxScore || gradeProfile.maxScore,
      net,
      correct: a.totalCorrect ?? 0,
      wrong: a.totalWrong ?? 0,
      blank: a.totalBlank ?? 0,
      totalQuestions: totalQ,
      successPct,
      subjectBreakdown,
      sourceRecord: existing?.sourceRecord,
    });
  }

  if (rosterMap.size < 2 && weeklyEntries.length > 0) {
    const qCount = Math.max(1, weeklyQuestionCount);
    const divisor = penaltyDivisor === 3 ? 3 : 4;
    for (const w of weeklyEntries) {
      const hasScoreData =
        w.kts2Correct > 0 ||
        w.kts2Wrong > 0 ||
        w.kts1Correct > 0 ||
        w.kts1Wrong > 0;
      if (!hasScoreData) continue;

      const key = buildStudentIdentityKey(
        w.studentNumber8,
        w.studentName,
        w.studentId
      );
      if (rosterMap.has(key)) continue;

      const useKts2 = w.kts2Correct > 0 || w.kts2Wrong > 0;
      const c = useKts2 ? w.kts2Correct : w.kts1Correct;
      const wr = useKts2 ? w.kts2Wrong : w.kts1Wrong;
      const bl = useKts2 ? w.kts2Blank : w.kts1Blank;
      const rawNet = Math.max(0, c - wr / divisor);
      const net = round2(rawNet);
      const ratio = Math.max(0, Math.min(1, rawNet / qCount));
      const score = round1(
        gradeProfile.baseScore +
          ratio * (gradeProfile.maxScore - gradeProfile.baseScore)
      );
      const successPct = Math.max(0, Math.min(100, Math.round(ratio * 100)));

      rosterMap.set(key, {
        key,
        studentId: w.studentId,
        studentName: w.studentName,
        studentNumber8: w.studentNumber8 || '—',
        classroom: resolveDisplayClassroom(w.classroom, fallbackClassroom),
        gradeId: gradeProfile.id,
        examTitle: liveAnalysis?.examTitle || 'Haftalık Kurum Değerlendirmesi',
        examDate: liveAnalysis?.examDate || new Date().toLocaleDateString('tr-TR'),
        publisherName: liveAnalysis?.publisherName,
        score,
        maxScore: gradeProfile.maxScore,
        net,
        correct: c,
        wrong: wr,
        blank: bl,
        totalQuestions: qCount,
        successPct,
        subjectBreakdown: buildProportionalSubjectBreakdown({
          gradeProfile,
          totalCorrect: c,
          totalWrong: wr,
          totalBlank: bl,
          totalQuestions: qCount,
          penaltyDivisor,
        }),
      });
    }
  }

  const rawList = Array.from(rosterMap.values()).sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (b.net !== a.net) return b.net - a.net;
    if (b.correct !== a.correct) return b.correct - a.correct;
    return a.studentName.localeCompare(b.studentName, 'tr-TR');
  });

  if (rawList.length === 0) {
    return {
      roster: [],
      classrooms: [],
      classroomNames: [],
      subjectColumns: gradeProfile.subjects.map((s) => ({
        subject: s.name,
        shortLabel: shortenSubjectHeader(s.name),
      })),
      institutionSubjectAverages: [],
      histogramBins: [],
      classroomAvgChartData: [],
      maxScoreScale: gradeProfile.maxScore,
      totalStudents: 0,
      totalClassrooms: 0,
      institutionAvgScore: 0,
      institutionAvgNet: 0,
      institutionAvgCorrect: 0,
      institutionAvgWrong: 0,
      institutionAvgSuccessPct: 0,
      topStudent: null,
      topClassroom: null,
    };
  }

  // Canonical subject column list derived from roster or gradeProfile
  const subjectSet = new Map<string, string>();
  for (const stu of rawList) {
    for (const sc of stu.subjectBreakdown) {
      if (!subjectSet.has(sc.subject)) {
        subjectSet.set(sc.subject, sc.shortLabel);
      }
    }
  }
  if (subjectSet.size === 0) {
    gradeProfile.subjects.forEach((s) => {
      subjectSet.set(s.name, shortenSubjectHeader(s.name));
    });
  }
  const subjectColumns = Array.from(subjectSet.entries()).map(
    ([subject, shortLabel]) => ({ subject, shortLabel })
  );

  const classGroups = new Map<
    string,
    {
      displayName: string;
      items: Array<
        Omit<InstitutionRosterStudent, 'academyRank' | 'classRank' | 'classSize'>
      >;
    }
  >();

  for (const item of rawList) {
    const clsKey = normalizeClassroomKey(item.classroom) || item.classroom;
    const grp = classGroups.get(clsKey);
    if (grp) {
      grp.items.push(item);
    } else {
      classGroups.set(clsKey, { displayName: item.classroom, items: [item] });
    }
  }

  const classPositionLookup = new Map<
    string,
    { classRank: number; classSize: number; displayClassroom: string }
  >();
  for (const grp of classGroups.values()) {
    grp.items.forEach((item, idx) => {
      classPositionLookup.set(item.key, {
        classRank: idx + 1,
        classSize: grp.items.length,
        displayClassroom: grp.displayName,
      });
    });
  }

  const roster: InstitutionRosterStudent[] = rawList.map((item, idx) => {
    const pos = classPositionLookup.get(item.key);
    return {
      ...item,
      classroom: pos?.displayClassroom || item.classroom,
      academyRank: idx + 1,
      classRank: pos?.classRank ?? 1,
      classSize: pos?.classSize ?? 1,
    };
  });

  const classroomSummariesRaw: Omit<ClassroomScoreSummary, 'classRankByAvg'>[] = [];
  for (const grp of classGroups.values()) {
    const classStudents = roster.filter(
      (r) =>
        (normalizeClassroomKey(r.classroom) || r.classroom) ===
        (normalizeClassroomKey(grp.displayName) || grp.displayName)
    );
    const count = Math.max(1, classStudents.length);
    const avgScore = round1(
      classStudents.reduce((acc, s) => acc + s.score, 0) / count
    );
    const avgNet = round2(
      classStudents.reduce((acc, s) => acc + s.net, 0) / count
    );
    const avgCorrect = round2(
      classStudents.reduce((acc, s) => acc + s.correct, 0) / count
    );
    const avgWrong = round2(
      classStudents.reduce((acc, s) => acc + s.wrong, 0) / count
    );
    const avgSuccessPct = Math.round(
      classStudents.reduce((acc, s) => acc + s.successPct, 0) / count
    );
    const highestScore = round1(Math.max(...classStudents.map((s) => s.score)));
    const lowestScore = round1(Math.min(...classStudents.map((s) => s.score)));
    classroomSummariesRaw.push({
      classroom: grp.displayName,
      studentCount: classStudents.length,
      avgScore,
      avgNet,
      avgCorrect,
      avgWrong,
      avgSuccessPct,
      highestScore,
      lowestScore,
      subjectAverages: computeSubjectAveragesForGroup(classStudents, subjectColumns),
      top3Students: classStudents.slice(0, 3),
      allStudents: classStudents,
    });
  }

  classroomSummariesRaw.sort((a, b) => {
    if (b.avgScore !== a.avgScore) return b.avgScore - a.avgScore;
    if (b.avgNet !== a.avgNet) return b.avgNet - a.avgNet;
    return a.classroom.localeCompare(b.classroom, 'tr-TR');
  });

  const classrooms: ClassroomScoreSummary[] = classroomSummariesRaw.map(
    (c, idx) => ({
      ...c,
      classRankByAvg: idx + 1,
    })
  );

  const classroomNames = classrooms
    .map((c) => c.classroom)
    .sort((a, b) => a.localeCompare(b, 'tr-TR'));

  const maxScoreScale = Math.max(
    gradeProfile.maxScore,
    ...roster.map((r) => r.maxScore || 0)
  );
  const binDefs = computeHistogramDefinitions(maxScoreScale);
  const histogramBins: ScoreHistogramBin[] = binDefs.map((def) => {
    const bin: ScoreHistogramBin = {
      binId: def.binId,
      label: def.label,
      minScore: def.minScore,
      maxScore: def.maxScore,
      totalCount: 0,
    };
    classroomNames.forEach((clsName) => {
      bin[clsName] = 0;
    });
    return bin;
  });

  for (const stu of roster) {
    const label = findScoreHistogramBinLabel(stu.score, maxScoreScale);
    const bin = histogramBins.find((b) => b.label === label);
    if (bin) {
      bin.totalCount += 1;
      const prev =
        typeof bin[stu.classroom] === 'number' ? (bin[stu.classroom] as number) : 0;
      bin[stu.classroom] = prev + 1;
    }
  }

  const classroomAvgChartData: ClassroomAverageChartRow[] = classrooms.map((c) => ({
    classroom: c.classroom,
    avgScore: c.avgScore,
    avgNet: c.avgNet,
    avgSuccessPct: c.avgSuccessPct,
    studentCount: c.studentCount,
    highestScore: c.highestScore,
  }));

  const institutionAvgScore = round1(
    roster.reduce((acc, s) => acc + s.score, 0) / roster.length
  );
  const institutionAvgNet = round2(
    roster.reduce((acc, s) => acc + s.net, 0) / roster.length
  );
  const institutionAvgCorrect = round2(
    roster.reduce((acc, s) => acc + s.correct, 0) / roster.length
  );
  const institutionAvgWrong = round2(
    roster.reduce((acc, s) => acc + s.wrong, 0) / roster.length
  );
  const institutionAvgSuccessPct = Math.round(
    roster.reduce((acc, s) => acc + s.successPct, 0) / roster.length
  );
  const institutionSubjectAverages = computeSubjectAveragesForGroup(
    roster,
    subjectColumns
  );

  return {
    roster,
    classrooms,
    classroomNames,
    subjectColumns,
    institutionSubjectAverages,
    histogramBins,
    classroomAvgChartData,
    maxScoreScale,
    totalStudents: roster.length,
    totalClassrooms: classrooms.length,
    institutionAvgScore,
    institutionAvgNet,
    institutionAvgCorrect,
    institutionAvgWrong,
    institutionAvgSuccessPct,
    topStudent: roster[0] || null,
    topClassroom: classrooms[0] || null,
  };
}
