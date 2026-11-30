import { useMemo } from 'react';
import {
  ArrowRight,
  Award,
  CalendarClock,
  CalendarDays,
  Camera,
  Plus,
  Trophy,
} from 'lucide-react';
import { ActiveTab, Institution, PrizeExamDefinition } from '../types/academy';
import { computeCountdownToNextPrizeExam } from '../utils/prizeExamCountdown';

interface PrizeExamCountdownWidgetProps {
  activeInstitution: Institution;
  prizeExams: PrizeExamDefinition[];
  onNavigate: (tab: ActiveTab) => void;
}

export function PrizeExamCountdownWidget({
  activeInstitution,
  prizeExams,
  onNavigate,
}: PrizeExamCountdownWidgetProps) {
  const summary = useMemo(
    () => computeCountdownToNextPrizeExam(prizeExams),
    [prizeExams]
  );

  const nextExam = summary.nextExam;

  return (
    <section
      data-testid="prize-exam-countdown-widget"
      aria-labelledby="prize-countdown-heading"
      className="surface-card rounded-xl p-5 border"
      style={{ borderColor: 'var(--border-subtle)' }}
    >
      {summary.status === 'empty' || !nextExam ? (
        <div
          data-testid="prize-countdown-empty"
          className="flex flex-col sm:flex-row sm:items-center justify-between gap-4"
        >
          <div className="flex items-start gap-3">
            <div
              className="w-11 h-11 rounded-xl flex items-center justify-center shrink-0 surface-alt border"
              style={{ borderColor: 'var(--border-subtle)' }}
            >
              <CalendarClock className="w-5 h-5" style={{ color: 'var(--accent-primary)' }} aria-hidden="true" />
            </div>
            <div>
              <h2 id="prize-countdown-heading" className="text-base font-extrabold leading-tight">
                Sonraki Ödüllü Denemeye Geri Sayım
              </h2>
              <p className="text-xs mt-1" style={{ color: 'var(--text-secondary)' }}>
                <strong>{activeInstitution.name}</strong> kurumunun ödüllü deneme listesinde yaklaşan bir sınav tanımlı değil. Haftalık Liste &amp; Kurum Sıralamaları ekranından tarih belirleyerek ödüllü deneme ekleyebilirsiniz.
              </p>
            </div>
          </div>

          <button
            type="button"
            data-testid="prize-countdown-create-btn"
            onClick={() => onNavigate('weekly')}
            className="btn-3d px-4 py-2.5 rounded-xl text-xs font-bold inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
            <span>Ödüllü / Planlı Deneme Oluştur</span>
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-center">
          {/* Countdown Counter Box */}
          <div
            className="lg:col-span-4 surface-alt rounded-xl p-4 border flex items-center gap-4"
            style={{
              borderColor:
                summary.status === 'past' ? 'var(--border-subtle)' : 'var(--accent-primary)',
            }}
          >
            <div
              className="w-12 h-12 rounded-xl flex items-center justify-center shrink-0"
              style={{
                backgroundColor:
                  summary.status === 'today'
                    ? 'var(--chart-3)'
                    : 'var(--accent-primary)',
                color: 'var(--accent-contrast)',
              }}
            >
              <Trophy className="w-6 h-6" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <div className="text-[11px] font-bold uppercase tracking-wide" style={{ color: 'var(--text-secondary)' }}>
                {summary.status === 'past'
                  ? 'Son Ödüllü Deneme'
                  : 'Sonraki Ödüllü Deneme'}
              </div>
              <div
                data-testid="prize-countdown-days"
                className="text-2xl sm:text-3xl font-display font-extrabold font-mono-num leading-tight mt-0.5"
                style={{
                  color:
                    summary.status === 'today'
                      ? 'var(--chart-3)'
                      : summary.status === 'upcoming'
                        ? 'var(--accent-primary)'
                        : 'var(--text-primary)',
                }}
              >
                {summary.status === 'today'
                  ? 'Bugün! (0 Gün)'
                  : summary.status === 'upcoming'
                    ? `${nextExam.daysRemaining} Gün Kaldı`
                    : `${Math.abs(nextExam.daysRemaining)} Gün Geçti`}
              </div>
              <div className="text-xs font-mono-num font-semibold mt-0.5 flex items-center gap-1.5" style={{ color: 'var(--text-secondary)' }}>
                <CalendarDays className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>Sınav Tarihi: {nextExam.formattedDate}</span>
              </div>
            </div>
          </div>

          {/* Exam Details */}
          <div className="lg:col-span-5 space-y-2 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 id="prize-countdown-heading" className="text-base font-extrabold leading-snug truncate">
                {nextExam.exam.title}
              </h2>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1.5 text-xs">
              <div className="flex items-center gap-1.5 min-w-0">
                <Award className="w-3.5 h-3.5 shrink-0 text-amber-500" aria-hidden="true" />
                <span className="truncate" style={{ color: 'var(--text-secondary)' }}>
                  Ödül: <strong style={{ color: 'var(--text-primary)' }}>{nextExam.exam.prizeDescription}</strong>
                </span>
              </div>
              <div className="truncate" style={{ color: 'var(--text-secondary)' }}>
                Sınıflar: <strong style={{ color: 'var(--text-primary)' }}>{nextExam.targetGradesLabel}</strong>
              </div>
              <div className="truncate" style={{ color: 'var(--text-secondary)' }}>
                Kaynak: <strong style={{ color: 'var(--text-primary)' }}>{nextExam.sourceLabel}</strong>
              </div>
              <div className="truncate" style={{ color: 'var(--text-secondary)' }}>
                Kurum &amp; Dönem: <strong style={{ color: 'var(--text-primary)' }}>{activeInstitution.name} · {nextExam.periodLabel}</strong>
              </div>
            </div>

            {summary.otherUpcomingExams.length > 0 && (
              <div
                data-testid="prize-countdown-next-queue"
                className="text-[11px] font-medium pt-1 border-t truncate"
                style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}
              >
                Takvimde +{summary.otherUpcomingExams.length} yaklaşan ödüllü deneme daha var: Sıradaki “{summary.otherUpcomingExams[0].exam.title}” ({summary.otherUpcomingExams[0].daysRemaining} gün kaldı)
              </div>
            )}
          </div>

          {/* Actions */}
          <div className="lg:col-span-3 flex flex-col sm:flex-row lg:flex-col gap-2 justify-end">
            <button
              type="button"
              data-testid="prize-countdown-omr-btn"
              onClick={() => onNavigate('omr')}
              className="btn-3d px-3.5 py-2.5 rounded-xl text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Camera className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Optik Okumaya Git</span>
            </button>
            <button
              type="button"
              data-testid="prize-countdown-manage-btn"
              onClick={() => onNavigate('weekly')}
              className="btn-3d-secondary px-3.5 py-2 rounded-xl text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <span>Planlı Denemeler (Ödüllü / Kurum / TG)</span>
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
