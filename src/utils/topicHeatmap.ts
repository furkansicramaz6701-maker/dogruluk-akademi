import { TopicGapMetric } from '../types/academy';

export type TopicHeatBandId =
  | 'critical-high'
  | 'critical'
  | 'developing'
  | 'solid'
  | 'mastered';

export type TopicHeatmapSortMode =
  | 'weakest-first'
  | 'subject-grouped'
  | 'strongest-first';

export type TopicHeatmapStatusFilter =
  | 'all'
  | 'Kritik Eksik'
  | 'Geliştirilmeli'
  | 'Tam Hakimiyet';

export interface TopicHeatBandMeta {
  id: TopicHeatBandId;
  label: string;
  shortLabel: string;
  rangeLabel: string;
  barHex: string;
  cellClass: string;
  accentTextClass: string;
  swatchClass: string;
}

export interface TopicHeatmapCell {
  id: string;
  subject: string;
  topic: string;
  gainCode: string;
  total: number;
  correct: number;
  wrong: number;
  blank: number;
  missingCount: number;
  masteryPct: number;
  gapPct: number;
  status: TopicGapMetric['status'];
  heatBand: TopicHeatBandMeta;
  raw: TopicGapMetric;
}

export interface TopicHeatmapSubjectLane {
  subject: string;
  topicCount: number;
  totalQuestions: number;
  totalCorrect: number;
  totalWrong: number;
  totalBlank: number;
  totalMissing: number;
  avgMasteryPct: number;
  criticalCount: number;
  cells: TopicHeatmapCell[];
}

export interface TopicHeatmapSummary {
  totalTopics: number;
  filteredTopics: number;
  criticalCount: number;
  developingCount: number;
  masteredCount: number;
  avgMasteryPct: number;
  totalMissingQuestions: number;
  weakestTopics: TopicHeatmapCell[];
}

export interface TopicHeatmapDataset {
  subjects: string[];
  summary: TopicHeatmapSummary;
  subjectLanes: TopicHeatmapSubjectLane[];
  rankedGapBars: TopicHeatmapCell[];
}

export const TOPIC_HEAT_BANDS: Record<TopicHeatBandId, TopicHeatBandMeta> = {
  'critical-high': {
    id: 'critical-high',
    label: 'Acil Tekrar',
    shortLabel: 'Acil',
    rangeLabel: '%0–24',
    barHex: '#dc2626',
    cellClass:
      'bg-rose-500/18 border-rose-500/45 text-rose-950 dark:bg-rose-500/20 dark:border-rose-400/45 dark:text-rose-100',
    accentTextClass: 'text-rose-700 dark:text-rose-300',
    swatchClass: 'bg-rose-600 dark:bg-rose-500',
  },
  critical: {
    id: 'critical',
    label: 'Kritik Eksik',
    shortLabel: 'Kritik',
    rangeLabel: '%25–44',
    barHex: '#ea580c',
    cellClass:
      'bg-orange-500/16 border-orange-500/40 text-orange-950 dark:bg-orange-500/18 dark:border-orange-400/40 dark:text-orange-100',
    accentTextClass: 'text-orange-700 dark:text-orange-300',
    swatchClass: 'bg-orange-500 dark:bg-orange-400',
  },
  developing: {
    id: 'developing',
    label: 'Geliştirilmeli',
    shortLabel: 'Gelişmeli',
    rangeLabel: '%45–64',
    barHex: '#d97706',
    cellClass:
      'bg-amber-500/14 border-amber-500/38 text-amber-950 dark:bg-amber-500/16 dark:border-amber-400/40 dark:text-amber-100',
    accentTextClass: 'text-amber-700 dark:text-amber-300',
    swatchClass: 'bg-amber-500 dark:bg-amber-400',
  },
  solid: {
    id: 'solid',
    label: 'İyi Düzey',
    shortLabel: 'İyi',
    rangeLabel: '%65–84',
    barHex: '#0d9488',
    cellClass:
      'bg-teal-500/14 border-teal-500/35 text-teal-950 dark:bg-teal-500/16 dark:border-teal-400/38 dark:text-teal-100',
    accentTextClass: 'text-teal-700 dark:text-teal-300',
    swatchClass: 'bg-teal-600 dark:bg-teal-400',
  },
  mastered: {
    id: 'mastered',
    label: 'Tam Hakimiyet',
    shortLabel: 'Hakim',
    rangeLabel: '%85–100',
    barHex: '#059669',
    cellClass:
      'bg-emerald-500/15 border-emerald-500/38 text-emerald-950 dark:bg-emerald-500/18 dark:border-emerald-400/40 dark:text-emerald-100',
    accentTextClass: 'text-emerald-700 dark:text-emerald-300',
    swatchClass: 'bg-emerald-600 dark:bg-emerald-400',
  },
};

