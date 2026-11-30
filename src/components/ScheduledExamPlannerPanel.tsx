import { FormEvent, useMemo, useState } from 'react';
import {
  ArrowRight,
  Award,
  Building2,
  Calendar,
  CalendarPlus,
  Check,
  Clock,
  Globe2,
  ListChecks,
  Plus,
  Trash2,
} from 'lucide-react';
import { getGradeProfile, GRADE_PROFILES } from '../data/curriculum';
import {
  BookletDistributionPattern,
  ExamSourceMode,
  GradeLevelId,
  Institution,
  ScheduledExamCategory,
  ScheduledExamPlan,
} from '../types/academy';
import { formatIsoDateToTurkish } from '../utils/prizeExamCountdown';
import {
  buildScheduledCategoryCounts,
  computeDaysUntilIsoDate,
  DEFAULT_MULTI_GRADES_3_TO_8,
  extractScheduledMonths,
  filterAndSortScheduledExams,
  formatScheduledGradesLabel,
  formatTurkishDateWithWeekday,
  getQuickScheduledDatePresets,
  normalizeScheduledGrades,
  SCHEDULED_EXAM_CATEGORY_LABELS,
  toggleScheduledGrade,
} from '../utils/scheduledExams';

interface ScheduledExamPlannerPanelProps {
  activeInstitution: Institution;
  scheduledExams: ScheduledExamPlan[];
  onCreateScheduledExam: (
    plan: ScheduledExamPlan,
    options?: { syncToCalendar?: boolean; syncToPrizeList?: boolean }
  ) => void;
  onDeleteScheduledExam: (id: string) => void;
  onOpenScheduledExamInOmr: (plan: ScheduledExamPlan) => void;
}

const CATEGORY_BADGE_STYLES: Record<
  ScheduledExamCategory,
  { border: string; text: string; bg: string }
> = {
  odullu: {
    border: 'rgba(245, 158, 11, 0.45)',
    text: '#d97706',
    bg: 'rgba(245, 158, 11, 0.1)',
  },
  kurum: {
    border: 'rgba(37, 99, 235, 0.45)',
    text: 'var(--accent-primary)',
    bg: 'rgba(37, 99, 235, 0.1)',
  },
  tg: {
    border: 'rgba(124, 58, 237, 0.45)',
    text: '#7c3aed',
    bg: 'rgba(124, 58, 237, 0.1)',
  },
  haftalik: {
    border: 'rgba(16, 185, 129, 0.45)',
    text: '#059669',
    bg: 'rgba(16, 185, 129, 0.1)',
  },
};

