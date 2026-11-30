import test from 'node:test';
import assert from 'node:assert/strict';
import { getGradeProfile } from '../data/curriculum';
import { DEFAULT_EXTERNAL_PUBLISHER_PRESETS } from './externalPublisherLibrary';
import {
  alignQuestionToOptionCountAndKey,
  buildAvailableMultiSources,
  buildBatchSourcesSummaryCsv,
  buildConsolidatedMultiPublisherBatch,
  resolveBatchBookletCodes,
  toggleMultiSourceId,
} from './multiPublisherBatch';

test('buildAvailableMultiSources lists all external publishers plus built-in exam sources', () => {
  const grade5 = getGradeProfile('5');
  const sources = buildAvailableMultiSources({
    publisherPresets: DEFAULT_EXTERNAL_PUBLISHER_PRESETS,
    gradeProfile: grade5,
  });

  assert.ok(sources.some((s) => s.kind === 'publisher-preset' && s.label.includes('Özdebir')));
  assert.ok(sources.some((s) => s.kind === 'publisher-preset' && s.label.includes('Hız')));
  assert.ok(sources.some((s) => s.kind === 'exam-source' && s.label.includes('Kurum Müfredat')));
  assert.ok(sources.some((s) => s.kind === 'exam-source' && s.label.includes('MEB')));
});

test('toggleMultiSourceId adds and removes selections cleanly', () => {
  const first = toggleMultiSourceId([], 'pub-ozdebir-5-cumartesi');
  assert.deepEqual(first, ['pub-ozdebir-5-cumartesi']);

  const second = toggleMultiSourceId(first, 'pub-hiz-lgs-8');
  assert.deepEqual(second, ['pub-ozdebir-5-cumartesi', 'pub-hiz-lgs-8']);

  const removed = toggleMultiSourceId(second, 'pub-ozdebir-5-cumartesi');
  assert.deepEqual(removed, ['pub-hiz-lgs-8']);
});

test('alignQuestionToOptionCountAndKey normalizes 4-vs-5 options and swaps answer text cleanly', () => {
  const q = {
    id: 'q1',
    number: 1,
    subject: 'Matematik',
    topic: 'Kesirler',
    gainCode: 'M.5.1',
    difficulty: 'Orta' as const,
    stem: '1/2 + 1/2 kaçtır?',
    options: { A: '1', B: '2', C: '3', D: '4' },
    correctOption: 'A',
    explanation: 'Toplam 1 eder.',
    source: 'Müfredat Havuzu' as const,
  };

  const aligned = alignQuestionToOptionCountAndKey(q, 5, 'E');
  assert.equal(aligned.correctOption, 'E');
  assert.equal(aligned.options.E, '1');
  assert.ok(aligned.options.A && aligned.options.A !== '1');
});

test('buildConsolidatedMultiPublisherBatch combines multiple publishers and exam sources with unique sequential numbering', () => {
  const grade5 = getGradeProfile('5');
  const allSources = buildAvailableMultiSources({
    publisherPresets: DEFAULT_EXTERNAL_PUBLISHER_PRESETS,
    gradeProfile: grade5,
  });

  const selected = allSources.filter((s) =>
    ['pub-ozdebir-5-cumartesi', 'pub-hiz-lgs-8', 'exam-source-kurum-havuzu'].includes(s.id)
  );

  const result = buildConsolidatedMultiPublisherBatch({
    selectedSources: selected,
    quotasById: {
      'pub-ozdebir-5-cumartesi': 12,
      'pub-hiz-lgs-8': 10,
      'exam-source-kurum-havuzu': 8,
    },
    targetGradeProfile: grade5,
    difficultyMix: 'dengeli',
    mergeOrder: 'by-source',
    seriesSeed: 2,
  });

  assert.equal(result.totalQuestions, 30);
  assert.equal(result.questions.length, 30);
  assert.equal(result.questions[0].number, 1);
  assert.equal(result.questions[29].number, 30);

  // Every question must respect target 4-option format
  for (const q of result.questions) {
    assert.deepEqual(Object.keys(q.options), ['A', 'B', 'C', 'D']);
    assert.ok(['A', 'B', 'C', 'D'].includes(q.correctOption));
  }

  assert.equal(result.sourceBreakdowns.length, 3);
  assert.equal(result.sourceBreakdowns[0].startNumber, 1);
  assert.equal(result.sourceBreakdowns[0].endNumber, 12);
  assert.equal(result.sourceBreakdowns[1].startNumber, 13);
  assert.equal(result.sourceBreakdowns[1].endNumber, 22);
  assert.equal(result.sourceBreakdowns[2].startNumber, 23);
  assert.equal(result.sourceBreakdowns[2].endNumber, 30);
  assert.equal(result.consolidatedAnswerKey.length, 30);
  assert.equal(result.bookletAnswerKeys.A.length, 30);
  assert.equal(result.bookletAnswerKeys.B.length, 30);
  assert.equal(result.bookletAnswerKeys.C.length, 30);
  assert.equal(result.bookletAnswerKeys.D.length, 30);
});

test('resolveBatchBookletCodes and buildBatchSourcesSummaryCsv produce valid batch outputs', () => {
  assert.deepEqual(resolveBatchBookletCodes('single', 'B'), ['B']);
  assert.deepEqual(resolveBatchBookletCodes('AB', 'A'), ['A', 'B']);
  assert.deepEqual(resolveBatchBookletCodes('ABCD', 'A'), ['A', 'B', 'C', 'D']);

  const grade5 = getGradeProfile('5');
  const sources = buildAvailableMultiSources({
    publisherPresets: DEFAULT_EXTERNAL_PUBLISHER_PRESETS,
    gradeProfile: grade5,
  }).slice(0, 2);

  const batch = buildConsolidatedMultiPublisherBatch({
    selectedSources: sources,
    quotasById: { [sources[0].id]: 5, [sources[1].id]: 5 },
    targetGradeProfile: grade5,
  });

  const csv = buildBatchSourcesSummaryCsv({
    consolidatedTitle: batch.consolidatedTitle,
    breakdowns: batch.sourceBreakdowns,
    questions: batch.questions,
    bookletCodes: ['A', 'B'],
    orderSeed: 1,
  });

  assert.match(csv, /Birlesik Deneme;/);
  assert.match(csv, /Özdebir Yayınları/);
  assert.match(csv, /Hız Yayınları/);
  assert.match(csv, /A Kitapcik;B Kitapcik/);
});
