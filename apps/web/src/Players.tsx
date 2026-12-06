import { useEffect, useState, type KeyboardEvent } from 'react';
import {
  activityDays,
  playerPath,
  type PlayerCard,
  type PlayerProfile,
} from '../../../packages/shared/players';
import { api } from './api';
import SiteFooter from './SiteFooter';
import ThemePicker from './ThemePicker';
import './players.css';

const dayMs = 86_400_000;
const dayFormat = new Intl.DateTimeFormat(undefined, {
  month: 'short',
  day: 'numeric',
  year: 'numeric',
  timeZone: 'UTC',
});
const monthFormat = new Intl.DateTimeFormat(undefined, { month: 'short', timeZone: 'UTC' });
const number = new Intl.NumberFormat();
const activityLabel = {
  practice: 'Practice run',
  ranked: 'Ranked duel',
  casual: 'Casual duel',
  unrated: 'Unrated duel',
};

function PlayerAvatar({ username, avatarColor }: PlayerCard) {
  return (
    <span className={`avatar player-avatar avatar-${avatarColor}`} aria-hidden="true">
      {username.slice(0, 2).toUpperCase()}
    </span>
  );
}

function ActivityCalendar({ activity }: { activity: PlayerProfile['activity'] }) {
  const [selected, setSelected] = useState(activityDays - 1);
  const counts = new Map(activity.days.map(({ date, count }) => [date, count]));
  const firstDay = Date.parse(activity.through) - (activityDays - 1) * dayMs;
  const padding = (new Date(firstDay).getUTCDay() + 6) % 7;
  const days = Array.from({ length: activityDays }, (_, index) => {
    const date = new Date(firstDay + index * dayMs);
    return { date, count: counts.get(date.toISOString().slice(0, 10)) ?? 0 };
  });
  const weeks = Math.ceil((days.length + padding) / 7);
  const total = activity.days.reduce((sum, day) => sum + day.count, 0);
  const labels = Array.from({ length: weeks }, (_, index) => {
    const firstIndex = index * 7 - padding;
    const week = days.slice(Math.max(0, firstIndex), firstIndex + 7);
    const firstOfMonth = week.find(({ date }) => date.getUTCDate() === 1);
    const day = firstOfMonth ?? (index === 0 ? week[0] : undefined);
    return day ? monthFormat.format(day.date) : '';
  });
  const description = ({ date, count }: (typeof days)[number]) =>
    `${dayFormat.format(date)} · ${number.format(count)} ${count === 1 ? 'activity' : 'activities'}`;

  function move(event: KeyboardEvent<HTMLDivElement>) {
    const offset = { ArrowUp: -1, ArrowDown: 1, ArrowLeft: -7, ArrowRight: 7 }[
      event.key as 'ArrowUp' | 'ArrowDown' | 'ArrowLeft' | 'ArrowRight'
    ];
    if (offset === undefined && !['Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const next =
      event.key === 'Home'
        ? 0
        : event.key === 'End'
          ? days.length - 1
          : Math.max(0, Math.min(days.length - 1, selected + offset));
    event.currentTarget.querySelector<HTMLButtonElement>(`[data-day="${next}"]`)?.focus();
  }

  return (
    <section className="player-panel" aria-labelledby="player-activity">
      <div className="player-panel-heading">
        <div>
          <h2 id="player-activity">Activity</h2>
          <p>Completed duels and saved practice runs over the last 365 days.</p>
        </div>
        <span className="player-active-count">
          {number.format(activity.days.length)} active {activity.days.length === 1 ? 'day' : 'days'}
        </span>
      </div>
      <div className="player-calendar-scroll">
        <div className="player-calendar">
          <div className="player-months" aria-hidden="true">
            {labels.map((label, index) => (
              <span key={index}>{label}</span>
            ))}
          </div>
          <div className="player-weekdays" aria-hidden="true">
            <span>Mon</span>
            <span>Wed</span>
            <span>Fri</span>
          </div>
          <div
            className="player-calendar-days"
            role="group"
            aria-label="Daily activity in UTC. Use arrow keys to move between days."
            onKeyDown={move}
          >
            {Array.from({ length: padding }, (_, index) => (
              <span key={index} aria-hidden="true" />
            ))}
            {days.map((day, index) => (
              <button
                key={day.date.toISOString()}
                type="button"
                data-day={index}
                data-level={Math.min(day.count, 4)}
                tabIndex={selected === index ? 0 : -1}
                aria-label={description(day)}
                aria-pressed={selected === index}
                title={description(day)}
                onFocus={() => setSelected(index)}
                onClick={() => setSelected(index)}
              />
            ))}
          </div>
        </div>
      </div>
      <div className="player-calendar-footer">
        <span>{description(days[selected])} (UTC)</span>
        <div
          className="player-activity-legend"
          aria-label="Green intensity increases with daily activity"
        >
          <span>Less</span>
          {[0, 1, 2, 3, 4].map((level) => (
            <i key={level} data-level={level} aria-hidden="true" />
          ))}
          <span>More</span>
        </div>
        <span>{number.format(total)} total</span>
      </div>
    </section>
  );
}

export function PlayerProfileView({
  username,
  editProfile,
}: {
  username?: string;
  editProfile?: () => void;
}) {
  const owner = username === undefined;
  const [profile, setProfile] = useState<PlayerProfile | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [manualCopy, setManualCopy] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    api<{ profile: PlayerProfile }>(
      owner ? '/profile/activity' : '/players/' + encodeURIComponent(username),
      undefined,
      undefined,
      controller.signal,
    )
      .then(({ profile }) => {
        if (!controller.signal.aborted) setProfile(profile);
      })
      .catch((error: Error) => {
        if (!controller.signal.aborted) setError(error.message);
      });
    return () => controller.abort();
  }, [owner, username]);
  useEffect(() => {
    if (!owner && profile) document.title = `${profile.username} | CodeClash`;
  }, [owner, profile]);
  if (!profile)
    return (
      <p className="player-panel" role={error ? 'alert' : 'status'}>
        {error || 'Loading player profile…'}
      </p>
    );

  const link = location.origin + playerPath(profile.username);
  async function updateVisibility(publicProfile: boolean) {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const saved = await api<{ publicProfile: boolean }>('/profile/visibility', { publicProfile });
      setProfile((current) => current && { ...current, publicProfile: saved.publicProfile });
      setManualCopy(false);
      setNotice(saved.publicProfile ? 'Profile published.' : 'Profile made private.');
    } catch (error) {
      setError((error as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function copyProfile() {
    try {
      await navigator.clipboard.writeText(link);
      setNotice('Profile link copied.');
    } catch {
      setManualCopy(true);
    }
  }

  return (
    <div className="player-content">
      <section className="player-panel player-identity" aria-labelledby="player-name">
        <PlayerAvatar {...profile} />
        <div className="player-identity-details">
          <h1 id="player-name">{profile.profileComplete ? profile.username : 'Your profile'}</h1>
          <p>{profile.bio}</p>
          {owner && <p>{profile.publicProfile ? 'Public profile' : 'Private profile'}</p>}
        </div>
        <div className="player-actions">
          {owner && (
            <button type="button" className="button secondary" onClick={editProfile}>
              Edit profile
            </button>
          )}
          {owner && profile.profileComplete && (
            <button
              type="button"
              className="button secondary"
              disabled={busy}
              onClick={() => void updateVisibility(!profile.publicProfile)}
            >
              {profile.publicProfile ? 'Make private' : 'Publish profile'}
            </button>
          )}
          {profile.publicProfile && (
            <button type="button" className="button primary" onClick={() => void copyProfile()}>
              Copy profile link
            </button>
          )}
        </div>
        {owner && !profile.publicProfile && (
          <p className="player-visibility-note">
            Publish to share your profile, match stats and activity with anyone.
          </p>
        )}
        {manualCopy && (
          <input
            className="player-share-input"
            aria-label="Profile link"
            readOnly
            value={link}
            onFocus={(event) => event.currentTarget.select()}
          />
        )}
        {notice && (
          <p className="player-visibility-note" role="status">
            {notice}
          </p>
        )}
        {error && (
          <p className="player-visibility-note" role="alert">
            {error}
          </p>
        )}
      </section>
      <dl className="player-stats player-panel">
        <div>
          <dt>Rank</dt>
          <dd>{profile.rank ?? 'Unranked'}</dd>
          {profile.rating !== null && <span>{number.format(profile.rating)} MMR</span>}
        </div>
        <div>
          <dt>Duels played</dt>
          <dd>{number.format(profile.matchesPlayed)}</dd>
          <span>{number.format(profile.rankedMatches)} ranked</span>
        </div>
        <div>
          <dt>Ranked record</dt>
          <dd>
            {profile.wins}W / {profile.losses}L / {profile.draws}D
          </dd>
        </div>
      </dl>
      <ActivityCalendar activity={profile.activity} />
      <section className="player-panel" aria-labelledby="player-recent">
        <h2 id="player-recent">Recent activity</h2>
        {profile.recent.length ? (
          <ul className="player-recent">
            {profile.recent.map((entry, index) => (
              <li key={index}>
                <div>
                  <strong>{entry.title}</strong>
                  <span>
                    {activityLabel[entry.kind]}
                    {entry.result && ` · ${entry.result}`}
                  </span>
                </div>
                <time dateTime={new Date(entry.at).toISOString()}>
                  {dayFormat.format(entry.at)}
                </time>
              </li>
            ))}
          </ul>
        ) : (
          <p className="player-empty">No duels or practice runs to show yet.</p>
        )}
      </section>
    </div>
  );
}

function PlayerSearch() {
  const query = new URLSearchParams(location.search).get('q')?.trim().slice(0, 20) ?? '';
  const [players, setPlayers] = useState<PlayerCard[] | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    if (query.length < 2) return;
    const controller = new AbortController();
    api<{ players: PlayerCard[] }>(
      '/players?q=' + encodeURIComponent(query),
      undefined,
      undefined,
      controller.signal,
    )
      .then(({ players }) => {
        if (!controller.signal.aborted) setPlayers(players);
      })
      .catch((error: Error) => {
        if (!controller.signal.aborted) setError(error.message);
      });
    return () => controller.abort();
  }, [query]);

  return (
    <section className="player-panel player-directory">
      <h1>Find players</h1>
      <form className="player-search" role="search" action="/players">
        <label htmlFor="player-search">Username</label>
        <div>
          <input
            id="player-search"
            type="search"
            name="q"
            minLength={2}
            maxLength={20}
            defaultValue={query}
            required
            autoComplete="off"
          />
          <button className="button primary">Search</button>
        </div>
      </form>
      {error ? (
        <p role="alert">{error}</p>
      ) : players?.length ? (
        <ul className="player-search-results">
          {players.map((player) => (
            <li key={player.username}>
              <a href={playerPath(player.username)}>
                <PlayerAvatar {...player} />
                <strong>{player.username}</strong>
                <span>{player.rank ?? 'Unranked'}</span>
              </a>
            </li>
          ))}
        </ul>
      ) : (
        <p className="player-empty" role="status">
          {players
            ? 'No public profiles found.'
            : query.length >= 2
              ? 'Searching…'
              : 'Enter at least two characters to find public profiles.'}
        </p>
      )}
    </section>
  );
}

export default function PlayersPage({ username }: { username?: string }) {
  useEffect(() => {
    document.title = username ? 'Player profile | CodeClash' : 'Find players | CodeClash';
  }, [username]);
  return (
    <div className="players-page">
      <a className="skip-link" href="#main">
        Skip to content
      </a>
      <header className="players-header">
        <a className="cc-brand" href="/">
          <span className="cc-brand-name">
            <span>CODE</span>
            <span>CLASH</span>
          </span>
        </a>
        <nav aria-label="Player navigation">
          <a href="/players">Find players</a>
          <a href="/app">Arena</a>
        </nav>
        <ThemePicker />
      </header>
      <main id="main" className="players-main">
        {username ? <PlayerProfileView username={username} /> : <PlayerSearch />}
      </main>
      <SiteFooter />
    </div>
  );
}
