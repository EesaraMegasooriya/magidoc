import { useEffect, useMemo, useState } from 'react';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { cn } from '../lib/cn';
import { isHolidaySeason } from '../lib/season';

/** Whether this person wants snow (remembered in this browser). */
export const useSnowPref = create<{ on: boolean; toggle: () => void }>()(
  persist((set) => ({ on: true, toggle: () => set((s) => ({ on: !s.on })) }), { name: 'magidoc-snow' }),
);

function useReducedMotion() {
  const query = '(prefers-reduced-motion: reduce)';
  const [reduced, setReduced] = useState(() => typeof window !== 'undefined' && window.matchMedia(query).matches);
  useEffect(() => {
    const mq = window.matchMedia(query);
    const onChange = () => setReduced(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);
  return reduced;
}

/** True when snow should actually be drawn: in season, switched on, and the person hasn't asked for reduced motion. */
export function useSnowActive() {
  const on = useSnowPref((s) => s.on);
  const reduced = useReducedMotion();
  return isHolidaySeason() && on && !reduced;
}

/**
 * Gentle snowfall behind the page. CSS-only (no canvas, no JS per frame), can't be clicked, hidden from screen
 * readers, and not printed. Put page content in a `relative z-10` wrapper so the snow stays behind it.
 */
export function Snowfall() {
  const active = useSnowActive();
  const flakes = useMemo(() => {
    const count = typeof window !== 'undefined' && window.innerWidth < 640 ? 18 : 34;
    return Array.from({ length: count }, (_, i) => ({
      id: i,
      left: Math.random() * 100,
      size: 3 + Math.random() * 5,
      fall: 10 + Math.random() * 12, // seconds per fall
      sway: 3 + Math.random() * 4,
      delay: -Math.random() * 20, // start mid-fall so the screen isn't empty at first
      opacity: 0.35 + Math.random() * 0.5,
    }));
  }, []);
  if (!active) return null;
  return (
    <div aria-hidden="true" className="pointer-events-none fixed inset-0 z-0 overflow-hidden print:hidden" data-snowfall>
      {flakes.map((f) => (
        <span
          key={f.id}
          className="snowflake"
          style={{ left: `${f.left}%`, animationDuration: `${f.fall}s`, animationDelay: `${f.delay}s` }}
        >
          <span
            className="snowflake-dot"
            style={{ width: f.size, height: f.size, opacity: f.opacity, animationDuration: `${f.sway}s`, animationDelay: `${f.delay}s` }}
          />
        </span>
      ))}
    </div>
  );
}

/** Small switch to turn the snow on/off; only shown during the season (and not when motion is reduced). */
export function SnowToggle({ className }: { className?: string }) {
  const on = useSnowPref((s) => s.on);
  const toggle = useSnowPref((s) => s.toggle);
  const reduced = useReducedMotion();
  if (!isHolidaySeason() || reduced) return null;
  return (
    <button
      type="button"
      onClick={toggle}
      aria-pressed={on}
      title={on ? 'Turn snow off' : 'Turn snow on'}
      className={cn(
        'fixed bottom-4 right-4 z-30 inline-flex h-8 items-center gap-1.5 rounded-full border border-line bg-panel/90 px-3 text-xs font-medium text-muted shadow-sm backdrop-blur transition-colors hover:text-fg cursor-pointer print:hidden focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50',
        className,
      )}
    >
      <span aria-hidden="true">❄</span> Snow {on ? 'on' : 'off'}
    </button>
  );
}
