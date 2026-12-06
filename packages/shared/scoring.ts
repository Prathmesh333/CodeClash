export const PARTIAL_SCORING_VERSION = 1;
export const scoreWeights = { small: 30, edge: 30, full: 40 } as const;
export type ScoreGroup = keyof typeof scoreWeights;
export type GroupResult = { id: ScoreGroup; verdict: 'AC' | 'WA' | 'RE' | 'TLE' | 'MLE' | 'OLE' };
export type SubmissionScore = { version: 1; points: number; groups: GroupResult[] };

export function validateScore(value: unknown): SubmissionScore | undefined {
  if (!value || typeof value !== 'object') return;
  const score = value as SubmissionScore;
  const ids = Object.keys(scoreWeights) as ScoreGroup[];
  if (
    score.version !== PARTIAL_SCORING_VERSION ||
    !Array.isArray(score.groups) ||
    score.groups.length !== ids.length
  )
    return;
  let points = 0;
  for (const id of ids) {
    const group = score.groups.find((g) => g?.id === id);
    if (!group || !['AC', 'WA', 'RE', 'TLE', 'MLE', 'OLE'].includes(group.verdict)) return;
    if (group.verdict === 'AC') points += scoreWeights[id];
  }
  if (points !== score.points) return;
  return {
    version: 1,
    points,
    groups: ids.map((id) => {
      const group = score.groups.find((g) => g.id === id)!;
      return { id, verdict: group.verdict };
    }),
  };
}
