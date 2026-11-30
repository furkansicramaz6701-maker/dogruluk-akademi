import { PrizeExamDefinition } from '../types/academy';
import { formatPrizeExamGradesLabel } from './institutionRankings';

export type PrizeExamCountdownStatus = 'empty' | 'upcoming' | 'today' | 'past';

export interface PrizeExamCountdownItem {
  exam: PrizeExamDefinition;
  daysRemaining: number;
  formattedDate: string;
  targetGradesLabel: string;
  sourceLabel: string;
  periodLabel: string;
}

export interface PrizeExamCountdownSummary {
  status: PrizeExamCountdownStatus;
  nextExam: PrizeExamCountdownItem | null;
  upcomingCount: number;
  totalCount: number;
  otherUpcomingExams: PrizeExamCountdownItem[];
}

const MS_PER_DAY = 24 * 60 * 60 * 1000;

function toValidatedCalendarUtcMs(year: number, month1Based: number, day: number): number | null {
  if (
    !Number.isInteger(year) ||
    !Number.isInteger(month1Based) ||
    !Number.isInteger(day) ||
    month1Based < 1 ||
    month1Based > 12 ||
    day < 1 ||
    day > 31
  ) {
    return null;
  }
  const utcMs = Date.UTC(year, month1Based - 1, day);
  const check = new Date(utcMs);
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month1Based - 1 ||
    check.getUTCDate() !== day
  ) {
    return null;
  }
  return utcMs;
}

export function formatLocalIsoDate(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function formatIsoDateToTurkish(isoDate: string): string {
  const match = (isoDate || '').trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return isoDate;
  return `${match[3]}.${match[2]}.${match[1]}`;
}

export function formatTurkishDateToIso(trDate: string): string {
  const match = (trDate || '').trim().match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})$/);
  if (!match) return formatLocalIsoDate();
  const dd = match[1].padStart(2, '0');
  const mm = match[2].padStart(2, '0');
  return `${match[3]}-${mm}-${dd}`;
}

export function parsePrizeExamCalendarUtcMs(
  examDate?: string,
  fallbackCreatedAt?: string
): number | null {
  const trimmed = (examDate || '').trim();

  // Turkish format: dd.mm.yyyy or d.m.yyyy
  const trMatch = trimmed.match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})$/);
  if (trMatch) {
    const parsed = toValidatedCalendarUtcMs(
      Number(trMatch[3]),
      Number(trMatch[2]),
      Number(trMatch[1])
    );
    if (parsed !== null) return parsed;
  }

  // ISO format: yyyy-mm-dd (optionally with time suffix)
  const isoMatch = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (isoMatch) {
    const parsed = toValidatedCalendarUtcMs(
      Number(isoMatch[1]),
      Number(isoMatch[2]),
      Number(isoMatch[3])
    );
    if (parsed !== null) return parsed;
  }

  // Fallback to createdAt calendar date
  if (fallbackCreatedAt) {
    const createdIso = fallbackCreatedAt.trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (createdIso) {
      const parsed = toValidatedCalendarUtcMs(
        Number(createdIso[1]),
        Number(createdIso[2]),
        Number(createdIso[3])
      );
      if (parsed !== null) return parsed;
    }
    const ts = Date.parse(fallbackCreatedAt);
    if (Number.isFinite(ts)) {
      const d = new Date(ts);
      return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
    }
  }

  return null;
}

export function formatPrizePeriodLabel(period: PrizeExamDefinition['period']): string {
  if (period === 'daily') return 'Günlük';
  if (period === 'weekly') return 'Haftalık';
  return 'Aylık';
}

export function formatPrizeSourceLabel(
  exam: Pick<PrizeExamDefinition, 'sourceMode' | 'publisherName'>
): string {
  if (exam.sourceMode === 'farkli-yayin') {
    return exam.publisherName?.trim()
      ? `Farklı Yayın · ${exam.publisherName.trim()}`
      : 'Farklı Yayın';
  }
  return 'Kurum Denemesi';
}

export function computeCountdownToNextPrizeExam(
  prizeExams: PrizeExamDefinition[],
  referenceNowMs: number = Date.now()
): PrizeExamCountdownSummary {
  if (!Array.isArray(prizeExams) || prizeExams.length === 0) {
    return {
      status: 'empty',
      nextExam: null,
      upcomingCount: 0,
      totalCount: 0,
      otherUpcomingExams: [],
    };
  }

  const refDate = new Date(referenceNowMs);
  const refCalendarUtcMs = Date.UTC(
    refDate.getFullYear(),
    refDate.getMonth(),
    refDate.getDate()
  );

  const items: PrizeExamCountdownItem[] = prizeExams.map((exam) => {
    const targetUtcMs = parsePrizeExamCalendarUtcMs(exam.examDate, exam.createdAt);
    const daysRemaining =
      targetUtcMs === null
        ? 0
        : Math.round((targetUtcMs - refCalendarUtcMs) / MS_PER_DAY);

    const formattedDate = (() => {
      if (/^\d{4}-\d{2}-\d{2}/.test((exam.examDate || '').trim())) {
        return formatIsoDateToTurkish(exam.examDate);
      }
      if (exam.examDate && exam.examDate.trim()) {
        return exam.examDate.trim();
      }
      if (targetUtcMs !== null) {
        const d = new Date(targetUtcMs);
        return `${String(d.getUTCDate()).padStart(2, '0')}.${String(d.getUTCMonth() + 1).padStart(2, '0')}.${d.getUTCFullYear()}`;
      }
      return '-';
    })();

    return {
      exam,
      daysRemaining,
      formattedDate,
      targetGradesLabel: formatPrizeExamGradesLabel(exam),
      sourceLabel: formatPrizeSourceLabel(exam),
      periodLabel: formatPrizePeriodLabel(exam.period),
    };
  });

  const upcomingOrToday = items
    .filter((item) => item.daysRemaining >= 0)
    .sort((a, b) => {
      if (a.daysRemaining !== b.daysRemaining) {
        return a.daysRemaining - b.daysRemaining;
      }
      return (Date.parse(b.exam.createdAt || '') || 0) - (Date.parse(a.exam.createdAt || '') || 0);
    });

  if (upcomingOrToday.length > 0) {
    const nextExam = upcomingOrToday[0];
    return {
      status: nextExam.daysRemaining === 0 ? 'today' : 'upcoming',
      nextExam,
      upcomingCount: upcomingOrToday.length,
      totalCount: items.length,
      otherUpcomingExams: upcomingOrToday.slice(1),
    };
  }

  const pastSorted = [...items].sort((a, b) => {
    if (b.daysRemaining !== a.daysRemaining) {
      return b.daysRemaining - a.daysRemaining;
    }
    return (Date.parse(b.exam.createdAt || '') || 0) - (Date.parse(a.exam.createdAt || '') || 0);
  });

  return {
    status: 'past',
    nextExam: pastSorted[0],
    upcomingCount: 0,
    totalCount: items.length,
    otherUpcomingExams: [],
  };
}
