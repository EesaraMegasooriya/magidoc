import { APP_VERSION } from '../lib/release';
import { ArrowLeft, BookOpen, FileText, FlaskConical, GitMerge, ListChecks, Plug, ShieldCheck, Users } from 'lucide-react';
import { useEffect, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Logo } from '../components/Logo';
import { useAuth } from '../store/auth';

const FEATURES: { icon: ReactNode; title: string; text: string }[] = [
  { icon: <FlaskConical />, title: 'Test any API', text: 'Every method, params, headers, bodies and auth, with colour-coded {{variables}} and Tab completion. A Local Agent reaches APIs on your own machine.' },
  { icon: <BookOpen />, title: 'Document as you go', text: 'Markdown docs and saved examples on every request, plus documents in folders, published as read-only share links.' },
  { icon: <GitMerge />, title: 'Import and merge safely', text: 'Postman, OpenAPI, Hoppscotch and cURL. Every merge is previewed first and can be rolled back with restore points.' },
  { icon: <ListChecks />, title: 'Track integration', text: 'Mark each API Not yet, Integrating or Integrated, and share a printable progress report.' },
  { icon: <Users />, title: 'Built for teams', text: 'Workspaces, roles and join codes, a shared Text space and conflict-safe editing so nobody overwrites anyone.' },
  { icon: <Plug />, title: 'WebSockets too', text: 'Save connections, send messages and watch a live log.' },
  { icon: <ShieldCheck />, title: 'Secure by default', text: 'Cookie sessions, CSRF protection, brute-force throttling and email-free password recovery.' },
  { icon: <FileText />, title: 'Yours to host', text: 'Runs on your own server with Docker and PostgreSQL.' },
];

/** About MagiDoc: the poster, what it does, and who made it. Public (no sign-in needed). */
export function AboutPage() {
  const user = useAuth((s) => s.user);

  useEffect(() => {
    document.title = 'About · MagiDoc';
    return () => {
      document.title = 'MagiDoc';
    };
  }, []);

  return (
    <div className="min-h-full bg-bg">
      <header className="border-b border-line bg-panel">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-4 py-3">
          <Link to={user ? '/' : '/login'} className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-sm text-muted hover:bg-panel-3 hover:text-fg">
            <ArrowLeft className="size-4" /> {user ? 'Back to MagiDoc' : 'Sign in'}
          </Link>
          <Logo size={24} />
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-4 py-10">
        {/* Brand poster (always on the navy brand background, in both themes) */}
        <div className="overflow-hidden rounded-2xl border border-line bg-[#050b2a] shadow-xl">
          <img
            src="/brand/magidoc-poster.jpg"
            alt="MagiDoc: API design, test, document, collaborate"
            width={1536}
            height={1024}
            className="mx-auto block h-auto w-full max-w-4xl"
          />
        </div>

        <section className="mx-auto mt-10 max-w-3xl text-center">
          <h1 className="text-3xl font-bold tracking-tight">
            <span className="text-fg">Magi</span>
            <span className="brand-text">Doc</span>
          </h1>
          <p className="mt-3 text-lg text-muted">Design, test, document and share your APIs, together.</p>
          <p className="mt-4 text-[15px] leading-relaxed text-muted">
            MagiDoc is a self-hosted, team-based API workspace in the spirit of Postman. Organise requests into collections and
            folders, test them against your environments, write documentation next to them, and publish it with a single link.
          </p>
        </section>

        <section aria-label="Features" className="mt-10 grid gap-3 sm:grid-cols-2">
          {FEATURES.map((f) => (
            <div key={f.title} className="flex gap-3 rounded-xl border border-line bg-panel p-4">
              <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-accent-soft text-accent-fg [&>svg]:size-4">{f.icon}</span>
              <div>
                <h2 className="text-sm font-semibold">{f.title}</h2>
                <p className="mt-0.5 text-[13px] text-muted">{f.text}</p>
              </div>
            </div>
          ))}
        </section>

        <section aria-label="Made by" className="mt-10 flex flex-col items-center gap-3 rounded-2xl border border-line bg-panel px-6 py-8 text-center">
          <span className="brand-gradient flex size-14 items-center justify-center rounded-full text-lg font-bold text-white shadow-lg" aria-hidden="true">
            EM
          </span>
          <p className="text-sm text-muted">Designed and developed by</p>
          <p className="text-lg font-semibold">Eesara Megasooriya</p>
          <a
            href="https://www.eesara.com"
            target="_blank"
            rel="noopener"
            className="inline-flex items-center gap-1.5 rounded-full border border-line px-3 py-1 text-sm font-medium text-accent-fg hover:border-accent/50 hover:bg-accent-soft"
          >
            www.eesara.com
          </a>
        </section>

        <p className="mt-8 text-center text-xs text-faint">© {new Date().getFullYear()} MagiDoc v{APP_VERSION} · by EM</p>
      </main>
    </div>
  );
}
