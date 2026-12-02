import test from 'node:test';
import assert from 'node:assert/strict';
import { getGradeProfile } from '../data/curriculum';
import { buildAutoExamQuestions } from './examAnalysis';
import {
  buildOmrAnalysisDemoTimeline,
  buildResolvedBookletKeysMap,
  computeOmrDemoVideoFrame,
  getBookletPatternLabel,
} from './omrDemoVideo';

test('getBookletPatternLabel formats A, AB, and ABCD booklet modes cleanly', () => {
  assert.equal(getBookletPatternLabel('A'), 'Tek (A)');
  assert.equal(getBookletPatternLabel('AB'), 'A - B');
  assert.equal(getBookletPatternLabel('ABCD'), 'A - B - C - D');
});

test('buildResolvedBookletKeysMap returns all 4 booklet keys in both kurum and farkli-yayin modes', () => {
  const grade8 = getGradeProfile('8');
  const baseQ = buildAutoExamQuestions('8', 'dengeli');

  const kurumKeys = buildResolvedBookletKeysMap({
    examSourceMode: 'kurum',
    baseQuestions: baseQ,
    orderSeed: 0,
    optionCount: grade8.optionCount,
  });

  assert.equal(kurumKeys.A.length, baseQ.length);
  assert.equal(kurumKeys.B.length, baseQ.length);
  assert.equal(kurumKeys.C.length, baseQ.length);
  assert.equal(kurumKeys.D.length, baseQ.length);
  assert.notEqual(kurumKeys.A, kurumKeys.B);
  assert.notEqual(kurumKeys.C, kurumKeys.D);

  const extKeys = buildResolvedBookletKeysMap({
    examSourceMode: 'farkli-yayin',
    baseQuestions: baseQ,
    externalKeys: {
      A: 'ABCDABCDAB',
      B: 'DCBADCBADC',
      C: 'BCADBCADBC',
      D: 'CDABCDABCD',
    },
    optionCount: 4,
  });

  assert.equal(extKeys.A, 'ABCDABCDAB');
  assert.equal(extKeys.B, 'DCBADCBADC');
  assert.equal(extKeys.C, 'BCADBCADBC');
  assert.equal(extKeys.D, 'CDABCDABCD');
});

test('buildOmrAnalysisDemoTimeline uses fallback 20-question illustrative sample when inputs are empty', () => {
  const grade8 = getGradeProfile('8');
  const timeline = buildOmrAnalysisDemoTimeline({
    institutionName: 'Doğruluk Akademi',
    examTitle: 'LGS Deneme 1',
    bookletCode: 'C',
    bookletPattern: 'ABCD',
    gradeProfile: grade8,
    penaltyDivisor: 3,
  });

  assert.equal(timeline.isUsingLiveData, false);
  assert.equal(timeline.questions.length, 20);
  assert.equal(timeline.bookletCode, 'C');
  assert.equal(timeline.scenes.length, 4);
  assert.equal(timeline.finalSummary.correct, 14);
  assert.equal(timeline.finalSummary.wrong, 4);
  assert.equal(timeline.finalSummary.blank, 2);
  // 14 - 4/3 = 12.67
  assert.equal(timeline.finalSummary.net, 12.67);
});

test('buildOmrAnalysisDemoTimeline respects live studentAnswersRaw and answerKeyRaw', () => {
  const grade8 = getGradeProfile('8');
  const timeline = buildOmrAnalysisDemoTimeline({
    institutionName: 'Örnek Kolej',
    examTitle: 'KDS-1',
    studentName: 'Emirhan Duman',
    bookletCode: 'B',
    bookletPattern: 'AB',
    gradeProfile: grade8,
    penaltyDivisor: 4,
    answerKeyRaw: 'ABCDABCDAB',
    studentAnswersRaw: 'ABCDAB--BA',
  });

  assert.equal(timeline.isUsingLiveData, true);
  assert.equal(timeline.questions.length, 10);
  // Matches: 1..6 correct (6), 7..8 blank (2), 9..10 wrong (2) -> 6 - 2/4 = 5.5
  assert.equal(timeline.finalSummary.correct, 6);
  assert.equal(timeline.finalSummary.blank, 2);
  assert.equal(timeline.finalSummary.wrong, 2);
  assert.equal(timeline.finalSummary.net, 5.5);
});

test('computeOmrDemoVideoFrame progresses smoothly from scene 0 to final totals at progress 1', () => {
  const grade8 = getGradeProfile('8');
  const timeline = buildOmrAnalysisDemoTimeline({
    institutionName: 'Doğruluk Akademi',
    examTitle: 'Deneme',
    bookletCode: 'D',
    bookletPattern: 'ABCD',
    gradeProfile: grade8,
    penaltyDivisor: 3,
  });

  const frameStart = computeOmrDemoVideoFrame(timeline, 0.05);
  assert.equal(frameStart.sceneIndex, 0);
  assert.equal(frameStart.scannedCount, 0);
  assert.equal(frameStart.running.correct, 0);

  const frameMid = computeOmrDemoVideoFrame(timeline, 0.43);
  assert.equal(frameMid.sceneIndex, 1);
  assert.ok(frameMid.scannedCount > 0 && frameMid.scannedCount < timeline.questions.length);

  const frameCalc = computeOmrDemoVideoFrame(timeline, 0.72);
  assert.equal(frameCalc.sceneIndex, 2);
  assert.equal(frameCalc.scannedCount, timeline.questions.length);

  const frameEnd = computeOmrDemoVideoFrame(timeline, 1);
  assert.equal(frameEnd.sceneIndex, 3);
  assert.equal(frameEnd.scannedCount, timeline.questions.length);
  assert.equal(frameEnd.running.net, timeline.finalSummary.net);
  assert.equal(frameEnd.running.score, timeline.finalSummary.score);
});
