import { FileText, History, Keyboard, ListChecks, Palette, UserRound } from 'lucide-react';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { cn } from '../lib/cn';
import { markV2IntroSeen } from '../lib/release';
import { LogoMark } from './Logo';

type Stage = 'v1' | 'upgrade' | 'reveal' | 'welcome' | 'exit';
/** When each stage starts (ms). */
const AT = { upgrade: 1300, reveal: 3100, welcome: 4500 } as const;
const STEPS = ['Saving your workspaces…', 'Installing the new look…', 'Your work stays exactly where it is'];

const HIGHLIGHTS: { icon: ReactNode; title: string; text: string }[] = [
  { icon: <Palette />, title: 'A fresh new look', text: 'Deep navy and electric blue, and a brand-new logo.' },
  { icon: <FileText />, title: 'Documents', text: 'Write Markdown docs right inside your folders.' },
  { icon: <ListChecks />, title: 'Integration tracking', text: 'Not yet → Integrating → Integrated, with reports.' },
  { icon: <History />, title: 'Safe merges', text: 'Preview every merge and roll back with restore points.' },
  { icon: <UserRound />, title: 'Profile pictures', text: 'Pick an illustrated avatar that feels like you.' },
  { icon: <Keyboard />, title: 'Faster editing', text: 'Tab completes {{variables}}, multi-select, close tabs in bulk.' },
];

/** The v1 mark, exactly as it was, for the "before" moment. */
function V1Mark({ size }: { size: number }) {
  const id = useId().replace(/:/g, '');
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" fill="none" aria-hidden="true">
      <defs>
        <linearGradient id={`${id}-bg`} x1="4" y1="2" x2="60" y2="62" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#A855F7" />
          <stop offset="0.5" stopColor="#6366F1" />
          <stop offset="1" stopColor="#EC4899" />
        </linearGradient>
      </defs>
      <rect width="64" height="64" rx="16" fill={`url(#${id}-bg)`} />
      <path d="M23 17c-4.5 0-6.5 2.2-6.5 6.5v3.8c0 2.6-1.6 4.4-4.5 4.7 2.9.3 4.5 2.1 4.5 4.7v3.8c0 4.3 2 6.5 6.5 6.5" stroke="#fff" strokeWidth="4.2" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M41 17c4.5 0 6.5 2.2 6.5 6.5v3.8c0 2.6 1.6 4.4 4.5 4.7-2.9.3-4.5 2.1-4.5 4.7v3.8c0 4.3-2 6.5-6.5 6.5" stroke="#fff" strokeWidth="4.2" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M32 21.5c.9 6.1 3.9 9.6 10 10.5-6.1.9-9.1 4.4-10 10.5-.9-6.1-3.9-9.6-10-10.5 6.1-.9 9.1-4.4 10-10.5Z" fill="#fff" />
    </svg>
  );
}

const reducedMotion = () => typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * Full-screen "MagiDoc v1 → v2" upgrade animation (≈5 s), ending on a welcome card. Skip jumps to the card,
 * Esc closes. People who prefer reduced motion get the card straight away.
 */
