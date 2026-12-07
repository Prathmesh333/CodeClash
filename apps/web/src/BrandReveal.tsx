import { useEffect, useRef, useState, type ComponentPropsWithoutRef } from 'react';
import './brand-reveal.css';

const leftBracket = 'M49 18 13 46 49 74 49 59 32 46 49 33Z';
const rightBracket = 'M83 18 119 46 83 74 83 59 100 46 83 33Z';
const slash = 'M70 6 47 86H63L86 6Z';

function BrandMark() {
  return (
    <svg width="40" height="40" viewBox="0 0 132 92" aria-hidden="true" fill="var(--cc-text)">
      <g>
        <path d={leftBracket} />
        <path d={rightBracket} />
        <path fill="var(--cc-lime)" d={slash} />
      </g>
    </svg>
  );
}

export function BrandLink({ href = '/', ...props }: ComponentPropsWithoutRef<'a'>) {
  return (
    <a {...props} className="cc-brand" href={href} aria-label="CodeClash home">
      <BrandMark />
      <span className="cc-brand-name">
        <span>CODE</span>
        <span>CLASH</span>
      </span>
    </a>
  );
}

export function BrandSpinner({ label, compact = false }: { label: string; compact?: boolean }) {
  return (
    <div className={compact ? 'brand-loading brand-loading-compact' : 'brand-loading'} role="status">
      <BrandMark />
      <span>{label}</span>
    </div>
  );
}

/** Decorative branding; the native CSS timeline does not rerender each frame. */
export default function BrandReveal() {
  const root = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(true);
  const [introComplete, setIntroComplete] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setIntroComplete(true), 2150);
    return () => window.clearTimeout(timer);
  }, []);
  useEffect(() => {
    let intersecting = true;
    const update = () => setVisible(intersecting && !document.hidden);
    const observer = new IntersectionObserver(([entry]) => {
      intersecting = entry.isIntersecting;
      update();
    });
    if (root.current) observer.observe(root.current);
    document.addEventListener('visibilitychange', update);
    return () => {
      observer.disconnect();
      document.removeEventListener('visibilitychange', update);
    };
  }, []);
  return (
    <div
      ref={root}
      className={`brand-reveal ${visible ? '' : 'is-paused'} ${introComplete ? 'intro-complete' : ''}`}
    >
      <div className="brand-reveal-stage">
        <div className="brand-reveal-symbol-wrap" aria-hidden="true">
          <svg className="brand-reveal-symbol" viewBox="0 0 132 92">
            <path className="brand-reveal-frame" d={slash} />
            <g className="brand-reveal-turn">
              <path className="brand-reveal-left" d={leftBracket} />
              <path className="brand-reveal-slash" d={slash} />
              <path className="brand-reveal-right" d={rightBracket} />
            </g>
          </svg>
        </div>
        <div className="brand-reveal-name" aria-label="Code Clash">
          <span>Code</span>
          <span>Clash</span>
        </div>
      </div>
    </div>
  );
}
