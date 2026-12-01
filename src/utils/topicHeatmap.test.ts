import test from 'node:test';
import assert from 'node:assert/strict';
import { TopicGapMetric } from '../types/academy';
import {
  buildTopicHeatmapDataset,
  resolveTopicHeatBand,
} from './topicHeatmap';

const SAMPLE_TOPICS: TopicGapMetric[] = [
  {
    subject: 'Matematik',
    topic: 'Üslü İfadeler',
    gainCode: 'M.8.1.2.1',
    total: 5,
    correct: 1,
    wrong: 3,
    blank: 1,
    masteryPct: 20,
    status: 'Kritik Eksik',
  },
  {
    subject: 'Matematik',
    topic: 'Kareköklü Sayılar',
    gainCode: 'M.8.1.3.2',
    total: 5,
    correct: 2,
    wrong: 2,
    blank: 1,
    masteryPct: 40,
    status: 'Kritik Eksik',
  },
  {
    subject: 'Fen Bilimleri',
    topic: 'Mevsimler ve İklim',
    gainCode: 'F.8.1.1.1',
    total: 4,
    correct: 2,
    wrong: 1,
    blank: 1,
    masteryPct: 50,
    status: 'Geliştirilmeli',
  },
  {
    subject: 'Türkçe',
    topic: 'Paragrafta Anlam',
    gainCode: 'T.8.3.14',
    total: 8,
    correct: 7,
    wrong: 1,
    blank: 0,
    masteryPct: 88,
    status: 'Tam Hakimiyet',
  },
  {
    subject: 'İnkılap Tarihi',
    topic: 'Bir Kahraman Doğuyor',
    gainCode: 'İTA.8.1.1',
    total: 4,
    correct: 3,
    wrong: 1,
    blank: 0,
    masteryPct: 75,
    status: 'Tam Hakimiyet',
  },
];

test('resolveTopicHeatBand classifies all 5 mastery tiers accurately', () => {
  assert.equal(resolveTopicHeatBand(0).id, 'critical-high');
  assert.equal(resolveTopicHeatBand(24).id, 'critical-high');
  assert.equal(resolveTopicHeatBand(25).id, 'critical');
  assert.equal(resolveTopicHeatBand(44).id, 'critical');
  assert.equal(resolveTopicHeatBand(45).id, 'developing');
  assert.equal(resolveTopicHeatBand(64).id, 'developing');
  assert.equal(resolveTopicHeatBand(65).id, 'solid');
  assert.equal(resolveTopicHeatBand(84).id, 'solid');
  assert.equal(resolveTopicHeatBand(85).id, 'mastered');
  assert.equal(resolveTopicHeatBand(100).id, 'mastered');
});

test('buildTopicHeatmapDataset ranks weakest subjects and topics first and computes missing totals', () => {
  const dataset = buildTopicHeatmapDataset({
    topicGaps: SAMPLE_TOPICS,
    sortMode: 'weakest-first',
  });

  assert.equal(dataset.summary.totalTopics, 5);
  assert.equal(dataset.summary.filteredTopics, 5);
  assert.equal(dataset.summary.criticalCount, 2);
  assert.equal(dataset.summary.developingCount, 1);
  assert.equal(dataset.summary.masteredCount, 2);
  // Missing questions = (3+1) + (2+1) + (1+1) + (1+0) + (1+0) = 11
  assert.equal(dataset.summary.totalMissingQuestions, 11);
  assert.equal(dataset.summary.avgMasteryPct, Math.round((20 + 40 + 50 + 88 + 75) / 5));

  // Weakest subject lane (Matematik avg 30%) should come first
  assert.equal(dataset.subjectLanes[0].subject, 'Matematik');
  assert.equal(dataset.subjectLanes[0].avgMasteryPct, 30);
  assert.equal(dataset.subjectLanes[0].totalMissing, 7);
  assert.equal(dataset.subjectLanes[0].cells[0].topic, 'Üslü İfadeler');
  assert.equal(dataset.subjectLanes[0].cells[0].missingCount, 4);
  assert.equal(dataset.subjectLanes[0].cells[0].gapPct, 80);

  // Ranked gap bars should put lowest mastery first
  assert.equal(dataset.rankedGapBars[0].topic, 'Üslü İfadeler');
  assert.equal(dataset.rankedGapBars[dataset.rankedGapBars.length - 1].topic, 'Paragrafta Anlam');
});

test('buildTopicHeatmapDataset supports strongest-first and subject-grouped sorting', () => {
  const strongest = buildTopicHeatmapDataset({
    topicGaps: SAMPLE_TOPICS,
    sortMode: 'strongest-first',
  });
  assert.equal(strongest.subjectLanes[0].subject, 'Türkçe');
  assert.equal(strongest.rankedGapBars[0].topic, 'Paragrafta Anlam');

  const grouped = buildTopicHeatmapDataset({
    topicGaps: SAMPLE_TOPICS,
    sortMode: 'subject-grouped',
  });
  const laneNames = grouped.subjectLanes.map((l) => l.subject);
  assert.deepEqual(
    laneNames,
    [...laneNames].sort((a, b) => a.localeCompare(b, 'tr'))
  );
});

test('buildTopicHeatmapDataset filters cleanly by subject and status without altering global summary counts', () => {
  const filtered = buildTopicHeatmapDataset({
    topicGaps: SAMPLE_TOPICS,
    subjectFilter: 'Matematik',
    statusFilter: 'Kritik Eksik',
  });

  assert.equal(filtered.summary.totalTopics, 5);
  assert.equal(filtered.summary.filteredTopics, 2);
  assert.equal(filtered.subjectLanes.length, 1);
  assert.equal(filtered.subjectLanes[0].subject, 'Matematik');
  assert.equal(filtered.rankedGapBars.length, 2);
});

test('buildTopicHeatmapDataset handles empty topicGaps gracefully', () => {
  const empty = buildTopicHeatmapDataset({ topicGaps: [] });

  assert.equal(empty.summary.totalTopics, 0);
  assert.equal(empty.summary.filteredTopics, 0);
  assert.equal(empty.summary.totalMissingQuestions, 0);
  assert.equal(empty.summary.avgMasteryPct, 0);
  assert.deepEqual(empty.subjectLanes, []);
  assert.deepEqual(empty.rankedGapBars, []);
});
