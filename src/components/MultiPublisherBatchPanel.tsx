import { useMemo, useState } from 'react';
import {
  Archive,
  BookOpen,
  Check,
  CheckCircle2,
  FileDown,
  Layers,
  Loader2,
  Plus,
  Sparkles,
} from 'lucide-react';
import { getGradeProfile } from '../data/curriculum';
import {
  BookletCode,
  CoverConfig,
  DynamicCurriculumOverride,
  ExamQuestion,
  ExternalPublisherExamPreset,
  GradeProfile,
} from '../types/academy';
import { triggerDownload } from '../utils/downloadHelpers';
import {
  BatchBookletVariantScope,
  buildAvailableMultiSources,
  buildConsolidatedMultiPublisherBatch,
  MultiExamSourceOption,
  MultiSourceMergeOrder,
  resolveBatchBookletCodes,
  toggleMultiSourceId,
} from '../utils/multiPublisherBatch';
import { generateConsolidatedBatchBooklets } from '../utils/pdfAndZip';
import { NumericStepperInput } from './NumericStepperInput';

interface MultiPublisherBatchPanelProps {
  gradeProfile: GradeProfile;
  cover: CoverConfig;
  publisherPresets: ExternalPublisherExamPreset[];
  mebOverride: DynamicCurriculumOverride | null;
  customBank: ExamQuestion[];
  bookletOrderSeed?: number;
  exportBusy?: boolean;
  onAddCustomPublisherPreset?: (preset: ExternalPublisherExamPreset) => void;
  onApplyConsolidatedExam: (params: {
    questions: ExamQuestion[];
    consolidatedTitle: string;
    consolidatedSubtitle: string;
    consolidatedReminders: string[];
    sourceCount: number;
    sourceLabels: string[];
  }) => void;
  onNotice?: (msg: string) => void;
  onError?: (msg: string) => void;
}

