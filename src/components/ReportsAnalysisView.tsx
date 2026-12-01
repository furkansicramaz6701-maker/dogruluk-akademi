import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Award,
  BarChart3,
  Bot,
  Users,
  Clock,
  Target,
  AlertTriangle,
  TrendingUp,
  FileDown,
  Archive,
  Loader2,
  Search,
  ArrowUpDown,
  Grid3X3,
  CalendarPlus,
  CalendarClock,
  Copy,
  Check,
  Send,
  Share2,
  Smartphone,
  MessageSquare,
  RotateCcw,
  FileText,
  SlidersHorizontal,
  Plus,
  Trash2,
  Eye,
} from 'lucide-react';
import QRCode from 'qrcode';
import { getLogoPreset } from '../data/logos';
import {
  ArchivedPdfArtifact,
  CoachingInsightsReport,
  CoverConfig,
  CustomParentMessageTemplate,
  DetailedAnalysisType,
  EducationCalendarEvent,
  ExamAnalysisResult,
  GradeProfile,
  OpenEndedPaperAnalysis,
  ParentMessageTemplateMode,
  PersistedExamRecord,
  ReportCardType,
  TopicGapMetric,
  WeeklyStudentScore,
} from '../types/academy';
import { buildQuickShareWhatsAppSummary } from '../utils/coachingInsights';
import { copyTextSafely } from '../utils/clipboard';
import { buildStudentDigitalKarneUrl } from '../utils/digitalKarneQr';
import {
  buildStudentReportPdfFilename,
  uint8ArrayToPdfBlob,
} from '../utils/downloadHelpers';
import {
  buildStandaloneHtmlReport,
  generateBulkKarneAndParentZip,
  generateParentInformationReportPdf,
  generateStudentReportCardPdf,
  generateStudentReportCardPdfWithPreview,
  triggerDownload,
} from '../utils/pdfAndZip';
import { buildInstitutionScoreAnalytics } from '../utils/institutionScoreAnalytics';
import { buildOpenEndedParentMessage } from '../utils/openEndedExam';
import { isSingleSubjectAnalysis } from '../utils/singleSubjectKarne';
import {
  DEFAULT_CUSTOM_PARENT_TEMPLATES,
  REPORT_CARD_MESSAGE_TEMPLATES,
  applyCustomParentTemplate,
  buildReportCardParentMessage,
  buildSmsHref,
  buildWhatsAppHref,
  extractPrioritizedTopicGaps,
  findNextStudyEventForStudent,
  formatSubjectNetsLine,
  resolveReportCardDevelopmentStatus,
  sanitizeExamLabelForGrade,
} from '../utils/weeklyAnalysis';
import {
  buildLast5ExamsChartData,
  buildWhatsAppParentVisualTemplate,
} from '../utils/studentLast5History';
import { CoachingInsightsPanel } from './CoachingInsightsPanel';
import { DigitalKarneQrCard } from './DigitalKarneQrCard';
import { DynamicAchievementBadge } from './DynamicAchievementBadge';
import { FurkanDigitalSignature } from './FurkanDigitalSignature';
import { InstitutionScoreHistogramChart } from './InstitutionScoreHistogramChart';
import { KarneTrendSparkline } from './KarneTrendSparkline';
import { KurumPuanListesiPanel } from './KurumPuanListesiPanel';
import { MultiExamComparativeChart } from './MultiExamComparativeChart';
import { PdfPreviewDocType, PdfPreviewModal } from './PdfPreviewModal';
import { ReportsAnalysisChart } from './ReportsAnalysisChart';
import { SavedAnalysisArchivePanel } from './SavedAnalysisArchivePanel';
import { SingleSubjectKarneSection } from './SingleSubjectKarneSection';
import { StudentLast5LineChart } from './StudentLast5LineChart';
import { SubjectBreakdownSection } from './SubjectBreakdownSection';
import { TopicMasteryHeatmap } from './TopicMasteryHeatmap';

interface ReportsAnalysisViewProps {
  analysis: ExamAnalysisResult;
  cover: CoverConfig;
  gradeProfile: GradeProfile;
  hasLiveAnalysis?: boolean;
  institutionName?: string;
  institutionCode8?: string;
  activeInstitutionId?: string;
  studentPhone?: string;
  calendarEvents?: EducationCalendarEvent[];
  weeklyEntries?: WeeklyStudentScore[];
  weeklyQuestionCount?: number;
  examHistory?: PersistedExamRecord[];
  openEndedAnalysis?: OpenEndedPaperAnalysis | null;
  exportBusy?: boolean;
  onUpdateCoachSummary: (summary: string) => void;
  onDownloadZip: () => Promise<void>;
  onScheduleRemedial?: (topicGap: TopicGapMetric) => void;
  onOpenWeeklyList?: () => void;
  onOpenOmr?: () => void;
  onOpenOpenEndedTab?: () => void;
  archivedPdfs?: ArchivedPdfArtifact[];
  publisherName?: string;
  onDownloadArchivedPdf?: (item: ArchivedPdfArtifact) => Promise<void>;
  onRestoreArchivedAnalysis?: (item: ArchivedPdfArtifact) => void;
  onRestoreExamRecord?: (record: PersistedExamRecord) => void;
  onDeleteArchivedPdf?: (id: string) => void;
  onDeleteExamRecord?: (id: string) => void;
}

const REPORT_CARDS: Array<{ id: ReportCardType; label: string; icon: typeof Award }> = [
  { id: 'genel-basari', label: '1. Genel Başarı Karnesi', icon: Award },
  { id: 'ders-kazanim', label: '2. Ders & Kazanım Karnesi', icon: BarChart3 },
  { id: 'ai-koc', label: '3. AI Eğitim Koçu Karnesi', icon: Bot },
  { id: 'sinif-kurum', label: '4. Sınıf & Kurum Sıralama', icon: Users },
  { id: 'zaman-strateji', label: '5. Zaman & Zorluk Stratejisi', icon: Clock },
];

const DETAILED_ANALYSES: Array<{
  id: DetailedAnalysisType;
  label: string;
  icon: typeof Target;
}> = [
  { id: 'kazanim-eksikligi', label: '1. Kazanım Eksikliği Analizi', icon: Target },
  { id: 'celdirici-hata', label: '2. Çeldirici & Hata Tipi Analizi', icon: AlertTriangle },
  { id: 'gelisim-projeksiyon', label: '3. Gelişim Trendi & Projeksiyon', icon: TrendingUp },
];

const CUSTOM_TPL_STORAGE_KEY = 'da_custom_parent_templates_v1';

