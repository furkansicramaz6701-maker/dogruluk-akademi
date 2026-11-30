import test from 'node:test';
import assert from 'node:assert/strict';
import { getGradeProfile } from '../data/curriculum';
import { evaluateOmrExam } from './examAnalysis';
import { PersistedExamRecord } from '../types/academy';
import {
  buildLast5ExamsChartData,
  buildWhatsAppParentVisualTemplate,
  renderUnicodeProgressBar,
} from './studentLast5History';

function makeRecord(overrides: Partial<PersistedExamRecord>): PersistedExamRecord {
  return {
    id: `rec-${Math.random()}`,
    institutionId: 'inst-1',
    studentId: 'stu-1',
    studentName: 'Elif Yılmaz',
    studentNumber8: '20260001',
    classroom: '8-A',
    gradeId: '8',
    examTitle: 'Deneme 1',
    examDate: '01.11.2026',
    createdAt: '2026-11-01T10:00:00.000Z',
    totalQuestions: 90,
    totalCorrect: 60,
    totalWrong: 12,
    totalBlank: 18,
    totalNet: 56,
    estimatedScore: 380,
    maxScore: 500,
    ...overrides,
  };
}

test('buildLast5ExamsChartData filters by student, sorts chronologically, and slices to last 5 exams', () => {
  const history: PersistedExamRecord[] = [
    makeRecord({ id: 'r1', examTitle: '1. Deneme', createdAt: '2026-10-01T08:00:00Z', totalNet: 42 }),
    makeRecord({ id: 'r2', examTitle: '2. Deneme', createdAt: '2026-10-08T08:00:00Z', totalNet: 46 }),
    makeRecord({ id: 'r-other', studentNumber8: '99999999', studentName: 'Başka Öğrenci', examTitle: 'Diğer', createdAt: '2026-10-10T08:00:00Z', totalNet: 88 }),
    makeRecord({ id: 'r3', examTitle: '3. Deneme', createdAt: '2026-10-15T08:00:00Z', totalNet: 50 }),
    makeRecord({ id: 'r4', examTitle: '4. Deneme', createdAt: '2026-10-22T08:00:00Z', totalNet: 53 }),
    makeRecord({ id: 'r5', examTitle: '5. Deneme', createdAt: '2026-10-29T08:00:00Z', totalNet: 57 }),
    makeRecord({ id: 'r6', examTitle: '6. Deneme', createdAt: '2026-11-05T08:00:00Z', totalNet: 61 }),
  ];

  const summary = buildLast5ExamsChartData(history, {
    studentNumber: '20260001',
    studentName: 'Elif Yılmaz',
  });

  assert.equal(summary.totalRecordedForStudent, 6);
  assert.equal(summary.points.length, 5);
  assert.deepEqual(
    summary.points.map((p) => p.examTitle),
    ['2. Deneme', '3. Deneme', '4. Deneme', '5. Deneme', '6. Deneme']
  );
  assert.equal(summary.latestNet, 61);
  assert.equal(summary.netDeltaFirstToLast, 15);
  assert.equal(summary.netDeltaPrevToLast, 4);
  assert.equal(summary.avg5Net, 53.4);
});

test('buildLast5ExamsChartData avoids duplicating the latest live evaluation if already in history', () => {
  const grade = getGradeProfile('5');
  const qs = grade.subjects.flatMap((s) =>
    Array.from({ length: s.questionCount }, (_, i) => ({
      id: `${s.id}-${i}`,
      number: i + 1,
      subject: s.name,
      topic: s.topics[0] || 'Genel',
      gainCode: '5.1',
      difficulty: 'Orta' as const,
      stem: 'Soru',
      options: { A: 'A', B: 'B', C: 'C', D: 'D' },
      correctOption: 'A',
      explanation: '',
      source: 'Müfredat Havuzu' as const,
    }))
  );
  const analysis = evaluateOmrExam({
    studentName: 'Elif Yılmaz',
    studentNumber: '20260001',
    classroom: '5-A',
    examTitle: 'Hız Kurumsal 5',
    gradeId: '5',
    penaltyDivisor: 3,
    studentAnswers: qs.map(() => 'A'),
    answerKey: qs.map(() => 'A'),
    questions: qs,
  });

  const summary = buildLast5ExamsChartData(
    [
      makeRecord({
        id: 'same',
        examTitle: 'Hız Kurumsal 5',
        totalNet: analysis.totalNet,
        createdAt: '2026-11-29T08:00:00Z',
      }),
    ],
    { studentNumber: '20260001', studentName: 'Elif Yılmaz' },
    {
      hasLiveAnalysis: true,
      analysis,
      examTitle: 'Hız Kurumsal 5',
      examDate: '29.11.2026',
    }
  );

  assert.equal(summary.points.length, 1);
});

test('buildWhatsAppParentVisualTemplate includes student nets, Unicode bars, and last-5 progression', () => {
  const grade = getGradeProfile('5');
  const qs = grade.subjects.flatMap((s) =>
    Array.from({ length: s.questionCount }, (_, i) => ({
      id: `${s.id}-${i}`,
      number: i + 1,
      subject: s.name,
      topic: s.topics[0] || 'Genel',
      gainCode: '5.1',
      difficulty: 'Orta' as const,
      stem: 'Soru',
      options: { A: 'A', B: 'B', C: 'C', D: 'D' },
      correctOption: 'A',
      explanation: '',
      source: 'Müfredat Havuzu' as const,
    }))
  );
  const analysis = evaluateOmrExam({
    studentName: 'Mert Arslan',
    studentNumber: '12345678',
    classroom: '5-B',
    examTitle: 'Sonbahar TG-3',
    gradeId: '5',
    penaltyDivisor: 3,
    studentAnswers: qs.map((_, i) => (i % 4 === 0 ? 'B' : 'A')),
    answerKey: qs.map(() => 'A'),
    questions: qs,
  });
  const last5 = buildLast5ExamsChartData(
    [
      makeRecord({ id: 'h1', studentNumber8: '12345678', examTitle: 'Deneme 1', totalNet: 30, createdAt: '2026-11-01T10:00:00Z' }),
      makeRecord({ id: 'h2', studentNumber8: '12345678', examTitle: 'Deneme 2', totalNet: 38, createdAt: '2026-11-15T10:00:00Z' }),
    ],
    { studentNumber: '12345678', studentName: 'Mert Arslan' }
  );

  const msg = buildWhatsAppParentVisualTemplate({
    academyName: 'Doğruluk Akademi',
    analysis,
    gradeProfile: grade,
    examDate: '29.11.2026',
    publisherName: 'Özdebir Yayınları',
    last5Summary: last5,
  });

  assert.ok(msg.includes('DOĞRULUK AKADEMİ'));
  assert.ok(msg.includes('Mert Arslan'));
  assert.ok(msg.includes('Özdebir Yayınları'));
  assert.ok(msg.includes('DERS BAZLI NET & BAŞARI GRAFİĞİ'));
  assert.ok(msg.includes('SON 2 DENEME NET DEĞİŞİMİ'));
  assert.ok(msg.includes('█'));
  assert.equal(renderUnicodeProgressBar(50, 10), '█████░░░░░');
});
