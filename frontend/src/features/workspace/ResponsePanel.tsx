import clsx from 'clsx';
import { AlertTriangle, BookmarkPlus, Download, Laptop, Loader2, Send, Zap } from 'lucide-react';
import { useMemo, useState } from 'react';
import { CodeView, CopyButton, tryPrettyJson } from '../../components/CodeView';
import { Button, Segmented, Spinner } from '../../components/ui';
import { useRunner } from '../../lib/runner';
import { formatBytes, statusColor } from '../../lib/utils';
import { diffLines, withContext } from '../../lib/diff';
import type { TestRun } from '../../lib/tests';
import type { ExecuteResponse } from '../../types';
import { ResultIcon } from './TestsEditor';

type View = 'pretty' | 'raw' | 'preview';

export function ResponsePanel({
  loading,
  response,
  tests,
  previous,
  onSaveExample,
}: {
  loading: boolean;
  response?: ExecuteResponse;
  tests?: TestRun;
  /** The response before this one, for the Changes tab. */
  previous?: ExecuteResponse;
  onSaveExample?: () => void;
}) {
  const [tab, setTab] = useState<'body' | 'headers' | 'tests' | 'changes'>('body');
  const checks = tests?.assertions ?? [];
  const passed = checks.filter((a) => a.pass).length;
  const allPassed = passed === checks.length;
  const testCount = checks.length + (tests?.captures.length ?? 0);
  const canCompare = !!previous && !!response && !response.error && previous.bodyEncoding === 'text' && response.bodyEncoding === 'text';
  const activeTab = (tab === 'tests' && !tests) || (tab === 'changes' && !canCompare) ? 'body' : tab;
  const openSetup = useRunner((s) => s.openSetup);
  const [view, setView] = useState<View>('pretty');

  const ct = response?.contentType?.toLowerCase() ?? '';
  const isImage = ct.startsWith('image/') && response?.bodyEncoding === 'base64';
  const isHtml = ct.includes('html');
  const pretty = useMemo(() => (response && response.bodyEncoding === 'text' ? tryPrettyJson(response.body) : null), [response]);

  if (loading && !response) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 text-muted">
        <Spinner className="size-6" />
        <p className="text-sm">Sending request…</p>
      </div>
    );
  }

  if (!response) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 text-center">
        <div className="flex size-12 items-center justify-center rounded-xl bg-accent-soft text-accent-fg">
          <Send className="size-5" />
        </div>
        <p className="text-sm text-muted">
          Hit <strong className="text-fg">Send</strong> to see the response
        </p>
        <p className="text-xs text-faint max-md:hidden">
          <kbd className="rounded bg-panel-3 px-1.5 py-0.5 font-mono">⌘/Ctrl</kbd> + <kbd className="rounded bg-panel-3 px-1.5 py-0.5 font-mono">Enter</kbd>
        </p>
      </div>
    );
  }

  if (response.error) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
        <div className="flex size-12 items-center justify-center rounded-xl bg-danger-soft text-danger">
          <AlertTriangle className="size-5" />
        </div>
        <p className="font-medium">Could not send request</p>
        <p className="max-w-lg text-sm text-danger">{response.error}</p>
        {response.durationMs > 0 && <p className="text-xs text-faint">after {response.durationMs} ms</p>}
        {response.error.includes('Local Agent') && (
          <Button variant="primary" size="sm" icon={<Laptop />} onClick={openSetup}>
            Set up Local Agent
          </Button>
        )}
      </div>
    );
  }

  const body = response.bodyEncoding === 'base64' && !isImage ? '[binary content — download to view]' : response.body;
  const download = () => {
    const bytes =
      response.bodyEncoding === 'base64' ? Uint8Array.from(atob(response.body), (c) => c.charCodeAt(0)) : new TextEncoder().encode(response.body);
    const url = URL.createObjectURL(new Blob([bytes], { type: response.contentType ?? 'application/octet-stream' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = 'response';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-line px-4 py-1.5">
        <Segmented
          value={activeTab}
          onChange={setTab}
          options={[
            { value: 'body', label: 'Body' },
            { value: 'headers', label: 'Headers', count: response.headers.length },
            ...(tests && testCount
              ? [
                  {
                    value: 'tests' as const,
                    label: (
                      <span className="inline-flex items-center gap-1.5" data-tests-summary>
                        Tests
                        {checks.length > 0 && (
                          <span className={clsx('rounded px-1 text-[10.5px] font-semibold tabular-nums', allPassed ? 'bg-success-soft text-success' : 'bg-danger-soft text-danger')}>
                            {passed}/{checks.length}
                          </span>
                        )}
                      </span>
                    ),
                  },
                ]
              : []),
            ...(canCompare ? [{ value: 'changes' as const, label: 'Changes' }] : []),
          ]}
        />
        <div className="ml-auto flex items-center gap-3 text-xs">
          {loading && <Spinner className="size-3.5" />}
          {response.via && response.via !== 'server' && (
            <span className="inline-flex items-center gap-1 rounded bg-panel-3 px-1.5 py-0.5 text-[11px] text-muted" title={response.via === 'agent' ? 'Sent by the Local Agent on your computer' : 'Sent directly from your browser'}>
              <Laptop className="size-3" /> {response.via === 'agent' ? 'via Local Agent' : 'via browser'}
            </span>
          )}
          <span className={clsx('font-mono font-semibold', statusColor(response.status))}>
            {response.status} {response.statusText}
          </span>
          <span className="flex items-center gap-1 text-muted">
            <Zap className="size-3" />
            {response.durationMs} ms
          </span>
          <span className="text-muted">{formatBytes(response.size)}</span>
          {response.truncated && <span className="text-warning">truncated</span>}
        </div>
      </div>

      {activeTab === 'tests' && tests ? (
        <TestResults tests={tests} />
      ) : activeTab === 'changes' && previous ? (
        <ResponseChanges before={previous} after={response} />
      ) : activeTab === 'body' ? (
        <div className="flex min-h-0 flex-1 flex-col">
          <div className="flex items-center gap-2 px-4 py-2">
            <Segmented variant="pill"
              value={view}
              onChange={setView}
              options={[
                { value: 'pretty', label: 'Pretty' },
                { value: 'raw', label: 'Raw' },
                ...(isHtml || isImage ? [{ value: 'preview' as View, label: 'Preview' }] : []),
              ]}
            />
            <div className="ml-auto flex items-center gap-1">
              {onSaveExample && (
                <Button size="sm" variant="ghost" icon={<BookmarkPlus className="size-3.5" />} onClick={onSaveExample} title="Save this response as a documentation example">
                  Save as example
                </Button>
              )}
              <CopyButton text={response.body} />
              <button onClick={download} className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs text-muted hover:bg-panel-3 hover:text-fg cursor-pointer">
                <Download className="size-3.5" /> Save
              </button>
            </div>
          </div>
          <div className="min-h-0 flex-1 px-4 pb-4">
            {view === 'preview' && isImage ? (
              <div className="flex h-full items-center justify-center rounded-lg bg-bg border border-line">
                <img src={`data:${response.contentType};base64,${response.body}`} alt="Response preview" className="max-h-full max-w-full" />
              </div>
            ) : view === 'preview' && isHtml ? (
              <iframe title="HTML preview" sandbox="" srcDoc={response.body} className="h-full w-full rounded-lg border border-line bg-white" />
            ) : (
              <CodeView
                className="h-full"
                code={view === 'pretty' && pretty ? pretty : body}
                language={view === 'pretty' && pretty ? 'json' : 'text'}
              />
            )}
          </div>
        </div>
      ) : (
        <div className="min-h-0 flex-1 overflow-auto px-4 py-3">
          <table className="w-full text-sm">
            <tbody>
              {response.headers.map((h, i) => (
                <tr key={i} className="border-b border-line">
                  <td className="w-1/3 py-1.5 pr-4 align-top font-mono text-[12.5px] text-accent-fg">{h.key}</td>
                  <td className="break-all py-1.5 font-mono text-[12.5px] text-fg">{h.value}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function TestResults({ tests }: { tests: TestRun }) {
  const passed = tests.assertions.filter((a) => a.pass).length;
  return (
    <div className="min-h-0 flex-1 space-y-5 overflow-auto px-4 py-3" data-test-results>
      {tests.assertions.length > 0 && (
        <section>
          <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-faint">
            Checks · {passed} of {tests.assertions.length} passed
          </p>
          <ul className="space-y-1.5">
            {tests.assertions.map((a) => (
              <li key={a.id} className="flex items-start gap-2.5 rounded-lg border border-line bg-panel px-3 py-2 animate-[fade-in_.18s_ease-out]" data-result={a.pass ? 'pass' : 'fail'}>
                <span className="mt-px">
                  <ResultIcon pass={a.pass} title={a.pass ? 'Passed' : 'Failed'} />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="break-words font-mono text-[12.5px] text-fg">{a.label}</p>
                  <p className={clsx('break-words text-xs', a.pass ? 'text-muted' : 'text-danger')}>{a.message}</p>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}
      {tests.captures.length > 0 && (
        <section>
          <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-faint">Saved values</p>
          <ul className="space-y-1.5">
            {tests.captures.map((c) => (
              <li key={c.id} className="flex items-start gap-2.5 rounded-lg border border-line bg-panel px-3 py-2" data-capture-result={c.pending ? 'pending' : c.ok ? 'saved' : 'failed'}>
                <span className="mt-px">
                  {c.pending ? <Loader2 className="size-5 animate-spin p-0.5 text-muted" /> : <ResultIcon pass={c.ok} title={c.ok ? 'Saved' : 'Not saved'} />}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="font-mono text-[12.5px] text-fg">
                    {`{{${c.variable || '?'}}}`}
                    {c.value !== undefined && <span className="text-muted"> = </span>}
                    {c.value !== undefined && <span className="break-all text-accent-fg">{c.value.length > 200 ? `${c.value.slice(0, 199)}…` : c.value}</span>}
                  </p>
                  <p className={clsx('text-xs', c.ok || c.pending ? 'text-muted' : 'text-danger')}>{c.message}</p>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

/** Shows what changed since the previous response: status, time, size and a line diff of the body. */
function ResponseChanges({ before, after }: { before: ExecuteResponse; after: ExecuteResponse }) {
  const lines = useMemo(() => {
    const text = (r: ExecuteResponse) => tryPrettyJson(r.body) ?? r.body;
    const d = diffLines(text(before), text(after));
    return d && withContext(d);
  }, [before, after]);
  const changed = lines?.some((l) => l.kind === 'add' || l.kind === 'del');
  const fact = (label: string, a: string, b: string, cls?: string) => (
    <span className="inline-flex items-center gap-1.5">
      <span className="text-faint">{label}</span>
      {a === b ? (
        <span className={cls}>{b}</span>
      ) : (
        <>
          <span className="text-muted line-through">{a}</span>→<span className={cls}>{b}</span>
        </>
      )}
    </span>
  );
  return (
    <div className="flex min-h-0 flex-1 flex-col" data-response-changes>
      <div className="flex flex-wrap items-center gap-x-5 gap-y-1 px-4 py-2 text-xs">
        {fact('Status', String(before.status), String(after.status), clsx('font-mono font-semibold', statusColor(after.status)))}
        {fact('Time', `${before.durationMs} ms`, `${after.durationMs} ms`)}
        {fact('Size', formatBytes(before.size), formatBytes(after.size))}
      </div>
      <div className="min-h-0 flex-1 overflow-auto px-4 pb-4">
        {!lines ? (
          <p className="rounded-lg border border-line bg-bg p-4 text-sm text-muted">These responses differ too much to compare line by line.</p>
        ) : !changed ? (
          <p className="rounded-lg border border-line bg-bg p-4 text-sm text-muted">The body is the same as the previous response.</p>
        ) : (
          <pre className="rounded-lg border border-line bg-bg py-2 font-mono text-[12.5px] leading-5">
            {lines.map((l, i) =>
              l.kind === 'gap' ? (
                <div key={i} className="select-none px-3 text-faint">
                  ⋯ {l.count} unchanged {l.count === 1 ? 'line' : 'lines'}
                </div>
              ) : (
                <div
                  key={i}
                  data-diff={l.kind}
                  className={clsx('whitespace-pre-wrap break-all px-3', l.kind === 'add' && 'bg-success-soft text-success', l.kind === 'del' && 'bg-danger-soft text-danger')}
                >
                  <span className="mr-2 inline-block w-3 select-none opacity-70">{l.kind === 'add' ? '+' : l.kind === 'del' ? '−' : ' '}</span>
                  {l.text || ' '}
                </div>
              ),
            )}
          </pre>
        )}
      </div>
    </div>
  );
}
