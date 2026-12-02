import {
  BookletCode,
  BookletDistributionPattern,
  GradeProfile,
  Institution,
  PenaltyDivisor,
  StudentRecord,
} from '../types/academy';
import { getBookletCycleCodes } from './bookletDistribution';
import { defaultClassroomForGrade } from './excelExport';
import { buildWhatsAppHref } from './weeklyAnalysis';

export interface CohortStudentInput {
  id: string;
  studentName: string;
  studentNumber8: string;
  classroom: string;
  bookletCode?: BookletCode;
  correct: number;
  wrong: number;
  blank: number;
  parentPhone?: string;
}

export interface PublisherCohortConfig {
  examTitle: string;
  publisherName: string;
  examDate: string;
  questionCount: number;
  penaltyDivisor: PenaltyDivisor;
  publisherPromoNote: string;
  bookletMode?: BookletDistributionPattern;
}

export interface CohortRankedStudentRow extends CohortStudentInput {
  rank: number;
  top3Badge: 1 | 2 | 3 | null;
  classRank?: number;
  classSize?: number;
  classAvgScore?: number;
  net: number;
  score: number;
  successPct: number;
  tierLabel: 'Üstün Başarı' | 'İyi Gelişim' | 'Geliştirilmeli' | 'Destek Gerekiyor';
}

export interface PublisherCohortSummary {
  participantCount: number;
  avgNet: number;
  avgScore: number;
  avgSuccessPct: number;
  topNet: number;
  topScore: number;
  topStudentName: string;
  highAchieverCount: number;
}

const TURKISH_SAMPLE_FIRST_NAMES = [
  'Zeynep', 'Ahmet', 'Elif', 'Emir', 'Defne',
  'Yusuf', 'Ecrin', 'Kerem', 'Asya', 'Miraç',
  'Nisa', 'Ömer', 'Azra', 'Muhammed', 'Eylül',
  'Ali', 'Hiranur', 'Çınar', 'Belinay', 'Ege',
  'Miray', 'Mustafa', 'Ela', 'Hamza', 'Yağmur',
  'Ayaz', 'İkra', 'Umut', 'Berra', 'Kağan',
];

const TURKISH_SAMPLE_LAST_NAMES = [
  'Yılmaz', 'Kaya', 'Demir', 'Çelik', 'Şahin',
  'Yıldız', 'Yıldırım', 'Öztürk', 'Aydın', 'Özdemir',
  'Arslan', 'Doğan', 'Kılıç', 'Aslan', 'Çetin',
  'Kara', 'Koç', 'Kurt', 'Özkan', 'Şimşek',
  'Polat', 'Korkmaz', 'Çakır', 'Erdoğan', 'Aksoy',
  'Güneş', 'Bozkurt', 'Bulut', 'Keskin', 'Ünal',
];