export function ScheduledExamPlannerPanel({
  activeInstitution,
  scheduledExams,
  onCreateScheduledExam,
  onDeleteScheduledExam,
  onOpenScheduledExamInOmr,
}: ScheduledExamPlannerPanelProps) {
  const quickDates = useMemo(() => getQuickScheduledDatePresets(), []);

  const [showCreator, setShowCreator] = useState<boolean>(false);
  const [categoryFilter, setCategoryFilter] = useState<'all' | ScheduledExamCategory>('all');
  const [monthFilter, setMonthFilter] = useState<string>('all');
  const [gradeFilter, setGradeFilter] = useState<'all' | GradeLevelId>('all');

  // Form states
  const [category, setCategory] = useState<ScheduledExamCategory>('odullu');
  const [title, setTitle] = useState<string>('');
  const [examDateIso, setExamDateIso] = useState<string>(() => quickDates[0]?.isoDate || '');
  const [selectedGrades, setSelectedGrades] = useState<GradeLevelId[]>(DEFAULT_MULTI_GRADES_3_TO_8);
  const [sourceMode, setSourceMode] = useState<ExamSourceMode>('kurum');
  const [publisherName, setPublisherName] = useState<string>('');
  const [bookletMode, setBookletMode] = useState<BookletDistributionPattern>('ABCD');
  const [questionCount, setQuestionCount] = useState<number>(50);
  const [prizeDescription, setPrizeDescription] = useState<string>('Derece Ödülü & Başarı Belgesi');
  const [syncToCalendar, setSyncToCalendar] = useState<boolean>(true);
  const [syncToPrizeList, setSyncToPrizeList] = useState<boolean>(true);

  const counts = useMemo(() => buildScheduledCategoryCounts(scheduledExams), [scheduledExams]);
  const months = useMemo(() => extractScheduledMonths(scheduledExams), [scheduledExams]);

  const displayedPlans = useMemo(
    () =>
      filterAndSortScheduledExams(scheduledExams, {
        categoryFilter,
        monthFilter,
        gradeFilter,
      }),
    [scheduledExams, categoryFilter, monthFilter, gradeFilter]
  );

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const cleanTitle =
      title.trim() ||
      `${formatTurkishDateWithWeekday(examDateIso)} ${SCHEDULED_EXAM_CATEGORY_LABELS[category]}`;
    const orderedGrades = normalizeScheduledGrades(
      selectedGrades.length > 0 ? selectedGrades : DEFAULT_MULTI_GRADES_3_TO_8
    );
    const id = `plan-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const plan: ScheduledExamPlan = {
      id,
      institutionId: activeInstitution.id,
      title: cleanTitle,
      category,
      examDate: examDateIso,
      grades: orderedGrades,
      sourceMode,
      publisherName: sourceMode === 'farkli-yayin' ? publisherName.trim() || undefined : undefined,
      bookletMode,
      questionCount: Math.max(10, Math.min(120, Number(questionCount) || 50)),
      prizeDescription:
        category === 'odullu' ? prizeDescription.trim() || 'Derece Başarı Ödülü' : undefined,
      linkedPrizeExamId:
        category === 'odullu' && syncToPrizeList ? `prize-${id}` : undefined,
      createdAt: new Date().toISOString(),
    };

    onCreateScheduledExam(plan, {
      syncToCalendar,
      syncToPrizeList: category === 'odullu' && syncToPrizeList,
    });

    setTitle('');
    setShowCreator(false);
    setCategoryFilter('all');
    setMonthFilter('all');
  };

  return (
    <section
      id="scheduled-exam-planner-panel"
      data-testid="scheduled-exam-planner-panel"
      aria-labelledby="scheduled-planner-title"
      className="surface-card rounded-xl p-5 space-y-4 border"
      style={{ borderColor: 'var(--border-subtle)' }}
    >
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-2.5">
          <CalendarPlus
            className="w-5 h-5 mt-0.5 shrink-0"
            style={{ color: 'var(--accent-primary)' }}
            aria-hidden="true"
          />
          <div>
            <h3 id="scheduled-planner-title" className="text-base font-extrabold leading-tight">
              İleri Tarihli Deneme Planlayıcı &amp; Kategori Paneli (Ödüllü · Kurum · TG · Haftalık)
            </h3>
            <p className="text-xs mt-0.5" style={{ color: 'var(--text-secondary)' }}>
              Aralık veya Ocak gibi gelecek aylar için şimdiden 3–8. sınıflara toplu deneme planlayın;{' '}
              <strong style={{ color: 'var(--text-primary)' }}>Ödüllü, Kurum, Türkiye Geneli (TG)</strong> ve{' '}
              <strong style={{ color: 'var(--text-primary)' }}>Haftalık</strong> seçenekleriyle filtreleyip yönetin.
            </p>
          </div>
        </div>

        <button
          type="button"
          data-testid="toggle-scheduled-exam-creator-btn"
          onClick={() => setShowCreator((v) => !v)}
          className="btn-3d px-3.5 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5" aria-hidden="true" />
          <span>{showCreator ? 'Planlama Formunu Kapat' : 'İleri Tarihli Deneme Oluştur'}</span>
        </button>
      </div>

      {/* Creator Form */}
      {showCreator && (
        <form
          onSubmit={handleSubmit}
          data-testid="scheduled-exam-creator-form"
          className="surface-alt rounded-xl p-4 border space-y-4"
          style={{ borderColor: 'var(--accent-primary)' }}
        >
          {/* Step 1: Category Picker */}
          <div className="space-y-1.5">
            <div className="text-xs font-extrabold" style={{ color: 'var(--text-secondary)' }}>
              1. Deneme Türü / Kategori Seçin
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2" role="group" aria-label="Deneme kategorisi">
              {(
                [
                  { id: 'odullu' as const, label: 'Ödüllü Deneme', icon: Award },
                  { id: 'kurum' as const, label: 'Kurum Denemesi', icon: Building2 },
                  { id: 'tg' as const, label: 'TG (Türkiye Geneli)', icon: Globe2 },
                  { id: 'haftalik' as const, label: 'Haftalık Deneme', icon: ListChecks },
                ]
              ).map((opt) => {
                const Icon = opt.icon;
                const active = category === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    data-testid={`scheduled-cat-pick-${opt.id}`}
                    aria-pressed={active}
                    onClick={() => {
                      setCategory(opt.id);
                      if (opt.id === 'tg') {
                        setSourceMode('farkli-yayin');
                      }
                    }}
                    className={`px-3 py-2 rounded-xl text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer ${
                      active ? 'btn-3d' : 'btn-3d-secondary'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span>{opt.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Step 2: Title, Date, Quick Date Shortcuts */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-end">
            <label className="lg:col-span-5 block text-xs font-semibold">
              <span style={{ color: 'var(--text-secondary)' }}>Deneme Başlığı</span>
              <input
                type="text"
                data-testid="scheduled-exam-title-input"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder={`Örn: ${formatTurkishDateWithWeekday(examDateIso)} ${SCHEDULED_EXAM_CATEGORY_LABELS[category]}`}
                className="mt-1 w-full rounded-lg px-3 py-2 text-xs surface-card border font-semibold"
                style={{ borderColor: 'var(--border-subtle)' }}
              />
            </label>

            <label className="lg:col-span-3 block text-xs font-semibold">
              <span style={{ color: 'var(--text-secondary)' }}>
                Sınav Tarihi ({formatTurkishDateWithWeekday(examDateIso)})
              </span>
              <input
                type="date"
                required
                data-testid="scheduled-exam-date-input"
                value={examDateIso}
                onChange={(e) => setExamDateIso(e.target.value)}
                className="mt-1 w-full rounded-lg px-2.5 py-2 text-xs surface-card border font-mono-num font-bold"
                style={{ borderColor: 'var(--border-subtle)' }}
              />
            </label>

            <div className="lg:col-span-2 block text-xs font-semibold">
              <span style={{ color: 'var(--text-secondary)' }}>Yayın Kaynağı</span>
              <div className="mt-1 grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  data-testid="scheduled-source-kurum-btn"
                  onClick={() => setSourceMode('kurum')}
                  className={`py-2 px-2 rounded-lg text-xs font-bold cursor-pointer ${
                    sourceMode === 'kurum' ? 'btn-3d' : 'btn-3d-secondary'
                  }`}
                >
                  Kurum
                </button>
                <button
                  type="button"
                  data-testid="scheduled-source-external-btn"
                  onClick={() => setSourceMode('farkli-yayin')}
                  className={`py-2 px-2 rounded-lg text-xs font-bold cursor-pointer ${
                    sourceMode === 'farkli-yayin' ? 'btn-3d' : 'btn-3d-secondary'
                  }`}
                >
                  Farklı Yayın
                </button>
              </div>
            </div>

            <label className="lg:col-span-2 block text-xs font-semibold">
              <span style={{ color: 'var(--text-secondary)' }}>Soru &amp; Kitapçık</span>
              <div className="mt-1 flex items-center gap-1.5">
                <input
                  type="number"
                  min={10}
                  max={120}
                  value={questionCount}
                  onChange={(e) => setQuestionCount(Number(e.target.value) || 50)}
                  aria-label="Planlı deneme soru sayısı"
                  className="w-16 rounded-lg px-2 py-2 text-xs surface-card border font-mono-num font-bold text-center"
                  style={{ borderColor: 'var(--border-subtle)' }}
                />
                <select
                  value={bookletMode}
                  onChange={(e) => setBookletMode(e.target.value as BookletDistributionPattern)}
                  aria-label="Planlı deneme kitapçık düzeni"
                  className="flex-1 rounded-lg px-2 py-2 text-xs surface-card border font-bold"
                  style={{ borderColor: 'var(--border-subtle)' }}
                >
                  <option value="ABCD">A-B-C-D</option>
                  <option value="AB">A-B</option>
                  <option value="A">Tek A</option>
                </select>
              </div>
            </label>
          </div>

          {/* Quick Date Shortcuts (5 Aralık Cumartesi, Ocak Planı vb.) */}
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] font-bold mr-1 flex items-center gap-1" style={{ color: 'var(--text-secondary)' }}>
              <Calendar className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Hızlı Tarih Seç:</span>
            </span>
            {quickDates.map((qd) => (
              <button
                key={qd.id}
                type="button"
                data-testid={`scheduled-quick-date-${qd.id}`}
                onClick={() => setExamDateIso(qd.isoDate)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer ${
                  examDateIso === qd.isoDate ? 'btn-3d' : 'btn-3d-secondary'
                }`}
              >
                {qd.label}
              </button>
            ))}
          </div>

          {/* Optional External Publisher & Prize fields */}
          {(sourceMode === 'farkli-yayin' || category === 'odullu') && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {sourceMode === 'farkli-yayin' && (
                <label className="block text-xs font-semibold">
                  <span style={{ color: 'var(--text-secondary)' }}>Yayın Adı (Özdebir, Töder, Hız...)</span>
                  <input
                    type="text"
                    data-testid="scheduled-publisher-input"
                    value={publisherName}
                    onChange={(e) => setPublisherName(e.target.value)}
                    placeholder="Örn: Özdebir, Töder, Hız Yayınları..."
                    className="mt-1 w-full rounded-lg px-3 py-2 text-xs surface-card border font-semibold"
                    style={{ borderColor: 'var(--border-subtle)' }}
                  />
                </label>
              )}

              {category === 'odullu' && (
                <label className="block text-xs font-semibold">
                  <span style={{ color: 'var(--text-secondary)' }}>Ödül Açıklaması</span>
                  <input
                    type="text"
                    data-testid="scheduled-prize-desc-input"
                    value={prizeDescription}
                    onChange={(e) => setPrizeDescription(e.target.value)}
                    placeholder="Örn: 1.ye Tablet, 2-3.ye Başarı Bursu..."
                    className="mt-1 w-full rounded-lg px-3 py-2 text-xs surface-card border font-semibold"
                    style={{ borderColor: 'var(--border-subtle)' }}
                  />
                </label>
              )}
            </div>
          )}

          {/* Step 3: Multi-Grade Toggle Buttons (3-4-5-6-7-8...) */}
          <div className="surface-card rounded-xl p-3 border space-y-2.5" style={{ borderColor: 'var(--border-subtle)' }}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-extrabold">
                2. Katılacak Sınıfları Seçin (3–4–5–6–7–8 ve Diğer Düzeyler)
              </div>
              <div
                className="text-xs font-mono-num font-bold"
                style={{ color: 'var(--accent-primary)' }}
                data-testid="scheduled-selected-grades-summary"
              >
                {formatScheduledGradesLabel(selectedGrades)}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Planlı deneme çoklu sınıf seçimi">
              <button
                type="button"
                data-testid="scheduled-grade-preset-3-8"
                onClick={() => setSelectedGrades(DEFAULT_MULTI_GRADES_3_TO_8)}
                className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold cursor-pointer ${
                  selectedGrades.length === 6 &&
                  DEFAULT_MULTI_GRADES_3_TO_8.every((g) => selectedGrades.includes(g))
                    ? 'btn-3d'
                    : 'btn-3d-secondary'
                }`}
              >
                3–8. Sınıflar Tümü
              </button>
              <button
                type="button"
                data-testid="scheduled-grade-preset-5-8"
                onClick={() => setSelectedGrades(['5', '6', '7', '8'])}
                className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold cursor-pointer ${
                  selectedGrades.length === 4 &&
                  ['5', '6', '7', '8'].every((g) => selectedGrades.includes(g as GradeLevelId))
                    ? 'btn-3d'
                    : 'btn-3d-secondary'
                }`}
              >
                5–8. Sınıflar
              </button>
              <span className="h-4 w-px mx-1" style={{ backgroundColor: 'var(--border-subtle)' }} aria-hidden="true" />
              {GRADE_PROFILES.map((gp) => {
                const isSelected = selectedGrades.includes(gp.id);
                return (
                  <button
                    key={gp.id}
                    type="button"
                    data-testid={`scheduled-grade-toggle-${gp.id}`}
                    aria-pressed={isSelected}
                    onClick={() => setSelectedGrades((prev) => toggleScheduledGrade(prev, gp.id))}
                    className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer ${
                      isSelected ? 'btn-3d' : 'btn-3d-secondary'
                    }`}
                  >
                    {isSelected && <Check className="w-3 h-3" aria-hidden="true" />}
                    <span>{gp.shortLabel}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <div className="flex flex-wrap items-center gap-4 text-[11px] font-semibold">
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={syncToCalendar}
                  onChange={(e) => setSyncToCalendar(e.target.checked)}
                  className="rounded accent-blue-600"
                />
                <span>Eğitim Takvimine işle</span>
              </label>
              {category === 'odullu' && (
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={syncToPrizeList}
                    onChange={(e) => setSyncToPrizeList(e.target.checked)}
                    className="rounded accent-blue-600"
                  />
                  <span>Ödüllü Geri Sayım &amp; OMR listesine ekle</span>
                </label>
              )}
            </div>

            <button
              type="submit"
              data-testid="scheduled-exam-submit-btn"
              className="btn-3d py-2 px-5 rounded-lg text-xs font-bold cursor-pointer"
            >
              Deneme Planını Kaydet
            </button>
          </div>
        </form>
      )}

      {/* Filter Bar: Tümü | Ödüllü | Kurum | TG | Haftalık + Month + Grade */}
      <div className="surface-alt rounded-xl p-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Planlı deneme kategori filtresi">
          {(
            [
              { id: 'all' as const, label: 'Tümü' },
              { id: 'odullu' as const, label: 'Ödüllü' },
              { id: 'kurum' as const, label: 'Kurum' },
              { id: 'tg' as const, label: 'TG' },
              { id: 'haftalik' as const, label: 'Haftalık' },
            ]
          ).map((tab) => {
            const active = categoryFilter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                data-testid={`scheduled-filter-cat-${tab.id}`}
                aria-pressed={active}
                onClick={() => setCategoryFilter(tab.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
                  active ? 'btn-3d' : 'btn-3d-secondary'
                }`}
              >
                {tab.label} ({counts[tab.id]})
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            data-testid="scheduled-filter-month-select"
            aria-label="Planlanan ay filtresi"
            value={monthFilter}
            onChange={(e) => setMonthFilter(e.target.value)}
            className="rounded-lg px-2.5 py-1.5 text-xs font-bold surface-card border"
            style={{ borderColor: 'var(--border-subtle)' }}
          >
            <option value="all">Tüm Aylar ({scheduledExams.length})</option>
            {months.map((m) => (
              <option key={m.monthKey} value={m.monthKey}>
                {m.label} ({m.count})
              </option>
            ))}
          </select>

          <select
            data-testid="scheduled-filter-grade-select"
            aria-label="Planlanan sınıf filtresi"
            value={gradeFilter}
            onChange={(e) => setGradeFilter(e.target.value as 'all' | GradeLevelId)}
            className="rounded-lg px-2.5 py-1.5 text-xs font-bold surface-card border"
            style={{ borderColor: 'var(--border-subtle)' }}
          >
            <option value="all">Tüm Sınıflar</option>
            {GRADE_PROFILES.map((gp) => (
              <option key={gp.id} value={gp.id}>
                {gp.shortLabel}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Scheduled List */}
      {displayedPlans.length === 0 ? (
        <div
          data-testid="scheduled-exam-empty-state"
          className="surface-alt rounded-xl p-5 text-center text-xs space-y-2"
          style={{ color: 'var(--text-secondary)' }}
        >
          <p>
            Henüz seçili kategori veya ay için planlanmış ileri tarihli deneme yok.{' '}
            <strong style={{ color: 'var(--text-primary)' }}>"İleri Tarihli Deneme Oluştur"</strong> ile
            5 Aralık Cumartesi veya Ocak ayı için 3–8. sınıflara Ödüllü, Kurum, TG ya da Haftalık denemeler ekleyebilirsiniz.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3" data-testid="scheduled-exam-list">
          {displayedPlans.map((plan) => {
            const catStyle = CATEGORY_BADGE_STYLES[plan.category];
            const daysLeft = computeDaysUntilIsoDate(plan.examDate);
            const countdownLabel =
              daysLeft > 0
                ? `${daysLeft} Gün Kaldı`
                : daysLeft === 0
                  ? 'Bugün Sınav Günü'
                  : `${Math.abs(daysLeft)} Gün Önce`;
            const primaryGradeLabel =
              plan.grades.length === 1
                ? getGradeProfile(plan.grades[0]).shortLabel
                : formatScheduledGradesLabel(plan.grades);

            return (
              <article
                key={plan.id}
                data-testid={`scheduled-exam-card-${plan.id}`}
                className="surface-alt rounded-xl p-3.5 border flex flex-col justify-between gap-2.5"
                style={{ borderColor: 'var(--border-subtle)' }}
              >
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span
                      className="px-2 py-0.5 rounded-md text-[10.5px] font-extrabold border"
                      style={{
                        borderColor: catStyle.border,
                        color: catStyle.text,
                        backgroundColor: catStyle.bg,
                      }}
                    >
                      {SCHEDULED_EXAM_CATEGORY_LABELS[plan.category]}
                    </span>
                    <span
                      className="text-[11px] font-mono-num font-bold inline-flex items-center gap-1"
                      style={{ color: daysLeft >= 0 ? 'var(--accent-primary)' : 'var(--text-secondary)' }}
                    >
                      <Clock className="w-3 h-3" aria-hidden="true" />
                      <span>{countdownLabel}</span>
                    </span>
                  </div>

                  <h4 className="text-sm font-extrabold leading-snug">{plan.title}</h4>

                  <div className="text-xs font-semibold flex flex-wrap items-center gap-x-2 gap-y-0.5">
                    <span>{formatTurkishDateWithWeekday(plan.examDate)}</span>
                    <span style={{ color: 'var(--text-secondary)' }}>
                      ({formatIsoDateToTurkish(plan.examDate)})
                    </span>
                  </div>

                  <div className="text-[11px] space-y-0.5" style={{ color: 'var(--text-secondary)' }}>
                    <div>
                      Sınıflar: <strong style={{ color: 'var(--text-primary)' }}>{primaryGradeLabel}</strong>
                    </div>
                    <div>
                      Kaynak:{' '}
                      <strong style={{ color: 'var(--text-primary)' }}>
                        {plan.sourceMode === 'farkli-yayin'
                          ? `Farklı Yayın${plan.publisherName ? ` · ${plan.publisherName}` : ''}`
                          : 'Kurum Denemesi'}
                      </strong>{' '}
                      · {plan.questionCount || 50} Soru ({plan.bookletMode || 'ABCD'})
                    </div>
                    {plan.prizeDescription && (
                      <div className="text-amber-600 dark:text-amber-400 font-semibold">
                        Ödül: {plan.prizeDescription}
                      </div>
                    )}
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 pt-2 border-t" style={{ borderColor: 'var(--border-subtle)' }}>
                  <button
                    type="button"
                    data-testid={`scheduled-open-omr-${plan.id}`}
                    onClick={() => onOpenScheduledExamInOmr(plan)}
                    className="btn-3d px-3 py-1.5 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <span>Optik (OMR) &amp; Sınavı Başlat</span>
                    <ArrowRight className="w-3 h-3" aria-hidden="true" />
                  </button>

                  <button
                    type="button"
                    data-testid={`scheduled-delete-${plan.id}`}
                    aria-label={`${plan.title} planını sil`}
                    onClick={() => onDeleteScheduledExam(plan.id)}
                    className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