export const ORDERED_TOPIC_HEAT_BANDS: TopicHeatBandMeta[] = [
  TOPIC_HEAT_BANDS['critical-high'],
  TOPIC_HEAT_BANDS.critical,
  TOPIC_HEAT_BANDS.developing,
  TOPIC_HEAT_BANDS.solid,
  TOPIC_HEAT_BANDS.mastered,
];

function clampPct(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(100, Math.round(value)));
}

export function resolveTopicHeatBand(masteryPct: number): TopicHeatBandMeta {
  const pct = clampPct(masteryPct);
  if (pct <= 24) return TOPIC_HEAT_BANDS['critical-high'];
  if (pct <= 44) return TOPIC_HEAT_BANDS.critical;
  if (pct <= 64) return TOPIC_HEAT_BANDS.developing;
  if (pct <= 84) return TOPIC_HEAT_BANDS.solid;
  return TOPIC_HEAT_BANDS.mastered;
}

function compareCells(
  a: TopicHeatmapCell,
  b: TopicHeatmapCell,
  sortMode: TopicHeatmapSortMode
): number {
  if (sortMode === 'strongest-first') {
    if (b.masteryPct !== a.masteryPct) return b.masteryPct - a.masteryPct;
    if (a.missingCount !== b.missingCount) return a.missingCount - b.missingCount;
    return a.topic.localeCompare(b.topic, 'tr');
  }

  if (sortMode === 'subject-grouped') {
    const subjCmp = a.subject.localeCompare(b.subject, 'tr');
    if (subjCmp !== 0) return subjCmp;
    if (a.masteryPct !== b.masteryPct) return a.masteryPct - b.masteryPct;
    return b.missingCount - a.missingCount;
  }

  // weakest-first default: lowest mastery first, then highest missing question count
  if (a.masteryPct !== b.masteryPct) return a.masteryPct - b.masteryPct;
  if (b.missingCount !== a.missingCount) return b.missingCount - a.missingCount;
  return a.topic.localeCompare(b.topic, 'tr');
}

export interface BuildTopicHeatmapInput {
  topicGaps: TopicGapMetric[];
  subjectFilter?: string;
  statusFilter?: TopicHeatmapStatusFilter;
  sortMode?: TopicHeatmapSortMode;
}

