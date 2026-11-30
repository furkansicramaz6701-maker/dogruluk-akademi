import { getGradeProfile } from '../data/curriculum';
import {
  BookletCode,
  DynamicCurriculumOverride,
  ExamQuestion,
  ExternalPublisherExamPreset,
  GradeLevelId,
  GradeProfile,
  QuestionSource,
} from '../types/academy';
import {
  BOOKLET_CODES,
  buildAnswerKeyString,
  buildBookletVariantQuestions,
  getBookletCycleCodes,
} from './bookletDistribution';
import { buildQuestionsFromCurriculumOverride } from './dynamicQuestionSource';
import { buildAutoExamQuestions } from './examAnalysis';

export type MultiSourceKind = 'publisher-preset' | 'exam-source';
export type MultiSourceMergeOrder = 'by-source' | 'by-subject';
export type BatchBookletVariantScope = 'single' | 'AB' | 'ABCD';

export interface MultiExamSourceOption {
  id: string;
  kind: MultiSourceKind;
  label: string;
  examTitle: string;
  gradeId: GradeLevelId;
  optionCount: 4 | 5;
  defaultQuestionCount: number;
  sourceTag: QuestionSource;
  answerKeyHint?: string;
  publisherPreset?: ExternalPublisherExamPreset;
  examDate?: string;
}

export interface MultiSourceBreakdown {
  id: string;
  label: string;
  examTitle: string;
  kind: MultiSourceKind;
  allocatedCount: number;
  startNumber: number;
  endNumber: number;
  subjects: string[];
}

export interface ConsolidatedBatchResult {
  questions: ExamQuestion[];
  sourceBreakdowns: MultiSourceBreakdown[];
  consolidatedTitle: string;
  consolidatedSubtitle: string;
  consolidatedReminders: string[];
  totalQuestions: number;
  consolidatedAnswerKey: string;
  bookletAnswerKeys: Record<BookletCode, string>;
}

const BUILTIN_CURRICULUM_SOURCE_ID = 'exam-source-kurum-havuzu';
const BUILTIN_MEB_SOURCE_ID = 'exam-source-meb-pdf';
const BUILTIN_TEXTBOOK_SOURCE_ID = 'exam-source-ders-kitabi';
const BUILTIN_INTERNET_SOURCE_ID = 'exam-source-internet';

export function buildAvailableMultiSources(params: {
  publisherPresets: ExternalPublisherExamPreset[];
  gradeProfile: GradeProfile;
  mebOverride?: DynamicCurriculumOverride | null;
  customBankCount?: number;
}): MultiExamSourceOption[] {
  const defaultPerSource = Math.min(25, Math.max(10, Math.round(
    params.gradeProfile.subjects.reduce((sum, s) => sum + s.questionCount, 0) / 4
  )));

  const publisherItems: MultiExamSourceOption[] = params.publisherPresets.map((preset) => ({
    id: preset.id,
    kind: 'publisher-preset',
    label: preset.publisherName,
    examTitle: preset.examTitle,
    gradeId: preset.gradeId,
    optionCount: preset.optionCount,
    defaultQuestionCount: Math.min(30, Math.max(10, Math.round(preset.questionCount / 3))),
    sourceTag: 'PDF Kitapçık',
    answerKeyHint: preset.answerKeys.A,
    publisherPreset: preset,
    examDate: preset.examDate,
  }));

  const examSourceItems: MultiExamSourceOption[] = [
    {
      id: BUILTIN_CURRICULUM_SOURCE_ID,
      kind: 'exam-source',
      label: 'Kurum Müfredat Havuzu',
      examTitle: `${params.gradeProfile.shortLabel} Özgün Kurum Soruları`,
      gradeId: params.gradeProfile.id,
      optionCount: params.gradeProfile.optionCount,
      defaultQuestionCount: defaultPerSource,
      sourceTag: 'Müfredat Havuzu',
    },
    {
      id: BUILTIN_MEB_SOURCE_ID,
      kind: 'exam-source',
      label: params.mebOverride ? `MEB PDF (${params.mebOverride.sourceName})` : 'MEB Kazanım Havuzu',
      examTitle: params.mebOverride
        ? params.mebOverride.sourceName
        : `${params.gradeProfile.shortLabel} MEB Öğretim Programı`,
      gradeId: params.gradeProfile.id,
      optionCount: params.gradeProfile.optionCount,
      defaultQuestionCount: defaultPerSource,
      sourceTag: 'Müfredat Havuzu',
    },
    {
      id: BUILTIN_TEXTBOOK_SOURCE_ID,
      kind: 'exam-source',
      label:
        params.customBankCount && params.customBankCount > 0
          ? `Ders Kitabı & Excel (${params.customBankCount})`
          : 'Ders Kitabı Soru Bankası',
      examTitle: `${params.gradeProfile.shortLabel} Ders Kitabı Seçkisi`,
      gradeId: params.gradeProfile.id,
      optionCount: params.gradeProfile.optionCount,
      defaultQuestionCount: Math.max(10, Math.min(20, defaultPerSource)),
      sourceTag: 'Ders Kitabı',
    },
    {
      id: BUILTIN_INTERNET_SOURCE_ID,
      kind: 'exam-source',
      label: 'Yeni Nesil Web Araştırma',
      examTitle: `${params.gradeProfile.shortLabel} Yeni Nesil Kazanım Seti`,
      gradeId: params.gradeProfile.id,
      optionCount: params.gradeProfile.optionCount,
      defaultQuestionCount: 10,
      sourceTag: 'İnternet Araştırması',
    },
  ];

  return [...publisherItems, ...examSourceItems];
}

