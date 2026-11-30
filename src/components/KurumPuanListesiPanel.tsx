import { useMemo, useState } from 'react';
import {
  Archive,
  Award,
  ChevronDown,
  ChevronUp,
  FileDown,
  Loader2,
  Search,
  Table2,
  Trophy,
  Users,
} from 'lucide-react';
import {
  CoverConfig,
  GradeProfile,
  PersistedExamRecord,
} from '../types/academy';
import { triggerDownload, uint8ArrayToPdfBlob } from '../utils/downloadHelpers';
import { InstitutionScoreAnalyticsSummary } from '../utils/institutionScoreAnalytics';
import { generateKurumPuanListesiPdf } from '../utils/pdfAndZip';

interface KurumPuanListesiPanelProps {
  summary: InstitutionScoreAnalyticsSummary;
  academyName: string;
  institutionCode8: string;
  gradeProfile: GradeProfile;
  cover: CoverConfig;
  examTitle: string;
  publisherName?: string;
  bulkZipBusy?: boolean;
  onDownloadBulkZip?: () => Promise<void>;
  onRestoreExamRecord?: (record: PersistedExamRecord) => void;
}

export function KurumPuanListesiPanel({
  summary,
  academyName,
  institutionCode8,
  gradeProfile,
  cover,
  examTitle,
  publisherName,
  bulkZipBusy = false,
  onDownloadBulkZip,
  onRestoreExamRecord,
}: KurumPuanListesiPanelProps) {
  const [selectedClassroom, setSelectedClassroom] = useState<string>('Tümü');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [showFullRoster, setShowFullRoster] = useState<boolean>(true);
  const [showClassMatrix, setShowClassMatrix] = useState<boolean>(true);
  const [pdfExporting, setPdfExporting] = useState<boolean>(false);
  const [notice, setNotice] = useState<string | null>(null);

  const visibleClassrooms = useMemo(() => {
    if (selectedClassroom === 'Tümü') return summary.classrooms;
    return summary.classrooms.filter((c) => c.classroom === selectedClassroom);
  }, [summary.classrooms, selectedClassroom]);

  const filteredRoster = useMemo(() => {
    const q = searchQuery.trim().toLocaleLowerCase('tr-TR');
    return summary.roster.filter((stu) => {
      if (selectedClassroom !== 'Tümü' && stu.classroom !== selectedClassroom) {
        return false;
      }
      if (!q) return true;
      return (
        stu.studentName.toLocaleLowerCase('tr-TR').includes(q) ||
        stu.studentNumber8.toLocaleLowerCase('tr-TR').includes(q) ||
        stu.classroom.toLocaleLowerCase('tr-TR').includes(q)
      );
    });
  }, [summary.roster, selectedClassroom, searchQuery]);

  const activeSubjectCols = useMemo(
    () => summary.subjectColumns.slice(0, 7),
    [summary.subjectColumns]
  );

  const handleExportPdf = async () => {
    setPdfExporting(true);
    setNotice(null);
    try {
      const pdfBytes = await generateKurumPuanListesiPdf({
        summary,
        academyName,
        institutionCode8,
        gradeProfile,
        cover,
        examTitle,
        publisherName,
      });
      const dateSlug = (cover.examDate || new Date().toLocaleDateString('tr-TR')).replace(
        /[^\d.-]+/g,
        '-'
      );
      const filename = `Kurum-Puan-Listesi-${dateSlug}.pdf`;
      triggerDownload(uint8ArrayToPdfBlob(pdfBytes), filename);
      setNotice(
        `${filename} indirildi (${summary.totalClassrooms} sınıf ortalaması, sınıf ilk 3 dereceleri ve ${summary.totalStudents} öğrencinin ders ders D/Y/N puan sıralaması).`
      );
    } catch (err) {
      setNotice(
        err instanceof Error
          ? `Kurum Puan Listesi PDF oluşturulamadı: ${err.message}`
          : 'Kurum Puan Listesi PDF oluşturulamadı.'
      );
    } finally {
      setPdfExporting(false);
    }
  };

  return (
    <section
      data-testid="kurum-puan-listesi-panel"
      aria-labelledby="kurum-puan-listesi-title"
      className="surface-card rounded-xl p-5 border space-y-5"
      style={{ borderColor: 'var(--border-subtle)' }}
    >
      {/* Header + Actions */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <Trophy
              className="w-4 h-4 shrink-0 text-amber-500"
              aria-hidden="true"
            />
            <h3 id="kurum-puan-listesi-title" className="text-base font-extrabold">
              Kurum Puan Listesi — Sınıf Ortalamaları, İlk 3 &amp; Ders Bazlı Sıralama
            </h3>
          </div>
          <p className="text-xs mt-1" style={{ color: 'var(--text-secondary)' }}>
            {academyName} · {gradeProfile.shortLabel} · {summary.totalClassrooms} Sınıf ·{' '}
            {summary.totalStudents} Öğrenci · Kurum Puan Ort:{' '}
            <strong className="font-mono-num">{summary.institutionAvgScore.toFixed(2)}</strong>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {onDownloadBulkZip && (
            <button
              type="button"
              disabled={bulkZipBusy || summary.totalStudents === 0}
              onClick={() => void onDownloadBulkZip()}
              data-testid="kurum-list-bulk-zip-btn"
              className="btn-3d-secondary px-3.5 py-2 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
            >
              {bulkZipBusy ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <Archive className="w-3.5 h-3.5" aria-hidden="true" />
              )}
              <span>Toplu Karne &amp; Veli PDF (ZIP)</span>
            </button>
          )}
          <button
            type="button"
            disabled={pdfExporting || summary.totalStudents === 0}
            onClick={() => void handleExportPdf()}
            data-testid="kurum-puan-listesi-pdf-btn"
            className="btn-3d px-4 py-2 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
          >
            {pdfExporting ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                <span>PDF Hazırlanıyor...</span>
              </>
            ) : (
              <>
                <FileDown className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Kurum Puan Listesi (PDF)</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Reference-style Institutional Metadata Strip */}
      <div
        className="grid grid-cols-2 sm:grid-cols-5 border rounded-lg overflow-hidden text-xs"
        style={{ borderColor: 'var(--border-subtle)' }}
      >
        <div className="p-2.5 border-b sm:border-b-0 sm:border-r surface-alt" style={{ borderColor: 'var(--border-subtle)' }}>
          <div className="text-[10px] font-bold uppercase" style={{ color: 'var(--text-secondary)' }}>
            Kurum Kodu
          </div>
          <div className="font-mono-num font-extrabold mt-0.5">{institutionCode8}</div>
        </div>
        <div className="p-2.5 border-b sm:border-b-0 sm:border-r surface-alt" style={{ borderColor: 'var(--border-subtle)' }}>
          <div className="text-[10px] font-bold uppercase" style={{ color: 'var(--text-secondary)' }}>
            Kurum Adı
          </div>
          <div className="font-extrabold truncate mt-0.5" title={academyName}>
            {academyName}
          </div>
        </div>
        <div className="p-2.5 border-b sm:border-b-0 sm:border-r surface-alt col-span-2 sm:col-span-2" style={{ borderColor: 'var(--border-subtle)' }}>
          <div className="text-[10px] font-bold uppercase" style={{ color: 'var(--text-secondary)' }}>
            Sınav / Yayın Adı
          </div>
          <div className="font-extrabold truncate mt-0.5" title={examTitle}>
            {publisherName ? `${publisherName} · ` : ''}
            {examTitle}
          </div>
        </div>
        <div className="p-2.5 surface-alt flex items-center justify-between gap-2">
          <div>
            <div className="text-[10px] font-bold uppercase" style={{ color: 'var(--text-secondary)' }}>
              Katılım
            </div>
            <div className="font-mono-num font-extrabold mt-0.5">
              {summary.totalStudents} Öğr. / {summary.totalClassrooms} Snf
            </div>
          </div>
        </div>
      </div>

      {notice && (
        <div
          data-testid="kurum-puan-listesi-notice"
          className="surface-alt rounded-lg px-3.5 py-2.5 text-xs font-semibold flex items-center justify-between gap-2 border"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <span>{notice}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="text-xs font-bold opacity-75 hover:opacity-100 cursor-pointer"
          >
            Kapat
          </button>
        </div>
      )}

      {summary.totalStudents === 0 ? (
        <div
          data-testid="kurum-puan-listesi-empty"
          className="surface-alt rounded-xl p-6 text-center space-y-1.5 border"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <div className="text-sm font-bold">Kurum Puan Listesi Henüz Boş</div>
          <p className="text-xs max-w-md mx-auto" style={{ color: 'var(--text-secondary)' }}>
            Öğrenci sınavları okutulduğunda tüm sınıfların ders bazlı D/Y/N ortalamaları ve her sınıfın ilk 3 öğrencisi burada otomatik listelenir.
          </p>
        </div>
      ) : (
        <>
          {/* Filter + Search Bar */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setSelectedClassroom('Tümü')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap cursor-pointer border transition-colors ${
                  selectedClassroom === 'Tümü'
                    ? 'bg-blue-600 text-white border-blue-600'
                    : 'surface-alt'
                }`}
                style={
                  selectedClassroom !== 'Tümü'
                    ? { borderColor: 'var(--border-subtle)' }
                    : undefined
                }
              >
                Tüm Sınıflar ({summary.totalClassrooms})
              </button>
              {summary.classrooms.map((cls) => (
                <button
                  key={cls.classroom}
                  type="button"
                  onClick={() => setSelectedClassroom(cls.classroom)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap cursor-pointer border transition-colors ${
                    selectedClassroom === cls.classroom
                      ? 'bg-blue-600 text-white border-blue-600'
                      : 'surface-alt'
                  }`}
                  style={
                    selectedClassroom !== cls.classroom
                      ? { borderColor: 'var(--border-subtle)' }
                      : undefined
                  }
                >
                  {cls.classroom} ({cls.studentCount})
                </button>
              ))}
            </div>

            <div className="relative min-w-[220px] flex-1 max-w-xs">
              <Search
                className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 opacity-60"
                aria-hidden="true"
              />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Öğrenci adı veya numarası ara..."
                aria-label="Kurum puan listesinde öğrenci ara"
                data-testid="kurum-puan-search-input"
                className="w-full pl-8 pr-3 py-1.5 rounded-lg text-xs surface-alt border"
                style={{ borderColor: 'var(--border-subtle)' }}
              />
            </div>
          </div>

          {/* Class Averages Matrix (Reference Image 1 Style: Sınıf Ortalamaları Ders D/Y/N) */}
          <div className="space-y-2">
            <button
              type="button"
              onClick={() => setShowClassMatrix((v) => !v)}
              className="text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer hover:opacity-80"
            >
              <Table2 className="w-3.5 h-3.5" aria-hidden="true" />
              <span>
                Sınıf Ortalamaları Listesi (Ders Bazlı D / Y / N · Puan Sıralı)
              </span>
              {showClassMatrix ? (
                <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
              )}
            </button>

            {showClassMatrix && (
              <div
                className="overflow-x-auto border rounded-xl"
                style={{ borderColor: 'var(--border-subtle)' }}
              >
                <table
                  className="w-full text-[11px] border-collapse"
                  data-testid="kurum-class-averages-matrix"
                >
                  <thead>
                    <tr
                      className="surface-alt border-b"
                      style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}
                    >
                      <th rowSpan={2} className="py-2 px-2 text-center border-r font-extrabold" style={{ borderColor: 'var(--border-subtle)' }}>
                        Sıra
                      </th>
                      <th rowSpan={2} className="py-2 px-2.5 text-left border-r font-extrabold" style={{ borderColor: 'var(--border-subtle)' }}>
                        Sınıf / Şube
                      </th>
                      <th rowSpan={2} className="py-2 px-2 text-center border-r font-extrabold" style={{ borderColor: 'var(--border-subtle)' }}>
                        Kat.
                      </th>
                      {activeSubjectCols.map((sc) => (
                        <th
                          key={sc.subject}
                          colSpan={3}
                          className="py-1.5 px-1.5 text-center border-r border-b font-extrabold whitespace-nowrap"
                          style={{ borderColor: 'var(--border-subtle)' }}
                        >
                          {sc.shortLabel}
                        </th>
                      ))}
                      <th
                        colSpan={3}
                        className="py-1.5 px-1.5 text-center border-r border-b font-extrabold whitespace-nowrap"
                        style={{ borderColor: 'var(--border-subtle)' }}
                      >
                        TOPLAM
                      </th>
                      <th rowSpan={2} className="py-2 px-2.5 text-center font-extrabold whitespace-nowrap">
                        PUAN Ort.
                      </th>
                    </tr>
                    <tr
                      className="surface-alt border-b text-[10px]"
                      style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}
                    >
                      {activeSubjectCols.map((sc) => (
                        <FragmentHeaderDYN key={`${sc.subject}-sub`} />
                      ))}
                      <FragmentHeaderDYN />
                    </tr>
                  </thead>
                  <tbody>
                    {/* Kurum Genel Ortalama Summary Top Row */}
                    <tr
                      className="border-b font-extrabold surface-alt"
                      style={{ borderColor: 'var(--border-subtle)' }}
                    >
                      <td className="py-2 px-2 text-center border-r font-mono-num" style={{ borderColor: 'var(--border-subtle)' }}>
                        —
                      </td>
                      <td className="py-2 px-2.5 border-r whitespace-nowrap" style={{ borderColor: 'var(--border-subtle)' }}>
                        Kurum Ortalama
                      </td>
                      <td className="py-2 px-2 text-center border-r font-mono-num" style={{ borderColor: 'var(--border-subtle)' }}>
                        {summary.totalStudents}
                      </td>
                      {activeSubjectCols.map((sc) => {
                        const cell = summary.institutionSubjectAverages.find(
                          (a) => a.subject === sc.subject
                        );
                        return (
                          <FragmentCellDYN
                            key={`inst-avg-${sc.subject}`}
                            d={(cell?.avgCorrect ?? 0).toFixed(2)}
                            y={(cell?.avgWrong ?? 0).toFixed(2)}
                            n={(cell?.avgNet ?? 0).toFixed(2)}
                            highlightNet
                          />
                        );
                      })}
                      <FragmentCellDYN
                        d={summary.institutionAvgCorrect.toFixed(2)}
                        y={summary.institutionAvgWrong.toFixed(2)}
                        n={summary.institutionAvgNet.toFixed(2)}
                        highlightNet
                      />
                      <td
                        className="py-2 px-2.5 text-center font-mono-num font-extrabold whitespace-nowrap"
                        style={{ color: 'var(--accent-primary)' }}
                      >
                        {summary.institutionAvgScore.toFixed(2)}
                      </td>
                    </tr>

                    {visibleClassrooms.map((cls, idx) => (
                      <tr
                        key={cls.classroom}
                        className={`border-b last:border-b-0 ${
                          idx % 2 === 1 ? 'bg-cyan-50/75 dark:bg-cyan-950/25' : ''
                        }`}
                        style={{ borderColor: 'var(--border-subtle)' }}
                      >
                        <td className="py-2 px-2 text-center border-r font-mono-num font-bold" style={{ borderColor: 'var(--border-subtle)' }}>
                          {cls.classRankByAvg}
                        </td>
                        <td className="py-2 px-2.5 border-r font-bold whitespace-nowrap" style={{ borderColor: 'var(--border-subtle)' }}>
                          {cls.classroom}
                        </td>
                        <td className="py-2 px-2 text-center border-r font-mono-num" style={{ borderColor: 'var(--border-subtle)' }}>
                          {cls.studentCount}
                        </td>
                        {activeSubjectCols.map((sc) => {
                          const cell = cls.subjectAverages.find(
                            (a) => a.subject === sc.subject
                          );
                          return (
                            <FragmentCellDYN
                              key={`${cls.classroom}-${sc.subject}`}
                              d={(cell?.avgCorrect ?? 0).toFixed(2)}
                              y={(cell?.avgWrong ?? 0).toFixed(2)}
                              n={(cell?.avgNet ?? 0).toFixed(2)}
                            />
                          );
                        })}
                        <FragmentCellDYN
                          d={cls.avgCorrect.toFixed(2)}
                          y={cls.avgWrong.toFixed(2)}
                          n={cls.avgNet.toFixed(2)}
                          highlightNet
                        />
                        <td
                          className="py-2 px-2.5 text-center font-mono-num font-extrabold whitespace-nowrap"
                          style={{ color: 'var(--accent-primary)' }}
                        >
                          {cls.avgScore.toFixed(2)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Class Averages & Automatic Top-3 per Classroom */}
          <div className="space-y-3" data-testid="kurum-class-top3-grid">
            <div className="flex items-center justify-between">
              <h4
                className="text-xs font-extrabold uppercase tracking-wide flex items-center gap-1.5"
                style={{ color: 'var(--text-secondary)' }}
              >
                <Users className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Sınıf Ortalamaları ve Her Sınıfın İlk 3 Öğrencisi</span>
              </h4>
              <span className="text-xs font-mono-num" style={{ color: 'var(--text-secondary)' }}>
                Sınıf Ortalamasına Göre Sıralı
              </span>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {visibleClassrooms.map((cls) => (
                <article
                  key={cls.classroom}
                  data-testid={`kurum-class-card-${cls.classroom}`}
                  className="surface-alt rounded-xl p-4 border space-y-3"
                  style={{ borderColor: 'var(--border-subtle)' }}
                >
                  {/* Class Average Header */}
                  <div
                    className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b"
                    style={{ borderColor: 'var(--border-subtle)' }}
                  >
                    <div>
                      <div className="text-sm font-extrabold">
                        {cls.classRankByAvg}. {cls.classroom}
                      </div>
                      <div
                        className="text-[11px] font-mono-num"
                        style={{ color: 'var(--text-secondary)' }}
                      >
                        {cls.studentCount} Öğrenci · Başarı Ort: %{cls.avgSuccessPct} · En Yüksek:{' '}
                        {cls.highestScore.toFixed(1)}
                      </div>
                    </div>
                    <div className="text-right font-mono-num">
                      <div
                        className="text-lg font-extrabold"
                        style={{ color: 'var(--accent-primary)' }}
                      >
                        {cls.avgScore.toFixed(1)} Puan
                      </div>
                      <div className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                        Ort. {cls.avgNet.toFixed(2)} Net
                      </div>
                    </div>
                  </div>

                  {/* Automatic Top 3 Students */}
                  <div className="space-y-2">
                    <div className="text-[11px] font-bold" style={{ color: 'var(--text-secondary)' }}>
                      Sınıf İlk 3 Öğrencisi
                    </div>
                    {cls.top3Students.map((stu, idx) => {
                      const rankColors = [
                        'text-amber-600 dark:text-amber-400',
                        'text-slate-600 dark:text-slate-300',
                        'text-orange-700 dark:text-orange-400',
                      ];
                      return (
                        <div
                          key={stu.key}
                          className="surface-card rounded-lg px-3 py-2 border flex items-center justify-between gap-3"
                          style={{ borderColor: 'var(--border-subtle)' }}
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <span
                              className={`font-mono-num text-xs font-extrabold w-6 shrink-0 inline-flex items-center gap-0.5 ${
                                rankColors[idx] || ''
                              }`}
                            >
                              <Award className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                              {idx + 1}.
                            </span>
                            <div className="min-w-0">
                              <div className="text-xs font-bold truncate">
                                {stu.studentName}
                              </div>
                              <div
                                className="text-[11px] font-mono-num truncate"
                                style={{ color: 'var(--text-secondary)' }}
                              >
                                No: {stu.studentNumber8} · Kurum {stu.academyRank}.si ·{' '}
                                {stu.correct}D/{stu.wrong}Y
                              </div>
                            </div>
                          </div>

                          <div className="text-right font-mono-num shrink-0">
                            <div
                              className="text-xs font-extrabold"
                              style={{ color: 'var(--accent-primary)' }}
                            >
                              {stu.score.toFixed(1)} Puan
                            </div>
                            <div className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                              {stu.net.toFixed(2)} Net · %{stu.successPct}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </article>
              ))}
            </div>
          </div>

          {/* Expandable Full Ranked Institution Roster (Reference Image 2 Style: Subject D|Y|N + Kurum Ortalama Footer) */}
          <div className="space-y-2.5 pt-1">
            <div className="flex items-center justify-between">
              <button
                type="button"
                onClick={() => setShowFullRoster((v) => !v)}
                className="text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer hover:opacity-80"
              >
                {showFullRoster ? (
                  <ChevronUp className="w-4 h-4" aria-hidden="true" />
                ) : (
                  <ChevronDown className="w-4 h-4" aria-hidden="true" />
                )}
                <span>
                  KURUM - PUAN SIRALI ÖĞRENCİ LİSTESİ ({filteredRoster.length} Öğrenci)
                </span>
              </button>
            </div>

            {showFullRoster && (
              <div
                className="overflow-x-auto border rounded-xl"
                style={{ borderColor: 'var(--border-subtle)' }}
              >
                <table
                  className="w-full text-[10.5px] border-collapse"
                  data-testid="kurum-puan-listesi-table"
                >
                  <thead>
                    <tr
                      className="border-b surface-alt"
                      style={{
                        borderColor: 'var(--border-subtle)',
                        color: 'var(--text-secondary)',
                      }}
                    >
                      <th rowSpan={2} className="py-1.5 px-1.5 text-center border-r font-extrabold whitespace-nowrap" style={{ borderColor: 'var(--border-subtle)' }}>
                        Sıra
                      </th>
                      <th rowSpan={2} className="py-1.5 px-2 text-left border-r font-extrabold whitespace-nowrap" style={{ borderColor: 'var(--border-subtle)' }}>
                        Öğrenci Bilgileri
                      </th>
                      <th rowSpan={2} className="py-1.5 px-1.5 text-center border-r font-extrabold whitespace-nowrap" style={{ borderColor: 'var(--border-subtle)' }}>
                        Snf/Şb
                      </th>
                      {activeSubjectCols.map((sc) => (
                        <th
                          key={`head-${sc.subject}`}
                          colSpan={3}
                          className="py-1 px-1 text-center border-r border-b font-extrabold whitespace-nowrap"
                          style={{ borderColor: 'var(--border-subtle)' }}
                        >
                          {sc.shortLabel}
                        </th>
                      ))}
                      <th
                        colSpan={3}
                        className="py-1 px-1 text-center border-r border-b font-extrabold whitespace-nowrap"
                        style={{ borderColor: 'var(--border-subtle)' }}
                      >
                        TOPLAM
                      </th>
                      <th rowSpan={2} className="py-1.5 px-1.5 text-center border-r font-extrabold whitespace-nowrap" style={{ borderColor: 'var(--border-subtle)' }}>
                        PUAN
                      </th>
                      <th rowSpan={2} className="py-1.5 px-1.5 text-center border-r font-extrabold whitespace-nowrap" style={{ borderColor: 'var(--border-subtle)' }}>
                        Krm
                      </th>
                      <th rowSpan={2} className="py-1.5 px-1.5 text-center border-r font-extrabold whitespace-nowrap" style={{ borderColor: 'var(--border-subtle)' }}>
                        Şb
                      </th>
                      {onRestoreExamRecord && (
                        <th rowSpan={2} className="py-1.5 px-1.5 text-right font-extrabold whitespace-nowrap">
                          Karne
                        </th>
                      )}
                    </tr>
                    <tr
                      className="border-b surface-alt text-[9.5px]"
                      style={{
                        borderColor: 'var(--border-subtle)',
                        color: 'var(--text-secondary)',
                      }}
                    >
                      {activeSubjectCols.map((sc) => (
                        <FragmentHeaderDYN key={`roster-sub-${sc.subject}`} />
                      ))}
                      <FragmentHeaderDYN />
                    </tr>
                  </thead>
                  <tbody>
                    {filteredRoster.map((stu, idx) => (
                      <tr
                        key={stu.key}
                        className={`border-b last:border-b-0 ${
                          idx % 2 === 1 ? 'bg-cyan-50/75 dark:bg-cyan-950/25' : ''
                        }`}
                        style={{ borderColor: 'var(--border-subtle)' }}
                      >
                        <td className="py-1.5 px-1.5 text-center font-mono-num font-extrabold border-r whitespace-nowrap" style={{ borderColor: 'var(--border-subtle)' }}>
                          {stu.academyRank}
                        </td>
                        <td className="py-1.5 px-2 border-r whitespace-nowrap max-w-[190px] truncate" style={{ borderColor: 'var(--border-subtle)' }} title={`${stu.studentNumber8} - ${stu.studentName}`}>
                          <span className="font-mono-num opacity-75">{stu.studentNumber8}</span>
                          {' - '}
                          <span className="font-bold">{stu.studentName}</span>
                        </td>
                        <td className="py-1.5 px-1.5 text-center font-bold border-r whitespace-nowrap" style={{ borderColor: 'var(--border-subtle)' }}>
                          {stu.classroom}
                        </td>
                        {activeSubjectCols.map((sc) => {
                          const cell = stu.subjectBreakdown.find(
                            (b) => b.subject === sc.subject
                          );
                          return (
                            <FragmentCellDYN
                              key={`${stu.key}-${sc.subject}`}
                              d={`${cell?.correct ?? 0}`}
                              y={`${cell?.wrong ?? 0}`}
                              n={(cell?.net ?? 0).toFixed(2)}
                            />
                          );
                        })}
                        <FragmentCellDYN
                          d={`${stu.correct}`}
                          y={`${stu.wrong}`}
                          n={stu.net.toFixed(2)}
                          highlightNet
                        />
                        <td
                          className="py-1.5 px-1.5 text-center font-mono-num font-extrabold border-r whitespace-nowrap"
                          style={{
                            borderColor: 'var(--border-subtle)',
                            color: 'var(--accent-primary)',
                          }}
                        >
                          {stu.score.toFixed(2)}
                        </td>
                        <td className="py-1.5 px-1.5 text-center font-mono-num font-bold border-r whitespace-nowrap" style={{ borderColor: 'var(--border-subtle)' }}>
                          {stu.academyRank}
                        </td>
                        <td className="py-1.5 px-1.5 text-center font-mono-num font-bold border-r whitespace-nowrap" style={{ borderColor: 'var(--border-subtle)' }}>
                          {stu.classRank}
                        </td>
                        {onRestoreExamRecord && (
                          <td className="py-1.5 px-1.5 text-right whitespace-nowrap">
                            {stu.sourceRecord ? (
                              <button
                                type="button"
                                onClick={() => onRestoreExamRecord(stu.sourceRecord!)}
                                className="btn-3d-secondary px-2 py-1 rounded text-[10px] font-bold cursor-pointer whitespace-nowrap"
                              >
                                Aç
                              </button>
                            ) : (
                              <span
                                className="text-[10px]"
                                style={{ color: 'var(--text-secondary)' }}
                              >
                                —
                              </span>
                            )}
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr
                      className="surface-alt border-t-2 font-extrabold"
                      style={{ borderColor: 'var(--border-subtle)' }}
                    >
                      <td
                        colSpan={3}
                        className="py-2.5 px-3 text-right border-r whitespace-nowrap"
                        style={{ borderColor: 'var(--border-subtle)' }}
                      >
                        Kurum Ortalama
                      </td>
                      {activeSubjectCols.map((sc) => {
                        const avgCell = summary.institutionSubjectAverages.find(
                          (a) => a.subject === sc.subject
                        );
                        return (
                          <td
                            key={`footer-${sc.subject}`}
                            colSpan={3}
                            className="py-2.5 px-2 text-center font-mono-num border-r whitespace-nowrap"
                            style={{
                              borderColor: 'var(--border-subtle)',
                              color: 'var(--accent-primary)',
                            }}
                          >
                            {(avgCell?.avgNet ?? 0).toFixed(2)}
                          </td>
                        );
                      })}
                      <td
                        colSpan={3}
                        className="py-2.5 px-2 text-center font-mono-num border-r whitespace-nowrap"
                        style={{ borderColor: 'var(--border-subtle)' }}
                      >
                        {summary.institutionAvgNet.toFixed(2)}
                      </td>
                      <td
                        className="py-2.5 px-2 text-center font-mono-num border-r whitespace-nowrap"
                        style={{
                          borderColor: 'var(--border-subtle)',
                          color: 'var(--accent-primary)',
                        }}
                      >
                        {summary.institutionAvgScore.toFixed(2)}
                      </td>
                      <td
                        colSpan={onRestoreExamRecord ? 3 : 2}
                        className="py-2.5 px-2 text-center text-[10px] font-mono-num whitespace-nowrap"
                        style={{ color: 'var(--text-secondary)' }}
                      >
                        Başarı Ort: %{summary.institutionAvgSuccessPct}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            )}
          </div>
        </>
      )}
    </section>
  );
}

function FragmentHeaderDYN() {
  return (
    <>
      <th className="py-1 px-0.5 text-center border-r font-bold" style={{ borderColor: 'var(--border-subtle)' }}>
        D
      </th>
      <th className="py-1 px-0.5 text-center border-r font-bold" style={{ borderColor: 'var(--border-subtle)' }}>
        Y
      </th>
      <th className="py-1 px-1 text-center border-r font-extrabold" style={{ borderColor: 'var(--border-subtle)' }}>
        N
      </th>
    </>
  );
}

function FragmentCellDYN({
  d,
  y,
  n,
  highlightNet = false,
}: {
  d: string;
  y: string;
  n: string;
  highlightNet?: boolean;
}) {
  return (
    <>
      <td className="py-1.5 px-0.5 text-center font-mono-num border-r whitespace-nowrap" style={{ borderColor: 'var(--border-subtle)' }}>
        {d}
      </td>
      <td className="py-1.5 px-0.5 text-center font-mono-num border-r whitespace-nowrap" style={{ borderColor: 'var(--border-subtle)' }}>
        {y}
      </td>
      <td
        className={`py-1.5 px-1 text-center font-mono-num font-extrabold border-r whitespace-nowrap ${
          highlightNet ? 'text-blue-700 dark:text-blue-300' : ''
        }`}
        style={{ borderColor: 'var(--border-subtle)' }}
      >
        {n}
      </td>
    </>
  );
}
