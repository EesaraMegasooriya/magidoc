import clsx from 'clsx';
import { ArrowLeft, ClipboardCopy, FileSpreadsheet, Printer } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import { Link, useParams } from 'react-router-dom';
import { useCollection, useWorkspace } from '../api/hooks';
import { LogoMark } from '../components/Logo';
import { MethodText } from '../components/MethodBadge';
import { Button, EmptyState, FullPageSpinner } from '../components/ui';
import { StatusBar, StatusIcon, STATUS_PILL_CLASS, describeCounts } from '../features/workspace/IntegrationStatus';
import { INTEGRATION_LABEL, INTEGRATION_STATUSES, integratedPercent, STATUS_FILTER_LABEL, type StatusCounts, type StatusFilter } from '../lib/integration';
import { buildReport, filterRequests, groupByFolder, statusText, toCsv, toMarkdown } from '../lib/report';
import { downloadText, slug } from '../lib/utils';
import { useAuth } from '../store/auth';

const FILTERS: StatusFilter[] = ['ALL', 'NOT_STARTED', 'IN_PROGRESS', 'INTEGRATED', 'UNMARKED'];

/**
 * Printable integration report for one collection. Opens in its own browser tab; "Print / Save as PDF" uses the
 * browser's print dialog (always printed in the light theme), and the request list can be filtered and exported as CSV.
 */
