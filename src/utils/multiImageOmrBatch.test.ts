import assert from 'node:assert/strict';
import test from 'node:test';
import { getGradeProfile } from '../data/curriculum';
import { buildAutoExamQuestions } from './examAnalysis';
import {
  evaluateMultiImageOmrBatch,
  parseFileNameStudentHint,
} from './multiImageOmrBatch';

test('parseFileNameStudentHint extracts student metadata from filename or matches registered student', () => {
  const hint = parseFileNameStudentHint(
    '8A_20268001_Zeynep_Kaya_B.jpg',
    [
      {
        id: 's1',
        fullName: 'Zeynep Kaya',
        studentNumber8: '20268001',
        institutionId: 'inst-1',
        institutionCode8: '12345678',
        institutionName: 'Doğruluk Akademi',
        classroom: '8-A',
        gradeId: '8',
        createdAt: '2026-11-01',
      },
    ],
    '8-B',
    1
  );

  assert.equal(hint.studentName, 'Zeynep Kaya');
  assert.equal(hint.studentNumber8, '20268001');
  assert.equal(hint.classroom, '8-A');

  const fallback = parseFileNameStudentHint('IMG_20261130_004.jpg', [], '7-C', 3);
  assert.equal(fallback.studentName, 'Öğrenci 3');
  assert.equal(fallback.classroom, '7-C');
});

test('evaluateMultiImageOmrBatch scores non-QR sheets and ranks by academy and classroom', () => {
  const gradeProfile = getGradeProfile('5');
  const questions = buildAutoExamQuestions('5', 'dengeli', 20);
  const keyA = questions.map((q) => q.correctOption).join('');

  // Student 1: 20/20 (Class 5-A)
  const ansTop = keyA;
  // Student 2: 16/20 (Class 5-B)
  const ansMid = keyA.slice(0, 16) + '----';
  // Student 3: 12/20 (Class 5-A)
  const ansLow = keyA.slice(0, 12) + '--------';

  const result = evaluateMultiImageOmrBatch({
    items: [
      {
        id: 'i-low',
        fileName: 'sayfa1.jpg',
        status: 'ready',
        studentName: 'Ali Yılmaz',
        studentNumber8: '20265001',
        classroom: '5-A',
        bookletCode: 'A',
        rawAnswers: ansLow,
      },
      {
        id: 'i-top',
        fileName: 'sayfa2.jpg',
        status: 'ready',
        studentName: 'Elif Demir',
        studentNumber8: '20265002',
        classroom: '5-A',
        bookletCode: 'A',
        rawAnswers: ansTop,
      },
      {
        id: 'i-mid',
        fileName: 'sayfa3.jpg',
        status: 'ready',
        studentName: 'Kerem Kaya',
        studentNumber8: '20265003',
        classroom: '5-B',
        bookletCode: 'A',
        rawAnswers: ansMid,
      },
    ],
    gradeProfile,
    questions,
    answerKeysByBooklet: { A: keyA },
    fallbackAnswerKey: keyA,
    penaltyDivisor: 3,
    examTitle: 'Hız Yayınları Kurumsal Deneme',
    examDate: '30.11.2026',
    publisherName: 'Hız Yayınları',
    institutionId: 'inst-1',
  });

  assert.equal(result.entries.length, 3);
  assert.equal(result.entries[0].studentName, 'Elif Demir');
  assert.equal(result.entries[0].analysis.academyRank, 1);
  assert.equal(result.entries[0].analysis.academySize, 3);
  assert.equal(result.entries[0].analysis.classRank, 1);
  assert.equal(result.entries[0].analysis.classSize, 2);

  assert.equal(result.entries[1].studentName, 'Kerem Kaya');
  assert.equal(result.entries[1].analysis.academyRank, 2);
  assert.equal(result.entries[1].analysis.classRank, 1);
  assert.equal(result.entries[1].analysis.classSize, 1);

  assert.equal(result.entries[2].studentName, 'Ali Yılmaz');
  assert.equal(result.entries[2].analysis.academyRank, 3);
  assert.equal(result.entries[2].analysis.classRank, 2);
  assert.equal(result.entries[2].analysis.classSize, 2);
  assert.ok((result.entries[0].analysis.academyAvgScore ?? 0) > 0);
  assert.ok((result.entries[0].analysis.classAvgScore ?? 0) > 0);
});
