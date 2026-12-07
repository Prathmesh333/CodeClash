import type { User } from '../../../packages/shared/game';
import { greetingFor } from './greetings';

type Props = {
  user: User;
  casual: boolean;
  ranked: boolean;
  unavailable: boolean;
  busy: boolean;
  queuedMode?: 'casual' | 'ranked';
  join: (mode: 'casual' | 'ranked') => void;
};

export default function Dashboard({ user, casual, ranked, unavailable, busy, queuedMode, join }: Props) {
  const name = user.profile_complete === 0 ? undefined : user.username;
  const greeting = greetingFor(user.id, name);
  const nameStart = name ? greeting.lastIndexOf(name) : -1;
  return (
    <div className="player-dashboard">
      <header className="dashboard-heading">
        <h1>
          {nameStart < 0 ? (
            greeting
          ) : (
            <>
              {greeting.slice(0, nameStart)}
              <span className="greeting-username">{name}</span>
              {greeting.slice(nameStart + name!.length)}
            </>
          )}
        </h1>
        <p>Live Python duels with a shared 20-minute clock.</p>
      </header>
      <div className="dashboard-workspace">
        {(ranked || !casual) && (
          <section className="dashboard-match dashboard-match-ranked" aria-labelledby="ranked-title">
            <h2 id="ranked-title">Ranked duel</h2>
            <p>
              {unavailable
                ? 'Ranked matchmaking is currently unavailable.'
                : ranked
                  ? 'Solve the same problem against an opponent. The server judges both submissions and updates your rating.'
                  : 'Face an opponent and check your solution against the public examples.'}
            </p>
            <button className="button primary" disabled={busy || !!queuedMode || unavailable} onClick={() => join('ranked')}>
              {queuedMode === 'ranked' ? 'In ranked queue' : ranked ? 'Find a ranked match' : 'Find a match'}
            </button>
          </section>
        )}
        {casual && (
          <section className="dashboard-match" aria-labelledby="casual-title">
            <h2 id="casual-title">Casual duel</h2>
            <p>Play a live 1v1 and check your solution against public examples. Your rating stays the same.</p>
            <button className={ranked ? 'button secondary' : 'button primary'} disabled={busy || !!queuedMode} onClick={() => join('casual')}>
              {queuedMode === 'casual' ? 'In casual queue' : 'Find a casual match'}
            </button>
          </section>
        )}
      </div>
    </div>
  );
}
