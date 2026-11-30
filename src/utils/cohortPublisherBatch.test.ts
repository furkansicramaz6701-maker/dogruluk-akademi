import test from 'node:test';
import assert from 'node:assert/strict';
import { getGradeProfile } from '../data/curriculum';
import { Institution } from '../types/academy';
import {
  buildCohortParentWhatsAppMessage,
  buildQuick30StudentDraft,
  computeCohortRankings,
  parseCohortBulkText,
} from './cohortPublisherBatch';

const TEST_INST: Institution = {
  id: 'inst-1',
  name: 'Doğruluk Akademi',
  code8: '48291045',
  city: 'İstanbul',
  createdAt: '2026-10-01T00:00:00Z',
};

test('computeCohortRankings sorts 30 students descending by net and score and computes summary', () => {
  const grade = getGradeProfile('8');
  const draft = buildQuick30StudentDraft([], TEST_INST, grade, 90);
  assert.equal(draft.length, 30);

  const config = {
    examTitle: 'Haftaya 30 Kişilik TG Denemesi',
    publisherName: 'Hız Yayınları',
    examDate: '06.12.2026',
    questionCount: 90,
    penaltyDivisor: 3 as const,
    publisherPromoNote: 'Yeni nesil LGS uyumlu seri',
  };

  const { rows, summary } = computeCohortRankings(draft, config, grade);
  assert.equal(rows.length, 30);
  assert.equal(summary.participantCount, 30);
  assert.equal(rows[0].rank, 1);
  assert.equal(rows[0].top3Badge, 1);
  assert.equal(rows[2].top3Badge, 3);
  assert.equal(rows[3].top3Badge, null);
  assert.equal(rows[29].rank, 30);
  assert.ok(rows[0].net >= rows[1].net);
  assert.ok(rows[1].net >= rows[29].net);
  assert.equal(summary.topNet, rows[0].net);
  assert.equal(summary.topStudentName, rows[0].studentName);
});

test('parseCohortBulkText parses CSV and TSV pasted student score lines cleanly', () => {
  const raw = [
    'Ad Soyad, Sınıf, Doğru, Yanlış',
    'Ayşe Kara, 8-A, 78, 6',
    'Mehmet Can\t8-B\t65\t9\t05321112233',
  ].join('\n');

  const parsed = parseCohortBulkText(raw, 90, '8-A');
  assert.equal(parsed.length, 2);
  assert.equal(parsed[0].studentName, 'Ayşe Kara');
  assert.equal(parsed[0].classroom, '8-A');
  assert.equal(parsed[0].correct, 78);
  assert.equal(parsed[0].wrong, 6);
  assert.equal(parsed[0].blank, 6);
  assert.equal(parsed[1].parentPhone, '05321112233');
});

test('buildCohortParentWhatsAppMessage includes publisher name, institution, rank, net, score, and D/Y/B', () => {
  const grade = getGradeProfile('8');
  const draft = buildQuick30StudentDraft([], TEST_INST, grade, 90);
  const config = {
    examTitle: 'Büyük Kış Denemesi',
    publisherName: 'Okyanus Master',
    examDate: '06.12.2026',
    questionCount: 90,
    penaltyDivisor: 3 as const,
    publisherPromoNote: 'Kurumumuzda %74 başarı ortalaması yakalandı.',
  };
  const { rows, summary } = computeCohortRankings(draft, config, grade);
  const msg = buildCohortParentWhatsAppMessage({
    row: rows[0],
    totalCount: 30,
    config,
    summary,
    academyName: 'Doğruluk Akademi',
  });

  assert.ok(msg.includes('DOĞRULUK AKADEMİ'));
  assert.ok(msg.includes('Okyanus Master'));
  assert.ok(msg.includes('Büyük Kış Denemesi'));
  assert.ok(msg.includes('1. Sıra / 30 Öğrenci'));
  assert.ok(msg.includes('Net:'));
  assert.ok(msg.includes('Puan'));
});
