import CookieControls from './CookieControls';
export default function SiteFooter() {
  return (
    <footer className="site-footer">
      <div>
        <strong>CodeClash</strong>
        <span>A shared clock. Your own approach.</span>
      </div>
      <nav aria-label="Policies and support">
        <a href="/problems">Problems</a>
        <a href="/players">Find players</a>
        <a href="/learn">Learn</a>
        <a href="/about">About</a>
        <a href="/ai-arena">AI Arena</a>
        <a href="/how-it-works">How it works</a>
        <a href="/privacy">Privacy</a>
        <a href="/cookies">Cookies</a>
        <a href="/terms">Terms</a>
        <a href="/contact">Contact</a>
        <a href="/safety">Safety</a>
        <CookieControls />
      </nav>
      <small>© {new Date().getFullYear()} CodeClash</small>
    </footer>
  );
}
