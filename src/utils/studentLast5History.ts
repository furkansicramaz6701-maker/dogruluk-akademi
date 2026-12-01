import {
  ExamAnalysisResult,
  GradeProfile,
  PersistedExamRecord,
} from '../types/academy';

export interface Last5ExamPoint {
  id: string;
  orderIndex: number;
  indexLabel: string;
  examTitle: string;
  shortTitle: string;
  date: string;
  publisherLabel: string;
  net: number;
  score: number;
  correct: number;
  wrong: number;
  blank: number;
  totalQuestions: number;
  isLiveCurrent?: boolean;
}

export interface Last5ExamsChartSummary {
  points: Last5ExamPoint[];
  totalRecordedForStudent: number;
  latestNet: number;
  avg5Net: number;
  netDeltaFirstToLast: number;
  netDeltaPrevToLast: number;
  minDomain: number;
  maxDomain: number;
}

function truncateShortTitle(title: string, maxLen = 18): string {
  const clean = (title || 'Deneme').trim();
  if (clean.length <= maxLen) return clean;
  return `${clean.slice(0, maxLen - 1)}…`;
}

export function matchesStudentRecord(
  record: Pick<PersistedExamRecord, 'studentNumber8' | 'studentName'>,
  activeStudent: { studentNumber?: string; studentName?: string }
): boolean {
  const normNo = (activeStudent.studentNumber || '').trim();
  const recNo = (record.studentNumber8 || '').trim();
  if (normNo && recNo && normNo === recNo) return true;

  const normName = (activeStudent.studentName || '').trim().toLocaleLowerCase('tr-TR');
  const recName = (record.studentName || '').trim().toLocaleLowerCase('tr-TR');
  if (normName && recName && normName === recName) return true;

  return false;
}

export function buildLast5ExamsChartData(
  examHistory: PersistedExamRecord[],
  activeStudent: { studentNumber?: string; studentName?: string },
  liveFallback?: {
    hasLiveAnalysis: boolean;
    analysis: ExamAnalysisResult;
    examTitle: string;
    examDate: string;
    publisherName?: string;
  }
): Last5ExamsChartSummary {
  const hasIdentity = Boolean(
    (activeStudent.studentNumber || '').trim() || (activeStudent.studentName || '').trim()
  );

  const matched = hasIdentity
    ? examHistory.filter((rec) => matchesStudentRecord(rec, activeStudent))
    : examHistory;

  const sorted = matched
    .slice()
    .sort((a, b) => (a.createdAt || '').localeCompare(b.createdAt || ''));

  const pointsAll: Last5ExamPoint[] = sorted.map((rec, idx) => ({
    id: rec.id,
    orderIndex: idx + 1,
    indexLabel: `${idx + 1}. Deneme`,
    examTitle: rec.examTitle || `${idx + 1}. Deneme`,
    shortTitle: truncateShortTitle(rec.examTitle || `${idx + 1}. Deneme`),
    date: rec.examDate || new Date(rec.createdAt).toLocaleDateString('tr-TR'),
    publisherLabel:
      rec.publisherName?.trim() ||
      (rec.examSource === 'odullu'
        ? 'Ödüllü Deneme'
        : rec.examSource === 'farkli-yayin'
          ? 'Farklı Yayın'
          : 'Kurum Denemesi'),
    net: Number(rec.totalNet.toFixed(2)),
    score: Number(rec.estimatedScore.toFixed(1)),
    correct: rec.totalCorrect,
    wrong: rec.totalWrong,
    blank: rec.totalBlank,
    totalQuestions: rec.totalQuestions,
    isLiveCurrent: false,
  }));

  if (liveFallback?.hasLiveAnalysis) {
    const liveTitle = (liveFallback.examTitle || liveFallback.analysis.examTitle || 'Aktif Deneme').trim();
    const liveNet = Number(liveFallback.analysis.totalNet.toFixed(2));
    const latest = pointsAll[pointsAll.length - 1];
    const alreadyPresent =
      latest &&
      latest.examTitle.trim().toLocaleLowerCase('tr-TR') === liveTitle.toLocaleLowerCase('tr-TR') &&
      Math.abs(latest.net - liveNet) < 0.02;

    if (!alreadyPresent) {
      const nextIdx = pointsAll.length + 1;
      pointsAll.push({
        id: 'live-current-eval',
        orderIndex: nextIdx,
        indexLabel: `${nextIdx}. Deneme`,
        examTitle: liveTitle,
        shortTitle: truncateShortTitle(liveTitle),
        date: liveFallback.examDate || new Date().toLocaleDateString('tr-TR'),
        publisherLabel: liveFallback.publisherName?.trim() || 'Aktif Değerlendirme',
        net: liveNet,
        score: Number(liveFallback.analysis.estimatedScore.toFixed(1)),
        correct: liveFallback.analysis.totalCorrect,
        wrong: liveFallback.analysis.totalWrong,
        blank: liveFallback.analysis.totalBlank,
        totalQuestions: liveFallback.analysis.totalQuestions,
        isLiveCurrent: true,
      });
    }
  }

  const last5 = pointsAll.slice(-5).map((pt, i) => ({
    ...pt,
    orderIndex: i + 1,
    indexLabel: `${i + 1}. Deneme`,
  }));

  if (last5.length === 0) {
    return {
      points: [],
      totalRecordedForStudent: 0,
      latestNet: 0,
      avg5Net: 0,
      netDeltaFirstToLast: 0,
      netDeltaPrevToLast: 0,
      minDomain: 0,
      maxDomain: 20,
    };
  }

  const nets = last5.map((p) => p.net);
  const firstNet = nets[0];
  const latestNet = nets[nets.length - 1];
  const prevNet = nets.length >= 2 ? nets[nets.length - 2] : latestNet;
  const avg5Net = Number((nets.reduce((s, n) => s + n, 0) / nets.length).toFixed(2));
  const minVal = Math.min(...nets);
  const maxVal = Math.max(...nets);

  return {
    points: last5,
    totalRecordedForStudent: pointsAll.length,
    latestNet,
    avg5Net,
    netDeltaFirstToLast: Number((latestNet - firstNet).toFixed(2)),
    netDeltaPrevToLast: Number((latestNet - prevNet).toFixed(2)),
    minDomain: Math.max(0, Math.floor(minVal - 4)),
    maxDomain: Math.max(10, Math.ceil(maxVal + 4)),
  };
}