export function computeCohortRankings(
  students: CohortStudentInput[],
  config: PublisherCohortConfig,
  gradeProfile: GradeProfile
): {
  rows: CohortRankedStudentRow[];
  summary: PublisherCohortSummary;
} {
  const qCount = Math.max(5, Math.round(config.questionCount || 50));
  const penaltyDivisor = config.penaltyDivisor;

  const computed = students.map((stu) => {
    const safeCorrect = Math.max(0, Math.min(qCount, Math.round(Number(stu.correct) || 0)));
    const maxWrong = Math.max(0, qCount - safeCorrect);
    const safeWrong = Math.max(0, Math.min(maxWrong, Math.round(Number(stu.wrong) || 0)));
    const safeBlank = Math.max(0, qCount - safeCorrect - safeWrong);

    const rawNet =
      penaltyDivisor > 0 ? safeCorrect - safeWrong / penaltyDivisor : safeCorrect;
    const net = Number(Math.max(0, rawNet).toFixed(2));
    const ratio = qCount > 0 ? Math.max(0, Math.min(1, net / qCount)) : 0;
    const score = Number(
      (
        gradeProfile.baseScore +
        ratio * Math.max(1, gradeProfile.maxScore - gradeProfile.baseScore)
      ).toFixed(1)
    );
    const successPct = Math.max(0, Math.min(100, Math.round(ratio * 100)));

    const tierLabel: CohortRankedStudentRow['tierLabel'] =
      successPct >= 80
        ? 'Üstün Başarı'
        : successPct >= 65
          ? 'İyi Gelişim'
          : successPct >= 45
            ? 'Geliştirilmeli'
            : 'Destek Gerekiyor';

    return {
      ...stu,
      correct: safeCorrect,
      wrong: safeWrong,
      blank: safeBlank,
      net,
      score,
      successPct,
      tierLabel,
      rank: 0,
      top3Badge: null as 1 | 2 | 3 | null,
    };
  });

  computed.sort((a, b) => {
    if (b.net !== a.net) return b.net - a.net;
    if (b.score !== a.score) return b.score - a.score;
    if (b.correct !== a.correct) return b.correct - a.correct;
    return a.studentName.localeCompare(b.studentName, 'tr-TR');
  });

  const classCounters = new Map<string, number>();
  const classScoreSum = new Map<string, number>();
  const classSizeMap = new Map<string, number>();
  computed.forEach((item) => {
    const cKey = (item.classroom || 'Genel').trim().toLocaleLowerCase('tr-TR');
    classSizeMap.set(cKey, (classSizeMap.get(cKey) ?? 0) + 1);
    classScoreSum.set(cKey, (classScoreSum.get(cKey) ?? 0) + item.score);
  });

  const rows: CohortRankedStudentRow[] = computed.map((item, idx) => {
    const rank = idx + 1;
    const top3Badge: 1 | 2 | 3 | null =
      rank === 1 ? 1 : rank === 2 ? 2 : rank === 3 ? 3 : null;
    const cKey = (item.classroom || 'Genel').trim().toLocaleLowerCase('tr-TR');
    const cRank = (classCounters.get(cKey) ?? 0) + 1;
    classCounters.set(cKey, cRank);
    const cSize = classSizeMap.get(cKey) ?? 1;
    const cAvg = Number(((classScoreSum.get(cKey) ?? item.score) / Math.max(1, cSize)).toFixed(1));
    return {
      ...item,
      rank,
      top3Badge,
      classRank: cRank,
      classSize: cSize,
      classAvgScore: cAvg,
    };
  });

  const participantCount = rows.length;
  if (participantCount === 0) {
    return {
      rows: [],
      summary: {
        participantCount: 0,
        avgNet: 0,
        avgScore: 0,
        avgSuccessPct: 0,
        topNet: 0,
        topScore: 0,
        topStudentName: '—',
        highAchieverCount: 0,
      },
    };
  }

  const avgNet = Number(
    (rows.reduce((acc, r) => acc + r.net, 0) / participantCount).toFixed(2)
  );
  const avgScore = Number(
    (rows.reduce((acc, r) => acc + r.score, 0) / participantCount).toFixed(1)
  );
  const avgSuccessPct = Math.round(
    rows.reduce((acc, r) => acc + r.successPct, 0) / participantCount
  );
  const highAchieverCount = rows.filter((r) => r.successPct >= 75).length;

  return {
    rows,
    summary: {
      participantCount,
      avgNet,
      avgScore,
      avgSuccessPct,
      topNet: rows[0].net,
      topScore: rows[0].score,
      topStudentName: rows[0].studentName,
      highAchieverCount,
    },
  };
}

