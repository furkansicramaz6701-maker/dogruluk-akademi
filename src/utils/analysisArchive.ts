import {
  ActiveOmrSessionSnapshot,
  ArchivedPdfArtifact,
  DifficultyMetric,
  ExamAnalysisResult,
  ExamSourceMode,
  ExternalPublisherExamConfig,
  GradeLevelId,
  GradeProfile,
  OpenEndedPaperAnalysis,
  PdfArchiveCategory,
  PenaltyDivisor,
  PersistedExamRecord,
  QuestionEvaluation,
  SubjectMetrics,
  TopicGapMetric,
  BookletCode,
} from '../types/academy';
import { computeStudentCohortRanks } from './cohortRankings';

export const ARCHIVED_PDFS_STORAGE_KEY = 'da_archived_pdfs_v1';
export const ACTIVE_OMR_SESSION_STORAGE_KEY = 'da_active_omr_session_v1';
const PDF_VAULT_DB_NAME = 'da_pdf_vault_v1';
const PDF_VAULT_DB_VERSION = 2;
const PDF_VAULT_STORE_NAME = 'pdfs';
const EXAM_ANALYSES_STORE_NAME = 'exam_analyses';

export function classifyPdfCategory(fileName: string): PdfArchiveCategory {
  const lower = (fileName || '').toLocaleLowerCase('tr-TR');
  if (lower.includes('veli') || lower.includes('bilgilendirme')) return 'veli-raporu';
  if (lower.includes('karne') || lower.includes('analiz')) return 'karne';
  if (lower.includes('optik')) return 'optik';
  if (lower.includes('kitapci') || lower.includes('kitapçı')) return 'kitapcik';
  if (lower.includes('kuresel') || lower.includes('kurum') || lower.includes('ogrenciler')) {
    return 'kurum-siralama';
  }
  if (lower.includes('pano') || lower.includes('haftalik') || lower.includes('sirali')) {
    return 'haftalik-liste';
  }
  if (lower.includes('acik-uclu') || lower.includes('yazili')) return 'acik-uclu';
  return 'diger';
}

export function formatArchiveCategoryLabel(category: PdfArchiveCategory): string {
  switch (category) {
    case 'karne':
      return 'Karne Analizi PDF';
    case 'veli-raporu':
      return 'Veli Raporu PDF';
    case 'optik':
      return 'Optik Form PDF';
    case 'kitapcik':
      return 'Sınav Kitapçığı PDF';
    case 'haftalik-liste':
      return 'Haftalık Sıralama PDF';
    case 'kurum-siralama':
      return 'Kurum Sıralama PDF';
    case 'acik-uclu':
      return 'Açık Uçlu Yazılı PDF';
    default:
      return 'Arşiv PDF';
  }
}

export function formatBytesTr(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${Math.round(kb)} KB`;
  return `${(kb / 1024).toFixed(1)} MB`;
}

export function formatArchiveRelativeTimeTr(isoDate: string, nowMs = Date.now()): string {
  const ts = Date.parse(isoDate);
  if (!Number.isFinite(ts)) return isoDate || 'Bilinmiyor';
  const diffSec = Math.max(0, Math.floor((nowMs - ts) / 1000));
  if (diffSec < 60) return 'Az önce';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin} dk önce`;
  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 24) return `${diffHours} saat önce`;
  const diffDays = Math.floor(diffHours / 24);
  if (diffDays === 1) return 'Dün';
  if (diffDays < 7) return `${diffDays} gün önce`;
  return new Date(ts).toLocaleDateString('tr-TR');
}

