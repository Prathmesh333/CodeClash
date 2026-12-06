import { lazy, Suspense, useEffect } from 'react';
import { BrandLink, BrandSpinner } from './BrandReveal';
import SiteFooter from './SiteFooter';
import ThemePicker from './ThemePicker';
import './players.css';

const PlayerContent = lazy(() => import('./Players'));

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
        <BrandLink />
        <nav aria-label="Player navigation">
          <a href="/players" aria-current={username ? undefined : 'page'}>
            Find players
          </a>
          <a href="/app">Arena</a>
        </nav>
        <ThemePicker />
      </header>
      <main id="main" className="players-main">
        <Suspense
          fallback={<BrandSpinner label={username ? 'Loading player profile…' : 'Loading players…'} />}
        >
          <PlayerContent username={username} />
        </Suspense>
      </main>
      <SiteFooter />
    </div>
  );
}
