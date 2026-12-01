import assert from 'node:assert/strict';
import test from 'node:test';
import { PersistedExamRecord } from '../types/academy';
import { computeStudentCohortRanks } from './cohortRankings';

function makeRecord(overrides: Partial<PersistedExamRecord>): PersistedExamRecord {
  return {
    id: 'rec-1',
    institutionId: 'inst-1',
    studentId: 'stu-1',
    studentName: 'Öğrenci 1',
    studentNumber8: '20268001',
    classroom: '8-A',
    gradeId: '8',
    examTitle: 'Özdebir LGS Deneme 1',
    examDate: '30.11.2026',
    createdAt: '2026-11-30T10:00:00Z',
    totalQuestions: 90,
    totalCorrect: 70,
    totalWrong: 12,
    totalBlank: 8,
    totalNet: 66,
    estimatedScore: 410,
    maxScore: 500,
    ...overrides,
  };
}

test('computeStudentCohortRanks computes exact academy and classroom rank with real peer averages', () => {
  const peers: PersistedExamRecord[] = [
    makeRecord({
      id: 'r1',
      studentNumber8: '20268001',
      studentName: 'Zeynep Kaya',
      classroom: '8-A',
      totalNet: 80,
      estimatedScore: 455,
    }),
    makeRecord({
      id: 'r2',
      studentNumber8: '20268002',
      studentName: 'Emir Demir',
      classroom: '8-B',
      totalNet: 74,
      estimatedScore: 430,
    }),
    makeRecord({
      id: 'r3',
      studentNumber8: '20268003',
      studentName: 'Elif Şahin',
      classroom: '8-A',
      totalNet: 60,
      estimatedScore: 375,
    }),
  ];

  // Active student is 2nd in academy (440) and 2nd in 8-A (behind 455, ahead of 375)
  const result = computeStudentCohortRanks({
    studentKey: '20268009',
    studentScore: 440,
    studentNet: 76,
    classroom: '8-A',
    gradeId: '8',
    examTitle: 'Özdebir LGS Deneme 1',
    records: peers,
  });

  assert.equal(result.academySize, 4);
  assert.equal(result.academyRank, 2);
  assert.equal(result.gradeSize, 4);
  assert.equal(result.gradeRank, 2);
  assert.equal(result.gradePercentile, 50);
  assert.equal(result.classSize, 3);
  assert.equal(result.classRank, 2);
  assert.equal(result.academyAvgScore, 425);
  assert.equal(result.classAvgScore, 423.3);
  assert.equal(result.percentile, 50);
});

test('computeStudentCohortRanks places top performer at 1st in both academy and class', () => {
  const peers: PersistedExamRecord[] = [
    makeRecord({
      id: 'r1',
      studentNumber8: '20268001',
      classroom: '8-B',
      totalNet: 65,
      estimatedScore: 390,
    }),
  ];

  const top = computeStudentCohortRanks({
    studentKey: '20268009',
    studentScore: 470,
    studentNet: 83,
    classroom: '8-B',
    gradeId: '8',
    examTitle: 'Özdebir LGS Deneme 1',
    records: peers,
  });

  assert.equal(top.academySize, 2);
  assert.equal(top.academyRank, 1);
  assert.equal(top.classRank, 1);
  assert.equal(top.gradePercentile, 50);
});

test('computeStudentCohortRanks ranks Kurum Sırası across all grades while keeping Sınıf Sırası & Dilim grade-specific', () => {
  const mixedPeers: PersistedExamRecord[] = [
    makeRecord({
      id: 'g8-top',
      studentNumber8: '20268010',
      studentName: 'Selin Aksoy',
      classroom: '8-A',
      gradeId: '8',
      examTitle: 'Kurum Genel Deneme 1',
      estimatedScore: 485,
      totalNet: 86,
    }),
    makeRecord({
      id: 'g3-mid',
      studentNumber8: '20263011',
      studentName: 'Emirhan Duman',
      classroom: '3-A',
      gradeId: '3',
      examTitle: 'Kurum Genel Deneme 1',
      estimatedScore: 410,
      totalNet: 52,
    }),
    makeRecord({
      id: 'g3-low',
      studentNumber8: '20263012',
      studentName: 'Ece Yıldız',
      classroom: '3-B',
      gradeId: '3',
      examTitle: 'Kurum Genel Deneme 1',
      estimatedScore: 360,
      totalNet: 44,
    }),
  ];

  const g3Top = computeStudentCohortRanks({
    studentKey: '20263099',
    studentScore: 450,
    studentNet: 58,
    classroom: '3-A',
    gradeId: '3',
    examTitle: 'Kurum Genel Deneme 1',
    records: mixedPeers,
  });

  assert.equal(g3Top.academySize, 4);
  assert.equal(g3Top.academyRank, 2); // Behind only 8-A student (485) across all institution participants
  assert.equal(g3Top.gradeSize, 3); // Only 3rd graders
  assert.equal(g3Top.gradeRank, 1); // 1st among 3rd graders
  assert.equal(g3Top.classSize, 2); // 3-A has 2 students
  assert.equal(g3Top.classRank, 1);
  assert.equal(g3Top.gradePercentile, Number(((1 / 3) * 100).toFixed(1)));
});