export function V2Intro({ onDone }: { onDone: () => void }) {
  const [stage, setStage] = useState<Stage>(() => (reducedMotion() ? 'welcome' : 'v1'));
  const [step, setStep] = useState(0);
  const goRef = useRef<HTMLButtonElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const reached = (s: Stage) => ORDER.indexOf(stage) >= ORDER.indexOf(s);

  // Timeline
  useEffect(() => {
    if (stage !== 'v1') return;
    const timers = [
      setTimeout(() => setStage((s) => (s === 'v1' ? 'upgrade' : s)), AT.upgrade),
      setTimeout(() => setStep(1), AT.upgrade + 550),
      setTimeout(() => setStep(2), AT.upgrade + 1150),
      setTimeout(() => setStage((s) => (s === 'upgrade' ? 'reveal' : s)), AT.reveal),
      setTimeout(() => setStage((s) => (s === 'reveal' ? 'welcome' : s)), AT.welcome),
    ];
    return () => timers.forEach(clearTimeout);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the timeline starts once
  }, []);

  const finish = () => {
    markV2IntroSeen();
    if (reducedMotion()) return onDone();
    setStage('exit');
    setTimeout(onDone, 550);
  };

  useEffect(() => {
    if (stage === 'welcome') goRef.current?.focus();
    else if (stage === 'v1') rootRef.current?.focus();
  }, [stage]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') finish();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const showOld = !reached('reveal');
  return (
    <div
      ref={rootRef}
      tabIndex={-1}
      role="dialog"
      aria-modal="true"
      aria-label="MagiDoc v2"
      data-v2-stage={stage}
      className={cn('fixed inset-0 z-[100] overflow-hidden outline-none text-white transition-[opacity,transform] duration-500', stage === 'exit' && 'scale-[1.04] opacity-0')}
    >
      {/* v1 background (purple) and the v2 background (navy) sweeping over it */}
      <div className="absolute inset-0" style={{ background: 'radial-gradient(circle at 50% 40%, #3b1d7a 0%, #1d0f45 55%, #0f0826 100%)' }} />
      <div
        className="v2-navy absolute inset-0"
        data-on={reached('reveal') || undefined}
        style={{ background: 'radial-gradient(circle at 50% 42%, #0f2a7a 0%, #08134a 45%, #050b2a 100%)' }}
      />
      {reached('reveal') && (
        <div aria-hidden="true" className="pointer-events-none absolute inset-0">
          {Array.from({ length: 22 }, (_, i) => (
            <span
              key={i}
              className="v2-spark absolute rounded-full"
              style={{
                left: `${(i * 37) % 100}%`,
                top: `${45 + ((i * 53) % 50)}%`,
                width: 3 + (i % 3) * 2,
                height: 3 + (i % 3) * 2,
                background: i % 2 ? '#20D9F5' : '#8054F6',
                animationDelay: `${(i % 7) * 0.18}s`,
              }}
            />
          ))}
        </div>
      )}

      {stage !== 'welcome' && stage !== 'exit' && (
        <button
          type="button"
          onClick={() => setStage('welcome')}
          className="absolute right-5 top-5 z-10 rounded-full border border-white/20 bg-white/5 px-3 py-1.5 text-xs font-medium text-white/80 backdrop-blur hover:bg-white/10 hover:text-white cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300"
        >
          Skip
        </button>
      )}

      <div className="relative flex h-full flex-col items-center justify-center px-6">
        {/* Logo: v1 glitches and dissolves, v2 pops in with a glow */}
        <div className={cn('relative flex items-center justify-center transition-all duration-700', reached('welcome') ? 'size-20' : 'size-32')}>
          {showOld && (
            <div className={cn('absolute', stage === 'upgrade' && 'v2-glitch')} data-v1-logo>
              <V1Mark size={reached('welcome') ? 80 : 128} />
            </div>
          )}
          {reached('reveal') && (
            <>
              <span className="v2-ring absolute inset-0 rounded-full border-2 border-cyan-300/60" aria-hidden="true" />
              <span className="v2-ring absolute inset-0 rounded-full border-2 border-violet-400/50 [animation-delay:.35s]" aria-hidden="true" />
              <div className="v2-pop absolute drop-shadow-[0_0_28px_rgba(32,217,245,0.45)]" data-v2-logo>
                <LogoMark size={reached('welcome') ? 80 : 128} festive={false} />
              </div>
            </>
          )}
        </div>

        {/* Wordmark + version roller */}
        <div className={cn('flex items-center gap-3 transition-all duration-700', reached('welcome') ? 'mt-4' : 'mt-7')}>
          <span className={cn('font-extrabold tracking-tight transition-all duration-700', reached('welcome') ? 'text-3xl' : 'text-5xl')}>
            {reached('reveal') ? (
              <>
                <span className="text-white">Magi</span>
                <span className="brand-text">Doc</span>
              </>
            ) : (
              <span className="bg-gradient-to-r from-violet-300 via-indigo-300 to-pink-300 bg-clip-text text-transparent">MagiDoc</span>
            )}
          </span>
          <span
            className={cn(
              'inline-flex h-9 items-center overflow-hidden rounded-full border px-3 text-lg font-bold transition-colors duration-700',
              reached('reveal') ? 'border-cyan-300/50 bg-cyan-300/10 text-cyan-200' : 'border-violet-300/40 bg-violet-300/10 text-violet-200',
            )}
            aria-label={reached('reveal') ? 'version 2' : 'version 1'}
          >
            v
            <span className="relative inline-block h-7 w-[0.62em] overflow-hidden">
              <span className={cn('absolute inset-x-0 flex flex-col leading-7 transition-transform duration-700 ease-out', reached('reveal') && '-translate-y-7')}>
                <span>1</span>
                <span>2</span>
              </span>
            </span>
          </span>
        </div>

        {/* What's happening */}
        <div className="mt-6 flex min-h-8 w-full max-w-md flex-col items-center" aria-live="polite">
          {stage === 'v1' && <p className="v2-rise text-sm text-violet-200/80">Something new is coming…</p>}
          {stage === 'upgrade' && (
            <>
              <p key={step} className="v2-rise text-sm text-white/85">{STEPS[step]}</p>
              <div className="mt-3 h-1.5 w-64 overflow-hidden rounded-full bg-white/10">
                <div className="v2-progress h-full rounded-full bg-gradient-to-r from-[#00C2FF] via-[#2563FF] to-[#7C3AED]" />
              </div>
            </>
          )}
          {stage === 'reveal' && <p className="v2-rise text-sm font-medium text-cyan-200">Upgrade complete</p>}
        </div>

        {/* Welcome */}
        {(stage === 'welcome' || stage === 'exit') && (
          <div className="w-full max-w-3xl text-center">
            <h1 className="v2-rise text-2xl font-bold sm:text-3xl">Welcome to MagiDoc v2</h1>
            <p className="v2-rise mt-2 text-[15px] text-slate-300 [animation-delay:.08s]">Everything you made is right where you left it. Here's what's new:</p>
            <ul className="mt-6 grid gap-3 text-left sm:grid-cols-2 lg:grid-cols-3">
              {HIGHLIGHTS.map((h, i) => (
                <li
                  key={h.title}
                  className="v2-rise flex gap-3 rounded-xl border border-white/10 bg-white/[0.04] p-3.5 backdrop-blur"
                  style={{ animationDelay: `${0.15 + i * 0.07}s` }}
                >
                  <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-[#086BFF]/20 text-cyan-300 [&>svg]:size-4">{h.icon}</span>
                  <span>
                    <span className="block text-sm font-semibold">{h.title}</span>
                    <span className="block text-[13px] leading-snug text-slate-400">{h.text}</span>
                  </span>
                </li>
              ))}
            </ul>
            <button
              ref={goRef}
              type="button"
              onClick={finish}
              className="v2-rise mt-7 inline-flex h-11 items-center rounded-xl bg-[#086BFF] px-6 text-sm font-semibold text-white shadow-[0_8px_30px_rgba(8,107,255,0.45)] transition hover:bg-[#2e84ff] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300 focus-visible:ring-offset-2 focus-visible:ring-offset-[#050b2a]"
              style={{ animationDelay: '.6s' }}
            >
              Let's go
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

const ORDER: Stage[] = ['v1', 'upgrade', 'reveal', 'welcome', 'exit'];