export function ReportsAnalysisView({
  analysis,
  cover,
  gradeProfile,
  hasLiveAnalysis = true,
  institutionName,
  institutionCode8,
  activeInstitutionId,
  studentPhone,
  calendarEvents = [],
  weeklyEntries = [],
  weeklyQuestionCount = 20,
  examHistory = [],
  openEndedAnalysis = null,
  exportBusy = false,
  onUpdateCoachSummary,
  onDownloadZip,
  onScheduleRemedial,
  onOpenWeeklyList,
  onOpenOmr,
  onOpenOpenEndedTab,
  archivedPdfs = [],
  publisherName,
  onDownloadArchivedPdf,
  onRestoreArchivedAnalysis,
  onRestoreExamRecord,
  onDeleteArchivedPdf,
  onDeleteExamRecord,
}: ReportsAnalysisViewProps) {
  const [activeReport, setActiveReport] = useState<ReportCardType>('genel-basari');
  const [activeDetail, setActiveDetail] = useState<DetailedAnalysisType>('kazanim-eksikligi');
  const [topicFilter, setTopicFilter] = useState<string>('Tümü');
  const [matrixSearch, setMatrixSearch] = useState<string>('');
  const [matrixSubject, setMatrixSubject] = useState<string>('Tümü');
  const [matrixStatus, setMatrixStatus] = useState<string>('Tümü');
  const [matrixSort, setMatrixSort] = useState<'asc' | 'desc' | 'total'>('asc');
  const [coachLoading, setCoachLoading] = useState(false);
  const [coachError, setCoachError] = useState<string | null>(null);
  const [pdfDownloading, setPdfDownloading] = useState(false);
  const [parentPdfDownloading, setParentPdfDownloading] = useState(false);
  const [bulkZipDownloading, setBulkZipDownloading] = useState(false);
  const [bulkZipProgress, setBulkZipProgress] = useState<string | null>(null);
  const [parentPdfNotice, setParentPdfNotice] = useState<string | null>(null);
  const [customQrBaseUrl, setCustomQrBaseUrl] = useState<string>('');
  const [embedQrInPdf, setEmbedQrInPdf] = useState<boolean>(true);
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [previewOpen, setPreviewOpen] = useState<boolean>(false);
  const [previewDocType, setPreviewDocType] = useState<PdfPreviewDocType>('parent');
  const [previewLoading, setPreviewLoading] = useState<boolean>(false);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [previewPages, setPreviewPages] = useState<string[]>([]);
  const [previewFilename, setPreviewFilename] = useState<string>('Veli-Bilgilendirme-Raporu.pdf');
  const [opticalKeyFilter, setOpticalKeyFilter] = useState<'all' | 'wrong' | 'blank'>('all');
  const previewRequestIdRef = useRef(0);

  const effectiveInstitutionName = institutionName || cover.academyName;
  const effectiveCode8 = institutionCode8 || cover.institutionCode8 || '48291045';
  const effectivePublisherName = (analysis.publisherName || publisherName || '').trim();
  const logoPreset = getLogoPreset(cover.logoStyleId);
  const safeExamTitle = sanitizeExamLabelForGrade(analysis.examTitle, gradeProfile);
  const isLgsGrade = gradeProfile.id === '7' || gradeProfile.id === '8';
  const resolvedGradePercentile = Number(
    (analysis.gradePercentile ?? analysis.percentile ?? 50).toFixed(1)
  );
  const resolvedGradeRank = analysis.gradeRank ?? analysis.classRank;
  const resolvedGradeSize = analysis.gradeSize ?? analysis.classSize;

  const lgsSectionSummary = useMemo(() => {
    if (!isLgsGrade || !hasLiveAnalysis) return null;
    const isSayisalSubject = (name: string) => {
      const n = name.toLocaleLowerCase('tr-TR');
      return n.includes('mat') || n.includes('fen');
    };
    const sozel = { total: 0, correct: 0, wrong: 0, blank: 0, net: 0 };
    const sayisal = { total: 0, correct: 0, wrong: 0, blank: 0, net: 0 };
    analysis.subjectMetrics.forEach((m) => {
      const target = isSayisalSubject(m.subject) ? sayisal : sozel;
      target.total += m.total;
      target.correct += m.correct;
      target.wrong += m.wrong;
      target.blank += m.blank;
      target.net += m.net;
    });
    return {
      sozel: { ...sozel, net: Number(sozel.net.toFixed(2)) },
      sayisal: { ...sayisal, net: Number(sayisal.net.toFixed(2)) },
    };
  }, [isLgsGrade, hasLiveAnalysis, analysis.subjectMetrics]);

  const institutionScoreSummary = useMemo(
    () =>
      buildInstitutionScoreAnalytics({
        examHistory,
        weeklyEntries,
        weeklyQuestionCount,
        gradeProfile,
        penaltyDivisor: analysis.penaltyDivisor,
        liveAnalysis: hasLiveAnalysis
          ? {
              hasLiveAnalysis,
              analysis,
              examTitle: safeExamTitle,
              examDate: cover.examDate,
              publisherName: effectivePublisherName,
            }
          : undefined,
      }),
    [
      examHistory,
      weeklyEntries,
      weeklyQuestionCount,
      gradeProfile,
      analysis,
      hasLiveAnalysis,
      safeExamTitle,
      cover.examDate,
      effectivePublisherName,
    ]
  );

  const successPct =
    analysis.totalQuestions > 0
      ? Math.max(0, Math.round((analysis.totalNet / analysis.totalQuestions) * 100))
      : 0;
  const prevTrendPoint =
    analysis.historicalTrend.length >= 2
      ? analysis.historicalTrend[analysis.historicalTrend.length - 2]
      : null;
  const scoreDelta = prevTrendPoint
    ? Number((analysis.estimatedScore - prevTrendPoint.score).toFixed(1))
    : 0;
  const netDelta = prevTrendPoint
    ? Number((analysis.totalNet - prevTrendPoint.net).toFixed(2))
    : 0;

  const developmentStatus = resolveReportCardDevelopmentStatus(analysis);

  const effectiveAnalysisForTemplate: ExamAnalysisResult = useMemo(
    () =>
      !hasLiveAnalysis && openEndedAnalysis
        ? {
            ...analysis,
            studentName: openEndedAnalysis.studentName || analysis.studentName || 'Öğrenci',
            studentNumber: openEndedAnalysis.studentNumber || analysis.studentNumber,
            classroom: openEndedAnalysis.classroom || analysis.classroom,
            examTitle: openEndedAnalysis.examTitle,
            estimatedScore: openEndedAnalysis.totalScore,
            maxScore: openEndedAnalysis.maxTotalScore,
            totalNet: openEndedAnalysis.totalScore / 10,
            totalQuestions: openEndedAnalysis.questionGrades.length || 10,
          }
        : analysis,
    [hasLiveAnalysis, openEndedAnalysis, analysis]
  );

  const nextStudyEvent = useMemo(
    () =>
      findNextStudyEventForStudent({
        events: calendarEvents,
        institutionId: activeInstitutionId,
        gradeId: gradeProfile.id,
        studentName: effectiveAnalysisForTemplate.studentName,
        classroom: effectiveAnalysisForTemplate.classroom,
      }),
    [
      calendarEvents,
      activeInstitutionId,
      gradeProfile.id,
      effectiveAnalysisForTemplate.studentName,
      effectiveAnalysisForTemplate.classroom,
    ]
  );

  const topicGapsSummaryList = useMemo(
    () => extractPrioritizedTopicGaps(analysis, gradeProfile, 3),
    [analysis, gradeProfile]
  );

  const subjectNetsSummary = useMemo(
    () => formatSubjectNetsLine(analysis, gradeProfile),
    [analysis, gradeProfile]
  );

  const encodedQrStudentAnswers = useMemo(
    () =>
      hasLiveAnalysis && analysis.questionDetails.length > 0
        ? analysis.questionDetails.map((q) => q.studentAnswer || '-').join('')
        : '',
    [hasLiveAnalysis, analysis.questionDetails]
  );

  const encodedQrAnswerKey = useMemo(
    () =>
      hasLiveAnalysis && analysis.questionDetails.length > 0
        ? analysis.questionDetails.map((q) => q.correctAnswer || '-').join('')
        : '',
    [hasLiveAnalysis, analysis.questionDetails]
  );

  const digitalKarneUrl = useMemo(
    () =>
      buildStudentDigitalKarneUrl({
        baseUrl: customQrBaseUrl,
        institutionCode8: effectiveCode8,
        studentNumber: effectiveAnalysisForTemplate.studentNumber,
        studentName: effectiveAnalysisForTemplate.studentName,
        classroom: effectiveAnalysisForTemplate.classroom,
        gradeId: gradeProfile.id,
        isSampleDemo: Boolean(cover.isSampleDemo),
        studentAnswers: encodedQrStudentAnswers,
        answerKey: encodedQrAnswerKey,
        bookletCode: cover.bookletCode,
        examTitle: safeExamTitle,
        penaltyDivisor: analysis.penaltyDivisor,
      }),
    [
      customQrBaseUrl,
      effectiveCode8,
      effectiveAnalysisForTemplate.studentNumber,
      effectiveAnalysisForTemplate.studentName,
      effectiveAnalysisForTemplate.classroom,
      gradeProfile.id,
      cover.isSampleDemo,
      encodedQrStudentAnswers,
      encodedQrAnswerKey,
      cover.bookletCode,
      safeExamTitle,
      analysis.penaltyDivisor,
    ]
  );

  useEffect(() => {
    let active = true;
    QRCode.toDataURL(digitalKarneUrl, {
      width: 320,
      margin: 1,
      errorCorrectionLevel: digitalKarneUrl.length > 180 ? 'L' : 'M',
      color: {
        dark: '#0f172a',
        light: '#ffffff',
      },
    })
      .then((url) => {
        if (active) setQrDataUrl(url);
      })
      .catch(() => {
        if (active) setQrDataUrl('');
      });
    return () => {
      active = false;
    };
  }, [digitalKarneUrl]);

  const [parentPhoneInput, setParentPhoneInput] = useState<string>(studentPhone || '');
  const [latestCoachingInsights, setLatestCoachingInsights] =
    useState<CoachingInsightsReport | null>(null);
  const [quickShareOpen, setQuickShareOpen] = useState<boolean>(false);
  const [quickShareCopied, setQuickShareCopied] = useState<boolean>(false);
  const [whatsappTemplateCopied, setWhatsappTemplateCopied] = useState<boolean>(false);
  const quickShareRef = useRef<HTMLElement | null>(null);
  const [templateMode, setTemplateMode] = useState<ParentMessageTemplateMode>(() =>
    !hasLiveAnalysis && openEndedAnalysis ? 'open-ended-10' : 'auto'
  );
  const [parentMessage, setParentMessage] = useState<string>(() => {
    if (!hasLiveAnalysis && openEndedAnalysis) {
      return buildOpenEndedParentMessage({
        paperAnalysis: openEndedAnalysis,
        academyName: effectiveInstitutionName,
        gradeProfile,
      });
    }
    return buildReportCardParentMessage({
      analysis,
      academyName: effectiveInstitutionName,
      gradeProfile,
      templateMode: 'auto',
      nextStudyEvent,
    });
  });
  const [copiedMessage, setCopiedMessage] = useState<boolean>(false);

  const [showCustomTemplates, setShowCustomTemplates] = useState<boolean>(false);
  const [customTemplates, setCustomTemplates] = useState<CustomParentMessageTemplate[]>(() => {
    try {
      const raw = window.localStorage.getItem(CUSTOM_TPL_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as CustomParentMessageTemplate[];
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch {
      // Ignore storage read error
    }
    return DEFAULT_CUSTOM_PARENT_TEMPLATES;
  });
  const [newTplName, setNewTplName] = useState<string>('');
  const [newTplCategory, setNewTplCategory] =
    useState<CustomParentMessageTemplate['category']>('genel');
  const [newTplBody, setNewTplBody] = useState<string>(
    DEFAULT_CUSTOM_PARENT_TEMPLATES[0].body
  );
  const [customTplStatus, setCustomTplStatus] = useState<string | null>(null);

  useEffect(() => {
    try {
      window.localStorage.setItem(CUSTOM_TPL_STORAGE_KEY, JSON.stringify(customTemplates));
    } catch {
      // Ignore storage quota error
    }
  }, [customTemplates]);

  useEffect(() => {
    setParentPhoneInput(studentPhone || '');
  }, [studentPhone, analysis.studentNumber]);

  useEffect(() => {
    if (!hasLiveAnalysis && openEndedAnalysis) {
      setParentMessage(
        buildOpenEndedParentMessage({
          paperAnalysis: openEndedAnalysis,
          academyName: effectiveInstitutionName,
          gradeProfile,
        })
      );
      return;
    }
    setParentMessage(
      buildReportCardParentMessage({
        analysis,
        academyName: effectiveInstitutionName,
        gradeProfile,
        templateMode,
        nextStudyEvent,
      })
    );
  }, [
    analysis,
    effectiveInstitutionName,
    gradeProfile,
    templateMode,
    hasLiveAnalysis,
    openEndedAnalysis,
    nextStudyEvent,
  ]);

  const handleApplyCustomTemplate = (tpl: CustomParentMessageTemplate) => {
    const rendered = applyCustomParentTemplate({
      templateBody: tpl.body,
      analysis: effectiveAnalysisForTemplate,
      academyName: effectiveInstitutionName,
      gradeProfile,
      nextStudyEvent,
    });
    setParentMessage(rendered);
    setCustomTplStatus(`"${tpl.name}" şablonu mesaja uygulandı.`);
  };

  const handleSaveCustomTemplate = () => {
    const name = newTplName.trim() || `Özel Veli Şablonu (${customTemplates.length + 1})`;
    const body = newTplBody.trim();
    if (!body) return;
    const item: CustomParentMessageTemplate = {
      id: `custom-${Date.now()}`,
      name,
      category: newTplCategory,
      body,
    };
    setCustomTemplates((prev) => [item, ...prev]);
    setNewTplName('');
    handleApplyCustomTemplate(item);
  };

  const handleCopyParentMessage = async () => {
    const ok = await copyTextSafely(parentMessage);
    setCopiedMessage(ok);
    if (ok) {
      setTimeout(() => setCopiedMessage(false), 2200);
    } else {
      setParentPdfNotice('Mesaj panoya kopyalanamadı; metin kutusundan seçip kopyalayabilirsiniz.');
    }
  };

  const handleGenerateAiCoach = async () => {
    setCoachLoading(true);
    setCoachError(null);
    try {
      const resp = await fetch('/api/analysis/ai-coach', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ analysis }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'AI koç yorumu alınamadı');
      onUpdateCoachSummary(data.summary);
    } catch (err) {
      setCoachError(
        err instanceof Error
          ? err.message
          : 'AI servisi geçici olarak yanıt veremedi; yerel koç değerlendirmesi gösteriliyor.'
      );
    } finally {
      setCoachLoading(false);
    }
  };

  const handleDownloadHtmlReport = () => {
    const html = buildStandaloneHtmlReport(analysis, cover);
    const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
    triggerDownload(blob, `Dogruluk-Akademi-Karne-${analysis.studentNumber}.html`);
  };

  const handleDownloadPdfReport = async () => {
    setPdfDownloading(true);
    setParentPdfNotice(null);
    try {
      const pdfBytes = await generateStudentReportCardPdf(analysis, cover, gradeProfile, {
        qrCodeDataUrl: embedQrInPdf ? qrDataUrl : undefined,
        digitalKarneUrl,
      });
      const blob = uint8ArrayToPdfBlob(pdfBytes);
      const filename = buildStudentReportPdfFilename(
        analysis.studentName,
        analysis.studentNumber
      );
      triggerDownload(blob, filename);
      setParentPdfNotice(`${filename} indirildi.`);
    } catch (err) {
      setParentPdfNotice(
        err instanceof Error
          ? `Profesyonel karne PDF oluşturulamadı: ${err.message}`
          : 'Profesyonel karne PDF oluşturulamadı.'
      );
    } finally {
      setPdfDownloading(false);
    }
  };

  const handleDownloadParentReportPdf = async () => {
    setParentPdfDownloading(true);
    setParentPdfNotice(null);
    try {
      const { bytes, filename } = await generateParentInformationReportPdf({
        analysis,
        cover,
        gradeProfile,
        hasLiveAnalysis,
        institutionName: effectiveInstitutionName,
        institutionCode8: effectiveCode8,
        openEndedAnalysis,
        nextStudyEvent,
        parentMessage,
        qrCodeDataUrl: embedQrInPdf ? qrDataUrl : undefined,
        digitalKarneUrl,
      });
      const blob = uint8ArrayToPdfBlob(bytes);
      triggerDownload(blob, filename);
      setParentPdfNotice(`${filename} indirildi.`);
    } catch (err) {
      setParentPdfNotice(
        err instanceof Error
          ? `Veli Bilgilendirme Raporu oluşturulamadı: ${err.message}`
          : 'Veli Bilgilendirme Raporu oluşturulamadı.'
      );
    } finally {
      setParentPdfDownloading(false);
    }
  };

  const handleDownloadBulkKarneParentZip = async () => {
    setBulkZipDownloading(true);
    setBulkZipProgress(null);
    setParentPdfNotice(null);
    try {
      const { blob, filename, studentCount } = await generateBulkKarneAndParentZip({
        summary: institutionScoreSummary,
        activeAnalysis: analysis,
        hasLiveAnalysis,
        cover,
        gradeProfile,
        academyName: effectiveInstitutionName,
        institutionCode8: effectiveCode8,
        examTitle: safeExamTitle,
        publisherName: effectivePublisherName,
        embedQr: embedQrInPdf,
        qrBaseUrl: customQrBaseUrl,
        onProgress: (done, total, stuName) => {
          setBulkZipProgress(`${done}/${total} · ${stuName}`);
        },
      });
      triggerDownload(blob, filename);
      setParentPdfNotice(
        `${filename} (${studentCount} öğrenci için Karne Analizi + Veli Bilgilendirme Raporu + Kurum Puan Listesi) indirildi.`
      );
    } catch (err) {
      setParentPdfNotice(
        err instanceof Error
          ? `Toplu Karne & Veli ZIP arşivi oluşturulamadı: ${err.message}`
          : 'Toplu Karne & Veli ZIP arşivi oluşturulamadı.'
      );
    } finally {
      setBulkZipDownloading(false);
      setBulkZipProgress(null);
    }
  };

  const renderPdfPreview = async (docType: PdfPreviewDocType) => {
    const reqId = ++previewRequestIdRef.current;
    setPreviewDocType(docType);
    setPreviewLoading(true);
    setPreviewError(null);
    try {
      if (docType === 'student' && hasLiveAnalysis) {
        const res = await generateStudentReportCardPdfWithPreview(
          analysis,
          cover,
          gradeProfile,
          {
            qrCodeDataUrl: embedQrInPdf ? qrDataUrl : undefined,
            digitalKarneUrl,
            previewOnly: true,
          }
        );
        if (previewRequestIdRef.current !== reqId) return;
        setPreviewPages(res.pageDataUrls);
        setPreviewFilename(
          buildStudentReportPdfFilename(
            analysis.studentName,
            analysis.studentNumber || 'rapor'
          )
        );
      } else {
        const res = await generateParentInformationReportPdf({
          analysis,
          cover,
          gradeProfile,
          hasLiveAnalysis,
          institutionName: effectiveInstitutionName,
          institutionCode8: effectiveCode8,
          openEndedAnalysis,
          nextStudyEvent,
          parentMessage,
          qrCodeDataUrl: embedQrInPdf ? qrDataUrl : undefined,
          digitalKarneUrl,
          previewOnly: true,
        });
        if (previewRequestIdRef.current !== reqId) return;
        setPreviewPages(res.pageDataUrls);
        setPreviewFilename(res.filename);
      }
    } catch (err) {
      if (previewRequestIdRef.current !== reqId) return;
      setPreviewError(
        err instanceof Error
          ? `PDF önizleme oluşturulamadı: ${err.message}`
          : 'PDF önizleme oluşturulamadı.'
      );
    } finally {
      if (previewRequestIdRef.current === reqId) {
        setPreviewLoading(false);
      }
    }
  };

  const handleOpenPdfPreview = (docType: PdfPreviewDocType = 'parent') => {
    setPreviewOpen(true);
    void renderPdfPreview(docType);
  };

  const handleDownloadFromPreview = async () => {
    if (previewDocType === 'student' && hasLiveAnalysis) {
      await handleDownloadPdfReport();
      return;
    }
    await handleDownloadParentReportPdf();
  };

  const strongestSubject = [...analysis.subjectMetrics].sort(
    (a, b) => b.accuracyPct - a.accuracyPct
  )[0];
  const weakestSubject = [...analysis.subjectMetrics].sort(
    (a, b) => a.accuracyPct - b.accuracyPct
  )[0];
  const criticalTopics = analysis.topicGaps.filter((t) => t.status === 'Kritik Eksik');

  const filteredTopics =
    topicFilter === 'Tümü'
      ? analysis.topicGaps
      : analysis.topicGaps.filter((t) => t.status === topicFilter);

  const matrixSubjects = Array.from(new Set(analysis.topicGaps.map((t) => t.subject)));
  const matrixRows = analysis.topicGaps
    .filter((t) => {
      if (matrixSubject !== 'Tümü' && t.subject !== matrixSubject) return false;
      if (matrixStatus !== 'Tümü' && t.status !== matrixStatus) return false;
      if (matrixSearch.trim()) {
        const q = matrixSearch.trim().toLowerCase();
        return (
          t.topic.toLowerCase().includes(q) ||
          t.gainCode.toLowerCase().includes(q) ||
          t.subject.toLowerCase().includes(q)
        );
      }
      return true;
    })
    .sort((a, b) => {
      if (matrixSort === 'asc') return a.masteryPct - b.masteryPct;
      if (matrixSort === 'desc') return b.masteryPct - a.masteryPct;
      return b.total - a.total;
    });

  const handleDownloadMatrixCsv = () => {
    const rows = [
      'Ders,Konu,KazanimKodu,Soru,Dogru,Yanlis,Bos,BasariYuzdesi,Durum',
      ...matrixRows.map(
        (t) =>
          `"${t.subject}","${t.topic}","${t.gainCode}",${t.total},${t.correct},${t.wrong},${t.blank},${t.masteryPct},"${t.status}"`
      ),
    ].join('\n');
    const blob = new Blob(['\uFEFF' + rows], { type: 'text/csv;charset=utf-8;' });
    triggerDownload(blob, `Konu-Bazli-Kazanim-Matrisi-${analysis.studentNumber}.csv`);
  };

  const maxSubjectTotal = Math.max(1, ...analysis.subjectMetrics.map((s) => s.total));
  const maxTrendScore = Math.max(
    analysis.maxScore,
    ...analysis.historicalTrend.map((h) => h.score)
  );
  const minTrendScore = Math.max(
    0,
    Math.min(...analysis.historicalTrend.map((h) => h.score)) - 30
  );

  const fallbackCoachText = `Merhaba ${analysis.studentName}! ${safeExamTitle} değerlendirmende ${analysis.totalQuestions} soruda ${analysis.totalCorrect} doğru, ${analysis.totalWrong} yanlış ve ${analysis.totalBlank} boş ile ${analysis.totalNet.toFixed(2)} net (${analysis.estimatedScore.toFixed(1)} puan) elde ettin.

En güçlü performansın %${strongestSubject?.accuracyPct ?? 0} doğruluk oranı ile ${strongestSubject?.subject ?? 'Türkçe'} dersinde görülüyor. Buna karşın ${weakestSubject?.subject ?? 'Matematik'} dersinde (%${weakestSubject?.accuracyPct ?? 0}) özellikle ${criticalTopics.slice(0, 2).map((t) => t.topic).join(' ve ') || 'temel kazanım'} başlıklarında ek tekrar gerekiyor.

Haftalık Aksiyon Planı:
1. ${weakestSubject?.subject ?? 'Öncelikli ders'} için her gün 25 dakika kazanım temelli konu özeti ve 20 çözümlü soru çalış.
2. Dikkat hatasından kaçan ${analysis.errorBreakdown['Dikkat Hatası'] ?? 0} kolay soruyu sınav sonunda 5 dakikalık kontrol turuyla geri kazan.
3. Boş bırakılan ${analysis.totalBlank} soru için süre tutarak branş denemesi çöz.
4. Mevcut ivmenle bir sonraki denemede ${analysis.projectedNet.toFixed(1)} net (${analysis.projectedScore.toFixed(1)} puan) bandına ulaşabilirsin.`;

  const last5ChartSummary = useMemo(
    () =>
      buildLast5ExamsChartData(
        examHistory,
        {
          studentNumber: effectiveAnalysisForTemplate.studentNumber,
          studentName: effectiveAnalysisForTemplate.studentName,
        },
        hasLiveAnalysis
          ? {
              hasLiveAnalysis,
              analysis: effectiveAnalysisForTemplate,
              examTitle: safeExamTitle,
              examDate: cover.examDate || new Date().toLocaleDateString('tr-TR'),
              publisherName,
            }
          : undefined
      ),
    [
      examHistory,
      effectiveAnalysisForTemplate,
      hasLiveAnalysis,
      safeExamTitle,
      cover.examDate,
      publisherName,
    ]
  );

  const handleWhatsAppShareTemplateCopy = async () => {
    const nextStudyText = nextStudyEvent
      ? `${nextStudyEvent.date} (${nextStudyEvent.time}) · ${nextStudyEvent.title}`
      : undefined;
    const formatted = buildWhatsAppParentVisualTemplate({
      academyName: effectiveInstitutionName,
      analysis: effectiveAnalysisForTemplate,
      gradeProfile,
      examDate: cover.examDate,
      publisherName,
      last5Summary: last5ChartSummary,
      nextStudyText,
    });
    setParentMessage(formatted);
    const ok = await copyTextSafely(formatted);
    setWhatsappTemplateCopied(ok);
    setParentPdfNotice(
      ok
        ? 'WhatsApp Paylaşım Şablonu öğrenci netleri ve görsel başarı çubuklarıyla panoya kopyalandı.'
        : 'WhatsApp Paylaşım Şablonu hazırlandı; mesaj kutusundan kopyalayıp paylaşabilirsiniz.'
    );
    window.setTimeout(() => setWhatsappTemplateCopied(false), 2600);
  };

  const quickShareSummary = useMemo(
    () =>
      buildQuickShareWhatsAppSummary({
        analysis,
        gradeProfile,
        academyName: effectiveInstitutionName,
        coachingInsights: latestCoachingInsights,
      }),
    [analysis, gradeProfile, effectiveInstitutionName, latestCoachingInsights]
  );

  const quickShareWhatsAppHref = buildWhatsAppHref(
    parentPhoneInput,
    quickShareSummary.text
  );

  const handleQuickShareTrigger = async () => {
    setParentMessage(quickShareSummary.text);
    setQuickShareOpen(true);
    const ok = await copyTextSafely(quickShareSummary.text);
    setQuickShareCopied(ok);
    window.setTimeout(() => {
      quickShareRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 60);
    window.setTimeout(() => setQuickShareCopied(false), 2600);
  };

  const whatsappHref = buildWhatsAppHref(parentPhoneInput, parentMessage);
  const smsHref = buildSmsHref(parentPhoneInput, parentMessage);

  return (
    <div className="space-y-6">
      {/* Header + Export Actions */}
      <div className="surface-card rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-4 min-w-0">
          {hasLiveAnalysis ? (
            <DynamicAchievementBadge
              rank={analysis.academyRank <= 3 ? analysis.academyRank : null}
              successPct={successPct}
              scoreDelta={scoreDelta}
              netDelta={netDelta}
              size="md"
              showLabel
            />
          ) : (
            <div className="surface-alt rounded-xl px-3.5 py-2 text-xs font-bold shrink-0" style={{ color: 'var(--text-secondary)' }}>
              Deneme Bekleniyor
            </div>
          )}
          <div className="min-w-0">
            <h2 className="text-xl font-bold">
              5 Çeşit Analiz Karnesi & 3 Çeşit Detaylı Sınav Analizi
            </h2>
            <p className="text-sm mt-0.5 truncate" style={{ color: 'var(--text-secondary)' }}>
              {analysis.studentName
                ? `${analysis.studentName} (${analysis.studentNumber || '—'}) · ${gradeProfile.shortLabel} (${gradeProfile.optionCount} Şık) · ${analysis.classroom} · ${safeExamTitle}`
                : `${effectiveInstitutionName} · ${gradeProfile.shortLabel} (${gradeProfile.optionCount} Şık) · Henüz öğrenci seçilmedi`}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => void handleWhatsAppShareTemplateCopy()}
            data-testid="whatsapp-share-template-btn"
            title="Öğrencinin netlerini, ders başarı çubuklarını ve son 5 deneme grafiğini doğrudan WhatsApp mesaj şablonu olarak kopyala"
            className="btn-3d px-3.5 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
          >
            {whatsappTemplateCopied ? (
              <>
                <Check className="w-4 h-4" aria-hidden="true" />
                <span>WhatsApp Şablonu Kopyalandı</span>
              </>
            ) : (
              <>
                <Copy className="w-4 h-4" aria-hidden="true" />
                <span>WhatsApp Paylaşım Şablonu</span>
              </>
            )}
          </button>
          <button
            type="button"
            onClick={handleQuickShareTrigger}
            data-testid="reports-quick-share-btn"
            title="Öğrenci sonuçlarını, güçlü yönlerini ve Coaching Insights çalışma odak alanını WhatsApp uyumlu özet olarak oluştur"
            className="btn-3d-secondary px-3.5 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Share2 className="w-4 h-4" aria-hidden="true" />
            <span>Hızlı Paylaş (WhatsApp)</span>
          </button>
          <button
            type="button"
            onClick={() => handleOpenPdfPreview('parent')}
            data-testid="reports-pdf-preview-btn"
            title="PDF raporunu indirmeden önce tüm sayfalarını ve QR kodunu ekranda canlı önizle"
            className="btn-3d-secondary px-3.5 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Eye className="w-4 h-4" aria-hidden="true" />
            <span>PDF Önizleme</span>
          </button>
          <button
            type="button"
            disabled={parentPdfDownloading}
            onClick={handleDownloadParentReportPdf}
            data-testid="reports-parent-pdf-download-btn"
            title="Öğrencinin sınav sonuçlarını, ders başarılarını, konu eksiklerini, gelişim çizelgesini ve etüt planını kapsamlı PDF olarak indir"
            className="px-4 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer bg-emerald-600 hover:bg-emerald-700 text-white shadow-sm transition-colors disabled:opacity-60"
          >
            {parentPdfDownloading ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                <span>Rapor Hazırlanıyor...</span>
              </>
            ) : (
              <>
                <FileDown className="w-4 h-4" aria-hidden="true" />
                <span>Veli Bilgilendirme Raporu</span>
              </>
            )}
          </button>
          {hasLiveAnalysis && (
            <>
              <button
                type="button"
                disabled={pdfDownloading}
                onClick={handleDownloadPdfReport}
                className="btn-3d px-4 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
              >
                {pdfDownloading ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                    <span>PDF Hazırlanıyor...</span>
                  </>
                ) : (
                  <>
                    <FileDown className="w-4 h-4" aria-hidden="true" />
                    <span>Profesyonel Karne Analizi (PDF) İndir</span>
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={handleDownloadHtmlReport}
                className="btn-3d-secondary px-3.5 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <FileDown className="w-4 h-4" aria-hidden="true" />
                <span>Karneleri HTML İndir</span>
              </button>
              <button
                type="button"
                disabled={exportBusy}
                onClick={onDownloadZip}
                className="btn-3d-secondary px-4 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
              >
                {exportBusy ? (
                  <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                ) : (
                  <Archive className="w-4 h-4" aria-hidden="true" />
                )}
                <span>{exportBusy ? 'ZIP Hazırlanıyor...' : 'Tam ZIP Paketi İndir'}</span>
              </button>
            </>
          )}
          <button
            type="button"
            disabled={
              bulkZipDownloading ||
              (!hasLiveAnalysis && institutionScoreSummary.totalStudents === 0)
            }
            onClick={() => void handleDownloadBulkKarneParentZip()}
            data-testid="reports-bulk-karne-parent-zip-btn"
            title="Kurumdaki tüm öğrenciler için Karne Analizi PDF ve Veli Bilgilendirme PDF raporlarını tek ZIP dosyasında indir"
            className="btn-3d px-4 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
          >
            {bulkZipDownloading ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                <span>{bulkZipProgress ? `ZIP (${bulkZipProgress})` : 'Toplu ZIP Hazırlanıyor...'}</span>
              </>
            ) : (
              <>
                <Archive className="w-4 h-4" aria-hidden="true" />
                <span>Toplu Karne &amp; Veli PDF (ZIP)</span>
              </>
            )}
          </button>
          {onOpenWeeklyList && (
            <button
              type="button"
              onClick={onOpenWeeklyList}
              className="btn-3d-secondary px-3.5 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <TrendingUp className="w-4 h-4" aria-hidden="true" />
              <span>Haftalık Liste & Karşılaştırma</span>
            </button>
          )}
        </div>
      </div>
      {parentPdfNotice && (
        <div
          className="surface-alt rounded-xl px-4 py-2.5 text-xs font-semibold flex items-center justify-between gap-2 border"
          style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
          data-testid="reports-parent-pdf-notice"
        >
          <span>{parentPdfNotice}</span>
          <button
            type="button"
            onClick={() => setParentPdfNotice(null)}
            className="text-xs font-bold opacity-75 hover:opacity-100 cursor-pointer"
          >
            Kapat
          </button>
        </div>
      )}

      {quickShareOpen && (
        <section
          ref={quickShareRef}
          aria-label="Hızlı WhatsApp Paylaşım Özeti"
          data-testid="quick-share-preview-card"
          className="surface-card rounded-xl p-4 space-y-3 border scroll-mt-24"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <Share2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
              <h3 className="text-sm font-extrabold">
                WhatsApp Hızlı Paylaşım Özeti
              </h3>
              <span
                className="text-[11px] font-semibold"
                style={{ color: 'var(--text-secondary)' }}
              >
                {quickShareSummary.usedGeminiInsights
                  ? '· Gemini Coaching Insights odak alanı dahil'
                  : '· Kazanım analizinden otomatik odak alanı dahil'}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                data-testid="quick-share-copy-btn"
                onClick={async () => {
                  const ok = await copyTextSafely(quickShareSummary.text);
                  setQuickShareCopied(ok);
                  if (ok) {
                    window.setTimeout(() => setQuickShareCopied(false), 2200);
                  } else {
                    setParentPdfNotice('Özet metni panoya kopyalanamadı; alttaki alandan kopyalayabilirsiniz.');
                  }
                }}
                className="btn-3d-secondary px-3 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap cursor-pointer inline-flex items-center gap-1.5"
              >
                {quickShareCopied ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                    <span>Kopyalandı</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Özeti Kopyala</span>
                  </>
                )}
              </button>
              <a
                href={quickShareWhatsAppHref}
                target="_blank"
                rel="noopener noreferrer"
                data-testid="quick-share-whatsapp-link"
                className="px-3.5 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap bg-emerald-600 hover:bg-emerald-700 text-white inline-flex items-center gap-1.5"
              >
                <Send className="w-3.5 h-3.5" aria-hidden="true" />
                <span>WhatsApp ile Gönder</span>
              </a>
              <button
                type="button"
                onClick={() => setQuickShareOpen(false)}
                className="btn-3d-secondary px-2.5 py-1.5 rounded-lg text-xs font-bold cursor-pointer"
              >
                Kapat
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
            <div className="surface-alt rounded-lg p-3 border" style={{ borderColor: 'var(--border-subtle)' }}>
              <div className="font-extrabold text-emerald-700 dark:text-emerald-300 mb-1">
                Güçlü Yönler
              </div>
              <p style={{ color: 'var(--text-secondary)' }}>{quickShareSummary.strengthsText}</p>
            </div>
            <div className="surface-alt rounded-lg p-3 border" style={{ borderColor: 'var(--border-subtle)' }}>
              <div className="font-extrabold mb-1" style={{ color: 'var(--accent-primary)' }}>
                Çalışma Odak Alanı (Coaching Insights)
              </div>
              <p style={{ color: 'var(--text-secondary)' }}>{quickShareSummary.focusAreaText}</p>
            </div>
          </div>

          <pre
            data-testid="quick-share-generated-text"
            className="surface-alt rounded-lg p-3 text-xs whitespace-pre-wrap font-sans leading-relaxed border"
            style={{ borderColor: 'var(--border-subtle)' }}
          >
            {quickShareSummary.text}
          </pre>
        </section>
      )}

      {!hasLiveAnalysis && !openEndedAnalysis && (
        <div
          className="surface-card rounded-xl p-6 flex flex-wrap items-center justify-between gap-4 border"
          style={{ borderColor: 'var(--border-subtle)' }}
          data-testid="reports-empty-exam-banner"
        >
          <div className="space-y-1.5 min-w-0 max-w-2xl">
            <div className="text-base font-extrabold">
              Henüz Deneme / Optik Okuma Yapılmadı
            </div>
            <p className="text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
              {analysis.studentName
                ? `${analysis.studentName} için henüz optik okuma veya açık uçlu kağıt değerlendirmesi yapılmadı. Optik Okuma sekmesinden cevap kağıdı okutulduğunda net, puan, 5 çeşit karne ve otomatik veli mesajı burada güncellenir.`
                : `${effectiveInstitutionName} kurumunda henüz deneme değerlendirmesi yapılmadı. Aşağıdaki Veli Mesaj Şablonları önizlemesinden yararlanabilir veya Genel Bakış’tan bir öğrenci seçip Optik Okuma başlatabilirsiniz.`}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {onOpenOpenEndedTab && (
              <button
                type="button"
                onClick={onOpenOpenEndedTab}
                className="btn-3d-secondary px-4 py-2.5 rounded-xl text-xs font-bold shrink-0 cursor-pointer"
              >
                10 Soruluk Açık Uçlu Kağıt Analizi
              </button>
            )}
            {onOpenOmr && (
              <button
                type="button"
                onClick={onOpenOmr}
                className="btn-3d px-4 py-2.5 rounded-xl text-xs font-bold shrink-0 cursor-pointer"
              >
                Optik Okumaya Git
              </button>
            )}
          </div>
        </div>
      )}

      {openEndedAnalysis && (
        <div
          className="surface-card rounded-xl p-5 flex flex-wrap items-center justify-between gap-4 border"
          style={{ borderColor: 'var(--border-subtle)' }}
          data-testid="reports-open-ended-summary"
        >
          <div className="space-y-1 min-w-0 max-w-2xl">
            <div className="flex flex-wrap items-center gap-2">
              <FileText className="w-4 h-4 text-emerald-600" aria-hidden="true" />
              <span className="text-sm font-extrabold">
                10 Soruluk Açık Uçlu Kağıt Analizi Sonucu
              </span>
              <span className="text-xs font-mono-num font-bold text-emerald-700 dark:text-emerald-300">
                · {openEndedAnalysis.totalScore} / {openEndedAnalysis.maxTotalScore} (%{openEndedAnalysis.successPct})
              </span>
              <span className="text-xs font-bold" style={{ color: 'var(--accent-primary)' }}>
                · {openEndedAnalysis.developmentStatus}
              </span>
            </div>
            <p className="text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
              {openEndedAnalysis.studentName} ({gradeProfile.shortLabel}) · {openEndedAnalysis.overallFeedback}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() =>
                setParentMessage(
                  buildOpenEndedParentMessage({
                    paperAnalysis: openEndedAnalysis,
                    academyName: effectiveInstitutionName,
                    gradeProfile,
                  })
                )
              }
              className="btn-3d-secondary px-3 py-2 rounded-xl text-xs font-bold cursor-pointer"
            >
              Açık Uçlu Sonucunu Mesaja Çek
            </button>
            {onOpenOpenEndedTab && (
              <button
                type="button"
                onClick={onOpenOpenEndedTab}
                className="btn-3d px-3.5 py-2 rounded-xl text-xs font-bold cursor-pointer"
              >
                Kağıt Analiz Detayını Aç
              </button>
            )}
          </div>
        </div>
      )}

      <section aria-labelledby="karne-veli-mesaj-title" className="surface-card rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-lg bg-emerald-600 text-white flex items-center justify-center shrink-0">
              <MessageSquare className="w-4 h-4" aria-hidden="true" />
            </div>
            <div>
              <h3 id="karne-veli-mesaj-title" className="text-base font-bold">
                Veli Mesaj Şablonları (WhatsApp &amp; SMS)
              </h3>
              <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                {effectiveInstitutionName} · {effectiveAnalysisForTemplate.studentName || 'Öğrenci'} ({gradeProfile.shortLabel}) netleri, konu eksikleri ve sonraki etüt tarihi otomatik çekilir
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Otomatik Veli Mesaj Şablonları">
            {REPORT_CARD_MESSAGE_TEMPLATES.map((tpl) => {
              const active = templateMode === tpl.id;
              return (
                <button
                  key={tpl.id}
                  type="button"
                  aria-pressed={active}
                  data-testid={`whatsapp-template-btn-${tpl.id}`}
                  onClick={() => {
                    setTemplateMode(tpl.id);
                    if (tpl.id === 'open-ended-10' && openEndedAnalysis) {
                      setParentMessage(
                        buildOpenEndedParentMessage({
                          paperAnalysis: openEndedAnalysis,
                          academyName: effectiveInstitutionName,
                          gradeProfile,
                        })
                      );
                    }
                  }}
                  className={`px-2.5 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer ${
                    active ? 'btn-3d' : 'btn-3d-secondary'
                  }`}
                >
                  {tpl.label}
                </button>
              );
            })}
            <button
              type="button"
              onClick={() => setShowCustomTemplates((v) => !v)}
              data-testid="custom-parent-template-toggle"
              className={`px-2.5 py-1.5 rounded-lg text-xs font-bold inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer ${
                showCustomTemplates ? 'btn-3d' : 'btn-3d-secondary'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Özel Şablonlar ({customTemplates.length})</span>
            </button>
            <a
              href={whatsappHref}
              target="_blank"
              rel="noopener noreferrer"
              data-testid="karne-template-share-btn"
              title="Öğrenci netlerini, konu eksiklerini ve bir sonraki etüt tarihini WhatsApp ile paylaş"
              onClick={() => {
                if (!parentMessage.trim()) {
                  setParentMessage(
                    buildReportCardParentMessage({
                      analysis,
                      academyName: effectiveInstitutionName,
                      gradeProfile,
                      templateMode,
                      nextStudyEvent,
                    })
                  );
                }
              }}
              className="px-3.5 py-1.5 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 bg-emerald-600 hover:bg-emerald-700 text-white shadow-sm transition-colors"
            >
              <Share2 className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Paylaş</span>
            </a>
          </div>
        </div>

        {showCustomTemplates && (
          <div
            className="surface-alt rounded-xl p-4 space-y-3 border"
            style={{ borderColor: 'var(--border-subtle)' }}
            data-testid="custom-parent-template-panel"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="text-xs font-extrabold">
                  Kayıtlı & Özel Veli Mesaj Şablonları
                </div>
                <p className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                  Hazır veya kendi kaydettiğiniz şablona tıklayın; öğrenci puanı, sınıf düzeyi ve gelişim durumu otomatik yerleşir.
                </p>
              </div>
              {customTplStatus && (
                <span className="text-[11px] font-bold text-emerald-700 dark:text-emerald-300">
                  {customTplStatus}
                </span>
              )}
            </div>

            <div className="flex flex-wrap gap-2">
              {customTemplates.map((tpl) => (
                <div
                  key={tpl.id}
                  className="surface-card rounded-lg px-2.5 py-1.5 inline-flex items-center gap-2 border"
                  style={{ borderColor: 'var(--border-subtle)' }}
                >
                  <button
                    type="button"
                    data-testid={`custom-tpl-apply-${tpl.id}`}
                    onClick={() => handleApplyCustomTemplate(tpl)}
                    className="text-xs font-bold hover:underline cursor-pointer"
                  >
                    {tpl.name}
                  </button>
                  {tpl.id.startsWith('custom-') && (
                    <button
                      type="button"
                      aria-label={`${tpl.name} şablonunu sil`}
                      onClick={() =>
                        setCustomTemplates((prev) => prev.filter((item) => item.id !== tpl.id))
                      }
                      className="text-rose-600 hover:text-rose-700 cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" aria-hidden="true" />
                    </button>
                  )}
                </div>
              ))}
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 pt-2 border-t" style={{ borderColor: 'var(--border-subtle)' }}>
              <div className="lg:col-span-4 space-y-2">
                <label className="block text-[11px] font-bold">
                  <span style={{ color: 'var(--text-secondary)' }}>Yeni Şablon Adı</span>
                  <input
                    type="text"
                    value={newTplName}
                    onChange={(e) => setNewTplName(e.target.value)}
                    placeholder="Örn: 5. Sınıf Matematik Yazılı Tebriği"
                    data-testid="custom-tpl-name-input"
                    className="mt-1 w-full rounded-lg px-2.5 py-1.5 text-xs surface-card border"
                    style={{ borderColor: 'var(--border-subtle)' }}
                  />
                </label>
                <label className="block text-[11px] font-bold">
                  <span style={{ color: 'var(--text-secondary)' }}>Kategori</span>
                  <select
                    value={newTplCategory}
                    onChange={(e) =>
                      setNewTplCategory(
                        e.target.value as CustomParentMessageTemplate['category']
                      )
                    }
                    className="mt-1 w-full rounded-lg px-2.5 py-1.5 text-xs surface-card border"
                    style={{ borderColor: 'var(--border-subtle)' }}
                  >
                    <option value="genel">Genel Bilgilendirme</option>
                    <option value="yazili-20">20 Soruluk Yazılıya Hazırlık</option>
                    <option value="acik-uclu-10">10 Soruluk Açık Uçlu Kağıt</option>
                    <option value="etut">Etüt & Destek Planı</option>
                  </select>
                </label>
                <div className="flex flex-wrap gap-1 pt-1">
                  {['{ogrenci}', '{sinif}', '{net}', '{netler}', '{puan}', '{durum}', '{eksik}', '{etut}'].map(
                    (ph) => (
                      <button
                        key={ph}
                        type="button"
                        onClick={() => setNewTplBody((b) => `${b} ${ph}`)}
                        className="px-1.5 py-0.5 rounded surface-card text-[10px] font-mono-num font-bold cursor-pointer border"
                        style={{ borderColor: 'var(--border-subtle)' }}
                      >
                        +{ph}
                      </button>
                    )
                  )}
                </div>
              </div>
              <div className="lg:col-span-8 space-y-2">
                <label className="block text-[11px] font-bold">
                  <span style={{ color: 'var(--text-secondary)' }}>
                    Şablon Metni (Değişkenler: {'{ogrenci}'}, {'{kurum}'}, {'{sinif}'}, {'{sinav}'}, {'{net}'}, {'{netler}'}, {'{puan}'}, {'{basari}'}, {'{durum}'}, {'{guclu}'}, {'{eksik}'}, {'{etut}'})
                  </span>
                  <textarea
                    rows={4}
                    value={newTplBody}
                    onChange={(e) => setNewTplBody(e.target.value)}
                    data-testid="custom-tpl-body-input"
                    className="mt-1 w-full rounded-lg p-2.5 text-xs surface-card border"
                    style={{ borderColor: 'var(--border-subtle)' }}
                  />
                </label>
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={handleSaveCustomTemplate}
                    data-testid="custom-tpl-save-btn"
                    className="btn-3d px-3.5 py-1.5 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Şablonu Kaydet ve Mesaja Uygula</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          <div className="lg:col-span-4 space-y-3">
            <label className="block text-xs font-semibold">
              <span style={{ color: 'var(--text-secondary)' }}>Veli WhatsApp Numarası</span>
              <input
                type="tel"
                value={parentPhoneInput}
                onChange={(e) => setParentPhoneInput(e.target.value)}
                placeholder="05XX XXX XX XX"
                aria-label="Karne Veli WhatsApp Numarası"
                className="mt-1 w-full rounded-lg px-3 py-2 text-xs font-mono-num surface-alt border"
                style={{ borderColor: 'var(--border-subtle)' }}
              />
            </label>

            <div
              className="surface-alt rounded-lg p-3 text-[11px] space-y-1.5"
              style={{ color: 'var(--text-secondary)' }}
              data-testid="karne-template-auto-summary"
            >
              <div className="font-bold" style={{ color: 'var(--text-primary)' }}>
                Mesaja Çekilen Analiz Özeti:
              </div>
              <div>Kurum: {effectiveInstitutionName}</div>
              <div>
                Öğrenci &amp; Sınıf: {effectiveAnalysisForTemplate.studentName || 'Öğrenci'} ·{' '}
                {gradeProfile.shortLabel}
              </div>
              {hasLiveAnalysis ? (
                <>
                  <div className="font-mono-num">
                    Toplam Net: {analysis.totalNet.toFixed(2)} Net · {analysis.estimatedScore.toFixed(1)} Puan (%
                    {successPct})
                  </div>
                  <div className="font-mono-num">
                    Kurum Sırası: <strong>{analysis.academyRank}. / {analysis.academySize}</strong> · Sınıf Sırası ({analysis.classroom}): <strong>{analysis.classRank}. / {analysis.classSize}</strong>
                  </div>
                  <div>Ders Netleri: {subjectNetsSummary}</div>
                  <div>Gelişim Durumu: <strong style={{ color: 'var(--accent-primary)' }}>{developmentStatus}</strong></div>
                </>
              ) : openEndedAnalysis ? (
                <>
                  <div className="font-mono-num">
                    Açık Uçlu Not: {openEndedAnalysis.totalScore} / {openEndedAnalysis.maxTotalScore} Puan (%
                    {openEndedAnalysis.successPct})
                  </div>
                  <div>
                    Gelişim Durumu:{' '}
                    <strong style={{ color: 'var(--accent-primary)' }}>
                      {openEndedAnalysis.developmentStatus}
                    </strong>
                  </div>
                </>
              ) : (
                <>
                  <div className="font-mono-num">
                    Toplam Net: 0.00 Net · Henüz sınav değerlendirilmedi
                  </div>
                  <div>Optik değerlendirme yapıldığında gerçek netler otomatik güncellenir.</div>
                </>
              )}
              <div>
                Konu Eksikleri:{' '}
                <strong style={{ color: 'var(--text-primary)' }}>
                  {hasLiveAnalysis || openEndedAnalysis
                    ? topicGapsSummaryList.join(', ') || 'Belirgin konu eksiği bulunmamaktadır'
                    : 'Henüz deneme yapılmadığı için konu eksiği yok'}
                </strong>
              </div>
              <div className="flex items-start gap-1.5 pt-0.5">
                <CalendarClock
                  className="w-3.5 h-3.5 shrink-0 mt-0.5"
                  style={{ color: 'var(--accent-primary)' }}
                  aria-hidden="true"
                />
                <span>
                  Bir Sonraki Etüt Tarihi:{' '}
                  <strong style={{ color: 'var(--text-primary)' }}>
                    {nextStudyEvent
                      ? nextStudyEvent.summaryLine
                      : 'Planlanacak (Eğitim Takvimi üzerinden)'}
                  </strong>
                </span>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  if (!hasLiveAnalysis && openEndedAnalysis) {
                    setParentMessage(
                      buildOpenEndedParentMessage({
                        paperAnalysis: openEndedAnalysis,
                        academyName: effectiveInstitutionName,
                        gradeProfile,
                      })
                    );
                    return;
                  }
                  setParentMessage(
                    buildReportCardParentMessage({
                      analysis,
                      academyName: effectiveInstitutionName,
                      gradeProfile,
                      templateMode,
                      nextStudyEvent,
                    })
                  );
                }}
                className="btn-3d-secondary px-3 py-2 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Yenile</span>
              </button>

              <button
                type="button"
                onClick={handleCopyParentMessage}
                className="btn-3d-secondary px-3 py-2 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                {copiedMessage ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-600" aria-hidden="true" />
                    <span>Kopyalandı</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Kopyala</span>
                  </>
                )}
              </button>

              <a
                href={smsHref}
                className="btn-3d-secondary px-3 py-2 rounded-lg text-xs font-bold inline-flex items-center gap-1.5"
              >
                <Smartphone className="w-3.5 h-3.5" aria-hidden="true" />
                <span>SMS</span>
              </a>

              <a
                href={whatsappHref}
                target="_blank"
                rel="noopener noreferrer"
                data-testid="karne-send-to-parent-btn"
                className="px-4 py-2 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 bg-emerald-600 hover:bg-emerald-700 text-white shadow-sm transition-colors"
              >
                <Send className="w-3.5 h-3.5" aria-hidden="true" />
                <span>WhatsApp ile Paylaş</span>
              </a>

              <button
                type="button"
                disabled={parentPdfDownloading}
                onClick={handleDownloadParentReportPdf}
                data-testid="karne-parent-pdf-download-btn"
                className="btn-3d-secondary px-3 py-2 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
              >
                {parentPdfDownloading ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <FileDown className="w-3.5 h-3.5" aria-hidden="true" />
                )}
                <span>Veli Raporu (PDF)</span>
              </button>
            </div>
          </div>

          <div className="lg:col-span-8 space-y-3">
            <KarneTrendSparkline
              historicalTrend={
                hasLiveAnalysis
                  ? analysis.historicalTrend
                  : openEndedAnalysis
                  ? [
                      ...(examHistory.length > 0 ? analysis.historicalTrend.slice(0, 4) : []),
                      {
                        examName: openEndedAnalysis.examTitle || 'Açık Uçlu Sınav',
                        date: new Date().toLocaleDateString('tr-TR'),
                        net: Number((openEndedAnalysis.totalScore / 10).toFixed(2)),
                        score: openEndedAnalysis.totalScore,
                        academyAvgNet: Number((openEndedAnalysis.totalScore / 10).toFixed(2)),
                      },
                    ]
                  : []
              }
              gradeProfile={gradeProfile}
              studentName={effectiveAnalysisForTemplate.studentName}
            />

            <label className="block text-xs font-semibold">
              <span style={{ color: 'var(--text-secondary)' }}>Düzenlenebilir Veli Mesaj Metni</span>
              <textarea
                rows={7}
                value={parentMessage}
                onChange={(e) => setParentMessage(e.target.value)}
                aria-label="Karne Veli Mesaj Metni"
                data-testid="karne-parent-message-textarea"
                className="mt-1 w-full rounded-xl p-3.5 text-xs leading-relaxed surface-alt border"
                style={{ borderColor: 'var(--border-subtle)' }}
              />
            </label>
          </div>
        </div>
      </section>

      <DigitalKarneQrCard
        studentName={effectiveAnalysisForTemplate.studentName || 'Kayıtlı Öğrenci'}
        studentNumber={effectiveAnalysisForTemplate.studentNumber || '—'}
        classroom={effectiveAnalysisForTemplate.classroom || gradeProfile.shortLabel}
        gradeShortLabel={gradeProfile.shortLabel}
        institutionName={effectiveInstitutionName}
        institutionCode8={effectiveCode8}
        digitalKarneUrl={digitalKarneUrl}
        qrDataUrl={qrDataUrl}
        customBaseUrl={customQrBaseUrl}
        embedQrInPdf={embedQrInPdf}
        onChangeCustomBaseUrl={setCustomQrBaseUrl}
        onToggleEmbedQrInPdf={setEmbedQrInPdf}
        onOpenPreviewModal={() => handleOpenPdfPreview('parent')}
      />

      <StudentLast5LineChart
        examHistory={examHistory}
        analysis={analysis}
        hasLiveAnalysis={hasLiveAnalysis}
        examTitle={safeExamTitle}
        examDate={cover.examDate}
        publisherName={publisherName}
        onOpenOmr={onOpenOmr}
      />

      <InstitutionScoreHistogramChart
        summary={institutionScoreSummary}
        activeStudentName={analysis.studentName}
        activeStudentScore={analysis.estimatedScore}
        hasLiveAnalysis={hasLiveAnalysis}
        onOpenOmr={onOpenOmr}
        onOpenWeeklyList={onOpenWeeklyList}
      />

      <KurumPuanListesiPanel
        summary={institutionScoreSummary}
        academyName={effectiveInstitutionName}
        institutionCode8={effectiveCode8}
        gradeProfile={gradeProfile}
        cover={cover}
        examTitle={safeExamTitle}
        publisherName={effectivePublisherName}
        bulkZipBusy={bulkZipDownloading}
        onDownloadBulkZip={handleDownloadBulkKarneParentZip}
        onRestoreExamRecord={onRestoreExamRecord}
      />

      <ReportsAnalysisChart
        analysis={analysis}
        gradeProfile={gradeProfile}
        hasLiveAnalysis={hasLiveAnalysis}
        openEndedAnalysis={openEndedAnalysis}
        institutionName={effectiveInstitutionName}
        onOpenOmr={onOpenOmr}
      />

      <MultiExamComparativeChart
        analysis={analysis}
        hasLiveAnalysis={hasLiveAnalysis}
        openEndedAnalysis={openEndedAnalysis}
        isSamplePreview={Boolean(cover.isSampleDemo)}
        onOpenOmr={onOpenOmr}
      />

      <SubjectBreakdownSection
        analysis={analysis}
        hasLiveAnalysis={hasLiveAnalysis}
        onScheduleRemedial={onScheduleRemedial}
        onOpenOmr={onOpenOmr}
      />

      <CoachingInsightsPanel
        analysis={analysis}
        gradeProfile={gradeProfile}
        hasLiveAnalysis={hasLiveAnalysis}
        penaltyDivisor={analysis.penaltyDivisor}
        weeklyEntries={weeklyEntries}
        weeklyQuestionCount={weeklyQuestionCount}
        onScheduleRemedial={onScheduleRemedial}
        onApplyCoachNote={onUpdateCoachSummary}
        onInsightsChange={setLatestCoachingInsights}
        onQuickShare={handleQuickShareTrigger}
        onOpenOmr={onOpenOmr}
      />

      {!hasLiveAnalysis ? null : (
      <>

      {isSingleSubjectAnalysis(analysis) && (
        <SingleSubjectKarneSection
          analysis={analysis}
          gradeProfile={gradeProfile}
          onScheduleTopicStudy={onScheduleRemedial}
        />
      )}

      {/* 3 FARKLI DETAYLI ANALİZ KARTI (Ders Bazlı Başarı, Konu Analizi, Zaman Yönetimi) */}
      <section aria-label="3 Farklı Detaylı Analiz Kartı" className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {/* Kart 1: Ders Bazlı Başarı */}
        <article className="surface-card rounded-xl p-5 flex flex-col justify-between gap-4">
          <div>
            <div className="flex items-center justify-between gap-2 mb-3">
              <div className="flex items-center gap-2">
                <BarChart3 className="w-4 h-4" style={{ color: 'var(--chart-1)' }} aria-hidden="true" />
                <h3 className="text-sm font-bold">1. Ders Bazlı Başarı Kartı</h3>
              </div>
              <span className="text-xs font-mono-num font-bold" style={{ color: 'var(--accent-primary)' }}>
                {analysis.totalNet.toFixed(1)} Net
              </span>
            </div>

            <div className="space-y-2.5">
              {analysis.subjectMetrics.slice(0, 5).map((s) => (
                <div key={s.subject} className="space-y-1">
                  <div className="flex justify-between text-xs">
                    <span className="font-semibold truncate max-w-[150px]">{s.subject}</span>
                    <span className="font-mono-num">
                      <strong>{s.net.toFixed(1)}</strong>/{s.total} (%{s.accuracyPct})
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-black/10 dark:bg-white/10 overflow-hidden">
                    <div
                      className="h-full rounded-full transition-all"
                      style={{ width: `${s.accuracyPct}%`, backgroundColor: 'var(--chart-1)' }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="surface-alt rounded-lg p-3 text-xs flex justify-between items-center">
            {analysis.subjectMetrics.length <= 1 ? (
              <>
                <span style={{ color: 'var(--text-secondary)' }}>Odak Ders Kapsamı:</span>
                <span className="font-bold truncate max-w-[190px]">
                  {analysis.subjectMetrics[0]?.subject ?? 'Tek Ders'} ({analysis.totalQuestions} Soru)
                </span>
              </>
            ) : (
              <>
                <span style={{ color: 'var(--text-secondary)' }}>En Güçlü / Öncelikli:</span>
                <span className="font-bold truncate max-w-[170px]">
                  {strongestSubject?.subject} / {weakestSubject?.subject}
                </span>
              </>
            )}
          </div>
        </article>

        {/* Kart 2: Konu Analizi */}
        <article className="surface-card rounded-xl p-5 flex flex-col justify-between gap-4">
          {(() => {
            const mastered = analysis.topicGaps.filter((t) => t.status === 'Tam Hakimiyet').length;
            const developing = analysis.topicGaps.filter((t) => t.status === 'Geliştirilmeli').length;
            const critical = analysis.topicGaps.filter((t) => t.status === 'Kritik Eksik').length;
            const totalT = Math.max(1, analysis.topicGaps.length);
            const masteredPct = Math.round((mastered / totalT) * 100);
            const r = 28;
            const circ = 2 * Math.PI * r;
            const dash = (masteredPct / 100) * circ;

            return (
              <>
                <div>
                  <div className="flex items-center justify-between gap-2 mb-3">
                    <div className="flex items-center gap-2">
                      <Target className="w-4 h-4" style={{ color: 'var(--chart-3)' }} aria-hidden="true" />
                      <h3 className="text-sm font-bold">2. Konu Analizi Kartı</h3>
                    </div>
                    <span className="text-xs font-mono-num font-bold" style={{ color: 'var(--chart-3)' }}>
                      {totalT} Kazanım
                    </span>
                  </div>

                  <div className="flex items-center gap-4 mb-3">
                    <svg width="72" height="72" viewBox="0 0 72 72" className="shrink-0" aria-label="Konu hakimiyeti">
                      <circle cx="36" cy="36" r={r} fill="none" stroke="currentColor" strokeOpacity="0.12" strokeWidth="8" />
                      <circle
                        cx="36"
                        cy="36"
                        r={r}
                        fill="none"
                        stroke="var(--chart-3)"
                        strokeWidth="8"
                        strokeDasharray={`${dash} ${circ}`}
                        strokeLinecap="round"
                        transform="rotate(-90 36 36)"
                      />
                      <text x="36" y="40" textAnchor="middle" fontSize="13" fontWeight="800" fill="currentColor">
                        %{masteredPct}
                      </text>
                    </svg>
                    <div className="space-y-1 text-xs">
                      <div>Tam Hakimiyet: <strong className="font-mono-num text-emerald-600 dark:text-emerald-400">{mastered} konu</strong></div>
                      <div>Geliştirilmeli: <strong className="font-mono-num text-amber-600 dark:text-amber-400">{developing} konu</strong></div>
                      <div>Kritik Eksik: <strong className="font-mono-num text-rose-600 dark:text-rose-400">{critical} konu</strong></div>
                    </div>
                  </div>
                </div>

                <div className="surface-alt rounded-lg p-3 text-xs">
                  <span style={{ color: 'var(--text-secondary)' }}>Öncelikli Tekrar: </span>
                  <strong className="truncate">
                    {criticalTopics[0]?.topic ?? analysis.topicGaps[0]?.topic ?? 'Tüm konular dengeli'}
                  </strong>
                </div>
              </>
            );
          })()}
        </article>

        {/* Kart 3: Zaman Yönetimi */}
        <article className="surface-card rounded-xl p-5 flex flex-col justify-between gap-4">
          {(() => {
            const answered = analysis.totalCorrect + analysis.totalWrong;
            const completionPct = Math.round((answered / Math.max(1, analysis.totalQuestions)) * 100);
            const avgSecPerQ = Math.round((cover.durationMinutes * 60) / Math.max(1, answered || 1));

            return (
              <>
                <div>
                  <div className="flex items-center justify-between gap-2 mb-3">
                    <div className="flex items-center gap-2">
                      <Clock className="w-4 h-4" style={{ color: 'var(--chart-4)' }} aria-hidden="true" />
                      <h3 className="text-sm font-bold">3. Zaman Yönetimi Kartı</h3>
                    </div>
                    <span className="text-xs font-mono-num font-bold" style={{ color: 'var(--chart-4)' }}>
                      ~{avgSecPerQ} sn/soru
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-2.5 mb-3">
                    <div className="surface-alt rounded-lg p-2.5">
                      <div className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>Soru Yetiştirme</div>
                      <div className="text-lg font-display font-extrabold font-mono-num">%{completionPct}</div>
                    </div>
                    <div className="surface-alt rounded-lg p-2.5">
                      <div className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>Boş Bırakılan</div>
                      <div className="text-lg font-display font-extrabold font-mono-num">{analysis.totalBlank} soru</div>
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    {analysis.difficultyMetrics.map((d) => (
                      <div key={d.difficulty} className="flex items-center gap-2 text-xs">
                        <span className="w-12 font-semibold">{d.difficulty}</span>
                        <div className="flex-1 h-2 rounded-full bg-black/10 dark:bg-white/10 overflow-hidden">
                          <div
                            className="h-full rounded-full"
                            style={{ width: `${d.successPct}%`, backgroundColor: 'var(--chart-4)' }}
                          />
                        </div>
                        <span className="w-10 text-right font-mono-num font-bold">%{d.successPct}</span>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="surface-alt rounded-lg p-3 text-xs">
                  <span style={{ color: 'var(--text-secondary)' }}>Hız Önerisi: </span>
                  <strong>
                    {analysis.totalBlank > 8
                      ? 'Zor sorularda turlama tekniği ile süre kazanın'
                      : 'Süre dağılımı dengeli; son 5 dk kontrol turu yapın'}
                  </strong>
                </div>
              </>
            );
          })()}
        </article>
      </section>

      {/* SECTION A: 5 ÇEŞİT ANALİZ KARNESİ */}
      <section aria-labelledby="five-reports-title" className="surface-card rounded-xl p-5 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 id="five-reports-title" className="text-base font-bold">
            Bölüm 1 — 5 Çeşit Analiz Karnesi
          </h3>
          <span className="text-xs font-mono-num" style={{ color: 'var(--text-secondary)' }}>
            {REPORT_CARDS.findIndex((r) => r.id === activeReport) + 1} / 5 Karne
          </span>
        </div>

        <div role="tablist" aria-label="5 Çeşit Analiz Karnesi" className="flex flex-wrap gap-2">
          {REPORT_CARDS.map((card) => {
            const Icon = card.icon;
            const active = activeReport === card.id;
            return (
              <button
                key={card.id}
                role="tab"
                type="button"
                aria-selected={active}
                onClick={() => setActiveReport(card.id)}
                className={`px-3.5 py-2 rounded-lg text-xs font-bold whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 cursor-pointer ${
                  active ? 'btn-3d' : 'btn-3d-secondary'
                }`}
              >
                <Icon className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{card.label}</span>
              </button>
            );
          })}
        </div>

        {/* 1. Genel Başarı & Net Karnesi */}
        {activeReport === 'genel-basari' && (
          <div className="space-y-5">
            {isLgsGrade && lgsSectionSummary && (
              <div
                data-testid="karne-lgs-section-strip"
                className="rounded-xl p-3.5 border grid grid-cols-1 sm:grid-cols-3 gap-3 items-center"
                style={{
                  borderColor: 'rgba(153, 27, 27, 0.35)',
                  background: 'linear-gradient(135deg, rgba(153,27,27,0.08), rgba(15,23,42,0.06))',
                }}
              >
                <div>
                  <div className="text-[11px] font-extrabold uppercase tracking-wider text-rose-800 dark:text-rose-300">
                    {gradeProfile.id === '8' ? 'LGS Hazırlık Standartları' : '7. Sınıf LGS Hazırlık Formatı'}
                  </div>
                  <div className="text-xs font-semibold mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                    {analysis.penaltyDivisor === 3
                      ? '3 Yanlış 1 Doğruyu Götürür'
                      : analysis.penaltyDivisor === 0
                        ? 'Yanlış Doğruyu Götürmez'
                        : `${analysis.penaltyDivisor} Yanlış 1 Doğruyu Götürür`}
                  </div>
                </div>
                <div className="surface-card rounded-lg px-3 py-2 border" style={{ borderColor: 'var(--border-subtle)' }}>
                  <div className="text-[10px] font-bold uppercase" style={{ color: 'var(--text-secondary)' }}>
                    Sözel Bölüm ({lgsSectionSummary.sozel.total} Soru)
                  </div>
                  <div className="text-sm font-mono-num font-extrabold">
                    {lgsSectionSummary.sozel.net.toFixed(2)} Net{' '}
                    <span className="text-[11px] font-normal" style={{ color: 'var(--text-secondary)' }}>
                      ({lgsSectionSummary.sozel.correct}D · {lgsSectionSummary.sozel.wrong}Y · {lgsSectionSummary.sozel.blank}B)
                    </span>
                  </div>
                </div>
                <div className="surface-card rounded-lg px-3 py-2 border" style={{ borderColor: 'var(--border-subtle)' }}>
                  <div className="text-[10px] font-bold uppercase" style={{ color: 'var(--text-secondary)' }}>
                    Sayısal Bölüm ({lgsSectionSummary.sayisal.total} Soru)
                  </div>
                  <div className="text-sm font-mono-num font-extrabold">
                    {lgsSectionSummary.sayisal.net.toFixed(2)} Net{' '}
                    <span className="text-[11px] font-normal" style={{ color: 'var(--text-secondary)' }}>
                      ({lgsSectionSummary.sayisal.correct}D · {lgsSectionSummary.sayisal.wrong}Y · {lgsSectionSummary.sayisal.blank}B)
                    </span>
                  </div>
                </div>
              </div>
            )}

            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
              <div className="surface-alt rounded-lg p-3.5" data-testid="karne-kpi-net">
                <div className="text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
                  Toplam Net &amp; D / Y / B
                </div>
                <div className="text-2xl font-display font-extrabold font-mono-num mt-1">
                  {analysis.totalNet.toFixed(2)} Net
                </div>
                <div className="text-[11px] font-mono-num mt-1" style={{ color: 'var(--text-secondary)' }}>
                  {analysis.totalCorrect}D · {analysis.totalWrong}Y · {analysis.totalBlank}B
                </div>
              </div>
              <div className="surface-alt rounded-lg p-3.5" data-testid="karne-kpi-kurum-score">
                <div className="text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
                  Puan
                </div>
                <div className="text-2xl font-display font-extrabold font-mono-num mt-1" style={{ color: 'var(--accent-primary)' }}>
                  {analysis.estimatedScore.toFixed(1)}
                </div>
                <div className="text-[11px] font-mono-num mt-1" style={{ color: 'var(--text-secondary)' }}>
                  Azami {analysis.maxScore} · Kurum Ort: {(analysis.academyAvgScore ?? analysis.estimatedScore).toFixed(1)}
                </div>
              </div>
              <div
                className={`rounded-lg p-3.5 border ${
                  analysis.academyRank <= 3
                    ? 'bg-amber-50/70 dark:bg-amber-950/20 border-amber-300/60 dark:border-amber-700/50'
                    : 'surface-alt'
                }`}
                style={analysis.academyRank > 3 ? { borderColor: 'var(--border-subtle)' } : undefined}
                data-testid="karne-kpi-kurum-rank"
              >
                <div className="text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
                  Kurum Sırası
                </div>
                <div className="text-2xl font-display font-extrabold font-mono-num mt-1">
                  {analysis.academyRank}. / {analysis.academySize}
                </div>
                <div className="text-[11px] font-semibold mt-1" style={{ color: analysis.academyRank <= 3 ? '#b45309' : 'var(--text-secondary)' }}>
                  {analysis.academySize} Katılımcı (Tüm Sınıflar)
                </div>
              </div>
              <div
                className={`rounded-lg p-3.5 border ${
                  analysis.classRank <= 3
                    ? 'bg-emerald-50/60 dark:bg-emerald-950/20 border-emerald-300/60 dark:border-emerald-700/50'
                    : 'surface-alt'
                }`}
                style={analysis.classRank > 3 ? { borderColor: 'var(--border-subtle)' } : undefined}
                data-testid="karne-kpi-class-rank"
              >
                <div className="text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
                  Sınıf Sırası ({analysis.classroom}) &amp; Dilim
                </div>
                <div className="text-2xl font-display font-extrabold font-mono-num mt-1">
                  {analysis.classRank}. / {analysis.classSize}
                </div>
                <div className="text-[11px] font-mono-num mt-1" style={{ color: 'var(--text-secondary)' }}>
                  {gradeProfile.shortLabel}: {resolvedGradeRank}. / {resolvedGradeSize} · Yüzdelik Dilim: %{resolvedGradePercentile.toFixed(1)}
                </div>
              </div>
            </div>

            {hasLiveAnalysis && analysis.topicGaps.length > 0 && (
              <div
                className="surface-alt rounded-xl p-4 border space-y-2.5"
                style={{ borderColor: 'var(--border-subtle)' }}
                data-testid="karne-priority-topic-gaps"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-extrabold">
                    Öncelikli Konu Eksikleri ve Telafi Odağı
                  </span>
                  {effectivePublisherName && (
                    <span className="text-[11px] font-bold" style={{ color: 'var(--accent-primary)' }}>
                      Yayın: {effectivePublisherName}
                    </span>
                  )}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                  {[...analysis.topicGaps]
                    .sort((a, b) => a.masteryPct - b.masteryPct || b.wrong + b.blank - (a.wrong + a.blank))
                    .slice(0, 4)
                    .map((gap) => (
                      <div
                        key={`${gap.subject}-${gap.gainCode}-${gap.topic}`}
                        className="surface-card rounded-lg p-2.5 border text-xs space-y-1"
                        style={{ borderColor: 'var(--border-subtle)' }}
                      >
                        <div className="flex items-center justify-between gap-1">
                          <span className="font-bold truncate">{gap.subject}</span>
                          <span className="font-mono-num font-extrabold text-rose-600 dark:text-rose-400">
                            %{gap.masteryPct}
                          </span>
                        </div>
                        <div className="font-semibold text-[11px] line-clamp-2">{gap.topic}</div>
                        <div className="text-[10px] font-mono-num" style={{ color: 'var(--text-secondary)' }}>
                          {gap.wrong}Y · {gap.blank}B · {gap.status}
                        </div>
                      </div>
                    ))}
                </div>
              </div>
            )}

            {/* SVG Bar Chart: Öğrenci Net vs Akademi Ort. */}
            <div className="surface-alt rounded-xl p-4">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                <span className="text-xs font-bold">Ders Bazlı Net Karşılaştırması (Öğrenci vs Akademi Ortalaması)</span>
                <div className="flex items-center gap-4 text-xs">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-3 h-3 rounded-xs inline-block" style={{ backgroundColor: 'var(--chart-1)' }} />
                    <span>Öğrenci Neti</span>
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-3 h-3 rounded-xs inline-block" style={{ backgroundColor: 'var(--chart-3)' }} />
                    <span>Akademi Ort.</span>
                  </span>
                </div>
              </div>

              <div className="space-y-3">
                {analysis.subjectMetrics.map((s) => {
                  const stuW = Math.max(2, Math.round((s.net / maxSubjectTotal) * 100));
                  const avgW = Math.max(2, Math.round((s.academyAvgNet / maxSubjectTotal) * 100));
                  return (
                    <div key={s.subject} className="space-y-1">
                      <div className="flex justify-between text-xs font-medium">
                        <span>{s.subject} ({s.total} soru)</span>
                        <span className="font-mono-num">
                          <strong>{s.net.toFixed(2)}</strong> net · Ort: {s.academyAvgNet.toFixed(2)}
                        </span>
                      </div>
                      <div className="space-y-1">
                        <div className="h-2.5 rounded-full bg-black/10 dark:bg-white/10 overflow-hidden">
                          <div
                            className="h-full rounded-full transition-all"
                            style={{ width: `${stuW}%`, backgroundColor: 'var(--chart-1)' }}
                          />
                        </div>
                        <div className="h-1.5 rounded-full bg-black/10 dark:bg-white/10 overflow-hidden">
                          <div
                            className="h-full rounded-full transition-all"
                            style={{ width: `${avgW}%`, backgroundColor: 'var(--chart-3)' }}
                          />
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {/* 2. Ders & Kazanım Bazlı Karne */}
        {activeReport === 'ders-kazanim' && (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b" style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}>
                  <th className="text-left py-2.5 px-2 font-semibold">Ders</th>
                  <th className="text-right py-2.5 px-2 font-semibold">Soru</th>
                  <th className="text-right py-2.5 px-2 font-semibold">Doğru</th>
                  <th className="text-right py-2.5 px-2 font-semibold">Yanlış</th>
                  <th className="text-right py-2.5 px-2 font-semibold">Boş</th>
                  <th className="text-right py-2.5 px-2 font-semibold">Net</th>
                  <th className="text-right py-2.5 px-2 font-semibold">Başarı %</th>
                  <th className="text-left py-2.5 px-2 font-semibold">Durum</th>
                </tr>
              </thead>
              <tbody>
                {analysis.subjectMetrics.map((s) => (
                  <tr key={s.subject} className="border-b last:border-b-0" style={{ borderColor: 'var(--border-subtle)' }}>
                    <td className="py-2.5 px-2 font-bold">{s.subject}</td>
                    <td className="py-2.5 px-2 text-right font-mono-num">{s.total}</td>
                    <td className="py-2.5 px-2 text-right font-mono-num text-emerald-600 dark:text-emerald-400 font-bold">{s.correct}</td>
                    <td className="py-2.5 px-2 text-right font-mono-num text-rose-600 dark:text-rose-400 font-bold">{s.wrong}</td>
                    <td className="py-2.5 px-2 text-right font-mono-num">{s.blank}</td>
                    <td className="py-2.5 px-2 text-right font-mono-num font-bold">{s.net.toFixed(2)}</td>
                    <td className="py-2.5 px-2 text-right font-mono-num">%{s.accuracyPct}</td>
                    <td className="py-2.5 px-2">
                      {s.accuracyPct >= 75 ? 'Hedef Üstü' : s.accuracyPct >= 50 ? 'Gelişmekte' : 'Öncelikli Destek'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* 3. AI Eğitim Koçu Karnesi */}
        {activeReport === 'ai-koc' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                Öğrencinin güncel net, yanlış ve konu eksikliklerine göre kişisel çalışma reçetesi
              </div>
              <button
                type="button"
                disabled={coachLoading}
                onClick={handleGenerateAiCoach}
                className="btn-3d px-4 py-2 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
              >
                {coachLoading ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                    <span>AI Koç Hazırlıyor...</span>
                  </>
                ) : (
                  <>
                    <Bot className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Gemini AI Koç Yorumunu Yenile</span>
                  </>
                )}
              </button>
            </div>

            {coachError && (
              <div className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-lg p-2.5">
                {coachError}
              </div>
            )}

            <div className="surface-alt rounded-xl p-5 text-sm leading-relaxed whitespace-pre-line">
              {analysis.aiCoachSummary || fallbackCoachText}
            </div>
          </div>
        )}

        {/* 4. Sınıf & Kurum Karşılaştırmalı Sıralama Karnesi */}
        {activeReport === 'sinif-kurum' && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="surface-alt rounded-lg p-4">
                <div className="text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
                  Sınıf Sıralaması &amp; Sınıf Puanı
                </div>
                <div className="text-2xl font-display font-extrabold font-mono-num mt-1">
                  {analysis.classRank}. / {analysis.classSize}
                </div>
                <div className="text-xs font-mono-num mt-1" style={{ color: 'var(--text-secondary)' }}>
                  {analysis.classroom} · Sınıf Puan Ort: {(analysis.classAvgScore ?? analysis.estimatedScore).toFixed(1)}
                </div>
              </div>
              <div className="surface-alt rounded-lg p-4">
                <div className="text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
                  Kurum Sıralaması (Tüm Sınıflar)
                </div>
                <div className="text-2xl font-display font-extrabold font-mono-num mt-1">
                  {analysis.academyRank}. / {analysis.academySize}
                </div>
                <div className="text-xs font-mono-num mt-1" style={{ color: 'var(--text-secondary)' }}>
                  {effectiveInstitutionName} · Kurum Ort: {(analysis.academyAvgScore ?? analysis.estimatedScore).toFixed(1)}
                </div>
              </div>
              <div className="surface-alt rounded-lg p-4">
                <div className="text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
                  Puan &amp; Sınıf Yüzdelik Dilimi
                </div>
                <div className="text-2xl font-display font-extrabold font-mono-num mt-1">
                  {analysis.estimatedScore.toFixed(1)} Puan
                </div>
                <div className="text-xs font-mono-num mt-1" style={{ color: 'var(--text-secondary)' }}>
                  {gradeProfile.shortLabel}: {resolvedGradeRank}. / {resolvedGradeSize} · Yüzdelik Dilim: %{resolvedGradePercentile.toFixed(1)}
                </div>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b" style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}>
                    <th className="text-left py-2 px-2">Ders</th>
                    <th className="text-right py-2 px-2">Öğrenci Net</th>
                    <th className="text-right py-2 px-2">Sınıf Ort.</th>
                    <th className="text-right py-2 px-2">Akademi Ort.</th>
                    <th className="text-right py-2 px-2">Türkiye Ort.</th>
                    <th className="text-right py-2 px-2">Sınıf Farkı</th>
                  </tr>
                </thead>
                <tbody>
                  {analysis.subjectMetrics.map((s) => {
                    const diff = s.net - s.classAvgNet;
                    return (
                      <tr key={s.subject} className="border-b last:border-b-0" style={{ borderColor: 'var(--border-subtle)' }}>
                        <td className="py-2 px-2 font-bold">{s.subject}</td>
                        <td className="py-2 px-2 text-right font-mono-num font-bold">{s.net.toFixed(2)}</td>
                        <td className="py-2 px-2 text-right font-mono-num">{s.classAvgNet.toFixed(2)}</td>
                        <td className="py-2 px-2 text-right font-mono-num">{s.academyAvgNet.toFixed(2)}</td>
                        <td className="py-2 px-2 text-right font-mono-num">{s.turkeyAvgNet.toFixed(2)}</td>
                        <td className={`py-2 px-2 text-right font-mono-num font-bold ${diff >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
                          {diff >= 0 ? `+${diff.toFixed(2)}` : diff.toFixed(2)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* 5. Zaman Yönetimi & Zorluk Strateji Karnesi */}
        {activeReport === 'zaman-strateji' && (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {analysis.difficultyMetrics.map((d) => (
              <div key={d.difficulty} className="surface-alt rounded-xl p-4 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-bold">{d.difficulty} Sorular</span>
                  <span className="text-sm font-mono-num font-extrabold" style={{ color: 'var(--accent-primary)' }}>
                    %{d.successPct}
                  </span>
                </div>
                <div className="h-2.5 rounded-full bg-black/10 dark:bg-white/10 overflow-hidden">
                  <div
                    className="h-full rounded-full"
                    style={{ width: `${d.successPct}%`, backgroundColor: 'var(--chart-1)' }}
                  />
                </div>
                <div className="text-xs font-mono-num" style={{ color: 'var(--text-secondary)' }}>
                  Toplam {d.total} · {d.correct} Doğru · {d.wrong} Yanlış · {d.blank} Boş
                </div>
                <p className="text-xs pt-1" style={{ color: 'var(--text-secondary)' }}>
                  {d.difficulty === 'Kolay'
                    ? 'Kolay sorulardaki yanlışlar genelde hız veya okuma dikkatsizliğinden kaynaklanır.'
                    : d.difficulty === 'Orta'
                      ? 'Orta düzey sorularda çeldirici eleme pratiği netinizi en hızlı artıran alandır.'
                      : 'Zor sorularda turlama tekniği uygulayarak süre kaybını önleyin.'}
                </p>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* SECTION B: 3 ÇEŞİT DETAYLI ANALİZ */}
      <section aria-labelledby="three-analyses-title" className="surface-card rounded-xl p-5 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 id="three-analyses-title" className="text-base font-bold">
            Bölüm 2 — 3 Çeşit Detaylı Akademik Analiz
          </h3>
          <span className="text-xs font-mono-num" style={{ color: 'var(--text-secondary)' }}>
            {DETAILED_ANALYSES.findIndex((d) => d.id === activeDetail) + 1} / 3 Analiz
          </span>
        </div>

        <div role="tablist" aria-label="3 Çeşit Detaylı Analiz" className="flex flex-wrap gap-2">
          {DETAILED_ANALYSES.map((det) => {
            const Icon = det.icon;
            const active = activeDetail === det.id;
            return (
              <button
                key={det.id}
                role="tab"
                type="button"
                aria-selected={active}
                onClick={() => setActiveDetail(det.id)}
                className={`px-3.5 py-2 rounded-lg text-xs font-bold whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 cursor-pointer ${
                  active ? 'btn-3d' : 'btn-3d-secondary'
                }`}
              >
                <Icon className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{det.label}</span>
              </button>
            );
          })}
        </div>

        {/* 1. Kazanım & Konu Eksikliği Analizi */}
        {activeDetail === 'kazanim-eksikligi' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              {['Tümü', 'Kritik Eksik', 'Geliştirilmeli', 'Tam Hakimiyet'].map((status) => (
                <button
                  key={status}
                  type="button"
                  onClick={() => setTopicFilter(status)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
                    topicFilter === status ? 'btn-3d' : 'btn-3d-secondary'
                  }`}
                >
                  {status}
                </button>
              ))}
            </div>

            <div className="overflow-x-auto max-h-[340px]">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b" style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}>
                    <th className="text-left py-2 px-2">Ders</th>
                    <th className="text-left py-2 px-2">Konu</th>
                    <th className="text-left py-2 px-2">Kazanım Kodu</th>
                    <th className="text-right py-2 px-2">Doğru / Top.</th>
                    <th className="text-right py-2 px-2">Hakimiyet</th>
                    <th className="text-left py-2 px-2">Teşhis</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredTopics.map((t) => (
                    <tr key={`${t.subject}-${t.topic}`} className="border-b last:border-b-0" style={{ borderColor: 'var(--border-subtle)' }}>
                      <td className="py-2 px-2 font-semibold">{t.subject}</td>
                      <td className="py-2 px-2">{t.topic}</td>
                      <td className="py-2 px-2 font-mono-num">{t.gainCode}</td>
                      <td className="py-2 px-2 text-right font-mono-num">{t.correct} / {t.total}</td>
                      <td className="py-2 px-2 text-right font-mono-num font-bold">%{t.masteryPct}</td>
                      <td className={`py-2 px-2 font-bold ${
                        t.status === 'Kritik Eksik'
                          ? 'text-rose-600 dark:text-rose-400'
                          : t.status === 'Geliştirilmeli'
                            ? 'text-amber-600 dark:text-amber-400'
                            : 'text-emerald-600 dark:text-emerald-400'
                      }`}>
                        {t.status}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* 2. Çeldirici & Hata Tipi Analizi */}
        {activeDetail === 'celdirici-hata' && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="surface-alt rounded-xl p-4 space-y-3">
              <h4 className="text-sm font-bold">Hata Kaynağı Dağılımı</h4>
              {Object.entries(analysis.errorBreakdown).map(([label, count]) => {
                const denom = Math.max(1, analysis.totalWrong + analysis.totalBlank);
                const pct = Math.round((count / denom) * 100);
                return (
                  <div key={label} className="space-y-1">
                    <div className="flex justify-between text-xs">
                      <span className="font-semibold">{label}</span>
                      <span className="font-mono-num">{count} soru (%{pct})</span>
                    </div>
                    <div className="h-2.5 rounded-full bg-black/10 dark:bg-white/10 overflow-hidden">
                      <div
                        className="h-full rounded-full"
                        style={{ width: `${pct}%`, backgroundColor: 'var(--chart-4)' }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="surface-alt rounded-xl p-4 space-y-3">
              <h4 className="text-sm font-bold">Şık İşaretleme Eğilimi vs Cevap Anahtarı</h4>
              <div className="space-y-2.5">
                {Object.entries(analysis.optionDistribution).map(([opt, counts]) => {
                  const maxOpt = Math.max(1, analysis.totalQuestions * 0.4);
                  const stuW = Math.min(100, Math.round((counts.student / maxOpt) * 100));
                  const keyW = Math.min(100, Math.round((counts.key / maxOpt) * 100));
                  return (
                    <div key={opt} className="grid grid-cols-12 items-center gap-2 text-xs">
                      <span className="col-span-2 font-mono-num font-bold">{opt}</span>
                      <div className="col-span-7 space-y-1">
                        <div className="h-2 rounded-full bg-black/10 dark:bg-white/10 overflow-hidden">
                          <div className="h-full rounded-full" style={{ width: `${stuW}%`, backgroundColor: 'var(--chart-1)' }} />
                        </div>
                        <div className="h-1.5 rounded-full bg-black/10 dark:bg-white/10 overflow-hidden">
                          <div className="h-full rounded-full" style={{ width: `${keyW}%`, backgroundColor: 'var(--chart-3)' }} />
                        </div>
                      </div>
                      <span className="col-span-3 text-right font-mono-num">
                        {counts.student} / {counts.key}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {/* 3. Güncel Sınav Özeti & Gelişim Analizi */}
        {activeDetail === 'gelisim-projeksiyon' && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="surface-alt rounded-lg p-3.5">
                <div className="text-xs" style={{ color: 'var(--text-secondary)' }}>Puan</div>
                <div className="text-2xl font-display font-extrabold font-mono-num mt-1" style={{ color: 'var(--accent-primary)' }}>
                  {analysis.estimatedScore.toFixed(1)}
                </div>
              </div>
              <div className="surface-alt rounded-lg p-3.5">
                <div className="text-xs" style={{ color: 'var(--text-secondary)' }}>Toplam Net</div>
                <div className="text-2xl font-display font-extrabold font-mono-num mt-1" style={{ color: 'var(--chart-3)' }}>
                  {analysis.totalNet.toFixed(2)} Net
                </div>
              </div>
              <div className="surface-alt rounded-lg p-3.5">
                <div className="text-xs" style={{ color: 'var(--text-secondary)' }}>Sınıf Bazlı Yüzdelik Dilim</div>
                <div className="text-2xl font-display font-extrabold font-mono-num mt-1">
                  %{resolvedGradePercentile.toFixed(1)}
                </div>
              </div>
            </div>

            {analysis.historicalTrend.length <= 1 ? (
              <div className="surface-alt rounded-xl p-4 space-y-2.5">
                <div className="text-xs font-bold">
                  Tek Deneme Ders Başarı Yüzdesi (Doğru Oranı)
                </div>
                <div className="space-y-2">
                  {analysis.subjectMetrics.map((m) => (
                    <div key={m.subject} className="space-y-1">
                      <div className="flex justify-between text-xs font-mono-num">
                        <span className="font-sans font-semibold">{m.subject}</span>
                        <span>
                          <strong>{m.net.toFixed(2)} Net</strong> · Kurum Ort: {m.academyAvgNet.toFixed(2)} (%{m.accuracyPct})
                        </span>
                      </div>
                      <div className="h-2.5 rounded-full bg-black/10 dark:bg-white/10 overflow-hidden">
                        <div
                          className="h-full rounded-full"
                          style={{ width: `${m.accuracyPct}%`, backgroundColor: 'var(--chart-1)' }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <div className="surface-alt rounded-xl p-4 overflow-x-auto">
                <svg viewBox="0 0 680 210" className="w-full h-48 min-w-[480px]" role="img" aria-label="Çoklu Deneme Gelişim Trendi Grafiği">
                  {[0, 0.25, 0.5, 0.75, 1].map((r) => {
                    const y = 20 + r * 140;
                    return (
                      <line
                        key={r}
                        x1="48"
                        y1={y}
                        x2="650"
                        y2={y}
                        stroke="currentColor"
                        strokeOpacity="0.12"
                        strokeDasharray="4 4"
                      />
                    );
                  })}
                  {(() => {
                    const pts = analysis.historicalTrend;
                    const coords = pts.map((p, idx) => {
                      const x = 68 + (idx * 560) / Math.max(1, pts.length - 1);
                      const norm =
                        (p.score - minTrendScore) / Math.max(1, maxTrendScore - minTrendScore);
                      const y = 160 - norm * 135;
                      return { x, y, ...p };
                    });
                    const pathD = coords
                      .map((c, idx) => `${idx === 0 ? 'M' : 'L'} ${c.x} ${c.y}`)
                      .join(' ');
                    return (
                      <>
                        <path
                          d={pathD}
                          fill="none"
                          stroke="var(--chart-1)"
                          strokeWidth="3.5"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        />
                        {coords.map((c, idx) => (
                          <g key={idx}>
                            <circle cx={c.x} cy={c.y} r="6" fill="var(--chart-1)" stroke="#fff" strokeWidth="2" />
                            <text
                              x={c.x}
                              y={c.y - 12}
                              textAnchor="middle"
                              fontSize="11"
                              fontWeight="700"
                              fill="currentColor"
                            >
                              {c.score.toFixed(0)}p ({c.net.toFixed(1)}n)
                            </text>
                            <text
                              x={c.x}
                              y="188"
                              textAnchor="middle"
                              fontSize="10"
                              fill="currentColor"
                              opacity="0.75"
                            >
                              {c.examName}
                            </text>
                          </g>
                        ))}
                      </>
                    );
                  })()}
                </svg>
              </div>
            )}
          </div>
        )}
      </section>

      {/* SECTION B2: KONU BAZLI BAŞARI MATRİSİ & EKSİK ISI HARİTASI */}
      <TopicMasteryHeatmap
        topicGaps={analysis.topicGaps}
        hasLiveAnalysis={hasLiveAnalysis}
        selectedSubject={matrixSubject}
        onSelectSubject={setMatrixSubject}
        onScheduleRemedial={onScheduleRemedial}
      />

      {/* SECTION C: KONU BAZLI KAZANIM MATRİSİ (İNTERAKTİF) */}
      <section aria-labelledby="topic-matrix-title" className="surface-card rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Grid3X3 className="w-5 h-5" style={{ color: 'var(--accent-primary)' }} aria-hidden="true" />
            <div>
              <h3 id="topic-matrix-title" className="text-base font-bold">
                Konu Bazlı Kazanım Matrisi ({matrixRows.length} / {analysis.topicGaps.length} Konu)
              </h3>
              <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                Sınavdaki her bir konudaki doğru, yanlış, boş ve kazanım başarı yüzdesini filtreleyip sıralayın
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleDownloadMatrixCsv}
            className="btn-3d-secondary px-3.5 py-2 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <FileDown className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Matrisi CSV İndir</span>
          </button>
        </div>

        {/* Filter & Search Controls */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <label className="block text-xs font-semibold">
            <span style={{ color: 'var(--text-secondary)' }}>Konu / Kazanım Ara</span>
            <div className="relative mt-1">
              <Search
                className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                style={{ color: 'var(--text-secondary)' }}
                aria-hidden="true"
              />
              <input
                type="text"
                value={matrixSearch}
                onChange={(e) => setMatrixSearch(e.target.value)}
                placeholder="Örn: Paragraf, Kesirler, Üslü..."
                className="w-full rounded-lg pl-8 pr-3 py-2 text-xs surface-alt"
              />
            </div>
          </label>

          <label className="block text-xs font-semibold">
            <span style={{ color: 'var(--text-secondary)' }}>Ders Filtresi</span>
            <select
              value={matrixSubject}
              onChange={(e) => setMatrixSubject(e.target.value)}
              className="mt-1 w-full rounded-lg px-3 py-2 text-xs surface-alt"
            >
              <option value="Tümü">Tüm Dersler ({analysis.topicGaps.length})</option>
              {matrixSubjects.map((subj) => (
                <option key={subj} value={subj}>
                  {subj}
                </option>
              ))}
            </select>
          </label>

          <label className="block text-xs font-semibold">
            <span style={{ color: 'var(--text-secondary)' }}>Hakimiyet Durumu</span>
            <select
              value={matrixStatus}
              onChange={(e) => setMatrixStatus(e.target.value)}
              className="mt-1 w-full rounded-lg px-3 py-2 text-xs surface-alt"
            >
              <option value="Tümü">Tümü</option>
              <option value="Tam Hakimiyet">Tam Hakimiyet (%75+)</option>
              <option value="Geliştirilmeli">Geliştirilmeli (%45–74)</option>
              <option value="Kritik Eksik">Kritik Eksik (%0–44)</option>
            </select>
          </label>

          <label className="block text-xs font-semibold">
            <span style={{ color: 'var(--text-secondary)' }}>Sıralama</span>
            <div className="mt-1 flex items-center gap-1.5">
              <ArrowUpDown className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--text-secondary)' }} aria-hidden="true" />
              <select
                value={matrixSort}
                onChange={(e) => setMatrixSort(e.target.value as 'asc' | 'desc' | 'total')}
                className="w-full rounded-lg px-3 py-2 text-xs surface-alt"
              >
                <option value="asc">Başarı % (Önce Düşükler)</option>
                <option value="desc">Başarı % (Önce Yüksekler)</option>
                <option value="total">Soru Sayısı (Çoktan Aza)</option>
              </select>
            </div>
          </label>
        </div>

        {/* Interactive Topic Mastery Matrix Table */}
        <div className="overflow-x-auto max-h-[420px]">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b sticky top-0 surface-card" style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}>
                <th className="text-left py-2.5 px-2 font-semibold">Ders</th>
                <th className="text-left py-2.5 px-2 font-semibold">Konu</th>
                <th className="text-left py-2.5 px-2 font-semibold">Kazanım Kodu</th>
                <th className="text-right py-2.5 px-2 font-semibold">Soru</th>
                <th className="text-right py-2.5 px-2 font-semibold">Doğru</th>
                <th className="text-right py-2.5 px-2 font-semibold">Yanlış</th>
                <th className="text-right py-2.5 px-2 font-semibold">Boş</th>
                <th className="text-left py-2.5 px-3 font-semibold min-w-[160px]">Başarı Yüzdesi</th>
                <th className="text-left py-2.5 px-2 font-semibold">Durum</th>
                {onScheduleRemedial && (
                  <th className="text-right py-2.5 px-2 font-semibold">Öneri / Takvim</th>
                )}
              </tr>
            </thead>
            <tbody>
              {matrixRows.length === 0 ? (
                <tr>
                  <td colSpan={onScheduleRemedial ? 10 : 9} className="py-6 text-center" style={{ color: 'var(--text-secondary)' }}>
                    Seçili filtreye uygun konu bulunamadı.
                  </td>
                </tr>
              ) : (
                matrixRows.map((t) => {
                  const barColor =
                    t.masteryPct >= 75
                      ? '#10b981'
                      : t.masteryPct >= 45
                        ? '#f59e0b'
                        : '#ef4444';
                  return (
                    <tr
                      key={`matrix-${t.subject}-${t.topic}`}
                      className="border-b last:border-b-0 hover:bg-black/[0.02] dark:hover:bg-white/[0.03]"
                      style={{ borderColor: 'var(--border-subtle)' }}
                    >
                      <td className="py-2.5 px-2 font-bold whitespace-nowrap">{t.subject}</td>
                      <td className="py-2.5 px-2 font-medium">{t.topic}</td>
                      <td className="py-2.5 px-2 font-mono-num" style={{ color: 'var(--text-secondary)' }}>
                        {t.gainCode}
                      </td>
                      <td className="py-2.5 px-2 text-right font-mono-num">{t.total}</td>
                      <td className="py-2.5 px-2 text-right font-mono-num text-emerald-600 dark:text-emerald-400 font-bold">
                        {t.correct}
                      </td>
                      <td className="py-2.5 px-2 text-right font-mono-num text-rose-600 dark:text-rose-400 font-bold">
                        {t.wrong}
                      </td>
                      <td className="py-2.5 px-2 text-right font-mono-num">{t.blank}</td>
                      <td className="py-2.5 px-3">
                        <div className="flex items-center gap-2">
                          <div className="flex-1 h-2 rounded-full bg-black/10 dark:bg-white/10 overflow-hidden">
                            <div
                              className="h-full rounded-full transition-all"
                              style={{ width: `${t.masteryPct}%`, backgroundColor: barColor }}
                            />
                          </div>
                          <span className="w-10 text-right font-mono-num font-bold">%{t.masteryPct}</span>
                        </div>
                      </td>
                      <td
                        className={`py-2.5 px-2 font-bold whitespace-nowrap ${
                          t.status === 'Kritik Eksik'
                            ? 'text-rose-600 dark:text-rose-400'
                            : t.status === 'Geliştirilmeli'
                              ? 'text-amber-600 dark:text-amber-400'
                              : 'text-emerald-600 dark:text-emerald-400'
                        }`}
                      >
                        {t.status}
                      </td>
                      {onScheduleRemedial && (
                        <td className="py-2.5 px-2 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => onScheduleRemedial(t)}
                            className="btn-3d-secondary px-2.5 py-1 rounded-md text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                          >
                            <CalendarPlus className="w-3 h-3" aria-hidden="true" />
                            <span>Etüt Planla</span>
                          </button>
                        </td>
                      )}
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* SECTION D: QR DİJİTAL OPTİK KAĞIDI & CEVAP ANAHTARI KARŞILAŞTIRMA ANALİZİ */}
      {analysis.questionDetails.length > 0 && (
        <section
          aria-labelledby="optical-key-comparison-title"
          data-testid="reports-optical-key-comparison"
          className="surface-card rounded-xl p-5 space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 id="optical-key-comparison-title" className="text-base font-bold">
                Optik Kağıdı &amp; Cevap Anahtarı Soru Bazlı Analiz ({analysis.totalCorrect}D · {analysis.totalWrong}Y · {analysis.totalBlank}B)
              </h3>
              <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                Karne ve Veli Bilgilendirme QR kodu okutulduğunda öğrencinin optik işaretlemesi ile cevap anahtarı karşılaştırması burada açılır.
              </p>
            </div>
            <div className="flex items-center gap-1.5">
              {([
                { id: 'all', label: `Tümü (${analysis.questionDetails.length})` },
                { id: 'wrong', label: `Yanlışlar (${analysis.totalWrong})` },
                { id: 'blank', label: `Boşlar (${analysis.totalBlank})` },
              ] as const).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setOpticalKeyFilter(tab.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
                    opticalKeyFilter === tab.id ? 'btn-3d' : 'btn-3d-secondary'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          <div className="overflow-x-auto max-h-[340px]">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b sticky top-0 surface-card" style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}>
                  <th className="text-left py-2 px-2">Soru</th>
                  <th className="text-left py-2 px-2">Ders</th>
                  <th className="text-left py-2 px-2">Konu</th>
                  <th className="text-center py-2 px-2">Öğrenci İşareti</th>
                  <th className="text-center py-2 px-2">Cevap Anahtarı</th>
                  <th className="text-right py-2 px-2">Sonuç</th>
                </tr>
              </thead>
              <tbody>
                {analysis.questionDetails
                  .filter((q) => {
                    if (opticalKeyFilter === 'wrong') return q.status === 'yanlis';
                    if (opticalKeyFilter === 'blank') return q.status === 'bos';
                    return true;
                  })
                  .map((q) => (
                    <tr
                      key={`opt-cmp-${q.number}`}
                      className="border-b last:border-b-0"
                      style={{ borderColor: 'var(--border-subtle)' }}
                    >
                      <td className="py-1.5 px-2 font-mono-num font-bold">{q.number}</td>
                      <td className="py-1.5 px-2 font-semibold whitespace-nowrap">{q.subject}</td>
                      <td className="py-1.5 px-2 truncate max-w-[200px]" style={{ color: 'var(--text-secondary)' }}>
                        {q.topic}
                      </td>
                      <td className="py-1.5 px-2 text-center font-mono-num font-extrabold">
                        {q.studentAnswer ?? '—'}
                      </td>
                      <td className="py-1.5 px-2 text-center font-mono-num font-extrabold" style={{ color: 'var(--accent-primary)' }}>
                        {q.correctAnswer}
                      </td>
                      <td
                        className={`py-1.5 px-2 text-right font-bold whitespace-nowrap ${
                          q.status === 'dogru'
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : q.status === 'yanlis'
                              ? 'text-rose-600 dark:text-rose-400'
                              : ''
                        }`}
                        style={q.status === 'bos' ? { color: 'var(--text-secondary)' } : undefined}
                      >
                        {q.status === 'dogru'
                          ? '✓ Doğru'
                          : q.status === 'yanlis'
                            ? '✗ Yanlış'
                            : '○ Boş'}
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Kurum Bilgisi & Kompakt İmza */}
      <footer className="surface-card rounded-xl p-4 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-0.5">
          <div className="text-sm font-bold">{effectiveInstitutionName}</div>
          <div className="text-xs" style={{ color: 'var(--text-secondary)' }}>
            {analysis.studentName}
            {analysis.studentNumber?.trim() ? ` (${analysis.studentNumber.trim()})` : ''} · {gradeProfile.shortLabel} · {safeExamTitle}
          </div>
        </div>

        <FurkanDigitalSignature
          signatureName={cover.signatureName}
          signatureTitle={cover.signatureTitle}
          institutionCode8={effectiveCode8}
          primaryColor={logoPreset.primaryColor}
          secondaryColor={logoPreset.secondaryColor}
          goldColor={logoPreset.goldColor}
          size="sm"
          tone="theme"
          showSealStamp={false}
          compact
        />
      </footer>
      </>
      )}

      {onDownloadArchivedPdf && onRestoreArchivedAnalysis && onRestoreExamRecord && onDeleteArchivedPdf && (
        <SavedAnalysisArchivePanel
          institutionId={activeInstitutionId || 'inst-dogruluk-merkez'}
          institutionName={effectiveInstitutionName}
          archivedPdfs={archivedPdfs}
          examHistory={examHistory}
          activeStudentSummary={{
            hasLiveAnalysis,
            studentName: analysis.studentName,
            studentNumber: analysis.studentNumber,
            examTitle: analysis.examTitle,
            net: analysis.totalNet,
            score: analysis.estimatedScore,
          }}
          onDownloadArchivedPdf={onDownloadArchivedPdf}
          onRestoreArchivedAnalysis={onRestoreArchivedAnalysis}
          onRestoreExamRecord={onRestoreExamRecord}
          onDeleteArchivedPdf={onDeleteArchivedPdf}
          onDeleteExamRecord={onDeleteExamRecord}
        />
      )}

      <PdfPreviewModal
        open={previewOpen}
        docType={previewDocType}
        canSelectStudentDoc={hasLiveAnalysis}
        loading={previewLoading}
        downloading={pdfDownloading || parentPdfDownloading}
        error={previewError}
        filename={previewFilename}
        pageDataUrls={previewPages}
        qrEmbedded={embedQrInPdf && Boolean(qrDataUrl)}
        onSelectDocType={(nextType) => void renderPdfPreview(nextType)}
        onRetry={() => void renderPdfPreview(previewDocType)}
        onDownload={() => void handleDownloadFromPreview()}
        onClose={() => setPreviewOpen(false)}
      />
    </div>
  );
}
