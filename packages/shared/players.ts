export const usernamePattern = /^[A-Za-z][A-Za-z0-9_]{2,19}$/;
export const activityDays = 365;

export function playerPath(username: string) {
  return '/u/' + encodeURIComponent(username.toLowerCase());
}

export type PlayerCard = {
  username: string;
  avatarColor: string;
  rating: number | null;
  rank: string | null;
};

export type PlayerActivity = {
  kind: 'practice' | 'ranked' | 'casual' | 'unrated';
  title: string;
  at: number;
  result?: 'Won' | 'Lost' | 'Draw' | 'No contest';
};

export type PlayerProfile = PlayerCard & {
  bio: string;
  publicProfile: boolean;
  profileComplete: boolean;
  matchesPlayed: number;
  rankedMatches: number;
  wins: number;
  losses: number;
  draws: number;
  activity: { through: string; days: { date: string; count: number }[] };
  recent: PlayerActivity[];
};
