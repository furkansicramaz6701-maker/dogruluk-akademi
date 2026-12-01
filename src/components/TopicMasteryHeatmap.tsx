import { useEffect, useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  BarChart2,
  CalendarPlus,
  Filter,
  Flame,
  LayoutGrid,
  RotateCcw,
} from 'lucide-react';
import { TopicGapMetric } from '../types/academy';
import {
  buildTopicHeatmapDataset,
  ORDERED_TOPIC_HEAT_BANDS,
  TopicHeatmapCell,
  TopicHeatmapSortMode,
  TopicHeatmapStatusFilter,
} from '../utils/topicHeatmap';

interface TopicMasteryHeatmapProps {
  topicGaps: TopicGapMetric[];
  hasLiveAnalysis?: boolean;
  selectedSubject?: string;
  onSelectSubject?: (subject: string) => void;
  onScheduleRemedial?: (topic: TopicGapMetric) => void;
}

interface HeatmapBarTooltipProps {
  active?: boolean;
  payload?: Array<{
    payload?: {
      subject: string;
      topic: string;
      gainCode: string;
      masteryPct: number;
      correct: number;
      wrong: number;
      blank: number;
      missingCount: number;
      heatLabel: string;
      barHex: string;
    };
  }>;
}

function HeatmapBarTooltip({ active, payload }: HeatmapBarTooltipProps) {
  if (!active || !payload || payload.length === 0) return null;
  const row = payload[0]?.payload;
  if (!row) return null;

  return (
    <div
      className="surface-card rounded-lg p-3 border text-xs space-y-1 shadow-lg max-w-[260px]"
      style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
    >
      <div className="text-[11px] font-bold uppercase tracking-wide" style={{ color: 'var(--text-secondary)' }}>
        {row.subject} · {row.gainCode}
      </div>
      <div className="font-extrabold leading-snug">{row.topic}</div>
      <div className="flex items-center justify-between gap-3 pt-1 font-mono-num">
        <span className="font-bold" style={{ color: row.barHex }}>
          %{row.masteryPct} ({row.heatLabel})
        </span>
        <span className="font-semibold">
          {row.correct}D · {row.wrong}Y · {row.blank}B
        </span>
      </div>
      <div className="text-[11px] font-mono-num" style={{ color: 'var(--text-secondary)' }}>
        Toplam Eksik Soru: {row.missingCount}
      </div>
    </div>
  );
}

const STATUS_FILTER_OPTIONS: {
  id: TopicHeatmapStatusFilter;
  label: string;
  testId: string;
}[] = [
  { id: 'all', label: 'Tümü', testId: 'heatmap-status-all' },
  { id: 'Kritik Eksik', label: 'Kritik Eksik', testId: 'heatmap-status-critical' },
  { id: 'Geliştirilmeli', label: 'Geliştirilmeli', testId: 'heatmap-status-developing' },
  { id: 'Tam Hakimiyet', label: 'Tam Hakimiyet', testId: 'heatmap-status-mastered' },
];

