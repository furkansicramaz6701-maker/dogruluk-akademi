import {
  GradeLevelId,
  PrizeExamDefinition,
  ScheduledExamCategory,
  ScheduledExamPlan,
} from '../types/academy';
import { formatIsoDateToTurkish, formatLocalIsoDate, parsePrizeExamCalendarUtcMs } from './prizeExamCountdown';

export const CANONICAL_GRADE_ORDER: GradeLevelId[] = [
  '3',
  '4',
  '5',
  '6',
  '7',
  '8',
  '9',
  '10',
  '11',
  '12',
  'TYT',
  'AYT-SAY',
  'AYT-EA',
  'AYT-SOZ',
];

export const DEFAULT_MULTI_GRADES_3_TO_8: GradeLevelId[] = ['3', '4', '5', '6', '7', '8'];

export const SCHEDULED_EXAM_CATEGORY_LABELS: Record<ScheduledExamCategory, string> = {
  odullu: 'Ödüllü Deneme',
  kurum: 'Kurum Denemesi',
  tg: 'TG (Türkiye Geneli)',
  haftalik: 'Haftalık Deneme',
};

const TURKISH_MONTHS = [
  'Ocak',
  'Şubat',
  'Mart',
  'Nisan',
  'Mayıs',
  'Haziran',
  'Temmuz',
  'Ağustos',
  'Eylül',
  'Ekim',
  'Kasım',
  'Aralık',
];

const TURKISH_WEEKDAYS = [
  'Pazar',
  'Pazartesi',
  'Salı',
  'Çarşamba',
  'Perşembe',
  'Cuma',
  'Cumartesi',
];

const MS_PER_DAY = 24 * 60 * 60 * 1000;

export function normalizeScheduledGrades(grades: GradeLevelId[]): GradeLevelId[] {
  const unique = new Set<GradeLevelId>(grades);
  return CANONICAL_GRADE_ORDER.filter((g) => unique.has(g));
}

export function toggleScheduledGrade(
  current: GradeLevelId[],
  target: GradeLevelId
): GradeLevelId[] {
  const set = new Set<GradeLevelId>(current);
  if (set.has(target)) {
    set.delete(target);
  } else {
    set.add(target);
  }
  return CANONICAL_GRADE_ORDER.filter((g) => set.has(g));
}

export function formatScheduledGradesLabel(grades: GradeLevelId[]): string {
  const ordered = normalizeScheduledGrades(grades);
  if (ordered.length === 0) return 'Sınıf Seçilmedi';
  if (
    ordered.length === 6 &&
    DEFAULT_MULTI_GRADES_3_TO_8.every((g) => ordered.includes(g))
  ) {
    return '3–8. Sınıflar (3, 4, 5, 6, 7, 8)';
  }
  if (ordered.every((g) => /^\d+$/.test(g))) {
    return `${ordered.join(', ')}. Sınıflar`;
  }
  return ordered.map((g) => (/^\d+$/.test(g) ? `${g}. Sınıf` : g)).join(', ');
}

export function formatTurkishDateWithWeekday(isoDate: string): string {
  const match = (isoDate || '').trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return isoDate || '-';
  const year = Number(match[1]);
  const monthIdx = Number(match[2]) - 1;
  const day = Number(match[3]);
  const d = new Date(Date.UTC(year, monthIdx, day));
  if (
    d.getUTCFullYear() !== year ||
    d.getUTCMonth() !== monthIdx ||
    d.getUTCDate() !== day
  ) {
    return isoDate;
  }
  const monthName = TURKISH_MONTHS[monthIdx] ?? '';
  const weekday = TURKISH_WEEKDAYS[d.getUTCDay()] ?? '';
  return `${day} ${monthName} ${weekday}`;
}

export function extractMonthKey(isoDate: string): string {
  const match = (isoDate || '').trim().match(/^(\d{4})-(\d{2})/);
  return match ? `${match[1]}-${match[2]}` : '';
}

export function formatMonthYearLabel(monthKey: string): string {
  const match = (monthKey || '').trim().match(/^(\d{4})-(\d{2})$/);
  if (!match) return monthKey;
  const monthIdx = Number(match[2]) - 1;
  return `${TURKISH_MONTHS[monthIdx] ?? match[2]} ${match[1]}`;
}

export function computeDaysUntilIsoDate(
  isoDate: string,
  referenceNowMs: number = Date.now()
): number {
  const targetUtcMs = parsePrizeExamCalendarUtcMs(isoDate);
  if (targetUtcMs === null) return 0;
  const ref = new Date(referenceNowMs);
  const refUtcMs = Date.UTC(ref.getFullYear(), ref.getMonth(), ref.getDate());
  return Math.round((targetUtcMs - refUtcMs) / MS_PER_DAY);
}

