import { useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import { AlertTriangle, ChevronRight, Download, ListChecks, Loader2, Minus, Play, Square, Timer } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useCollection, useEnvironments } from '../../api/hooks';
import { MethodText } from '../../components/MethodBadge';
import { Button, EmptyState, FullPageSpinner, Segmented, Toggle } from '../../components/ui';
import { downloadJson, slug, statusColor } from '../../lib/utils';
import { useWorkspaceStore, useWsState, type Tab } from '../../store/workspace';
import { buildReport, requestsInScope, summarize, useCollectionRuns, type RunStep, type StepStatus } from './collectionRun';
import { useWs } from './context';
import { ResultIcon } from './TestsEditor';

const RUNNING: StepStatus[] = ['pending', 'running'];

/** The Run tab: pick requests, run them in order, and see what passed. */
export function RunnerTab({ tab }: { tab: Tab }) {
  const { wsId, canEdit } = useWs();
  const qc = useQueryClient();
  const collectionId = tab.collectionId ?? tab.id;
  const folderId = tab.id !== collectionId ? tab.id : null;
  const { data: detail, isLoading } = useCollection(collectionId);
  const envId = useWsState(wsId).envId;
  const { data: envs } = useEnvironments(wsId);
  const openTab = useWorkspaceStore((s) => s.openTab);
  const run = useCollectionRuns((s) => s.runs[tab.id]);
  const start = useCollectionRuns((s) => s.start);
  const stop = useCollectionRuns((s) => s.stop);

  const [excluded, setExcluded] = useState<Set<string>>(() => new Set());
  const [delayMs, setDelayMs] = useState(run?.options.delayMs ?? 0);
  const [stopOnFailure, setStopOnFailure] = useState(run?.options.stopOnFailure ?? false);
  const [filter, setFilter] = useState<'all' | 'failed'>('all');
  const [open, setOpen] = useState<Set<string>>(() => new Set());

  const requests = useMemo(() => (detail ? requestsInScope(detail, folderId) : []), [detail, folderId]);
  const steps = useMemo(() => new Map((run?.steps ?? []).map((s) => [s.requestId, s])), [run]);
  const busy = run?.status === 'running' || run?.status === 'stopping';
  const selected = requests.filter((r) => !excluded.has(r.id));
  const sum = run ? summarize(run.steps) : null;
  const envName = envs?.find((e) => e.id === envId && !e.global)?.name;

  if (isLoading) return <FullPageSpinner />;
  if (!detail) return <EmptyState title="Collection not found" description="It may have been deleted." />;
  const folderName = folderId ? detail.folders.find((f) => f.id === folderId)?.name : null;
  if (folderId && !folderName) return <EmptyState title="Folder not found" description="It may have been deleted or moved." />;

  const begin = () => {
    setFilter('all');
    setOpen(new Set());
    void start(tab.id, { wsId, canEdit, envId, qc }, { collectionId, folderId, options: { delayMs: Math.max(0, Math.min(60_000, delayMs || 0)), stopOnFailure, requestIds: selected.map((r) => r.id) } });
  };
  const toggleOpen = (id: string) =>
    setOpen((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  const visible = filter === 'failed' ? requests.filter((r) => ['failed', 'error'].includes(steps.get(r.id)?.status ?? '')) : requests;
  const allOn = excluded.size === 0;

  return (
    <div className="flex h-full min-h-0 flex-col" data-runner>
      {/* Header */}
      <div className="flex flex-wrap items-center gap-3 border-b border-line px-4 py-3 max-md:px-3">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-success-soft text-success max-md:hidden">
          <Play className="size-4" />
        </span>
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-[15px] font-semibold">
            Run {detail.collection.name}
            {folderName && <span className="text-muted"> / {folderName}</span>}
          </h1>
          <p className="truncate text-xs text-muted">
            {requests.length} request{requests.length === 1 ? '' : 's'} · {envName ? `Environment: ${envName}` : 'No environment'} · sends the saved version of each request
          </p>
        </div>
        {run && !busy && run.steps.length > 0 && (
          <Button size="sm" variant="ghost" icon={<Download />} onClick={() => downloadJson(`run-${slug(detail.collection.name)}-${new Date(run.startedAt).toISOString().slice(0, 19).replace(/:/g, '')}.json`, buildReport(run))} title="Download a JSON report (saved values are listed by name only)">
            <span className="max-md:hidden">Report</span>
          </Button>
        )}
        {busy ? (
          <Button size="sm" variant="danger" icon={<Square />} onClick={() => stop(tab.id)} loading={run?.status === 'stopping'}>
            Stop
          </Button>
        ) : (
          <Button size="sm" variant="primary" icon={<Play />} onClick={begin} disabled={!selected.length}>
            {run ? 'Run again' : `Run ${selected.length}`}
          </Button>
        )}
      </div>

      {/* Options */}
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 border-b border-line px-4 py-2 text-xs text-muted max-md:px-3">
        <label className="inline-flex items-center gap-2">
          <Timer className="size-3.5" /> Delay between requests
          <input
            type="number"
            min={0}
            max={60000}
            step={100}
            value={delayMs}
            disabled={busy}
            onChange={(e) => setDelayMs(Number(e.target.value))}
            className="h-7 w-20 rounded-md border border-line-strong bg-panel px-2 text-right font-mono text-xs text-fg focus:border-accent focus:outline-none disabled:opacity-60"
            aria-label="Delay between requests in milliseconds"
          />
          ms
        </label>
        <span className="inline-flex items-center gap-2">
          <Toggle checked={stopOnFailure} onChange={setStopOnFailure} disabled={busy} label="Stop at the first failure" />
          Stop at the first failure
        </span>
        <span className="ml-auto max-md:ml-0">
          {selected.length} of {requests.length} selected
        </span>
      </div>

      {/* Summary */}
      {run && sum && (
        <div className="border-b border-line px-4 py-3 max-md:px-3" data-run-summary>
          {run.error ? (
            <p className="flex items-center gap-2 text-sm text-danger">
              <AlertTriangle className="size-4" /> Couldn't start the run: {run.error}
            </p>
          ) : (
            <>
              <div className="grid grid-cols-4 gap-2 max-md:grid-cols-2">
                <Stat label="Passed" value={sum.passed} tone="success" />
                <Stat label="Failed" value={sum.failed} tone="danger" />
                <Stat label="Errors" value={sum.errors} tone="warning" />
                <Stat label="Total time" value={`${sum.timeMs} ms`} />
              </div>
              <div className="mt-3 flex items-center gap-3">
                <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-panel-3" role="progressbar" aria-valuemin={0} aria-valuemax={sum.total} aria-valuenow={sum.done} aria-label="Run progress">
                  <div
                    className={clsx('h-full rounded-full transition-[width] duration-300 ease-out', sum.failed + sum.errors ? 'bg-danger' : 'bg-success')}
                    style={{ width: `${sum.total ? (sum.done / sum.total) * 100 : 0}%` }}
                  />
                </div>
                <span className="shrink-0 text-xs text-muted" data-run-status>
                  {busy
                    ? `${sum.done} of ${sum.total}${run.status === 'stopping' ? ' · stopping…' : ''}`
                    : `${run.status === 'stopped' ? 'Stopped' : 'Finished'} · ${sum.checksPassed}/${sum.checks} checks passed${sum.skipped ? ` · ${sum.skipped} skipped` : ''}`}
                </span>
              </div>
            </>
          )}
        </div>
      )}

      {/* Requests */}
      <div className="min-h-0 flex-1 overflow-auto">
        {requests.length === 0 ? (
          <EmptyState compact icon={<ListChecks className="size-6" />} title="No requests to run" description={folderId ? 'This folder has no requests yet.' : 'This collection has no requests yet.'} />
        ) : (
          <>
            <div className="sticky top-0 z-10 flex items-center gap-3 border-b border-line bg-bg/95 px-4 py-1.5 backdrop-blur max-md:px-3">
              <input
                type="checkbox"
                className="size-3.5 cursor-pointer accent-accent"
                checked={allOn}
                ref={(el) => {
                  if (el) el.indeterminate = !allOn && excluded.size < requests.length;
                }}
                disabled={busy}
                onChange={() => setExcluded(allOn ? new Set(requests.map((r) => r.id)) : new Set())}
                aria-label="Select all requests"
              />
              <span className="flex-1 text-[11px] font-medium uppercase tracking-wide text-faint">Requests in order</span>
              {run && !run.error && (
                <Segmented
                  variant="pill"
                  value={filter}
                  onChange={setFilter}
                  options={[
                    { value: 'all', label: 'All' },
                    { value: 'failed', label: `Failed${sum && sum.failed + sum.errors ? ` · ${sum.failed + sum.errors}` : ''}` },
                  ]}
                />
              )}
            </div>
            {visible.length === 0 && <p className="px-4 py-8 text-center text-sm text-faint">Nothing failed.</p>}
            <ul className="divide-y divide-line">
              {visible.map((r) => {
                const step = steps.get(r.id);
                const expandable = !!step?.response;
                const isOpen = open.has(r.id);
                return (
                  <li key={r.id} data-run-row={step?.status ?? 'idle'}>
                    <div className={clsx('flex items-center gap-3 px-4 py-2 max-md:px-3', step?.status === 'running' && 'bg-accent-soft/40')}>
                      <input
                        type="checkbox"
                        className="size-3.5 shrink-0 cursor-pointer accent-accent"
                        checked={!excluded.has(r.id)}
                        disabled={busy}
                        onChange={() =>
                          setExcluded((s) => {
                            const n = new Set(s);
                            if (n.has(r.id)) n.delete(r.id);
                            else n.add(r.id);
                            return n;
                          })
                        }
                        aria-label={`Include ${r.name}`}
                      />
                      <StepIcon status={step?.status} />
                      <button
                        type="button"
                        className={clsx('flex min-w-0 flex-1 items-center gap-3 text-left', expandable ? 'cursor-pointer' : 'cursor-default')}
                        onClick={() => expandable && toggleOpen(r.id)}
                        aria-expanded={expandable ? isOpen : undefined}
                      >
                        <MethodText method={r.method} className="w-14 shrink-0 text-[11px] max-md:w-11" />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[13px] font-medium text-fg">{r.name}</span>
                          <span className="block truncate font-mono text-[11px] text-faint">
                            {step?.folder || folderPathLabel(r.folderId, detail.folders)}
                            {r.url ? ` ${r.url}` : ' (no URL)'}
                          </span>
                        </span>
                        {step?.response && !step.response.error && (
                          <span className="flex shrink-0 items-center gap-3 text-xs">
                            <span className={clsx('font-mono font-semibold', statusColor(step.response.status))}>{step.response.status}</span>
                            <span className="text-muted tabular-nums max-md:hidden">{step.response.durationMs} ms</span>
                          </span>
                        )}
                        {!!step?.tests?.assertions.length && (
                          <span
                            className={clsx('shrink-0 rounded px-1.5 py-0.5 text-[11px] font-semibold tabular-nums', step.tests.assertions.every((a) => a.pass) ? 'bg-success-soft text-success' : 'bg-danger-soft text-danger')}
                            title="Checks passed"
                          >
                            {step.tests.assertions.filter((a) => a.pass).length}/{step.tests.assertions.length}
                          </span>
                        )}
                        {expandable && <ChevronRight className={clsx('size-4 shrink-0 text-faint transition-transform duration-150', isOpen && 'rotate-90')} />}
                      </button>
                      {!busy && (
                        <button
                          type="button"
                          className="shrink-0 rounded px-1.5 py-1 text-[11px] text-muted hover:bg-panel-3 hover:text-fg cursor-pointer max-md:hidden"
                          onClick={() => openTab(wsId, { kind: 'request', id: r.id, collectionId: r.collectionId, title: r.name })}
                        >
                          Open
                        </button>
                      )}
                    </div>
                    {isOpen && step && <StepDetails step={step} />}
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </div>
    </div>
  );
}

function folderPathLabel(folderId: string | null, folders: { id: string; name: string; parentId: string | null }[]) {
  const names: string[] = [];
  let cur = folders.find((f) => f.id === folderId);
  while (cur && names.length < 20) {
    names.unshift(cur.name);
    cur = folders.find((f) => f.id === cur!.parentId);
  }
  return names.join(' / ');
}

function Stat({ label, value, tone }: { label: string; value: number | string; tone?: 'success' | 'danger' | 'warning' }) {
  const color = tone === 'success' ? 'text-success' : tone === 'danger' ? 'text-danger' : tone === 'warning' ? 'text-warning' : 'text-fg';
  return (
    <div className="rounded-lg border border-line bg-panel px-3 py-2">
      <p className="text-[11px] text-muted">{label}</p>
      <p className={clsx('text-lg font-semibold tabular-nums', typeof value === 'number' && value === 0 ? 'text-faint' : color)} data-stat={label}>
        {value}
      </p>
    </div>
  );
}

function StepIcon({ status }: { status?: StepStatus }) {
  if (!status) return <span className="size-5 shrink-0" />;
  if (status === 'running') return <Loader2 className="size-5 shrink-0 animate-spin p-0.5 text-accent-fg" aria-label="Running" />;
  if (status === 'pending') return <span className="flex size-5 shrink-0 items-center justify-center" aria-label="Waiting"><span className="size-2 rounded-full bg-line-strong" /></span>;
  if (status === 'skipped') return <Minus className="size-5 shrink-0 p-0.5 text-faint" aria-label="Skipped" />;
  if (status === 'error') return <AlertTriangle className="size-5 shrink-0 p-0.5 text-warning" aria-label="Could not send" />;
  if (status === 'sent') return <span className="flex size-5 shrink-0 items-center justify-center" aria-label="Sent (no checks)"><span className="size-2 rounded-full bg-info" /></span>;
  return <ResultIcon pass={status === 'passed'} title={status === 'passed' ? 'All checks passed' : 'A check failed'} />;
}

function StepDetails({ step }: { step: RunStep }) {
  const res = step.response!;
  const tests = step.tests;
  const preview = res.bodyEncoding === 'base64' ? '[binary content]' : res.body.length > 4000 ? `${res.body.slice(0, 4000)}…` : res.body;
  return (
    <div className="space-y-3 border-t border-line bg-panel-2/50 px-4 py-3 pl-[4.25rem] animate-[fade-in_.16s_ease-out] max-md:pl-4" data-step-details>
      {res.error && (
        <p className="flex items-start gap-2 text-[13px] text-danger">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" /> {res.error}
        </p>
      )}
      {!!tests?.assertions.length && (
        <ul className="space-y-1.5">
          {tests.assertions.map((a) => (
            <li key={a.id} className="flex items-start gap-2">
              <ResultIcon pass={a.pass} title={a.pass ? 'Passed' : 'Failed'} />
              <span className="min-w-0">
                <span className="block break-words font-mono text-[12px] text-fg">{a.label}</span>
                <span className={clsx('block break-words text-[11.5px]', a.pass ? 'text-muted' : 'text-danger')}>{a.message}</span>
              </span>
            </li>
          ))}
        </ul>
      )}
      {!!tests?.captures.length && (
        <ul className="space-y-1.5">
          {tests.captures.map((c) => (
            <li key={c.id} className="flex items-start gap-2">
              {c.pending ? <Loader2 className="size-5 shrink-0 animate-spin p-0.5 text-muted" /> : <ResultIcon pass={c.ok} title={c.ok ? 'Saved' : 'Not saved'} />}
              <span className="min-w-0">
                <span className="block font-mono text-[12px] text-fg">{`{{${c.variable || '?'}}}`}</span>
                <span className={clsx('block text-[11.5px]', c.ok || c.pending ? 'text-muted' : 'text-danger')}>{c.message}</span>
              </span>
            </li>
          ))}
        </ul>
      )}
      {!res.error && (
        <details>
          <summary className="cursor-pointer select-none text-xs font-medium text-muted hover:text-fg">
            Response body{res.truncated ? ' (truncated)' : ''}
          </summary>
          <pre className="mt-2 max-h-64 overflow-auto rounded-md border border-line bg-panel p-2 font-mono text-[11.5px] leading-relaxed text-fg whitespace-pre-wrap break-all">{preview || '(empty)'}</pre>
        </details>
      )}
    </div>
  );
}
