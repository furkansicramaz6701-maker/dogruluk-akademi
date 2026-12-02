import { useEffect, useMemo, useRef, useState } from 'react';
import { User } from 'firebase/auth';
import {
  LayoutDashboard,
  Camera,
  FilePlus2,
  Award,
  Archive,
  Loader2,
  CheckCircle2,
  Menu,
  X,
  Image as ImageIcon,
  PenSquare,
  CalendarDays,
  Sparkles,
  TrendingUp,
  Cloud,
  ChevronDown,
  Layers,
  MoreVertical,
  Search,
  LogOut,
  ShieldCheck,
  FileText,
  Users,
  FlaskConical,
  FileSpreadsheet,
} from 'lucide-react';
import { DEFAULT_COVER_REMINDERS, GRADE_PROFILES, getGradeProfile } from './data/curriculum';
import { getLogoPreset } from './data/logos';
import { ACADEMY_THEMES, getThemeById } from './data/themes';
import {
  AcademyThemeId,
  ActiveOmrSessionSnapshot,
  ActiveTab,
  AppPermissionKey,
  ArchivedPdfArtifact,
  BookletCode,
  BookletDistributionPattern,
  CoverConfig,
  DynamicCurriculumOverride,
  EducationCalendarEvent,
  ExamQuestion,
  ExamSourceMode,
  ExternalPublisherExamConfig,
  ExternalPublisherExamPreset,
  GradeLevelId,
  Institution,
  InstitutionPermissions,
  LogoStyleId,
  OpenEndedPaperAnalysis,
  OpenEndedQuestion,
  PdfUploadStripOptions,
  PdfWatermarkPlacement,
  PdfWatermarkPreset,
  PenaltyDivisor,
  PersistedExamRecord,
  PrizeExamDefinition,
  ScheduledExamPlan,
  SmartRecommendation,
  StudentBookletAssignment,
  StudentRecord,
  TopicGapMetric,
  WeeklyQuestionPreset,
  WeeklyStudentScore,
} from './types/academy';
import {
  assignBookletsToRegisteredStudents,
  BOOKLET_CODES,
  buildAllBookletsZipFilename,
  buildAnswerKeysForAllBooklets,
  buildAnswerKeyString,
  buildBookletPdfFilename,
  buildBookletVariantQuestions,
  buildOpticalPdfFilename,
  defaultStartBookletNumberForGrade,
  getBookletCycleCodes,
  normalizeBookletNumber,
  resolveActiveAnswerKeyByMode,
  syncBookletVariantsAndOpticalKeys,
} from './utils/bookletDistribution';
import {
  buildAutoExamQuestions,
  evaluateOmrExam,
  formatPenaltyRuleLabel,
  generateSampleOmrPair,
  parseAnswerString,
} from './utils/examAnalysis';
import { searchWorkspaceEntities } from './utils/globalSearch';
import { parseDigitalKarneQuery } from './utils/digitalKarneQr';
import {
  resolveTargetGradeForPrizeActivation,
  syncExamRecordToWeeklyEntries,
} from './utils/institutionRankings';
import { computeStudentCohortRanks } from './utils/cohortRankings';
import { formatIsoDateToTurkish } from './utils/prizeExamCountdown';
import {
  convertScheduledPlanToPrizeExam,
  formatTurkishDateWithWeekday,
  SCHEDULED_EXAM_CATEGORY_LABELS,
} from './utils/scheduledExams';
import { buildScopedExamQuestions } from './utils/singleSubjectKarne';
import {
  DEFAULT_INSTITUTIONS,
  DEFAULT_STUDENTS,
  bulkUpsertInstitutions,
  canInstitutionUseModule,
  deleteInstitutionSafely,
  filterGradeProfilesByInstitution,
  isGradeAllowedForInstitution,
  normalizeInstitution,
  resolvePrimaryAdminInstitution,
  updateInstitutionRecord,
  upsertInstitutionList,
} from './utils/institutionCodes';
import {
  buildWeeklyPcStandaloneHtml,
  generateAllBookletsZip,
  generateAllOpticalFormsZip,
  generateBookletPdf,
  generateCompleteSystemZip,
  generateMultiBookletOpticalPdf,
  generateOpticalSheetPdf,
  generateStudentReportCardPdf,
  generateWeeklyRankingPdf,
  triggerDownload,
} from './utils/pdfAndZip';
import {
  buildStudentReportPdfFilename,
  registerDownloadArchiveInterceptor,
  uint8ArrayToPdfBlob,
} from './utils/downloadHelpers';
import {
  ACTIVE_OMR_SESSION_STORAGE_KEY,
  ARCHIVED_PDFS_STORAGE_KEY,
  buildActiveOmrSessionSnapshot,
  buildArchivedPdfArtifactFromContext,
  buildSyntheticAnalysisFromPersistedRecord,
  deleteExamRecordFromIndexedDb,
  deleteExamRecordsForInstitutionFromIndexedDb,
  deletePdfBlobFromIndexedDb,
  loadAllExamRecordsFromIndexedDb,
  loadPdfBlobFromIndexedDb,
  mergeExamHistories,
  sanitizeRestoredOmrSession,
  saveExamRecordToIndexedDb,
  saveExamRecordsBatchToIndexedDb,
  savePdfBlobToIndexedDb,
  upsertArchivedPdfMetadata,
} from './utils/analysisArchive';
import {
  DEFAULT_PDF_WATERMARK_CONFIG,
  DEFAULT_WATERMARK_PRESETS,
  deleteWatermarkPreset as removeWatermarkPresetFromList,
  ensureWatermarkPresetList,
  upsertWatermarkPreset,
} from './utils/pdfWatermark';
import { buildWeeklyComparisonWorkbookBlob, defaultClassroomForGrade } from './utils/excelExport';
import {
  configToPresetInput,
  deletePublisherPreset as removePublisherPresetFromList,
  ensurePublisherPresetsList,
  EXTERNAL_PUBLISHER_PRESETS_STORAGE_KEY,
  upsertPublisherPreset,
} from './utils/externalPublisherLibrary';
import {
  DEFAULT_POSTER_GOOGLE_FORM_URL,
  GoogleFormStudentSubmission,
  mergeGoogleFormSubmissionsIntoStudents,
} from './utils/googleFormsIntegration';
import { mergeImportedOmrStudents } from './utils/omrSpreadsheet';
import {
  buildRemedialCalendarEvent,
  buildSmartRecommendations,
} from './utils/recommendations';
import {
  buildGradeAppropriateSubtitle,
  buildSampleWeeklyCohort,
  computeWeeklyComparison,
  normalizeClassroomForGrade,
} from './utils/weeklyAnalysis';
import {
  DriveFileItem,
  ensureDriveFolder,
  initGoogleDriveAuth,
  listGoogleDriveFiles,
  signInWithGoogleDrive,
  signOutGoogleDrive,
  uploadBlobToGoogleDrive,
} from './utils/googleDrive';
import { DashboardView } from './components/DashboardView';
import { OmrScannerView } from './components/OmrScannerView';
import { ExamGeneratorView } from './components/ExamGeneratorView';
import { ExamEditorView } from './components/ExamEditorView';
import { EducationCalendarView } from './components/EducationCalendarView';
import { ReportsAnalysisView } from './components/ReportsAnalysisView';
import { Poster3DStudio } from './components/Poster3DStudio';
import { WeeklyComparisonView } from './components/WeeklyComparisonView';
import { GoogleDrivePanel, DriveUploadPayload } from './components/GoogleDrivePanel';
import { GoogleFormsPanel } from './components/GoogleFormsPanel';
import { DriveConfirmModal } from './components/DriveConfirmModal';
import { Logo3D } from './components/Logo3D';
import { Education3DCascade } from './components/Education3DCascade';
import { OfflineIndicator, PWAInstallButton } from './components/PWAInstallButton';
import { InstitutionPortalScreen } from './components/InstitutionPortalScreen';
import { AcademyTransitionSplash } from './components/AcademyTransitionSplash';
import { ThreeDotStudentModal } from './components/ThreeDotStudentModal';
import { SampleDemoPageView } from './components/SampleDemoPageView';

function readStorageJson<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as T;
    return parsed ?? fallback;
  } catch {
    return fallback;
  }
}

