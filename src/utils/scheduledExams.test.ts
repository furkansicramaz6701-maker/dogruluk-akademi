import test from 'node:test';
import assert from 'node:assert/strict';
import { ScheduledExamPlan } from '../types/academy';
import {
  buildScheduledCategoryCounts,
  computeDaysUntilIsoDate,
  convertScheduledPlanToPrizeExam,
  DEFAULT_MULTI_GRADES_3_TO_8,
  extractScheduledMonths,
  filterAndSortScheduledExams,
  formatScheduledGradesLabel,
  formatTurkishDateWithWeekday,
  getQuickScheduledDatePresets,
  toggleScheduledGrade,
} from './scheduledExams';

const SAMPLE_PLANS: ScheduledExamPlan[] = [
  {
    id: 'p-dec-odullu',
    institutionId: 'inst-1',
    title: '5 Aralık Büyük Ödüllü Deneme',
    category: 'odullu',
    examDate: '2026-12-05',
    grades: ['3', '4', '5', '6', '7', '8'],
    sourceMode: 'farkli-yayin',
    publisherName: 'Özdebir',
    prizeDescription: 'Tablet & Başarı Bursları',
    createdAt: '2026-11-29T10:00:00Z',
  },
  {
    id: 'p-jan-kurum',
    institutionId: 'inst-1',
    title: 'Ocak Ayı Kurum Değerlendirme',
    category: 'kurum',
    examDate: '2027-01-16',
    grades: ['5', '6', '7', '8'],
    sourceMode: 'kurum',
    createdAt: '2026-11-29T11:00:00Z',
  },
  {
    id: 'p-jan-tg',
    institutionId: 'inst-1',
    title: 'Ocak Türkiye Geneli (TG-1)',
    category: 'tg',
    examDate: '2027-01-09',
    grades: ['8'],
    sourceMode: 'farkli-yayin',
    publisherName: 'Töder',
    createdAt: '2026-11-29T12:00:00Z',
  },
  {
    id: 'p-weekly',
    institutionId: 'inst-1',
    title: 'Haftalık KTS-3 Tarama',
    category: 'haftalik',
    examDate: '2026-12-02',
    grades: ['5', '7'],
    sourceMode: 'kurum',
    createdAt: '2026-11-29T13:00:00Z',
  },
];

test('formatTurkishDateWithWeekday formats December 5 and January dates accurately', () => {
  assert.equal(formatTurkishDateWithWeekday('2026-12-05'), '5 Aralık Cumartesi');
  assert.equal(formatTurkishDateWithWeekday('2027-01-09'), '9 Ocak Cumartesi');
});

test('toggleScheduledGrade maintains canonical order and formats 3-8 grade label', () => {
  let selected = toggleScheduledGrade([], '7');
  selected = toggleScheduledGrade(selected, '3');
  selected = toggleScheduledGrade(selected, '5');
  assert.deepEqual(selected, ['3', '5', '7']);
  assert.equal(formatScheduledGradesLabel(selected), '3, 5, 7. Sınıflar');
  assert.equal(
    formatScheduledGradesLabel(DEFAULT_MULTI_GRADES_3_TO_8),
    '3–8. Sınıflar (3, 4, 5, 6, 7, 8)'
  );
});

test('filterAndSortScheduledExams filters by category, month, and grade with chronological upcoming order', () => {
  const refNow = Date.parse('2026-11-29T12:00:00Z');
  assert.equal(computeDaysUntilIsoDate('2026-12-05', refNow), 6);

  const allSorted = filterAndSortScheduledExams(SAMPLE_PLANS, { referenceNowMs: refNow });
  assert.deepEqual(
    allSorted.map((p) => p.id),
    ['p-weekly', 'p-dec-odullu', 'p-jan-tg', 'p-jan-kurum']
  );

  const janOnly = filterAndSortScheduledExams(SAMPLE_PLANS, {
    monthFilter: '2027-01',
    referenceNowMs: refNow,
  });
  assert.deepEqual(janOnly.map((p) => p.id), ['p-jan-tg', 'p-jan-kurum']);

  const tgOnly = filterAndSortScheduledExams(SAMPLE_PLANS, {
    categoryFilter: 'tg',
    referenceNowMs: refNow,
  });
  assert.deepEqual(tgOnly.map((p) => p.id), ['p-jan-tg']);

  const grade3 = filterAndSortScheduledExams(SAMPLE_PLANS, {
    gradeFilter: '3',
    referenceNowMs: refNow,
  });
  assert.deepEqual(grade3.map((p) => p.id), ['p-dec-odullu']);
});

test('buildScheduledCategoryCounts, extractScheduledMonths, quick presets, and PrizeExam conversion work cleanly', () => {
  const counts = buildScheduledCategoryCounts(SAMPLE_PLANS);
  assert.deepEqual(counts, {
    all: 4,
    odullu: 1,
    kurum: 1,
    tg: 1,
    haftalik: 1,
  });

  const months = extractScheduledMonths(SAMPLE_PLANS);
  assert.deepEqual(months, [
    { monthKey: '2026-12', label: 'Aralık 2026', count: 2 },
    { monthKey: '2027-01', label: 'Ocak 2027', count: 2 },
  ]);

  const presets = getQuickScheduledDatePresets(Date.parse('2026-11-29T12:00:00Z'));
  assert.equal(presets[0].isoDate, '2026-12-05');
  assert.equal(presets[0].label, '5 Aralık Cumartesi');

  const prize = convertScheduledPlanToPrizeExam(SAMPLE_PLANS[0]);
  assert.equal(prize.examDate, '05.12.2026');
  assert.deepEqual(prize.gradeIds, ['3', '4', '5', '6', '7', '8']);
  assert.equal(prize.publisherName, 'Özdebir');
});