export function renderUnicodeProgressBar(ratioPct: number, blocks = 10): string {
  const clamped = Math.max(0, Math.min(100, Math.round(ratioPct)));
  const filled = Math.round((clamped / 100) * blocks);
  return `${'█'.repeat(filled)}${'░'.repeat(Math.max(0, blocks - filled))}`;
}

export function buildWhatsAppParentVisualTemplate(params: {
  academyName: string;
  analysis: ExamAnalysisResult;
  gradeProfile: GradeProfile;
  examDate?: string;
  publisherName?: string;
  last5Summary?: Last5ExamsChartSummary;
  nextStudyText?: string;
}): string {
  const { academyName, analysis, gradeProfile, examDate, publisherName, last5Summary, nextStudyText } = params;
  const studentDisplay = analysis.studentName?.trim() || 'Değerli Öğrencimiz';
  const classroomDisplay = analysis.classroom?.trim() || gradeProfile.shortLabel;
  const dateDisplay = examDate?.trim() || new Date().toLocaleDateString('tr-TR');
  const overallSuccessPct =
    analysis.totalQuestions > 0
      ? Math.max(0, Math.round((analysis.totalNet / analysis.totalQuestions) * 100))
      : 0;

  const lines: string[] = [
    `*${academyName.toLocaleUpperCase('tr-TR')} — VELİ BAŞARI KARNESİ*`,
    `Öğrenci: *${studentDisplay}* (${classroomDisplay} · No: ${analysis.studentNumber || '—'})`,
    `Sınav: *${analysis.examTitle}* (${dateDisplay})`,
  ];

  if (publisherName?.trim()) {
    lines.push(`Yayın / Kaynak: *${publisherName.trim()}*`);
  }

  lines.push(
    '',
    `*GENEL SONUÇ ÖZETİ*`,
    `• Doğru / Yanlış / Boş: *${analysis.totalCorrect}D* / *${analysis.totalWrong}Y* / *${analysis.totalBlank}B*`,
    `• Toplam Net: *${analysis.totalNet.toFixed(2)} Net* (${analysis.totalQuestions} soru)`,
    `• Puan: *${analysis.estimatedScore.toFixed(1)} / ${analysis.maxScore}* (%${overallSuccessPct} Başarı)`,
    `• Kurum Sırası: *${analysis.academyRank}. / ${analysis.academySize} Katılımcı* · Sınıf Sırası (${classroomDisplay}): *${analysis.classRank}. / ${analysis.classSize}* · Dilim: *%${(analysis.gradePercentile ?? analysis.percentile).toFixed(1)}*`,
    `• Başarı Çubuğu: ${renderUnicodeProgressBar(overallSuccessPct)} %${overallSuccessPct}`
  );

  if (analysis.subjectMetrics.length > 0) {
    lines.push('', '*DERS BAZLI NET & BAŞARI GRAFİĞİ*');
    analysis.subjectMetrics.forEach((subj) => {
      const bar = renderUnicodeProgressBar(subj.accuracyPct, 8);
      lines.push(
        `• ${subj.subject}: *${subj.net.toFixed(2)} Net* (${subj.correct}D ${subj.wrong}Y) | ${bar} %${subj.accuracyPct}`
      );
    });
  }

  const pts = last5Summary?.points ?? [];
  if (pts.length > 0) {
    const maxSeriesNet = Math.max(1, ...pts.map((p) => p.net));
    lines.push('', `*SON ${pts.length} DENEME NET DEĞİŞİMİ*`);
    pts.forEach((pt) => {
      const pctOfMax = Math.round((Math.max(0, pt.net) / maxSeriesNet) * 100);
      lines.push(
        `• ${pt.indexLabel} (${pt.shortTitle}): *${pt.net.toFixed(2)} Net* ${renderUnicodeProgressBar(pctOfMax, 8)}`
      );
    });
    if (pts.length >= 2 && last5Summary) {
      const deltaSign = last5Summary.netDeltaFirstToLast >= 0 ? '+' : '';
      lines.push(
        `• Toplam Gelişim (İlk → Son): *${deltaSign}${last5Summary.netDeltaFirstToLast.toFixed(2)} Net* · 5 Deneme Ort: *${last5Summary.avg5Net.toFixed(2)} Net*`
      );
    }
  }

  if (nextStudyText?.trim()) {
    lines.push('', `Sonraki Etüt / Plan: ${nextStudyText.trim()}`);
  }

  lines.push('', `_${academyName} Ölçme & Rehberlik Birimi_`);
  return lines.join('\n');
}