export function parseCohortBulkText(
  rawText: string,
  questionCount: number,
  defaultClassroom: string,
  bookletMode: BookletDistributionPattern = 'ABCD'
): CohortStudentInput[] {
  const cycle = getBookletCycleCodes(bookletMode);
  const lines = (rawText || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const parsed: CohortStudentInput[] = [];
  lines.forEach((line, idx) => {
    const parts = line
      .split(/[\t,;|]+/)
      .map((p) => p.trim())
      .filter((p) => p.length > 0);
    if (parts.length < 2) return;

    const studentName = parts[0];
    if (!studentName || /^(ad(\s*soyad)?|öğrenci(\s*adı(\s*soyadı)?)?|ogrenci|isim|sıra|no)$/i.test(studentName)) return;

    // Support either:
    // Format A: Name | Classroom | Correct | Wrong | [Phone]
    // Format B: Name | Correct | Wrong | [Phone]
    let classroom = defaultClassroom;
    let correctIdx = 1;
    if (parts.length >= 3 && Number.isNaN(Number(parts[1]))) {
      classroom = parts[1];
      correctIdx = 2;
    }

    const rawCorrect = Number(parts[correctIdx]);
    if (!Number.isFinite(rawCorrect)) return;
    const correct = Math.max(0, Math.min(questionCount, Math.round(rawCorrect)));
    const wrong = Math.max(
      0,
      Math.min(questionCount - correct, Math.round(Number(parts[correctIdx + 1]) || 0))
    );
    const blank = Math.max(0, questionCount - correct - wrong);
    const phoneCandidate = parts[correctIdx + 2] || '';

    parsed.push({
      id: `cohort-import-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
      studentName,
      studentNumber8: String(26001001 + idx),
      classroom,
      bookletCode: cycle[parsed.length % cycle.length],
      correct,
      wrong,
      blank,
      parentPhone: phoneCandidate.trim() || undefined,
    });
  });

  return parsed;
}

export function buildQuick30StudentDraft(
  existingStudents: StudentRecord[],
  institution: Institution,
  gradeProfile: GradeProfile,
  questionCount: number,
  bookletMode: BookletDistributionPattern = 'ABCD'
): CohortStudentInput[] {
  const cycle = getBookletCycleCodes(bookletMode);
  const sameGradeStudents = existingStudents.filter(
    (s) => s.institutionId === institution.id && s.gradeId === gradeProfile.id
  );
  const instStudents =
    sameGradeStudents.length > 0
      ? sameGradeStudents
      : existingStudents.filter((s) => s.institutionId === institution.id);

  const defaultCls = defaultClassroomForGrade(gradeProfile.id);
  const classrooms = [`${gradeProfile.id}-A`, `${gradeProfile.id}-B`, `${gradeProfile.id}-C`];
  const targetCount = 30;
  const result: CohortStudentInput[] = [];

  for (let i = 0; i < targetCount; i++) {
    const reg = instStudents[i];
    const studentName = reg
      ? reg.fullName
      : `${TURKISH_SAMPLE_FIRST_NAMES[i % TURKISH_SAMPLE_FIRST_NAMES.length]} ${
          TURKISH_SAMPLE_LAST_NAMES[i % TURKISH_SAMPLE_LAST_NAMES.length]
        }`;
    const studentNumber8 = reg ? reg.studentNumber8 : String(26050101 + i);
    const classroom = reg
      ? reg.classroom
      : gradeProfile.id.length <= 2
        ? classrooms[i % classrooms.length]
        : defaultCls;

    // Deterministic spread across realistic exam scores
    const targetPct = Math.max(0.32, Math.min(0.95, 0.94 - i * 0.019));
    const correct = Math.max(1, Math.min(questionCount, Math.round(questionCount * targetPct)));
    const wrong = Math.max(0, Math.min(questionCount - correct, (i % 5) + 2));
    const blank = Math.max(0, questionCount - correct - wrong);

    result.push({
      id: `cohort-30-${i + 1}`,
      studentName,
      studentNumber8,
      classroom,
      bookletCode: reg?.assignedBookletCode && cycle.includes(reg.assignedBookletCode)
        ? reg.assignedBookletCode
        : cycle[i % cycle.length],
      correct,
      wrong,
      blank,
      parentPhone: reg?.parentPhone || '',
    });
  }

  return result;
}

export function buildCohortParentWhatsAppMessage(params: {
  row: CohortRankedStudentRow;
  totalCount: number;
  config: PublisherCohortConfig;
  summary: PublisherCohortSummary;
  academyName: string;
}): string {
  const { row, totalCount, config, summary, academyName } = params;
  const publisherText = config.publisherName.trim() || 'Özel Yayın Denemesi';
  const examDateText = config.examDate.trim() || new Date().toLocaleDateString('tr-TR');

  const lines = [
    `*${academyName.toLocaleUpperCase('tr-TR')} — DENEME BAŞARI & SIRALAMA BİLDİRİMİ*`,
    `Sayın Veli, *${row.studentName}* (${row.classroom}) öğrencimizin farklı yayın deneme sonucu aşağıdadır:`,
    '',
    `Deneme Adı: *${config.examTitle}*`,
    `Yayın Evi: *${publisherText}*`,
    `Sınav Tarihi: ${examDateText}`,
    '',
    `*SONUÇ & KURUM SIRALAMASI*`,
    `• Kurum Sıralaması: *${row.rank}. Sıra / ${totalCount} Öğrenci*`,
    `• Doğru / Yanlış / Boş: *${row.correct}D* / *${row.wrong}Y* / *${row.blank}B* (${config.questionCount} soru)`,
    `• Net: *${row.net.toFixed(2)} Net*`,
    `• Puan & Başarı: *${row.score.toFixed(1)} Puan* (%${row.successPct} · ${row.tierLabel})`,
    '',
    `*YAYIN & KURUM BAŞARI ÖZETİ*`,
    `• ${publisherText} Kurum Ortalaması: *${summary.avgNet.toFixed(2)} Net* · *${summary.avgScore.toFixed(1)} Puan* (%${summary.avgSuccessPct})`,
  ];

  if (config.publisherPromoNote.trim()) {
    lines.push(`• Değerlendirme Notu: ${config.publisherPromoNote.trim()}`);
  }

  lines.push('', `_${academyName} Ölçme & Değerlendirme Birimi_`);
  return lines.join('\n');
}

export function buildCohortWhatsAppHref(phone: string | undefined, message: string): string {
  return buildWhatsAppHref(phone, message);
}
