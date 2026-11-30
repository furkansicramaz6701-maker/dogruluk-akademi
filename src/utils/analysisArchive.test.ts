import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildActiveOmrSessionSnapshot,
  buildArchivedPdfArtifactFromContext,
  classifyPdfCategory,
  filterArchivedArtifacts,
  formatArchiveRelativeTimeTr,
  formatBytesTr,
  sanitizeRestoredOmrSession,
  upsertArchivedPdfMetadata,
} from './analysisArchive';
import { ArchivedPdfArtifact } from '../types/academy';

test('classifyPdfCategory categorizes Turkish report, optical, booklet, and ranking PDFs', () => {
  assert.equal(classifyPdfCategory('Karne-Analizi-ahmet-1001.pdf'), 'karne');
  assert.equal(classifyPdfCategory('Veli-Bilgilendirme-Raporu-1001.pdf'), 'veli-raporu');
  assert.equal(classifyPdfCategory('Optik-A-050001-1001.pdf'), 'optik');
  assert.equal(classifyPdfCategory('A-Kitapcigi-5-Sinif.pdf'), 'kitapcik');
  assert.equal(classifyPdfCategory('Pano-Asma-Sirali-Liste-5.pdf'), 'haftalik-liste');
  assert.equal(classifyPdfCategory('Kuresel-Kurum-Basari-Siralamasi-31570113.pdf'), 'kurum-siralama');
  assert.equal(classifyPdfCategory('10-Soruluk-Acik-Uclu-Sinav.pdf'), 'acik-uclu');
});

test('buildArchivedPdfArtifactFromContext preserves full OMR raw answers for later restoration', () => {
  const artifact = buildArchivedPdfArtifactFromContext({
    id: 'pdf-1',
    fileName: 'Karne-Analizi-zeynep-1042.pdf',
    byteSize: 152400,
    hasBlobInVault: true,
    institutionId: 'inst-1',
    gradeId: '5',
    studentAnswersRaw: 'ABCDABCDAB',
    answerKeyRaw: 'ABCDABCDAC',
    studentName: 'Zeynep Kaya',
    studentNumber: '00001042',
    classroom: '5-A',
    penaltyDivisor: 3,
    hasLiveAnalysis: true,
    examSourceMode: 'kurum',
    bookletCode: 'A',
    examTitle: '5. Sınıf Kurumsal Deneme',
    examDate: '29.11.2026',
  });

  assert.equal(artifact.category, 'karne');
  assert.equal(artifact.title, 'Zeynep Kaya — Karne Analizi');
  assert.equal(artifact.studentAnswersRaw, 'ABCDABCDAB');
  assert.equal(artifact.answerKeyRaw, 'ABCDABCDAC');
  assert.equal(artifact.penaltyDivisor, 3);
  assert.equal(artifact.hasBlobInVault, true);
});

test('upsertArchivedPdfMetadata caps list size and reports evicted IDs cleanly', () => {
  const base: ArchivedPdfArtifact[] = [
    {
      id: 'old-1',
      institutionId: 'inst-1',
      category: 'karne',
      title: 'Eski 1',
      fileName: 'e1.pdf',
      createdAt: '2026-11-29T01:00:00.000Z',
      byteSize: 1000,
      hasBlobInVault: true,
    },
    {
      id: 'old-2',
      institutionId: 'inst-1',
      category: 'karne',
      title: 'Eski 2',
      fileName: 'e2.pdf',
      createdAt: '2026-11-29T02:00:00.000Z',
      byteSize: 1000,
      hasBlobInVault: true,
    },
  ];
  const { nextList, evictedIds } = upsertArchivedPdfMetadata(
    base,
    {
      id: 'new-3',
      institutionId: 'inst-1',
      category: 'veli-raporu',
      title: 'Yeni 3',
      fileName: 'y3.pdf',
      createdAt: '2026-11-29T03:00:00.000Z',
      byteSize: 2048,
      hasBlobInVault: true,
    },
    2
  );

  assert.equal(nextList.length, 2);
  assert.equal(nextList[0].id, 'new-3');
  assert.deepEqual(evictedIds, ['old-2']);
});

test('filterArchivedArtifacts filters by institution, category, and search query', () => {
  const items: ArchivedPdfArtifact[] = [
    {
      id: '1',
      institutionId: 'inst-a',
      category: 'karne',
      title: 'Ali Demir — Karne Analizi',
      fileName: 'karne-ali.pdf',
      createdAt: '2026-11-29T05:00:00.000Z',
      byteSize: 50000,
      hasBlobInVault: true,
      studentName: 'Ali Demir',
    },
    {
      id: '2',
      institutionId: 'inst-a',
      category: 'haftalik-liste',
      title: 'Haftalık Sıralama PDF',
      fileName: 'pano.pdf',
      createdAt: '2026-11-29T06:00:00.000Z',
      byteSize: 80000,
      hasBlobInVault: true,
    },
    {
      id: '3',
      institutionId: 'inst-b',
      category: 'karne',
      title: 'Başka Kurum Öğrencisi',
      fileName: 'baska.pdf',
      createdAt: '2026-11-29T07:00:00.000Z',
      byteSize: 40000,
      hasBlobInVault: true,
    },
  ];

  const instAReports = filterArchivedArtifacts(items, {
    institutionId: 'inst-a',
    category: 'raporlar',
  });
  assert.equal(instAReports.length, 1);
  assert.equal(instAReports[0].id, '1');

  const queryHit = filterArchivedArtifacts(items, {
    institutionId: 'inst-a',
    query: 'haftalık',
  });
  assert.equal(queryHit.length, 1);
  assert.equal(queryHit[0].id, '2');
});

