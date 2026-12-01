import { BookletCode, GradeLevelId, PenaltyDivisor } from '../types/academy';

const VALID_GRADE_IDS: ReadonlySet<string> = new Set([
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
]);

const VALID_BOOKLETS: ReadonlySet<string> = new Set(['A', 'B', 'C', 'D']);

export interface DigitalKarneUrlParams {
  baseUrl?: string;
  institutionCode8: string;
  studentNumber?: string;
  studentName?: string;
  classroom?: string;
  gradeId: GradeLevelId;
  isSampleDemo?: boolean;
  studentAnswers?: string;
  answerKey?: string;
  bookletCode?: BookletCode;
  examTitle?: string;
  penaltyDivisor?: PenaltyDivisor;
}

export interface ParsedDigitalKarneQuery {
  isDigitalKarneDeepLink: boolean;
  tab: 'reports' | null;
  institutionCode8?: string;
  studentNumber8?: string;
  studentName?: string;
  classroom?: string;
  gradeId?: GradeLevelId;
  isSampleDemo: boolean;
  studentAnswers?: string;
  answerKey?: string;
  bookletCode?: BookletCode;
  examTitle?: string;
  penaltyDivisor?: PenaltyDivisor;
}

export function normalizeCompactAnswerPayload(raw?: string): string | undefined {
  const cleaned = (raw || '')
    .toUpperCase()
    .replace(/\s+/g, '')
    .replace(/[^A-E\-_.*]/g, '')
    .replace(/[_.*]/g, '-')
    .slice(0, 140);
  return cleaned.length > 0 ? cleaned : undefined;
}

export function resolveDefaultDigitalKarneBaseUrl(): string {
  if (typeof window !== 'undefined' && window.location?.origin) {
    const pathname = window.location.pathname || '/';
    return `${window.location.origin}${pathname === '/' ? '' : pathname}`.replace(/\/+$/, '');
  }
  return 'https://dogruluk-akademi.vercel.app';
}

export function normalizeDigitalKarneBaseUrl(rawBaseUrl?: string): string {
  const trimmed = (rawBaseUrl || '').trim();
  if (!trimmed) {
    return resolveDefaultDigitalKarneBaseUrl();
  }
  const withProtocol = /^https?:\/\//i.test(trimmed)
    ? trimmed
    : `https://${trimmed}`;
  try {
    const parsed = new URL(withProtocol);
    const cleanPath = parsed.pathname === '/' ? '' : parsed.pathname.replace(/\/+$/, '');
    return `${parsed.origin}${cleanPath}`;
  } catch {
    return resolveDefaultDigitalKarneBaseUrl();
  }
}

export function buildStudentDigitalKarneUrl(params: DigitalKarneUrlParams): string {
  const cleanBase = normalizeDigitalKarneBaseUrl(params.baseUrl);
  const query = new URLSearchParams();
  query.set('autostart', '1');
  query.set('tab', 'reports');

  const cleanInst = (params.institutionCode8 || '').trim();
  if (cleanInst) {
    query.set('inst', cleanInst);
  }

  query.set('grade', params.gradeId);

  const cleanStu = (params.studentNumber || '').trim();
  if (cleanStu) {
    query.set('stu', cleanStu);
  }

  const cleanName = (params.studentName || '').trim();
  if (cleanName) {
    query.set('name', cleanName);
  }

  const cleanClassroom = (params.classroom || '').trim();
  if (cleanClassroom) {
    query.set('cls', cleanClassroom);
  }

  if (params.bookletCode && VALID_BOOKLETS.has(params.bookletCode)) {
    query.set('bk', params.bookletCode);
  }

  if (params.penaltyDivisor === 0 || params.penaltyDivisor === 3 || params.penaltyDivisor === 4) {
    query.set('pn', String(params.penaltyDivisor));
  }

  const cleanExamTitle = (params.examTitle || '').trim().slice(0, 60);
  if (cleanExamTitle) {
    query.set('ex', cleanExamTitle);
  }

  const compactSa = normalizeCompactAnswerPayload(params.studentAnswers);
  if (compactSa) {
    query.set('sa', compactSa);
  }

  const compactAk = normalizeCompactAnswerPayload(params.answerKey);
  if (compactAk) {
    query.set('ak', compactAk);
  }

  if (params.isSampleDemo) {
    query.set('sample', '1');
  }

  return `${cleanBase}/?${query.toString()}`;
}

export function formatShortDigitalKarneHost(fullUrl: string): string {
  try {
    const parsed = new URL(fullUrl);
    return parsed.host;
  } catch {
    return 'dogruluk-akademi';
  }
}

export function parseDigitalKarneQuery(search: string): ParsedDigitalKarneQuery {
  try {
    const raw = search.startsWith('?') ? search.slice(1) : search;
    const params = new URLSearchParams(raw);
    const tab = params.get('tab');
    const inst = (params.get('inst') || '').trim() || undefined;
    const stu = (params.get('stu') || '').trim() || undefined;
    const name = (params.get('name') || '').trim() || undefined;
    const cls = (params.get('cls') || '').trim() || undefined;
    const rawGrade = (params.get('grade') || '').trim();
    const gradeId = VALID_GRADE_IDS.has(rawGrade)
      ? (rawGrade as GradeLevelId)
      : undefined;
    const isSampleDemo = params.get('sample') === '1';

    const rawBk = (params.get('bk') || '').trim().toUpperCase();
    const bookletCode = VALID_BOOKLETS.has(rawBk) ? (rawBk as BookletCode) : undefined;
    const rawPn = (params.get('pn') || '').trim();
    const penaltyDivisor =
      rawPn === '0' || rawPn === '3' || rawPn === '4'
        ? (Number(rawPn) as PenaltyDivisor)
        : undefined;
    const examTitle = (params.get('ex') || '').trim() || undefined;
    const studentAnswers = normalizeCompactAnswerPayload(params.get('sa') || undefined);
    const answerKey = normalizeCompactAnswerPayload(params.get('ak') || undefined);

    const isDigitalKarneDeepLink =
      tab === 'reports' && Boolean(stu || inst || name || isSampleDemo || studentAnswers || answerKey);

    return {
      isDigitalKarneDeepLink,
      tab: tab === 'reports' ? 'reports' : null,
      institutionCode8: inst,
      studentNumber8: stu,
      studentName: name,
      classroom: cls,
      gradeId,
      isSampleDemo,
      studentAnswers,
      answerKey,
      bookletCode,
      examTitle,
      penaltyDivisor,
    };
  } catch {
    return {
      isDigitalKarneDeepLink: false,
      tab: null,
      isSampleDemo: false,
    };
  }
}