export function buildTopicHeatmapDataset({
  topicGaps,
  subjectFilter = 'Tümü',
  statusFilter = 'all',
  sortMode = 'weakest-first',
}: BuildTopicHeatmapInput): TopicHeatmapDataset {
  const safeGaps = Array.isArray(topicGaps) ? topicGaps : [];

  const allCells: TopicHeatmapCell[] = safeGaps.map((item, idx) => {
    const masteryPct = clampPct(item.masteryPct);
    const wrong = Math.max(0, Number(item.wrong) || 0);
    const blank = Math.max(0, Number(item.blank) || 0);
    const correct = Math.max(0, Number(item.correct) || 0);
    const total = Math.max(correct + wrong + blank, Number(item.total) || 0);
    const missingCount = wrong + blank;

    return {
      id: `${item.subject}::${item.topic}::${item.gainCode || idx}`,
      subject: item.subject,
      topic: item.topic,
      gainCode: item.gainCode,
      total,
      correct,
      wrong,
      blank,
      missingCount,
      masteryPct,
      gapPct: 100 - masteryPct,
      status: item.status,
      heatBand: resolveTopicHeatBand(masteryPct),
      raw: item,
    };
  });

  const subjects = Array.from(new Set(allCells.map((c) => c.subject)));

  const filteredCells = allCells.filter((cell) => {
    if (subjectFilter !== 'Tümü' && cell.subject !== subjectFilter) return false;
    if (statusFilter !== 'all' && cell.status !== statusFilter) return false;
    return true;
  });

  const laneMap = new Map<string, TopicHeatmapCell[]>();
  for (const cell of filteredCells) {
    const list = laneMap.get(cell.subject) ?? [];
    list.push(cell);
    laneMap.set(cell.subject, list);
  }

  const subjectLanes: TopicHeatmapSubjectLane[] = Array.from(laneMap.entries()).map(
    ([subject, cells]) => {
      const sortedCells = [...cells].sort((a, b) => compareCells(a, b, sortMode));
      const totalQuestions = sortedCells.reduce((sum, c) => sum + c.total, 0);
      const totalCorrect = sortedCells.reduce((sum, c) => sum + c.correct, 0);
      const totalWrong = sortedCells.reduce((sum, c) => sum + c.wrong, 0);
      const totalBlank = sortedCells.reduce((sum, c) => sum + c.blank, 0);
      const totalMissing = sortedCells.reduce((sum, c) => sum + c.missingCount, 0);
      const avgMasteryPct =
        sortedCells.length > 0
          ? Math.round(
              sortedCells.reduce((sum, c) => sum + c.masteryPct, 0) / sortedCells.length
            )
          : 0;
      const criticalCount = sortedCells.filter(
        (c) => c.status === 'Kritik Eksik'
      ).length;

      return {
        subject,
        topicCount: sortedCells.length,
        totalQuestions,
        totalCorrect,
        totalWrong,
        totalBlank,
        totalMissing,
        avgMasteryPct,
        criticalCount,
        cells: sortedCells,
      };
    }
  );

  subjectLanes.sort((a, b) => {
    if (sortMode === 'strongest-first') {
      if (b.avgMasteryPct !== a.avgMasteryPct) return b.avgMasteryPct - a.avgMasteryPct;
      return a.subject.localeCompare(b.subject, 'tr');
    }
    if (sortMode === 'subject-grouped') {
      return a.subject.localeCompare(b.subject, 'tr');
    }
    if (a.avgMasteryPct !== b.avgMasteryPct) return a.avgMasteryPct - b.avgMasteryPct;
    if (b.totalMissing !== a.totalMissing) return b.totalMissing - a.totalMissing;
    return a.subject.localeCompare(b.subject, 'tr');
  });

  const rankedGapBars = [...filteredCells].sort((a, b) => compareCells(a, b, sortMode));

  const weakestTopics = [...allCells]
    .sort((a, b) => compareCells(a, b, 'weakest-first'))
    .slice(0, 5);

  const criticalCount = allCells.filter((c) => c.status === 'Kritik Eksik').length;
  const developingCount = allCells.filter((c) => c.status === 'Geliştirilmeli').length;
  const masteredCount = allCells.filter((c) => c.status === 'Tam Hakimiyet').length;
  const avgMasteryPct =
    allCells.length > 0
      ? Math.round(allCells.reduce((sum, c) => sum + c.masteryPct, 0) / allCells.length)
      : 0;
  const totalMissingQuestions = allCells.reduce((sum, c) => sum + c.missingCount, 0);

  return {
    subjects,
    summary: {
      totalTopics: allCells.length,
      filteredTopics: filteredCells.length,
      criticalCount,
      developingCount,
      masteredCount,
      avgMasteryPct,
      totalMissingQuestions,
      weakestTopics,
    },
    subjectLanes,
    rankedGapBars,
  };
}