export default function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>(() => {
    try {
      const tabParam = new URLSearchParams(window.location.search).get('tab') as ActiveTab | null;
      const validTabs: ActiveTab[] = [
        'dashboard',
        'weekly',
        'omr',
        'generator',
        'editor',
        'reports',
        'calendar',
        'poster',
        'forms',
        'drive',
        'sample',
      ];
      if (tabParam && validTabs.includes(tabParam)) return tabParam;
    } catch {
      // Ignore invalid URL
    }
    return 'dashboard';
  });
  const [portalOpen, setPortalOpen] = useState<boolean>(() => {
    try {
      const autostart = new URLSearchParams(window.location.search).get('autostart');
      if (autostart === '1') return false;
      return window.sessionStorage.getItem('da_portal_unlocked_v1') !== '1';
    } catch {
      return true;
    }
  });
  const [loginMode, setLoginMode] = useState<'admin' | 'institution'>(() => {
    try {
      return window.sessionStorage.getItem('da_login_mode_v1') === 'institution'
        ? 'institution'
        : 'admin';
    } catch {
      return 'admin';
    }
  });
  const [initialOmrSession] = useState<ActiveOmrSessionSnapshot | null>(() =>
    sanitizeRestoredOmrSession(readStorageJson<unknown>(ACTIVE_OMR_SESSION_STORAGE_KEY, null))
  );
  const initialRestoredGradeId: GradeLevelId = initialOmrSession?.gradeId ?? '5';

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [themeId, setThemeId] = useState<AcademyThemeId>('klasik-lacivert');
  const [gradeId, setGradeId] = useState<GradeLevelId>(initialRestoredGradeId);
  const [hasLiveAnalysis, setHasLiveAnalysis] = useState<boolean>(
    Boolean(initialOmrSession?.hasLiveAnalysis)
  );
  const [restoredSyntheticRecord, setRestoredSyntheticRecord] =
    useState<PersistedExamRecord | null>(null);
  const [omrInitialMode, setOmrInitialMode] = useState<'omr' | 'open-ended'>('omr');
  const [openEndedAnalysis, setOpenEndedAnalysis] = useState<OpenEndedPaperAnalysis | null>(
    () => initialOmrSession?.openEndedAnalysis ?? null
  );
  const [customOpenEndedQuestions, setCustomOpenEndedQuestions] = useState<OpenEndedQuestion[] | null>(null);
  const [mebOverride, setMebOverride] = useState<DynamicCurriculumOverride | null>(null);

  const [activeLogoId, setActiveLogoId] = useState<LogoStyleId>(() => {
    try {
      const saved = window.localStorage.getItem('da_active_logo_v1') as LogoStyleId | null;
      return saved || 'akademi-kalkani';
    } catch {
      return 'akademi-kalkani';
    }
  });

  const [institutions, setInstitutions] = useState<Institution[]>(() => {
    const list = readStorageJson<Institution[]>('da_institutions_v1', DEFAULT_INSTITUTIONS);
    const normalized = Array.isArray(list) && list.length > 0 ? list.map(normalizeInstitution) : DEFAULT_INSTITUTIONS;
    return normalized;
  });

  const [activeInstitutionId, setActiveInstitutionId] = useState<string>(() => {
    try {
      return (
        window.localStorage.getItem('da_active_inst_v1') ||
        initialOmrSession?.institutionId ||
        DEFAULT_INSTITUTIONS[0].id
      );
    } catch {
      return DEFAULT_INSTITUTIONS[0].id;
    }
  });

  const [students, setStudents] = useState<StudentRecord[]>(() => {
    const list = readStorageJson<StudentRecord[]>('da_students_v1', []);
    if (!Array.isArray(list)) return [];
    return list.map((s) => ({
      ...s,
      classroom: normalizeClassroomForGrade(s.classroom, getGradeProfile(s.gradeId)),
    }));
  });

  const primaryAdminInstitution = useMemo(
    () => resolvePrimaryAdminInstitution(institutions),
    [institutions]
  );

  const activeInstitution = useMemo(() => {
    if (loginMode === 'admin') {
      return primaryAdminInstitution;
    }
    return institutions.find((i) => i.id === activeInstitutionId) ?? primaryAdminInstitution;
  }, [loginMode, institutions, activeInstitutionId, primaryAdminInstitution]);

  const [watermarkPresets, setWatermarkPresets] = useState<PdfWatermarkPreset[]>(() =>
    ensureWatermarkPresetList(
      readStorageJson<PdfWatermarkPreset[]>('da_watermark_presets_v1', DEFAULT_WATERMARK_PRESETS)
    )
  );

  const activeLogoPreset = useMemo(() => getLogoPreset(activeLogoId), [activeLogoId]);
  const gradeProfile = useMemo(() => getGradeProfile(gradeId), [gradeId]);

  const [baseExamQuestions, setBaseExamQuestions] = useState<ExamQuestion[]>(() =>
    buildAutoExamQuestions(initialRestoredGradeId, 'dengeli')
  );
  const [questions, setQuestions] = useState<ExamQuestion[]>(() =>
    syncBookletVariantsAndOpticalKeys(
      baseExamQuestions,
      initialOmrSession?.bookletCode ?? 'A',
      0
    ).activeQuestions
  );
  const [bookletOrderSeed, setBookletOrderSeed] = useState<number>(0);
  const [batchAssignments, setBatchAssignments] = useState<StudentBookletAssignment[]>([]);
  const [examSourceMode, setExamSourceMode] = useState<ExamSourceMode>(
    () => initialOmrSession?.examSourceMode ?? 'kurum'
  );
  const [externalPublisherConfig, setExternalPublisherConfig] = useState<ExternalPublisherExamConfig>(
    () =>
      initialOmrSession?.externalPublisherConfig ?? {
        publisherName: '',
        examTitle: '',
        bookletMode: 'ABCD',
        answerKeys: { A: '', B: '', C: '', D: '' },
      }
  );
  const [publisherPresets, setPublisherPresets] = useState<ExternalPublisherExamPreset[]>(() =>
    ensurePublisherPresetsList(
      readStorageJson<ExternalPublisherExamPreset[]>(EXTERNAL_PUBLISHER_PRESETS_STORAGE_KEY, [])
    )
  );
  const [activePublisherPresetId, setActivePublisherPresetId] = useState<string | null>(null);
  const [posterGoogleFormUrl, setPosterGoogleFormUrl] = useState<string>(() => {
    try {
      return (
        window.localStorage.getItem('da_poster_google_form_url_v1') ||
        DEFAULT_POSTER_GOOGLE_FORM_URL
      );
    } catch {
      return DEFAULT_POSTER_GOOGLE_FORM_URL;
    }
  });

  const [studentAnswersRaw, setStudentAnswersRaw] = useState<string>(
    () => initialOmrSession?.studentAnswersRaw ?? ''
  );
  const [answerKeyRaw, setAnswerKeyRaw] = useState<string>(() => {
    if (initialOmrSession?.answerKeyRaw && initialOmrSession.answerKeyRaw.trim()) {
      return initialOmrSession.answerKeyRaw;
    }
    return buildAutoExamQuestions(initialRestoredGradeId, 'dengeli')
      .map((q) => q.correctOption)
      .join('');
  });
  const [studentName, setStudentName] = useState<string>(
    () => initialOmrSession?.studentName ?? ''
  );
  const [studentNumber, setStudentNumber] = useState<string>(
    () => initialOmrSession?.studentNumber ?? ''
  );
  const [classroom, setClassroom] = useState<string>(
    () => initialOmrSession?.classroom?.trim() || defaultClassroomForGrade(initialRestoredGradeId)
  );
  const [penaltyDivisor, setPenaltyDivisor] = useState<PenaltyDivisor>(
    () => initialOmrSession?.penaltyDivisor ?? getGradeProfile(initialRestoredGradeId).penaltyDivisor
  );
  const [aiCoachSummary, setAiCoachSummary] = useState<string | undefined>(
    () => initialOmrSession?.aiCoachSummary
  );

  const [cover, setCover] = useState<CoverConfig>(() => {
    const initialProf = getGradeProfile(initialRestoredGradeId);
    return {
      academyName: activeInstitution.name,
      institutionCode8: activeInstitution.code8,
      logoStyleId: activeLogoId,
      examTitle: initialOmrSession?.examTitle || initialProf.examName,
      subtitle: buildGradeAppropriateSubtitle(initialProf),
      gradeLabel: initialProf.shortLabel,
      bookletCode: initialOmrSession?.bookletCode ?? 'A',
      bookletNumber:
        initialOmrSession?.bookletNumber ||
        String(defaultStartBookletNumberForGrade(initialRestoredGradeId)).padStart(6, '0'),
      coverColorThemeId: 'otomatik-abcd',
      coverLayoutId: 'klasik-cerceve',
      watermark: { ...DEFAULT_PDF_WATERMARK_CONFIG },
      signatureName: 'Furkan',
      signatureTitle: 'Kurucu & Eğitim Koordinatörü',
      securityNotice: 'Kurumsal Değerlendirme Raporu',
      examDate: initialOmrSession?.examDate || new Date().toLocaleDateString('tr-TR'),
      durationMinutes: initialProf.durationMinutes,
      questionCount: baseExamQuestions.length,
      isSampleDemo: false,
      reminders: DEFAULT_COVER_REMINDERS,
    };
  });

  const [uploadedPdfBytes, setUploadedPdfBytes] = useState<Uint8Array | null>(null);
  const [uploadedPdfName, setUploadedPdfName] = useState<string | null>(null);
  const [uploadedPdfPageCount, setUploadedPdfPageCount] = useState<number | null>(null);
  const [pdfStripOptions, setPdfStripOptions] = useState<PdfUploadStripOptions>({
    stripFrontCover: true,
    stripBackCover: true,
    appendBrandedBackPage: true,
  });

  const [calendarEvents, setCalendarEvents] = useState<EducationCalendarEvent[]>(() => {
    const saved = readStorageJson<EducationCalendarEvent[]>('da_calendar_events_v1', []);
    return Array.isArray(saved) ? saved : [];
  });

  const [weeklyEntriesByInst, setWeeklyEntriesByInst] = useState<
    Record<string, WeeklyStudentScore[]>
  >(() => {
    const saved = readStorageJson<Record<string, WeeklyStudentScore[]>>(
      'da_weekly_entries_v1',
      {}
    );
    return saved && typeof saved === 'object' && !Array.isArray(saved) ? saved : {};
  });
  const [weeklyQuestionCount, setWeeklyQuestionCount] = useState<WeeklyQuestionPreset>(50);

  const [examHistoryByInst, setExamHistoryByInst] = useState<
    Record<string, PersistedExamRecord[]>
  >(() => {
    const saved = readStorageJson<Record<string, PersistedExamRecord[]>>(
      'da_exam_history_v1',
      {}
    );
    return saved && typeof saved === 'object' && !Array.isArray(saved) ? saved : {};
  });

  const [prizeExamsByInst, setPrizeExamsByInst] = useState<
    Record<string, PrizeExamDefinition[]>
  >(() => {
    const saved = readStorageJson<Record<string, PrizeExamDefinition[]>>(
      'da_prize_exams_v1',
      {}
    );
    return saved && typeof saved === 'object' && !Array.isArray(saved) ? saved : {};
  });
  const [activePrizeExamId, setActivePrizeExamId] = useState<string | null>(null);

  const [scheduledExamsByInst, setScheduledExamsByInst] = useState<
    Record<string, ScheduledExamPlan[]>
  >(() => {
    const saved = readStorageJson<Record<string, ScheduledExamPlan[]>>(
      'da_scheduled_exams_v1',
      {}
    );
    return saved && typeof saved === 'object' && !Array.isArray(saved) ? saved : {};
  });

  const [archivedPdfs, setArchivedPdfs] = useState<ArchivedPdfArtifact[]>(() => {
    const saved = readStorageJson<ArchivedPdfArtifact[]>(ARCHIVED_PDFS_STORAGE_KEY, []);
    return Array.isArray(saved) ? saved : [];
  });

  const [cascadeEnabled, setCascadeEnabled] = useState<boolean>(true);
  const [exportBusy, setExportBusy] = useState(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [modulesMenuOpen, setModulesMenuOpen] = useState(false);
  const modulesMenuRef = useRef<HTMLDivElement | null>(null);
  const [threeDotOpen, setThreeDotOpen] = useState(false);
  const threeDotRef = useRef<HTMLDivElement | null>(null);
  const [studentPanelOpen, setStudentPanelOpen] = useState(false);
  const [globalSearchQuery, setGlobalSearchQuery] = useState<string>('');
  const [searchFocused, setSearchFocused] = useState<boolean>(false);
  const searchBoxRef = useRef<HTMLDivElement | null>(null);
  const [transitionSplash, setTransitionSplash] = useState<{
    visible: boolean;
    subtitle: string;
    institutionName?: string;
  }>(() => {
    try {
      const autostart = new URLSearchParams(window.location.search).get('autostart') === '1';
      if (autostart) return { visible: false, subtitle: '' };
      const isStandaloneApp =
        (typeof window.matchMedia === 'function' &&
          window.matchMedia('(display-mode: standalone)').matches) ||
        document.referrer.includes('android-app://');
      const alreadyUnlocked = window.sessionStorage.getItem('da_portal_unlocked_v1') === '1';
      if (isStandaloneApp && alreadyUnlocked) {
        return {
          visible: true,
          subtitle: 'Doğruluk Akademi Uygulaması Başlatılıyor',
        };
      }
    } catch {
      // Ignore browser environment detection error
    }
    return { visible: false, subtitle: '' };
  });

  // Google Drive Auth State (Strictly in-memory token, never localStorage)
  const [driveUser, setDriveUser] = useState<User | null>(null);
  const [driveToken, setDriveToken] = useState<string | null>(null);
  const [driveSaveConfirm, setDriveSaveConfirm] = useState<{
    open: boolean;
    payloads: DriveUploadPayload[];
    existingFiles: DriveFileItem[];
    collisionNames: string[];
  } | null>(null);
  const [driveBusy, setDriveBusy] = useState(false);
  const weeklyBuilderRef = useRef<(() => Promise<DriveUploadPayload[]>) | null>(null);

  const activeTheme = useMemo(() => getThemeById(themeId), [themeId]);

  useEffect(() => {
    try {
      window.localStorage.setItem('da_active_logo_v1', activeLogoId);
      window.localStorage.setItem('da_institutions_v1', JSON.stringify(institutions));
      window.localStorage.setItem('da_active_inst_v1', activeInstitutionId);
      window.localStorage.setItem('da_students_v1', JSON.stringify(students));
      window.localStorage.setItem('da_calendar_events_v1', JSON.stringify(calendarEvents));
      window.localStorage.setItem('da_weekly_entries_v1', JSON.stringify(weeklyEntriesByInst));
      window.localStorage.setItem('da_exam_history_v1', JSON.stringify(examHistoryByInst));
      window.localStorage.setItem('da_prize_exams_v1', JSON.stringify(prizeExamsByInst));
      window.localStorage.setItem('da_scheduled_exams_v1', JSON.stringify(scheduledExamsByInst));
      window.localStorage.setItem('da_watermark_presets_v1', JSON.stringify(watermarkPresets));
      window.localStorage.setItem(
        EXTERNAL_PUBLISHER_PRESETS_STORAGE_KEY,
        JSON.stringify(publisherPresets)
      );
      window.localStorage.setItem('da_poster_google_form_url_v1', posterGoogleFormUrl);
      window.localStorage.setItem(ARCHIVED_PDFS_STORAGE_KEY, JSON.stringify(archivedPdfs));
    } catch {
      // Ignore storage quota errors
    }
  }, [
    activeLogoId,
    institutions,
    activeInstitutionId,
    students,
    calendarEvents,
    weeklyEntriesByInst,
    examHistoryByInst,
    prizeExamsByInst,
    scheduledExamsByInst,
    watermarkPresets,
    publisherPresets,
    posterGoogleFormUrl,
    archivedPdfs,
  ]);

  // Hydrate long-term Analiz Kasası (examHistory) from IndexedDB and backfill any local records
  const idbHistoryHydratedRef = useRef(false);
  useEffect(() => {
    let active = true;
    loadAllExamRecordsFromIndexedDb()
      .then((idbRecords) => {
        if (!active) return;
        idbHistoryHydratedRef.current = true;
        setExamHistoryByInst((prev) => {
          const merged = mergeExamHistories(prev, idbRecords);
          const allMerged = Object.values(merged).flat();
          if (allMerged.length > idbRecords.length) {
            void saveExamRecordsBatchToIndexedDb(allMerged);
          }
          return merged;
        });
      })
      .catch(() => {
        idbHistoryHydratedRef.current = true;
      });
    return () => {
      active = false;
    };
  }, []);

  // Zero-loss active OMR & evaluation session persistence (survives battery loss / browser restart)
  useEffect(() => {
    if (cover.isSampleDemo) return;
    try {
      const snapshot = buildActiveOmrSessionSnapshot({
        institutionId: activeInstitution.id,
        gradeId,
        studentAnswersRaw,
        answerKeyRaw,
        studentName,
        studentNumber,
        classroom,
        penaltyDivisor,
        hasLiveAnalysis,
        examSourceMode,
        externalPublisherConfig,
        bookletCode: cover.bookletCode,
        bookletNumber: cover.bookletNumber || '050001',
        examTitle: cover.examTitle,
        examDate: cover.examDate,
        aiCoachSummary,
        openEndedAnalysis,
      });
      if (sanitizeRestoredOmrSession(snapshot)) {
        window.localStorage.setItem(ACTIVE_OMR_SESSION_STORAGE_KEY, JSON.stringify(snapshot));
      } else {
        window.localStorage.removeItem(ACTIVE_OMR_SESSION_STORAGE_KEY);
      }
    } catch {
      // Ignore storage quota errors
    }
  }, [
    activeInstitution.id,
    gradeId,
    studentAnswersRaw,
    answerKeyRaw,
    studentName,
    studentNumber,
    classroom,
    penaltyDivisor,
    hasLiveAnalysis,
    examSourceMode,
    externalPublisherConfig,
    cover.bookletCode,
    cover.bookletNumber,
    cover.examTitle,
    cover.examDate,
    cover.isSampleDemo,
    aiCoachSummary,
    openEndedAnalysis,
  ]);

  // Apply selected theme CSS variables and dark class on <html>
  useEffect(() => {
    const root = document.documentElement;
    if (activeTheme.mode === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    Object.entries(activeTheme.vars).forEach(([key, val]) => {
      root.style.setProperty(key, val);
    });
  }, [activeTheme]);

  // Initialize Firebase Google Drive auth listener + outside-click handler for Modüller dropdown
  useEffect(() => {
    const unsub = initGoogleDriveAuth(
      (user, token) => {
        setDriveUser(user);
        setDriveToken(token);
      },
      () => {
        setDriveUser(null);
        setDriveToken(null);
      }
    );
    return () => unsub();
  }, []);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (
        modulesMenuRef.current &&
        !modulesMenuRef.current.contains(e.target as Node)
      ) {
        setModulesMenuOpen(false);
      }
      if (
        threeDotRef.current &&
        !threeDotRef.current.contains(e.target as Node)
      ) {
        setThreeDotOpen(false);
      }
      if (
        searchBoxRef.current &&
        !searchBoxRef.current.contains(e.target as Node)
      ) {
        setSearchFocused(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  const deepLinkAppliedRef = useRef(false);
  useEffect(() => {
    if (deepLinkAppliedRef.current) return;
    deepLinkAppliedRef.current = true;
    try {
      const parsed = parseDigitalKarneQuery(window.location.search);
      if (!parsed.isDigitalKarneDeepLink) return;

      setPortalOpen(false);
      setTransitionSplash({ visible: false, subtitle: '' });
      setActiveTab('reports');

      const matchedInst =
        (parsed.institutionCode8
          ? institutions.find((i) => i.code8 === parsed.institutionCode8)
          : undefined) ?? activeInstitution;

      if (matchedInst && matchedInst.id !== activeInstitutionId) {
        setActiveInstitutionId(matchedInst.id);
      }

      const matchedStudent = parsed.studentNumber8
        ? students.find(
            (s) =>
              s.studentNumber8 === parsed.studentNumber8 &&
              (!parsed.institutionCode8 || s.institutionCode8 === parsed.institutionCode8)
          ) ?? students.find((s) => s.studentNumber8 === parsed.studentNumber8)
        : undefined;

      const hasQrOpticalPayload = Boolean(
        parsed.studentAnswers || parsed.answerKey || parsed.bookletCode || parsed.examTitle
      );

      if (matchedStudent && !hasQrOpticalPayload) {
        handleSelectStudent(matchedStudent);
        return;
      }

      const matchedDemo =
        parsed.isSampleDemo && !hasQrOpticalPayload
          ? DEFAULT_STUDENTS.find((d) => d.studentNumber8 === parsed.studentNumber8) ??
            (parsed.studentName
              ? DEFAULT_STUDENTS.find(
                  (d) => d.fullName.toLowerCase() === parsed.studentName!.toLowerCase()
                )
              : undefined)
          : undefined;

      if (matchedDemo) {
        handleLoadDemoStudent(matchedDemo);
        if (matchedInst) {
          setCover((prev) => ({
            ...prev,
            academyName: matchedInst.name,
            institutionCode8: matchedInst.code8,
          }));
        }
        return;
      }

      const resolvedGradeId = parsed.gradeId ?? matchedStudent?.gradeId;
      if (resolvedGradeId) {
        syncGradeForStudent(resolvedGradeId, { preserveAnswers: true });
      }
      if (parsed.studentName || matchedStudent?.fullName) {
        setStudentName(parsed.studentName || matchedStudent!.fullName);
      }
      if (parsed.studentNumber8 || matchedStudent?.studentNumber8) {
        setStudentNumber(parsed.studentNumber8 || matchedStudent!.studentNumber8);
      }
      if (parsed.classroom || matchedStudent?.classroom) {
        setClassroom(parsed.classroom || matchedStudent!.classroom);
      }
      if (parsed.penaltyDivisor !== undefined) {
        setPenaltyDivisor(parsed.penaltyDivisor);
      }
      if (parsed.answerKey) {
        setAnswerKeyRaw(parsed.answerKey);
      }
      if (parsed.studentAnswers) {
        setStudentAnswersRaw(parsed.studentAnswers);
        setRestoredSyntheticRecord(null);
        setHasLiveAnalysis(true);
        setEvalTick((t) => t + 1);
      }
      setCover((prev) => ({
        ...prev,
        ...(matchedInst
          ? { academyName: matchedInst.name, institutionCode8: matchedInst.code8 }
          : {}),
        ...(parsed.bookletCode ? { bookletCode: parsed.bookletCode } : {}),
        ...(parsed.examTitle ? { examTitle: parsed.examTitle } : {}),
        isSampleDemo: Boolean(parsed.isSampleDemo),
      }));
    } catch {
      // Ignore malformed deep-link query parameters
    }
  }, []);

  const activeOmrSubjectSpec = useMemo(() => {
    const subjId = externalPublisherConfig.selectedSubjectId;
    if (!subjId || subjId === 'all') return undefined;
    return gradeProfile.subjects.find(
      (s) => s.id.toLowerCase() === subjId.toLowerCase() || s.name.toLowerCase() === subjId.toLowerCase()
    );
  }, [externalPublisherConfig.selectedSubjectId, gradeProfile.subjects]);

  // Narrow OMR / Karne questions when a single subject or custom question count is selected
  const omrActiveQuestions = useMemo(() => {
    return buildScopedExamQuestions({
      questions,
      gradeProfile,
      subjectScopeId: externalPublisherConfig.selectedSubjectId,
      questionCount: externalPublisherConfig.questionCount,
    });
  }, [
    questions,
    gradeProfile,
    externalPublisherConfig.selectedSubjectId,
    externalPublisherConfig.questionCount,
  ]);

  const activeInstExamHistory = useMemo(
    () => examHistoryByInst[activeInstitution.id] ?? [],
    [examHistoryByInst, activeInstitution.id]
  );

  const activeInstPrizeExams = useMemo(
    () => prizeExamsByInst[activeInstitution.id] ?? [],
    [prizeExamsByInst, activeInstitution.id]
  );

  const activePrizeExam = useMemo(
    () => activeInstPrizeExams.find((p) => p.id === activePrizeExamId) ?? null,
    [activeInstPrizeExams, activePrizeExamId]
  );

  // Evaluate OMR deterministically from current state with strict A->A / B->B column alignment
  const [evalTick, setEvalTick] = useState(0);
  const analysis = useMemo(() => {
    void evalTick;
    const studentArr = parseAnswerString(
      studentAnswersRaw,
      omrActiveQuestions.length,
      gradeProfile.optionCount,
      { subjectName: activeOmrSubjectSpec?.name }
    );
    const keyArr = parseAnswerString(
      answerKeyRaw,
      omrActiveQuestions.length,
      gradeProfile.optionCount,
      { subjectName: activeOmrSubjectSpec?.name }
    );
    const effectiveBookletKeys =
      examSourceMode === 'farkli-yayin'
        ? {
            ...externalPublisherConfig.answerKeys,
            ...(answerKeyRaw.trim() ? { [cover.bookletCode]: answerKeyRaw } : {}),
          }
        : undefined;

    const normNo = studentNumber.trim();
    const normName = studentName.trim().toLowerCase();
    const matchingRecords = activeInstExamHistory.filter((rec) => {
      if (normNo && rec.studentNumber8 === normNo) return true;
      if (normName && rec.studentName.trim().toLowerCase() === normName) return true;
      return false;
    });
    const studentHistoricalExams = matchingRecords
      .slice()
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
      .map((rec, idx) => ({
        examName: rec.examTitle || `${idx + 1}. Deneme`,
        net: rec.totalNet,
        score: rec.estimatedScore,
        academyAvgNet: rec.totalNet,
        date: rec.examDate,
      }));

    if (
      restoredSyntheticRecord &&
      restoredSyntheticRecord.institutionId === activeInstitution.id
    ) {
      const targetProfile = getGradeProfile(restoredSyntheticRecord.gradeId);
      const synth = buildSyntheticAnalysisFromPersistedRecord(
        restoredSyntheticRecord,
        targetProfile,
        matchingRecords,
        activeInstExamHistory
      );
      if (aiCoachSummary) {
        synth.aiCoachSummary = aiCoachSummary;
      }
      return synth;
    }

    const activePublisherName =
      examSourceMode === 'farkli-yayin'
        ? externalPublisherConfig.publisherName?.trim() || undefined
        : activePrizeExam?.publisherName;

    const baseRes = evaluateOmrExam({
      studentName,
      studentNumber,
      classroom,
      examTitle: cover.examTitle,
      gradeId,
      penaltyDivisor,
      studentAnswers: studentArr,
      answerKey: keyArr,
      questions: omrActiveQuestions,
      bookletCode: cover.bookletCode,
      bookletAnswerKeys: effectiveBookletKeys,
      enforceQuestionBounds: true,
      historicalExams: studentHistoricalExams.length > 0 ? studentHistoricalExams : undefined,
      publisherName: activePublisherName,
      isSampleDemo: Boolean(cover.isSampleDemo),
    });

    const cohortRanks = computeStudentCohortRanks({
      studentKey:
        normNo ||
        normName ||
        'active',
      studentScore: baseRes.estimatedScore,
      studentNet: baseRes.totalNet,
      classroom,
      gradeId,
      examTitle: cover.examTitle,
      records: activeInstExamHistory,
      isSampleDemo: Boolean(cover.isSampleDemo),
    });

    const res =
      !cover.isSampleDemo && cohortRanks.academySize >= 1
        ? evaluateOmrExam({
            studentName,
            studentNumber,
            classroom,
            examTitle: cover.examTitle,
            gradeId,
            penaltyDivisor,
            studentAnswers: studentArr,
            answerKey: keyArr,
            questions: omrActiveQuestions,
            bookletCode: cover.bookletCode,
            bookletAnswerKeys: effectiveBookletKeys,
            enforceQuestionBounds: true,
            historicalExams: studentHistoricalExams.length > 0 ? studentHistoricalExams : undefined,
            cohortSize: cohortRanks.academySize,
            classSize: cohortRanks.classSize,
            gradeSize: cohortRanks.gradeSize,
            cohortAvgNet: cohortRanks.academyAvgNet,
            academyRank: cohortRanks.academyRank,
            classRank: cohortRanks.classRank,
            gradeRank: cohortRanks.gradeRank,
            gradePercentile: cohortRanks.gradePercentile,
            academyAvgScore: cohortRanks.academyAvgScore,
            classAvgScore: cohortRanks.classAvgScore,
            publisherName: activePublisherName,
            isSampleDemo: false,
          })
        : baseRes;

    if (!cover.isSampleDemo && cohortRanks.academySize >= 1) {
      res.percentile = cohortRanks.gradePercentile;
      res.gradePercentile = cohortRanks.gradePercentile;
      res.gradeRank = cohortRanks.gradeRank;
      res.gradeSize = cohortRanks.gradeSize;
    }

    if (aiCoachSummary) {
      res.aiCoachSummary = aiCoachSummary;
    }
    return res;
  }, [
    evalTick,
    restoredSyntheticRecord,
    activeInstitution.id,
    studentAnswersRaw,
    answerKeyRaw,
    omrActiveQuestions,
    activeOmrSubjectSpec?.name,
    gradeProfile.optionCount,
    examSourceMode,
    externalPublisherConfig.answerKeys,
    externalPublisherConfig.publisherName,
    activePrizeExam?.publisherName,
    cover.bookletCode,
    cover.examTitle,
    cover.isSampleDemo,
    studentName,
    studentNumber,
    classroom,
    gradeId,
    penaltyDivisor,
    aiCoachSummary,
    activeInstExamHistory,
  ]);

  const archiveContextRef = useRef({
    institutionId: activeInstitution.id,
    gradeId,
    studentAnswersRaw,
    answerKeyRaw,
    studentName,
    studentNumber,
    classroom,
    penaltyDivisor,
    hasLiveAnalysis,
    examSourceMode,
    bookletCode: cover.bookletCode,
    examTitle: cover.examTitle,
    examDate: cover.examDate,
    isSampleDemo: Boolean(cover.isSampleDemo),
    aiCoachSummary,
    analysis,
    subjectScopeId: externalPublisherConfig.selectedSubjectId || 'all',
    subjectScopeName: activeOmrSubjectSpec?.name,
    publisherName:
      examSourceMode === 'farkli-yayin'
        ? externalPublisherConfig.publisherName?.trim() || undefined
        : activePrizeExam?.publisherName,
    prizeExamId: activePrizeExam?.id,
    prizeTitle: activePrizeExam?.title,
  });

  archiveContextRef.current = {
    institutionId: activeInstitution.id,
    gradeId,
    studentAnswersRaw,
    answerKeyRaw,
    studentName,
    studentNumber,
    classroom,
    penaltyDivisor,
    hasLiveAnalysis,
    examSourceMode,
    bookletCode: cover.bookletCode,
    examTitle: cover.examTitle,
    examDate: cover.examDate,
    isSampleDemo: Boolean(cover.isSampleDemo),
    aiCoachSummary,
    analysis,
    subjectScopeId: externalPublisherConfig.selectedSubjectId || 'all',
    subjectScopeName: activeOmrSubjectSpec?.name,
    publisherName:
      examSourceMode === 'farkli-yayin'
        ? externalPublisherConfig.publisherName?.trim() || undefined
        : activePrizeExam?.publisherName,
    prizeExamId: activePrizeExam?.id,
    prizeTitle: activePrizeExam?.title,
  };

  useEffect(() => {
    registerDownloadArchiveInterceptor((blob, filename) => {
      const ctx = archiveContextRef.current;
      const id = `pdf-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const artifact = buildArchivedPdfArtifactFromContext({
        id,
        fileName: filename,
        byteSize: blob.size,
        hasBlobInVault: true,
        institutionId: ctx.institutionId,
        gradeId: ctx.gradeId,
        studentAnswersRaw: ctx.studentAnswersRaw,
        answerKeyRaw: ctx.answerKeyRaw,
        studentName: ctx.studentName,
        studentNumber: ctx.studentNumber,
        classroom: ctx.classroom,
        penaltyDivisor: ctx.penaltyDivisor,
        hasLiveAnalysis: ctx.hasLiveAnalysis,
        examSourceMode: ctx.examSourceMode,
        bookletCode: ctx.bookletCode,
        examTitle: ctx.examTitle,
        examDate: ctx.examDate,
        aiCoachSummary: ctx.aiCoachSummary,
        analysis: ctx.hasLiveAnalysis ? ctx.analysis : undefined,
        subjectScopeId: ctx.subjectScopeId,
      });

      void savePdfBlobToIndexedDb(id, blob).then((saved) => {
        if (!saved) {
          setArchivedPdfs((prev) =>
            prev.map((item) => (item.id === id ? { ...item, hasBlobInVault: false } : item))
          );
        }
      });

      setArchivedPdfs((prev) => {
        const { nextList, evictedIds } = upsertArchivedPdfMetadata(prev, artifact, 60);
        evictedIds.forEach((evictedId) => {
          void deletePdfBlobFromIndexedDb(evictedId);
        });
        return nextList;
      });

      if (
        !ctx.isSampleDemo &&
        ctx.hasLiveAnalysis &&
        ctx.studentAnswersRaw.trim() &&
        (artifact.category === 'karne' || artifact.category === 'veli-raporu')
      ) {
        const stuName =
          ctx.studentName.trim() || ctx.analysis.studentName?.trim() || 'Kayıtlı Öğrenci';
        const stuNo = ctx.studentNumber.trim() || ctx.analysis.studentNumber?.trim() || '';
        const examTitleVal = ctx.examTitle || ctx.analysis.examTitle;
        const examDateVal = ctx.examDate || new Date().toLocaleDateString('tr-TR');
        setExamHistoryByInst((prev) => {
          const list = prev[ctx.institutionId] ?? [];
          const hasExisting = list.some(
            (r) =>
              (stuNo ? r.studentNumber8 === stuNo : r.studentName === stuName) &&
              r.examTitle === examTitleVal &&
              r.examDate === examDateVal &&
              Boolean(r.studentAnswersRaw?.trim())
          );
          if (hasExisting) return prev;
          const record: PersistedExamRecord = {
            id: `exam-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
            institutionId: ctx.institutionId,
            studentId: stuNo || stuName,
            studentName: stuName,
            studentNumber8: stuNo,
            classroom: ctx.classroom || ctx.analysis.classroom,
            gradeId: ctx.gradeId,
            examTitle: examTitleVal,
            examDate: examDateVal,
            createdAt: new Date().toISOString(),
            bookletCode: ctx.bookletCode,
            subjectScopeId: ctx.subjectScopeId,
            subjectScopeName: ctx.subjectScopeName,
            examSource: ctx.prizeExamId ? 'odullu' : ctx.examSourceMode,
            publisherName: ctx.publisherName,
            prizeExamId: ctx.prizeExamId,
            prizeTitle: ctx.prizeTitle,
            totalQuestions: ctx.analysis.totalQuestions,
            totalCorrect: ctx.analysis.totalCorrect,
            totalWrong: ctx.analysis.totalWrong,
            totalBlank: ctx.analysis.totalBlank,
            totalNet: ctx.analysis.totalNet,
            estimatedScore: ctx.analysis.estimatedScore,
            maxScore: ctx.analysis.maxScore,
            subjectMetrics: ctx.analysis.subjectMetrics.map((m) => ({
              subject: m.subject,
              total: m.total,
              correct: m.correct,
              wrong: m.wrong,
              blank: m.blank,
              net: m.net,
              accuracyPct: m.accuracyPct,
            })),
            studentAnswersRaw: ctx.studentAnswersRaw,
            answerKeyRaw: ctx.answerKeyRaw,
            penaltyDivisor: ctx.penaltyDivisor,
            aiCoachSummary: ctx.aiCoachSummary,
          };
          return {
            ...prev,
            [ctx.institutionId]: [...list, record],
          };
        });
      }
    });
    return () => {
      registerDownloadArchiveInterceptor(null);
    };
  }, []);

  const showToast = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(null), 4000);
  };

  const handleSelectLogo = (id: LogoStyleId) => {
    const preset = getLogoPreset(id);
    setActiveLogoId(id);
    setCover((prev) => ({
      ...prev,
      logoStyleId: id,
    }));
    showToast(`"${preset.name}" başlık ve 3D logo tasarımı aktif edildi.`);
  };

  const syncGradeForStudent = (
    targetGradeId: GradeLevelId,
    options?: { preserveAnswers?: boolean }
  ) => {
    const nextProfile = getGradeProfile(targetGradeId);
    const shouldResetExam = !options?.preserveAnswers;
    if (targetGradeId === gradeId) {
      if (shouldResetExam) {
        setStudentAnswersRaw('');
        setHasLiveAnalysis(false);
        setAiCoachSummary(undefined);
      }
      return;
    }
    const nextQuestions = buildAutoExamQuestions(targetGradeId, 'dengeli');
    const synced = syncBookletVariantsAndOpticalKeys(
      nextQuestions,
      cover.bookletCode,
      bookletOrderSeed
    );
    const variantQuestions = synced.activeQuestions;
    const nextStartNum = String(defaultStartBookletNumberForGrade(targetGradeId)).padStart(6, '0');
    setGradeId(targetGradeId);
    setMebOverride(null);
    setCustomOpenEndedQuestions(null);
    setBatchAssignments([]);
    setBaseExamQuestions(nextQuestions);
    setQuestions(variantQuestions);
    setPenaltyDivisor(nextProfile.penaltyDivisor);
    if (shouldResetExam) {
      setStudentAnswersRaw('');
      setHasLiveAnalysis(false);
    }
    setAnswerKeyRaw(synced.activeAnswerKey);
    setAiCoachSummary(undefined);
    setCover((prev) => ({
      ...prev,
      examTitle: nextProfile.examName,
      subtitle: buildGradeAppropriateSubtitle(nextProfile),
      gradeLabel: nextProfile.shortLabel,
      bookletNumber: nextStartNum,
      durationMinutes: nextProfile.durationMinutes,
      questionCount: variantQuestions.length,
    }));
  };

  const ensureGradeAllowedForInst = (inst: Institution) => {
    if (!isGradeAllowedForInstitution(inst, gradeId, GRADE_PROFILES)) {
      const allowed = filterGradeProfilesByInstitution(GRADE_PROFILES, inst);
      if (allowed[0]) {
        syncGradeForStudent(allowed[0].id);
        setClassroom(defaultClassroomForGrade(allowed[0].id));
      }
    }
  };

  const handleSelectInstitution = (
    inst: Institution,
    options?: { preserveActiveSession?: boolean }
  ) => {
    const normalized = normalizeInstitution(inst);
    const shouldPreserve = Boolean(
      options?.preserveActiveSession &&
        normalized.id === activeInstitutionId &&
        (hasLiveAnalysis || studentAnswersRaw.trim() || openEndedAnalysis || studentName.trim())
    );
    setActiveInstitutionId(normalized.id);
    setCover((prev) => ({
      ...prev,
      academyName: normalized.name,
      institutionCode8: normalized.code8,
      isSampleDemo: false,
    }));
    if (!shouldPreserve) {
      // Farklı kurum seçildiğinde önceki veriler ve sahte netler taşınmaz; temiz başlar.
      setStudentName('');
      setStudentNumber('');
      setStudentAnswersRaw('');
      setHasLiveAnalysis(false);
      setOpenEndedAnalysis(null);
      setCustomOpenEndedQuestions(null);
      setAiCoachSummary(undefined);
      setClassroom(defaultClassroomForGrade(gradeId));
      ensureGradeAllowedForInst(normalized);
      showToast(`${normalized.name} (${normalized.code8}) kurum oturumu temiz görünümle açıldı.`);
    } else {
      showToast(`${normalized.name} (${normalized.code8}) için kayıtlı analiz oturumunuz korundu.`);
    }
  };

  const handleAddInstitution = (inst: Institution) => {
    const res = upsertInstitutionList(institutions, inst);
    setInstitutions(res.institutions);
    const saved = res.saved;
    setActiveInstitutionId(saved.id);
    if (res.wasDuplicate) {
      setStudents((prev) =>
        prev.map((s) =>
          s.institutionId === saved.id
            ? { ...s, institutionName: saved.name, institutionCode8: saved.code8 }
            : s
        )
      );
    }
    setStudentName('');
    setStudentNumber('');
    setStudentAnswersRaw('');
    setHasLiveAnalysis(false);
    setOpenEndedAnalysis(null);
    setAiCoachSummary(undefined);
    setClassroom(defaultClassroomForGrade(gradeId));
    ensureGradeAllowedForInst(saved);
    setCover((prev) => ({
      ...prev,
      academyName: saved.name,
      institutionCode8: saved.code8,
      isSampleDemo: false,
    }));
    showToast(
      res.wasDuplicate
        ? `"${saved.name}" zaten kayıtlı olduğu için ikinci kurum açılmadı; mevcut kayıt (${saved.code8}) güncellendi.`
        : `Yeni kurum "${saved.name}" (${saved.code8}) sıfır veriyle oluşturuldu.`
    );
  };

  const handleUpdateInstitution = (
    institutionId: string,
    patch: { name: string; city: string; accessPassword?: string }
  ): { ok: boolean; reason?: string } => {
    const res = updateInstitutionRecord(institutions, institutionId, patch);
    if (!res.ok || !res.updated) {
      if (res.reason) showToast(res.reason);
      return { ok: false, reason: res.reason };
    }
    const updated = res.updated;
    setInstitutions(res.institutions);
    setStudents((prev) =>
      prev.map((s) =>
        s.institutionId === updated.id
          ? { ...s, institutionName: updated.name }
          : s
      )
    );
    if (updated.id === activeInstitutionId) {
      setCover((prev) => ({
        ...prev,
        academyName: updated.name,
        institutionCode8: updated.code8,
      }));
    }
    showToast(`Kurum güncellendi: ${updated.name} (${updated.city})`);
    return { ok: true };
  };

  const handleDeleteInstitution = (
    institutionId: string
  ): { ok: boolean; reason?: string } => {
    const res = deleteInstitutionSafely(institutions, institutionId, activeInstitutionId);
    if (!res.ok || !res.nextActiveInstitution) {
      if (res.reason) showToast(res.reason);
      return { ok: false, reason: res.reason };
    }
    setInstitutions(res.institutions);
    setStudents((prev) => prev.filter((s) => s.institutionId !== institutionId));
    setCalendarEvents((prev) => prev.filter((ev) => ev.institutionId !== institutionId));
    setExamHistoryByInst((prev) => {
      if (!(institutionId in prev)) return prev;
      const next = { ...prev };
      delete next[institutionId];
      return next;
    });
    void deleteExamRecordsForInstitutionFromIndexedDb(institutionId);
    setScheduledExamsByInst((prev) => {
      if (!(institutionId in prev)) return prev;
      const next = { ...prev };
      delete next[institutionId];
      return next;
    });
    setArchivedPdfs((prev) => {
      const removed = prev.filter((item) => item.institutionId === institutionId);
      removed.forEach((item) => void deletePdfBlobFromIndexedDb(item.id));
      return prev.filter((item) => item.institutionId !== institutionId);
    });

    const nextActive = res.nextActiveInstitution;
    if (institutionId === activeInstitutionId) {
      setActiveInstitutionId(nextActive.id);
      setStudentName('');
      setStudentNumber('');
      setStudentAnswersRaw('');
      setHasLiveAnalysis(false);
      setAiCoachSummary(undefined);
      setClassroom(defaultClassroomForGrade(gradeId));
      ensureGradeAllowedForInst(nextActive);
      setCover((prev) => ({
        ...prev,
        academyName: nextActive.name,
        institutionCode8: nextActive.code8,
        isSampleDemo: false,
      }));
    }
    showToast(`"${res.deletedInstitution?.name}" kurumu ve bağlı verileri sistemden silindi.`);
    return { ok: true };
  };

  const handleUpdateInstitutionPermissions = (
    institutionId: string,
    permissions: InstitutionPermissions
  ) => {
    setInstitutions((prev) =>
      prev.map((i) => (i.id === institutionId ? { ...i, permissions } : i))
    );
    if (institutionId === activeInstitutionId) {
      const updatedInst = { ...activeInstitution, permissions };
      ensureGradeAllowedForInst(updatedInst);
    }
    showToast(`Kurum yetki ayarları güncellendi (${permissions.role} · ${permissions.status}).`);
  };

  const handleBulkAddInstitutions = (items: Institution[]) => {
    if (items.length === 0) return;
    const res = bulkUpsertInstitutions(institutions, items);
    setInstitutions(res.institutions);
    const first = res.firstAffected;
    if (first) {
      setActiveInstitutionId(first.id);
      setCover((prev) => ({
        ...prev,
        academyName: first.name,
        institutionCode8: first.code8,
        isSampleDemo: false,
      }));
    }
    setStudentName('');
    setStudentNumber('');
    setStudentAnswersRaw('');
    setHasLiveAnalysis(false);
    setAiCoachSummary(undefined);
    showToast(
      `Excel işlendi: ${res.addedCount} yeni kurum eklendi, ${res.updatedCount} mevcut kurum güncellendi (tekrar oluşmadı).`
    );
  };

  const handleAddStudent = (stu: StudentRecord) => {
    const existingCount = students.filter(
      (s) => s.institutionId === stu.institutionId && s.gradeId === stu.gradeId
    ).length;
    const assignedCode: BookletCode =
      stu.assignedBookletCode && BOOKLET_CODES.includes(stu.assignedBookletCode)
        ? stu.assignedBookletCode
        : BOOKLET_CODES[existingCount % BOOKLET_CODES.length];
    const assignedNo =
      stu.assignedBookletNumber ??
      String(defaultStartBookletNumberForGrade(stu.gradeId) + existingCount).padStart(6, '0');
    const enrichedStu: StudentRecord = {
      ...stu,
      assignedBookletCode: assignedCode,
      assignedBookletNumber: assignedNo,
    };
    setStudents((prev) => [enrichedStu, ...prev]);
    const targetInst = institutions.find((i) => i.id === enrichedStu.institutionId);
    if (targetInst) {
      setActiveInstitutionId(targetInst.id);
    }
    if (examSourceMode !== 'farkli-yayin') {
      syncGradeForStudent(enrichedStu.gradeId);
    }
    setCover((prev) => ({
      ...prev,
      academyName: targetInst ? targetInst.name : prev.academyName,
      institutionCode8: targetInst ? targetInst.code8 : prev.institutionCode8,
      bookletCode: assignedCode,
      bookletNumber: assignedNo,
      isSampleDemo: false,
    }));
    setStudentName(enrichedStu.fullName);
    setStudentNumber(enrichedStu.studentNumber8);
    setClassroom(enrichedStu.classroom);
    setStudentAnswersRaw('');
    setHasLiveAnalysis(false);
    if (examSourceMode === 'farkli-yayin') {
      const extKey = resolveActiveAnswerKeyByMode({
        examSourceMode: 'farkli-yayin',
        bookletCode: assignedCode,
        baseQuestions: baseExamQuestions,
        orderSeed: bookletOrderSeed,
        externalKeys: externalPublisherConfig.answerKeys,
        optionCount: gradeProfile.optionCount,
        fallbackKey: answerKeyRaw,
      });
      setAnswerKeyRaw(extKey);
    }
    const gp = getGradeProfile(enrichedStu.gradeId);
    showToast(
      `${enrichedStu.fullName} kaydedildi · ${gp.shortLabel} · Kitapçık: ${assignedCode} (#${assignedNo})`
    );
  };

  const handleBulkAddStudents = (items: StudentRecord[]) => {
    if (items.length === 0) return;
    const baseCount = students.filter((s) => s.institutionId === items[0].institutionId).length;
    const enrichedItems = items.map((item, idx) => {
      const code =
        item.assignedBookletCode && BOOKLET_CODES.includes(item.assignedBookletCode)
          ? item.assignedBookletCode
          : BOOKLET_CODES[(baseCount + idx) % BOOKLET_CODES.length];
      const num =
        item.assignedBookletNumber ??
        String(defaultStartBookletNumberForGrade(item.gradeId) + baseCount + idx).padStart(6, '0');
      return {
        ...item,
        assignedBookletCode: code,
        assignedBookletNumber: num,
      };
    });
    setStudents((prev) => [...enrichedItems, ...prev]);
    const first = enrichedItems[0];
    setCover((prev) => ({
      ...prev,
      bookletCode: first.assignedBookletCode || 'A',
      bookletNumber: first.assignedBookletNumber || prev.bookletNumber,
      isSampleDemo: false,
    }));
    syncGradeForStudent(first.gradeId);
    setStudentName(first.fullName);
    setStudentNumber(first.studentNumber8);
    setClassroom(first.classroom);
    setStudentAnswersRaw('');
    setHasLiveAnalysis(false);
    showToast(
      `${enrichedItems.length} öğrenci Excel'den içe aktarıldı ve otomatik A-B-C-D kitapçık yerleştirildi.`
    );
  };

  const handleSelectStudent = (stu: StudentRecord) => {
    const targetInst = institutions.find((i) => i.id === stu.institutionId);
    const stuCode: BookletCode =
      stu.assignedBookletCode && BOOKLET_CODES.includes(stu.assignedBookletCode)
        ? stu.assignedBookletCode
        : cover.bookletCode;
    const stuBookletNo = stu.assignedBookletNumber || cover.bookletNumber;
    setCover((prev) => ({
      ...prev,
      academyName: targetInst ? targetInst.name : prev.academyName,
      institutionCode8: targetInst ? targetInst.code8 : prev.institutionCode8,
      bookletCode: stuCode,
      bookletNumber: stuBookletNo,
      isSampleDemo: false,
    }));
    if (targetInst && targetInst.id !== activeInstitutionId) {
      setActiveInstitutionId(targetInst.id);
    }
    const hasSavedExam = Boolean(stu.lastOmrAnswers && stu.lastOmrAnswers.trim().length > 0);
    syncGradeForStudent(stu.gradeId, { preserveAnswers: hasSavedExam });
    setStudentName(stu.fullName);
    setStudentNumber(stu.studentNumber8);
    setClassroom(stu.classroom);
    if (hasSavedExam) {
      setStudentAnswersRaw(stu.lastOmrAnswers || '');
      if (stu.lastAnswerKey) setAnswerKeyRaw(stu.lastAnswerKey);
      setHasLiveAnalysis(true);
    } else {
      setStudentAnswersRaw('');
      setHasLiveAnalysis(false);
      if (examSourceMode === 'farkli-yayin') {
        const extKey = resolveActiveAnswerKeyByMode({
          examSourceMode: 'farkli-yayin',
          bookletCode: stuCode,
          baseQuestions: baseExamQuestions,
          orderSeed: bookletOrderSeed,
          externalKeys: externalPublisherConfig.answerKeys,
          optionCount: getGradeProfile(stu.gradeId).optionCount,
          fallbackKey: answerKeyRaw,
        });
        setAnswerKeyRaw(extKey);
      }
    }
    const gp = getGradeProfile(stu.gradeId);
    showToast(
      hasSavedExam
        ? `Aktif öğrenci: ${stu.fullName} (${stu.studentNumber8}) · ${stuCode} Kitapçığı optik kaydı yüklendi`
        : `Aktif öğrenci: ${stu.fullName} (${stu.studentNumber8}) · ${gp.shortLabel} · ${stuCode} Kitapçığı`
    );
  };

  const handleDeleteStudent = (studentId: string) => {
    const target = students.find((s) => s.id === studentId);
    setStudents((prev) => prev.filter((s) => s.id !== studentId));
    if (
      target &&
      (studentNumber === target.studentNumber8 ||
        (studentName && studentName === target.fullName))
    ) {
      setStudentName('');
      setStudentNumber('');
      setStudentAnswersRaw('');
      setHasLiveAnalysis(false);
      setOpenEndedAnalysis(null);
      setAiCoachSummary(undefined);
      setClassroom(defaultClassroomForGrade(gradeId));
    }
    if (target) {
      showToast(`${target.fullName} (${target.studentNumber8}) kurum öğrenci listesinden silindi.`);
    }
  };

  const handleLoadDemoStudent = (demo: StudentRecord) => {
    setCover((prev) => ({ ...prev, isSampleDemo: true }));
    const nextProfile = getGradeProfile(demo.gradeId);
    const nextQuestions = buildAutoExamQuestions(demo.gradeId, 'dengeli');
    const nextSample = generateSampleOmrPair(nextQuestions, 0.76);
    setGradeId(demo.gradeId);
    setMebOverride(null);
    setBatchAssignments([]);
    setBaseExamQuestions(nextQuestions);
    setQuestions(nextQuestions);
    setPenaltyDivisor(nextProfile.penaltyDivisor);
    setStudentAnswersRaw(nextSample.studentString);
    setAnswerKeyRaw(nextSample.keyString);
    setAiCoachSummary(undefined);
    setCover((prev) => ({
      ...prev,
      examTitle: nextProfile.examName,
      subtitle: buildGradeAppropriateSubtitle(nextProfile),
      gradeLabel: nextProfile.shortLabel,
      bookletCode: 'A',
      bookletNumber: String(defaultStartBookletNumberForGrade(demo.gradeId)).padStart(6, '0'),
      durationMinutes: nextProfile.durationMinutes,
      questionCount: nextQuestions.length,
      isSampleDemo: true,
    }));
    setStudentName(demo.fullName);
    setStudentNumber(demo.studentNumber8);
    setClassroom(demo.classroom);
    setHasLiveAnalysis(true);
    showToast(`Örnek simülasyon yüklendi: ${demo.fullName} (${nextProfile.shortLabel})`);
  };

  const handleResetCleanWorkspace = () => {
    setStudentName('');
    setStudentNumber('');
    setStudentAnswersRaw('');
    setClassroom(defaultClassroomForGrade(gradeId));
    setHasLiveAnalysis(false);
    setOpenEndedAnalysis(null);
    setAiCoachSummary(undefined);
    setCover((prev) => ({ ...prev, isSampleDemo: false }));
    showToast('Sade çalışma alanına dönüldü; örnek simülasyon verisi temizlendi.');
  };

  const handleSelectBookletVariant = (
    nextCode: BookletCode,
    opts?: {
      bookletNumber?: string;
      studentName?: string;
      studentNumber?: string;
      classroom?: string;
      autoSyncAnswerKey?: boolean;
    }
  ) => {
    const synced = syncBookletVariantsAndOpticalKeys(
      baseExamQuestions,
      nextCode,
      bookletOrderSeed
    );
    setQuestions(synced.activeQuestions);
    if (opts?.autoSyncAnswerKey !== false) {
      const nextKey = resolveActiveAnswerKeyByMode({
        examSourceMode,
        bookletCode: nextCode,
        baseQuestions: baseExamQuestions,
        orderSeed: bookletOrderSeed,
        externalKeys: externalPublisherConfig.answerKeys,
        optionCount: gradeProfile.optionCount,
        fallbackKey: answerKeyRaw,
      });
      setAnswerKeyRaw(nextKey);
    }
    if (opts?.studentName !== undefined) setStudentName(opts.studentName);
    if (opts?.studentNumber !== undefined) setStudentNumber(opts.studentNumber);
    if (opts?.classroom !== undefined) setClassroom(opts.classroom);
    setCover((prev) => ({
      ...prev,
      bookletCode: nextCode,
      bookletNumber: opts?.bookletNumber ?? prev.bookletNumber,
      gradeLabel: prev.gradeLabel || gradeProfile.shortLabel,
      questionCount: synced.activeQuestions.length,
    }));
  };

  const handleAutoAssignRegisteredStudents = (opts?: {
    includeAllGrades?: boolean;
    distributionPattern?: BookletDistributionPattern;
  }) => {
    const pattern = opts?.distributionPattern ?? 'ABCD';
    const res = assignBookletsToRegisteredStudents({
      students,
      institutionId: activeInstitution.id,
      gradeProfile,
      baseQuestions: baseExamQuestions,
      startingBookletCode: 'A',
      distributionPattern: pattern,
      startBookletNumber: defaultStartBookletNumberForGrade(gradeId),
      orderSeed: bookletOrderSeed,
      examSourceMode,
      externalKeys: externalPublisherConfig.answerKeys,
      fallbackKey: answerKeyRaw,
      includeAllGradesInInstitution: opts?.includeAllGrades ?? false,
      preserveExisting: false,
    });
    if (res.assignedCount === 0) {
      showToast(
        `${activeInstitution.name} için kayıtlı öğrenci bulunamadı; sağ üstteki Öğrenci Paneli’nden öğrenci ekleyebilirsiniz.`
      );
      return;
    }
    setStudents(res.updatedStudents);
    setBatchAssignments(res.assignments);
    const first = res.assignments[0];
    if (first) {
      handleSelectBookletVariant(first.bookletCode, {
        bookletNumber: first.bookletNumber,
        studentName: first.studentName,
        studentNumber: first.studentNumber8,
        classroom: first.classroom,
        autoSyncAnswerKey: true,
      });
    }
    showToast(
      `${res.assignedCount} kayıtlı öğrenciye ${
        examSourceMode === 'farkli-yayin' ? 'farklı yayın denemesi' : `${gradeProfile.shortLabel} denemesi`
      } için otomatik ${pattern === 'AB' ? 'A-B' : pattern === 'ABCD' ? 'A-B-C-D' : 'A'} kitapçık yerleştirildi.`
    );
  };

  const handleSelectPublisherPreset = (preset: ExternalPublisherExamPreset) => {
    setActivePublisherPresetId(preset.id);
    setExamSourceMode('farkli-yayin');
    const targetProf = getGradeProfile(preset.gradeId);
    const nextBaseQuestions = buildAutoExamQuestions(preset.gradeId, 'dengeli');
    const nextCode: BookletCode =
      preset.bookletMode === 'A'
        ? 'A'
        : preset.bookletMode === 'AB' && (cover.bookletCode === 'C' || cover.bookletCode === 'D')
          ? 'A'
          : cover.bookletCode;
    const synced = syncBookletVariantsAndOpticalKeys(
      nextBaseQuestions,
      nextCode,
      bookletOrderSeed
    );
    setGradeId(preset.gradeId);
    setMebOverride(null);
    setBaseExamQuestions(nextBaseQuestions);
    setQuestions(synced.activeQuestions);
    setPenaltyDivisor(targetProf.penaltyDivisor);
    setClassroom(defaultClassroomForGrade(preset.gradeId));
    setExternalPublisherConfig({
      publisherName: preset.publisherName,
      examTitle: preset.examTitle,
      examDate: preset.examDate,
      gradeId: preset.gradeId,
      optionCount: preset.optionCount,
      questionCount: preset.questionCount,
      selectedSubjectId: 'all',
      bookletMode: preset.bookletMode,
      answerKeys: { ...preset.answerKeys },
    });
    const syncedKey = preset.answerKeys[nextCode] || preset.answerKeys.A || answerKeyRaw;
    setAnswerKeyRaw(syncedKey);
    setCover((prev) => ({
      ...prev,
      bookletCode: nextCode,
      examTitle: preset.examTitle || preset.publisherName,
      subtitle: buildGradeAppropriateSubtitle(targetProf),
      gradeLabel: targetProf.shortLabel,
      durationMinutes: targetProf.durationMinutes,
      questionCount: preset.questionCount || synced.activeQuestions.length,
      penaltyRuleLabel: formatPenaltyRuleLabel(targetProf.penaltyDivisor, true),
    }));
    showToast(
      `Yayın yüklendi: ${preset.publisherName} · ${targetProf.shortLabel} (${
        preset.bookletMode === 'A'
          ? 'Tek A'
          : preset.bookletMode === 'AB'
            ? 'A - B'
            : 'A - B - C - D'
      })`
    );
  };

  const handleSavePublisherPreset = (asNew = false) => {
    const input = configToPresetInput(externalPublisherConfig, gradeProfile, questions.length);
    const res = upsertPublisherPreset(publisherPresets, {
      ...input,
      id: asNew ? undefined : activePublisherPresetId ?? undefined,
    });
    setPublisherPresets(res.list);
    setActivePublisherPresetId(res.saved.id);
    showToast(
      `${res.saved.publisherName} (${res.saved.examTitle}) yayın kütüphanesine kaydedildi.`
    );
  };

  const handleDeletePublisherPreset = (presetId: string) => {
    setPublisherPresets((prev) => removePublisherPresetFromList(prev, presetId));
    if (activePublisherPresetId === presetId) {
      setActivePublisherPresetId(null);
    }
    showToast('Seçili yayın profili kütüphaneden kaldırıldı.');
  };

  const handleApplyGoogleFormSubmissions = (params: {
    submissions: GoogleFormStudentSubmission[];
    pattern: BookletDistributionPattern;
    groupByClassroom: boolean;
  }) => {
    if (params.submissions.length === 0) {
      showToast('Aktarılacak Google Form başvurusu bulunamadı.');
      return;
    }
    const merged = mergeGoogleFormSubmissionsIntoStudents(
      students,
      params.submissions,
      activeInstitution
    );
    const enrichedAssignments = merged.assignments.map((row) => ({
      ...row,
      answerKey: resolveActiveAnswerKeyByMode({
        examSourceMode,
        bookletCode: row.bookletCode,
        baseQuestions: baseExamQuestions,
        orderSeed: bookletOrderSeed,
        externalKeys: externalPublisherConfig.answerKeys,
        optionCount: gradeProfile.optionCount,
        fallbackKey: answerKeyRaw,
      }),
    }));
    setStudents(merged.nextStudents);
    setBatchAssignments(enrichedAssignments);

    const first = enrichedAssignments[0];
    if (first) {
      handleSelectBookletVariant(first.bookletCode, {
        bookletNumber: first.bookletNumber,
        studentName: first.studentName,
        studentNumber: first.studentNumber8,
        classroom: first.classroom,
        autoSyncAnswerKey: true,
      });
    }
    showToast(
      `Google Form'dan ${merged.addedCount} yeni öğrenci eklendi, ${merged.updatedCount} kayıt güncellendi (${
        params.pattern === 'AB' ? 'A - B' : params.pattern === 'ABCD' ? 'A - B - C - D' : 'Tek A'
      } dağıtımı uygulandı).`
    );
  };

  const handleGenerateGoogleFormsOpticalPdf = async (
    submissions: GoogleFormStudentSubmission[]
  ) => {
    if (submissions.length === 0) {
      showToast('Optik oluşturmak için önce Google Form yanıtlarını yükleyin.');
      return;
    }
    setExportBusy(true);
    try {
      const entries = submissions.map((s, idx) => ({
        bookletCode: s.bookletCode,
        bookletNumber: normalizeBookletNumber(s.bookletNumber, idx + 1),
        studentName: s.fullName,
        studentNumber8: s.studentNumber8,
        classroom: s.classroom,
      }));
      const effectiveTitle =
        examSourceMode === 'farkli-yayin'
          ? externalPublisherConfig.examTitle ||
            externalPublisherConfig.publisherName ||
            cover.examTitle
          : cover.examTitle;
      const bytes = await generateMultiBookletOpticalPdf({
        cover: { ...cover, examTitle: effectiveTitle },
        totalQuestions: omrActiveQuestions.length,
        optionCount: gradeProfile.optionCount,
        gradeProfile,
        institutionCode8: activeInstitution.code8,
        selectedSubjectId: externalPublisherConfig.selectedSubjectId,
        subjectsOverride: activeOmrSubjectSpec
          ? [{ ...activeOmrSubjectSpec, questionCount: omrActiveQuestions.length }]
          : undefined,
        entries,
      });
      const blob = uint8ArrayToPdfBlob(bytes);
      triggerDownload(
        blob,
        `Google-Form-Otomatik-Optikler-${entries.length}-Sayfa-${activeInstitution.code8}.pdf`
      );
      showToast(
        `${entries.length} Google Form katılımcısı için kişiye özel otomatik optik formlar (.PDF) indirildi.`
      );
    } catch (err) {
      console.error('Google Form optik PDF hatası:', err);
      showToast('Google Form otomatik optik PDF oluşturulurken bir hata oluştu.');
    } finally {
      setExportBusy(false);
    }
  };

  const handleReshuffleBookletOrder = () => {
    const nextSeed = bookletOrderSeed + 1;
    setBookletOrderSeed(nextSeed);
    const synced = syncBookletVariantsAndOpticalKeys(
      baseExamQuestions,
      cover.bookletCode,
      nextSeed
    );
    setQuestions(synced.activeQuestions);
    setAnswerKeyRaw(synced.activeAnswerKey);
    if (batchAssignments.length > 0) {
      setBatchAssignments((prev) =>
        prev.map((row) => ({ ...row, answerKey: synced.allAnswerKeys[row.bookletCode] }))
      );
    }
    showToast(
      `Zorluk derecesi korunarak A-B-C-D kitapçık soruları yeniden sıralandı (Düzen #${nextSeed + 1}) ve optik cevap anahtarı eş zamanlı güncellendi.`
    );
  };

  const handleApplyMebCurriculum = (
    override: DynamicCurriculumOverride,
    generatedQuestions: ExamQuestion[]
  ) => {
    setMebOverride(override);
    setBaseExamQuestions(generatedQuestions);
    const synced = syncBookletVariantsAndOpticalKeys(
      generatedQuestions,
      cover.bookletCode,
      bookletOrderSeed
    );
    setQuestions(synced.activeQuestions);
    setAnswerKeyRaw(synced.activeAnswerKey);
    setStudentAnswersRaw('');
    setHasLiveAnalysis(false);
    setCover((prev) => ({
      ...prev,
      questionCount: synced.activeQuestions.length,
    }));
    showToast(`MEB PDF "${override.sourceName}" aktif müfredat olarak uygulandı.`);
  };

  const handleClearMebCurriculum = () => {
    setMebOverride(null);
    const nextQuestions = buildAutoExamQuestions(gradeId, 'dengeli');
    setBaseExamQuestions(nextQuestions);
    const synced = syncBookletVariantsAndOpticalKeys(
      nextQuestions,
      cover.bookletCode,
      bookletOrderSeed
    );
    setQuestions(synced.activeQuestions);
    setAnswerKeyRaw(synced.activeAnswerKey);
    setStudentAnswersRaw('');
    setHasLiveAnalysis(false);
    setCover((prev) => ({
      ...prev,
      questionCount: synced.activeQuestions.length,
    }));
    showToast(`${gradeProfile.shortLabel} standart müfredatına dönüldü.`);
  };

  const handleSelectGrade = (nextGradeId: GradeLevelId) => {
    setGradeId(nextGradeId);
    setMebOverride(null);
    setBatchAssignments([]);
    const nextProfile = getGradeProfile(nextGradeId);
    const nextQuestions = buildAutoExamQuestions(nextGradeId, 'dengeli');
    const synced = syncBookletVariantsAndOpticalKeys(
      nextQuestions,
      cover.bookletCode,
      bookletOrderSeed
    );
    const variant = synced.activeQuestions;
    const nextStartNum = String(defaultStartBookletNumberForGrade(nextGradeId)).padStart(6, '0');
    setBaseExamQuestions(nextQuestions);
    setQuestions(variant);
    setPenaltyDivisor(nextProfile.penaltyDivisor);
    setClassroom(defaultClassroomForGrade(nextGradeId));
    setStudentAnswersRaw('');
    setHasLiveAnalysis(false);
    setAnswerKeyRaw(synced.activeAnswerKey);
    setAiCoachSummary(undefined);
    setExternalPublisherConfig((prev) => ({
      ...prev,
      gradeId: nextGradeId,
      optionCount: nextProfile.optionCount,
      selectedSubjectId: 'all',
      questionCount: undefined,
    }));
    setCover((prev) => ({
      ...prev,
      examTitle: nextProfile.examName,
      subtitle: buildGradeAppropriateSubtitle(nextProfile),
      gradeLabel: nextProfile.shortLabel,
      bookletNumber: nextStartNum,
      durationMinutes: nextProfile.durationMinutes,
      questionCount: variant.length,
      penaltyRuleLabel: formatPenaltyRuleLabel(nextProfile.penaltyDivisor, true),
    }));
    showToast(`${nextProfile.label} profili (${variant.length} soru) yüklendi.`);
  };

  const handleChangeOmrGradeProfile = (nextGradeId: GradeLevelId) => {
    setGradeId(nextGradeId);
    setMebOverride(null);
    setBatchAssignments([]);
    const nextProfile = getGradeProfile(nextGradeId);
    const nextQuestions = buildAutoExamQuestions(nextGradeId, 'dengeli');
    const synced = syncBookletVariantsAndOpticalKeys(
      nextQuestions,
      cover.bookletCode,
      bookletOrderSeed
    );
    const variant = synced.activeQuestions;
    const nextStartNum = String(defaultStartBookletNumberForGrade(nextGradeId)).padStart(6, '0');
    setBaseExamQuestions(nextQuestions);
    setQuestions(variant);
    setPenaltyDivisor(nextProfile.penaltyDivisor);
    setClassroom(defaultClassroomForGrade(nextGradeId));
    setStudentAnswersRaw('');
    setHasLiveAnalysis(false);
    setAiCoachSummary(undefined);

    if (examSourceMode === 'farkli-yayin') {
      setExternalPublisherConfig((prev) => ({
        ...prev,
        gradeId: nextGradeId,
        optionCount: nextProfile.optionCount,
        questionCount: variant.length,
        selectedSubjectId: 'all',
      }));
      const preservedExtKey = resolveActiveAnswerKeyByMode({
        examSourceMode: 'farkli-yayin',
        bookletCode: cover.bookletCode,
        baseQuestions: nextQuestions,
        orderSeed: bookletOrderSeed,
        externalKeys: externalPublisherConfig.answerKeys,
        optionCount: nextProfile.optionCount,
        fallbackKey: synced.activeAnswerKey,
      });
      setAnswerKeyRaw(preservedExtKey);
    } else {
      setExternalPublisherConfig((prev) => ({
        ...prev,
        gradeId: nextGradeId,
        optionCount: nextProfile.optionCount,
        selectedSubjectId: 'all',
        questionCount: undefined,
      }));
      setAnswerKeyRaw(synced.activeAnswerKey);
    }

    setCover((prev) => ({
      ...prev,
      examTitle: activePrizeExam
        ? activePrizeExam.title
        : examSourceMode === 'farkli-yayin' &&
            (externalPublisherConfig.examTitle?.trim() ||
              externalPublisherConfig.publisherName?.trim())
          ? externalPublisherConfig.examTitle?.trim() ||
            externalPublisherConfig.publisherName?.trim() ||
            nextProfile.examName
          : nextProfile.examName,
      subtitle: buildGradeAppropriateSubtitle(nextProfile),
      gradeLabel: nextProfile.shortLabel,
      bookletNumber: nextStartNum,
      durationMinutes: nextProfile.durationMinutes,
      questionCount: variant.length,
      penaltyRuleLabel: formatPenaltyRuleLabel(nextProfile.penaltyDivisor, true),
    }));
    showToast(
      `Optik sınıf düzeyi ${nextProfile.shortLabel} (${nextProfile.optionCount} şık · ${variant.length} soru) olarak seçildi.`
    );
  };

  const handleChangeStudentBooklet = (studentId: string, nextCode: BookletCode) => {
    const target = students.find((s) => s.id === studentId);
    setStudents((prev) =>
      prev.map((s) =>
        s.id === studentId
          ? {
              ...s,
              assignedBookletCode: nextCode,
            }
          : s
      )
    );
    if (target && batchAssignments.length > 0) {
      const nextKey = resolveActiveAnswerKeyByMode({
        examSourceMode,
        bookletCode: nextCode,
        baseQuestions: baseExamQuestions,
        orderSeed: bookletOrderSeed,
        externalKeys: externalPublisherConfig.answerKeys,
        optionCount: gradeProfile.optionCount,
        fallbackKey: answerKeyRaw,
      });
      setBatchAssignments((prev) =>
        prev.map((row) =>
          row.studentNumber8 === target.studentNumber8
            ? { ...row, bookletCode: nextCode, answerKey: nextKey }
            : row
        )
      );
    }
    if (target && studentNumber === target.studentNumber8) {
      handleSelectBookletVariant(nextCode, {
        bookletNumber: target.assignedBookletNumber || cover.bookletNumber,
        studentName: target.fullName,
        studentNumber: target.studentNumber8,
        classroom: target.classroom,
        autoSyncAnswerKey: true,
      });
    }
  };

  const handleChangePenaltyDivisor = (nextDivisor: PenaltyDivisor) => {
    setPenaltyDivisor(nextDivisor);
    setCover((prev) => ({
      ...prev,
      penaltyRuleLabel: formatPenaltyRuleLabel(nextDivisor, true),
    }));
    showToast(`Doğru-Yanlış kuralı güncellendi: ${formatPenaltyRuleLabel(nextDivisor)}`);
  };

  const handleAddOrUpdateWatermarkPreset = (input: {
    id?: string;
    text: string;
    placement: PdfWatermarkPlacement;
    opacity: number;
    fontScale?: number;
    angleDeg?: number;
    colorHex?: string;
    stripExistingMargins?: boolean;
  }) => {
    const res = upsertWatermarkPreset(watermarkPresets, input);
    if (res.ok) {
      setWatermarkPresets(res.presets);
      if (res.saved) {
        showToast(
          res.wasUpdated
            ? `Filigran şablonu güncellendi: "${res.saved.text}"`
            : `Yeni filigran şablonu eklendi: "${res.saved.text}"`
        );
      }
    } else if (res.reason) {
      showToast(res.reason);
    }
    return {
      ok: res.ok,
      saved: res.saved,
      wasUpdated: res.wasUpdated,
      reason: res.reason,
    };
  };

  const handleDeleteWatermarkPreset = (id: string) => {
    const res = removeWatermarkPresetFromList(watermarkPresets, id);
    if (res.ok) {
      setWatermarkPresets(res.presets);
      showToast('Kayıtlı filigran şablonu listeden silindi.');
    } else if (res.reason) {
      showToast(res.reason);
    }
    return { ok: res.ok, reason: res.reason };
  };

  const unlockPortalWithInstitution = (
    inst: Institution,
    mode: 'admin' | 'password' | 'preview'
  ) => {
    const nextLoginMode: 'admin' | 'institution' =
      mode === 'admin' ? 'admin' : 'institution';
    const targetInst = nextLoginMode === 'admin' ? primaryAdminInstitution : inst;
    const preserveRestored =
      targetInst.id === activeInstitutionId ||
      initialOmrSession?.institutionId === targetInst.id;
    handleSelectInstitution(targetInst, { preserveActiveSession: preserveRestored });
    setLoginMode(nextLoginMode);
    setPortalOpen(false);
    setActiveTab('dashboard');
    setTransitionSplash({
      visible: true,
      institutionName: nextLoginMode === 'institution' ? targetInst.name : undefined,
      subtitle:
        mode === 'admin'
          ? 'Doğruluk Akademi Özel Yönetici Paneli Hazırlanıyor'
          : mode === 'preview'
            ? `${targetInst.name} Kurum Önizleme Alanı Açılıyor`
            : `${targetInst.name} Kurum Alanına Geçiliyor`,
    });
    try {
      window.sessionStorage.setItem('da_portal_unlocked_v1', '1');
      window.sessionStorage.setItem('da_login_mode_v1', nextLoginMode);
    } catch {
      // ignore storage errors
    }
    showToast(
      mode === 'admin'
        ? `Doğruluk Akademi Özel Yönetici Paneli açıldı (${targetInst.name}).`
        : mode === 'preview'
          ? `${targetInst.name} (${targetInst.code8}) kuruma özel önizleme alanı açıldı.`
          : `${targetInst.name} (${targetInst.code8}) kuruma özel alana başarıyla giriş yapıldı.`
    );
  };

  const handleOpenPortalSwitch = () => {
    setThreeDotOpen(false);
    setModulesMenuOpen(false);
    setMobileMenuOpen(false);
    setPortalOpen(true);
    try {
      window.sessionStorage.removeItem('da_portal_unlocked_v1');
    } catch {
      // ignore
    }
  };

  const handleDownloadStudentReportPdf = async () => {
    setExportBusy(true);
    try {
      const pdfBytes = await generateStudentReportCardPdf(analysis, cover, gradeProfile);
      const blob = uint8ArrayToPdfBlob(pdfBytes);
      triggerDownload(
        blob,
        buildStudentReportPdfFilename(analysis.studentName, analysis.studentNumber)
      );
      showToast(`${analysis.studentName} için 2 sayfalık profesyonel PDF Karne Analizi indirildi.`);
    } catch (err) {
      console.error('Karne PDF hatası:', err);
      showToast('Karne PDF hazırlanırken bir hata oluştu; lütfen tekrar deneyin.');
    } finally {
      setExportBusy(false);
    }
  };

  const handleRestoreFromSnapshotFields = (fields: {
    gradeId?: GradeLevelId;
    studentAnswersRaw?: string;
    answerKeyRaw?: string;
    studentName?: string;
    studentNumber?: string;
    classroom?: string;
    penaltyDivisor?: PenaltyDivisor;
    examSourceMode?: ExamSourceMode;
    bookletCode?: BookletCode;
    examTitle?: string;
    examDate?: string;
    aiCoachSummary?: string;
    subjectScopeId?: string;
    publisherName?: string;
  }) => {
    const targetGrade = fields.gradeId ?? gradeId;
    const nextProfile = getGradeProfile(targetGrade);
    const nextBase = buildAutoExamQuestions(targetGrade, 'dengeli');
    const nextBooklet: BookletCode = fields.bookletCode ?? cover.bookletCode;
    const synced = syncBookletVariantsAndOpticalKeys(nextBase, nextBooklet, bookletOrderSeed);

    setGradeId(targetGrade);
    setMebOverride(null);
    setBaseExamQuestions(nextBase);
    setQuestions(synced.activeQuestions);
    if (fields.examSourceMode) setExamSourceMode(fields.examSourceMode);
    if (fields.studentAnswersRaw !== undefined) {
      setStudentAnswersRaw(fields.studentAnswersRaw);
    }
    setAnswerKeyRaw(fields.answerKeyRaw?.trim() ? fields.answerKeyRaw : synced.activeAnswerKey);
    if (fields.studentName !== undefined) setStudentName(fields.studentName);
    if (fields.studentNumber !== undefined) setStudentNumber(fields.studentNumber);
    if (fields.classroom !== undefined) setClassroom(fields.classroom);
    const nextDivisor = fields.penaltyDivisor ?? nextProfile.penaltyDivisor;
    setPenaltyDivisor(nextDivisor);
    setAiCoachSummary(fields.aiCoachSummary);
    setExternalPublisherConfig((prev) => ({
      ...prev,
      gradeId: targetGrade,
      optionCount: nextProfile.optionCount,
      selectedSubjectId: fields.subjectScopeId || 'all',
      ...(fields.publisherName !== undefined ? { publisherName: fields.publisherName } : {}),
    }));
    setCover((prev) => ({
      ...prev,
      bookletCode: nextBooklet,
      examTitle: fields.examTitle || nextProfile.examName,
      examDate: fields.examDate || prev.examDate,
      subtitle: buildGradeAppropriateSubtitle(nextProfile),
      gradeLabel: nextProfile.shortLabel,
      durationMinutes: nextProfile.durationMinutes,
      questionCount: synced.activeQuestions.length,
      penaltyRuleLabel: formatPenaltyRuleLabel(nextDivisor, true),
      isSampleDemo: false,
    }));
    setRestoredSyntheticRecord(null);
    setHasLiveAnalysis(Boolean((fields.studentAnswersRaw ?? studentAnswersRaw).trim()));
    setEvalTick((t) => t + 1);
    setActiveTab('reports');
  };

  const handleDownloadArchivedPdf = async (item: ArchivedPdfArtifact) => {
    const storedBlob = await loadPdfBlobFromIndexedDb(item.id);
    if (storedBlob) {
      triggerDownload(storedBlob, item.fileName, { skipArchive: true });
      showToast(`"${item.fileName}" kalıcı kasadan yeniden indirildi.`);
      return;
    }

    if (
      item.studentAnswersRaw?.trim() &&
      (item.category === 'karne' || item.category === 'veli-raporu')
    ) {
      try {
        const targetGrade = item.gradeId ?? gradeId;
        const targetProfile = getGradeProfile(targetGrade);
        const baseQs = buildAutoExamQuestions(targetGrade, 'dengeli');
        const synced = syncBookletVariantsAndOpticalKeys(
          baseQs,
          item.bookletCode ?? 'A',
          bookletOrderSeed
        );
        const scopedQs = buildScopedExamQuestions({
          questions: synced.activeQuestions,
          gradeProfile: targetProfile,
          subjectScopeId: item.subjectScopeId,
        });
        const effKey = item.answerKeyRaw?.trim() || synced.activeAnswerKey;
        const evaluated = evaluateOmrExam({
          studentName: item.studentName || 'Öğrenci',
          studentNumber: item.studentNumber8 || '',
          classroom: item.classroom || defaultClassroomForGrade(targetGrade),
          examTitle: item.examTitle || targetProfile.examName,
          gradeId: targetGrade,
          penaltyDivisor: item.penaltyDivisor ?? targetProfile.penaltyDivisor,
          studentAnswers: parseAnswerString(
            item.studentAnswersRaw,
            scopedQs.length,
            targetProfile.optionCount
          ),
          answerKey: parseAnswerString(effKey, scopedQs.length, targetProfile.optionCount),
          questions: scopedQs,
          bookletCode: item.bookletCode ?? 'A',
          enforceQuestionBounds: true,
        });
        if (item.aiCoachSummary) {
          evaluated.aiCoachSummary = item.aiCoachSummary;
        }
        const regenCover: CoverConfig = {
          ...cover,
          bookletCode: item.bookletCode ?? cover.bookletCode,
          examTitle: item.examTitle || targetProfile.examName,
          examDate: item.examDate || cover.examDate,
          gradeLabel: targetProfile.shortLabel,
          questionCount: scopedQs.length,
          isSampleDemo: false,
        };
        const pdfBytes = await generateStudentReportCardPdf(evaluated, regenCover, targetProfile);
        const regenBlob = uint8ArrayToPdfBlob(pdfBytes);
        void savePdfBlobToIndexedDb(item.id, regenBlob);
        triggerDownload(regenBlob, item.fileName, { skipArchive: true });
        showToast(`"${item.fileName}" arşiv verisinden yeniden üretilip indirildi.`);
        return;
      } catch {
        // fall through to notice
      }
    }

    showToast('Bu PDF dosyasının çevrimdışı kopyası tarayıcı önbelleğinde bulunamadı.');
  };

  const handleRestoreArchivedAnalysis = (item: ArchivedPdfArtifact) => {
    if (item.studentAnswersRaw?.trim()) {
      handleRestoreFromSnapshotFields({
        gradeId: item.gradeId,
        studentAnswersRaw: item.studentAnswersRaw,
        answerKeyRaw: item.answerKeyRaw,
        studentName: item.studentName,
        studentNumber: item.studentNumber8,
        classroom: item.classroom,
        penaltyDivisor: item.penaltyDivisor,
        examSourceMode: item.examSourceMode,
        bookletCode: item.bookletCode,
        examTitle: item.examTitle,
        examDate: item.examDate,
        aiCoachSummary: item.aiCoachSummary,
        subjectScopeId: item.subjectScopeId,
      });
      showToast(`${item.studentName || item.title} analizi geri açıldı.`);
      return;
    }
    if (item.category === 'haftalik-liste') {
      setActiveTab('weekly');
    } else if (item.category === 'optik') {
      setActiveTab('omr');
    } else if (item.category === 'kitapcik') {
      setActiveTab('generator');
    } else {
      setActiveTab('reports');
    }
    showToast(`${item.title} ilgili modülde açıldı.`);
  };

  const handleRestoreExamRecord = (rec: PersistedExamRecord) => {
    if (rec.studentAnswersRaw?.trim()) {
      setRestoredSyntheticRecord(null);
      handleRestoreFromSnapshotFields({
        gradeId: rec.gradeId,
        studentAnswersRaw: rec.studentAnswersRaw,
        answerKeyRaw: rec.answerKeyRaw,
        studentName: rec.studentName,
        studentNumber: rec.studentNumber8,
        classroom: rec.classroom,
        penaltyDivisor: rec.penaltyDivisor,
        examSourceMode: rec.examSource === 'farkli-yayin' ? 'farkli-yayin' : 'kurum',
        bookletCode: rec.bookletCode,
        examTitle: rec.examTitle,
        examDate: rec.examDate,
        aiCoachSummary: rec.aiCoachSummary,
        subjectScopeId: rec.subjectScopeId,
        publisherName: rec.publisherName,
      });
      showToast(`${rec.studentName} — okutulmuş optik analizi tek tıkla karneye dönüştürüldü.`);
      return;
    }
    setStudentName(rec.studentName);
    setStudentNumber(rec.studentNumber8);
    setClassroom(rec.classroom);
    setGradeId(rec.gradeId);
    setCover((prev) => ({
      ...prev,
      examTitle: rec.examTitle,
      examDate: rec.examDate,
      bookletCode: rec.bookletCode || prev.bookletCode,
      isSampleDemo: false,
    }));
    setAiCoachSummary(rec.aiCoachSummary);
    setRestoredSyntheticRecord(rec);
    setHasLiveAnalysis(true);
    setActiveTab('reports');
    showToast(`${rec.studentName} — Analiz Kasası kaydı tek tıkla karneye dönüştürüldü.`);
  };

  const handleDeleteArchivedPdf = (id: string) => {
    setArchivedPdfs((prev) => prev.filter((item) => item.id !== id));
    void deletePdfBlobFromIndexedDb(id);
    showToast('Arşivlenmiş PDF kaydı kasadan silindi.');
  };

  const handleDeleteExamRecord = (id: string) => {
    setExamHistoryByInst((prev) => ({
      ...prev,
      [activeInstitution.id]: (prev[activeInstitution.id] ?? []).filter((r) => r.id !== id),
    }));
    void deleteExamRecordFromIndexedDb(id);
    showToast('Okutulan sınav analiz kaydı Analiz Kasası geçmişinden silindi.');
  };

  const handleDownloadSpecificBookletPdf = async (
    targetCode: BookletCode,
    customBookletNumber?: string
  ) => {
    setExportBusy(true);
    try {
      const sourcePool = baseExamQuestions.length > 0 ? baseExamQuestions : questions;
      const synced = syncBookletVariantsAndOpticalKeys(
        sourcePool,
        targetCode,
        bookletOrderSeed
      );
      const effectiveQuestions =
        targetCode === cover.bookletCode && questions.length === synced.activeQuestions.length
          ? questions
          : synced.activeQuestions;
      const effectiveCover: CoverConfig = {
        ...cover,
        bookletCode: targetCode,
        bookletNumber: customBookletNumber ?? cover.bookletNumber,
        gradeLabel: cover.gradeLabel || gradeProfile.shortLabel,
        questionCount: effectiveQuestions.length || cover.questionCount,
      };

      if (
        targetCode !== cover.bookletCode ||
        (customBookletNumber !== undefined && customBookletNumber !== cover.bookletNumber)
      ) {
        setQuestions(effectiveQuestions);
        setAnswerKeyRaw(synced.activeAnswerKey);
        setCover(effectiveCover);
      }

      const bytes = await generateBookletPdf(
        effectiveCover,
        effectiveQuestions,
        uploadedPdfBytes,
        pdfStripOptions
      );
      const blob = uint8ArrayToPdfBlob(bytes);
      const filename = buildBookletPdfFilename(
        effectiveCover,
        targetCode,
        customBookletNumber
      );
      triggerDownload(blob, filename);
      showToast(
        uploadedPdfBytes
          ? `${targetCode} Kitapçığı (${effectiveCover.academyName}) ön/arka kapaklı PDF olarak indirildi.`
          : `${targetCode} Kitapçığı (${effectiveQuestions.length} soru · ${effectiveCover.signatureName} 3D imzalı) PDF olarak indirildi.`
      );
    } catch (err) {
      console.error(`${targetCode} Kitapçığı PDF indirme hatası:`, err);
      showToast(`${targetCode} Kitapçığı PDF’i hazırlanırken bir hata oluştu; lütfen tekrar deneyin.`);
    } finally {
      setExportBusy(false);
    }
  };

  const handleDownloadBookletPdf = async () => {
    await handleDownloadSpecificBookletPdf(cover.bookletCode);
  };

  const handleDownloadAllBookletsZip = async () => {
    setExportBusy(true);
    try {
      const sourcePool = baseExamQuestions.length > 0 ? baseExamQuestions : questions;
      const zipBlob = await generateAllBookletsZip({
        cover,
        baseQuestions: sourcePool,
        orderSeed: bookletOrderSeed,
        uploadedPdfBytes,
        pdfStripOptions,
      });
      triggerDownload(
        zipBlob,
        buildAllBookletsZipFilename(cover.academyName, 'ABCD-Tum-Kitapciklar')
      );
      showToast('A, B, C ve D kitapçık PDF’leri + karşılaştırmalı cevap anahtarı tek ZIP dosyasında indirildi.');
    } catch (err) {
      console.error('A-B-C-D ZIP oluşturma hatası:', err);
      showToast('A-B-C-D kitapçık paketi hazırlanırken bir hata oluştu; lütfen tekrar deneyin.');
    } finally {
      setExportBusy(false);
    }
  };

  const handleDownloadOpticalPdf = async (
    targetCode?: BookletCode,
    customBookletNumber?: string,
    overrideStudent?: { studentName?: string; studentNumber8?: string; classroom?: string }
  ) => {
    setExportBusy(true);
    const chosenCode = targetCode ?? cover.bookletCode;
    const chosenBookletNo = customBookletNumber ?? cover.bookletNumber;
    const effStudentName = overrideStudent?.studentName ?? studentName;
    const effStudentNo = overrideStudent?.studentNumber8 ?? studentNumber;
    const effClassroom = overrideStudent?.classroom ?? classroom;
    try {
      const effectiveCover: CoverConfig = {
        ...cover,
        bookletCode: chosenCode,
        bookletNumber: chosenBookletNo,
        gradeLabel: cover.gradeLabel || gradeProfile.shortLabel,
      };
      if (
        chosenCode !== cover.bookletCode ||
        (customBookletNumber !== undefined && customBookletNumber !== cover.bookletNumber)
      ) {
        handleSelectBookletVariant(chosenCode, {
          bookletNumber: chosenBookletNo,
          studentName: overrideStudent?.studentName,
          studentNumber: overrideStudent?.studentNumber8,
          classroom: overrideStudent?.classroom,
          autoSyncAnswerKey: true,
        });
      }
      const activeKeyForSheet = resolveActiveAnswerKeyByMode({
        examSourceMode,
        bookletCode: chosenCode,
        baseQuestions: baseExamQuestions,
        orderSeed: bookletOrderSeed,
        externalKeys: externalPublisherConfig.answerKeys,
        optionCount: gradeProfile.optionCount,
        fallbackKey: answerKeyRaw,
      });
      const bytes = await generateOpticalSheetPdf(
        effectiveCover,
        omrActiveQuestions.length,
        gradeProfile.optionCount,
        {
          gradeProfile,
          studentName: effStudentName,
          studentNumber8: effStudentNo,
          institutionCode8: activeInstitution.code8,
          classroom: effClassroom,
          selectedSubjectId: externalPublisherConfig.selectedSubjectId,
          subjectsOverride: activeOmrSubjectSpec
            ? [{ ...activeOmrSubjectSpec, questionCount: omrActiveQuestions.length }]
            : undefined,
          activeAnswerKey: activeKeyForSheet,
          examSourceMode,
        }
      );
      const blob = uint8ArrayToPdfBlob(bytes);
      const filename = buildOpticalPdfFilename(
        effectiveCover,
        chosenCode,
        chosenBookletNo,
        effStudentNo
      );
      triggerDownload(blob, filename);
      showToast(`${chosenCode} kitapçığı (No: ${normalizeBookletNumber(chosenBookletNo)}) optik cevap kağıdı PDF’i indirildi.`);
    } catch (err) {
      console.error('Optik PDF hatası:', err);
      showToast(`${chosenCode} Kitapçığı optik form PDF’i hazırlanırken bir hata oluştu.`);
    } finally {
      setExportBusy(false);
    }
  };

  const buildOpticalAnswerKeysByBooklet = (): Partial<Record<BookletCode, string>> =>
    BOOKLET_CODES.reduce(
      (acc, code) => ({
        ...acc,
        [code]: resolveActiveAnswerKeyByMode({
          examSourceMode,
          bookletCode: code,
          baseQuestions: baseExamQuestions,
          orderSeed: bookletOrderSeed,
          externalKeys: externalPublisherConfig.answerKeys,
          optionCount: gradeProfile.optionCount,
          fallbackKey: answerKeyRaw,
        }),
      }),
      {} as Partial<Record<BookletCode, string>>
    );

  const handleDownloadAllOpticalPdf = async () => {
    setExportBusy(true);
    try {
      const bytes = await generateMultiBookletOpticalPdf({
        cover,
        totalQuestions: omrActiveQuestions.length,
        optionCount: gradeProfile.optionCount,
        gradeProfile,
        institutionCode8: activeInstitution.code8,
        studentName,
        studentNumber8: studentNumber,
        classroom,
        selectedSubjectId: externalPublisherConfig.selectedSubjectId,
        subjectsOverride: activeOmrSubjectSpec
          ? [{ ...activeOmrSubjectSpec, questionCount: omrActiveQuestions.length }]
          : undefined,
        answerKeysByBooklet: buildOpticalAnswerKeysByBooklet(),
        examSourceMode,
      });
      const blob = uint8ArrayToPdfBlob(bytes);
      triggerDownload(
        blob,
        `Optik-Formlari-ABCD-4-Sayfa-${activeInstitution.code8}.pdf`
      );
      showToast('A, B, C ve D kitapçıkları için 4 sayfalık toplu Optik Form PDF’i indirildi.');
    } catch (err) {
      console.error('A-B-C-D Optik PDF hatası:', err);
      showToast('A-B-C-D optik form PDF’i hazırlanırken bir hata oluştu.');
    } finally {
      setExportBusy(false);
    }
  };

  const handleDownloadRegisteredOpticalPdf = async (
    selectedStudentsOverride?: StudentRecord[]
  ) => {
    const hasCustomSelection =
      Array.isArray(selectedStudentsOverride) && selectedStudentsOverride.length > 0;
    const targetStudents = hasCustomSelection
      ? selectedStudentsOverride
      : students.filter((s) => s.institutionId === activeInstitution.id);
    if (targetStudents.length === 0) {
      showToast('Kayıtlı veya seçili öğrenci bulunamadı; önce öğrenci ekleyin veya seçin.');
      return;
    }
    setExportBusy(true);
    try {
      const entries = targetStudents.map((stu, idx) => ({
        bookletCode:
          stu.assignedBookletCode && BOOKLET_CODES.includes(stu.assignedBookletCode)
            ? stu.assignedBookletCode
            : BOOKLET_CODES[idx % BOOKLET_CODES.length],
        bookletNumber: normalizeBookletNumber(stu.assignedBookletNumber, idx + 1),
        studentName: stu.fullName,
        studentNumber8: stu.studentNumber8,
        classroom: stu.classroom,
      }));
      const bytes = await generateMultiBookletOpticalPdf({
        cover,
        totalQuestions: omrActiveQuestions.length,
        optionCount: gradeProfile.optionCount,
        gradeProfile,
        institutionCode8: activeInstitution.code8,
        selectedSubjectId: externalPublisherConfig.selectedSubjectId,
        subjectsOverride: activeOmrSubjectSpec
          ? [{ ...activeOmrSubjectSpec, questionCount: omrActiveQuestions.length }]
          : undefined,
        answerKeysByBooklet: buildOpticalAnswerKeysByBooklet(),
        examSourceMode,
        entries,
      });
      const blob = uint8ArrayToPdfBlob(bytes);
      const filePrefix = hasCustomSelection
        ? 'Secili-Sinif-Ve-Ogrenciler-Optik'
        : 'Kayitli-Ogrenciler-ABCD-Optik';
      triggerDownload(
        blob,
        `${filePrefix}-${entries.length}-Sayfa-${activeInstitution.code8}.pdf`
      );
      showToast(
        `${entries.length} ${hasCustomSelection ? 'seçili ' : 'kayıtlı '}öğrenci için A-B-C-D kitapçıklı kişiye özel optik formlar (${entries.length} sayfa PDF) indirildi.`
      );
    } catch (err) {
      console.error('Kayıtlı öğrenci optik PDF hatası:', err);
      showToast('Kayıtlı öğrenci optik formları hazırlanırken bir hata oluştu.');
    } finally {
      setExportBusy(false);
    }
  };

  const handleDownloadAllOpticalZip = async () => {
    setExportBusy(true);
    try {
      const zipBlob = await generateAllOpticalFormsZip({
        cover,
        totalQuestions: omrActiveQuestions.length,
        optionCount: gradeProfile.optionCount,
        gradeProfile,
        institutionCode8: activeInstitution.code8,
        studentName,
        studentNumber8: studentNumber,
        classroom,
        selectedSubjectId: externalPublisherConfig.selectedSubjectId,
        subjectsOverride: activeOmrSubjectSpec
          ? [{ ...activeOmrSubjectSpec, questionCount: omrActiveQuestions.length }]
          : undefined,
        answerKeysByBooklet: buildOpticalAnswerKeysByBooklet(),
        examSourceMode,
      });
      triggerDownload(
        zipBlob,
        buildAllBookletsZipFilename(cover.academyName, 'ABCD-Optik-Formlari')
      );
      showToast('A, B, C, D ayrı optik PDF’leri ve birleştirilmiş 4 sayfalık PDF ZIP olarak indirildi.');
    } catch (err) {
      console.error('Optik ZIP hatası:', err);
      showToast('A-B-C-D optik ZIP paketi hazırlanırken bir hata oluştu.');
    } finally {
      setExportBusy(false);
    }
  };

  const handleDownloadZip = async () => {
    setExportBusy(true);
    try {
      const zipBlob = await generateCompleteSystemZip({
        cover,
        questions,
        baseQuestions: baseExamQuestions,
        orderSeed: bookletOrderSeed,
        analysis,
        uploadedPdfBytes,
        pdfStripOptions,
        optionCount: gradeProfile.optionCount,
        gradeProfile,
        studentName,
        studentNumber8: studentNumber,
        classroom,
      });
      triggerDownload(zipBlob, 'Dogruluk-Akademi-Tam-Paket.zip');
      showToast('A-B-C-D kitapçıkları, 3D kapaklı PDF, optik form ve karneleri içeren Tam Paket ZIP indirildi.');
    } catch (err) {
      console.error('Tam ZIP hatası:', err);
      showToast('Tam paket ZIP oluşturulurken bir hata oluştu.');
    } finally {
      setExportBusy(false);
    }
  };

  const handleDownloadSourceZip = async () => {
    setExportBusy(true);
    try {
      const resp = await fetch('/api/export/app-zip');
      if (!resp.ok) throw new Error('Uygulama ZIP dosyası indirilemedi');
      const blob = await resp.blob();
      triggerDownload(blob, 'Dogruluk-Akademi-Uygulama-Kaynak-Kodu.zip');
      showToast('Tam uygulama proje kaynak kodu ZIP dosyası indirildi.');
    } catch (err) {
      console.error('Kaynak ZIP hatası:', err);
      showToast('Uygulama kaynak kodu ZIP dosyası indirilemedi.');
    } finally {
      setExportBusy(false);
    }
  };

  const smartRecommendations = useMemo(
    () =>
      buildSmartRecommendations({
        activeInstitution,
        gradeProfile,
        analysis,
        questionsCount: questions.length,
        calendarCount: calendarEvents.filter((e) => e.institutionId === activeInstitution.id).length,
        hasLiveAnalysis,
      }),
    [activeInstitution, gradeProfile, analysis, questions.length, calendarEvents, hasLiveAnalysis]
  );

  const handleAddCalendarEvent = (ev: EducationCalendarEvent) => {
    setCalendarEvents((prev) => [ev, ...prev]);
    showToast(`Takvime eklendi: ${ev.title} (${ev.date})`);
  };

  const handleBulkAddCalendarEvents = (events: EducationCalendarEvent[]) => {
    if (events.length === 0) return;
    setCalendarEvents((prev) => [...events, ...prev]);
    showToast(`${events.length} toplu telafi etütü Eğitim Takvimine eklendi.`);
  };

  const handleScheduleRemedial = (topicGap: TopicGapMetric) => {
    const ev = buildRemedialCalendarEvent({
      topicGap,
      institutionId: activeInstitution.id,
      gradeId,
      classroom,
    });
    handleAddCalendarEvent(ev);
  };

  const handleExecuteRecommendation = (rec: SmartRecommendation) => {
    if (rec.actionType === 'apply-balanced-exam') {
      const next = buildAutoExamQuestions(gradeId, 'dengeli', questions.length);
      setBaseExamQuestions(next);
      const synced = syncBookletVariantsAndOpticalKeys(next, cover.bookletCode, bookletOrderSeed);
      setQuestions(synced.activeQuestions);
      setAnswerKeyRaw(synced.activeAnswerKey);
      showToast(`${gradeProfile.shortLabel} için ÖSYM standardında dengeli ${synced.activeQuestions.length} soruluk deneme hazırlandı.`);
    } else if (rec.actionType === 'apply-hard-exam') {
      const next = buildAutoExamQuestions(gradeId, 'zor', questions.length);
      setBaseExamQuestions(next);
      const synced = syncBookletVariantsAndOpticalKeys(next, cover.bookletCode, bookletOrderSeed);
      setQuestions(synced.activeQuestions);
      setAnswerKeyRaw(synced.activeAnswerKey);
      showToast(`${gradeProfile.shortLabel} için derece seçici zorlukta deneme oluşturuldu.`);
    } else if (rec.actionType === 'add-calendar-remedial') {
      const gap =
        analysis.topicGaps.find((t) => t.topic === rec.payload?.topic) ??
        analysis.topicGaps[0];
      if (gap) {
        handleScheduleRemedial(gap);
      }
      setActiveTab('calendar');
    } else if (rec.actionType === 'open-editor') {
      setActiveTab('editor');
    } else if (rec.actionType === 'open-calendar') {
      setActiveTab('calendar');
    } else if (rec.actionType === 'open-poster') {
      setActiveTab('poster');
    } else if (rec.actionType === 'open-reports') {
      setActiveTab('reports');
    } else if (rec.actionType === 'download-zip') {
      void handleDownloadZip();
    }
  };

  const handleDriveSignIn = async () => {
    const { user, accessToken } = await signInWithGoogleDrive();
    setDriveUser(user);
    setDriveToken(accessToken);
    showToast(`Google Drive bağlandı: ${user.email || user.displayName}`);
  };

  const handleDriveSignOut = async () => {
    await signOutGoogleDrive();
    setDriveUser(null);
    setDriveToken(null);
    showToast('Google Drive oturumu kapatıldı.');
  };

  const buildDefaultWeeklyFilesForDrive = async (): Promise<DriveUploadPayload[]> => {
    if (weeklyBuilderRef.current) {
      return weeklyBuilderRef.current();
    }
    const sampleEntries = buildSampleWeeklyCohort({
      institution: activeInstitution,
      gradeId,
      questionCount: 50,
      existingStudents: students,
    });
    const rows = computeWeeklyComparison({
      entries: sampleEntries,
      kts1TotalQuestions: 50,
      kts2TotalQuestions: 50,
      gradeProfile,
    });
    const pdfBytes = await generateWeeklyRankingPdf({
      rows,
      academyName: activeInstitution.name,
      institutionCode8: activeInstitution.code8,
      kts1Name: 'Haftalık 1 (KTS-1)',
      kts2Name: 'Haftalık 2 (KTS-2)',
      kts1QuestionCount: 50,
      kts2QuestionCount: 50,
      gradeProfile,
      cover,
    });
    const excelBlob = buildWeeklyComparisonWorkbookBlob({
      rows,
      academyName: activeInstitution.name,
      kts1Name: 'Haftalık 1 (KTS-1)',
      kts2Name: 'Haftalık 2 (KTS-2)',
      gradeLabel: gradeProfile.shortLabel,
    });
    const htmlStr = buildWeeklyPcStandaloneHtml({
      rows,
      academyName: activeInstitution.name,
      institutionCode8: activeInstitution.code8,
      kts1Name: 'Haftalık 1 (KTS-1)',
      kts2Name: 'Haftalık 2 (KTS-2)',
      kts1QuestionCount: 50,
      kts2QuestionCount: 50,
      gradeLabel: gradeProfile.shortLabel,
      signatureName: cover.signatureName,
    });
    return [
      {
        fileName: `Pano-Asma-Sirali-Liste-${gradeProfile.id}.pdf`,
        mimeType: 'application/pdf',
        blob: uint8ArrayToPdfBlob(pdfBytes),
      },
      {
        fileName: `Haftalik-Karsilastirma-${gradeProfile.id}.xlsx`,
        mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        blob: excelBlob,
      },
      {
        fileName: `Bilgisayarda-Ac-Haftalik-Liste-${gradeProfile.id}.html`,
        mimeType: 'text/html',
        blob: new Blob([htmlStr], { type: 'text/html;charset=utf-8' }),
      },
    ];
  };

  const executeDriveUpload = async (
    payloads: DriveUploadPayload[],
    existingFiles: DriveFileItem[],
    overwrite: boolean
  ) => {
    if (!driveToken) return;
    setDriveBusy(true);
    try {
      const folderId = await ensureDriveFolder(driveToken, 'Doğruluk Akademi Arşivi');
      for (const item of payloads) {
        const found = existingFiles.find((f) => f.name === item.fileName);
        await uploadBlobToGoogleDrive(driveToken, {
          fileName: item.fileName,
          mimeType: item.mimeType,
          blob: item.blob,
          folderId: found && overwrite ? undefined : folderId,
          overwriteFileId: found && overwrite ? found.id : undefined,
        });
      }
      showToast(`${payloads.length} dosya Google Drive ("Doğruluk Akademi Arşivi") klasörüne kaydedildi.`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Google Drive yüklemesi başarısız oldu.');
    } finally {
      setDriveBusy(false);
    }
  };

  const handleSaveWeeklyToDrive = async (payloads: DriveUploadPayload[]) => {
    if (!driveToken) {
      setActiveTab('drive');
      return;
    }
    setDriveBusy(true);
    try {
      const existingFiles = await listGoogleDriveFiles(driveToken, '');
      const collisions = payloads.filter((p) =>
        existingFiles.some((f) => f.name === p.fileName)
      );
      if (collisions.length > 0) {
        setDriveBusy(false);
        setDriveSaveConfirm({
          open: true,
          payloads,
          existingFiles,
          collisionNames: collisions.map((c) => c.fileName),
        });
        return;
      }
      await executeDriveUpload(payloads, existingFiles, false);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Google Drive yüklemesi başarısız oldu.');
      setDriveBusy(false);
    }
  };

  const activeStudentParentPhone = useMemo(
    () =>
      students.find(
        (s) =>
          (studentNumber && s.studentNumber8 === studentNumber) ||
          (studentName && s.fullName === studentName)
      )?.parentPhone,
    [students, studentNumber, studentName]
  );

  const handleTabNavigation = (tab: ActiveTab, requestedOmrMode?: 'omr' | 'open-ended') => {
    const permMap: Partial<Record<ActiveTab, AppPermissionKey>> = {
      omr: 'omrOkuma',
      generator: 'denemeUretici',
      editor: 'denemeEditoru',
      calendar: 'egitimTakvimi',
      poster: 'afis3D',
    };
    const requiredKey = permMap[tab];
    if (requiredKey) {
      const check = canInstitutionUseModule(activeInstitution, requiredKey);
      if (!check.allowed) {
        showToast(check.reason || 'Bu modül kurum yetki ayarlarınızda kapalı.');
        return;
      }
    }
    if (tab === 'omr') {
      setOmrInitialMode(requestedOmrMode ?? 'omr');
    }
    setActiveTab(tab);
    setMobileMenuOpen(false);
    setModulesMenuOpen(false);
    setThreeDotOpen(false);
    setSearchFocused(false);
  };

  const globalSearchResults = useMemo(
    () =>
      searchWorkspaceEntities({
        query: globalSearchQuery,
        students:
          loginMode === 'admin'
            ? students.filter((s) => s.institutionId === activeInstitution.id)
            : students,
        institutions: loginMode === 'admin' ? [activeInstitution] : institutions,
        activeInstitutionId: activeInstitution.id,
      }),
    [globalSearchQuery, students, institutions, activeInstitution, loginMode]
  );

  const threeDotQuickItems: Array<{
    id: string;
    label: string;
    sublabel: string;
    tab: ActiveTab;
    omrMode?: 'omr' | 'open-ended';
    icon: typeof LayoutDashboard;
  }> = [
    { id: 'td-overview', label: 'Genel Bakış', sublabel: 'Ana kontrol paneli ve 3–5. sınıf ayarı', tab: 'dashboard', icon: LayoutDashboard },
    { id: 'td-weekly', label: 'Haftalık Liste (KTS)', sublabel: 'Sıralama, ilk 3 rozeti, Pano PDF & Excel', tab: 'weekly', icon: TrendingUp },
    { id: 'td-omr', label: 'Optik Okuma (OMR)', sublabel: 'Çoktan seçmeli optik cevap analizi', tab: 'omr', omrMode: 'omr', icon: Camera },
    { id: 'td-open-ended', label: '10 Soruluk Açık Uçlu Kağıt', sublabel: 'Yazılı kağıdı & çözüm analizi', tab: 'omr', omrMode: 'open-ended', icon: FileText },
    { id: 'td-generator', label: 'Deneme & PDF · Soru İşleyici', sublabel: 'PDF yükle, 20 soruluk yazılı seç, kitapçık al', tab: 'generator', icon: FilePlus2 },
    { id: 'td-editor', label: 'Deneme Editörü', sublabel: 'Grafik, tablo, matematik ve resimli İngilizce', tab: 'editor', icon: PenSquare },
    { id: 'td-reports', label: 'Karne & Veli Mesaj Şablonları', sublabel: 'WhatsApp / SMS taslakları ve PDF karne', tab: 'reports', icon: Award },
    { id: 'td-calendar', label: 'Eğitim Takvimi', sublabel: 'Deneme ve telafi etüt programı', tab: 'calendar', icon: CalendarDays },
    { id: 'td-poster', label: '3D Afiş & QR', sublabel: 'Kurumsal afiş, Google Form linki ve QR kod', tab: 'poster', icon: ImageIcon },
    { id: 'td-forms', label: 'Google Formlar & Otomatik Optik', sublabel: 'Excel başvuru yükleme ve A-B optik üretici', tab: 'forms', icon: FileSpreadsheet },
    { id: 'td-drive', label: 'Yedek, Telefon & PC (PWA Kur)', sublabel: 'Google Drive yedek & uygulama yükleme', tab: 'drive', icon: Cloud },
    { id: 'td-sample', label: 'Örnek Sayfa (Demo & Türkiye Geneli)', sublabel: 'Kurum verilerinden bağımsız örnek analiz sayfası', tab: 'sample', icon: FlaskConical },
  ];

  const primaryNavItems: Array<{
    id: ActiveTab;
    label: string;
    shortLabel: string;
    icon: typeof LayoutDashboard;
  }> = [
    { id: 'dashboard', label: 'Genel Bakış', shortLabel: 'Genel Bakış', icon: LayoutDashboard },
    { id: 'weekly', label: 'Haftalık Liste', shortLabel: 'Haftalık Liste', icon: TrendingUp },
    { id: 'omr', label: 'Optik Okuma', shortLabel: 'Optik', icon: Camera },
    { id: 'reports', label: 'Karne & Analiz', shortLabel: 'Karne', icon: Award },
  ];

  const moduleNavItems: Array<{
    id: ActiveTab;
    label: string;
    shortLabel: string;
    icon: typeof LayoutDashboard;
  }> = [
    { id: 'forms', label: 'Google Formlar', shortLabel: 'Google Formlar', icon: FileSpreadsheet },
    { id: 'poster', label: '3D Afiş & QR', shortLabel: '3D Afiş', icon: ImageIcon },
    { id: 'generator', label: 'Deneme & PDF', shortLabel: 'Deneme & PDF', icon: FilePlus2 },
    { id: 'editor', label: 'Deneme Editörü', shortLabel: 'Deneme Editörü', icon: PenSquare },
    { id: 'calendar', label: 'Eğitim Takvimi', shortLabel: 'Eğitim Takvimi', icon: CalendarDays },
    { id: 'drive', label: 'Yedek, Telefon & PC', shortLabel: 'Yedek & Kur', icon: Cloud },
    { id: 'sample', label: 'Örnek Sayfa', shortLabel: 'Örnek Sayfa', icon: FlaskConical },
  ];

  const instStudentsCount = students.filter((s) => s.institutionId === activeInstitution.id).length;
  const allNavItems = [...primaryNavItems, ...moduleNavItems];
  const isModuleTabActive = moduleNavItems.some((m) => m.id === activeTab);

  if (portalOpen) {
    return (
      <InstitutionPortalScreen
        institutions={institutions}
        activeInstitution={activeInstitution}
        students={students}
        activeLogoId={activeLogoId}
        onEnterInstitution={unlockPortalWithInstitution}
        onCreateAndEnterInstitution={(createdInst) => {
          handleAddInstitution(createdInst);
          unlockPortalWithInstitution(createdInst, 'password');
        }}
      />
    );
  }

  return (
    <div className="min-h-screen flex flex-col lg:flex-row relative">
      <AcademyTransitionSplash
        visible={transitionSplash.visible}
        institutionName={transitionSplash.institutionName ?? (loginMode === 'institution' ? activeInstitution.name : undefined)}
        logoVariant={activeLogoId}
        subtitle={transitionSplash.subtitle || 'Doğruluk Akademi Çalışma Alanı Açılıyor'}
        gradeLabel={gradeProfile.shortLabel}
        onFinish={() => setTransitionSplash((prev) => ({ ...prev, visible: false }))}
      />
      <ThreeDotStudentModal
        open={studentPanelOpen}
        activeInstitution={activeInstitution}
        students={students}
        activeGradeId={gradeId}
        activeStudentNumber8={studentNumber}
        onClose={() => setStudentPanelOpen(false)}
        onAddStudent={handleAddStudent}
        onSelectStudent={handleSelectStudent}
        onDeleteStudent={handleDeleteStudent}
        onNavigateModule={handleTabNavigation}
      />
      <OfflineIndicator />
      <DriveConfirmModal
        open={Boolean(driveSaveConfirm?.open)}
        title="Google Drive Üzerindeki Dosyalar Güncellensin mi?"
        description={`${driveSaveConfirm?.collisionNames.join(', ') ?? ''} dosyaları Google Drive'da zaten mevcut. Üzerine yazarak güncellemek istiyor musunuz?`}
        confirmLabel="Üzerine Yaz & Kaydet"
        busy={driveBusy}
        onCancel={() => setDriveSaveConfirm(null)}
        onConfirm={async () => {
          const cur = driveSaveConfirm;
          setDriveSaveConfirm(null);
          if (cur) {
            await executeDriveUpload(cur.payloads, cur.existingFiles, true);
          }
        }}
      />
      {/* 3D Educational Descending Elements */}
      <Education3DCascade enabled={cascadeEnabled} />

      {/* Left Sidebar (Desktop + Drawer on Mobile) */}
      <aside
        className={`${
          mobileMenuOpen ? 'fixed inset-0 z-50 flex overflow-y-auto' : 'hidden'
        } lg:flex lg:w-64 lg:shrink-0 flex-col justify-between p-5 lg:relative lg:z-20`}
        style={{
          backgroundColor: 'var(--bg-sidebar)',
          color: 'var(--text-sidebar)',
        }}
      >
        <div className="space-y-6">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-3 min-w-0">
              <Logo3D
                size="sm"
                variant={activeLogoId}
                institutionName={loginMode === 'institution' ? activeInstitution.name : undefined}
              />
              <div className="min-w-0">
                <div className="font-display text-base font-extrabold tracking-tight truncate">
                  {loginMode === 'institution' ? activeInstitution.name : activeLogoPreset.headerTitle}
                </div>
                <div
                  className="text-xs mt-0.5 truncate"
                  style={{ color: 'var(--text-sidebar-muted)' }}
                >
                  {loginMode === 'institution'
                    ? `Kurum Girişi · Kod: ${activeInstitution.code8}`
                    : `Doğruluk Akademi Özel Paneli · ${activeInstitution.code8}`}
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setMobileMenuOpen(false)}
              aria-label="Menüyü kapat"
              className="lg:hidden p-2 rounded-lg hover:bg-white/10 cursor-pointer"
            >
              <X className="w-5 h-5" aria-hidden="true" />
            </button>
          </div>

          <nav aria-label="Ana menü" className="space-y-1.5">
            {allNavItems.map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleTabNavigation(item.id)}
                  aria-current={active ? 'page' : undefined}
                  className={`w-full text-left px-3.5 py-2.5 rounded-xl text-sm font-bold flex items-center gap-3 whitespace-nowrap shrink-0 cursor-pointer transition-transform ${
                    active ? 'btn-3d' : 'hover:bg-white/10'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>{item.label}</span>
                </button>
              );
            })}

            <button
              type="button"
              data-testid="sidebar-student-panel-btn"
              onClick={() => {
                setMobileMenuOpen(false);
                setStudentPanelOpen(true);
              }}
              className="w-full text-left px-3.5 py-2.5 rounded-xl text-sm font-bold flex items-center justify-between gap-2 whitespace-nowrap shrink-0 cursor-pointer transition-colors bg-white/10 hover:bg-white/15 border border-white/15 mt-2"
            >
              <span className="inline-flex items-center gap-3">
                <Users className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>Öğrenci Paneli</span>
              </span>
              <span className="font-mono-num text-xs opacity-90">{instStudentsCount}</span>
            </button>
          </nav>

          {/* Compact Theme Switcher & Live 3D Cascade Toggle in Sidebar */}
          <div className="pt-4 border-t border-white/15 space-y-3">
            <label className="block text-xs font-semibold" style={{ color: 'var(--text-sidebar-muted)' }}>
              <span>Aktif Tema ({ACADEMY_THEMES.length} Tema)</span>
              <select
                value={themeId}
                onChange={(e) => setThemeId(e.target.value as AcademyThemeId)}
                className="mt-1.5 w-full rounded-lg px-2.5 py-2 text-xs font-semibold bg-white/10 text-white border border-white/20 focus:outline-2"
              >
                {ACADEMY_THEMES.map((t) => (
                  <option key={t.id} value={t.id} className="text-slate-900 bg-white">
                    {t.name} ({t.mode === 'dark' ? 'Koyu' : 'Açık'})
                  </option>
                ))}
              </select>
            </label>

            <button
              type="button"
              aria-pressed={cascadeEnabled}
              onClick={() => setCascadeEnabled((v) => !v)}
              className="w-full rounded-lg px-3 py-2 text-xs font-bold bg-white/10 hover:bg-white/15 text-white border border-white/20 flex items-center justify-between gap-2 cursor-pointer"
            >
              <span className="inline-flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-amber-300" aria-hidden="true" />
                <span>3D Eğitim Akışı</span>
              </span>
              <span className="text-[11px] opacity-90">{cascadeEnabled ? 'Açık' : 'Kapalı'}</span>
            </button>
          </div>
        </div>

        <div className="pt-4 border-t border-white/15 text-xs space-y-1" style={{ color: 'var(--text-sidebar-muted)' }}>
          <div className="font-bold text-white">{cover.signatureName} 3D İmzalı</div>
          <div>{gradeProfile.shortLabel} · {questions.length} Soru · Çoğaltılamaz</div>
        </div>
      </aside>

      {/* Main Content Workspace */}
      <div className="flex-1 flex flex-col min-w-0 relative z-20">
        {/* Top Bar Contract: [Brand Title] — [nav links] — [1 primary action] */}
        <header
          className="surface-card border-x-0 border-t-0 px-3 sm:px-5 py-3 flex items-center justify-between gap-2 sm:gap-6 sticky top-0 z-30"
          style={{ borderBottom: '1px solid var(--border-subtle)' }}
        >
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Menüyü aç"
              className="lg:hidden p-2 rounded-lg surface-alt shrink-0 cursor-pointer"
            >
              <Menu className="w-5 h-5" aria-hidden="true" />
            </button>
            {loginMode === 'institution' && (
              <div className="hidden sm:inline-flex shrink-0" data-testid="topbar-institution-logo">
                <Logo3D
                  size="sm"
                  variant={activeLogoId}
                  institutionName={activeInstitution.name}
                  animated={false}
                />
              </div>
            )}
            <div className="min-w-0">
              <a
                href="#top"
                onClick={(e) => {
                  e.preventDefault();
                  setActiveTab('dashboard');
                }}
                data-testid="topbar-brand-title"
                className="font-display text-base sm:text-lg font-extrabold tracking-tight whitespace-nowrap truncate block leading-tight"
              >
                {loginMode === 'institution' ? activeInstitution.name : activeLogoPreset.headerTitle}
              </a>
              <div className="text-[11px] font-semibold truncate" style={{ color: 'var(--text-secondary)' }}>
                {loginMode === 'institution' ? (
                  <>
                    Kurum Girişi · Kod: <span className="font-mono-num">{activeInstitution.code8}</span>
                  </>
                ) : (
                  <>
                    Doğruluk Akademi Özel Yönetici Paneli · Kod:{' '}
                    <span className="font-mono-num">{activeInstitution.code8}</span>
                  </>
                )}
              </div>
            </div>
          </div>

          <nav aria-label="Üst gezinme" className="hidden md:flex items-center gap-4 xl:gap-5 text-[13px] font-semibold">
            {primaryNavItems.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => handleTabNavigation(item.id)}
                className={`whitespace-nowrap shrink-0 py-1 cursor-pointer transition-colors ${
                  activeTab === item.id
                    ? 'underline underline-offset-8 decoration-2 font-bold'
                    : 'opacity-80 hover:opacity-100'
                }`}
                style={{
                  color: activeTab === item.id ? 'var(--accent-primary)' : 'var(--text-primary)',
                }}
              >
                {item.shortLabel}
              </button>
            ))}

            <div className="relative" ref={modulesMenuRef}>
              <button
                type="button"
                aria-expanded={modulesMenuOpen}
                aria-haspopup="menu"
                onClick={() => setModulesMenuOpen((v) => !v)}
                className={`whitespace-nowrap shrink-0 py-1.5 px-3 rounded-lg inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                  isModuleTabActive ? 'btn-3d text-xs' : 'surface-alt text-xs font-bold'
                }`}
              >
                <Layers className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Modüller</span>
                <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
              </button>

              {modulesMenuOpen && (
                <div
                  role="menu"
                  className="surface-card rounded-xl p-1.5 w-52 shadow-2xl absolute right-0 mt-2 z-50 space-y-1"
                >
                  {moduleNavItems.map((item) => {
                    const Icon = item.icon;
                    const active = activeTab === item.id;
                    return (
                      <button
                        key={item.id}
                        role="menuitem"
                        type="button"
                        onClick={() => handleTabNavigation(item.id)}
                        className={`w-full text-left px-3 py-2 rounded-lg text-xs font-bold flex items-center gap-2.5 cursor-pointer ${
                          active ? 'btn-3d' : 'hover:bg-black/5 dark:hover:bg-white/10'
                        }`}
                      >
                        <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        <span>{item.label}</span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </nav>

          <div className="shrink-0 flex items-center gap-1.5 sm:gap-2">
            <PWAInstallButton
              compact
              academyName={activeInstitution.name}
              onOpenFullGuide={() => handleTabNavigation('drive')}
              onToast={showToast}
            />
            <button
              type="button"
              disabled={exportBusy}
              onClick={handleDownloadZip}
              className="btn-3d px-2.5 sm:px-4 py-2 rounded-xl text-xs font-bold whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 sm:gap-2 cursor-pointer disabled:opacity-60"
            >
              {exportBusy ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                  <span className="hidden sm:inline">Hazırlanıyor...</span>
                </>
              ) : (
                <>
                  <Archive className="w-3.5 h-3.5" aria-hidden="true" />
                  <span className="sm:hidden">ZIP</span>
                  <span className="hidden sm:inline">ZIP Paketi İndir</span>
                </>
              )}
            </button>

            {/* Üç Nokta (⋮) Genel Bakış & Modüller Menüsü (Mobil + Masaüstü) */}
            <div className="relative" ref={threeDotRef}>
              <button
                type="button"
                aria-label="Genel Bakış ve Modüller Menüsü"
                aria-expanded={threeDotOpen}
                aria-haspopup="menu"
                data-testid="three-dot-menu-btn"
                onClick={() => setThreeDotOpen((v) => !v)}
                className="btn-3d-secondary p-2 rounded-xl inline-flex items-center justify-center cursor-pointer"
                title="Genel Bakış & Tüm Modüller"
              >
                <MoreVertical className="w-4 h-4" aria-hidden="true" />
              </button>

              {threeDotOpen && (
                <div
                  role="menu"
                  data-testid="three-dot-modules-menu"
                  className="surface-card rounded-2xl p-2 w-72 max-w-[calc(100vw-2rem)] shadow-2xl absolute right-0 mt-2 z-50 space-y-1 border"
                  style={{ borderColor: 'var(--border-subtle)' }}
                >
                  <div
                    className="px-2.5 py-2 border-b mb-1 flex items-center justify-between gap-2"
                    style={{ borderColor: 'var(--border-subtle)' }}
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-extrabold truncate">Genel Bakış & Modüller</div>
                      <div className="text-[11px] truncate" style={{ color: 'var(--text-secondary)' }}>
                        {activeInstitution.name} · {activeInstitution.code8}
                      </div>
                    </div>
                  </div>

                  <div className="pb-1 border-b" style={{ borderColor: 'var(--border-subtle)' }}>
                    <button
                      role="menuitem"
                      type="button"
                      data-testid="three-dot-student-panel-btn"
                      onClick={() => {
                        setThreeDotOpen(false);
                        setStudentPanelOpen(true);
                      }}
                      className="w-full text-left px-2.5 py-2 rounded-xl text-xs flex items-start gap-2.5 cursor-pointer transition-colors hover:bg-black/5 dark:hover:bg-white/10"
                    >
                      <Users
                        className="w-4 h-4 shrink-0 mt-0.5"
                        style={{ color: 'var(--accent-primary)' }}
                        aria-hidden="true"
                      />
                      <div className="min-w-0">
                        <div className="font-bold leading-tight truncate">
                          Öğrenci Ekleme &amp; Öğrenci Paneli
                        </div>
                        <div className="text-[10px] truncate" style={{ color: 'var(--text-secondary)' }}>
                          {students.filter((s) => s.institutionId === activeInstitution.id).length} Öğrenci · Hızlı ekle, seç ve yönet
                        </div>
                      </div>
                    </button>
                  </div>

                  <div className="max-h-72 overflow-y-auto space-y-0.5 pr-0.5">
                    {threeDotQuickItems.map((item) => {
                      const Icon = item.icon;
                      const isCurrent =
                        activeTab === item.tab &&
                        (!item.omrMode || omrInitialMode === item.omrMode);
                      return (
                        <button
                          key={item.id}
                          role="menuitem"
                          type="button"
                          data-testid={`three-dot-item-${item.id}`}
                          onClick={() => handleTabNavigation(item.tab, item.omrMode)}
                          className={`w-full text-left px-2.5 py-2 rounded-xl text-xs flex items-start gap-2.5 cursor-pointer transition-colors ${
                            isCurrent ? 'btn-3d' : 'hover:bg-black/5 dark:hover:bg-white/10'
                          }`}
                        >
                          <Icon className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                          <div className="min-w-0">
                            <div className="font-bold leading-tight truncate">{item.label}</div>
                            <div className="text-[10px] opacity-80 truncate">{item.sublabel}</div>
                          </div>
                        </button>
                      );
                    })}
                  </div>

                  <div className="pt-1 border-t" style={{ borderColor: 'var(--border-subtle)' }}>
                    <button
                      role="menuitem"
                      type="button"
                      data-testid="three-dot-switch-institution-btn"
                      onClick={handleOpenPortalSwitch}
                      className="w-full text-left px-2.5 py-2 rounded-xl text-xs font-bold flex items-center gap-2 text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 cursor-pointer"
                    >
                      <LogOut className="w-4 h-4 shrink-0" aria-hidden="true" />
                      <span>Kurum Girişi / Değiştir</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </header>

        {/* Feedback Toast */}
        {toastMsg && (
          <div className="mx-5 mt-4 surface-card rounded-xl px-4 py-3 text-xs font-bold flex items-center gap-2 shadow-md">
            <CheckCircle2 className="w-4 h-4 shrink-0" style={{ color: 'var(--chart-3)' }} aria-hidden="true" />
            <span>{toastMsg}</span>
          </div>
        )}

        <main className="flex-1 p-4 sm:p-7 max-w-[1360px] w-full mx-auto space-y-5">
          {/* Ana Ekran Global Arama Çubuğu + Kuruma Özel Alan Barı */}
          <section
            aria-label="Ana Arama Çubuğu ve Kuruma Özel Alan"
            className="surface-card rounded-2xl p-3 sm:p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3 relative z-20"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
              <div className="flex items-center gap-2.5 min-w-0">
                {loginMode === 'institution' ? (
                  <div className="shrink-0" data-testid="banner-institution-logo">
                    <Logo3D
                      size="sm"
                      variant={activeLogoId}
                      institutionName={activeInstitution.name}
                      animated={false}
                      interactive={false}
                    />
                  </div>
                ) : (
                  <ShieldCheck className="w-4 h-4 shrink-0" style={{ color: 'var(--chart-3)' }} aria-hidden="true" />
                )}
                <div className="min-w-0">
                  <div className="text-xs font-extrabold truncate" data-testid="private-institution-banner">
                    {loginMode === 'institution'
                      ? `Kurum Girişi · ${activeInstitution.name}`
                      : `Doğruluk Akademi Özel Yönetici Paneli · ${activeInstitution.name}`}
                  </div>
                  <div className="text-[11px] truncate" style={{ color: 'var(--text-secondary)' }}>
                    Kod: <span className="font-mono-num font-bold">{activeInstitution.code8}</span> ·{' '}
                    {students.filter((s) => s.institutionId === activeInstitution.id).length} Öğrenci ·{' '}
                    {formatPenaltyRuleLabel(penaltyDivisor, true)}
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setStudentPanelOpen(true)}
                  data-testid="topbar-student-panel-btn"
                  className="btn-3d px-3 py-2 rounded-xl text-[11px] font-bold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Users className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Öğrenci Paneli ({instStudentsCount})</span>
                </button>
                <button
                  type="button"
                  onClick={handleOpenPortalSwitch}
                  data-testid="open-portal-btn"
                  className="btn-3d-secondary px-3 py-2 rounded-xl text-[11px] font-bold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{loginMode === 'institution' ? 'Kurum / Yönetici Değiştir' : 'Kurum Girişi / Değiştir'}</span>
                </button>
              </div>
            </div>

            {/* Global Arama Çubuğu */}
            <div className="relative w-full lg:max-w-md" ref={searchBoxRef}>
              <Search
                className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                style={{ color: 'var(--text-secondary)' }}
                aria-hidden="true"
              />
              <input
                type="text"
                value={globalSearchQuery}
                onFocus={() => setSearchFocused(true)}
                onChange={(e) => {
                  setGlobalSearchQuery(e.target.value);
                  setSearchFocused(true);
                }}
                data-testid="global-search-input"
                aria-label="Ana ekranda modül, özellik, öğrenci veya kurum ara"
                placeholder="Modül, 20 soru, açık uçlu, götürme ayarı veya öğrenci ara..."
                className="w-full rounded-xl pl-10 pr-8 py-2.5 text-xs sm:text-sm surface-alt focus:outline-2"
              />
              {globalSearchQuery && (
                <button
                  type="button"
                  aria-label="Aramayı temizle"
                  onClick={() => setGlobalSearchQuery('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-md hover:bg-black/5 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              )}

              {searchFocused && (
                <div
                  data-testid="global-search-results"
                  className="surface-card rounded-2xl p-2.5 shadow-2xl absolute left-0 right-0 mt-2 z-50 border max-h-80 overflow-y-auto space-y-2"
                  style={{ borderColor: 'var(--border-subtle)' }}
                >
                  {globalSearchResults.modules.length > 0 && (
                    <div className="space-y-1">
                      <div className="px-2 text-[10px] font-bold uppercase tracking-wider" style={{ color: 'var(--text-secondary)' }}>
                        Modüller ve Sayfalar
                      </div>
                      {globalSearchResults.modules.map((mod) => (
                        <button
                          key={mod.id}
                          type="button"
                          data-testid={`search-result-${mod.id}`}
                          onClick={() => {
                            if (mod.actionKind === 'open-portal') {
                              handleOpenPortalSwitch();
                            } else {
                              handleTabNavigation(mod.tab, mod.omrMode);
                            }
                            setGlobalSearchQuery('');
                            setSearchFocused(false);
                          }}
                          className="w-full text-left px-2.5 py-2 rounded-xl text-xs hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
                        >
                          <div className="font-bold">{mod.label}</div>
                          <div className="text-[11px] truncate" style={{ color: 'var(--text-secondary)' }}>
                            {mod.description}
                          </div>
                        </button>
                      ))}
                    </div>
                  )}

                  {globalSearchResults.students.length > 0 && (
                    <div className="space-y-1 pt-1 border-t" style={{ borderColor: 'var(--border-subtle)' }}>
                      <div className="px-2 text-[10px] font-bold uppercase tracking-wider" style={{ color: 'var(--text-secondary)' }}>
                        {activeInstitution.name} Öğrencileri
                      </div>
                      {globalSearchResults.students.map((stu) => (
                        <button
                          key={stu.id}
                          type="button"
                          onClick={() => {
                            handleSelectStudent(stu);
                            setActiveTab('dashboard');
                            setSearchFocused(false);
                          }}
                          className="w-full text-left px-2.5 py-2 rounded-xl text-xs hover:bg-black/5 dark:hover:bg-white/10 flex items-center justify-between gap-2 cursor-pointer"
                        >
                          <span className="font-bold truncate">
                            {stu.fullName} · {stu.classroom}
                          </span>
                          <span className="font-mono-num text-[11px]" style={{ color: 'var(--accent-primary)' }}>
                            {stu.studentNumber8}
                          </span>
                        </button>
                      ))}
                    </div>
                  )}

                  {globalSearchResults.institutions.length > 0 && (
                    <div className="space-y-1 pt-1 border-t" style={{ borderColor: 'var(--border-subtle)' }}>
                      <div className="px-2 text-[10px] font-bold uppercase tracking-wider" style={{ color: 'var(--text-secondary)' }}>
                        Kayıtlı Kurumlar
                      </div>
                      {globalSearchResults.institutions.map((inst) => (
                        <button
                          key={inst.id}
                          type="button"
                          onClick={() => {
                            handleSelectInstitution(inst);
                            setSearchFocused(false);
                          }}
                          className="w-full text-left px-2.5 py-2 rounded-xl text-xs hover:bg-black/5 dark:hover:bg-white/10 flex items-center justify-between gap-2 cursor-pointer"
                        >
                          <span className="font-bold truncate">{inst.name}</span>
                          <span className="font-mono-num text-[11px]" style={{ color: 'var(--accent-primary)' }}>
                            {inst.code8}
                          </span>
                        </button>
                      ))}
                    </div>
                  )}

                  {globalSearchResults.modules.length === 0 &&
                    globalSearchResults.students.length === 0 &&
                    globalSearchResults.institutions.length === 0 && (
                      <div className="px-3 py-4 text-xs text-center" style={{ color: 'var(--text-secondary)' }}>
                        "{globalSearchQuery}" için eşleşen modül, öğrenci veya kurum bulunamadı.
                      </div>
                    )}
                </div>
              )}
            </div>
          </section>

          <div key={activeTab} className="academy-stage-enter space-y-5">
          {activeTab === 'dashboard' && (
            <DashboardView
              gradeProfile={gradeProfile}
              onSelectGrade={handleSelectGrade}
              penaltyDivisor={penaltyDivisor}
              onChangePenaltyDivisor={handleChangePenaltyDivisor}
              analysis={analysis}
              hasLiveAnalysis={hasLiveAnalysis}
              questionCount={questions.length}
              activeThemeId={themeId}
              onSelectTheme={setThemeId}
              activeLogoId={activeLogoId}
              onSelectLogo={handleSelectLogo}
              institutions={institutions}
              activeInstitution={activeInstitution}
              students={students}
              activeStudentNumber8={studentNumber}
              cover={cover}
              mebOverride={mebOverride}
              onApplyMebCurriculum={handleApplyMebCurriculum}
              onClearMebCurriculum={handleClearMebCurriculum}
              onSelectInstitution={handleSelectInstitution}
              onAddInstitution={handleAddInstitution}
              onUpdateInstitution={handleUpdateInstitution}
              onDeleteInstitution={handleDeleteInstitution}
              onBulkAddInstitutions={handleBulkAddInstitutions}
              onUpdateInstitutionPermissions={handleUpdateInstitutionPermissions}
              onAddStudent={handleAddStudent}
              onBulkAddStudents={handleBulkAddStudents}
              onSelectStudent={handleSelectStudent}
              onLoadDemoStudent={handleLoadDemoStudent}
              onResetCleanWorkspace={handleResetCleanWorkspace}
              onDownloadStudentReportPdf={handleDownloadStudentReportPdf}
              smartRecommendations={smartRecommendations}
              onExecuteRecommendation={handleExecuteRecommendation}
              onNavigate={handleTabNavigation}
              onDownloadZip={handleDownloadZip}
              onDownloadSourceZip={handleDownloadSourceZip}
              weeklyEntries={weeklyEntriesByInst[activeInstitution.id]}
              weeklyEntriesByInst={weeklyEntriesByInst}
              weeklyQuestionCount={weeklyQuestionCount}
              examHistory={activeInstExamHistory}
              examHistoryByInst={examHistoryByInst}
              prizeExamsByInst={prizeExamsByInst}
              calendarEvents={calendarEvents}
              onBulkScheduleRemedials={handleBulkAddCalendarEvents}
              isPrivateAdminMode={loginMode === 'admin'}
              archivedPdfs={archivedPdfs}
              onDownloadArchivedPdf={handleDownloadArchivedPdf}
              onRestoreArchivedAnalysis={handleRestoreArchivedAnalysis}
              onRestoreExamRecord={handleRestoreExamRecord}
              onDeleteArchivedPdf={handleDeleteArchivedPdf}
              onDeleteExamRecord={handleDeleteExamRecord}
            />
          )}

          {activeTab === 'omr' && (
            <OmrScannerView
              institutionId={activeInstitution.id}
              institutionName={activeInstitution.name}
              activeInstitution={activeInstitution}
              institutions={institutions}
              gradeProfile={gradeProfile}
              questions={omrActiveQuestions}
              studentAnswersRaw={studentAnswersRaw}
              answerKeyRaw={answerKeyRaw}
              studentName={studentName}
              studentNumber={studentNumber}
              classroom={classroom}
              penaltyDivisor={penaltyDivisor}
              analysis={analysis}
              cover={cover}
              institutionCode8={activeInstitution.code8}
              parentPhone={activeStudentParentPhone}
              students={students}
              batchAssignments={batchAssignments}
              examSourceMode={examSourceMode}
              externalPublisherConfig={externalPublisherConfig}
              publisherPresets={publisherPresets}
              activePublisherPresetId={activePublisherPresetId}
              exportBusy={exportBusy}
              prizeExams={activeInstPrizeExams}
              activePrizeExamId={activePrizeExamId}
              onSelectActivePrizeExamId={setActivePrizeExamId}
              onChangeGradeProfile={handleChangeOmrGradeProfile}
              onAddStudent={handleAddStudent}
              onChangeStudentBooklet={handleChangeStudentBooklet}
              onChangeExamSourceMode={(mode) => {
                setExamSourceMode(mode);
                const nextKey = resolveActiveAnswerKeyByMode({
                  examSourceMode: mode,
                  bookletCode: cover.bookletCode,
                  baseQuestions: baseExamQuestions,
                  orderSeed: bookletOrderSeed,
                  externalKeys: externalPublisherConfig.answerKeys,
                  optionCount: gradeProfile.optionCount,
                  fallbackKey: answerKeyRaw,
                });
                setAnswerKeyRaw(nextKey);
                showToast(
                  mode === 'farkli-yayin'
                    ? 'Farklı Yayın Denemesi modu açıldı: Yayın kütüphanesinden deneme seçebilir veya A-B / A-B-C-D cevap anahtarlarını yükleyebilirsiniz.'
                    : 'Kurum Denemesi moduna geçildi: A-B-C-D cevap anahtarları soru sırasıyla otomatik eşleşir.'
                );
              }}
              onUpdateExternalPublisher={(patch) =>
                setExternalPublisherConfig((prev) => ({
                  ...prev,
                  ...patch,
                  answerKeys: patch.answerKeys
                    ? { ...prev.answerKeys, ...patch.answerKeys }
                    : prev.answerKeys,
                }))
              }
              onSelectPublisherPreset={handleSelectPublisherPreset}
              onSavePublisherPreset={handleSavePublisherPreset}
              onDeletePublisherPreset={handleDeletePublisherPreset}
              onOpenGoogleFormsPanel={() => handleTabNavigation('forms')}
              onAutoAssignRegisteredStudents={handleAutoAssignRegisteredStudents}
              onSelectBookletVariant={handleSelectBookletVariant}
              onUpdateCover={(patch) => setCover((prev) => ({ ...prev, ...patch }))}
              initialMode={omrInitialMode}
              openEndedAnalysis={openEndedAnalysis}
              externalOpenEndedQuestions={customOpenEndedQuestions}
              onSyncOpenEndedQuestions={(next) => setCustomOpenEndedQuestions(next)}
              onSaveOpenEndedAnalysis={(res) => {
                setOpenEndedAnalysis(res);
                showToast(
                  `${res.studentName} için 10 soruluk açık uçlu kağıt analiz edildi (${res.totalScore}/${res.maxTotalScore}).`
                );
              }}
              baseQuestions={baseExamQuestions}
              bookletOrderSeed={bookletOrderSeed}
              onImportOmrStudents={(rows) => {
                const merged = mergeImportedOmrStudents(students, rows, activeInstitution);
                setStudents(merged.nextStudents);
                showToast(
                  `Excel'den ${merged.addedCount} yeni öğrenci eklendi, ${merged.updatedCount} kayıt güncellendi (A-B-C-D kitapçık otomatik atandı).`
                );
              }}
              onUpdateOmrState={(patch) => {
                if (patch.studentAnswersRaw !== undefined)
                  setStudentAnswersRaw(patch.studentAnswersRaw);
                if (patch.answerKeyRaw !== undefined) setAnswerKeyRaw(patch.answerKeyRaw);
                if (patch.studentName !== undefined) setStudentName(patch.studentName);
                if (patch.studentNumber !== undefined) setStudentNumber(patch.studentNumber);
                if (patch.classroom !== undefined) setClassroom(patch.classroom);
                if (patch.penaltyDivisor !== undefined) setPenaltyDivisor(patch.penaltyDivisor);
              }}
              onEvaluateNow={(override) => {
                const effectiveStudentAnswers = override?.studentAnswersRaw ?? studentAnswersRaw;
                const effectiveAnswerKey = override?.answerKeyRaw ?? answerKeyRaw;
                const effectiveStudentNo = override?.studentNumber ?? studentNumber;
                if (!effectiveStudentAnswers.trim()) {
                  showToast('Lütfen önce öğrenci optik cevaplarını yükleyin veya girin.');
                  return;
                }
                if (override?.studentAnswersRaw !== undefined) {
                  setStudentAnswersRaw(effectiveStudentAnswers);
                }
                if (override?.answerKeyRaw !== undefined) {
                  setAnswerKeyRaw(effectiveAnswerKey);
                }
                setRestoredSyntheticRecord(null);
                setEvalTick((t) => t + 1);
                setHasLiveAnalysis(true);

                // Compute authoritative single evaluation record and persist in institution exam history
                const stuArr = parseAnswerString(
                  effectiveStudentAnswers,
                  omrActiveQuestions.length,
                  gradeProfile.optionCount,
                  { subjectName: activeOmrSubjectSpec?.name }
                );
                const keyArr = parseAnswerString(
                  effectiveAnswerKey,
                  omrActiveQuestions.length,
                  gradeProfile.optionCount,
                  { subjectName: activeOmrSubjectSpec?.name }
                );
                const effectiveBookletKeys =
                  examSourceMode === 'farkli-yayin'
                    ? {
                        ...externalPublisherConfig.answerKeys,
                        ...(effectiveAnswerKey.trim() ? { [cover.bookletCode]: effectiveAnswerKey } : {}),
                      }
                    : undefined;
                const evaluatedNow = evaluateOmrExam({
                  studentName,
                  studentNumber: effectiveStudentNo,
                  classroom,
                  examTitle: cover.examTitle,
                  gradeId,
                  penaltyDivisor,
                  studentAnswers: stuArr,
                  answerKey: keyArr,
                  questions: omrActiveQuestions,
                  bookletCode: cover.bookletCode,
                  bookletAnswerKeys: effectiveBookletKeys,
                  enforceQuestionBounds: true,
                  isSampleDemo: Boolean(cover.isSampleDemo),
                });

                const matchedStudent = students.find(
                  (s) =>
                    s.institutionId === activeInstitution.id &&
                    ((effectiveStudentNo && s.studentNumber8 === effectiveStudentNo) ||
                      (studentName.trim() &&
                        s.fullName.trim().toLowerCase() === studentName.trim().toLowerCase()))
                );

                const newRecord: PersistedExamRecord = {
                  id: `exam-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
                  institutionId: activeInstitution.id,
                  studentId: matchedStudent?.id || effectiveStudentNo || studentName.trim() || 'active',
                  studentName: matchedStudent?.fullName || studentName.trim() || 'Kayıtlı Öğrenci',
                  studentNumber8: matchedStudent?.studentNumber8 || effectiveStudentNo || '',
                  classroom: matchedStudent?.classroom || classroom,
                  gradeId,
                  examTitle: cover.examTitle || `${gradeProfile.shortLabel} Deneme`,
                  examDate: cover.examDate || new Date().toLocaleDateString('tr-TR'),
                  createdAt: new Date().toISOString(),
                  bookletCode: cover.bookletCode,
                  subjectScopeId: externalPublisherConfig.selectedSubjectId || 'all',
                  subjectScopeName: activeOmrSubjectSpec?.name,
                  examSource: activePrizeExam ? 'odullu' : examSourceMode,
                  publisherName:
                    examSourceMode === 'farkli-yayin'
                      ? externalPublisherConfig.publisherName?.trim() || undefined
                      : activePrizeExam?.publisherName,
                  prizeExamId: activePrizeExam?.id,
                  prizeTitle: activePrizeExam?.title,
                  totalQuestions: evaluatedNow.totalQuestions,
                  totalCorrect: evaluatedNow.totalCorrect,
                  totalWrong: evaluatedNow.totalWrong,
                  totalBlank: evaluatedNow.totalBlank,
                  totalNet: evaluatedNow.totalNet,
                  estimatedScore: evaluatedNow.estimatedScore,
                  maxScore: evaluatedNow.maxScore,
                  subjectMetrics: evaluatedNow.subjectMetrics.map((m) => ({
                    subject: m.subject,
                    total: m.total,
                    correct: m.correct,
                    wrong: m.wrong,
                    blank: m.blank,
                    net: m.net,
                    accuracyPct: m.accuracyPct,
                  })),
                  studentAnswersRaw: effectiveStudentAnswers,
                  answerKeyRaw: effectiveAnswerKey,
                  penaltyDivisor,
                  aiCoachSummary,
                };

                if (!cover.isSampleDemo) {
                  setExamHistoryByInst((prev) => {
                    const currentList = prev[activeInstitution.id] ?? [];
                    const dupIndex = currentList.findIndex(
                      (r) =>
                        r.studentId === newRecord.studentId &&
                        r.examTitle === newRecord.examTitle &&
                        r.examDate === newRecord.examDate &&
                        r.totalQuestions === newRecord.totalQuestions &&
                        r.subjectScopeId === newRecord.subjectScopeId &&
                        (r.prizeExamId || '') === (newRecord.prizeExamId || '')
                    );
                    const nextList =
                      dupIndex >= 0
                        ? currentList.map((r, i) => (i === dupIndex ? newRecord : r))
                        : [...currentList, newRecord];
                    return {
                      ...prev,
                      [activeInstitution.id]: nextList,
                    };
                  });
                  void saveExamRecordToIndexedDb(newRecord);

                  setWeeklyEntriesByInst((prev) => ({
                    ...prev,
                    [activeInstitution.id]: syncExamRecordToWeeklyEntries(
                      prev[activeInstitution.id] ?? [],
                      newRecord,
                      weeklyQuestionCount
                    ),
                  }));
                }

                if (effectiveStudentNo) {
                  setStudents((prev) =>
                    prev.map((s) =>
                      s.studentNumber8 === effectiveStudentNo
                        ? {
                            ...s,
                            lastOmrAnswers: effectiveStudentAnswers,
                            lastAnswerKey: effectiveAnswerKey,
                            lastExamTitle: cover.examTitle,
                            lastEvaluatedAt: new Date().toLocaleDateString('tr-TR'),
                          }
                        : s
                    )
                  );
                }
                showToast(
                  'Optik form cevap anahtarıyla karşılaştırıldı; kurum/sınıf sıralaması ve tüm karneler güncellendi.'
                );
              }}
              onCommitOmrBatchRecords={(batchRecords, summaryMsg) => {
                if (!batchRecords || batchRecords.length === 0) return;
                setExamHistoryByInst((prev) => {
                  const currentList = prev[activeInstitution.id] ?? [];
                  const nextList = [...currentList];
                  batchRecords.forEach((rec) => {
                    const dupIdx = nextList.findIndex(
                      (r) =>
                        r.studentId === rec.studentId &&
                        r.examTitle === rec.examTitle &&
                        r.examDate === rec.examDate &&
                        r.totalQuestions === rec.totalQuestions &&
                        r.subjectScopeId === rec.subjectScopeId &&
                        (r.prizeExamId || '') === (rec.prizeExamId || '')
                    );
                    if (dupIdx >= 0) {
                      nextList[dupIdx] = rec;
                    } else {
                      nextList.push(rec);
                    }
                  });
                  return {
                    ...prev,
                    [activeInstitution.id]: nextList,
                  };
                });
                void saveExamRecordsBatchToIndexedDb(batchRecords);
                setWeeklyEntriesByInst((prev) => {
                  let nextEntries = prev[activeInstitution.id] ?? [];
                  batchRecords.forEach((rec) => {
                    nextEntries = syncExamRecordToWeeklyEntries(
                      nextEntries,
                      rec,
                      weeklyQuestionCount
                    );
                  });
                  return {
                    ...prev,
                    [activeInstitution.id]: nextEntries,
                  };
                });
                if (summaryMsg) {
                  showToast(summaryMsg);
                }
              }}
              onGoToReports={() => setActiveTab('reports')}
              onDownloadOpticalPdf={handleDownloadOpticalPdf}
              onDownloadAllOpticalPdf={handleDownloadAllOpticalPdf}
              onDownloadAllOpticalZip={handleDownloadAllOpticalZip}
              onDownloadRegisteredOpticalPdf={handleDownloadRegisteredOpticalPdf}
              archivedPdfs={archivedPdfs}
              examHistory={activeInstExamHistory}
              hasLiveAnalysis={hasLiveAnalysis}
              onDownloadArchivedPdf={handleDownloadArchivedPdf}
              onRestoreArchivedAnalysis={handleRestoreArchivedAnalysis}
              onRestoreExamRecord={handleRestoreExamRecord}
              onDeleteArchivedPdf={handleDeleteArchivedPdf}
              onDeleteExamRecord={handleDeleteExamRecord}
            />
          )}

          {activeTab === 'generator' && (
            <ExamGeneratorView
              institution={activeInstitution}
              gradeProfile={gradeProfile}
              onSelectGrade={handleSelectGrade}
              penaltyDivisor={penaltyDivisor}
              onChangePenaltyDivisor={handleChangePenaltyDivisor}
              questions={questions}
              baseQuestions={baseExamQuestions}
              bookletOrderSeed={bookletOrderSeed}
              activeAnswerKey={answerKeyRaw}
              cover={cover}
              students={students}
              batchAssignments={batchAssignments}
              onSetBatchAssignments={setBatchAssignments}
              onSelectBookletVariant={handleSelectBookletVariant}
              onReshuffleBookletOrder={handleReshuffleBookletOrder}
              bookletPattern={externalPublisherConfig.bookletMode ?? 'ABCD'}
              onChangeBookletPattern={(nextMode) => {
                setExternalPublisherConfig((prev) => ({
                  ...prev,
                  bookletMode: nextMode,
                }));
                const allowed = getBookletCycleCodes(nextMode);
                if (!allowed.includes(cover.bookletCode)) {
                  handleSelectBookletVariant('A', { autoSyncAnswerKey: true });
                }
              }}
              uploadedPdfName={uploadedPdfName}
              uploadedPdfPageCount={uploadedPdfPageCount}
              pdfStripOptions={pdfStripOptions}
              onUpdatePdfStripOptions={(patch) =>
                setPdfStripOptions((prev) => ({ ...prev, ...patch }))
              }
              mebOverride={mebOverride}
              onApplyMebCurriculum={handleApplyMebCurriculum}
              onClearMebCurriculum={handleClearMebCurriculum}
              onUpdateQuestions={(next) => {
                setBaseExamQuestions(next);
                const synced = syncBookletVariantsAndOpticalKeys(
                  next,
                  cover.bookletCode,
                  bookletOrderSeed
                );
                setQuestions(synced.activeQuestions);
                if (examSourceMode === 'kurum') {
                  setAnswerKeyRaw(synced.activeAnswerKey);
                }
                if (batchAssignments.length > 0 && examSourceMode === 'kurum') {
                  setBatchAssignments((prev) =>
                    prev.map((row) => ({ ...row, answerKey: synced.allAnswerKeys[row.bookletCode] }))
                  );
                }
              }}
              onUpdateCover={(patch) => setCover((prev) => ({ ...prev, ...patch }))}
              onUploadExamPdf={(bytes, name, pageCount) => {
                setUploadedPdfBytes(bytes);
                setUploadedPdfName(name);
                setUploadedPdfPageCount(pageCount);
              }}
              onClearExamPdf={() => {
                setUploadedPdfBytes(null);
                setUploadedPdfName(null);
                setUploadedPdfPageCount(null);
              }}
              onDownloadBookletPdf={handleDownloadBookletPdf}
              onDownloadSpecificBookletPdf={handleDownloadSpecificBookletPdf}
              onDownloadAllBookletsZip={handleDownloadAllBookletsZip}
              exportBusy={exportBusy}
              onDownloadOpticalPdf={() => handleDownloadOpticalPdf()}
              onDownloadSpecificOpticalPdf={handleDownloadOpticalPdf}
              onDownloadAllOpticalPdf={handleDownloadAllOpticalPdf}
              examSourceMode={examSourceMode}
              externalKeys={externalPublisherConfig.answerKeys}
              publisherPresets={publisherPresets}
              onAddPublisherPreset={(preset) => {
                setPublisherPresets((prev) => [preset, ...prev]);
              }}
              onAutoAssignRegisteredStudents={() => handleAutoAssignRegisteredStudents()}
              onDownloadZip={handleDownloadZip}
              onDownloadSourceZip={handleDownloadSourceZip}
              onOpenEditor={() => handleTabNavigation('editor')}
              onOpenOpenEnded={() => handleTabNavigation('omr', 'open-ended')}
              onApplyOpenEndedQuestions={(generated) => {
                setCustomOpenEndedQuestions(generated);
                showToast(`${generated.length} soruluk açık uçlu yazılı kağıdı Açık Uçlu paneline aktarıldı.`);
              }}
              watermarkPresets={watermarkPresets}
              onAddOrUpdateWatermarkPreset={handleAddOrUpdateWatermarkPreset}
              onDeleteWatermarkPreset={handleDeleteWatermarkPreset}
            />
          )}

          {activeTab === 'editor' && (
            <ExamEditorView
              institution={activeInstitution}
              gradeProfile={gradeProfile}
              onSelectGrade={handleSelectGrade}
              questions={questions}
              cover={cover}
              exportBusy={exportBusy}
              onUpdateQuestions={(next) => {
                setBaseExamQuestions(next);
                setQuestions(next);
                setCover((prev) => ({ ...prev, questionCount: next.length }));
                setAnswerKeyRaw(buildAnswerKeyString(next));
              }}
              onDownloadBookletPdf={handleDownloadBookletPdf}
            />
          )}

          {activeTab === 'calendar' && (
            <EducationCalendarView
              activeInstitution={activeInstitution}
              gradeProfile={gradeProfile}
              classroom={classroom}
              analysis={analysis}
              events={calendarEvents}
              onAddEvent={handleAddCalendarEvent}
              onToggleComplete={(id) =>
                setCalendarEvents((prev) =>
                  prev.map((ev) => (ev.id === id ? { ...ev, completed: !ev.completed } : ev))
                )
              }
              onDeleteEvent={(id) =>
                setCalendarEvents((prev) => prev.filter((ev) => ev.id !== id))
              }
            />
          )}

          {activeTab === 'weekly' && (
            <WeeklyComparisonView
              key={activeInstitution.id}
              activeInstitution={activeInstitution}
              institutions={institutions}
              gradeProfile={gradeProfile}
              penaltyDivisor={penaltyDivisor}
              onChangePenaltyDivisor={handleChangePenaltyDivisor}
              students={students}
              cover={cover}
              driveConnected={Boolean(driveToken)}
              onSaveWeeklyToDrive={handleSaveWeeklyToDrive}
              onOpenDriveTab={() => handleTabNavigation('drive')}
              onToast={showToast}
              onSyncWeeklyExportsRef={(builder) => {
                weeklyBuilderRef.current = builder;
              }}
              externalEntries={weeklyEntriesByInst[activeInstitution.id] ?? []}
              onExternalEntriesChange={(next) =>
                setWeeklyEntriesByInst((prev) => ({
                  ...prev,
                  [activeInstitution.id]: next,
                }))
              }
              externalQuestionCount={weeklyQuestionCount}
              onExternalQuestionCountChange={setWeeklyQuestionCount}
              examHistory={activeInstExamHistory}
              examHistoryByInst={examHistoryByInst}
              weeklyEntriesByInst={weeklyEntriesByInst}
              prizeExams={activeInstPrizeExams}
              prizeExamsByInst={prizeExamsByInst}
              activePrizeExamId={activePrizeExamId}
              isPrivateAdminMode={loginMode === 'admin'}
              onSelectInstitution={handleSelectInstitution}
              onCreatePrizeExam={(exam) => {
                setPrizeExamsByInst((prev) => ({
                  ...prev,
                  [activeInstitution.id]: [exam, ...(prev[activeInstitution.id] ?? [])],
                }));
                setActivePrizeExamId(exam.id);
                setCover((prev) => ({ ...prev, examTitle: exam.title }));
                if (exam.sourceMode === 'farkli-yayin') {
                  setExamSourceMode('farkli-yayin');
                  setExternalPublisherConfig((prev) => ({
                    ...prev,
                    examTitle: exam.title,
                    ...(exam.publisherName ? { publisherName: exam.publisherName } : {}),
                  }));
                } else {
                  setExamSourceMode('kurum');
                }
                const targetGrade = resolveTargetGradeForPrizeActivation(exam, gradeId);
                if (targetGrade) {
                  syncGradeForStudent(targetGrade, { preserveAnswers: true });
                }
                showToast(`Ödüllü Deneme oluşturuldu: ${exam.title} (Ödül: ${exam.prizeDescription})`);
              }}
              onDeletePrizeExam={(id) => {
                setPrizeExamsByInst((prev) => ({
                  ...prev,
                  [activeInstitution.id]: (prev[activeInstitution.id] ?? []).filter(
                    (p) => p.id !== id
                  ),
                }));
                if (activePrizeExamId === id) {
                  setActivePrizeExamId(null);
                }
                showToast('Ödüllü Deneme kaydı silindi.');
              }}
              onActivatePrizeExamForOmr={(id) => {
                setActivePrizeExamId(id);
                const chosen = activeInstPrizeExams.find((p) => p.id === id);
                if (chosen) {
                  setCover((prev) => ({ ...prev, examTitle: chosen.title }));
                  if (chosen.sourceMode === 'farkli-yayin') {
                    setExamSourceMode('farkli-yayin');
                    setExternalPublisherConfig((prev) => ({
                      ...prev,
                      examTitle: chosen.title,
                      ...(chosen.publisherName ? { publisherName: chosen.publisherName } : {}),
                    }));
                  } else {
                    setExamSourceMode('kurum');
                  }
                  const targetGrade = resolveTargetGradeForPrizeActivation(chosen, gradeId);
                  if (targetGrade) {
                    syncGradeForStudent(targetGrade, { preserveAnswers: true });
                  }
                  showToast(
                    `Ödüllü Deneme Optik Okuma moduna bağlandı: ${chosen.title}`
                  );
                }
              }}
              onOpenOmr={() => handleTabNavigation('omr', 'omr')}
              scheduledExams={scheduledExamsByInst[activeInstitution.id] ?? []}
              onCreateScheduledExam={(plan, options) => {
                setScheduledExamsByInst((prev) => ({
                  ...prev,
                  [activeInstitution.id]: [plan, ...(prev[activeInstitution.id] ?? [])],
                }));
                if (plan.category === 'odullu' && options?.syncToPrizeList !== false) {
                  const prizeDef = convertScheduledPlanToPrizeExam(plan);
                  setPrizeExamsByInst((prev) => ({
                    ...prev,
                    [activeInstitution.id]: [prizeDef, ...(prev[activeInstitution.id] ?? [])],
                  }));
                  setActivePrizeExamId(prizeDef.id);
                }
                if (options?.syncToCalendar !== false) {
                  const firstGrade = plan.grades[0] ?? gradeId;
                  const calEvent: EducationCalendarEvent = {
                    id: `cal-${plan.id}`,
                    institutionId: activeInstitution.id,
                    title: `${plan.title} (${SCHEDULED_EXAM_CATEGORY_LABELS[plan.category]})`,
                    date: plan.examDate,
                    time: '10:00',
                    gradeId: firstGrade,
                    type: 'deneme-sinavi',
                    classroom: plan.grades.map((g) => `${g}.S`).join(', ') || classroom,
                    note: `${formatTurkishDateWithWeekday(plan.examDate)} · ${
                      plan.sourceMode === 'farkli-yayin'
                        ? plan.publisherName || 'Farklı Yayın'
                        : 'Kurum Denemesi'
                    }${plan.prizeDescription ? ` · Ödül: ${plan.prizeDescription}` : ''}`,
                  };
                  setCalendarEvents((prev) => [calEvent, ...prev]);
                }
                showToast(
                  `${formatTurkishDateWithWeekday(plan.examDate)} için ${SCHEDULED_EXAM_CATEGORY_LABELS[plan.category]} planlandı: ${plan.title}`
                );
              }}
              onDeleteScheduledExam={(id) => {
                const target = (scheduledExamsByInst[activeInstitution.id] ?? []).find(
                  (p) => p.id === id
                );
                setScheduledExamsByInst((prev) => ({
                  ...prev,
                  [activeInstitution.id]: (prev[activeInstitution.id] ?? []).filter(
                    (p) => p.id !== id
                  ),
                }));
                if (target?.linkedPrizeExamId) {
                  setPrizeExamsByInst((prev) => ({
                    ...prev,
                    [activeInstitution.id]: (prev[activeInstitution.id] ?? []).filter(
                      (p) => p.id !== target.linkedPrizeExamId
                    ),
                  }));
                  if (activePrizeExamId === target.linkedPrizeExamId) {
                    setActivePrizeExamId(null);
                  }
                }
                showToast('Planlanan deneme kaydı kaldırıldı.');
              }}
              onOpenScheduledExamInOmr={(plan) => {
                const nextGrade = plan.grades[0];
                if (nextGrade && nextGrade !== gradeId) {
                  syncGradeForStudent(nextGrade, { preserveAnswers: true });
                }
                setCover((prev) => ({
                  ...prev,
                  examTitle: plan.title,
                  examDate: formatIsoDateToTurkish(plan.examDate),
                }));
                if (plan.sourceMode === 'farkli-yayin') {
                  setExamSourceMode('farkli-yayin');
                  setExternalPublisherConfig((prev) => ({
                    ...prev,
                    examTitle: plan.title,
                    ...(plan.publisherName ? { publisherName: plan.publisherName } : {}),
                    ...(plan.bookletMode ? { bookletMode: plan.bookletMode } : {}),
                    ...(plan.questionCount ? { questionCount: plan.questionCount } : {}),
                  }));
                } else {
                  setExamSourceMode('kurum');
                  if (plan.questionCount) {
                    setExternalPublisherConfig((prev) => ({
                      ...prev,
                      questionCount: plan.questionCount,
                    }));
                  }
                }
                if (plan.linkedPrizeExamId) {
                  setActivePrizeExamId(plan.linkedPrizeExamId);
                }
                handleTabNavigation('omr', 'omr');
                showToast(`${plan.title} Optik Okuma (OMR) ekranında açıldı.`);
              }}
            />
          )}

          {activeTab === 'reports' && (
            <ReportsAnalysisView
              analysis={analysis}
              cover={cover}
              gradeProfile={gradeProfile}
              hasLiveAnalysis={hasLiveAnalysis}
              institutionName={activeInstitution.name}
              institutionCode8={activeInstitution.code8}
              activeInstitutionId={activeInstitution.id}
              studentPhone={activeStudentParentPhone}
              calendarEvents={calendarEvents}
              weeklyEntries={weeklyEntriesByInst[activeInstitution.id] ?? []}
              weeklyQuestionCount={weeklyQuestionCount}
              examHistory={activeInstExamHistory}
              openEndedAnalysis={openEndedAnalysis}
              exportBusy={exportBusy}
              onUpdateCoachSummary={(summary) => {
                setAiCoachSummary(summary);
                showToast('Gemini AI Eğitim Koçu karnesi güncellendi.');
              }}
              onDownloadZip={handleDownloadZip}
              onScheduleRemedial={(topicGap) => {
                handleScheduleRemedial(topicGap);
                setActiveTab('calendar');
              }}
              onOpenWeeklyList={() => handleTabNavigation('weekly')}
              onOpenOmr={() => handleTabNavigation('omr', 'omr')}
              onOpenOpenEndedTab={() => handleTabNavigation('omr', 'open-ended')}
              archivedPdfs={archivedPdfs}
              publisherName={
                examSourceMode === 'farkli-yayin'
                  ? externalPublisherConfig.publisherName?.trim() || undefined
                  : activePrizeExam?.publisherName
              }
              onDownloadArchivedPdf={handleDownloadArchivedPdf}
              onRestoreArchivedAnalysis={handleRestoreArchivedAnalysis}
              onRestoreExamRecord={handleRestoreExamRecord}
              onDeleteArchivedPdf={handleDeleteArchivedPdf}
              onDeleteExamRecord={handleDeleteExamRecord}
            />
          )}

          {activeTab === 'poster' && (
            <Poster3DStudio
              gradeProfile={gradeProfile}
              analysis={analysis}
              cover={cover}
              googleFormUrl={posterGoogleFormUrl}
              onChangeGoogleFormUrl={setPosterGoogleFormUrl}
              onOpenGoogleFormsPanel={() => handleTabNavigation('forms')}
            />
          )}

          {activeTab === 'forms' && (
            <GoogleFormsPanel
              institution={activeInstitution}
              gradeProfile={gradeProfile}
              cover={cover}
              questionsCount={questions.length}
              students={students}
              posterGoogleFormUrl={posterGoogleFormUrl}
              onChangePosterGoogleFormUrl={setPosterGoogleFormUrl}
              examSourceMode={examSourceMode}
              onChangeExamSourceMode={(mode) => {
                setExamSourceMode(mode);
                const nextKey = resolveActiveAnswerKeyByMode({
                  examSourceMode: mode,
                  bookletCode: cover.bookletCode,
                  baseQuestions: baseExamQuestions,
                  orderSeed: bookletOrderSeed,
                  externalKeys: externalPublisherConfig.answerKeys,
                  optionCount: gradeProfile.optionCount,
                  fallbackKey: answerKeyRaw,
                });
                setAnswerKeyRaw(nextKey);
              }}
              externalPublisherConfig={externalPublisherConfig}
              publisherPresets={publisherPresets}
              activePublisherPresetId={activePublisherPresetId}
              onSelectPublisherPreset={handleSelectPublisherPreset}
              onApplySubmissionsToInstitution={handleApplyGoogleFormSubmissions}
              onGenerateGoogleFormsOpticalPdf={handleGenerateGoogleFormsOpticalPdf}
              onGoToPoster={() => handleTabNavigation('poster')}
              onGoToOmr={() => handleTabNavigation('omr', 'omr')}
              exportBusy={exportBusy}
              onToast={showToast}
            />
          )}

          {activeTab === 'drive' && (
            <GoogleDrivePanel
              driveUser={driveUser}
              driveToken={driveToken}
              onSignIn={handleDriveSignIn}
              onSignOut={handleDriveSignOut}
              onBuildWeeklyFiles={buildDefaultWeeklyFilesForDrive}
              onBuildFullSystemZipBlob={async () => {
                const zipBlob = await generateCompleteSystemZip({
                  cover,
                  questions,
                  baseQuestions: baseExamQuestions,
                  orderSeed: bookletOrderSeed,
                  analysis,
                  uploadedPdfBytes,
                  pdfStripOptions,
                  optionCount: gradeProfile.optionCount,
                  gradeProfile,
                  studentName,
                  studentNumber8: studentNumber,
                  classroom,
                });
                return {
                  fileName: `Dogruluk-Akademi-Tam-Paket-${activeInstitution.code8}.zip`,
                  mimeType: 'application/zip',
                  blob: zipBlob,
                };
              }}
              onDownloadSourceZip={handleDownloadSourceZip}
              academyName={activeInstitution.name}
              onToast={showToast}
            />
          )}

          {activeTab === 'sample' && (
            <SampleDemoPageView
              gradeProfile={gradeProfile}
              questionCount={questions.length}
              penaltyDivisor={penaltyDivisor}
              activeInstitution={activeInstitution}
              students={students}
              hasLiveAnalysis={hasLiveAnalysis}
              isSampleDemoActive={Boolean(cover.isSampleDemo)}
              analysis={analysis}
              onLoadDemoStudent={handleLoadDemoStudent}
              onResetCleanWorkspace={handleResetCleanWorkspace}
              onReturnToDashboard={() => handleTabNavigation('dashboard')}
              onOpenStudentPanel={() => setStudentPanelOpen(true)}
            />
          )}
          </div>
        </main>
      </div>
    </div>
  );
}
