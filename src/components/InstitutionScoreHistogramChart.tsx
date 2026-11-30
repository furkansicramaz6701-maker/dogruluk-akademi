import { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { BarChart3 } from 'lucide-react';
import {
  findScoreHistogramBinLabel,
  InstitutionScoreAnalyticsSummary,
} from '../utils/institutionScoreAnalytics';

interface InstitutionScoreHistogramChartProps {
  summary: InstitutionScoreAnalyticsSummary;
  activeStudentName?: string;
  activeStudentScore?: number;
  hasLiveAnalysis?: boolean;
  onOpenOmr?: () => void;
  onOpenWeeklyList?: () => void;
}

const CLASS_PALETTE = [
  '#2563eb', // Cobalt Blue
  '#059669', // Emerald
  '#d97706', // Amber
  '#7c3aed', // Violet
  '#0891b2', // Cyan
  '#e11d48', // Rose
  '#4f46e5', // Indigo
  '#65a30d', // Lime
];

interface HistogramTooltipProps {
  active?: boolean;
  label?: string;
  payload?: Array<{
    name?: string;
    value?: number;
    color?: string;
    payload?: Record<string, string | number>;
  }>;
  mode: 'histogram' | 'class-avg';
}

function ScoreHistogramTooltip({
  active,
  label,
  payload,
  mode,
}: HistogramTooltipProps) {
  if (!active || !payload || payload.length === 0) return null;

  if (mode === 'class-avg') {
    const row = payload[0]?.payload;
    if (!row) return null;
    return (
      <div
        className="surface-card rounded-lg p-3 border text-xs space-y-1 shadow-lg"
        style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
      >
        <div className="font-extrabold">
          {label} ({row.studentCount} Öğrenci)
        </div>
        <div className="font-mono-num font-bold" style={{ color: 'var(--accent-primary)' }}>
          Sınıf Ort: {Number(row.avgScore).toFixed(1)} Puan · {Number(row.avgNet).toFixed(2)} Net
        </div>
        <div className="font-mono-num text-[11px]" style={{ color: 'var(--text-secondary)' }}>
          Başarı Ort: %{row.avgSuccessPct} · En Yüksek: {Number(row.highestScore).toFixed(1)} Puan
        </div>
      </div>
    );
  }

  const totalInBin = payload.reduce(
    (acc, item) => acc + (typeof item.value === 'number' ? item.value : 0),
    0
  );

  return (
    <div
      className="surface-card rounded-lg p-3 border text-xs space-y-1.5 shadow-lg min-w-[180px]"
      style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
    >
      <div className="font-extrabold">
        {label} Puan Aralığı · {totalInBin} Öğrenci
      </div>
      <div className="space-y-1">
        {payload.map((entry) => (
          <div
            key={String(entry.name)}
            className="flex items-center justify-between gap-4 font-mono-num text-[11px]"
          >
            <span className="flex items-center gap-1.5 font-semibold">
              <span
                className="inline-block w-2.5 h-2.5 rounded-sm shrink-0"
                style={{ backgroundColor: entry.color || '#2563eb' }}
                aria-hidden="true"
              />
              {entry.name}
            </span>
            <span className="font-bold">{entry.value ?? 0} öğrenci</span>
          </div>
        ))}
      </div>
    </div>
  );
}

export function InstitutionScoreHistogramChart({
  summary,
  activeStudentName,
  activeStudentScore,
  hasLiveAnalysis = false,
  onOpenOmr,
  onOpenWeeklyList,
}: InstitutionScoreHistogramChartProps) {
  const [chartMode, setChartMode] = useState<'histogram' | 'class-avg'>('histogram');
  const [selectedClassFilter, setSelectedClassFilter] = useState<string>('Tümü');

  const visibleClassNames = useMemo(() => {
    if (selectedClassFilter === 'Tümü') return summary.classroomNames;
    return summary.classroomNames.filter((c) => c === selectedClassFilter);
  }, [summary.classroomNames, selectedClassFilter]);

  const activeStudentBinLabel = useMemo(() => {
    if (!hasLiveAnalysis || typeof activeStudentScore !== 'number') return null;
    return findScoreHistogramBinLabel(activeStudentScore, summary.maxScoreScale);
  }, [hasLiveAnalysis, activeStudentScore, summary.maxScoreScale]);

  const filteredClassAvgData = useMemo(() => {
    if (selectedClassFilter === 'Tümü') return summary.classroomAvgChartData;
    return summary.classroomAvgChartData.filter(
      (c) => c.classroom === selectedClassFilter
    );
  }, [summary.classroomAvgChartData, selectedClassFilter]);

  return (
    <section
      data-testid="institution-score-histogram-section"
      aria-labelledby="institution-score-histogram-title"
      className="surface-card rounded-xl p-5 border space-y-4"
      style={{ borderColor: 'var(--border-subtle)' }}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <BarChart3
              className="w-4 h-4 shrink-0"
              style={{ color: 'var(--accent-primary)' }}
              aria-hidden="true"
            />
            <h3 id="institution-score-histogram-title" className="text-base font-extrabold">
              Kurum Puan Dağılımı Histogramı (Sınıf Bazlı Karşılaştırma)
            </h3>
          </div>
          <p className="text-xs mt-1" style={{ color: 'var(--text-secondary)' }}>
            {summary.totalStudents > 0 ? (
              <>
                {summary.totalStudents} öğrenci · {summary.totalClassrooms} sınıf · Kurum Ort:{' '}
                <strong className="font-mono-num">{summary.institutionAvgScore.toFixed(1)}</strong> Puan
                {summary.topClassroom && (
                  <>
                    {' '}· En Yüksek Sınıf Ort:{' '}
                    <strong className="font-mono-num">
                      {summary.topClassroom.classroom} ({summary.topClassroom.avgScore.toFixed(1)} P)
                    </strong>
                  </>
                )}
                {hasLiveAnalysis && activeStudentName && activeStudentBinLabel && (
                  <>
                    {' '}· {activeStudentName}:{' '}
                    <strong className="font-mono-num">{activeStudentBinLabel}</strong> aralığında
                  </>
                )}
              </>
            ) : (
              'Tüm kurum öğrencilerinin puan aralıklarına göre sınıf bazlı karşılaştırmalı dağılımı'
            )}
          </p>
        </div>

        {summary.totalStudents > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            <div
              className="inline-flex items-center gap-1 p-1 rounded-lg surface-alt border"
              style={{ borderColor: 'var(--border-subtle)' }}
              role="group"
              aria-label="Histogram görünüm modu"
            >
              <button
                type="button"
                data-testid="histogram-mode-distribution-btn"
                onClick={() => setChartMode('histogram')}
                className={`px-3 py-1.5 rounded-md text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                  chartMode === 'histogram'
                    ? 'bg-blue-600 text-white shadow-sm'
                    : 'hover:opacity-80'
                }`}
              >
                Puan Aralığı Histogramı
              </button>
              <button
                type="button"
                data-testid="histogram-mode-classavg-btn"
                onClick={() => setChartMode('class-avg')}
                className={`px-3 py-1.5 rounded-md text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                  chartMode === 'class-avg'
                    ? 'bg-blue-600 text-white shadow-sm'
                    : 'hover:opacity-80'
                }`}
              >
                Sınıf Ortalamaları
              </button>
            </div>
          </div>
        )}
      </div>

      {summary.totalStudents === 0 ? (
        <div
          data-testid="institution-histogram-empty"
          className="surface-alt rounded-xl p-6 text-center space-y-2.5 border"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <div className="text-sm font-bold">
            Kurum Puan Dağılımı İçin Henüz Kayıtlı Öğrenci Puanı Yok
          </div>
          <p className="text-xs max-w-lg mx-auto" style={{ color: 'var(--text-secondary)' }}>
            Optik Okuma (OMR) ekranından tekli veya çoklu optik yüklediğinizde ya da Haftalık Liste puanlarını girdiğinizde sınıflara göre puan dağılım histogramı burada otomatik çizilir.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
            {onOpenOmr && (
              <button
                type="button"
                onClick={onOpenOmr}
                className="btn-3d px-3.5 py-2 rounded-lg text-xs font-bold cursor-pointer whitespace-nowrap"
              >
                Optik Okumaya Git
              </button>
            )}
            {onOpenWeeklyList && (
              <button
                type="button"
                onClick={onOpenWeeklyList}
                className="btn-3d-secondary px-3.5 py-2 rounded-lg text-xs font-bold cursor-pointer whitespace-nowrap"
              >
                Haftalık Listeyi Aç
              </button>
            )}
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          {summary.classroomNames.length > 1 && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs font-semibold mr-1" style={{ color: 'var(--text-secondary)' }}>
                Sınıf Filtresi:
              </span>
              <button
                type="button"
                onClick={() => setSelectedClassFilter('Tümü')}
                className={`px-2.5 py-1 rounded-md text-xs font-bold whitespace-nowrap cursor-pointer border transition-colors ${
                  selectedClassFilter === 'Tümü'
                    ? 'bg-blue-600 text-white border-blue-600'
                    : 'surface-alt'
                }`}
                style={
                  selectedClassFilter !== 'Tümü'
                    ? { borderColor: 'var(--border-subtle)' }
                    : undefined
                }
              >
                Tüm Sınıflar ({summary.totalClassrooms})
              </button>
              {summary.classroomNames.map((clsName, idx) => {
                const isSelected = selectedClassFilter === clsName;
                const dotColor = CLASS_PALETTE[idx % CLASS_PALETTE.length];
                return (
                  <button
                    key={clsName}
                    type="button"
                    onClick={() => setSelectedClassFilter(clsName)}
                    className={`px-2.5 py-1 rounded-md text-xs font-bold whitespace-nowrap cursor-pointer border inline-flex items-center gap-1.5 transition-colors ${
                      isSelected ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900' : 'surface-alt'
                    }`}
                    style={!isSelected ? { borderColor: 'var(--border-subtle)' } : undefined}
                  >
                    <span
                      className="inline-block w-2 h-2 rounded-sm shrink-0"
                      style={{ backgroundColor: dotColor }}
                      aria-hidden="true"
                    />
                    <span>{clsName}</span>
                  </button>
                );
              })}
            </div>
          )}

          <div
            className="w-full h-72"
            data-testid="institution-score-histogram-chart-container"
          >
            <ResponsiveContainer width="100%" height="100%">
              {chartMode === 'histogram' ? (
                <BarChart
                  data={summary.histogramBins}
                  margin={{ top: 14, right: 20, left: 4, bottom: 8 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(148, 163, 184, 0.25)" />
                  <XAxis
                    dataKey="label"
                    tick={{ fontSize: 11, fill: 'var(--text-secondary)' }}
                    axisLine={{ stroke: 'rgba(148, 163, 184, 0.35)' }}
                    tickLine={false}
                  />
                  <YAxis
                    allowDecimals={false}
                    tick={{ fontSize: 11, fill: 'var(--text-secondary)' }}
                    axisLine={false}
                    tickLine={false}
                    width={36}
                    label={{
                      value: 'Öğrenci',
                      angle: -90,
                      position: 'insideLeft',
                      style: { fontSize: 10, fill: 'var(--text-secondary)' },
                    }}
                  />
                  <Tooltip
                    content={<ScoreHistogramTooltip mode="histogram" />}
                    cursor={{ fill: 'rgba(148, 163, 184, 0.12)' }}
                  />
                  <Legend wrapperStyle={{ fontSize: '12px', paddingTop: '6px' }} />
                  {activeStudentBinLabel && (
                    <ReferenceLine
                      x={activeStudentBinLabel}
                      stroke="#d97706"
                      strokeDasharray="4 4"
                      strokeWidth={2}
                      label={{
                        value: 'Aktif Öğrenci',
                        position: 'top',
                        fill: '#d97706',
                        fontSize: 10,
                        fontWeight: 700,
                      }}
                    />
                  )}
                  {visibleClassNames.map((clsName) => {
                    const colorIdx = summary.classroomNames.indexOf(clsName);
                    return (
                      <Bar
                        key={clsName}
                        dataKey={clsName}
                        name={clsName}
                        fill={CLASS_PALETTE[Math.max(0, colorIdx) % CLASS_PALETTE.length]}
                        radius={[6, 6, 0, 0]}
                        maxBarSize={42}
                      />
                    );
                  })}
                </BarChart>
              ) : (
                <BarChart
                  data={filteredClassAvgData}
                  margin={{ top: 14, right: 20, left: 4, bottom: 8 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(148, 163, 184, 0.25)" />
                  <XAxis
                    dataKey="classroom"
                    tick={{ fontSize: 11, fill: 'var(--text-secondary)' }}
                    axisLine={{ stroke: 'rgba(148, 163, 184, 0.35)' }}
                    tickLine={false}
                  />
                  <YAxis
                    domain={[0, summary.maxScoreScale]}
                    tick={{ fontSize: 11, fill: 'var(--text-secondary)' }}
                    axisLine={false}
                    tickLine={false}
                    width={42}
                  />
                  <Tooltip
                    content={<ScoreHistogramTooltip mode="class-avg" />}
                    cursor={{ fill: 'rgba(148, 163, 184, 0.12)' }}
                  />
                  <Legend wrapperStyle={{ fontSize: '12px', paddingTop: '6px' }} />
                  <ReferenceLine
                    y={summary.institutionAvgScore}
                    stroke="#059669"
                    strokeDasharray="4 4"
                    strokeWidth={2}
                    label={{
                      value: `Kurum Ort: ${summary.institutionAvgScore.toFixed(1)}`,
                      position: 'insideTopRight',
                      fill: '#059669',
                      fontSize: 11,
                      fontWeight: 700,
                    }}
                  />
                  <Bar
                    dataKey="avgScore"
                    name="Sınıf Ortalama Puan"
                    fill="#2563eb"
                    radius={[6, 6, 0, 0]}
                    maxBarSize={46}
                  />
                  <Bar
                    dataKey="highestScore"
                    name="Sınıf En Yüksek Puan"
                    fill="#f59e0b"
                    radius={[6, 6, 0, 0]}
                    maxBarSize={46}
                  />
                </BarChart>
              )}
            </ResponsiveContainer>
          </div>
        </div>
      )}
    </section>
  );
}
