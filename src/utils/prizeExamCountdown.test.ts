import test from 'node:test';
import assert from 'node:assert/strict';
import { PrizeExamDefinition } from '../types/academy';
import {
  computeCountdownToNextPrizeExam,
  formatIsoDateToTurkish,
  parsePrizeExamCalendarUtcMs,
} from './prizeExamCountdown';

function makePrizeExam(overrides: Partial<PrizeExamDefinition> = {}): PrizeExamDefinition {
  return {
    id: 'prize-1',
    institutionId: 'inst-1',
    title: 'Özdebir Türkiye Geneli Ödüllü Deneme',
    prizeDescription: '1.ye Tablet & Başarı Belgesi',
    period: 'weekly',
    gradeId: 'all',
    gradeIds: ['3', '4', '5', '6', '7', '8'],
    sourceMode: 'farkli-yayin',
    publisherName: 'Özdebir',
    examDate: '02.12.2026',
    createdAt: '2026-11-27T08:00:00.000Z',
    ...overrides,
  };
}

test('returns empty summary when active institution has no prize exams', () => {
  const ref = new Date(2026, 10, 27, 10, 0, 0).getTime();
  const result = computeCountdownToNextPrizeExam([], ref);

  assert.equal(result.status, 'empty');
  assert.equal(result.nextExam, null);
  assert.equal(result.upcomingCount, 0);
  assert.equal(result.totalCount, 0);
});

test('computes exact remaining days for Turkish dd.mm.yyyy and ISO dates', () => {
  const ref = new Date(2026, 10, 27, 22, 30, 0).getTime(); // 27.11.2026 late night
  const examTr = makePrizeExam({ id: 'p-tr', examDate: '02.12.2026' }); // +5 days
  const examIso = makePrizeExam({ id: 'p-iso', examDate: '2026-12-07' }); // +10 days

  const summary = computeCountdownToNextPrizeExam([examIso, examTr], ref);
  assert.equal(summary.status, 'upcoming');
  assert.equal(summary.nextExam?.exam.id, 'p-tr');
  assert.equal(summary.nextExam?.daysRemaining, 5);
  assert.equal(summary.nextExam?.formattedDate, '02.12.2026');
  assert.equal(summary.nextExam?.targetGradesLabel, '3, 4, 5, 6, 7, 8. Sınıflar');
  assert.equal(summary.nextExam?.sourceLabel, 'Farklı Yayın · Özdebir');
  assert.equal(summary.upcomingCount, 2);
  assert.equal(summary.otherUpcomingExams.length, 1);
  assert.equal(summary.otherUpcomingExams[0].daysRemaining, 10);
});

test('ignores past exams when an upcoming or today exam exists', () => {
  const ref = new Date(2026, 10, 27, 9, 0, 0).getTime(); // 27.11.2026
  const pastExam = makePrizeExam({
    id: 'p-past',
    title: 'Geçmiş Deneme',
    examDate: '20.11.2026',
  });
  const todayExam = makePrizeExam({
    id: 'p-today',
    title: 'Bugünkü Ödüllü Deneme',
    examDate: '27.11.2026',
    sourceMode: 'kurum',
    publisherName: undefined,
  });
  const futureExam = makePrizeExam({
    id: 'p-future',
    title: 'Gelecek Deneme',
    examDate: '30.11.2026',
  });

  const summary = computeCountdownToNextPrizeExam([pastExam, futureExam, todayExam], ref);
  assert.equal(summary.status, 'today');
  assert.equal(summary.nextExam?.exam.id, 'p-today');
  assert.equal(summary.nextExam?.daysRemaining, 0);
  assert.equal(summary.nextExam?.sourceLabel, 'Kurum Denemesi');
  assert.equal(summary.upcomingCount, 2);
  assert.equal(summary.totalCount, 3);
  assert.equal(summary.otherUpcomingExams[0].exam.id, 'p-future');
});

test('falls back cleanly to most recent past exam when all prize exams are in the past', () => {
  const ref = new Date(2026, 10, 27, 12, 0, 0).getTime();
  const older = makePrizeExam({ id: 'p-older', examDate: '10.11.2026' });
  const recent = makePrizeExam({ id: 'p-recent', examDate: '24.11.2026' });

  const summary = computeCountdownToNextPrizeExam([older, recent], ref);
  assert.equal(summary.status, 'past');
  assert.equal(summary.nextExam?.exam.id, 'p-recent');
  assert.equal(summary.nextExam?.daysRemaining, -3);
  assert.equal(summary.upcomingCount, 0);
});

test('validates calendar dates and converts ISO dates to Turkish format', () => {
  assert.equal(parsePrizeExamCalendarUtcMs('31.02.2026'), null);
  assert.equal(formatIsoDateToTurkish('2026-12-05'), '05.12.2026');
  assert.notEqual(parsePrizeExamCalendarUtcMs('5.12.2026'), null);
});