export function toggleMultiSourceId(selectedIds: string[], targetId: string): string[] {
  if (selectedIds.includes(targetId)) {
    return selectedIds.filter((id) => id !== targetId);
  }
  return [...selectedIds, targetId];
}

export function clampSourceQuestionQuota(rawCount: number): number {
  if (!Number.isFinite(rawCount)) return 10;
  return Math.max(1, Math.min(120, Math.round(rawCount)));
}

export function resolveBatchBookletCodes(
  scope: BatchBookletVariantScope,
  activeBookletCode: BookletCode
): BookletCode[] {
  if (scope === 'single') return [activeBookletCode];
  return getBookletCycleCodes(scope);
}

export function alignQuestionToOptionCountAndKey(
  question: ExamQuestion,
  targetOptionCount: 4 | 5,
  desiredCorrectLetter?: string
): ExamQuestion {
  const allowedLetters =
    targetOptionCount === 4 ? ['A', 'B', 'C', 'D'] : ['A', 'B', 'C', 'D', 'E'];

  const baseOptions: Record<string, string> = {};
  allowedLetters.forEach((letter, idx) => {
    const existing = question.options[letter];
    if (existing !== undefined && existing.trim() !== '') {
      baseOptions[letter] = existing;
    } else if (letter === 'E') {
      baseOptions[letter] = `${question.topic} ek değerlendirme seçeneği`;
    } else {
      baseOptions[letter] = `${letter} seçeneği (${idx + 1})`;
    }
  });

  let currentCorrect = allowedLetters.includes(question.correctOption)
    ? question.correctOption
    : 'A';

  const normalizedDesired = (desiredCorrectLetter || '').trim().toUpperCase();
  if (
    normalizedDesired &&
    allowedLetters.includes(normalizedDesired) &&
    normalizedDesired !== currentCorrect
  ) {
    const correctText = baseOptions[currentCorrect];
    const swappedText = baseOptions[normalizedDesired];
    baseOptions[normalizedDesired] = correctText;
    baseOptions[currentCorrect] = swappedText;
    currentCorrect = normalizedDesired;
  }

  return {
    ...question,
    options: baseOptions,
    correctOption: currentCorrect,
  };
}

