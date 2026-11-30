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
  assert.equal(result.classSize, 3);
  assert.equal(result.classRank, 2);
  assert.equal(result.academyAvgScore, 425);
  assert.equal(result.classAvgScore, 423.3);
  assert.ok(result.percentile >= 70);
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
});
