import { useMemo } from 'react';
import {
  CartesianGrid,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { TrendingDown, TrendingUp } from 'lucide-react';
import { ExamAnalysisResult, PersistedExamRecord } from '../types/academy';
import {
  buildLast5ExamsChartData,
  Last5ExamPoint,
} from '../utils/studentLast5History';

interface StudentLast5LineChartProps {
  examHistory: PersistedExamRecord[];
  analysis: ExamAnalysisResult;
  hasLiveAnalysis: boolean;
  examTitle: string;
  examDate?: string;
  publisherName?: string;
  onOpenOmr?: () => void;
}

interface ChartTooltipProps {
  active?: boolean;
  payload?: Array<{ payload: Last5ExamPoint }>;
}

function Last5CustomTooltip({ active, payload }: ChartTooltipProps) {
  if (!active || !payload || payload.length === 0) return null;
  const pt = payload[0].payload;
  return (
    <div
      className="surface-card rounded-lg p-3 border text-xs space-y-1 shadow-lg"
      style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
    >
      <div className="font-extrabold">
        {pt.indexLabel} · {pt.examTitle}
      </div>
      <div className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
        {pt.date} · {pt.publisherLabel}
      </div>
      <div className="font-mono-num font-bold pt-1" style={{ color: 'var(--accent-primary)' }}>
        {pt.net.toFixed(2)} Net · {pt.score.toFixed(1)} Puan
      </div>
      <div className="font-mono-num text-[11px]" style={{ color: 'var(--text-secondary)' }}>
        {pt.correct}D / {pt.wrong}Y / {pt.blank}B ({pt.totalQuestions} Soru)
      </div>
    </div>
  );
}

export function StudentLast5LineChart({
  examHistory,
  analysis,
  hasLiveAnalysis,
  examTitle,
  examDate,
  publisherName,
  onOpenOmr,
}: StudentLast5LineChartProps) {
  const summary = useMemo(
    () =>
      buildLast5ExamsChartData(
        examHistory,
        {
          studentNumber: analysis.studentNumber,
          studentName: analysis.studentName,
        },
        hasLiveAnalysis
          ? {
              hasLiveAnalysis,
              analysis,
              examTitle,
              examDate: examDate || new Date().toLocaleDateString('tr-TR'),
              publisherName,
            }
          : undefined
      ),
    [examHistory, analysis, hasLiveAnalysis, examTitle, examDate, publisherName]
  );

  const deltaPositive = summary.netDeltaFirstToLast >= 0;

  return (
    <section
      data-testid="reports-last5-line-chart"
      aria-labelledby="last5-line-chart-title"
      className="surface-card rounded-xl p-5 border space-y-4"
      style={{ borderColor: 'var(--border-subtle)' }}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            {deltaPositive ? (
              <TrendingUp className="w-4 h-4 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
            ) : (
              <TrendingDown className="w-4 h-4 text-rose-600 dark:text-rose-400" aria-hidden="true" />
            )}
            <h3 id="last5-line-chart-title" className="text-base font-extrabold">
              Son 5 Deneme Net Değişimi (Çizgi Grafik)
            </h3>
          </div>
          <p className="text-xs mt-0.5" style={{ color: 'var(--text-secondary)' }}>
            {analysis.studentName
              ? `${analysis.studentName} için kayıtlı sınav geçmişinden (${summary.totalRecordedForStudent} deneme) dinamik olarak oluşturulur`
              : 'Öğrencinin geçmiş deneme kayıtlarından dinamik net eğrisi'}
          </p>
        </div>

        {summary.points.length > 0 && (
          <div className="grid grid-cols-3 gap-2 text-right">
            <div className="surface-alt rounded-lg px-3 py-1.5 border" style={{ borderColor: 'var(--border-subtle)' }}>
              <div className="text-[10px] font-bold uppercase" style={{ color: 'var(--text-secondary)' }}>
                Son Net
              </div>
              <div className="text-sm font-extrabold font-mono-num" style={{ color: 'var(--accent-primary)' }}>
                {summary.latestNet.toFixed(2)}
              </div>
            </div>
            <div className="surface-alt rounded-lg px-3 py-1.5 border" style={{ borderColor: 'var(--border-subtle)' }}>
              <div className="text-[10px] font-bold uppercase" style={{ color: 'var(--text-secondary)' }}>
                5 Deneme Ort.
              </div>
              <div className="text-sm font-extrabold font-mono-num">
                {summary.avg5Net.toFixed(2)}
              </div>
            </div>
            <div className="surface-alt rounded-lg px-3 py-1.5 border" style={{ borderColor: 'var(--border-subtle)' }}>
              <div className="text-[10px] font-bold uppercase" style={{ color: 'var(--text-secondary)' }}>
                Net Değişimi
              </div>
              <div
                className={`text-sm font-extrabold font-mono-num ${
                  deltaPositive
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-rose-600 dark:text-rose-400'
                }`}
              >
                {deltaPositive ? '+' : ''}
                {summary.netDeltaFirstToLast.toFixed(2)}
              </div>
            </div>
          </div>
        )}
      </div>

      {summary.points.length === 0 ? (
        <div
          data-testid="reports-last5-empty"
          className="surface-alt rounded-xl p-6 text-center space-y-2 border"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <div className="text-xs font-extrabold">
            Son 5 Deneme Net Grafiği İçin Henüz Kayıtlı Sınav Yok
          </div>
          <p className="text-[11px] max-w-md mx-auto" style={{ color: 'var(--text-secondary)' }}>
            Optik Okuma (OMR) ile öğrenci denemelerini okuttukça son 5 denemeye ait net değişim eğrisi burada otomatik çizilir.
          </p>
          {onOpenOmr && (
            <button
              type="button"
              onClick={onOpenOmr}
              className="btn-3d px-3.5 py-2 rounded-lg text-xs font-bold cursor-pointer"
            >
              Optik Okuma Başlat
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-3">
          <div className="w-full h-64" data-testid="reports-last5-chart-container">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart
                data={summary.points}
                margin={{ top: 12, right: 20, left: 4, bottom: 8 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(148, 163, 184, 0.25)" />
                <XAxis
                  dataKey="shortTitle"
                  tick={{ fontSize: 11, fill: 'var(--text-secondary)' }}
                  axisLine={{ stroke: 'rgba(148, 163, 184, 0.35)' }}
                  tickLine={false}
                />
                <YAxis
                  domain={[summary.minDomain, summary.maxDomain]}
                  tick={{ fontSize: 11, fill: 'var(--text-secondary)' }}
                  axisLine={false}
                  tickLine={false}
                  width={36}
                />
                <Tooltip content={<Last5CustomTooltip />} />
                {summary.points.length >= 2 && (
                  <ReferenceLine
                    y={summary.avg5Net}
                    stroke="#0d9488"
                    strokeDasharray="4 4"
                    label={{
                      value: `Ort: ${summary.avg5Net.toFixed(1)}`,
                      position: 'insideTopRight',
                      fill: '#0d9488',
                      fontSize: 11,
                      fontWeight: 700,
                    }}
                  />
                )}
                <Line
                  type="monotone"
                  dataKey="net"
                  name="Net"
                  stroke="var(--accent-primary, #2563eb)"
                  strokeWidth={3}
                  dot={{ r: 5, strokeWidth: 2, fill: '#ffffff', stroke: 'var(--accent-primary, #2563eb)' }}
                  activeDot={{ r: 7, fill: 'var(--accent-primary, #2563eb)' }}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2">
            {summary.points.map((pt) => (
              <div
                key={pt.id}
                className="surface-alt rounded-lg px-3 py-2 border text-xs flex flex-col justify-between gap-0.5"
                style={{ borderColor: 'var(--border-subtle)' }}
              >
                <div className="font-bold truncate" title={pt.examTitle}>
                  {pt.indexLabel}: {pt.examTitle}
                </div>
                <div className="text-[10px] truncate" style={{ color: 'var(--text-secondary)' }}>
                  {pt.date} · {pt.publisherLabel}
                </div>
                <div className="font-mono-num font-extrabold" style={{ color: 'var(--accent-primary)' }}>
                  {pt.net.toFixed(2)} Net · {pt.score.toFixed(1)} Puan
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