export function getQuickScheduledDatePresets(
  referenceNowMs: number = Date.now()
): Array<{ id: string; label: string; isoDate: string }> {
  const ref = new Date(referenceNowMs);
  const y = ref.getFullYear();
  const m = ref.getMonth(); // 0-11
  const d = ref.getDate();

  const formatUtcIso = (utcDate: Date): string => {
    const yy = utcDate.getUTCFullYear();
    const mm = String(utcDate.getUTCMonth() + 1).padStart(2, '0');
    const dd = String(utcDate.getUTCDate()).padStart(2, '0');
    return `${yy}-${mm}-${dd}`;
  };

  // Next December 5 (on or after today)
  const dec5Year = m === 11 && d > 5 ? y + 1 : y;
  const dec5Iso = `${dec5Year}-12-05`;

  // Upcoming Saturday (today if Saturday, else days until Saturday)
  const dayOfWeek = ref.getDay();
  const daysToSat = (6 - dayOfWeek + 7) % 7;
  const thisSat = new Date(Date.UTC(y, m, d + daysToSat));
  const nextSat = new Date(Date.UTC(y, m, d + daysToSat + 7));

  // January first & third Saturdays (next January if currently beyond Jan)
  const janYear = m === 0 && d <= 20 ? y : y + 1;
  const jan1 = new Date(Date.UTC(janYear, 0, 1));
  const jan1Offset = (6 - jan1.getUTCDay() + 7) % 7;
  const janFirstSat = new Date(Date.UTC(janYear, 0, 1 + jan1Offset));
  const janThirdSat = new Date(Date.UTC(janYear, 0, 1 + jan1Offset + 14));

  return [
    {
      id: 'dec-5',
      label: formatTurkishDateWithWeekday(dec5Iso),
      isoDate: dec5Iso,
    },
    {
      id: 'this-sat',
      label: `Bu Hafta (${formatTurkishDateWithWeekday(formatUtcIso(thisSat))})`,
      isoDate: formatUtcIso(thisSat),
    },
    {
      id: 'next-sat',
      label: `Gelecek Hafta (${formatTurkishDateWithWeekday(formatUtcIso(nextSat))})`,
      isoDate: formatUtcIso(nextSat),
    },
    {
      id: 'jan-1',
      label: `Ocak Planı (${formatTurkishDateWithWeekday(formatUtcIso(janFirstSat))})`,
      isoDate: formatUtcIso(janFirstSat),
    },
    {
      id: 'jan-3',
      label: `Ocak 2. Sınav (${formatTurkishDateWithWeekday(formatUtcIso(janThirdSat))})`,
      isoDate: formatUtcIso(janThirdSat),
    },
  ];
}

export function buildScheduledCategoryCounts(
  items: ScheduledExamPlan[]
): Record<'all' | ScheduledExamCategory, number> {
  const counts: Record<'all' | ScheduledExamCategory, number> = {
    all: items.length,
    odullu: 0,
    kurum: 0,
    tg: 0,
    haftalik: 0,
  };
  for (const item of items) {
    counts[item.category] = (counts[item.category] ?? 0) + 1;
  }
  return counts;
}

export function extractScheduledMonths(
  items: ScheduledExamPlan[]
): Array<{ monthKey: string; label: string; count: number }> {
  const map = new Map<string, number>();
  for (const item of items) {
    const key = extractMonthKey(item.examDate);
    if (!key) continue;
    map.set(key, (map.get(key) ?? 0) + 1);
  }
  return Array.from(map.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([monthKey, count]) => ({
      monthKey,
      label: formatMonthYearLabel(monthKey),
      count,
    }));
}

export function filterAndSortScheduledExams(
  items: ScheduledExamPlan[],
  options: {
    categoryFilter?: 'all' | ScheduledExamCategory;
    monthFilter?: 'all' | string;
    gradeFilter?: 'all' | GradeLevelId;
    referenceNowMs?: number;
  } = {}
): ScheduledExamPlan[] {
  const {
    categoryFilter = 'all',
    monthFilter = 'all',
    gradeFilter = 'all',
    referenceNowMs = Date.now(),
  } = options;

  const filtered = items.filter((item) => {
    if (categoryFilter !== 'all' && item.category !== categoryFilter) return false;
    if (monthFilter !== 'all' && extractMonthKey(item.examDate) !== monthFilter) return false;
    if (gradeFilter !== 'all' && !item.grades.includes(gradeFilter)) return false;
    return true;
  });

  return [...filtered].sort((a, b) => {
    const da = computeDaysUntilIsoDate(a.examDate, referenceNowMs);
    const db = computeDaysUntilIsoDate(b.examDate, referenceNowMs);
    const aUpcoming = da >= 0;
    const bUpcoming = db >= 0;
    if (aUpcoming && !bUpcoming) return -1;
    if (!aUpcoming && bUpcoming) return 1;
    if (aUpcoming && bUpcoming) {
      if (da !== db) return da - db;
    } else {
      if (da !== db) return db - da;
    }
    return (Date.parse(b.createdAt || '') || 0) - (Date.parse(a.createdAt || '') || 0);
  });
}

export function convertScheduledPlanToPrizeExam(
  plan: ScheduledExamPlan
): PrizeExamDefinition {
  const grades = normalizeScheduledGrades(plan.grades);
  return {
    id: plan.linkedPrizeExamId || `prize-${plan.id}`,
    institutionId: plan.institutionId,
    title: plan.title,
    prizeDescription: plan.prizeDescription?.trim() || 'Derece Başarı Ödülü',
    period: plan.category === 'haftalik' ? 'weekly' : 'monthly',
    gradeId: grades.length === 1 ? grades[0] : 'all',
    gradeIds: grades.length > 0 ? grades : undefined,
    sourceMode: plan.sourceMode,
    publisherName:
      plan.sourceMode === 'farkli-yayin'
        ? plan.publisherName?.trim() || undefined
        : undefined,
    examDate: formatIsoDateToTurkish(plan.examDate || formatLocalIsoDate()),
    createdAt: plan.createdAt,
  };
}
