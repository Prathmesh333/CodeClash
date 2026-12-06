import AiArena from './AiArena';
import DiscoveryPage, { discoveryPaths } from './DiscoveryPage';
import GuidePage from './GuidePage';
import React, { lazy, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import LegalPage, { legalPaths } from './LegalPage';
import { initializeStorage } from './storage';
import './styles.css';
import './home.css';
import './theme-motion.css';
import './light-theme.css';
import './theme-picker.css';
import './redesign.css';
import './legal.css';
import './auth.css';
import './dashboard.css';
import './motion.css';
import { initializeTheme } from './themes';
const PlayersPage = lazy(() => import('./Players'));
const publicPlayer = location.pathname.match(/^\/u\/([A-Za-z][A-Za-z0-9_]{2,19})\/?$/);
initializeStorage();
initializeTheme();
createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    {publicPlayer || ['/players', '/players/'].includes(location.pathname) ? (
      <Suspense fallback={<main>Loading players…</main>}>
        <PlayersPage username={publicPlayer?.[1]} />
      </Suspense>
    ) : location.pathname.startsWith('/ai-arena') ? (
      <AiArena path={location.pathname} />
    ) : discoveryPaths.includes(location.pathname) ? (
      <DiscoveryPage path={location.pathname} />
    ) : location.pathname === '/how-it-works' ? (
      <GuidePage />
    ) : legalPaths.includes(location.pathname) ? (
      <LegalPage />
    ) : (
      <App />
    )}
  </React.StrictMode>,
);
