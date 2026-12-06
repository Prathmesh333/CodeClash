import { rank } from '../../../packages/shared/game';
import {
  activityDays,
  usernamePattern,
  type PlayerActivity,
  type PlayerCard,
  type PlayerProfile,
} from '../../../packages/shared/players';
import { assert, json, type Env } from './env';

type CardRow = { username: string; avatar_color: string; rating: number; games_played: number };
type ProfileRow = CardRow & {
  id: string;
  bio: string;
  wins: number;
  losses: number;
  draws: number;
  public_profile: number;
  profile_complete: number;
};

function playerCard(row: CardRow): PlayerCard {
  return {
    username: row.username,
    avatarColor: row.avatar_color,
    rating: row.games_played ? row.rating : null,
    rank: row.games_played ? rank(row.rating) : null,
  };
}

export async function searchPlayers(env: Env, value: string) {
  const prefix = value.trim();
  if (!/^[A-Za-z][A-Za-z0-9_]{1,19}$/.test(prefix)) return json({ players: [] });
  // Usernames use ASCII. '{' sorts after every allowed character with NOCASE collation.
  const { results } = await env.DB.prepare(
    `SELECT username,avatar_color,rating,games_played FROM users
     WHERE public_profile=1 AND profile_complete=1
       AND username COLLATE NOCASE >= ? AND username COLLATE NOCASE < ?
     ORDER BY username COLLATE NOCASE LIMIT 20`,
  )
    .bind(prefix, prefix + '{')
    .all<CardRow>();
  return json({ players: results.map(playerCard) });
}

const completedMatch = `finished_at IS NOT NULL AND outcome_json IS NOT NULL
  AND json_extract(outcome_json,'$.reason') NOT IN ('Match cancelled before start','Ready check expired')`;

export async function playerProfile(env: Env, username: string, ownerId?: string) {
  if (!ownerId)
    assert(usernamePattern.test(username), 404, 'PLAYER_NOT_FOUND', 'Player profile unavailable.');
  const row = await env.DB.prepare(
    `SELECT id,username,avatar_color,bio,rating,games_played,wins,losses,draws,public_profile,profile_complete
     FROM users WHERE ${ownerId ? 'id=?' : 'username=? COLLATE NOCASE AND public_profile=1 AND profile_complete=1'}`,
  )
    .bind(ownerId ?? username)
    .first<ProfileRow>();
  assert(row, 404, 'PLAYER_NOT_FOUND', 'Player profile unavailable.');

  const now = new Date();
  const through = now.toISOString().slice(0, 10);
  const midnight = Date.parse(through);
  const dayMs = 86_400_000;
  const since = midnight - (activityDays - 1) * dayMs;
  const until = midnight + dayMs;
  const matchSide = (column: 'player_a' | 'player_b') =>
    `SELECT problem_id,mode,finished_at AS at,outcome_json FROM matches
     WHERE ${column}=? AND ${completedMatch}`;
  const recentSide = (column: 'player_a' | 'player_b') =>
    `SELECT * FROM (${matchSide(column)} ORDER BY finished_at DESC LIMIT 10)`;
  const [totals, grid, recent] = await env.DB.batch<Record<string, unknown>>([
    env.DB.prepare(
      `SELECT (
        (SELECT count(*) FROM matches WHERE player_a=? AND ${completedMatch}) +
        (SELECT count(*) FROM matches WHERE player_b=? AND ${completedMatch})
      ) AS count`,
    ).bind(row.id, row.id),
    env.DB.prepare(
      `SELECT date(day * 86400, 'unixepoch') AS date, sum(events) AS count
       FROM (
         SELECT finished_at / 86400000 AS day, 1 AS events FROM matches WHERE player_a=? AND finished_at>=? AND finished_at<? AND ${completedMatch}
         UNION ALL
         SELECT finished_at / 86400000 AS day, 1 AS events FROM matches WHERE player_b=? AND finished_at>=? AND finished_at<? AND ${completedMatch}
         UNION ALL
         SELECT day, attempts AS events FROM practice_activity_days WHERE user_id=? AND day>=? AND day<?
       ) GROUP BY date ORDER BY date`,
    ).bind(row.id, since, until, row.id, since, until, row.id, since / dayMs, until / dayMs),
    env.DB.prepare(
      `SELECT activity.mode AS kind, json_extract(p.public_json,'$.title') AS title, activity.at,
              CASE WHEN activity.outcome_json IS NULL THEN NULL
                   WHEN json_extract(activity.outcome_json,'$.winnerId') = ? THEN 'Won'
                   WHEN json_extract(activity.outcome_json,'$.winnerId') IS NOT NULL THEN 'Lost'
                   WHEN json_extract(activity.outcome_json,'$.rated') OR activity.mode = 'unrated' THEN 'Draw'
                   ELSE 'No contest' END AS result
       FROM (
         ${recentSide('player_a')} UNION ALL ${recentSide('player_b')}
         UNION ALL
         SELECT * FROM (SELECT problem_id,'practice' AS mode,created_at AS at,NULL AS outcome_json
                         FROM practice_attempts WHERE user_id=? ORDER BY created_at DESC LIMIT 10)
       ) activity JOIN problems p ON p.id=activity.problem_id
       ORDER BY activity.at DESC, activity.problem_id, activity.mode LIMIT 10`,
    ).bind(row.id, row.id, row.id, row.id),
  ]);

  const profile: PlayerProfile = {
    ...playerCard(row),
    bio: row.bio,
    publicProfile: row.public_profile === 1,
    profileComplete: row.profile_complete === 1,
    matchesPlayed: Number(totals.results[0]?.count ?? 0),
    rankedMatches: row.games_played,
    wins: row.wins,
    losses: row.losses,
    draws: row.draws,
    activity: { through, days: grid.results as PlayerProfile['activity']['days'] },
    recent: (
      recent.results as (Omit<PlayerActivity, 'result'> & {
        result: PlayerActivity['result'] | null;
      })[]
    ).map(({ result, ...entry }) => (result ? { ...entry, result } : entry)),
  };
  return json({ profile });
}
