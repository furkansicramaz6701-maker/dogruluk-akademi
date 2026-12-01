import { GradeLevelId, PersistedExamRecord } from '../types/academy';

export interface CohortPositionInput {
  studentKey: string;
  studentScore: number;
  studentNet: number;
  classroom: string;
  gradeId: GradeLevelId;
  examTitle?: string;
  records: PersistedExamRecord[];
  isSampleDemo?: boolean;
}

export interface CohortPositionResult {
  academyRank: number;
  academySize: number;
  academyAvgScore: number;
  academyAvgNet: number;
  gradeRank: number;
  gradeSize: number;
  gradeAvgScore: number;
  gradeAvgNet: number;
  gradePercentile: number;
  classRank: number;
  classSize: number;
  classAvgScore: number;
  classAvgNet: number;
  percentile: number;
}

export function normalizeClassroomKey(classroom: string): string {
  return (classroom || '')
    .trim()
    .toLocaleLowerCase('tr-TR')
    .replace(/\s*şubesi\s*/g, '')
    .replace(/[\s\-_/]+/g, '');
}

function normalizeExamTitleKey(title?: string): string {
  return (title || '').trim().toLocaleLowerCase('tr-TR');
}

function buildRecordStudentKey(rec: PersistedExamRecord): string {
  return (
    rec.studentNumber8?.trim() ||
    rec.studentName.trim().toLocaleLowerCase('tr-TR') ||
    rec.studentId ||
    rec.id
  );
}

/**
 * Computes institution-wide (all grades), grade-level, and classroom rankings
 * and grade-calibrated percentiles for a student using active exam peer records.
 */
export function computeStudentCohortRanks(
  input: CohortPositionInput
): CohortPositionResult {
  const safeScore = Number((Number.isFinite(input.studentScore) ? input.studentScore : 0).toFixed(1));
  const safeNet = Number((Number.isFinite(input.studentNet) ? input.studentNet : 0).toFixed(2));
  const targetClassKey = normalizeClassroomKey(input.classroom);
  const targetTitleKey = normalizeExamTitleKey(input.examTitle);

  if (input.isSampleDemo) {
    return {
      academyRank: 1,
      academySize: 1,
      academyAvgScore: safeScore,
      academyAvgNet: safeNet,
      gradeRank: 1,
      gradeSize: 1,
      gradeAvgScore: safeScore,
      gradeAvgNet: safeNet,
      gradePercentile: 2.5,
      classRank: 1,
      classSize: 1,
      classAvgScore: safeScore,
      classAvgNet: safeNet,
      percentile: 2.5,
    };
  }

  // Kurum sırası: sınıf/düzey farketmeksizin kurumdaki tüm sınava girenler (varsa aynı sınav başlığı, yoksa tüm kurum kayıtları)
  const sameExamAllGrades =
    targetTitleKey.length > 0
      ? input.records.filter((r) => normalizeExamTitleKey(r.examTitle) === targetTitleKey)
      : [];

  const academyPool = sameExamAllGrades.length > 0 ? sameExamAllGrades : input.records;

  interface PeerEntry {
    key: string;
    score: number;
    net: number;
    gradeId: GradeLevelId;
    classKey: string;
    isCurrent: boolean;
  }

  const peerMap = new Map<string, PeerEntry>();
  academyPool.forEach((rec) => {
    const key = buildRecordStudentKey(rec);
    peerMap.set(key, {
      key,
      score: Number((rec.estimatedScore || 0).toFixed(1)),
      net: Number((rec.totalNet || 0).toFixed(2)),
      gradeId: rec.gradeId,
      classKey: normalizeClassroomKey(rec.classroom),
      isCurrent: false,
    });
  });

  const activeKey =
    (input.studentKey || '').trim().toLocaleLowerCase('tr-TR') || '__active_student__';

  peerMap.set(activeKey, {
    key: activeKey,
    score: safeScore,
    net: safeNet,
    gradeId: input.gradeId,
    classKey: targetClassKey,
    isCurrent: true,
  });

  const sortedAll = Array.from(peerMap.values()).sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (b.net !== a.net) return b.net - a.net;
    if (a.isCurrent !== b.isCurrent) return a.isCurrent ? -1 : 1;
    return a.key.localeCompare(b.key, 'tr-TR');
  });

  const academySize = Math.max(1, sortedAll.length);
  const academyIdx = sortedAll.findIndex((p) => p.isCurrent);
  const academyRank = academyIdx >= 0 ? academyIdx + 1 : 1;

  const academyAvgScore = Number(
    (sortedAll.reduce((acc, p) => acc + p.score, 0) / academySize).toFixed(1)
  );
  const academyAvgNet = Number(
    (sortedAll.reduce((acc, p) => acc + p.net, 0) / academySize).toFixed(2)
  );

  // Sınıf düzeyi sırası (örn: tüm 3. sınıflar veya 8. sınıflar)
  const sameGradePeers = sortedAll.filter((p) => p.gradeId === input.gradeId || p.isCurrent);
  const gradeSize = Math.max(1, sameGradePeers.length);
  const gradeIdx = sameGradePeers.findIndex((p) => p.isCurrent);
  const gradeRank = gradeIdx >= 0 ? gradeIdx + 1 : 1;

  const gradeAvgScore = Number(
    (sameGradePeers.reduce((acc, p) => acc + p.score, 0) / gradeSize).toFixed(1)
  );
  const gradeAvgNet = Number(
    (sameGradePeers.reduce((acc, p) => acc + p.net, 0) / gradeSize).toFixed(2)
  );

  // Şube sırası (örn: 3-A)
  const sameClassPeers = targetClassKey
    ? sameGradePeers.filter((p) => p.classKey === targetClassKey || p.isCurrent)
    : sameGradePeers;
  const classSize = Math.max(1, sameClassPeers.length);
  const classIdx = sameClassPeers.findIndex((p) => p.isCurrent);
  const classRank = classIdx >= 0 ? classIdx + 1 : 1;

  const classAvgScore = Number(
    (sameClassPeers.reduce((acc, p) => acc + p.score, 0) / classSize).toFixed(1)
  );
  const classAvgNet = Number(
    (sameClassPeers.reduce((acc, p) => acc + p.net, 0) / classSize).toFixed(2)
  );

  // Yüzdelik dilim: sınıfına göre hesaplanır (Top-% mantığı: 1. sıra -> en iyi yüzdelik; tek kişi varsa puan bazlı tahmini yüzdelik)
  const rawGradeTopPct =
    gradeSize > 1
      ? Math.max(0.5, Math.min(99.5, (gradeRank / gradeSize) * 100))
      : classSize > 1
        ? Math.max(0.5, Math.min(99.5, (classRank / classSize) * 100))
        : Math.max(1, Math.min(99, 100 - ((Math.max(0, safeScore - 100) / 400) * 95)));

  const gradePercentile = Number(rawGradeTopPct.toFixed(1));

  return {
    academyRank,
    academySize,
    academyAvgScore,
    academyAvgNet,
    gradeRank,
    gradeSize,
    gradeAvgScore,
    gradeAvgNet,
    gradePercentile,
    classRank,
    classSize,
    classAvgScore,
    classAvgNet,
    percentile: gradePercentile,
  };
}