test('sanitizeRestoredOmrSession restores meaningful saved OMR sessions and ignores blank drafts', () => {
  const snap = buildActiveOmrSessionSnapshot({
    institutionId: 'inst-1',
    gradeId: '7',
    studentAnswersRaw: 'ABCD-ABCD',
    answerKeyRaw: 'ABCDABCD',
    studentName: 'Elif Yılmaz',
    studentNumber: '20260007',
    classroom: '7-B',
    penaltyDivisor: 3,
    hasLiveAnalysis: true,
    examSourceMode: 'kurum',
    externalPublisherConfig: {
      publisherName: '',
      examTitle: '',
      bookletMode: 'AB',
      answerKeys: { A: '', B: '', C: '', D: '' },
    },
    bookletCode: 'B',
    bookletNumber: '070002',
    examTitle: '7. Sınıf Denemesi',
    examDate: '29.11.2026',
  });

  const restored = sanitizeRestoredOmrSession(snap);
  assert.ok(restored);
  assert.equal(restored?.studentName, 'Elif Yılmaz');
  assert.equal(restored?.gradeId, '7');
  assert.equal(restored?.bookletCode, 'B');
  assert.equal(restored?.hasLiveAnalysis, true);

  const emptyDraft = sanitizeRestoredOmrSession({
    gradeId: '5',
    studentAnswersRaw: '',
    hasLiveAnalysis: false,
  });
  assert.equal(emptyDraft, null);
});

test('formatArchiveRelativeTimeTr and formatBytesTr display clear Turkish labels', () => {
  const now = Date.parse('2026-11-29T12:00:00.000Z');
  assert.equal(formatArchiveRelativeTimeTr('2026-11-29T11:59:40.000Z', now), 'Az önce');
  assert.equal(formatArchiveRelativeTimeTr('2026-11-29T11:45:00.000Z', now), '15 dk önce');
  assert.equal(formatArchiveRelativeTimeTr('2026-11-29T11:00:00.000Z', now), '1 saat önce');
  assert.equal(formatBytesTr(153600), '150 KB');
});

import { getGradeProfile } from '../data/curriculum';
import {
  buildSyntheticAnalysisFromPersistedRecord,
  mergeExamHistories,
} from './analysisArchive';

test('mergeExamHistories merges IndexedDB and localStorage exam records without losing raw answers', () => {
  const merged = mergeExamHistories(
    {
      'inst-1': [
        {
          id: 'r1',
          institutionId: 'inst-1',
          studentId: 's1',
          studentName: 'Ali Demir',
          studentNumber8: '10000001',
          classroom: '5-A',
          gradeId: '5',
          examTitle: 'Deneme 1',
          examDate: '29.11.2026',
          createdAt: '2026-11-29T08:00:00Z',
          totalQuestions: 50,
          totalCorrect: 40,
          totalWrong: 6,
          totalBlank: 4,
          totalNet: 38,
          estimatedScore: 420,
          maxScore: 500,
        },
      ],
    },
    [
      {
        id: 'r1-idb',
        institutionId: 'inst-1',
        studentId: 's1',
        studentName: 'Ali Demir',
        studentNumber8: '10000001',
        classroom: '5-A',
        gradeId: '5',
        examTitle: 'Deneme 1',
        examDate: '29.11.2026',
        createdAt: '2026-11-29T07:59:00Z',
        totalQuestions: 50,
        totalCorrect: 40,
        totalWrong: 6,
        totalBlank: 4,
        totalNet: 38,
        estimatedScore: 420,
        maxScore: 500,
        studentAnswersRaw: 'ABCDABCD',
      },
      {
        id: 'r2-idb',
        institutionId: 'inst-1',
        studentId: 's2',
        studentName: 'Zeynep Çelik',
        studentNumber8: '10000002',
        classroom: '5-A',
        gradeId: '5',
        examTitle: 'Deneme 2',
        examDate: '28.11.2026',
        createdAt: '2026-11-28T08:00:00Z',
        totalQuestions: 50,
        totalCorrect: 45,
        totalWrong: 3,
        totalBlank: 2,
        totalNet: 44,
        estimatedScore: 465,
        maxScore: 500,
      },
    ]
  );

  assert.equal(merged['inst-1'].length, 2);
  const ali = merged['inst-1'].find((r) => r.studentNumber8 === '10000001');
  assert.equal(ali?.studentAnswersRaw, 'ABCDABCD');
});

test('buildSyntheticAnalysisFromPersistedRecord converts any archived exam into a full Karne view', () => {
  const grade = getGradeProfile('5');
  const karne = buildSyntheticAnalysisFromPersistedRecord(
    {
      id: 'r-hist',
      institutionId: 'inst-1',
      studentId: 's1',
      studentName: 'Defne Arslan',
      studentNumber8: '10000009',
      classroom: '5-C',
      gradeId: '5',
      examTitle: 'Kasım Kurumsal Deneme',
      examDate: '25.11.2026',
      createdAt: '2026-11-25T09:00:00Z',
      totalQuestions: 50,
      totalCorrect: 42,
      totalWrong: 6,
      totalBlank: 2,
      totalNet: 40,
      estimatedScore: 435,
      maxScore: 500,
      subjectMetrics: [
        { subject: 'Türkçe', total: 15, correct: 13, wrong: 2, blank: 0, net: 12.33, accuracyPct: 87 },
        { subject: 'Matematik', total: 15, correct: 12, wrong: 2, blank: 1, net: 11.33, accuracyPct: 80 },
      ],
    },
    grade
  );

  assert.equal(karne.studentName, 'Defne Arslan');
  assert.equal(karne.totalNet, 40);
  assert.equal(karne.estimatedScore, 435);
  assert.equal(karne.subjectMetrics.length, 2);
  assert.equal(karne.questionDetails.length, 50);
});