export function TopicMasteryHeatmap({
  topicGaps,
  hasLiveAnalysis = false,
  selectedSubject = 'Tümü',
  onSelectSubject,
  onScheduleRemedial,
}: TopicMasteryHeatmapProps) {
  const [viewMode, setViewMode] = useState<'grid' | 'bar'>('grid');
  const [statusFilter, setStatusFilter] = useState<TopicHeatmapStatusFilter>('all');
  const [sortMode, setSortMode] = useState<TopicHeatmapSortMode>('weakest-first');
  const [selectedCellId, setSelectedCellId] = useState<string | null>(null);

  const dataset = useMemo(
    () =>
      buildTopicHeatmapDataset({
        topicGaps,
        subjectFilter: selectedSubject,
        statusFilter,
        sortMode,
      }),
    [topicGaps, selectedSubject, statusFilter, sortMode]
  );

  // Keep selected cell valid and default to weakest visible topic so inspector stays informative
  const selectedCell: TopicHeatmapCell | null = useMemo(() => {
    const allVisible = dataset.rankedGapBars;
    if (allVisible.length === 0) return null;
    if (selectedCellId) {
      const found = allVisible.find((c) => c.id === selectedCellId);
      if (found) return found;
    }
    return dataset.summary.weakestTopics.find((w) =>
      allVisible.some((v) => v.id === w.id)
    ) ?? allVisible[0];
  }, [dataset, selectedCellId]);

  useEffect(() => {
    if (selectedCell && selectedCellId !== selectedCell.id) {
      setSelectedCellId(selectedCell.id);
    } else if (!selectedCell && selectedCellId !== null) {
      setSelectedCellId(null);
    }
  }, [selectedCell, selectedCellId]);

  const barChartData = useMemo(
    () =>
      dataset.rankedGapBars.slice(0, 18).map((cell) => {
        const subjShort =
          cell.subject.startsWith('T.C.')
            ? 'İnk'
            : cell.subject.slice(0, 3);
        const topicShort =
          cell.topic.length > 26 ? `${cell.topic.slice(0, 24)}…` : cell.topic;
        return {
          id: cell.id,
          shortLabel: `${subjShort} · ${topicShort}`,
          subject: cell.subject,
          topic: cell.topic,
          gainCode: cell.gainCode,
          masteryPct: cell.masteryPct,
          correct: cell.correct,
          wrong: cell.wrong,
          blank: cell.blank,
          missingCount: cell.missingCount,
          heatLabel: cell.heatBand.label,
          barHex: cell.heatBand.barHex,
          raw: cell.raw,
        };
      }),
    [dataset.rankedGapBars]
  );

  const barChartHeight = Math.max(240, barChartData.length * 34 + 42);

  let runningCellIndex = 0;

  return (
    <section
      data-testid="topic-mastery-heatmap"
      aria-labelledby="topic-mastery-heatmap-title"
      className="surface-card rounded-xl p-5 border space-y-4"
      style={{ borderColor: 'var(--border-subtle)' }}
    >
      {/* Header & Unboxed Metadata Strip */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <Flame
              className="w-5 h-5 shrink-0 text-rose-600 dark:text-rose-400"
              aria-hidden="true"
            />
            <h3 id="topic-mastery-heatmap-title" className="text-base font-extrabold">
              Konu Bazlı Başarı Matrisi &amp; Eksik Isı Haritası
            </h3>
          </div>
          <p className="text-xs mt-1 font-mono-num" style={{ color: 'var(--text-secondary)' }}>
            {dataset.summary.totalTopics > 0 ? (
              <>
                {dataset.summary.totalTopics} Konu · Ort. Hakimiyet{' '}
                <strong style={{ color: 'var(--text-primary)' }}>
                  %{dataset.summary.avgMasteryPct}
                </strong>{' '}
                · Kritik Eksik{' '}
                <strong className="text-rose-600 dark:text-rose-400">
                  {dataset.summary.criticalCount} Konu
                </strong>{' '}
                · Geliştirilmeli{' '}
                <strong className="text-amber-600 dark:text-amber-400">
                  {dataset.summary.developingCount} Konu
                </strong>{' '}
                · Eksik Soru{' '}
                <strong style={{ color: 'var(--text-primary)' }}>
                  {dataset.summary.totalMissingQuestions}
                </strong>
                {!hasLiveAnalysis && ' · Örnek Veri'}
              </>
            ) : (
              'Konu bazlı kazanım verisi henüz oluşmadı.'
            )}
          </p>
        </div>

        {/* Mode Toggle */}
        <div
          className="inline-flex items-center gap-1 p-1 rounded-lg border"
          style={{ borderColor: 'var(--border-subtle)', background: 'var(--bg-surface-alt)' }}
          role="group"
          aria-label="Görselleştirme modu"
        >
          <button
            type="button"
            data-testid="heatmap-mode-grid-btn"
            onClick={() => setViewMode('grid')}
            aria-pressed={viewMode === 'grid'}
            className={`px-3 py-1.5 rounded-md text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
              viewMode === 'grid'
                ? 'bg-white dark:bg-slate-800 shadow-sm'
                : 'opacity-75 hover:opacity-100'
            }`}
            style={{ color: 'var(--text-primary)' }}
          >
            <LayoutGrid className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Isı Haritası Matrisi</span>
          </button>
          <button
            type="button"
            data-testid="heatmap-mode-bar-btn"
            onClick={() => setViewMode('bar')}
            aria-pressed={viewMode === 'bar'}
            className={`px-3 py-1.5 rounded-md text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
              viewMode === 'bar'
                ? 'bg-white dark:bg-slate-800 shadow-sm'
                : 'opacity-75 hover:opacity-100'
            }`}
            style={{ color: 'var(--text-primary)' }}
          >
            <BarChart2 className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Eksik Çubuk Grafiği</span>
          </button>
        </div>
      </div>

      {/* Controls & Heat Scale Legend */}
      <div
        className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t"
        style={{ borderColor: 'var(--border-subtle)' }}
      >
        <div className="flex flex-wrap items-center gap-1.5">
          {STATUS_FILTER_OPTIONS.map((opt) => {
            const active = statusFilter === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                data-testid={opt.testId}
                onClick={() => setStatusFilter(opt.id)}
                aria-pressed={active}
                className={`px-2.5 py-1.5 rounded-md text-xs font-bold border cursor-pointer transition-colors ${
                  active
                    ? 'border-blue-600 bg-blue-600 text-white dark:border-blue-500 dark:bg-blue-600'
                    : 'surface-alt hover:opacity-90'
                }`}
                style={!active ? { borderColor: 'var(--border-subtle)' } : undefined}
              >
                {opt.label}
              </button>
            );
          })}

          {selectedSubject !== 'Tümü' && onSelectSubject && (
            <button
              type="button"
              onClick={() => onSelectSubject('Tümü')}
              className="px-2.5 py-1.5 rounded-md text-xs font-bold border inline-flex items-center gap-1 cursor-pointer surface-alt"
              style={{ borderColor: 'var(--border-subtle)' }}
            >
              <Filter className="w-3 h-3" aria-hidden="true" />
              <span>Ders: {selectedSubject} ×</span>
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {/* 5-step color + text heat scale */}
          <div
            className="flex flex-wrap items-center gap-3 text-[11px] font-semibold"
            style={{ color: 'var(--text-secondary)' }}
            aria-label="Başarı ısı ölçeği"
          >
            {ORDERED_TOPIC_HEAT_BANDS.map((band) => (
              <span key={band.id} className="inline-flex items-center gap-1.5 whitespace-nowrap">
                <span
                  className={`inline-block w-2.5 h-2.5 rounded-xs shrink-0 ${band.swatchClass}`}
                  aria-hidden="true"
                />
                <span className="font-mono-num">
                  {band.rangeLabel} {band.shortLabel}
                </span>
              </span>
            ))}
          </div>

          <label className="inline-flex items-center gap-1.5 text-xs font-semibold">
            <span className="sr-only">Sıralama düzeni</span>
            <select
              data-testid="heatmap-sort-select"
              value={sortMode}
              onChange={(e) => setSortMode(e.target.value as TopicHeatmapSortMode)}
              className="rounded-md px-2.5 py-1.5 text-xs font-bold surface-alt border"
              style={{ borderColor: 'var(--border-subtle)' }}
            >
              <option value="weakest-first">Önce En Eksikler</option>
              <option value="subject-grouped">Ders Bazlı Grupla</option>
              <option value="strongest-first">Önce En Güçlüler</option>
            </select>
          </label>
        </div>
      </div>

      {/* Main Visualization Area */}
      {dataset.summary.totalTopics === 0 ? (
        <div
          className="rounded-lg border border-dashed p-6 text-center text-xs space-y-1"
          style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}
        >
          <p className="font-bold" style={{ color: 'var(--text-primary)' }}>
            Henüz konu bazlı kazanım ısı haritası verisi yok.
          </p>
          <p>
            Optik Okuyucu üzerinden bir sınav değerlendirdiğinizde tüm ders ve konuların eksik haritası burada otomatik oluşur.
          </p>
        </div>
      ) : dataset.rankedGapBars.length === 0 ? (
        <div
          className="rounded-lg border border-dashed p-6 text-center text-xs space-y-3"
          style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}
        >
          <p className="font-bold" style={{ color: 'var(--text-primary)' }}>
            Seçili filtre kriterlerine uyan konu bulunamadı.
          </p>
          <button
            type="button"
            onClick={() => {
              setStatusFilter('all');
              onSelectSubject?.('Tümü');
            }}
            className="btn-3d-secondary px-3 py-1.5 rounded-md text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Filtreleri Sıfırla</span>
          </button>
        </div>
      ) : viewMode === 'grid' ? (
        <div className="space-y-4">
          {dataset.subjectLanes.map((lane, laneIdx) => (
            <div
              key={lane.subject}
              className={laneIdx > 0 ? 'pt-4 border-t' : ''}
              style={laneIdx > 0 ? { borderColor: 'var(--border-subtle)' } : undefined}
            >
              <div className="flex flex-wrap items-baseline justify-between gap-2 mb-2.5">
                <div className="flex items-baseline gap-2.5">
                  <h4 className="text-sm font-extrabold">{lane.subject}</h4>
                  <span
                    className="text-xs font-mono-num"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    {lane.topicCount} Konu · Ort. %{lane.avgMasteryPct} ·{' '}
                    <strong className="text-rose-600 dark:text-rose-400">
                      {lane.totalMissing} Eksik Soru
                    </strong>
                    {lane.criticalCount > 0 && ` · ${lane.criticalCount} Kritik`}
                  </span>
                </div>
                {onSelectSubject && (
                  <button
                    type="button"
                    onClick={() =>
                      onSelectSubject(
                        selectedSubject === lane.subject ? 'Tümü' : lane.subject
                      )
                    }
                    className="text-[11px] font-bold hover:underline cursor-pointer"
                    style={{ color: 'var(--accent-primary)' }}
                  >
                    {selectedSubject === lane.subject
                      ? 'Tüm Dersleri Göster'
                      : 'Sadece Bu Dersi Odakla'}
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-2.5">
                {lane.cells.map((cell) => {
                  const testIdx = runningCellIndex++;
                  const isSelected = selectedCell?.id === cell.id;
                  return (
                    <button
                      key={cell.id}
                      type="button"
                      data-testid={`heatmap-cell-${testIdx}`}
                      onClick={() => setSelectedCellId(cell.id)}
                      aria-pressed={isSelected}
                      className={`text-left rounded-lg border p-3 transition-all cursor-pointer flex flex-col justify-between gap-2 ${
                        cell.heatBand.cellClass
                      } ${
                        isSelected
                          ? 'ring-2 ring-blue-600 dark:ring-blue-400 shadow-sm'
                          : 'hover:opacity-95'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2 w-full">
                        <span className="text-xs font-bold leading-snug line-clamp-2">
                          {cell.topic}
                        </span>
                        <span className="text-sm font-black font-mono-num tabular-nums shrink-0">
                          %{cell.masteryPct}
                        </span>
                      </div>

                      <div className="flex items-center justify-between gap-2 text-[11px] font-mono-num w-full">
                        <span className={`font-bold ${cell.heatBand.accentTextClass}`}>
                          {cell.heatBand.label}
                        </span>
                        <span className="opacity-85">
                          {cell.correct}D · {cell.wrong}Y · {cell.blank}B
                          {cell.missingCount > 0 ? ` (${cell.missingCount} Eksik)` : ''}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div
          data-testid="heatmap-bar-chart-wrapper"
          className="w-full"
          style={{ height: barChartHeight }}
        >
          <ResponsiveContainer width="100%" height="100%">
            <BarChart
              data={barChartData}
              layout="vertical"
              margin={{ top: 6, right: 24, left: 10, bottom: 6 }}
            >
              <CartesianGrid
                strokeDasharray="3 3"
                horizontal={false}
                stroke="rgba(148,163,184,0.22)"
              />
              <XAxis
                type="number"
                domain={[0, 100]}
                tickFormatter={(v) => `%${v}`}
                tick={{ fontSize: 11, fill: 'var(--text-secondary)' }}
              />
              <YAxis
                type="category"
                dataKey="shortLabel"
                width={215}
                tick={{ fontSize: 11, fill: 'var(--text-primary)', fontWeight: 600 }}
              />
              <Tooltip
                content={<HeatmapBarTooltip />}
                cursor={{ fill: 'rgba(148,163,184,0.12)' }}
              />
              <Bar
                dataKey="masteryPct"
                name="Başarı Yüzdesi"
                radius={[0, 4, 4, 0]}
                barSize={20}
                onClick={(entry) => {
                  const id = (entry as unknown as { id?: string })?.id;
                  if (id) setSelectedCellId(id);
                }}
              >
                {barChartData.map((item) => (
                  <Cell
                    key={item.id}
                    fill={item.barHex}
                    className="cursor-pointer"
                  />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}

      {/* Selected Topic Quick Inspector Bar */}
      {selectedCell && (
        <div
          data-testid="heatmap-selected-detail"
          className="rounded-lg border p-3.5 flex flex-wrap items-center justify-between gap-3 surface-alt"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <div className="space-y-0.5 min-w-[220px]">
            <div className="text-[11px] font-bold font-mono-num" style={{ color: 'var(--text-secondary)' }}>
              {selectedCell.subject} · {selectedCell.gainCode} ·{' '}
              <span className={selectedCell.heatBand.accentTextClass}>
                {selectedCell.heatBand.label} (%{selectedCell.masteryPct})
              </span>
            </div>
            <div className="text-sm font-extrabold">{selectedCell.topic}</div>
            <div className="text-xs font-mono-num" style={{ color: 'var(--text-secondary)' }}>
              {selectedCell.total} Soru: {selectedCell.correct} Doğru ·{' '}
              <strong className="text-rose-600 dark:text-rose-400">
                {selectedCell.wrong} Yanlış
              </strong>{' '}
              · {selectedCell.blank} Boş · Toplam Eksik:{' '}
              <strong style={{ color: 'var(--text-primary)' }}>
                {selectedCell.missingCount} soru
              </strong>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {onSelectSubject && (
              <button
                type="button"
                onClick={() =>
                  onSelectSubject(
                    selectedSubject === selectedCell.subject
                      ? 'Tümü'
                      : selectedCell.subject
                  )
                }
                className="btn-3d-secondary px-3 py-1.5 rounded-md text-xs font-bold cursor-pointer"
              >
                {selectedSubject === selectedCell.subject
                  ? 'Tüm Dersleri Göster'
                  : `${selectedCell.subject} Matrisini Filtrele`}
              </button>
            )}
            {onScheduleRemedial && (
              <button
                type="button"
                data-testid="heatmap-schedule-remedial-btn"
                onClick={() => onScheduleRemedial(selectedCell.raw)}
                className="btn-3d px-3 py-1.5 rounded-md text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <CalendarPlus className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Bu Konu İçin Etüt Planla</span>
              </button>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