export function buildConsolidatedMultiPublisherBatch(params: {
  selectedSources: MultiExamSourceOption[];
  quotasById: Record<string, number>;
  targetGradeProfile: GradeProfile;
  difficultyMix?: 'dengeli' | 'kolay' | 'zor';
  mergeOrder?: MultiSourceMergeOrder;
  mebOverride?: DynamicCurriculumOverride | null;
  customBank?: ExamQuestion[];
  seriesSeed?: number;
}): ConsolidatedBatchResult {
  const {
    selectedSources,
    quotasById,
    targetGradeProfile,
    difficultyMix = 'dengeli',
    mergeOrder = 'by-source',
    mebOverride = null,
    customBank = [],
    seriesSeed = 1,
  } = params;

  if (selectedSources.length === 0) {
    return {
      questions: [],
      sourceBreakdowns: [],
      consolidatedTitle: `${targetGradeProfile.shortLabel} Birleşik Deneme`,
      consolidatedSubtitle: targetGradeProfile.label,
      consolidatedReminders: [],
      totalQuestions: 0,
      consolidatedAnswerKey: '',
      bookletAnswerKeys: { A: '', B: '', C: '', D: '' },
    };
  }

  const excludeStems: string[] = [];
  const rawCollected: Array<{
    question: ExamQuestion;
    sourceId: string;
    sourceLabel: string;
    examTitle: string;
    kind: MultiSourceKind;
  }> = [];

  selectedSources.forEach((src, sourceIdx) => {
    const quota = clampSourceQuestionQuota(
      quotasById[src.id] ?? src.defaultQuestionCount
    );

    let generated: ExamQuestion[] = [];

    if (src.id === BUILTIN_MEB_SOURCE_ID && mebOverride) {
      generated = buildQuestionsFromCurriculumOverride(mebOverride, Math.max(1, quota));
    } else if (src.id === BUILTIN_TEXTBOOK_SOURCE_ID && customBank.length > 0) {
      const bankPool = customBank.filter((q) => !excludeStems.includes(q.stem));
      if (bankPool.length >= quota) {
        generated = bankPool.slice(0, quota);
      } else {
        const extra = buildAutoExamQuestions(
          targetGradeProfile.id,
          difficultyMix,
          quota - bankPool.length,
          'Tümü',
          {
            variantSeed: seriesSeed * 17 + sourceIdx + 3,
            excludeStems: [...excludeStems, ...bankPool.map((q) => q.stem)],
          }
        );
        generated = [...bankPool, ...extra];
      }
    } else {
      // Generate distinct questions from the source's grade profile when compatible,
      // or target grade profile so subject coverage stays rich, then normalize optionCount
      const sourceGradeId =
        src.kind === 'publisher-preset' && src.gradeId ? src.gradeId : targetGradeProfile.id;
      const effectiveGenGrade = getGradeProfile(sourceGradeId).id;

      generated = buildAutoExamQuestions(
        effectiveGenGrade,
        difficultyMix,
        quota,
        'Tümü',
        {
          variantSeed: seriesSeed * 29 + sourceIdx * 7 + 5,
          excludeStems,
        }
      );
    }

    const trimmed = generated.slice(0, quota);
    trimmed.forEach((q, qIdx) => {
      excludeStems.push(q.stem);
      const desiredLetter =
        src.answerKeyHint && qIdx < src.answerKeyHint.length
          ? src.answerKeyHint[qIdx]
          : undefined;
      const aligned = alignQuestionToOptionCountAndKey(
        q,
        targetGradeProfile.optionCount,
        desiredLetter
      );
      const enriched: ExamQuestion = {
        ...aligned,
        id: `multi-${src.id}-${qIdx + 1}-${seriesSeed}`,
        source: src.sourceTag,
        publisherName: src.label,
        topic: aligned.topic.includes(src.label)
          ? aligned.topic
          : `${aligned.topic}`,
        explanation: aligned.explanation
          ? `[Kaynak: ${src.label}] ${aligned.explanation}`
          : `Kaynak: ${src.label} (${src.examTitle})`,
      };
      rawCollected.push({
        question: enriched,
        sourceId: src.id,
        sourceLabel: src.label,
        examTitle: src.examTitle,
        kind: src.kind,
      });
    });
  });

  const orderedEntries =
    mergeOrder === 'by-subject'
      ? [...rawCollected].sort((a, b) =>
          a.question.subject.localeCompare(b.question.subject, 'tr-TR')
        )
      : rawCollected;

  const finalQuestions: ExamQuestion[] = orderedEntries.map((entry, idx) => ({
    ...entry.question,
    number: idx + 1,
  }));

  // Build breakdown ranges (accurate in by-source order, and count summary in by-subject order)
  const sourceBreakdowns: MultiSourceBreakdown[] = [];
  let cursor = 1;
  for (const src of selectedSources) {
    const matched = finalQuestions.filter((q) => q.publisherName === src.label);
    const count = matched.length;
    const subjects = Array.from(new Set(matched.map((q) => q.subject)));
    const startNumber = mergeOrder === 'by-source' ? cursor : matched[0]?.number ?? cursor;
    const endNumber =
      mergeOrder === 'by-source'
        ? cursor + Math.max(0, count - 1)
        : matched[matched.length - 1]?.number ?? cursor;
    sourceBreakdowns.push({
      id: src.id,
      label: src.label,
      examTitle: src.examTitle,
      kind: src.kind,
      allocatedCount: count,
      startNumber: count > 0 ? startNumber : 0,
      endNumber: count > 0 ? endNumber : 0,
      subjects,
    });
    cursor += count;
  }

  const labelPreview =
    selectedSources.length <= 3
      ? selectedSources.map((s) => s.label).join(' + ')
      : `${selectedSources
          .slice(0, 2)
          .map((s) => s.label)
          .join(' + ')} +${selectedSources.length - 2} Kaynak`;

  const consolidatedTitle = `${labelPreview} Birleşik Deneme (${finalQuestions.length} Soru)`;
  const consolidatedSubtitle = `${targetGradeProfile.shortLabel} · ${selectedSources.length} Kaynak Karma Kitapçık (${
    mergeOrder === 'by-subject' ? 'Ders Sıralı' : 'Kaynak Sıralı'
  })`;

  const consolidatedReminders = sourceBreakdowns
    .filter((b) => b.allocatedCount > 0)
    .slice(0, 4)
    .map((b) =>
      mergeOrder === 'by-source'
        ? `S${b.startNumber}–${b.endNumber}: ${b.label} (${b.allocatedCount} soru)`
        : `${b.label}: ${b.allocatedCount} soru (${b.subjects.slice(0, 2).join(', ')})`
    );

  const bookletAnswerKeys = BOOKLET_CODES.reduce(
    (acc, code) => {
      const variant = buildBookletVariantQuestions(finalQuestions, code, seriesSeed);
      acc[code] = buildAnswerKeyString(variant);
      return acc;
    },
    {} as Record<BookletCode, string>
  );

  return {
    questions: finalQuestions,
    sourceBreakdowns,
    consolidatedTitle,
    consolidatedSubtitle,
    consolidatedReminders,
    totalQuestions: finalQuestions.length,
    consolidatedAnswerKey: buildAnswerKeyString(finalQuestions),
    bookletAnswerKeys,
  };
}