export function buildArchivedPdfTitle(
  category: PdfArchiveCategory,
  fileName: string,
  studentName?: string,
  examTitle?: string
): string {
  const cleanStudent = (studentName || '').trim();
  const cleanExam = (examTitle || '').trim();
  if (category === 'karne' || category === 'veli-raporu') {
    const label = category === 'karne' ? 'Karne Analizi' : 'Veli Bilgilendirme Raporu';
    if (cleanStudent && cleanStudent !== 'Kayıtlı Öğrenci') {
      return `${cleanStudent} — ${label}`;
    }
    if (cleanExam) return `${cleanExam} — ${label}`;
  }
  if (category === 'haftalik-liste') return cleanExam ? `${cleanExam} — Haftalık Sıralama` : 'Haftalık Başarı Sıralaması PDF';
  if (category === 'kurum-siralama') return 'Küresel Kurum Başarı Sıralaması PDF';
  if (category === 'optik') return cleanStudent ? `${cleanStudent} — Optik Form PDF` : 'Optik Cevap Kâğıdı PDF';
  if (category === 'kitapcik') return cleanExam ? `${cleanExam} — Sınav Kitapçığı` : 'Sınav Kitapçığı PDF';
  if (category === 'acik-uclu') return cleanExam ? `${cleanExam} — Açık Uçlu Sınav` : '10 Soruluk Açık Uçlu Sınav PDF';
  return fileName.replace(/\.pdf$/i, '').replace(/[-_]+/g, ' ').trim() || fileName;
}

export function upsertArchivedPdfMetadata(
  existing: ArchivedPdfArtifact[],
  item: ArchivedPdfArtifact,
  maxItems = 60
): { nextList: ArchivedPdfArtifact[]; evictedIds: string[] } {
  const filtered = existing.filter((e) => e.id !== item.id);
  const combined = [item, ...filtered];
  if (combined.length <= maxItems) {
    return { nextList: combined, evictedIds: [] };
  }
  const nextList = combined.slice(0, maxItems);
  const evictedIds = combined.slice(maxItems).map((e) => e.id);
  return { nextList, evictedIds };
}

