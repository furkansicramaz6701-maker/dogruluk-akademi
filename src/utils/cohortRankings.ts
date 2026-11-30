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
 * Computes real academy-wide & classroom-wide rankings and averages
 * for a student using active exam peer records.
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
      classRank: 1,
      classSize: 1,
      classAvgScore: safeScore,
      classAvgNet: safeNet,
      percentile: 95,
    };
  }

  const sameGrade = input.records.filter((r) => r.gradeId === input.gradeId);
  const sameExamRecords =
    targetTitleKey.length > 0
      ? sameGrade.filter((r) => normalizeExamTitleKey(r.examTitle) === targetTitleKey)
      : [];

  const poolRecords = sameExamRecords.length > 0 ? sameExamRecords : sameGrade;

  interface PeerEntry {
    key: string;
    score: number;
    net: number;
    classKey: string;
    isCurrent: boolean;
  }

  const peerMap = new Map<string, PeerEntry>();
  poolRecords.forEach((rec) => {
    const key = buildRecordStudentKey(rec);
    peerMap.set(key, {
      key,
      score: Number((rec.estimatedScore || 0).toFixed(1)),
      net: Number((rec.totalNet || 0).toFixed(2)),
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

  const sameClassPeers = targetClassKey
    ? sortedAll.filter((p) => p.classKey === targetClassKey || p.isCurrent)
    : sortedAll;
  const classSize = Math.max(1, sameClassPeers.length);
  const classIdx = sameClassPeers.findIndex((p) => p.isCurrent);
  const classRank = classIdx >= 0 ? classIdx + 1 : 1;

  const classAvgScore = Number(
    (sameClassPeers.reduce((acc, p) => acc + p.score, 0) / classSize).toFixed(1)
  );
  const classAvgNet = Number(
    (sameClassPeers.reduce((acc, p) => acc + p.net, 0) / classSize).toFixed(2)
  );

  const percentile =
    academySize <= 1
      ? Number(Math.min(99, Math.max(10, (safeScore / 500) * 100)).toFixed(1))
      : Number(
          Math.max(
            1,
            Math.min(99.5, ((academySize - academyRank + 1) / academySize) * 100)
          ).toFixed(1)
        );

  return {
    academyRank,
    academySize,
    academyAvgScore,
    academyAvgNet,
    classRank,
    classSize,
    classAvgScore,
    classAvgNet,
    percentile,
  };
}