export function ReportPage() {
  const { workspaceId = '', collectionId = '' } = useParams();
  const { data: workspace } = useWorkspace(workspaceId);
  const { data: detail, isLoading, isError } = useCollection(collectionId);
  const user = useAuth((s) => s.user);
  const [filter, setFilter] = useState<StatusFilter>('ALL');
  const [generatedAt] = useState(() => new Date());

  const report = useMemo(() => (detail ? buildReport(detail) : null), [detail]);
  const rows = useMemo(() => (report ? filterRequests(report.requests, filter) : []), [report, filter]);

  useEffect(() => {
    if (report) document.title = `Integration report · ${report.collection}`; // also the default PDF file name
    return () => {
      document.title = 'MagiDoc';
    };
  }, [report]);

  // Print in the light theme, whatever the screen uses.
  useEffect(() => {
    const root = document.documentElement;
    let wasDark = false;
    const before = () => {
      wasDark = root.classList.contains('dark');
      root.classList.remove('dark');
    };
    const after = () => {
      if (wasDark) root.classList.add('dark');
    };
    window.addEventListener('beforeprint', before);
    window.addEventListener('afterprint', after);
    return () => {
      window.removeEventListener('beforeprint', before);
      window.removeEventListener('afterprint', after);
    };
  }, []);

  if (isLoading) return <FullPageSpinner />;
  if (isError || !detail || !report) {
    return (
      <EmptyState
        title="Report not available"
        description="The collection doesn't exist or you don't have access to it."
        action={<Link to="/"><Button variant="primary">Back to workspaces</Button></Link>}
      />
    );
  }

  const c = report.counts;
  const pct = integratedPercent(c);
  const fileBase = `${slug(report.collection)}-integration-report`;

  const copySummary = async () => {
    try {
      await navigator.clipboard.writeText(toMarkdown(report, generatedAt));
      toast.success('Summary copied as Markdown');
    } catch {
      toast.error('Copy failed: your browser blocked clipboard access');
    }
  };

  return (
    <div className="min-h-full bg-bg print:bg-white">
      {/* Toolbar (not printed) */}
      <div className="sticky top-0 z-10 border-b border-line bg-panel/95 backdrop-blur print:hidden">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center gap-2 px-4 py-2.5">
          <Link
            to={`/w/${workspaceId}`}
            className="mr-auto inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-sm text-muted hover:bg-panel-3 hover:text-fg"
          >
            <ArrowLeft className="size-4" /> Back to workspace
          </Link>
          <Button variant="ghost" icon={<ClipboardCopy />} onClick={copySummary}>Copy summary</Button>
          <Button
            variant="secondary"
            icon={<FileSpreadsheet />}
            disabled={rows.length === 0}
            onClick={() => downloadText(`${fileBase}${filter === 'ALL' ? '' : `-${slug(STATUS_FILTER_LABEL[filter])}`}.csv`, toCsv(rows), 'text/csv;charset=utf-8')}
          >
            Download CSV
          </Button>
          <Button variant="primary" icon={<Printer />} onClick={() => window.print()}>Print / Save as PDF</Button>
        </div>
      </div>

      <main className="report mx-auto max-w-5xl px-4 py-8 print:max-w-none print:px-0 print:py-0">
        {/* Header */}
        <header className="mb-6 flex items-start justify-between gap-4 border-b border-line pb-5">
          <div className="min-w-0">
            <p className="text-xs font-semibold uppercase tracking-wider text-faint">Integration report</p>
            <h1 className="mt-1 text-2xl font-bold">{report.collection}</h1>
            <p className="mt-1 text-sm text-muted">
              {workspace?.name && <>{workspace.name} · </>}
              Generated {generatedAt.toLocaleString()}
              {user?.name && <> by {user.name}</>}
            </p>
          </div>
          <span className="flex shrink-0 items-center gap-2 text-sm font-semibold text-muted">
            <LogoMark size={24} festive={false} /> MagiDoc
          </span>
        </header>

        {/* Summary */}
        <section aria-label="Summary" className="mb-8 break-inside-avoid">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
            <Kpi label="Progress" value={`${pct}%`} sub={`${c.INTEGRATED} of ${c.total} integrated`} tone="text-success" />
            <Kpi label={INTEGRATION_LABEL.IN_PROGRESS} value={c.IN_PROGRESS} icon="IN_PROGRESS" />
            <Kpi label={INTEGRATION_LABEL.NOT_STARTED} value={c.NOT_STARTED} icon="NOT_STARTED" />
            <Kpi label={INTEGRATION_LABEL.INTEGRATED} value={c.INTEGRATED} icon="INTEGRATED" />
            <Kpi label="Not marked" value={c.UNMARKED} />
          </div>
          <StatusBar counts={c} label={describeCounts(c)} className="mt-4 h-2.5" />
        </section>

        {/* By folder */}
        {report.folders.length > 0 && (
          <section aria-labelledby="by-folder" className="mb-8">
            <h2 id="by-folder" className="mb-2 text-base font-semibold">Progress by folder</h2>
            <table className="w-full border-collapse text-[13px]">
              <thead>
                <tr className="whitespace-nowrap border-b border-line-strong text-left text-[11px] uppercase tracking-wide text-faint">
                  <th scope="col" className="py-1.5 pr-2 font-medium">Folder</th>
                  <th scope="col" className="w-[28%] px-2 py-1.5 font-medium">Progress</th>
                  <th scope="col" className="w-20 px-1 py-1.5 text-right font-medium">Integrated</th>
                  <th scope="col" className="w-20 px-1 py-1.5 text-right font-medium">Integrating</th>
                  <th scope="col" className="w-16 px-1 py-1.5 text-right font-medium">Not yet</th>
                  <th scope="col" className="w-20 px-1 py-1.5 text-right font-medium">Not marked</th>
                  <th scope="col" className="w-14 py-1.5 pl-1 text-right font-medium">Done</th>
                </tr>
              </thead>
              <tbody>
                {report.folders.map((f) => (
                  <tr key={f.id} className={clsx('break-inside-avoid border-b border-line', f.depth === 0 && 'font-medium')} data-report-folder={f.path}>
                    <td className="py-1.5 pr-2">
                      <span className="block truncate" style={{ paddingLeft: f.depth * 16 }} title={f.path}>{f.name}</span>
                    </td>
                    <td className="px-2 py-1.5"><StatusBar counts={f.counts} label={`${f.path}: ${describeCounts(f.counts)}`} className="h-1.5" /></td>
                    <td className="px-1 py-1.5 text-right tabular-nums">{f.counts.INTEGRATED}/{f.counts.total}</td>
                    <Num n={f.counts.IN_PROGRESS} />
                    <Num n={f.counts.NOT_STARTED} />
                    <Num n={f.counts.UNMARKED} />
                    <td className={clsx('py-1.5 pl-1 text-right font-semibold tabular-nums', f.counts.total > 0 && f.counts.INTEGRATED === f.counts.total && 'text-success')}>
                      {f.counts.total ? `${integratedPercent(f.counts)}%` : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        )}

        {/* Requests */}
        <section aria-labelledby="requests">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 id="requests" className="text-base font-semibold">
              Requests{filter !== 'ALL' && <>: {STATUS_FILTER_LABEL[filter]}</>}{' '}
              <span className="font-normal text-muted">({rows.length})</span>
            </h2>
            <div className="flex flex-wrap gap-1 print:hidden" role="group" aria-label="Show requests">
              {FILTERS.map((f) => (
                <button
                  key={f}
                  type="button"
                  aria-pressed={filter === f}
                  onClick={() => setFilter(f)}
                  className={clsx(
                    'inline-flex h-7 items-center gap-1.5 rounded-full border px-2.5 text-xs font-medium transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50',
                    filter === f ? 'border-accent/40 bg-accent-soft text-accent-fg' : 'border-line text-muted hover:text-fg',
                  )}
                >
                  {f !== 'ALL' && f !== 'UNMARKED' && <StatusIcon status={f} className="size-3" />}
                  {STATUS_FILTER_LABEL[f]}
                </button>
              ))}
            </div>
          </div>

          {rows.length === 0 ? (
            <p className="rounded-lg border border-line px-4 py-8 text-center text-sm text-faint">No requests with this status.</p>
          ) : (
            groupByFolder(rows).map((g) => (
              <div key={g.folder || '(top)'} className="mb-5">
                <h3 className="mb-1 border-b border-line pb-1 text-sm font-semibold text-muted break-after-avoid">
                  {g.folder || 'Not in a folder'} <span className="font-normal text-faint">· {g.rows.length}</span>
                </h3>
                <ul>
                  {g.rows.map((r) => (
                    <li key={r.id} className="flex items-start gap-3 border-b border-line/60 py-1.5 text-[13px] break-inside-avoid" data-report-request={r.name}>
                      <StatusTag status={r.status} />
                      <MethodText method={r.method} className="mt-0.5 w-10 shrink-0" />
                      <span className="min-w-0 flex-1">
                        <span className="block font-medium">{r.name}</span>
                        {r.url && <span className="block break-all font-mono text-[11px] text-faint">{r.url}</span>}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            ))
          )}
        </section>

        <footer className="mt-10 border-t border-line pt-3 text-xs text-faint">
          MagiDoc integration report · {report.collection} · {generatedAt.toLocaleString()}
        </footer>
      </main>
    </div>
  );
}

function Kpi({ label, value, sub, tone, icon }: { label: string; value: number | string; sub?: string; tone?: string; icon?: keyof StatusCounts }) {
  return (
    <div className="rounded-xl border border-line bg-panel p-3 break-inside-avoid" data-kpi={label}>
      <p className="flex items-center gap-1.5 text-xs text-muted">
        {icon && icon !== 'UNMARKED' && icon !== 'total' && <StatusIcon status={icon} className="size-3" />}
        {label}
      </p>
      <p className={clsx('mt-1 text-2xl font-bold tabular-nums', tone)}>{value}</p>
      {sub && <p className="text-xs text-faint">{sub}</p>}
    </div>
  );
}

const Num = ({ n }: { n: number }) => <td className={clsx('px-1 py-1.5 text-right tabular-nums', !n && 'text-faint')}>{n}</td>;

function StatusTag({ status }: { status: (typeof INTEGRATION_STATUSES)[number] | null }) {
  return (
    <span
      className={clsx(
        'inline-flex w-24 shrink-0 items-center gap-1 rounded-full border px-1.5 py-0.5 text-[11px] font-medium',
        status ? STATUS_PILL_CLASS[status] : 'border-dashed border-line-strong text-faint',
      )}
    >
      {status && <StatusIcon status={status} className="size-3" />}
      {statusText(status)}
    </span>
  );
}