export function filterArchivedArtifacts(
  items: ArchivedPdfArtifact[],
  options?: {
    institutionId?: string;
    category?: PdfArchiveCategory | 'all' | 'raporlar';
    query?: string;
  }
): ArchivedPdfArtifact[] {
  const instId = options?.institutionId;
  const cat = options?.category ?? 'all';
  const q = (options?.query || '').trim().toLocaleLowerCase('tr-TR');

  return items
    .filter((item) => {
      if (instId && item.institutionId !== instId) return false;
      if (cat === 'raporlar') {
        if (item.category !== 'karne' && item.category !== 'veli-raporu') return false;
      } else if (cat !== 'all' && item.category !== cat) {
        return false;
      }
      if (!q) return true;
      const haystack = [
        item.title,
        item.fileName,
        item.studentName || '',
        item.studentNumber8 || '',
        item.classroom || '',
        item.examTitle || '',
        formatArchiveCategoryLabel(item.category),
      ]
        .join(' ')
        .toLocaleLowerCase('tr-TR');
      return haystack.includes(q);
    })
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export interface CreateArchiveFromContextParams {
  id?: string;
  fileName: string;
  byteSize: number;
  hasBlobInVault: boolean;
  institutionId: string;
  gradeId: GradeLevelId;
  studentAnswersRaw: string;
  answerKeyRaw: string;
  studentName: string;
  studentNumber: string;
  classroom: string;
  penaltyDivisor: PenaltyDivisor;
  hasLiveAnalysis: boolean;
  examSourceMode: ExamSourceMode;
  bookletCode: BookletCode;
  examTitle: string;
  examDate: string;
  aiCoachSummary?: string;
  analysis?: ExamAnalysisResult;
  subjectScopeId?: string;
}

export function buildArchivedPdfArtifactFromContext(
  params: CreateArchiveFromContextParams
): ArchivedPdfArtifact {
  const category = classifyPdfCategory(params.fileName);
  const isStudentReport = category === 'karne' || category === 'veli-raporu';
  const effectiveStudentName =
    params.studentName.trim() || params.analysis?.studentName?.trim() || '';
  const effectiveStudentNo =
    params.studentNumber.trim() || params.analysis?.studentNumber?.trim() || '';
  const effectiveClassroom =
    params.classroom.trim() || params.analysis?.classroom?.trim() || '';

  return {
    id:
      params.id ||
      `pdf-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    institutionId: params.institutionId,
    category,
    title: buildArchivedPdfTitle(
      category,
      params.fileName,
      effectiveStudentName,
      params.examTitle
    ),
    fileName: params.fileName,
    createdAt: new Date().toISOString(),
    byteSize: params.byteSize,
    hasBlobInVault: params.hasBlobInVault,
    studentName: effectiveStudentName || undefined,
    studentNumber8: effectiveStudentNo || undefined,
    classroom: effectiveClassroom || undefined,
    gradeId: params.gradeId,
    examTitle: params.examTitle || undefined,
    examDate: params.examDate || undefined,
    bookletCode: params.bookletCode,
    subjectScopeId: params.subjectScopeId,
    totalQuestions: params.analysis?.totalQuestions,
    totalCorrect: params.analysis?.totalCorrect,
    totalWrong: params.analysis?.totalWrong,
    totalNet: params.analysis?.totalNet,
    estimatedScore: params.analysis?.estimatedScore,
    maxScore: params.analysis?.maxScore,
    studentAnswersRaw:
      (isStudentReport || params.hasLiveAnalysis) && params.studentAnswersRaw.trim()
        ? params.studentAnswersRaw
        : undefined,
    answerKeyRaw:
      params.answerKeyRaw.trim() ? params.answerKeyRaw : undefined,
    penaltyDivisor: params.penaltyDivisor,
    aiCoachSummary: params.aiCoachSummary,
    examSourceMode: params.examSourceMode,
  };
}

export function buildActiveOmrSessionSnapshot(params: {
  institutionId: string;
  gradeId: GradeLevelId;
  studentAnswersRaw: string;
  answerKeyRaw: string;
  studentName: string;
  studentNumber: string;
  classroom: string;
  penaltyDivisor: PenaltyDivisor;
  hasLiveAnalysis: boolean;
  examSourceMode: ExamSourceMode;
  externalPublisherConfig: ExternalPublisherExamConfig;
  bookletCode: BookletCode;
  bookletNumber: string;
  examTitle: string;
  examDate: string;
  aiCoachSummary?: string;
  openEndedAnalysis?: OpenEndedPaperAnalysis | null;
}): ActiveOmrSessionSnapshot {
  return {
    ...params,
    savedAt: new Date().toISOString(),
  };
}

export function sanitizeRestoredOmrSession(
  raw: unknown
): ActiveOmrSessionSnapshot | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Partial<ActiveOmrSessionSnapshot>;
  if (!obj.gradeId || typeof obj.studentAnswersRaw !== 'string') return null;
  const hasMeaningfulContent =
    obj.studentAnswersRaw.trim().length > 0 ||
    Boolean(obj.hasLiveAnalysis) ||
    Boolean(obj.openEndedAnalysis) ||
    Boolean(obj.studentName?.trim()) ||
    Boolean(obj.studentNumber?.trim());
  if (!hasMeaningfulContent) return null;

  return {
    institutionId: typeof obj.institutionId === 'string' ? obj.institutionId : '',
    gradeId: obj.gradeId,
    studentAnswersRaw: obj.studentAnswersRaw,
    answerKeyRaw: typeof obj.answerKeyRaw === 'string' ? obj.answerKeyRaw : '',
    studentName: typeof obj.studentName === 'string' ? obj.studentName : '',
    studentNumber: typeof obj.studentNumber === 'string' ? obj.studentNumber : '',
    classroom: typeof obj.classroom === 'string' ? obj.classroom : '',
    penaltyDivisor:
      obj.penaltyDivisor === 0 || obj.penaltyDivisor === 3 || obj.penaltyDivisor === 4
        ? obj.penaltyDivisor
        : 3,
    hasLiveAnalysis: Boolean(obj.hasLiveAnalysis && obj.studentAnswersRaw.trim()),
    examSourceMode: obj.examSourceMode === 'farkli-yayin' ? 'farkli-yayin' : 'kurum',
    externalPublisherConfig:
      obj.externalPublisherConfig && typeof obj.externalPublisherConfig === 'object'
        ? obj.externalPublisherConfig
        : {
            publisherName: '',
            examTitle: '',
            bookletMode: 'AB',
            answerKeys: { A: '', B: '', C: '', D: '' },
          },
    bookletCode:
      obj.bookletCode === 'A' ||
      obj.bookletCode === 'B' ||
      obj.bookletCode === 'C' ||
      obj.bookletCode === 'D'
        ? obj.bookletCode
        : 'A',
    bookletNumber: typeof obj.bookletNumber === 'string' ? obj.bookletNumber : '050001',
    examTitle: typeof obj.examTitle === 'string' ? obj.examTitle : '',
    examDate: typeof obj.examDate === 'string' ? obj.examDate : '',
    aiCoachSummary:
      typeof obj.aiCoachSummary === 'string' ? obj.aiCoachSummary : undefined,
    openEndedAnalysis: obj.openEndedAnalysis ?? null,
    savedAt: typeof obj.savedAt === 'string' ? obj.savedAt : new Date().toISOString(),
  };
}



function openPdfVaultDb(): Promise<IDBDatabase | null> {
  if (typeof window === 'undefined' || typeof window.indexedDB === 'undefined') {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    try {
      const req = window.indexedDB.open(PDF_VAULT_DB_NAME, PDF_VAULT_DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(PDF_VAULT_STORE_NAME)) {
          db.createObjectStore(PDF_VAULT_STORE_NAME, { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains(EXAM_ANALYSES_STORE_NAME)) {
          db.createObjectStore(EXAM_ANALYSES_STORE_NAME, { keyPath: 'id' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function savePdfBlobToIndexedDb(id: string, blob: Blob): Promise<boolean> {
  try {
    const db = await openPdfVaultDb();
    if (!db) return false;
    const bytes = await blob.arrayBuffer();
    const mimeType = blob.type || 'application/pdf';
    return await new Promise<boolean>((resolve) => {
      try {
        const tx = db.transaction(PDF_VAULT_STORE_NAME, 'readwrite');
        const store = tx.objectStore(PDF_VAULT_STORE_NAME);
        store.put({ id, bytes, mimeType, savedAt: Date.now() });
        tx.oncomplete = () => {
          db.close();
          resolve(true);
        };
        tx.onerror = () => {
          db.close();
          resolve(false);
        };
      } catch {
        db.close();
        resolve(false);
      }
    });
  } catch {
    return false;
  }
}

export async function loadPdfBlobFromIndexedDb(id: string): Promise<Blob | null> {
  try {
    const db = await openPdfVaultDb();
    if (!db) return null;
    return await new Promise<Blob | null>((resolve) => {
      try {
        const tx = db.transaction(PDF_VAULT_STORE_NAME, 'readonly');
        const store = tx.objectStore(PDF_VAULT_STORE_NAME);
        const req = store.get(id);
        req.onsuccess = () => {
          db.close();
          const record = req.result as
            | { bytes?: ArrayBuffer; mimeType?: string }
            | undefined;
          if (!record || !record.bytes) {
            resolve(null);
            return;
          }
          resolve(new Blob([record.bytes], { type: record.mimeType || 'application/pdf' }));
        };
        req.onerror = () => {
          db.close();
          resolve(null);
        };
      } catch {
        db.close();
        resolve(null);
      }
    });
  } catch {
    return null;
  }
}

export async function deletePdfBlobFromIndexedDb(id: string): Promise<void> {
  try {
    const db = await openPdfVaultDb();
    if (!db) return;
    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(PDF_VAULT_STORE_NAME, 'readwrite');
        tx.objectStore(PDF_VAULT_STORE_NAME).delete(id);
        tx.oncomplete = () => {
          db.close();
          resolve();
        };
        tx.onerror = () => {
          db.close();
          resolve();
        };
      } catch {
        db.close();
        resolve();
      }
    });
  } catch {
    // Non-fatal cleanup
  }
}

export async function saveExamRecordToIndexedDb(
  record: PersistedExamRecord
): Promise<boolean> {
  return saveExamRecordsBatchToIndexedDb([record]);
}

export async function saveExamRecordsBatchToIndexedDb(
  records: PersistedExamRecord[]
): Promise<boolean> {
  if (records.length === 0) return true;
  try {
    const db = await openPdfVaultDb();
    if (!db || !db.objectStoreNames.contains(EXAM_ANALYSES_STORE_NAME)) {
      db?.close();
      return false;
    }
    return await new Promise<boolean>((resolve) => {
      try {
        const tx = db.transaction(EXAM_ANALYSES_STORE_NAME, 'readwrite');
        const store = tx.objectStore(EXAM_ANALYSES_STORE_NAME);
        records.forEach((rec) => {
          store.put(rec);
        });
        tx.oncomplete = () => {
          db.close();
          resolve(true);
        };
        tx.onerror = () => {
          db.close();
          resolve(false);
        };
      } catch {
        db.close();
        resolve(false);
      }
    });
  } catch {
    return false;
  }
}

export async function loadAllExamRecordsFromIndexedDb(): Promise<PersistedExamRecord[]> {
  try {
    const db = await openPdfVaultDb();
    if (!db || !db.objectStoreNames.contains(EXAM_ANALYSES_STORE_NAME)) {
      db?.close();
      return [];
    }
    return await new Promise<PersistedExamRecord[]>((resolve) => {
      try {
        const tx = db.transaction(EXAM_ANALYSES_STORE_NAME, 'readonly');
        const store = tx.objectStore(EXAM_ANALYSES_STORE_NAME);
        const req = store.getAll();
        req.onsuccess = () => {
          db.close();
          const list = Array.isArray(req.result)
            ? (req.result as PersistedExamRecord[])
            : [];
          resolve(list);
        };
        req.onerror = () => {
          db.close();
          resolve([]);
        };
      } catch {
        db.close();
        resolve([]);
      }
    });
  } catch {
    return [];
  }
}

export async function deleteExamRecordFromIndexedDb(id: string): Promise<void> {
  try {
    const db = await openPdfVaultDb();
    if (!db || !db.objectStoreNames.contains(EXAM_ANALYSES_STORE_NAME)) {
      db?.close();
      return;
    }
    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(EXAM_ANALYSES_STORE_NAME, 'readwrite');
        tx.objectStore(EXAM_ANALYSES_STORE_NAME).delete(id);
        tx.oncomplete = () => {
          db.close();
          resolve();
        };
        tx.onerror = () => {
          db.close();
          resolve();
        };
      } catch {
        db.close();
        resolve();
      }
    });
  } catch {
    // Non-fatal cleanup
  }
}

export async function deleteExamRecordsForInstitutionFromIndexedDb(
  institutionId: string
): Promise<void> {
  try {
    const all = await loadAllExamRecordsFromIndexedDb();
    const toDelete = all.filter((r) => r.institutionId === institutionId);
    if (toDelete.length === 0) return;
    const db = await openPdfVaultDb();
    if (!db || !db.objectStoreNames.contains(EXAM_ANALYSES_STORE_NAME)) {
      db?.close();
      return;
    }
    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(EXAM_ANALYSES_STORE_NAME, 'readwrite');
        const store = tx.objectStore(EXAM_ANALYSES_STORE_NAME);
        toDelete.forEach((r) => store.delete(r.id));
        tx.oncomplete = () => {
          db.close();
          resolve();
        };
        tx.onerror = () => {
          db.close();
          resolve();
        };
      } catch {
        db.close();
        resolve();
      }
    });
  } catch {
    // Non-fatal cleanup
  }
}

function examRecordSignature(rec: PersistedExamRecord): string {
  return [
    rec.institutionId,
    rec.studentNumber8 || rec.studentId || rec.studentName.trim().toLowerCase(),
    rec.examTitle.trim().toLowerCase(),
    rec.examDate.trim(),
    rec.totalQuestions,
    rec.subjectScopeId || '',
    rec.prizeExamId || '',
  ].join('::');
}

export function mergeExamHistories(
  localByInst: Record<string, PersistedExamRecord[]>,
  idbRecords: PersistedExamRecord[]
): Record<string, PersistedExamRecord[]> {
  const next: Record<string, PersistedExamRecord[]> = {};
  const byInstSig = new Map<string, PersistedExamRecord>();
  const byId = new Map<string, PersistedExamRecord>();

  const upsert = (rec: PersistedExamRecord) => {
    if (!rec || !rec.id || !rec.institutionId) return;
    const existingById = byId.get(rec.id);
    const sig = examRecordSignature(rec);
    const existingBySig = byInstSig.get(sig);
    const existing = existingById || existingBySig;
    if (!existing) {
      byId.set(rec.id, rec);
      byInstSig.set(sig, rec);
      return;
    }
    const existingHasRaw = Boolean(existing.studentAnswersRaw?.trim());
    const incomingHasRaw = Boolean(rec.studentAnswersRaw?.trim());
    const useIncoming =
      (incomingHasRaw && !existingHasRaw) ||
      (incomingHasRaw === existingHasRaw &&
        (rec.createdAt || '').localeCompare(existing.createdAt || '') >= 0);

    if (useIncoming) {
      byId.set(rec.id, rec);
      byInstSig.set(sig, rec);
    }
  };

  idbRecords.forEach(upsert);
  Object.values(localByInst).forEach((arr) => {
    if (Array.isArray(arr)) arr.forEach(upsert);
  });

  Array.from(byInstSig.values()).forEach((rec) => {
    if (!next[rec.institutionId]) next[rec.institutionId] = [];
    next[rec.institutionId].push(rec);
  });

  Object.keys(next).forEach((instId) => {
    next[instId].sort((a, b) => (a.createdAt || '').localeCompare(b.createdAt || ''));
  });

  return next;
}

export function buildPersistedExamRecordRestoreHint(record: PersistedExamRecord): boolean {
  return Boolean(record.studentAnswersRaw && record.studentAnswersRaw.trim().length > 0);
}

export function buildSyntheticAnalysisFromPersistedRecord(
  rec: PersistedExamRecord,
  gradeProfile: GradeProfile,
  studentHistory: PersistedExamRecord[] = [],
  institutionRecords: PersistedExamRecord[] = []
): ExamAnalysisResult {
  const subjectMetrics: SubjectMetrics[] =
    rec.subjectMetrics && rec.subjectMetrics.length > 0
      ? rec.subjectMetrics.map((m) => ({
          subject: m.subject,
          total: m.total,
          correct: m.correct,
          wrong: m.wrong,
          blank: m.blank,
          net: m.net,
          accuracyPct: m.accuracyPct,
          classAvgNet: Number((m.net * 0.88).toFixed(2)),
          academyAvgNet: Number((m.net * 0.9).toFixed(2)),
          turkeyAvgNet: Number((m.net * 0.78).toFixed(2)),
        }))
      : [
          {
            subject: rec.subjectScopeName || gradeProfile.subjects[0]?.name || 'Genel Deneme',
            total: rec.totalQuestions,
            correct: rec.totalCorrect,
            wrong: rec.totalWrong,
            blank: rec.totalBlank,
            net: rec.totalNet,
            accuracyPct:
              rec.totalQuestions > 0
                ? Math.max(0, Math.round((rec.totalCorrect / rec.totalQuestions) * 100))
                : 0,
            classAvgNet: Number((rec.totalNet * 0.88).toFixed(2)),
            academyAvgNet: Number((rec.totalNet * 0.9).toFixed(2)),
            turkeyAvgNet: Number((rec.totalNet * 0.78).toFixed(2)),
          },
        ];

  const topicGaps: TopicGapMetric[] = subjectMetrics.map((m, idx) => ({
    subject: m.subject,
    topic: `${m.subject} Genel Kazanım Analizi`,
    gainCode: `${gradeProfile.id}.${idx + 1}`,
    total: m.total,
    correct: m.correct,
    wrong: m.wrong,
    blank: m.blank,
    masteryPct: m.accuracyPct,
    status:
      m.accuracyPct >= 75
        ? 'Tam Hakimiyet'
        : m.accuracyPct >= 50
          ? 'Geliştirilmeli'
          : 'Kritik Eksik',
  }));

  const difficultyMetrics: DifficultyMetric[] = [
    {
      difficulty: 'Kolay',
      total: Math.round(rec.totalQuestions * 0.3),
      correct: Math.round(rec.totalCorrect * 0.4),
      wrong: Math.round(rec.totalWrong * 0.2),
      blank: Math.round(rec.totalBlank * 0.2),
      successPct: 80,
    },
    {
      difficulty: 'Orta',
      total: Math.round(rec.totalQuestions * 0.5),
      correct: Math.round(rec.totalCorrect * 0.45),
      wrong: Math.round(rec.totalWrong * 0.5),
      blank: Math.round(rec.totalBlank * 0.5),
      successPct: 68,
    },
    {
      difficulty: 'Zor',
      total: Math.max(1, rec.totalQuestions - Math.round(rec.totalQuestions * 0.8)),
      correct: Math.max(0, rec.totalCorrect - Math.round(rec.totalCorrect * 0.85)),
      wrong: Math.max(0, rec.totalWrong - Math.round(rec.totalWrong * 0.7)),
      blank: Math.max(0, rec.totalBlank - Math.round(rec.totalBlank * 0.7)),
      successPct: 52,
    },
  ];

  const questionDetails: QuestionEvaluation[] = Array.from(
    { length: Math.min(rec.totalQuestions, 120) },
    (_, i) => {
      const status: QuestionEvaluation['status'] =
        i < rec.totalCorrect
          ? 'dogru'
          : i < rec.totalCorrect + rec.totalWrong
            ? 'yanlis'
            : 'bos';
      return {
        number: i + 1,
        subject: subjectMetrics[0]?.subject || 'Genel',
        topic: `${subjectMetrics[0]?.subject || 'Genel'} Kazanımı`,
        gainCode: `${gradeProfile.id}.1`,
        difficulty: 'Orta',
        studentAnswer: status === 'bos' ? null : status === 'dogru' ? 'A' : 'B',
        correctAnswer: 'A',
        status,
        errorType: status === 'yanlis' ? 'Bilgi Eksikliği' : status === 'bos' ? 'Süre / Boş' : undefined,
      };
    }
  );

  const histPoints =
    studentHistory.length > 0
      ? studentHistory
          .slice()
          .sort((a, b) => (a.createdAt || '').localeCompare(b.createdAt || ''))
          .map((h) => ({
            examName: h.examTitle,
            date: h.examDate,
            net: h.totalNet,
            score: h.estimatedScore,
            academyAvgNet: Number((h.totalNet * 0.9).toFixed(2)),
          }))
      : [
          {
            examName: rec.examTitle,
            date: rec.examDate,
            net: rec.totalNet,
            score: rec.estimatedScore,
            academyAvgNet: Number((rec.totalNet * 0.9).toFixed(2)),
          },
        ];

  const cohortPos = computeStudentCohortRanks({
    studentKey: rec.studentNumber8 || rec.studentName || rec.studentId,
    studentScore: rec.estimatedScore,
    studentNet: rec.totalNet,
    classroom: rec.classroom,
    gradeId: rec.gradeId,
    examTitle: rec.examTitle,
    records: institutionRecords.length > 0 ? institutionRecords : [rec],
  });

  return {
    studentName: rec.studentName,
    studentNumber: rec.studentNumber8,
    classroom: rec.classroom,
    examTitle: rec.examTitle,
    gradeId: rec.gradeId,
    penaltyDivisor: rec.penaltyDivisor ?? gradeProfile.penaltyDivisor,
    totalQuestions: rec.totalQuestions,
    totalCorrect: rec.totalCorrect,
    totalWrong: rec.totalWrong,
    totalBlank: rec.totalBlank,
    totalNet: rec.totalNet,
    estimatedScore: rec.estimatedScore,
    maxScore: rec.maxScore,
    percentile: cohortPos.gradePercentile,
    gradePercentile: cohortPos.gradePercentile,
    gradeRank: cohortPos.gradeRank,
    gradeSize: cohortPos.gradeSize,
    classRank: cohortPos.classRank,
    classSize: cohortPos.classSize,
    academyRank: cohortPos.academyRank,
    academySize: cohortPos.academySize,
    academyAvgScore: cohortPos.academyAvgScore,
    classAvgScore: cohortPos.classAvgScore,
    publisherName: rec.publisherName,
    subjectMetrics,
    topicGaps,
    difficultyMetrics,
    optionDistribution: {
      A: { student: rec.totalCorrect, key: rec.totalCorrect },
      B: { student: rec.totalWrong, key: rec.totalWrong },
      C: { student: 0, key: 0 },
      D: { student: 0, key: 0 },
    },
    errorBreakdown: {
      'Bilgi Eksikliği': Math.ceil(rec.totalWrong * 0.6),
      'Dikkat Hatası': Math.floor(rec.totalWrong * 0.4),
      'Süre / Boş': rec.totalBlank,
    },
    questionDetails,
    historicalTrend: histPoints,
    projectedScore: Math.min(rec.maxScore, Number((rec.estimatedScore + 18).toFixed(1))),
    projectedNet: Math.min(rec.totalQuestions, Number((rec.totalNet + 3.5).toFixed(2))),
    aiCoachSummary: rec.aiCoachSummary,
  };
}

