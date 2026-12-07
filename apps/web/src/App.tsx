import Presence from './Presence';
import { BrandLink, BrandSpinner } from './BrandReveal';
import SplitPane from './SplitPane';
import CustomRun from './python/CustomRun';
import AuthPage from './AuthPage';
import SiteFooter from './SiteFooter';
import { readDraft, saveDraft, useStorageChoice } from './storage';
import ProfileDialog from './ProfileDialog';
import Settings from './Settings';
import Dashboard from './Dashboard';
import { usePythonRun, PythonResults } from './python/usePythonRun';
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import type { User } from '../../../packages/shared/game';
import { rank } from '../../../packages/shared/game';
import { playerPath } from '../../../packages/shared/players';
import type { Snapshot } from '../../../packages/protocol';
import { api } from './api';
const scoringGroupLabels = { small: 'Small inputs', edge: 'Edge cases', full: 'Full constraints' };
const Practice = lazy(() => import('./Practice'));
const CodeEditor = lazy(() => import('./CodeEditor'));
const PlayerProfileView = lazy(() =>
  import('./Players').then((module) => ({ default: module.PlayerProfileView })),
);
type Health = {
  local: boolean;
  judge: string;
  github?: boolean;
  google?: boolean;
  email?: boolean;
  casual?: boolean;
  ranked?: boolean;
};
type Queue = {
  state: 'IDLE' | 'QUEUED' | 'MATCHED';
  joinedAt?: number;
  waiting?: number;
  matchId?: string;
  mode?: 'casual' | 'ranked';
};
type History = {
  id: string;
  problemTitle: string;
  mode: string;
  finished_at: number;
  outcome_json: string;
};
type Page = 'arena' | 'leaderboard' | 'history' | 'practice' | 'settings' | 'profile';
function pageFromUrl(): Page {
  const view = new URL(location.href).searchParams.get('view');
  return ['leaderboard', 'history', 'practice', 'profile'].includes(view ?? '')
    ? (view as Page)
    : 'arena';
}
const icons = {
  arena: (
    <>
      <path d="m5 3 16 16-2 2L3 5zM15 3l6 2-7 7M3 21l7-7M3 15l6 6" />
    </>
  ),
  leaderboard: (
    <>
      <path d="M4 21V12h5v9M10 21V4h5v17M16 21v-6h5v6" />
    </>
  ),
  history: (
    <>
      <path d="M3 10a9 9 0 1 1 1 8M3 4v6h6M12 7v6l4 2" />
    </>
  ),
  code: (
    <>
      <path d="m8 6-6 6 6 6m8-12 6 6-6 6m-3-15-2 18" />
    </>
  ),
  check: <path d="m5 12 4 4L20 5" />,
  clock: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" />
    </>
  ),
};
function Icon({ name }: { name: keyof typeof icons }) {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {icons[name]}
    </svg>
  );
}
function RankBadge({ small = false }: { small?: boolean }) {
  return (
    <div className={'rank-badge ' + (small ? 'small' : '')} aria-hidden="true">
      <svg viewBox="0 0 120 140">
        <path
          d="M60 7 108 35v57l-48 40-48-40V35z"
          fill="#262d20"
          stroke="#b8cc75"
          strokeWidth="1"
        />
        <path d="m60 23 33 21v39l-33 29-33-29V44z" fill="#c4de83" />
        <path d="m60 23 33 21-33 18-33-18z" fill="#e2f3b5" />
        <path d="M60 62v50L27 83V44z" fill="#839757" />
        <path d="m43 76 17-25 17 25-17 19z" fill="#202b1b" />
        <path d="m46 79 14-22 14 22-14-8z" fill="#e1f4ab" />
      </svg>
    </div>
  );
}
export default function App() {
  const [profileOpen, setProfileOpen] = useState(false);
  const promptedProfile = useRef<string | null>(null);
  const [user, setUser] = useState<User | null>(null),
    [health, setHealth] = useState<Health | null>(null),
    [page, setPageState] = useState<Page>(pageFromUrl);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const setPage = useCallback((next: Page) => {
    const url = new URL(location.href);
    if (pageFromUrl() !== next) {
      if (next === 'arena') url.searchParams.delete('view');
      else url.searchParams.set('view', next);
      window.history.pushState(null, '', url);
    }
    setPageState(next);
  }, []);
  useEffect(() => {
    const restore = () => {
      setPageState(pageFromUrl());
      setProfileOpen(false);
      setSettingsOpen(false);
    };
    window.addEventListener('popstate', restore);
    return () => window.removeEventListener('popstate', restore);
  }, []);
  const [loading, setLoading] = useState(true),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false);
  const [queue, setQueue] = useState<Queue>({ state: 'IDLE' }),
    [matchId, setMatchId] = useState<string | null>(sessionStorage.getItem('matchId'));
  const [players, setPlayers] = useState<(User & { public_profile?: number })[] | null>(null),
    [history, setHistory] = useState<History[] | null>(null);
  const [leaderboardError, setLeaderboardError] = useState('');
  const [historyError, setHistoryError] = useState('');
  const mainRef = useRef<HTMLElement>(null);
  useEffect(() => {
    if (loading) {
      document.title = 'CodeClash';
      return;
    }
    const title = !user
      ? location.pathname === '/register'
        ? 'Join'
        : 'Sign in'
      : matchId && page === 'arena'
        ? 'Match'
        : {
            arena: 'Arena',
            practice: 'Practice',
            leaderboard: 'Leaderboard',
            history: 'Match history',
            settings: 'Settings',
            profile: 'Profile',
          }[page];
    document.title =
      !user && location.pathname === '/'
        ? 'Python coding duels and DSA practice | CodeClash'
        : `${title} | CodeClash`;
  }, [loading, user, page, matchId]);
  useEffect(() => {
    const surface = mainRef.current;
    if (!surface || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    // Animate the existing surface without remounting the editor or changing focus.
    const animation = surface.animate(
      [
        { opacity: 0.65, transform: 'translateY(8px)' },
        { opacity: 1, transform: 'translateY(0)' },
      ],
      { duration: 260, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' },
    );
    const preference = window.matchMedia('(prefers-reduced-motion: reduce)');
    const cancel = () => {
      if (preference.matches) animation.cancel();
    };
    preference.addEventListener('change', cancel);
    return () => {
      animation.cancel();
      preference.removeEventListener('change', cancel);
    };
  }, [page, user?.id, matchId]);
  const refresh = useCallback(async () => {
    const { user: u } = await api<{ user: User | null }>('/me');
    if (u && location.pathname !== '/app') window.history.replaceState(null, '', '/app');
    if (!u && !['/', '/login', '/register'].includes(location.pathname))
      window.history.replaceState(null, '', '/login');
    setUser(u);
    return u;
  }, []);
  useEffect(() => {
    Promise.all([refresh(), api<Health>('/health').then(setHealth)])
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, [refresh]);
  useEffect(() => {
    const expired = () => {
      setUser(null);
      setMatchId(null);
      setQueue({ state: 'IDLE' });
      location.replace('/login');
    };
    window.addEventListener('codeclash:session-expired', expired);
    return () => window.removeEventListener('codeclash:session-expired', expired);
  }, []);
  useEffect(() => {
    if (user && user.profile_complete === 0 && promptedProfile.current !== user.id) {
      promptedProfile.current = user.id;
      setProfileOpen(true);
    }
  }, [user]);
  useEffect(() => {
    if (matchId) sessionStorage.setItem('matchId', matchId);
    else sessionStorage.removeItem('matchId');
  }, [matchId]);
  // Queue state only needs polling while queued or idle; an in-progress match is driven by its
  // room socket, so polling then would add load and could re-assert a stale ticket.
  useEffect(() => {
    if (!user || matchId || busy) return;
    let cancelled = false,
      timer: ReturnType<typeof setTimeout>;
    const controller = new AbortController();
    const poll = async () => {
      try {
        const q = await api<Queue>('/matchmaking/status', undefined, undefined, controller.signal);
        if (cancelled) return;
        setQueue(q);
        if (q.matchId) setMatchId(q.matchId);
        else if (q.state === 'QUEUED') timer = setTimeout(poll, 3000);
      } catch (e) {
        if (!cancelled) {
          setError((e as Error).message);
          timer = setTimeout(poll, 3000);
        }
      }
    };
    void poll();
    return () => {
      cancelled = true;
      controller.abort();
      clearTimeout(timer);
    };
  }, [user?.id, matchId, busy, queue.state]);
  useEffect(() => {
    if (!user) return;
    const controller = new AbortController();
    const { signal } = controller;
    if (page === 'leaderboard') {
      setLeaderboardError('');
      api<{ players: (User & { public_profile?: number })[] }>(
        '/leaderboard', undefined, undefined, signal,
      )
        .then(({ players }) => {
          if (!signal.aborted) setPlayers(players);
        })
        .catch(() => {
          if (!signal.aborted) setLeaderboardError('Couldn’t load the leaderboard.');
        });
    }
    if (page === 'history') {
      setHistoryError('');
      api<{ matches: History[] }>('/matches', undefined, undefined, signal)
        .then(({ matches }) => {
          if (!signal.aborted) setHistory(matches);
        })
        .catch(() => {
          if (!signal.aborted) setHistoryError('Couldn’t load your match history.');
        });
    }
    return () => controller.abort();
  }, [page, user?.id, matchId]);
  async function action(fn: () => Promise<unknown>) {
    setBusy(true);
    setError('');
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Please try again.');
    } finally {
      setBusy(false);
    }
  }
  function join(mode?: Queue['mode']) {
    if (user?.profile_complete === 0) {
      setProfileOpen(true);
      return;
    }
    if (!user) {
      location.assign('/login');
      return;
    }
    setPage('arena');
    void action(async () => {
      setMatchId(null);
      const q = await api<Queue>('/matchmaking/join', { mode });
      setQueue(q);
      if (q.matchId) setMatchId(q.matchId);
    });
  }
  function clearDrafts() {
    for (const key of Object.keys(localStorage))
      if (key.startsWith('rdsa:')) localStorage.removeItem(key);
  }
  if (!user) {
    return (
      <AuthPage
        loading={loading}
        error={error}
        health={health}
        busy={busy}
        choose={(id) =>
          void action(async () => {
            await api('/auth/local', { id });
            await refresh();
          })
        }
      />
    );
  }
  return (
    <div className="app-shell">
      <a className="skip-link" href="#main">
        Skip to content
      </a>
      <header className="cc-header">
        <BrandLink
          href="/app"
          onClick={(e) => {
            if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
            e.preventDefault();
            setPage('arena');
          }}
        />
        <nav aria-label="Main navigation">
          {(['arena', 'practice', 'leaderboard', 'history'] as Page[]).map((p) => (
            <button
              key={p}
              aria-current={page === p ? 'page' : undefined}
              className={page === p ? 'active' : ''}
              onClick={() => setPage(p)}
            >
              {p === 'arena'
                ? 'The arena'
                : p === 'history'
                  ? 'Match history'
                  : p === 'practice'
                    ? 'Solo practice'
                    : 'Leaderboard'}
            </button>
          ))}
        </nav>
        <Presence key={user.id} userId={user.id} />
        <div className="topbar-right">
          <a
            className="button secondary navbar-profile"
            href="/app?view=profile"
            aria-label="Your profile"
            aria-current={page === 'profile' ? 'page' : undefined}
            title="Your profile"
            onClick={(event) => {
              if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
              event.preventDefault();
              setPage('profile');
            }}
          >
            <span className={`avatar avatar-${user.avatar_color ?? 'blue'}`} aria-hidden="true">
              {(user.profile_complete === 0 ? 'You' : user.username).slice(0, 2).toUpperCase()}
            </span>
          </a>
          <button
            className="button secondary"
            aria-haspopup="dialog"
            aria-expanded={settingsOpen}
            onClick={() => setSettingsOpen(true)}
          >
            Settings
          </button>
        </div>
      </header>
      {settingsOpen && (
        <Settings
          onClose={() => setSettingsOpen(false)}
          user={user}
          busy={busy}
          editProfile={() => setProfileOpen(true)}
          signOut={() =>
            void action(async () => {
              await api('/auth/logout', {});
              clearDrafts();
              setUser(null);
              setMatchId(null);
              setQueue({ state: 'IDLE' });
              location.assign('/login');
            })
          }
        />
      )}
      {profileOpen && user && (
        <ProfileDialog
          user={user}
          onClose={() => setProfileOpen(false)}
          onSaved={async () => {
            await refresh();
          }}
        />
      )}
      <div className="main-shell">
        <main
          ref={mainRef}
          id="main"
          className={matchId && page === 'arena' ? 'main-content in-match' : 'main-content'}
        >
          {error && (
            <div className="error-banner" role="alert">
              {error}
              <button aria-label="Dismiss error" onClick={() => setError('')}>
                ×
              </button>
            </div>
          )}
          {!loading && matchId && user && (
            <div hidden={page !== 'arena'}>
              <MatchView
                key={matchId}
                id={matchId}
                user={user}
                health={health}
                onError={setError}
                onLeave={() => {
                  setMatchId(null);
                  void refresh();
                }}
                onNext={setMatchId}
                onSettled={() => void refresh()}
              />
            </div>
          )}
          {loading ? (
            <BrandSpinner label="Connecting to the arena…" />
          ) : page === 'profile' ? (
            <Suspense fallback={<BrandSpinner label="Loading profile…" />}>
              <PlayerProfileView
                key={JSON.stringify([user.id, user.username, user.bio, user.avatar_color, user.profile_complete])}
                editProfile={() => setProfileOpen(true)}
              />
            </Suspense>
          ) : page === 'practice' ? (
            <Suspense fallback={<BrandSpinner label="Loading practice…" />}>
              <Practice userId={user.id} />
            </Suspense>
          ) : page === 'arena' ? (
            matchId && user ? null : (
              <>
                <Dashboard
                  user={user}
                  casual={health?.casual ?? false}
                  ranked={health?.ranked ?? false}
                  unavailable={
                    !!health && !health.local && !health.casual && health.judge !== 'configured'
                  }
                  busy={busy}
                  queuedMode={queue.state === 'QUEUED' ? queue.mode ?? (health?.casual ? 'casual' : 'ranked') : undefined}
                  join={join}
                />
                {queue.state === 'QUEUED' && (
                  <QueueCard
                    queue={queue}
                    cancel={() =>
                      void action(async () => setQueue(await api<Queue>('/matchmaking/leave', {})))
                    }
                  />
                )}
              </>
            )
          ) : page === 'leaderboard' ? (
            <>
              <h1 className="page-title">Leaderboard</h1>
              <p className="page-intro">
                Verified ranked matches count toward the leaderboard. Casual matches leave ratings unchanged.
              </p>
              <a className="button secondary" href="/players">Find players</a>
              {leaderboardError && (
                <p className="error-banner" role="alert">{leaderboardError}</p>
              )}
              {players && (
                <div className="table-card">
                  <table>
                    <thead>
                      <tr>
                        <th>Position</th>
                        <th>Player</th>
                        <th>Rank</th>
                        <th>MMR</th>
                        <th>Wins</th>
                      </tr>
                    </thead>
                    <tbody>
                      {players.map((p, i) => (
                        <tr key={p.id} className={p.id === user?.id ? 'you-row' : ''}>
                          <td className="position">{String(i + 1).padStart(2, '0')}</td>
                          <td>
                            <span className={`avatar inline avatar-${p.avatar_color ?? 'blue'}`}>
                              {p.username.slice(0, 2).toUpperCase()}
                            </span>
                            {p.public_profile === 1 ? (
                              <a className="player-name-link" href={playerPath(p.username)}>{p.username}</a>
                            ) : p.username}
                            {p.id === user?.id && <span className="you-tag">YOU</span>}
                          </td>
                          <td>{rank(p.rating)}</td>
                          <td className="rating-cell">{p.rating}</td>
                          <td>{p.wins}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {players.length === 0 && (
                    <div className="empty-state">No verified ranked results yet.</div>
                  )}
                </div>
              )}
              {!players && !leaderboardError && <BrandSpinner label="Loading leaderboard…" />}
            </>
          ) : (
            <>
              <h1 className="page-title">Match history</h1>
              <p className="page-intro">Your completed matches and their final outcomes.</p>
              {historyError && <p className="error-banner" role="alert">{historyError}</p>}
              {!user ? (
                <div className="empty-state">
                  <Icon name="history" />
                  <h2>Sign in to see your matches.</h2>
                  <button className="button primary" onClick={() => location.assign('/login')}>
                    Sign in
                  </button>
                </div>
              ) : !history ? (
                !historyError && <BrandSpinner label="Loading match history…" />
              ) : !history.length ? (
                <div className="empty-state">
                  <Icon name="arena" />
                  <h2>No completed matches yet.</h2>
                  <p>Play your first match to start building your record.</p>
                  <button className="button primary" onClick={() => join()}>
                    Enter the arena
                  </button>
                </div>
              ) : (
                <div className="history-list">
                  {history.map((h) => {
                    const outcome = JSON.parse(h.outcome_json);
                    return (
                      <button
                        className="history-row"
                        key={h.id}
                        onClick={() => {
                          setMatchId(h.id);
                          setPage('arena');
                        }}
                      >
                        <span
                          className={'result-label ' + (outcome.winnerId === user.id ? 'win' : '')}
                        >
                          {!outcome.rated && h.mode === 'ranked'
                            ? 'No contest'
                            : outcome.winnerId === null
                              ? 'Draw'
                              : outcome.winnerId === user.id
                                ? 'Victory'
                                : 'Defeat'}
                        </span>
                        <div>
                          <strong>{h.problemTitle}</strong>
                          <span>
                            {h.mode} · {new Date(h.finished_at).toLocaleDateString()}
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </>
          )}
        </main>
      </div>
      <SiteFooter />
    </div>
  );
}
function Stat({ label, value, detail }: { label: string; value: string | number; detail: string }) {
  return (
    <div className="stat">
      <span className="stat-label">{label}</span>
      <strong className="stat-value">{value}</strong>
      <span className="stat-detail">{detail}</span>
    </div>
  );
}
function Step({
  n,
  icon,
  title,
  text,
}: {
  n: string;
  icon: keyof typeof icons;
  title: string;
  text: string;
}) {
  return (
    <article className="step">
      <div className="step-top">
        <span>{n}</span>
        <Icon name={icon} />
      </div>
      <h3>{title}</h3>
      <p>{text}</p>
    </article>
  );
}
function QueueCard({ queue, cancel }: { queue: Queue; cancel: () => void }) {
  const radarRef = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const radar = radarRef.current;
    if (!radar) return;
    let visible = false;
    const visibility = () => {
      radar.style.animationPlayState = visible && !document.hidden ? 'running' : 'paused';
    };
    const observer = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      visibility();
    });
    observer.observe(radar);
    document.addEventListener('visibilitychange', visibility);
    return () => {
      observer.disconnect();
      document.removeEventListener('visibilitychange', visibility);
    };
  }, []);
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  return (
    <section className="queue-card" aria-live="polite">
      <span className="radar" ref={radarRef} aria-hidden="true" />
      <div>
        <strong>Looking for {queue.mode === 'ranked' ? 'a ranked' : 'your next'} opponent</strong>
        <p>
          {queue.mode === 'ranked' ? 'Matching near your rating' : 'Searching for a player'} ·{' '}
          {Math.max(0, Math.floor((now - (queue.joinedAt ?? now)) / 1000))}s
        </p>
      </div>
      <button className="button secondary" onClick={cancel}>
        Cancel search
      </button>
    </section>
  );
}
function MatchView({
  id,
  user,
  health,
  onError,
  onLeave,
  onNext,
  onSettled,
}: {
  id: string;
  user: User;
  health: Health | null;
  onError: (e: string) => void;
  onLeave: () => void;
  onNext: (id: string) => void;
  onSettled: () => void;
}) {
  const storageChoice = useStorageChoice();
  const [game, setGame] = useState<Snapshot | null>(null),
    [connected, setConnected] = useState(false),
    [busy, setBusy] = useState(false),
    [tab, setTab] = useState('problem');
  const [source, setSource] = useState(readDraft(`rdsa:${user.id}:${id}`)),
    [now, setNow] = useState(Date.now());
  const offset = useRef(0),
    lastRevision = useRef(-1),
    settled = useRef(false),
    receivedProblem = useRef(false),
    requestKey = useRef<{ fingerprint: string; key: string } | null>(null);
  const accept = useCallback(
    (g: Snapshot) => {
      if (g.revision < lastRevision.current) return;
      lastRevision.current = g.revision;
      offset.current = g.serverTime - Date.now();
      if (
        g.nextMatchId &&
        g.rematchVotes.includes(user.id) &&
        g.serverTime - (g.finishedAt ?? 0) < 60000
      ) {
        onNext(g.nextMatchId);
        return;
      }
      setGame(g);
      if (g.settled && !settled.current) {
        settled.current = true;
        onSettled();
      }
    },
    [onSettled, onNext, user.id],
  );
  const acceptRef = useRef(accept);
  acceptRef.current = accept;
  useEffect(() => {
    let stop = false,
      ws: WebSocket | undefined,
      retry: ReturnType<typeof setTimeout>,
      attempt = 0,
      pingSentAt = 0;
    // The room socket delivers the authoritative snapshot on connect, so the HTTP snapshot is only a
    // fallback: requesting it in the happy path doubles Durable Object traffic for no new state.
    const resync = () => {
      if (stop || lastRevision.current >= 0) return;
      api<Snapshot>(`/match/${id}`)
        .then((g) => acceptRef.current(g))
        .catch((e) => onError(e.message));
    };
    const fallback = setTimeout(resync, 3000);
    const connect = () => {
      if (stop) return;
      ws = new WebSocket(
        `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/api/match/${id}/ws`,
      );
      ws.onopen = () => {
        attempt = 0;
        setConnected(true);
        pingSentAt = 0;
      };
      ws.onmessage = (e) => {
        try {
          pingSentAt = 0;
          const msg = JSON.parse(e.data);
          if (msg.type === 'match.snapshot') {
            acceptRef.current(msg.payload);
            clearTimeout(fallback);
          }
        } catch {
          /* A malformed frame cannot change authoritative UI state. */
        }
      };
      ws.onclose = (e) => {
        setConnected(false);
        if (e.code === 4001) {
          stop = true;
          onError('This match is open in another tab. Reload here to reconnect.');
          return;
        }
        resync();
        if (!stop)
          retry = setTimeout(connect, Math.min(10000, 500 * 2 ** attempt++) + Math.random() * 200);
      };
      ws.onerror = () => ws?.close();
    };
    connect();
    const heartbeat = setInterval(() => {
      if (ws?.readyState !== WebSocket.OPEN) return;
      if (pingSentAt) {
        if (Date.now() - pingSentAt > 15000) ws.close();
        return;
      }
      pingSentAt = Date.now();
      ws.send(JSON.stringify({ protocolVersion: 1, type: 'client.ping' }));
    }, 5000);
    const timer = setInterval(() => setNow(Date.now() + offset.current), 250);
    return () => {
      stop = true;
      clearTimeout(retry);
      clearTimeout(fallback);
      clearInterval(heartbeat);
      clearInterval(timer);
      ws?.close();
    };
  }, [id]);
  useEffect(() => {
    if (game?.problem && !receivedProblem.current) {
      receivedProblem.current = true;
      setSource((current) => current || game.problem!.starterCode);
    }
  }, [game?.problem]);
  useEffect(() => {
    if (source) saveDraft(`rdsa:${user.id}:${id}`, source);
  }, [source, id, user.id, storageChoice]);
  async function mutate(action: string, data: unknown = {}) {
    setBusy(true);
    onError('');
    try {
      const g = await api<Snapshot & { matchId?: string }>(`/match/${id}/${action}`, data);
      if (g.matchId) onNext(g.matchId);
      else if (g.id) acceptRef.current(g);
    } catch (e) {
      onError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const localRun = usePythonRun();
  async function completeCasual() {
    if (!game?.problem || busy || localRun.status) return;
    setBusy(true);
    onError('');
    setTab('results');
    try {
      const results = await localRun.run(source, game.problem.examples);
      if (results?.length && results.every((result) => result.verdict === 'PASS')) {
        await mutate('claim');
      } else onError('Pass every public example before reporting completion.');
    } finally {
      setBusy(false);
    }
  }
  async function execute(kind: 'submit') {
    setBusy(true);
    onError('');
    const fingerprint = kind + source;
    if (requestKey.current?.fingerprint !== fingerprint)
      requestKey.current = {
        fingerprint,
        key: Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) =>
          byte.toString(16).padStart(2, '0'),
        ).join(''),
      };
    try {
      await api(
        `/match/${id}/${kind}`,
        { language: 'python', source, problemVersion: 1 },
        requestKey.current.key,
      );
      requestKey.current = null;
      setTab('results');
    } catch (e) {
      onError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  if (!game)
    return (
      <div className="empty-state">
        <BrandSpinner label="Joining your match…" compact />
        <button className="button secondary" onClick={onLeave}>
          Back to arena
        </button>
      </div>
    );
  const me = game.players.find((p) => p.id === user.id)!,
    opponent = game.players.find((p) => p.id !== user.id)!;
  const done = ['FINISHED', 'CANCELLED', 'NO_CONTEST'].includes(game.phase),
    seconds = Math.max(0, Math.ceil(((game.endsAt ?? now) - now) / 1000));
  const pending = game.submissions.some((s) => s.verdict === 'PENDING');
  const editable = game.phase === 'ACTIVE' && !done;
  return (
    <>
      <div className="match-heading">
        <div>
          <div className="page-eyebrow">
            {game.mode === 'casual' ? 'CASUAL · UNVERIFIED' : game.mode.toUpperCase()} DUEL{' '}
            <span className="alpha-tag">PYTHON</span>
          </div>
          <h1>
            {done
              ? 'The results are in.'
              : game.phase === 'WAITING_READY'
                ? 'Your opponent is here.'
                : 'Make every line count.'}
          </h1>
        </div>
        <span className={'connection ' + (connected ? 'online' : '')}>
          {connected ? 'Live connection' : 'Reconnecting…'}
        </span>
      </div>
      <div className="versus-bar">
        <div className="duelist">
          <span className={`avatar avatar-${me.avatar_color ?? 'blue'}`}>
            {me.username.slice(0, 2)}
          </span>
          <div>
            <strong>
              {me.username} <span className="you-tag">YOU</span>
            </strong>
            <span>
              {rank(me.rating)} · {me.rating} MMR
            </span>
          </div>
        </div>
        <div className="match-timer">
          <Icon name="clock" />
          <strong>
            {game.phase === 'COUNTDOWN'
              ? Math.max(0, Math.ceil((game.startedAt! - now) / 1000))
              : game.phase === 'WAITING_READY'
                ? 'READY?'
                : done
                  ? 'FINISHED'
                  : `${Math.floor(seconds / 60)
                      .toString()
                      .padStart(2, '0')}:${(seconds % 60).toString().padStart(2, '0')}`}
          </strong>
        </div>
        <div className="duelist opponent">
          <div>
            <strong>{opponent.username}</strong>
            <span>
              {rank(opponent.rating)} · {opponent.rating} MMR
            </span>
          </div>
          <span className={`avatar rival avatar-${opponent.avatar_color ?? 'blue'}`}>
            {opponent.username.slice(0, 2)}
          </span>
        </div>
      </div>
      {game.phase === 'WAITING_READY' || game.phase === 'COUNTDOWN' ? (
        <section className="ready-screen">
          <RankBadge small />
          <h2>
            {game.phase === 'COUNTDOWN' ? 'One problem. One winner.' : 'Good luck. Have fun.'}
          </h2>
          <p>
            {game.phase === 'COUNTDOWN'
              ? 'The problem unlocks when the countdown ends.'
              : me.ready
                ? 'You’re ready. Waiting for your opponent…'
                : 'Both players must be ready before the problem is revealed.'}
          </p>
          {game.phase === 'WAITING_READY' && (
            <button
              className="button primary"
              disabled={busy || me.ready}
              onClick={() => void mutate('ready')}
            >
              {me.ready ? 'Ready ✓' : 'I’m ready'}
            </button>
          )}
          <button className="text-button" onClick={() => void mutate('forfeit')}>
            Leave match
          </button>
        </section>
      ) : (
        <>
          {done && (
            <section className="result-banner" aria-live="polite">
              <div>
                <span className="page-eyebrow">
                  {game.outcome?.rated ? 'RANKED RESULT' : 'NO RATING CHANGE'}
                </span>
                <h2>
                  {game.phase === 'NO_CONTEST'
                    ? 'No contest'
                    : game.phase === 'CANCELLED'
                      ? 'Match cancelled'
                      : game.outcome?.winnerId === user.id
                        ? 'Victory. Well played.'
                        : game.outcome?.winnerId
                          ? 'A worthy opponent.'
                          : 'An even match.'}
                </h2>
                <p>
                  {game.outcome?.reason} {game.settled ? 'Result saved.' : 'Saving result…'}
                </p>
                {game.outcome?.scores && (
                  <p>
                    {game.players
                      .map(
                        (player, index) => `${player.username} ${game.outcome!.scores![index]}/100`,
                      )
                      .join(' · ')}
                  </p>
                )}
                {game.outcome?.solveTimeMs !== undefined && (
                  <p>First full solve in {Math.floor(game.outcome.solveTimeMs / 1000)} seconds.</p>
                )}
              </div>
              <div className="result-actions">
                <button className="button primary" onClick={onLeave}>
                  Back to arena
                </button>
                {now - (game.finishedAt ?? 0) < 30000 &&
                 game.settled && (game.mode === 'casual' || !health?.casual) && (
                  <button
                    className="button secondary"
                    disabled={busy || game.rematchVotes.includes(user.id)}
                    onClick={() => void mutate('rematch')}
                  >
                    {game.rematchVotes.includes(user.id)
                      ? 'Waiting for rematch…'
                      : 'Rematch · unrated'}
                  </button>
                )}
              </div>
            </section>
          )}
          {game.phase === 'RESOLVING' && (
            <div className="setup-note">
              <BrandSpinner
                label="Checking submissions. Your original submission time still counts."
                compact
              />
            </div>
          )}
          {game.problem && (
            <SplitPane
              label="Resize duel problem and editor"
              first={
                <section className="problem-panel">
                  <div className="panel-tabs">
                    <button
                      className={tab === 'problem' ? 'selected' : ''}
                      onClick={() => setTab('problem')}
                    >
                      Problem
                    </button>
                    <button
                      className={tab === 'results' ? 'selected' : ''}
                      onClick={() => setTab('results')}
                    >
                      Your submissions <span>{game.submissions.length}</span>
                    </button>
                  </div>
                  {tab === 'problem' ? (
                    <div className="problem-content">
                      <div className="problem-tags">
                        <span data-difficulty={game.problem.difficulty.toLowerCase()}>
                          {game.problem.difficulty}
                        </span>
                        <span>{game.problem.topic}</span>
                      </div>
                      <h2>{game.problem.title}</h2>
                      <p>{game.problem.statement}</p>
                      {game.scoringVersion === 1 && (
                        <p>
                          Small inputs: 30 points. Edge cases: 30 points. Full constraints: 40
                          points. The first full solve wins. Otherwise, your best submission counts
                          at the deadline.
                        </p>
                      )}
                      <h3>Input</h3>
                      <p>{game.problem.inputFormat}</p>
                      <h3>Output</h3>
                      <p>{game.problem.outputFormat}</p>
                      {game.problem.examples.map((example, i) => (
                        <div className="example" key={i}>
                          <h3>Example {i + 1}</h3>
                          <div>
                            <label>INPUT</label>
                            <pre>{example.input}</pre>
                            <label>OUTPUT</label>
                            <pre>{example.output}</pre>
                          </div>
                          {example.explanation && <p>{example.explanation}</p>}
                        </div>
                      ))}
                      <h3>Constraints</h3>
                      <ul>
                        {game.problem.constraints.map((c) => (
                          <li key={c}>{c}</li>
                        ))}
                      </ul>
                    </div>
                  ) : (
                    <div className="submissions-panel">
                      <CustomRun source={source} run={localRun} disabled={!editable} />
                      <PythonResults run={localRun} />
                      {!game.submissions.length ? (
                        <div className="empty-state">
                          <Icon name="code" />
                          <h3>Test your first idea.</h3>
                          <p>Run examples or submit a solution to see your results here.</p>
                        </div>
                      ) : (
                        [...game.submissions].reverse().map((s) => (
                          <article className="submission" key={s.id}>
                            <div>
                              <strong className={s.verdict === 'AC' ? 'accepted' : ''}>
                                {s.verdict === 'PENDING'
                                  ? s.waitingForJudge ? 'Waiting for a judge slot…' : 'Judging…'
                                  : s.verdict === 'JUDGE_ERROR'
                                    ? 'Judge unavailable'
                                    : s.verdict}
                              </strong>
                              <span>
                                {s.kind === 'run' ? 'Public examples' : 'Hidden tests'} ·{' '}
                                {new Date(s.receiptMs).toLocaleTimeString()}
                                {s.score ? ` · ${s.score.points}/100 points` : ''}
                              </span>
                            </div>
                            {s.score && (
                              <p>
                                {s.score.groups
                                  .map(
                                    (group) =>
                                      scoringGroupLabels[group.id] +
                                      ': ' +
                                      (group.verdict === 'AC' ? 'passed' : group.verdict),
                                  )
                                  .join(' · ')}
                              </p>
                            )}
                            {s.output && <pre>{s.output}</pre>}
                          </article>
                        ))
                      )}
                    </div>
                  )}
                </section>
              }
              second={
                <section className="editor-panel">
                  <div className="editor-toolbar">
                    <span>
                      <Icon name="code" /> solution.py
                    </span>
                    <span>
                      Python 3 <span className="tiny-dot" />
                    </span>
                  </div>
                  <div className="editor-container">
                    <Suspense fallback={<BrandSpinner label="Loading editor…" />}>
                      <CodeEditor value={source} onChange={setSource} disabled={done} />
                    </Suspense>
                  </div>
                  <div className="editor-bottom">
                    <span>Saved in this browser</span>
                    <div>
                      <button
                        className="button secondary"
                        disabled={!editable || !!localRun.status}
                        onClick={() => {
                          setTab('results');
                          void localRun.run(source, game.problem!.examples);
                        }}
                      >
                        Run examples
                      </button>
                      <button
                        className="button primary"
                        disabled={!editable || busy || pending || !!localRun.status}
                        onClick={() =>
                          void (game.mode === 'casual' ? completeCasual() : execute('submit'))
                        }
                      >
                        {game.mode === 'casual' ? 'Check & finish' : 'Submit'}
                      </button>
                    </div>
                  </div>
                  {health?.judge === 'unavailable' && (
                    <div className="editor-notice">
                      {game.mode === 'casual'
                        ? 'Pass the public examples to report completion. Results are unverified and never change ratings.'
                        : 'Run examples on your device. Ranked Submit needs the server judge, which is not configured yet.'}
                    </div>
                  )}
                </section>
              }
            />
          )}
          {!done && (
            <div className="match-foot">
              <span>
                {game.mode === 'casual'
                  ? 'First reported completion ends the duel. Casual results are unverified.'
                  : 'First correct submission wins. The server keeps the match clock.'}
              </span>
              <button
                className="text-button"
                disabled={game.phase === 'RESOLVING'}
                onClick={() => {
                  if (
                    window.confirm(
                      'Forfeit this match? Your opponent will win unless an earlier accepted submission decides the result.',
                    )
                  )
                    void mutate('forfeit');
                }}
              >
                Forfeit match
              </button>
            </div>
          )}
        </>
      )}
    </>
  );
}