export function buildBatchSourcesSummaryCsv(params: {
  consolidatedTitle: string;
  breakdowns: MultiSourceBreakdown[];
  questions: ExamQuestion[];
  bookletCodes: BookletCode[];
  orderSeed?: number;
}): string {
  const lines: string[] = [
    `Birlesik Deneme;${params.consolidatedTitle.replace(/;/g, ',')}`,
    'Kaynak;Deneme Adi;Soru Adedi;Soru Araligi;Dersler',
  ];
  for (const b of params.breakdowns) {
    lines.push(
      [
        b.label.replace(/;/g, ','),
        b.examTitle.replace(/;/g, ','),
        String(b.allocatedCount),
        `${b.startNumber}-${b.endNumber}`,
        b.subjects.join(' / ').replace(/;/g, ','),
      ].join(';')
    );
  }
  lines.push('');
  lines.push(['Soru No', 'Kaynak/Yayin', 'Ders', ...params.bookletCodes.map((c) => `${c} Kitapcik`)].join(';'));

  const variantMap = new Map<BookletCode, ExamQuestion[]>();
  params.bookletCodes.forEach((code) => {
    variantMap.set(
      code,
      buildBookletVariantQuestions(params.questions, code, params.orderSeed ?? 0)
    );
  });

  params.questions.forEach((q, idx) => {
    const answers = params.bookletCodes.map(
      (code) => variantMap.get(code)?.[idx]?.correctOption ?? q.correctOption
    );
    lines.push(
      [
        String(q.number),
        (q.publisherName || q.source).replace(/;/g, ','),
        q.subject.replace(/;/g, ','),
        ...answers,
      ].join(';')
    );
  });

  return lines.join('\n');
}