export function MultiPublisherBatchPanel({
  gradeProfile,
  cover,
  publisherPresets,
  mebOverride,
  customBank,
  bookletOrderSeed = 0,
  exportBusy = false,
  onAddCustomPublisherPreset,
  onApplyConsolidatedExam,
  onNotice,
  onError,
}: MultiPublisherBatchPanelProps) {
  const [localCustomPresets, setLocalCustomPresets] = useState<ExternalPublisherExamPreset[]>([]);
  const combinedPresets = useMemo(() => {
    const byId = new Map<string, ExternalPublisherExamPreset>();
    for (const p of publisherPresets) byId.set(p.id, p);
    for (const lp of localCustomPresets) {
      if (!byId.has(lp.id)) byId.set(lp.id, lp);
    }
    return Array.from(byId.values());
  }, [publisherPresets, localCustomPresets]);

  const availableSources = useMemo(
    () =>
      buildAvailableMultiSources({
        publisherPresets: combinedPresets,
        gradeProfile,
        mebOverride,
        customBankCount: customBank.length,
      }),
    [combinedPresets, gradeProfile, mebOverride, customBank.length]
  );

  const [selectedIds, setSelectedIds] = useState<string[]>(() =>
    availableSources.slice(0, 2).map((s) => s.id)
  );
  const [quotasById, setQuotasById] = useState<Record<string, number>>(() => {
    const initial: Record<string, number> = {};
    for (const src of availableSources) {
      initial[src.id] = src.defaultQuestionCount;
    }
    return initial;
  });

  const [batchModeEnabled, setBatchModeEnabled] = useState<boolean>(true);
  const [mergeOrder, setMergeOrder] = useState<MultiSourceMergeOrder>('by-source');
  const [batchVariantScope, setBatchVariantScope] = useState<BatchBookletVariantScope>('ABCD');
  const [difficultyMix, setDifficultyMix] = useState<'dengeli' | 'kolay' | 'zor'>('dengeli');
  const [seriesCounter, setSeriesCounter] = useState<number>(1);
  const [batchBusy, setBatchBusy] = useState<boolean>(false);
  const [batchProgress, setBatchProgress] = useState<string | null>(null);

  // Inline custom publisher adder
  const [showAddCustom, setShowAddCustom] = useState<boolean>(false);
  const [customPubName, setCustomPubName] = useState<string>('');
  const [customExamTitle, setCustomExamTitle] = useState<string>('');
  const [customQCount, setCustomQCount] = useState<number>(20);

  const selectedSources = useMemo(
    () => availableSources.filter((src) => selectedIds.includes(src.id)),
    [availableSources, selectedIds]
  );

  const totalSelectedQuestions = useMemo(
    () =>
      selectedSources.reduce(
        (sum, src) => sum + (quotasById[src.id] ?? src.defaultQuestionCount),
        0
      ),
    [selectedSources, quotasById]
  );

  const publisherOptions = useMemo(
    () => availableSources.filter((s) => s.kind === 'publisher-preset'),
    [availableSources]
  );
  const examSourceOptions = useMemo(
    () => availableSources.filter((s) => s.kind === 'exam-source'),
    [availableSources]
  );

  const handleToggleSource = (src: MultiExamSourceOption) => {
    setSelectedIds((prev) => toggleMultiSourceId(prev, src.id));
    setQuotasById((prev) =>
      prev[src.id] !== undefined ? prev : { ...prev, [src.id]: src.defaultQuestionCount }
    );
  };

  const handleSelectAllPublishers = () => {
    const pubIds = publisherOptions.map((p) => p.id);
    setSelectedIds((prev) => Array.from(new Set([...prev, ...pubIds])));
  };

  const handleSelectAllSources = () => {
    setSelectedIds(availableSources.map((s) => s.id));
  };

  const handleClearSelections = () => {
    setSelectedIds([]);
  };

  const handleAddInlinePublisher = () => {
    const cleanPub = customPubName.trim();
    if (!cleanPub) return;
    const created: ExternalPublisherExamPreset = {
      id: `pub-custom-${Date.now()}`,
      publisherName: cleanPub,
      examTitle: customExamTitle.trim() || `${cleanPub} ${gradeProfile.shortLabel} Denemesi`,
      examDate: new Date().toLocaleDateString('tr-TR'),
      gradeId: gradeProfile.id,
      optionCount: gradeProfile.optionCount,
      questionCount: customQCount,
      bookletMode: 'ABCD',
      answerKeys: { A: '', B: '', C: '', D: '' },
      updatedAt: new Date().toISOString().slice(0, 10),
      isBuiltIn: false,
    };
    if (onAddCustomPublisherPreset) {
      onAddCustomPublisherPreset(created);
    } else {
      setLocalCustomPresets((prev) => [created, ...prev]);
    }
    setSelectedIds((prev) => Array.from(new Set([...prev, created.id])));
    setQuotasById((prev) => ({ ...prev, [created.id]: customQCount }));
    setCustomPubName('');
    setCustomExamTitle('');
    setShowAddCustom(false);
    onNotice?.(`${cleanPub} çoklu yayın listesine eklendi ve seçildi.`);
  };

  const buildCurrentBatch = () => {
    const nextSeed = seriesCounter + 1;
    setSeriesCounter(nextSeed);
    return buildConsolidatedMultiPublisherBatch({
      selectedSources,
      quotasById,
      targetGradeProfile: gradeProfile,
      difficultyMix,
      mergeOrder,
      mebOverride,
      customBank,
      seriesSeed: nextSeed,
    });
  };

  const handleApplyConsolidatedOnly = () => {
    if (selectedSources.length === 0) {
      onError?.('Lütfen birleştirmek için en az 1 yayın veya sınav kaynağı seçin.');
      return;
    }
    const batch = buildCurrentBatch();
    onApplyConsolidatedExam({
      questions: batch.questions,
      consolidatedTitle: batch.consolidatedTitle,
      consolidatedSubtitle: batch.consolidatedSubtitle,
      consolidatedReminders: batch.consolidatedReminders,
      sourceCount: selectedSources.length,
      sourceLabels: selectedSources.map((s) => s.label),
    });
  };

  const handleRunBatchPdfExport = async (forcedScope?: BatchBookletVariantScope) => {
    if (selectedSources.length === 0) {
      onError?.('Toplu PDF üretimi için en az 1 yayın veya sınav kaynağı seçmelisiniz.');
      return;
    }
    const scopeToUse = forcedScope ?? (batchModeEnabled ? batchVariantScope : 'single');
    const bookletCodes: BookletCode[] = resolveBatchBookletCodes(scopeToUse, cover.bookletCode);

    setBatchBusy(true);
    setBatchProgress(`1/${bookletCodes.length} hazırlanıyor...`);
    try {
      const batch = buildCurrentBatch();
      onApplyConsolidatedExam({
        questions: batch.questions,
        consolidatedTitle: batch.consolidatedTitle,
        consolidatedSubtitle: batch.consolidatedSubtitle,
        consolidatedReminders: batch.consolidatedReminders,
        sourceCount: selectedSources.length,
        sourceLabels: selectedSources.map((s) => s.label),
      });

      const consolidatedCover: CoverConfig = {
        ...cover,
        examTitle: batch.consolidatedTitle,
        subtitle: batch.consolidatedSubtitle,
        gradeLabel: gradeProfile.shortLabel,
        questionCount: batch.totalQuestions,
        reminders:
          batch.consolidatedReminders.length > 0
            ? batch.consolidatedReminders
            : cover.reminders,
      };

      const exported = await generateConsolidatedBatchBooklets({
        cover: consolidatedCover,
        baseQuestions: batch.questions,
        bookletCodes,
        breakdowns: batch.sourceBreakdowns,
        consolidatedTitle: batch.consolidatedTitle,
        orderSeed: bookletOrderSeed,
        onProgress: ({ current, total, code }) => {
          setBatchProgress(`${code} Kitapçığı üretiliyor (${current}/${total})...`);
        },
      });

      if (exported.mode === 'single-pdf') {
        const blob = new Blob([new Uint8Array(exported.pdfBytes)], {
          type: 'application/pdf',
        });
        triggerDownload(blob, exported.filename);
        onNotice?.(
          `${selectedSources.length} kaynaktan (${batch.totalQuestions} soru) oluşan birleşik ${bookletCodes[0]} kitapçık PDF’i indirildi.`
        );
      } else {
        triggerDownload(exported.zipBlob, exported.filename);
        onNotice?.(
          `Toplu işlem tamamlandı: ${selectedSources.length} kaynaktan (${batch.totalQuestions} soru) ${exported.totalGenerated} adet birleşik PDF kitapçık (${bookletCodes.join(', ')}) + kaynak dağılım CSV’si indirildi.`
        );
      }
    } catch (err) {
      console.error('Toplu birleşik PDF hatası:', err);
      onError?.('Birleşik yayın kitapçıkları hazırlanırken bir hata oluştu.');
    } finally {
      setBatchBusy(false);
      setBatchProgress(null);
    }
  };

  return (
    <section
      id="multi-publisher-batch-section"
      data-testid="multi-publisher-batch-panel"
      aria-labelledby="multi-publisher-batch-title"
      className="surface-card rounded-xl p-5 space-y-4 border"
      style={{ borderColor: 'var(--border-subtle)' }}
    >
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-2.5">
          <Layers className="w-5 h-5 mt-0.5 shrink-0" style={{ color: 'var(--accent-primary)' }} aria-hidden="true" />
          <div>
            <h3 id="multi-publisher-batch-title" className="text-base font-extrabold">
              Çoklu Yayın &amp; Sınav Kaynağı Birleştirici (Toplu Kitapçık Modu)
            </h3>
            <p className="text-xs mt-0.5" style={{ color: 'var(--text-secondary)' }}>
              Birden fazla harici yayını (Özdebir, Hız, Palme, Mozaik vb.) ve kurum/MEB sınav kaynaklarını aynı anda seçip tüm kaynaklardan sorular içeren birleşik PDF kitapçıkları toplu olarak üretin.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            data-testid="batch-processing-mode-toggle"
            aria-pressed={batchModeEnabled}
            onClick={() => setBatchModeEnabled((v) => !v)}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer ${
              batchModeEnabled ? 'btn-3d' : 'btn-3d-secondary'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Toplu İşlem Modu: {batchModeEnabled ? 'Açık' : 'Kapalı'}</span>
          </button>

          <button
            type="button"
            data-testid="multi-source-toggle-add-publisher-btn"
            onClick={() => setShowAddCustom((v) => !v)}
            className="btn-3d-secondary px-3 py-1.5 rounded-lg text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{showAddCustom ? 'Kapat' : 'Özel Yayın Ekle'}</span>
          </button>
        </div>
      </div>

      {/* Inline Custom Publisher Form */}
      {showAddCustom && (
        <div
          data-testid="multi-source-custom-publisher-form"
          className="surface-alt rounded-xl p-3.5 border grid grid-cols-1 sm:grid-cols-12 gap-3 items-end"
          style={{ borderColor: 'var(--accent-primary)' }}
        >
          <label className="sm:col-span-4 block text-xs font-semibold">
            <span style={{ color: 'var(--text-secondary)' }}>Yayın Adı</span>
            <input
              type="text"
              data-testid="custom-publisher-name-input"
              value={customPubName}
              onChange={(e) => setCustomPubName(e.target.value)}
              placeholder="Örn: Töder / Ankara Yayıncılık"
              className="mt-1 w-full rounded-lg px-3 py-2 text-xs surface-card border font-semibold"
              style={{ borderColor: 'var(--border-subtle)' }}
            />
          </label>
          <label className="sm:col-span-4 block text-xs font-semibold">
            <span style={{ color: 'var(--text-secondary)' }}>Deneme Adı</span>
            <input
              type="text"
              data-testid="custom-publisher-title-input"
              value={customExamTitle}
              onChange={(e) => setCustomExamTitle(e.target.value)}
              placeholder="Örn: 5. Sınıf Kış Tarama Denemesi"
              className="mt-1 w-full rounded-lg px-3 py-2 text-xs surface-card border font-semibold"
              style={{ borderColor: 'var(--border-subtle)' }}
            />
          </label>
          <div className="sm:col-span-2 block text-xs font-semibold">
            <span style={{ color: 'var(--text-secondary)' }}>Soru Adedi</span>
            <div className="mt-1">
              <NumericStepperInput
                ariaLabel="Özel yayın soru adedi"
                inputTestId="custom-publisher-count-input"
                value={customQCount}
                min={1}
                max={120}
                compact
                surfaceClass="surface-card"
                onChange={(val) => setCustomQCount(val)}
              />
            </div>
          </div>
          <div className="sm:col-span-2">
            <button
              type="button"
              data-testid="custom-publisher-add-confirm-btn"
              onClick={handleAddInlinePublisher}
              disabled={!customPubName.trim()}
              className="btn-3d w-full py-2 px-3 rounded-lg text-xs font-bold cursor-pointer disabled:opacity-50"
            >
              Listeye Ekle
            </button>
          </div>
        </div>
      )}

      {/* Quick Multi-Select Controls */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            data-testid="multi-select-all-publishers-btn"
            onClick={handleSelectAllPublishers}
            className="btn-3d-secondary px-2.5 py-1.5 rounded-lg text-[11px] font-bold cursor-pointer"
          >
            Tüm Harici Yayınları Seç ({publisherOptions.length})
          </button>
          <button
            type="button"
            data-testid="multi-select-all-sources-btn"
            onClick={handleSelectAllSources}
            className="btn-3d-secondary px-2.5 py-1.5 rounded-lg text-[11px] font-bold cursor-pointer"
          >
            Tüm Kaynakları Seç ({availableSources.length})
          </button>
          <button
            type="button"
            data-testid="multi-clear-selection-btn"
            onClick={handleClearSelections}
            className="btn-3d-secondary px-2.5 py-1.5 rounded-lg text-[11px] font-bold cursor-pointer"
          >
            Seçimi Temizle
          </button>
        </div>

        <div
          data-testid="multi-selection-summary-badge"
          className="font-mono-num font-bold"
          style={{ color: 'var(--accent-primary)' }}
        >
          {selectedSources.length} Kaynak Seçili · Toplam {totalSelectedQuestions} Soru ({gradeProfile.shortLabel} · {gradeProfile.optionCount} Şık)
        </div>
      </div>

      {/* Group 1: External Publishers Multi-Select Grid */}
      <div className="space-y-2">
        <div className="text-xs font-extrabold flex items-center gap-1.5" style={{ color: 'var(--text-secondary)' }}>
          <BookOpen className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Harici Yayın Denemeleri (Birden Fazla Yayın Seçebilirsiniz)</span>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-2.5">
          {publisherOptions.map((src) => {
            const isSelected = selectedIds.includes(src.id);
            const quota = quotasById[src.id] ?? src.defaultQuestionCount;
            return (
              <div
                key={src.id}
                data-testid={`multi-source-card-${src.id}`}
                className="surface-alt rounded-xl p-3 border flex flex-col justify-between gap-2.5 transition-colors"
                style={{
                  borderColor: isSelected ? 'var(--accent-primary)' : 'var(--border-subtle)',
                }}
              >
                <label className="flex items-start gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    data-testid={`multi-source-checkbox-${src.id}`}
                    checked={isSelected}
                    onChange={() => handleToggleSource(src)}
                    className="mt-0.5 rounded accent-blue-600 shrink-0"
                  />
                  <div className="min-w-0">
                    <div className="text-xs font-extrabold truncate">{src.label}</div>
                    <div className="text-[11px] truncate" style={{ color: 'var(--text-secondary)' }}>
                      {src.examTitle}
                    </div>
                    <div className="text-[10px] font-mono-num mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                      {getGradeProfile(src.gradeId).shortLabel} · {src.optionCount} Şık
                    </div>
                  </div>
                </label>

                {isSelected && (
                  <div className="pt-2 border-t flex items-center justify-between gap-2" style={{ borderColor: 'var(--border-subtle)' }}>
                    <span className="text-[11px] font-bold" style={{ color: 'var(--text-secondary)' }}>
                      Alınacak Soru:
                    </span>
                    <div className="w-28">
                      <NumericStepperInput
                        ariaLabel={`${src.label} soru adedi`}
                        inputTestId={`multi-source-count-${src.id}`}
                        value={quota}
                        min={1}
                        max={120}
                        compact
                        surfaceClass="surface-card"
                        onChange={(val) =>
                          setQuotasById((prev) => ({ ...prev, [src.id]: val }))
                        }
                      />
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Group 2: Exam Sources Multi-Select Grid */}
      <div className="space-y-2">
        <div className="text-xs font-extrabold flex items-center gap-1.5" style={{ color: 'var(--text-secondary)' }}>
          <Layers className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Kurum &amp; Ek Sınav Kaynakları (Yayınlarla Birleştirilebilir)</span>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-2.5">
          {examSourceOptions.map((src) => {
            const isSelected = selectedIds.includes(src.id);
            const quota = quotasById[src.id] ?? src.defaultQuestionCount;
            return (
              <div
                key={src.id}
                data-testid={`multi-source-card-${src.id}`}
                className="surface-alt rounded-xl p-3 border flex flex-col justify-between gap-2.5 transition-colors"
                style={{
                  borderColor: isSelected ? 'var(--accent-primary)' : 'var(--border-subtle)',
                }}
              >
                <label className="flex items-start gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    data-testid={`multi-source-checkbox-${src.id}`}
                    checked={isSelected}
                    onChange={() => handleToggleSource(src)}
                    className="mt-0.5 rounded accent-blue-600 shrink-0"
                  />
                  <div className="min-w-0">
                    <div className="text-xs font-extrabold truncate">{src.label}</div>
                    <div className="text-[11px] truncate" style={{ color: 'var(--text-secondary)' }}>
                      {src.examTitle}
                    </div>
                  </div>
                </label>

                {isSelected && (
                  <div className="pt-2 border-t flex items-center justify-between gap-2" style={{ borderColor: 'var(--border-subtle)' }}>
                    <span className="text-[11px] font-bold" style={{ color: 'var(--text-secondary)' }}>
                      Alınacak Soru:
                    </span>
                    <div className="w-28">
                      <NumericStepperInput
                        ariaLabel={`${src.label} soru adedi`}
                        inputTestId={`multi-source-count-${src.id}`}
                        value={quota}
                        min={1}
                        max={120}
                        compact
                        surfaceClass="surface-card"
                        onChange={(val) =>
                          setQuotasById((prev) => ({ ...prev, [src.id]: val }))
                        }
                      />
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Batch Processing Configuration & Actions */}
      <div
        className="surface-alt rounded-xl p-4 border space-y-3"
        style={{ borderColor: batchModeEnabled ? 'var(--accent-primary)' : 'var(--border-subtle)' }}
        data-testid="batch-processing-controls"
      >
        {batchModeEnabled && (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <label className="block text-xs font-semibold min-w-0">
              <span style={{ color: 'var(--text-secondary)' }}>Birleştirme Düzeni</span>
              <select
                data-testid="multi-merge-order-select"
                value={mergeOrder}
                onChange={(e) => setMergeOrder(e.target.value as MultiSourceMergeOrder)}
                className="mt-1 w-full max-w-full rounded-lg px-2.5 py-2 text-xs surface-card border font-bold"
                style={{ borderColor: 'var(--border-subtle)' }}
              >
                <option value="by-source">Kaynak / Yayın Sıralı (Bölümlü)</option>
                <option value="by-subject">Ders Bazlı Karma (Türkçe, Mat...)</option>
              </select>
            </label>

            <label className="block text-xs font-semibold min-w-0">
              <span style={{ color: 'var(--text-secondary)' }}>Toplu PDF Kitapçık Paketi</span>
              <select
                data-testid="batch-booklet-scope-select"
                value={batchVariantScope}
                onChange={(e) =>
                  setBatchVariantScope(e.target.value as BatchBookletVariantScope)
                }
                className="mt-1 w-full max-w-full rounded-lg px-2.5 py-2 text-xs surface-card border font-bold"
                style={{ borderColor: 'var(--border-subtle)' }}
              >
                <option value="single">Tek Birleşik Kitapçık ({cover.bookletCode}) — PDF</option>
                <option value="AB">A &amp; B Birleşik Kitapçıklar (2 PDF + CSV)</option>
                <option value="ABCD">A, B, C &amp; D Birleşik Kitapçıklar (4 PDF + CSV)</option>
              </select>
            </label>

            <label className="block text-xs font-semibold min-w-0">
              <span style={{ color: 'var(--text-secondary)' }}>Zorluk Dağılımı</span>
              <select
                data-testid="multi-difficulty-select"
                value={difficultyMix}
                onChange={(e) =>
                  setDifficultyMix(e.target.value as 'dengeli' | 'kolay' | 'zor')
                }
                className="mt-1 w-full max-w-full rounded-lg px-2.5 py-2 text-xs surface-card border font-bold"
                style={{ borderColor: 'var(--border-subtle)' }}
              >
                <option value="dengeli">Dengeli (%35K · %45O · %20Z)</option>
                <option value="kolay">Pekiştirme (%55K · %35O · %10Z)</option>
                <option value="zor">Derece &amp; Seçici (%20K · %40O · %40Z)</option>
              </select>
            </label>
          </div>
        )}

        {/* Selected sources range preview */}
        {selectedSources.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 text-[11px]" style={{ color: 'var(--text-secondary)' }}>
            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--chart-3)' }} aria-hidden="true" />
            <span className="font-bold" style={{ color: 'var(--text-primary)' }}>Birleşik Dağılım:</span>
            {(() => {
              let cursor = 1;
              return selectedSources.map((src) => {
                const count = quotasById[src.id] ?? src.defaultQuestionCount;
                const start = cursor;
                const end = cursor + count - 1;
                cursor += count;
                return (
                  <span
                    key={src.id}
                    className="surface-card rounded px-2 py-0.5 border font-mono-num font-semibold"
                    style={{ borderColor: 'var(--border-subtle)' }}
                  >
                    {mergeOrder === 'by-source' ? `S${start}–${end}: ` : ''}
                    {src.label} ({count})
                  </span>
                );
              });
            })()}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2.5 pt-1">
          <div className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
            {batchProgress
              ? batchProgress
              : 'Seçilen tüm yayın ve sınav kaynaklarından oluşan sorular aktif kitapçığa aktarılır ve PDF olarak hazırlanır.'}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              data-testid="apply-consolidated-sources-btn"
              disabled={selectedSources.length === 0 || batchBusy || exportBusy}
              onClick={handleApplyConsolidatedOnly}
              className="btn-3d-secondary px-4 py-2.5 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <Check className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Soruları Birleştir &amp; Uygula ({totalSelectedQuestions} Soru)</span>
            </button>

            <button
              type="button"
              data-testid="batch-generate-consolidated-pdfs-btn"
              disabled={selectedSources.length === 0 || batchBusy || exportBusy}
              onClick={() => handleRunBatchPdfExport()}
              className="btn-3d px-4 py-2.5 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              {batchBusy ? (
                <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
              ) : batchModeEnabled && batchVariantScope !== 'single' ? (
                <Archive className="w-4 h-4" aria-hidden="true" />
              ) : (
                <FileDown className="w-4 h-4" aria-hidden="true" />
              )}
              <span>
                {batchBusy
                  ? batchProgress || 'Üretiliyor...'
                  : batchModeEnabled && batchVariantScope !== 'single'
                    ? `Toplu İşlem: ${batchVariantScope === 'AB' ? 'A-B' : 'A-B-C-D'} Birleşik Kitapçıkları Üret`
                    : `Birleşik PDF Kitapçık İndir (${cover.bookletCode})`}
              </span>
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
