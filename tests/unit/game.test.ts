import { describe, it, expect } from 'vitest';
import {
  advance,
  compatible,
  elo,
  newGame,
  normalizeOutput,
  rank,
  resolve,
  RULES,
  type Game,
  type Submission,
  type User,
} from '../../packages/shared/game';
const users = ['a', 'b'].map((id) => ({
  id,
  username: id,
  rating: 1200,
  rating_version: 0,
  wins: 0,
  losses: 0,
  draws: 0,
  games_played: 0,
})) as [User, User];
function game() {
  const g = newGame('match', users, 'test', 0);
  g.phase = 'ACTIVE';
  g.startedAt = 0;
  g.endsAt = 10000;
  return g;
}
function sub(id: string, userId: string, time: number, verdict: Submission['verdict']): Submission {
  return {
    id,
    userId,
    receiptMs: time,
    verdict,
    seq: time,
    source: '',
    sourceHash: '',
    key: id,
    kind: 'submit',
    attempt: 1,
  };
}
describe('fair adjudication', () => {
  it('waits for an earlier submission even when a later AC completes first', () => {
    const g = game();
    g.submissions = [sub('a', 'a', 100, 'PENDING'), sub('b', 'b', 200, 'AC')];
    resolve(g, 300);
    expect(g.phase).toBe('RESOLVING');
    g.submissions[0].verdict = 'AC';
    resolve(g, 400);
    expect(g.outcome?.winnerId).toBe('a');
  });
  it('later AC wins when earlier submission is incorrect', () => {
    const g = game();
    g.submissions = [sub('a', 'a', 100, 'WA'), sub('b', 'b', 200, 'AC')];
    resolve(g, 300);
    expect(g.outcome?.winnerId).toBe('b');
  });
  it('ties within the same server millisecond', () => {
    const g = game();
    g.submissions = [sub('a', 'a', 100, 'AC'), sub('b', 'b', 100, 'AC')];
    resolve(g, 300);
    expect(g.outcome?.winnerId).toBeNull();
    expect(g.phase).toBe('FINISHED');
  });
  it('retains eligibility after deadline', () => {
    const g = game();
    g.submissions = [sub('a', 'a', 9999, 'PENDING')];
    resolve(g, 10000);
    expect(g.phase).toBe('RESOLVING');
    g.submissions[0].verdict = 'AC';
    resolve(g, 11000);
    expect(g.outcome?.winnerId).toBe('a');
  });
  it('waits past one minute for a queued submission without changing receipt order', () => {
    const g = game();
    g.submissions = [
      { ...sub('earlier', 'a', 100, 'PENDING'), judgeCapacityDelayed: true },
      sub('later', 'b', 200, 'AC'),
    ];
    resolve(g, 300);
    advance(g, 300 + RULES.resolution + 1);
    expect(g.phase).toBe('RESOLVING');
    expect(g.forfeits).toEqual([]);
    g.submissions[0].verdict = 'AC';
    resolve(g, 300 + RULES.resolution + 2);
    expect(g.outcome).toMatchObject({ winnerId: 'a', rated: true, solveTimeMs: 100 });
  });
  it('eventually ends an unresolved capacity wait without assigning Elo', () => {
    const g = game();
    g.submissions = [{ ...sub('queued', 'a', 9999, 'PENDING'), judgeCapacityDelayed: true }];
    resolve(g, 10000);
    resolve(g, 10000 + RULES.queuedResolution);
    expect(g.phase).toBe('NO_CONTEST');
    expect(g.outcome?.rated).toBe(false);
  });
  it('resolves infrastructure ambiguity without a rating loss', () => {
    const g = game();
    g.submissions = [sub('a', 'a', 100, 'JUDGE_ERROR'), sub('b', 'b', 200, 'AC')];
    resolve(g, 300);
    resolve(g, 300 + RULES.resolution);
    expect(g.phase).toBe('NO_CONTEST');
    expect(g.outcome?.rated).toBe(false);
  });
  it('does not let a later irrelevant infrastructure error invalidate a winner', () => {
    const g = game();
    g.submissions = [sub('a', 'a', 100, 'AC'), sub('b', 'b', 200, 'JUDGE_ERROR')];
    resolve(g, 300);
    expect(g.outcome?.winnerId).toBe('a');
  });
  it('gives earlier accepted work precedence over forfeit', () => {
    const g = game();
    g.forfeits = ['a'];
    g.cutoff = 200;
    g.submissions = [sub('a', 'a', 100, 'AC')];
    resolve(g, 300);
    expect(g.outcome?.winnerId).toBe('a');
  });
  it('draws when no one solves before deadline', () => {
    const g = game();
    resolve(g, 10000);
    expect(g.outcome?.winnerId).toBeNull();
    expect(g.outcome?.rated).toBe(true);
  });
  it('never changes a final result', () => {
    const g = game();
    g.submissions = [sub('a', 'a', 100, 'AC')];
    resolve(g, 300);
    g.submissions.push(sub('b', 'b', 50, 'AC'));
    resolve(g, 400);
    expect(g.outcome?.winnerId).toBe('a');
  });
  it('cancels an unanswered ready check', () => {
    const g = newGame('m', users, 'test', 0);
    advance(g, 20000);
    expect(g.phase).toBe('CANCELLED');
  });
  it('does not penalize both disconnected players with a loss', () => {
    const g = game();
    g.endsAt = 120000;
    advance(g, 30000);
    expect(g.phase).toBe('NO_CONTEST');
  });
  it('public run AC does not win a match', () => {
    const g = game();
    g.submissions = [{ ...sub('r', 'a', 10, 'AC'), kind: 'run' }];
    resolve(g, 100);
    expect(g.phase).toBe('ACTIVE');
  });
  it('a disconnect grace that expires after the deadline cannot turn a draw into a loss', () => {
    const g = game();
    g.players[0].lastSeen = 0;
    g.players[1].lastSeen = 20000;
    advance(g, 35000);
    expect(g.outcome?.winnerId).toBeNull();
    expect(g.outcome?.reason).toContain('Time expired');
  });
  it('always respects receipt ordering across completion permutations', () => {
    for (const order of [
      [0, 1],
      [1, 0],
    ]) {
      const g = game();
      g.submissions = [sub('a', 'a', 100, 'PENDING'), sub('b', 'b', 200, 'PENDING')];
      for (const i of order) {
        g.submissions[i].verdict = 'AC';
        resolve(g, 300 + i);
      }
      expect(g.outcome?.winnerId).toBe('a');
    }
  });
});
describe('ratings and queue', () => {
  it('conserves rating for wins, losses and draws', () => {
    for (let a = 700; a < 2200; a += 73)
      for (let b = 700; b < 2200; b += 97)
        for (const score of [0, 0.5, 1]) {
          const [x, y] = elo(a, b, score);
          expect(x + y).toBe(0);
          expect(Number.isInteger(x)).toBe(true);
        }
  });
  it('moves equal ratings by 16 for a win', () => expect(elo(1200, 1200, 1)).toEqual([16, -16]));
  it('uses both players widening windows', () => {
    expect(
      compatible({ rating: 1200, joinedAt: 0 }, { rating: 1450, joinedAt: 29000 }, 30000),
    ).toBe(false);
    expect(compatible({ rating: 1200, joinedAt: 0 }, { rating: 1450, joinedAt: 0 }, 30000)).toBe(
      true,
    );
  });
  it('uses deterministic rank boundaries', () => {
    expect(rank(1199)).toBe('Silver');
    expect(rank(1200)).toBe('Gold');
  });
});
describe('exact output comparison', () => {
  it('normalizes CRLF and one terminal newline only', () => {
    expect(normalizeOutput('1\r\n')).toBe('1');
    expect(normalizeOutput('1\n\n')).toBe('1\n');
    expect(normalizeOutput('1 ')).not.toBe('1');
  });
});

