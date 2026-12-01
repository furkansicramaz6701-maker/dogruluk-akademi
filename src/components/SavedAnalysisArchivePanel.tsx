import { useMemo, useState } from 'react';
import {
  Archive,
  Clock,
  FileDown,
  FileText,
  History,
  Loader2,
  RotateCcw,
  Search,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { ArchivedPdfArtifact, PersistedExamRecord } from '../types/academy';
import {
  buildPersistedExamRecordRestoreHint,
  filterArchivedArtifacts,
  formatArchiveCategoryLabel,
  formatArchiveRelativeTimeTr,
  formatBytesTr,
} from '../utils/analysisArchive';

interface SavedAnalysisArchivePanelProps {
  institutionId: string;
  institutionName: string;
  archivedPdfs: ArchivedPdfArtifact[];
  examHistory: PersistedExamRecord[];
  activeStudentSummary?: {
    hasLiveAnalysis: boolean;
    studentName: string;
    studentNumber: string;
    examTitle: string;
    net: number;
    score: number;
  };
  compact?: boolean;
  onDownloadArchivedPdf: (item: ArchivedPdfArtifact) => Promise<void>;
  onRestoreArchivedAnalysis: (item: ArchivedPdfArtifact) => void;
  onRestoreExamRecord: (record: PersistedExamRecord) => void;
  onDeleteArchivedPdf: (id: string) => void;
  onDeleteExamRecord?: (id: string) => void;
  onOpenActiveKarne?: () => void;
}

type ArchiveTabFilter = 'all' | 'raporlar' | 'scanned' | 'listeler';

export function SavedAnalysisArchivePanel({
  institutionId,
  institutionName,
  archivedPdfs,
  examHistory,
  activeStudentSummary,
  compact = false,
  onDownloadArchivedPdf,
  onRestoreArchivedAnalysis,
  onRestoreExamRecord,
  onDeleteArchivedPdf,
  onDeleteExamRecord,
  onOpenActiveKarne,
}: SavedAnalysisArchivePanelProps) {
  const [filterTab, setFilterTab] = useState<ArchiveTabFilter>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [downloadError, setDownloadError] = useState<string | null>(null);
  const [expandedAll, setExpandedAll] = useState<boolean>(false);

  const instPdfs = useMemo(
    () =>
      archivedPdfs
        .filter((item) => item.institutionId === institutionId)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    [archivedPdfs, institutionId]
  );

  const instScans = useMemo(
    () =>
      examHistory
        .filter((rec) => rec.institutionId === institutionId)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    [examHistory, institutionId]
  );

  const filteredPdfs = useMemo(() => {
    if (filterTab === 'scanned') return [];
    const base = filterArchivedArtifacts(instPdfs, {
      institutionId,
      category: filterTab === 'raporlar' ? 'raporlar' : 'all',
      query: searchQuery,
    });
    if (filterTab === 'listeler') {
      return base.filter(
        (item) => item.category !== 'karne' && item.category !== 'veli-raporu'
      );
    }
    return base;
  }, [instPdfs, institutionId, filterTab, searchQuery]);

  const filteredScans = useMemo(() => {
    if (filterTab === 'raporlar' || filterTab === 'listeler') return [];
    const q = searchQuery.trim().toLocaleLowerCase('tr-TR');
    return instScans.filter((rec) => {
      if (!q) return true;
      const hay = `${rec.studentName} ${rec.studentNumber8} ${rec.classroom} ${rec.examTitle} ${rec.publisherName || ''}`.toLocaleLowerCase('tr-TR');
      return hay.includes(q);
    });
  }, [instScans, filterTab, searchQuery]);

  const totalCount = instPdfs.length + instScans.length;
  const visibleLimit = compact && !expandedAll ? 4 : 30;
  const shownPdfs = filteredPdfs.slice(0, visibleLimit);
  const remainingSlots = Math.max(0, visibleLimit - shownPdfs.length);
  const shownScans =
    filterTab === 'scanned'
      ? filteredScans.slice(0, visibleLimit)
      : filteredScans.slice(0, compact && !expandedAll ? Math.max(2, remainingSlots) : 20);

  const handleDownloadClick = async (item: ArchivedPdfArtifact) => {
    setDownloadingId(item.id);
    setDownloadError(null);
    try {
      await onDownloadArchivedPdf(item);
    } catch (err) {
      setDownloadError(
        err instanceof Error
          ? `PDF indirilemedi: ${err.message}`
          : 'Arşivlenmiş PDF indirilirken bir hata oluştu.'
      );
    } finally {
      setDownloadingId(null);
    }
  };

  return (
    <section
      data-testid="saved-analysis-archive-panel"
      aria-labelledby="saved-archive-title"
      className="surface-card rounded-xl p-4 sm:p-5 border space-y-4"
      style={{ borderColor: 'var(--border-subtle)' }}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-2.5 min-w-0">
          <Archive
            className="w-5 h-5 mt-0.5 shrink-0"
            style={{ color: 'var(--accent-primary)' }}
            aria-hidden="true"
          />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 id="saved-archive-title" className="text-base sm:text-lg font-extrabold leading-tight">
                Analiz Kasası (IndexedDB Kalıcı Sınav &amp; PDF Arşivi)
              </h2>
              <span
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-bold bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                data-testid="archive-protection-badge"
              >
                <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
                IndexedDB Kasa · {totalCount} Kayıt
              </span>
            </div>
            <p className="text-xs mt-1" style={{ color: 'var(--text-secondary)' }}>
              <strong>{institutionName}</strong> — Öğrencilerin tüm geçmiş deneme analizleri IndexedDB kasasında uzun süreli saklanır; tek tıkla tam karneye dönüştürebilir veya PDF’leri yeniden indirebilirsiniz.
            </p>
          </div>
        </div>

        {downloadError && (
          <div className="w-full rounded-lg px-3 py-2 text-xs font-semibold bg-rose-50 text-rose-800 border border-rose-200 flex items-center justify-between gap-2">
            <span>{downloadError}</span>
            <button
              type="button"
              onClick={() => setDownloadError(null)}
              className="underline cursor-pointer"
            >
              Kapat
            </button>
          </div>
        )}

        {activeStudentSummary?.hasLiveAnalysis && onOpenActiveKarne && (
          <button
            type="button"
            data-testid="archive-resume-active-btn"
            onClick={onOpenActiveKarne}
            className="btn-3d px-3 py-2 rounded-lg text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer shrink-0"
          >
            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
            <span>
              Aktif Analizi Aç ({activeStudentSummary.studentName || 'Öğrenci'} ·{' '}
              {activeStudentSummary.net.toFixed(2)} Net)
            </span>
          </button>
        )}
      </div>

      {/* Filter Tabs & Search */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Arşiv kategori filtresi">
          {[
            { id: 'all' as const, label: `Tümü (${totalCount})` },
            {
              id: 'raporlar' as const,
              label: `Karne & Veli PDF (${instPdfs.filter((p) => p.category === 'karne' || p.category === 'veli-raporu').length})`,
            },
            { id: 'scanned' as const, label: `Okutulan Analizler (${instScans.length})` },
            {
              id: 'listeler' as const,
              label: `Sıralama & Optik PDF (${instPdfs.filter((p) => p.category !== 'karne' && p.category !== 'veli-raporu').length})`,
            },
          ].map((tab) => {
            const active = filterTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                data-testid={`archive-filter-${tab.id}`}
                onClick={() => setFilterTab(tab.id)}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-bold cursor-pointer transition-colors ${
                  active ? 'btn-3d' : 'btn-3d-secondary'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        <div className="relative w-full sm:w-64">
          <Search
            className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
            style={{ color: 'var(--text-secondary)' }}
            aria-hidden="true"
          />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            data-testid="archive-search-input"
            placeholder="Öğrenci, sınav veya PDF ara..."
            className="w-full pl-8 pr-3 py-1.5 rounded-lg text-xs surface-alt border"
            style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
          />
        </div>
      </div>

      {shownPdfs.length === 0 && shownScans.length === 0 ? (
        <div
          data-testid="archive-empty-state"
          className="surface-alt rounded-xl p-4 text-center space-y-1 border"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <div className="text-xs font-extrabold">
            {totalCount === 0
              ? 'Henüz Arşivlenmiş PDF veya Okutulmuş Analiz Yok'
              : 'Arama / Filtre Kriterine Uygun Kayıt Bulunamadı'}
          </div>
          <p className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
            Optik Okuma (OMR) yaptığınızda veya herhangi bir Karne / Liste PDF’i indirdiğinizde burada otomatik olarak zaman damgasıyla saklanır.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {/* Downloaded PDF Vault Items */}
          {shownPdfs.length > 0 && (
            <div className="space-y-2">
              <div className="text-[11px] font-extrabold uppercase tracking-wider flex items-center gap-1.5" style={{ color: 'var(--text-secondary)' }}>
                <FileText className="w-3.5 h-3.5" aria-hidden="true" />
                <span>İndirilen PDF Kasası ({filteredPdfs.length})</span>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5" data-testid="archive-pdf-list">
                {shownPdfs.map((item) => {
                  const canRestoreAnalysis = Boolean(item.studentAnswersRaw?.trim());
                  const clockStr = new Date(item.createdAt).toLocaleTimeString('tr-TR', {
                    hour: '2-digit',
                    minute: '2-digit',
                  });
                  return (
                    <article
                      key={item.id}
                      data-testid={`archive-pdf-card-${item.id}`}
                      className="surface-alt rounded-xl p-3 border flex flex-col justify-between gap-2.5"
                      style={{ borderColor: 'var(--border-subtle)' }}
                    >
                      <div className="space-y-1 min-w-0">
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <span className="px-2 py-0.5 rounded-md text-[10px] font-extrabold bg-blue-500/15 text-blue-700 dark:text-blue-300">
                            {formatArchiveCategoryLabel(item.category)}
                          </span>
                          <span className="text-[10px] font-mono-num inline-flex items-center gap-1" style={{ color: 'var(--text-secondary)' }}>
                            <Clock className="w-3 h-3" aria-hidden="true" />
                            {formatArchiveRelativeTimeTr(item.createdAt)} · {clockStr} · {formatBytesTr(item.byteSize)}
                          </span>
                        </div>
                        <div className="text-xs font-extrabold truncate" title={item.title}>
                          {item.title}
                        </div>
                        <div className="text-[11px] font-mono-num truncate" style={{ color: 'var(--text-secondary)' }} title={item.fileName}>
                          {item.fileName}
                        </div>
                        {typeof item.totalNet === 'number' && (
                          <div className="text-[11px] font-mono-num font-semibold" style={{ color: 'var(--accent-primary)' }}>
                            Net: {item.totalNet.toFixed(2)}
                            {typeof item.estimatedScore === 'number' && typeof item.maxScore === 'number'
                              ? ` · Puan: ${item.estimatedScore.toFixed(1)} / ${item.maxScore}`
                              : ''}
                            {item.bookletCode ? ` · ${item.bookletCode} Kitapçığı` : ''}
                          </div>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-1.5 pt-1 border-t" style={{ borderColor: 'var(--border-subtle)' }}>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            disabled={downloadingId === item.id}
                            data-testid={`archive-download-pdf-${item.id}`}
                            onClick={() => void handleDownloadClick(item)}
                            className="btn-3d px-2.5 py-1.5 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-60"
                          >
                            {downloadingId === item.id ? (
                              <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />
                            ) : (
                              <FileDown className="w-3 h-3" aria-hidden="true" />
                            )}
                            <span>PDF İndir / Aç</span>
                          </button>
                          {canRestoreAnalysis && (
                            <button
                              type="button"
                              data-testid={`archive-restore-pdf-${item.id}`}
                              onClick={() => onRestoreArchivedAnalysis(item)}
                              className="btn-3d-secondary px-2.5 py-1.5 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                            >
                              <RotateCcw className="w-3 h-3" aria-hidden="true" />
                              <span>Analizi Aç</span>
                            </button>
                          )}
                        </div>

                        <button
                          type="button"
                          aria-label={`${item.title} kaydını sil`}
                          data-testid={`archive-delete-pdf-${item.id}`}
                          onClick={() => onDeleteArchivedPdf(item.id)}
                          className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-500/10 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>
            </div>
          )}

          {/* Scanned Optical Exam Records */}
          {shownScans.length > 0 && (
            <div className="space-y-2">
              <div className="text-[11px] font-extrabold uppercase tracking-wider flex items-center gap-1.5" style={{ color: 'var(--text-secondary)' }}>
                <History className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Okutulan Optik Analiz Geçmişi ({filteredScans.length})</span>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5" data-testid="archive-scan-list">
                {shownScans.map((rec) => {
                  const hasRaw = buildPersistedExamRecordRestoreHint(rec);
                  return (
                    <article
                      key={rec.id}
                      data-testid={`archive-scan-card-${rec.id}`}
                      className="surface-alt rounded-xl p-3 border flex items-center justify-between gap-2.5"
                      style={{ borderColor: 'var(--border-subtle)' }}
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="text-xs font-extrabold truncate">{rec.studentName}</span>
                          {rec.classroom && (
                            <span className="px-1.5 py-0.5 rounded text-[10px] font-bold surface-card">
                              {rec.classroom}
                            </span>
                          )}
                          <span className="text-[10px] font-mono-num" style={{ color: 'var(--text-secondary)' }}>
                            {formatArchiveRelativeTimeTr(rec.createdAt)}
                          </span>
                        </div>
                        <div className="text-[11px] truncate" style={{ color: 'var(--text-secondary)' }}>
                          {rec.examTitle} · {rec.bookletCode || 'A'} Kitapçığı
                        </div>
                        <div className="text-[11px] font-mono-num font-bold" style={{ color: 'var(--accent-primary)' }}>
                          {rec.totalCorrect}D / {rec.totalWrong}Y · {rec.totalNet.toFixed(2)} Net · {rec.estimatedScore.toFixed(1)} Puan
                        </div>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          data-testid={`archive-restore-scan-${rec.id}`}
                          onClick={() => onRestoreExamRecord(rec)}
                          className="btn-3d px-2.5 py-1.5 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                          title={hasRaw ? 'Tam optik detayıyla karneye dönüştür' : 'Kayıtlı sınav verisinden karneye dönüştür'}
                        >
                          <RotateCcw className="w-3 h-3" aria-hidden="true" />
                          <span>Karneye Dönüştür</span>
                        </button>
                        {onDeleteExamRecord && (
                          <button
                            type="button"
                            aria-label={`${rec.studentName} analizini sil`}
                            onClick={() => onDeleteExamRecord(rec.id)}
                            className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-500/10 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
            </div>
          )}

          {compact &&
            (filteredPdfs.length > visibleLimit || filteredScans.length > visibleLimit) && (
              <div className="text-center">
                <button
                  type="button"
                  onClick={() => setExpandedAll((v) => !v)}
                  className="btn-3d-secondary px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer"
                >
                  {expandedAll
                    ? 'Daha Az Göster'
                    : `Tüm Kayıtlı Analiz & PDF’leri Göster (${totalCount})`}
                </button>
              </div>
            )}
        </div>
      )}
    </section>
  );
}
