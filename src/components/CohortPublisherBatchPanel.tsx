import { useEffect, useMemo, useState } from 'react';
import {
  Archive,
  Award,
  Check,
  Copy,
  FileDown,
  Loader2,
  Plus,
  Send,
  Sparkles,
  Trash2,
  Upload,
  Users,
} from 'lucide-react';
import { getLogoPreset } from '../data/logos';
import {
  BookletCode,
  BookletDistributionPattern,
  CoverConfig,
  GradeProfile,
  Institution,
  PenaltyDivisor,
  StudentRecord,
} from '../types/academy';
import { getBookletCycleCodes } from '../utils/bookletDistribution';
import {
  buildCohortParentWhatsAppMessage,
  buildCohortWhatsAppHref,
  buildQuick30StudentDraft,
  CohortRankedStudentRow,
  CohortStudentInput,
  computeCohortRankings,
  parseCohortBulkText,
  PublisherCohortConfig,
} from '../utils/cohortPublisherBatch';
import { copyTextSafely } from '../utils/clipboard';
import {
  normalizeTurkishSlug,
  uint8ArrayToPdfBlob,
} from '../utils/downloadHelpers';
import { defaultClassroomForGrade } from '../utils/excelExport';
import {
  generateCohortAllParentsZip,
  generateCohortStudentParentPdf,
  generatePublisherCohortRankingPdf,
  triggerDownload,
} from '../utils/pdfAndZip';
import { Logo3D } from './Logo3D';

const COHORT_STORAGE_KEY = 'da_publisher_cohort_v1';

interface PersistedCohortState {
  config: PublisherCohortConfig;
  students: CohortStudentInput[];
}

interface CohortPublisherBatchPanelProps {
  activeInstitution: Institution;
  gradeProfile: GradeProfile;
  penaltyDivisor: PenaltyDivisor;
  students: StudentRecord[];
  cover: CoverConfig;
  onToast: (msg: string) => void;
}