describe('partial scoring settlement', () => {
  const scored = (
    id: string,
    player: string,
    time: number,
    points: number,
    verdict: Submission['verdict'] = 'WA',
  ): Submission => ({
    ...sub(id, player, time, verdict),
    score: { version: 1, points, groups: [] },
  });
  it('uses the best single eligible submission and waits for on-time results', () => {
    const g = game();
    g.scoringVersion = 1;
    g.submissions = [
      scored('a1', 'a', 100, 30),
      scored('a2', 'a', 200, 30),
      scored('b1', 'b', 300, 40),
      scored('a3', 'a', 9999, 0, 'PENDING'),
      scored('late', 'a', 10000, 100, 'AC'),
    ];
    resolve(g, 10000);
    expect(g.phase).toBe('RESOLVING');
    g.submissions[3].verdict = 'WA';
    resolve(g, 10100);
    expect(g.outcome).toMatchObject({ winnerId: 'b', rated: true, scores: [30, 40] });
  });
  it('makes a positive tie a draw and two zero scores unrated', () => {
    for (const points of [0, 30]) {
      const g = game();
      g.scoringVersion = 1;
      g.submissions = [scored('a', 'a', 100, points), scored('b', 'b', 200, points)];
      resolve(g, 10000);
      expect(g.outcome).toMatchObject({
        winnerId: null,
        rated: points > 0,
        scores: [points, points],
      });
    }
  });
  it('does not award Elo if an eligible result remains unavailable', () => {
    const g = game();
    g.scoringVersion = 1;
    g.submissions = [scored('a', 'a', 80, 60), scored('b', 'b', 90, 0, 'JUDGE_ERROR')];
    resolve(g, 10000);
    resolve(g, 10000 + RULES.resolution);
    expect(g.phase).toBe('NO_CONTEST');
    expect(g.outcome?.rated).toBe(false);
  });
  it('preserves an early fully accepted win', () => {
    const g = game();
    g.scoringVersion = 1;
    g.submissions = [scored('a', 'a', 80, 60), scored('b', 'b', 90, 100, 'AC')];
    resolve(g, 100);
    expect(g.outcome).toMatchObject({ winnerId: 'b', rated: true, scores: [60, 100], solveTimeMs: 90 });
  });
});
