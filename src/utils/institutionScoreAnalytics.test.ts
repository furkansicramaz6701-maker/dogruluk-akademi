import test from 'node:test';
import assert from 'node:assert/strict';
import { getGradeProfile } from '../data/curriculum';
import { PersistedExamRecord, WeeklyStudentScore } from '../types/academy';
import {
  buildInstitutionScoreAnalytics,
  findScoreHistogramBinLabel,
} from './institutionScoreAnalytics';

function makeRecord(
  overrides: Partial<PersistedExamRecord> & {
    id: string;
    studentName: string;
    studentNumber8: string;
    classroom: string;
    estimatedScore: number;
    totalNet: number;
  }
): PersistedExamRecord {
  return {
    institutionId: 'inst-1',
    studentId: overrides.id,
    gradeId: '8',
    examTitle: 'LGS Deneme 4',
    examDate: '30.11.2026',
    createdAt: '2026-11-30T10:00:00Z',
    totalQuestions: 90,
    totalCorrect: Math.round(overrides.totalNet),
    totalWrong: 3,
    totalBlank: 2,
    maxScore: 500,
    ...overrides,
  };
}

test('buildInstitutionScoreAnalytics ranks classes by average, extracts automatic Top-3 per class, computes subject averages, and builds comparative histogram bins', () => {
  const grade8 = getGradeProfile('8');
  const records: PersistedExamRecord[] = [
    makeRecord({ id: 'r1', studentName: 'Zeynep Kaya', studentNumber8: '20260001', classroom: '8-A', estimatedScore: 478.5, totalNet: 82.0 }),
    makeRecord({ id: 'r2', studentName: 'Ahmet Demir', studentNumber8: '20260002', classroom: '8-A', estimatedScore: 432.0, totalNet: 74.0 }),
    makeRecord({ id: 'r3', studentName: 'Mert Arslan', studentNumber8: '20260003', classroom: '8-A', estimatedScore: 391.0, totalNet: 66.0 }),
    makeRecord({ id: 'r4', studentName: 'Selin Yilmaz', studentNumber8: '20260004', classroom: '8-A', estimatedScore: 340.0, totalNet: 55.0 }),
    makeRecord({ id: 'r5', studentName: 'Elif Sahin', studentNumber8: '20260005', classroom: '8-B', estimatedScore: 465.0, totalNet: 79.0 }),
    makeRecord({ id: 'r6', studentName: 'Can Kaya', studentNumber8: '20260006', classroom: '8-B', estimatedScore: 465.0, totalNet: 80.5 }),
    makeRecord({ id: 'r7', studentName: 'Deniz Ak', studentNumber8: '20260007', classroom: '8-B', estimatedScore: 280.0, totalNet: 42.0 }),
  ];

  const summary = buildInstitutionScoreAnalytics({
    examHistory: records,
    gradeProfile: grade8,
  });

  assert.equal(summary.totalStudents, 7);
  assert.equal(summary.totalClassrooms, 2);
  assert.equal(summary.topStudent?.studentName, 'Zeynep Kaya');
  assert.equal(summary.topStudent?.academyRank, 1);

  assert.equal(summary.topClassroom?.classroom, '8-A');
  assert.equal(summary.classrooms[0].classRankByAvg, 1);
  assert.equal(summary.classrooms[0].avgScore, 410.4);
  assert.equal(summary.classrooms[0].top3Students.length, 3);
  assert.deepEqual(
    summary.classrooms[0].top3Students.map((s) => s.studentName),
    ['Zeynep Kaya', 'Ahmet Demir', 'Mert Arslan']
  );

  // Tie-breaker in 8-B: both 465.0, Can Kaya has 80.5 net > Elif Sahin 79.0 net
  assert.equal(summary.classrooms[1].classroom, '8-B');
  assert.equal(summary.classrooms[1].top3Students[0].studentName, 'Can Kaya');
  assert.equal(summary.classrooms[1].top3Students[1].studentName, 'Elif Sahin');
  assert.equal(summary.classrooms[1].top3Students[2].studentName, 'Deniz Ak');

  // Subject breakdown & institution subject averages populated
  assert.ok(summary.subjectColumns.length > 0);
  assert.equal(summary.institutionSubjectAverages.length, summary.subjectColumns.length);
  assert.equal(summary.classrooms[0].subjectAverages.length, summary.subjectColumns.length);

  // Histogram bins check: 450-500 has Zeynep (8-A), Can (8-B), Elif (8-B) -> total 3
  const bin450 = summary.histogramBins.find((b) => b.label === '450–500');
  assert.ok(bin450);
  assert.equal(bin450.totalCount, 3);
  assert.equal(bin450['8-A'], 1);
  assert.equal(bin450['8-B'], 2);

  // 250-324 has Deniz (280.0 in 8-B)
  const bin250 = summary.histogramBins.find((b) => b.label === '250–324');
  assert.ok(bin250);
  assert.equal(bin250['8-B'], 1);
  assert.equal(bin250['8-A'], 0);
});

test('buildInstitutionScoreAnalytics uses 100-point scale bins and weekly fallback cleanly', () => {
  const grade4 = getGradeProfile('4');
  const weekly: WeeklyStudentScore[] = [
    {
      studentId: 'w1',
      studentName: 'Ada Yilmaz',
      studentNumber8: '20264001',
      classroom: '4-A',
      kts1Correct: 15,
      kts1Wrong: 2,
      kts1Blank: 3,
      kts2Correct: 18,
      kts2Wrong: 0,
      kts2Blank: 2,
    },
    {
      studentId: 'w2',
      studentName: 'Ege Tan',
      studentNumber8: '20264002',
      classroom: '4-B',
      kts1Correct: 10,
      kts1Wrong: 4,
      kts1Blank: 6,
      kts2Correct: 12,
      kts2Wrong: 3,
      kts2Blank: 5,
    },
  ];

  const summary = buildInstitutionScoreAnalytics({
    examHistory: [],
    weeklyEntries: weekly,
    weeklyQuestionCount: 20,
    gradeProfile: grade4,
  });

  assert.equal(summary.totalStudents, 2);
  assert.equal(summary.maxScoreScale, grade4.maxScore);
  const scale100Profile = { ...grade4, baseScore: 0, maxScore: 100 };
  const summary100 = buildInstitutionScoreAnalytics({
    examHistory: [],
    weeklyEntries: weekly,
    weeklyQuestionCount: 20,
    gradeProfile: scale100Profile,
  });
  assert.equal(summary100.maxScoreScale, 100);
  assert.equal(findScoreHistogramBinLabel(90, 100), '90–100');
  assert.equal(findScoreHistogramBinLabel(55, 100), '45–59');
  const bin90 = summary100.histogramBins.find((b) => b.label === '90–100');
  assert.ok(bin90);
  assert.equal(bin90['4-A'], 1);
});

test('buildInstitutionScoreAnalytics returns clean empty state when no exam or weekly data exists', () => {
  const grade5 = getGradeProfile('5');
  const summary = buildInstitutionScoreAnalytics({
    examHistory: [],
    weeklyEntries: [],
    gradeProfile: grade5,
  });

  assert.equal(summary.totalStudents, 0);
  assert.equal(summary.classrooms.length, 0);
  assert.equal(summary.histogramBins.length, 0);
  assert.equal(summary.topStudent, null);
});