export function CohortPublisherBatchPanel({
  activeInstitution,
  gradeProfile,
  penaltyDivisor,
  students,
  cover,
  onToast,
}: CohortPublisherBatchPanelProps) {
  const preset = getLogoPreset(cover.logoStyleId);
  const defaultQCount = useMemo(
    () => gradeProfile.subjects.reduce((s, x) => s + x.questionCount, 0) || 50,
    [gradeProfile]
  );

  const [storeByInst, setStoreByInst] = useState<Record<string, PersistedCohortState>>(() => {
    try {
      const raw = window.localStorage.getItem(COHORT_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Record<string, PersistedCohortState>;
        if (parsed && typeof parsed === 'object') return parsed;
      }
    } catch {
      // Ignore storage error
    }
    return {};
  });

  useEffect(() => {
    try {
      window.localStorage.setItem(COHORT_STORAGE_KEY, JSON.stringify(storeByInst));
    } catch {
      // Ignore quota error
    }
  }, [storeByInst]);

  const currentData: PersistedCohortState = useMemo(() => {
    const existing = storeByInst[activeInstitution.id];
    if (existing) return existing;
    return {
      config: {
        examTitle: `${gradeProfile.shortLabel} Haftalık Farklı Yayın Denemesi`,
        publisherName: 'Hız Yayınları Türkiye Geneli',
        examDate: new Date().toLocaleDateString('tr-TR'),
        questionCount: defaultQCount,
        penaltyDivisor,
        publisherPromoNote: `${activeInstitution.name} öğrencilerimizin güncel yeni nesil soru kurgusuyla genel başarı ve kurum içi sıralama analizidir.`,
        bookletMode: 'ABCD',
      },
      students: [],
    };
  }, [storeByInst, activeInstitution.id, activeInstitution.name, gradeProfile.shortLabel, defaultQCount, penaltyDivisor]);

  const activeCohortBookletMode: BookletDistributionPattern =
    currentData.config.bookletMode ?? 'ABCD';
  const activeCohortBooklets = getBookletCycleCodes(activeCohortBookletMode);

  const updateCurrentData = (updater: (prev: PersistedCohortState) => PersistedCohortState) => {
    setStoreByInst((prev) => ({
      ...prev,
      [activeInstitution.id]: updater(prev[activeInstitution.id] ?? currentData),
    }));
  };

  const [pasteOpen, setPasteOpen] = useState(false);
  const [pasteText, setPasteText] = useState('');
  const [busyRankingPdf, setBusyRankingPdf] = useState(false);
  const [busyZip, setBusyZip] = useState(false);
  const [busyRowId, setBusyRowId] = useState<string | null>(null);
  const [copiedRowId, setCopiedRowId] = useState<string | null>(null);

  const { rows, summary } = useMemo(
    () => computeCohortRankings(currentData.students, currentData.config, gradeProfile),
    [currentData.students, currentData.config, gradeProfile]
  );

  const handleConfigChange = (patch: Partial<PublisherCohortConfig>) => {
    updateCurrentData((prev) => ({
      ...prev,
      config: { ...prev.config, ...patch },
    }));
  };

  const handleChangeBookletMode = (nextMode: BookletDistributionPattern) => {
    const cycle = getBookletCycleCodes(nextMode);
    updateCurrentData((prev) => ({
      ...prev,
      config: { ...prev.config, bookletMode: nextMode },
      students: prev.students.map((s, idx) => ({
        ...s,
        bookletCode: cycle[idx % cycle.length],
      })),
    }));
    onToast(
      `Kitapçık çeşidi "${nextMode === 'A' ? 'Tek (A)' : nextMode === 'AB' ? 'A - B' : 'A - B - C - D'}" olarak güncellendi.`
    );
  };

  const handleFill30Draft = () => {
    const draft = buildQuick30StudentDraft(
      students,
      activeInstitution,
      gradeProfile,
      currentData.config.questionCount || defaultQCount,
      activeCohortBookletMode
    );
    updateCurrentData((prev) => ({
      ...prev,
      students: draft,
    }));
    onToast(`30 kişilik ${currentData.config.publisherName || 'yayın'} deneme listesi (${activeCohortBooklets.join('-')}) hazırlandı ve sıralandı.`);
  };

  const handleImportBulkText = () => {
    const parsed = parseCohortBulkText(
      pasteText,
      currentData.config.questionCount || defaultQCount,
      defaultClassroomForGrade(gradeProfile.id),
      activeCohortBookletMode
    );
    if (parsed.length === 0) {
      onToast('Geçerli satır bulunamadı. Örn: Ahmet Yılmaz, 8-A, 72, 6');
      return;
    }
    updateCurrentData((prev) => ({
      ...prev,
      students: parsed,
    }));
    setPasteOpen(false);
    setPasteText('');
    onToast(`${parsed.length} öğrenci toplu içe aktarıldı ve net/puana göre sıralandı.`);
  };

  const handleAddSingleStudent = () => {
    const nextIdx = currentData.students.length + 1;
    const item: CohortStudentInput = {
      id: `cohort-manual-${Date.now()}-${nextIdx}`,
      studentName: `${nextIdx}. Öğrenci`,
      studentNumber8: String(26080000 + nextIdx),
      classroom: defaultClassroomForGrade(gradeProfile.id),
      bookletCode: activeCohortBooklets[(nextIdx - 1) % activeCohortBooklets.length],
      correct: Math.round((currentData.config.questionCount || defaultQCount) * 0.7),
      wrong: 4,
      blank: Math.max(0, (currentData.config.questionCount || defaultQCount) - Math.round((currentData.config.questionCount || defaultQCount) * 0.7) - 4),
      parentPhone: '',
    };
    updateCurrentData((prev) => ({
      ...prev,
      students: [...prev.students, item],
    }));
  };

  const handleRowFieldChange = (
    id: string,
    field: 'studentName' | 'classroom' | 'bookletCode' | 'correct' | 'wrong' | 'parentPhone',
    val: string | number
  ) => {
    updateCurrentData((prev) => ({
      ...prev,
      students: prev.students.map((s) =>
        s.id === id ? { ...s, [field]: val } : s
      ),
    }));
  };

  const handleDeleteRow = (id: string) => {
    updateCurrentData((prev) => ({
      ...prev,
      students: prev.students.filter((s) => s.id !== id),
    }));
  };

  const handleDownloadRankingPdf = async () => {
    if (rows.length === 0) {
      onToast('Önce 30 kişilik taslağı doldurun veya öğrenci ekleyin.');
      return;
    }
    setBusyRankingPdf(true);
    try {
      const bytes = await generatePublisherCohortRankingPdf({
        rows,
        summary,
        config: currentData.config,
        academyName: activeInstitution.name,
        institutionCode8: activeInstitution.code8,
        gradeProfile,
        cover,
      });
      const blob = uint8ArrayToPdfBlob(bytes);
      const pubSlug = normalizeTurkishSlug(currentData.config.publisherName || 'yayin');
      const examSlug = normalizeTurkishSlug(currentData.config.examTitle || 'deneme');
      triggerDownload(blob, `Kurumsal-Siralama-${pubSlug}-${examSlug}-${rows.length}Kisi.pdf`);
      onToast(`${rows.length} kişilik kurum & yayın sıralama PDF'i indirildi ve Analiz Kasasına eklendi.`);
    } catch (err) {
      onToast(
        err instanceof Error
          ? `Sıralama PDF oluşturulamadı: ${err.message}`
          : 'Kurum sıralama PDF hazırlanırken bir hata oluştu.'
      );
    } finally {
      setBusyRankingPdf(false);
    }
  };

  const handleDownloadSingleParentPdf = async (row: CohortRankedStudentRow) => {
    setBusyRowId(row.id);
    try {
      const bytes = await generateCohortStudentParentPdf({
        row,
        totalCount: rows.length,
        config: currentData.config,
        summary,
        academyName: activeInstitution.name,
        institutionCode8: activeInstitution.code8,
        gradeProfile,
        cover,
      });
      const blob = uint8ArrayToPdfBlob(bytes);
      const stuSlug = normalizeTurkishSlug(row.studentName);
      triggerDownload(blob, `Veli-Bilgilendirme-Karnesi-${row.rank}-${stuSlug}.pdf`);
      onToast(`${row.studentName} için Veli Başarı Karnesi PDF'i indirildi.`);
    } catch (err) {
      onToast(
        err instanceof Error
          ? `${row.studentName} için Veli PDF hazırlanamadı: ${err.message}`
          : `${row.studentName} için Veli PDF hazırlanırken bir hata oluştu.`
      );
    } finally {
      setBusyRowId(null);
    }
  };

  const handleDownloadAllParentsZip = async () => {
    if (rows.length === 0) {
      onToast('ZIP oluşturmak için önce öğrenci listesini doldurun.');
      return;
    }
    setBusyZip(true);
    try {
      const zipBlob = await generateCohortAllParentsZip({
        rows,
        summary,
        config: currentData.config,
        academyName: activeInstitution.name,
        institutionCode8: activeInstitution.code8,
        gradeProfile,
        cover,
      });
      const pubSlug = normalizeTurkishSlug(currentData.config.publisherName || 'yayin');
      triggerDownload(zipBlob, `Veli-Karne-Paketi-${pubSlug}-${rows.length}Kisi.zip`);
      onToast(`Tüm ${rows.length} öğrenci veli PDF’leri + Sıralama Listesi ZIP olarak indirildi.`);
    } catch (err) {
      onToast(
        err instanceof Error
          ? `Toplu Veli ZIP oluşturulamadı: ${err.message}`
          : 'Toplu Veli ZIP hazırlanırken bir hata oluştu.'
      );
    } finally {
      setBusyZip(false);
    }
  };

  const handleCopyParentWhatsApp = async (row: CohortRankedStudentRow) => {
    const msg = buildCohortParentWhatsAppMessage({
      row,
      totalCount: rows.length,
      config: currentData.config,
      summary,
      academyName: activeInstitution.name,
    });
    const ok = await copyTextSafely(msg);
    if (ok) {
      setCopiedRowId(row.id);
      window.setTimeout(() => setCopiedRowId(null), 2000);
      onToast(`${row.studentName} velisi için WhatsApp mesajı panoya kopyalandı.`);
    } else {
      onToast('Mesaj kopyalanamadı.');
    }
  };

  return (
    <section
      data-testid="cohort-publisher-30-panel"
      aria-labelledby="cohort-publisher-30-title"
      className="surface-card rounded-xl p-5 border space-y-5"
      style={{ borderColor: 'var(--border-subtle)' }}
    >
      {/* Branded Header with Institution Logo + Publisher Showcase */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-4 border-b" style={{ borderColor: 'var(--border-subtle)' }}>
        <div className="flex items-start gap-3.5 min-w-0">
          <Logo3D variant={cover.logoStyleId} size="md" institutionName={activeInstitution.name} />
          <div className="min-w-0 space-y-1">
            <h2 id="cohort-publisher-30-title" className="text-base sm:text-lg font-extrabold leading-tight">
              30 Kişilik Farklı Yayın Denemesi — Çabuk Analiz, Sıralama &amp; Veli PDF Stüdyosu
            </h2>
            <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
              <strong>{activeInstitution.name}</strong> logosu ve kimliğiyle dış yayın denemelerinizi tek ekranda hızlıca sıralayın, yayının başarısını tanıtın ve velilere tek tıkla PDF / WhatsApp raporu gönderin.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            data-testid="cohort-fill-30-btn"
            onClick={handleFill30Draft}
            className="btn-3d px-3.5 py-2 rounded-lg text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
            <span>30 Kişilik Hızlı Taslak Hazırla</span>
          </button>
          <button
            type="button"
            data-testid="cohort-ranking-pdf-btn"
            disabled={busyRankingPdf || rows.length === 0}
            onClick={handleDownloadRankingPdf}
            className="px-3.5 py-2 rounded-lg text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer bg-emerald-600 hover:bg-emerald-700 text-white disabled:opacity-50"
          >
            {busyRankingPdf ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <FileDown className="w-3.5 h-3.5" aria-hidden="true" />
            )}
            <span>Sıralama &amp; Yayın PDF İndir ({rows.length})</span>
          </button>
          <button
            type="button"
            data-testid="cohort-parents-zip-btn"
            disabled={busyZip || rows.length === 0}
            onClick={handleDownloadAllParentsZip}
            className="btn-3d-secondary px-3 py-2 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            {busyZip ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <Archive className="w-3.5 h-3.5" aria-hidden="true" />
            )}
            <span>Tüm Veli PDF’leri (ZIP)</span>
          </button>
        </div>
      </div>

      {/* Exam & Publisher Configuration Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
        <label className="text-xs font-semibold lg:col-span-2">
          <span style={{ color: 'var(--text-secondary)' }}>Yayın Adı (Tanıtım &amp; Başlık)</span>
          <input
            type="text"
            data-testid="cohort-publisher-name-input"
            value={currentData.config.publisherName}
            onChange={(e) => handleConfigChange({ publisherName: e.target.value })}
            placeholder="Örn: Hız Yayınları Türkiye Geneli"
            className="mt-1 w-full rounded-lg px-3 py-2 text-xs surface-alt border"
            style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
          />
        </label>

        <label className="text-xs font-semibold lg:col-span-2">
          <span style={{ color: 'var(--text-secondary)' }}>Deneme Adı</span>
          <input
            type="text"
            data-testid="cohort-exam-title-input"
            value={currentData.config.examTitle}
            onChange={(e) => handleConfigChange({ examTitle: e.target.value })}
            placeholder="Örn: Aralık 1. Kurumsal TG Denemesi"
            className="mt-1 w-full rounded-lg px-3 py-2 text-xs surface-alt border"
            style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
          />
        </label>

        <label className="text-xs font-semibold">
          <span style={{ color: 'var(--text-secondary)' }}>Deneme Tarihi</span>
          <input
            type="text"
            data-testid="cohort-exam-date-input"
            value={currentData.config.examDate}
            onChange={(e) => handleConfigChange({ examDate: e.target.value })}
            placeholder="06.12.2026"
            className="mt-1 w-full rounded-lg px-3 py-2 text-xs surface-alt border font-mono-num"
            style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
          />
        </label>

        <div className="grid grid-cols-2 gap-2">
          <label className="text-xs font-semibold">
            <span style={{ color: 'var(--text-secondary)' }}>Soru</span>
            <input
              type="number"
              min={5}
              max={200}
              value={currentData.config.questionCount}
              onChange={(e) =>
                handleConfigChange({ questionCount: Math.max(5, Number(e.target.value) || 50) })
              }
              className="mt-1 w-full rounded-lg px-2.5 py-2 text-xs surface-alt border font-mono-num"
              style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
            />
          </label>
          <label className="text-xs font-semibold">
            <span style={{ color: 'var(--text-secondary)' }}>Götürme</span>
            <select
              value={currentData.config.penaltyDivisor}
              onChange={(e) =>
                handleConfigChange({ penaltyDivisor: Number(e.target.value) as PenaltyDivisor })
              }
              className="mt-1 w-full rounded-lg px-2 py-2 text-xs surface-alt border"
              style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
            >
              <option value={3}>3Y=1D</option>
              <option value={4}>4Y=1D</option>
              <option value={0}>Yok</option>
            </select>
          </label>
        </div>

        <div className="sm:col-span-2 lg:col-span-6 flex flex-wrap items-center justify-between gap-3 pt-1">
          <label className="text-xs font-semibold flex-1 min-w-[260px]">
            <span style={{ color: 'var(--text-secondary)' }}>
              Yayın Tanıtım &amp; Başarı Vurgusu (PDF ve Veli Paylaşımlarında Görünür)
            </span>
            <input
              type="text"
              value={currentData.config.publisherPromoNote}
              onChange={(e) => handleConfigChange({ publisherPromoNote: e.target.value })}
              placeholder="Yayın başarısını ve kurum analizini özetleyen kısa tanıtım cümlesi..."
              className="mt-1 w-full rounded-lg px-3 py-2 text-xs surface-alt border"
              style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
            />
          </label>

          <div className="space-y-1 shrink-0">
            <div className="text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
              Kitapçık Çeşidi
            </div>
            <div
              className="inline-flex items-center rounded-lg surface-alt p-0.5 border text-xs font-bold"
              style={{ borderColor: 'var(--border-subtle)' }}
              role="group"
              aria-label="Yayın denemesi kitapçık çeşidi"
            >
              {(['A', 'AB', 'ABCD'] as const).map((mode) => {
                const selected = activeCohortBookletMode === mode;
                const label =
                  mode === 'A' ? 'Tek (A)' : mode === 'AB' ? 'A - B' : 'A - B - C - D';
                return (
                  <button
                    key={mode}
                    type="button"
                    data-testid={`cohort-booklet-mode-${mode}`}
                    onClick={() => handleChangeBookletMode(mode)}
                    className={`px-2.5 py-1.5 rounded-md cursor-pointer transition-all ${
                      selected ? 'btn-3d' : ''
                    }`}
                    style={!selected ? { color: 'var(--text-secondary)' } : undefined}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      {/* Publisher Showcase & Institution Success Summary */}
      {rows.length > 0 && (
        <div
          data-testid="cohort-publisher-showcase"
          className="surface-alt rounded-xl p-4 border space-y-3"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Award className="w-4 h-4" style={{ color: preset.goldColor }} aria-hidden="true" />
              <span className="text-xs font-extrabold uppercase tracking-wide">
                {activeInstitution.name} · {currentData.config.publisherName || 'Yayın'} Başarı Tanıtım Özeti
              </span>
            </div>
            <span className="text-xs font-mono-num font-bold" style={{ color: 'var(--accent-primary)' }}>
              {currentData.config.examDate} · {summary.participantCount} Öğrenci
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
            <div className="surface-card rounded-lg p-2.5 border" style={{ borderColor: 'var(--border-subtle)' }}>
              <div className="text-[10px] font-bold uppercase" style={{ color: 'var(--text-secondary)' }}>
                Katılımcı
              </div>
              <div className="text-base font-extrabold font-mono-num">{summary.participantCount} Kişi</div>
            </div>
            <div className="surface-card rounded-lg p-2.5 border" style={{ borderColor: 'var(--border-subtle)' }}>
              <div className="text-[10px] font-bold uppercase" style={{ color: 'var(--text-secondary)' }}>
                Kurum Ort. Net
              </div>
              <div className="text-base font-extrabold font-mono-num" style={{ color: 'var(--accent-primary)' }}>
                {summary.avgNet.toFixed(2)} Net
              </div>
            </div>
            <div className="surface-card rounded-lg p-2.5 border" style={{ borderColor: 'var(--border-subtle)' }}>
              <div className="text-[10px] font-bold uppercase" style={{ color: 'var(--text-secondary)' }}>
                Kurum Ort. Puan
              </div>
              <div className="text-base font-extrabold font-mono-num">{summary.avgScore.toFixed(1)} P</div>
            </div>
            <div className="surface-card rounded-lg p-2.5 border" style={{ borderColor: 'var(--border-subtle)' }}>
              <div className="text-[10px] font-bold uppercase" style={{ color: 'var(--text-secondary)' }}>
                Kurum Başarı %
              </div>
              <div className="text-base font-extrabold font-mono-num text-emerald-600 dark:text-emerald-400">
                %{summary.avgSuccessPct}
              </div>
            </div>
            <div className="surface-card rounded-lg p-2.5 border col-span-2 sm:col-span-1" style={{ borderColor: 'var(--border-subtle)' }}>
              <div className="text-[10px] font-bold uppercase" style={{ color: 'var(--text-secondary)' }}>
                Kurum 1.si
              </div>
              <div className="text-xs font-extrabold truncate" title={summary.topStudentName}>
                {summary.topStudentName}
              </div>
              <div className="text-[11px] font-mono-num font-bold text-amber-600 dark:text-amber-400">
                {summary.topNet.toFixed(2)} Net · {summary.topScore.toFixed(1)} P
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Action Strip for Bulk Paste / Add Single */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setPasteOpen((v) => !v)}
            data-testid="cohort-toggle-paste-btn"
            className="btn-3d-secondary px-3 py-1.5 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Toplu Yapıştır / Excel İçe Aktar</span>
          </button>
          <button
            type="button"
            onClick={handleAddSingleStudent}
            data-testid="cohort-add-student-btn"
            className="btn-3d-secondary px-3 py-1.5 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            <span>+ Öğrenci Ekle</span>
          </button>
        </div>

        {rows.length > 0 && (
          <button
            type="button"
            onClick={() => updateCurrentData((prev) => ({ ...prev, students: [] }))}
            className="text-xs font-bold text-rose-600 hover:underline cursor-pointer"
          >
            Listeyi Temizle
          </button>
        )}
      </div>

      {pasteOpen && (
        <div
          className="surface-alt rounded-xl p-4 border space-y-2.5"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <div className="text-xs font-extrabold">
            Hızlı Liste Yapıştır (Her satıra: Ad Soyad, Sınıf, Doğru, Yanlış, [Veli Tel])
          </div>
          <textarea
            rows={5}
            value={pasteText}
            onChange={(e) => setPasteText(e.target.value)}
            placeholder={'Zeynep Yılmaz, 8-A, 81, 5, 05321112233\nAhmet Kaya, 8-B, 74, 8'}
            className="w-full rounded-lg p-3 text-xs font-mono-num surface-card border"
            style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
          />
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setPasteOpen(false)}
              className="btn-3d-secondary px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer"
            >
              Vazgeç
            </button>
            <button
              type="button"
              onClick={handleImportBulkText}
              className="btn-3d px-3.5 py-1.5 rounded-lg text-xs font-bold cursor-pointer"
            >
              Listeye Aktar &amp; Sırala
            </button>
          </div>
        </div>
      )}

      {/* Ranked Table */}
      {rows.length === 0 ? (
        <div
          className="surface-alt rounded-xl p-6 text-center space-y-2 border"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <Users className="w-6 h-6 mx-auto opacity-60" aria-hidden="true" />
          <div className="text-xs font-extrabold">
            30 Kişilik Yayın Denemesi Sıralama Listesi Hazır
          </div>
          <p className="text-[11px] max-w-lg mx-auto" style={{ color: 'var(--text-secondary)' }}>
            Yukarıdan <strong>&ldquo;30 Kişilik Hızlı Taslak Hazırla&rdquo;</strong> veya <strong>&ldquo;Toplu Yapıştır&rdquo;</strong> ile öğrencileri anında net/puan sırasına dizip Kurum Logolu Sıralama PDF’i ve tek tıkla Veli PDF’leri üretebilirsiniz.
          </p>
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl border" style={{ borderColor: 'var(--border-subtle)' }}>
          <table className="w-full text-left border-collapse text-xs" data-testid="cohort-ranked-table">
            <thead>
              <tr
                className="border-b text-[11px] font-extrabold uppercase"
                style={{ borderColor: 'var(--border-subtle)', backgroundColor: 'var(--bg-surface-alt)' }}
              >
                <th className="py-2.5 px-2.5 w-14 text-center">Sıra</th>
                <th className="py-2.5 px-2.5 min-w-[160px]">Öğrenci Adı Soyadı</th>
                <th className="py-2.5 px-2 w-24">Sınıf</th>
                <th className="py-2.5 px-2 w-20 text-center">Kitapçık</th>
                <th className="py-2.5 px-2 w-20 text-right">Doğru</th>
                <th className="py-2.5 px-2 w-20 text-right">Yanlış</th>
                <th className="py-2.5 px-2 w-16 text-right">Boş</th>
                <th className="py-2.5 px-2 w-20 text-right">Net</th>
                <th className="py-2.5 px-2 w-24 text-right">Puan</th>
                <th className="py-2.5 px-2.5 text-right min-w-[195px]">Veli Paylaşım</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => {
                const waMsg = buildCohortParentWhatsAppMessage({
                  row,
                  totalCount: rows.length,
                  config: currentData.config,
                  summary,
                  academyName: activeInstitution.name,
                });
                const waHref = buildCohortWhatsAppHref(row.parentPhone, waMsg);
                return (
                  <tr
                    key={row.id}
                    data-testid={`cohort-row-${row.rank}`}
                    className="border-b last:border-b-0 hover:bg-black/[0.02] dark:hover:bg-white/[0.02]"
                    style={{ borderColor: 'var(--border-subtle)' }}
                  >
                    <td className="py-2 px-2.5 text-center font-mono-num font-extrabold">
                      {row.rank}.
                    </td>
                    <td className="py-2 px-2.5">
                      <input
                        type="text"
                        aria-label={`${row.rank}. öğrenci adı`}
                        value={row.studentName}
                        onChange={(e) => handleRowFieldChange(row.id, 'studentName', e.target.value)}
                        className="w-full bg-transparent font-bold focus:outline-none focus:underline"
                      />
                    </td>
                    <td className="py-2 px-2">
                      <input
                        type="text"
                        aria-label={`${row.studentName} sınıf`}
                        value={row.classroom}
                        onChange={(e) => handleRowFieldChange(row.id, 'classroom', e.target.value)}
                        className="w-20 bg-transparent font-semibold focus:outline-none"
                      />
                    </td>
                    <td className="py-2 px-2 text-center">
                      <select
                        aria-label={`${row.studentName} kitapçık türü`}
                        value={row.bookletCode ?? activeCohortBooklets[0] ?? 'A'}
                        onChange={(e) =>
                          handleRowFieldChange(row.id, 'bookletCode', e.target.value as BookletCode)
                        }
                        className="rounded px-1.5 py-0.5 text-xs font-extrabold font-mono-num surface-alt border cursor-pointer"
                        style={{ borderColor: 'var(--border-subtle)' }}
                      >
                        {activeCohortBooklets.map((code) => (
                          <option key={code} value={code}>
                            {code}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="py-2 px-2 text-right">
                      <input
                        type="number"
                        min={0}
                        max={currentData.config.questionCount}
                        aria-label={`${row.studentName} doğru`}
                        value={row.correct}
                        onChange={(e) =>
                          handleRowFieldChange(row.id, 'correct', Number(e.target.value) || 0)
                        }
                        className="w-16 text-right font-mono-num font-bold text-emerald-600 dark:text-emerald-400 bg-transparent border rounded px-1.5 py-0.5"
                        style={{ borderColor: 'var(--border-subtle)' }}
                      />
                    </td>
                    <td className="py-2 px-2 text-right">
                      <input
                        type="number"
                        min={0}
                        max={currentData.config.questionCount}
                        aria-label={`${row.studentName} yanlış`}
                        value={row.wrong}
                        onChange={(e) =>
                          handleRowFieldChange(row.id, 'wrong', Number(e.target.value) || 0)
                        }
                        className="w-16 text-right font-mono-num font-bold text-rose-600 dark:text-rose-400 bg-transparent border rounded px-1.5 py-0.5"
                        style={{ borderColor: 'var(--border-subtle)' }}
                      />
                    </td>
                    <td className="py-2 px-2 text-right font-mono-num" style={{ color: 'var(--text-secondary)' }}>
                      {row.blank}
                    </td>
                    <td
                      className="py-2 px-2 text-right font-mono-num font-extrabold"
                      style={{ color: 'var(--accent-primary)' }}
                    >
                      {row.net.toFixed(2)}
                    </td>
                    <td className="py-2 px-2 text-right font-mono-num font-extrabold">
                      {row.score.toFixed(1)}
                    </td>
                    <td className="py-2 px-2.5 text-right">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          disabled={busyRowId === row.id}
                          data-testid={`cohort-row-pdf-${row.rank}`}
                          onClick={() => handleDownloadSingleParentPdf(row)}
                          className="btn-3d-secondary px-2 py-1 rounded text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                          title="Öğrenci velisine özel tek sayfa PDF indir"
                        >
                          {busyRowId === row.id ? (
                            <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />
                          ) : (
                            <FileDown className="w-3 h-3" aria-hidden="true" />
                          )}
                          <span>Veli PDF</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleCopyParentWhatsApp(row)}
                          className="btn-3d-secondary px-2 py-1 rounded text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                          title="Veli WhatsApp mesajını kopyala"
                        >
                          {copiedRowId === row.id ? (
                            <Check className="w-3 h-3 text-emerald-600" aria-hidden="true" />
                          ) : (
                            <Copy className="w-3 h-3" aria-hidden="true" />
                          )}
                        </button>
                        <a
                          href={waHref}
                          target="_blank"
                          rel="noopener noreferrer"
                          data-testid={`cohort-row-wa-${row.rank}`}
                          className="px-2 py-1 rounded text-[11px] font-bold inline-flex items-center gap-1 bg-emerald-600 hover:bg-emerald-700 text-white"
                          title="WhatsApp ile gönder"
                        >
                          <Send className="w-3 h-3" aria-hidden="true" />
                          <span>WA</span>
                        </a>
                        <button
                          type="button"
                          aria-label={`${row.studentName} satırını sil`}
                          onClick={() => handleDeleteRow(row.id)}
                          className="p-1 rounded text-rose-600 hover:bg-rose-500/10 cursor-pointer"
                        >
                          <Trash2 className="w-3 h-3" aria-hidden="true" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
