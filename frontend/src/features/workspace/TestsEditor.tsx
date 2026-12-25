import clsx from 'clsx';
import { ArrowRight, Check, Plus, Trash2, X } from 'lucide-react';
import type { ReactNode } from 'react';
import { VariableInput } from '../../components/VariableInput';
import {
  CAPTURE_SOURCES,
  needsPath,
  newAssertion,
  newCapture,
  OPS,
  opNeedsValue,
  SCOPES,
  SOURCES,
  VALUE_TYPES,
  type TestRun,
} from '../../lib/tests';
import { VALID_VAR_NAME, type VarMap } from '../../lib/variables';
import type { Assertion, Capture, RequestTests } from '../../types';

const control =
  'h-8 rounded-md border border-line-strong bg-panel px-2 text-[12.5px] text-fg placeholder:text-faint transition-colors focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/15 disabled:opacity-60';
const mono = 'font-mono';

/** Edits a request's response checks and the values it saves into variables. */
export function TestsEditor({
  tests,
  onChange,
  readOnly,
  scope,
  lastRun,
}: {
  tests: RequestTests;
  onChange: (tests: RequestTests) => void;
  readOnly?: boolean;
  scope: VarMap;
  lastRun?: TestRun;
}) {
  const setAssertion = (id: string, patch: Partial<Assertion>) =>
    onChange({ ...tests, assertions: tests.assertions.map((a) => (a.id === id ? fixAssertion({ ...a, ...patch }, patch) : a)) });
  const setCapture = (id: string, patch: Partial<Capture>) => onChange({ ...tests, captures: tests.captures.map((c) => (c.id === id ? { ...c, ...patch } : c)) });
  const addAssertion = (patch?: Partial<Assertion>) => onChange({ ...tests, assertions: [...tests.assertions, newAssertion(patch)] });
  const addCapture = (patch?: Partial<Capture>) => onChange({ ...tests, captures: [...tests.captures, newCapture(patch)] });

  return (
    <div className="space-y-6" data-tests-editor>
      <section aria-labelledby="checks-title">
        <Heading
          id="checks-title"
          title="Checks"
          hint="Run after every send. Results show in the response's Tests tab."
          action={!readOnly && <AddButton onClick={() => addAssertion()}>Add check</AddButton>}
        />
        {tests.assertions.length === 0 ? (
          <Empty readOnly={readOnly} text="No checks yet.">
            <Suggestion onClick={() => addAssertion()}>Status is 200</Suggestion>
            <Suggestion onClick={() => addAssertion({ source: 'time', op: 'lt', value: '1000' })}>Faster than 1 s</Suggestion>
            <Suggestion onClick={() => addAssertion({ source: 'body', path: '', op: 'exists', value: '' })}>A body field exists</Suggestion>
            <Suggestion onClick={() => addAssertion({ source: 'header', path: 'Content-Type', op: 'contains', value: 'json' })}>Returns JSON</Suggestion>
          </Empty>
        ) : (
          <ul className="space-y-2">
            {tests.assertions.map((a, i) => {
              const result = lastRun?.assertions.find((r) => r.id === a.id);
              return (
                <li key={a.id} className={clsx('flex flex-wrap items-center gap-2 rounded-lg border border-line bg-panel p-2', !a.enabled && 'opacity-60')} data-check-row>
                  <Enabled checked={a.enabled} disabled={readOnly} label={`Check ${i + 1} enabled`} onChange={(enabled) => setAssertion(a.id, { enabled })} />
                  <select className={clsx(control, 'w-40 max-md:flex-1')} value={a.source} disabled={readOnly} onChange={(e) => setAssertion(a.id, { source: e.target.value as Assertion['source'] })} aria-label="Check what">
                    {SOURCES.map((s) => (
                      <option key={s.value} value={s.value}>
                        {s.label}
                      </option>
                    ))}
                  </select>
                  {needsPath(a.source) && (
                    <input
                      className={clsx(control, mono, 'min-w-32 flex-1')}
                      value={a.path}
                      readOnly={readOnly}
                      spellCheck={false}
                      onChange={(e) => setAssertion(a.id, { path: e.target.value })}
                      placeholder={a.source === 'body' ? 'data.user.id' : 'Content-Type'}
                      aria-label={a.source === 'body' ? 'JSON path' : 'Header name'}
                    />
                  )}
                  <select className={clsx(control, 'w-40 max-md:flex-1')} value={a.op} disabled={readOnly} onChange={(e) => setAssertion(a.id, { op: e.target.value as Assertion['op'] })} aria-label="Condition">
                    {OPS.map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                  {a.op === 'type' ? (
                    <select className={clsx(control, 'min-w-28 flex-1')} value={a.value} disabled={readOnly} onChange={(e) => setAssertion(a.id, { value: e.target.value })} aria-label="Expected type">
                      {VALUE_TYPES.map((t) => (
                        <option key={t} value={t}>
                          {t}
                        </option>
                      ))}
                    </select>
                  ) : opNeedsValue(a.op) ? (
                    <VariableInput
                      scope={scope}
                      value={a.value}
                      readOnly={readOnly}
                      spellCheck={false}
                      onChange={(e) => setAssertion(a.id, { value: e.target.value })}
                      placeholder={a.op === 'matches' ? '^ok$ or /ok/i' : 'Expected value'}
                      wrapperClassName="min-w-28 flex-1"
                      className={clsx(control, 'w-full px-0')}
                      textClassName="px-2 font-mono text-[12.5px]"
                      mirrorClassName="inset-px"
                      aria-label="Expected value"
                    />
                  ) : (
                    <span className="flex-1 max-md:hidden" />
                  )}
                  {result && <ResultIcon pass={result.pass} title={`${result.pass ? 'Passed' : 'Failed'} last time: ${result.message}`} />}
                  {!readOnly && <Remove label={`Remove check ${i + 1}`} onClick={() => onChange({ ...tests, assertions: tests.assertions.filter((x) => x.id !== a.id) })} />}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section aria-labelledby="captures-title">
        <Heading
          id="captures-title"
          title="Save values to variables"
          hint="Keep part of the response for later requests, e.g. a login token as {{token}}."
          action={!readOnly && <AddButton onClick={() => addCapture()}>Add value</AddButton>}
        />
        {tests.captures.length === 0 ? (
          <Empty readOnly={readOnly} text="Nothing is saved from the response.">
            <Suggestion onClick={() => addCapture({ path: 'token', variable: 'token' })}>Save token from the body</Suggestion>
            <Suggestion onClick={() => addCapture({ path: 'data.id', variable: 'id' })}>Save an id</Suggestion>
            <Suggestion onClick={() => addCapture({ source: 'header', path: 'Location', variable: 'location' })}>Save a header</Suggestion>
          </Empty>
        ) : (
          <ul className="space-y-2">
            {tests.captures.map((c, i) => {
              const result = lastRun?.captures.find((r) => r.id === c.id);
              const badName = !!c.variable.trim() && !VALID_VAR_NAME.test(c.variable.trim());
              return (
                <li key={c.id} className={clsx('flex flex-wrap items-center gap-2 rounded-lg border border-line bg-panel p-2', !c.enabled && 'opacity-60')} data-capture-row>
                  <Enabled checked={c.enabled} disabled={readOnly} label={`Value ${i + 1} enabled`} onChange={(enabled) => setCapture(c.id, { enabled })} />
                  <select className={clsx(control, 'w-36 max-md:flex-1')} value={c.source} disabled={readOnly} onChange={(e) => setCapture(c.id, { source: e.target.value as Capture['source'] })} aria-label="Take from">
                    {CAPTURE_SOURCES.map((s) => (
                      <option key={s.value} value={s.value}>
                        {s.label}
                      </option>
                    ))}
                  </select>
                  {c.source !== 'status' && (
                    <input
                      className={clsx(control, mono, 'min-w-32 flex-1')}
                      value={c.path}
                      readOnly={readOnly}
                      spellCheck={false}
                      onChange={(e) => setCapture(c.id, { path: e.target.value })}
                      placeholder={c.source === 'body' ? 'data.token' : 'Location'}
                      aria-label={c.source === 'body' ? 'JSON path' : 'Header name'}
                    />
                  )}
                  <ArrowRight className="size-3.5 shrink-0 text-faint" aria-hidden="true" />
                  <div className="relative min-w-28 flex-1">
                    <span className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 font-mono text-[12.5px] text-faint">{'{{'}</span>
                    <input
                      className={clsx(control, mono, 'w-full pl-6 pr-6', badName && 'border-danger focus:border-danger')}
                      value={c.variable}
                      readOnly={readOnly}
                      spellCheck={false}
                      onChange={(e) => setCapture(c.id, { variable: e.target.value })}
                      placeholder="token"
                      aria-label="Variable name"
                      aria-invalid={badName || undefined}
                      title={badName ? 'Use letters, digits, _ . - or $ only' : undefined}
                    />
                    <span className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 font-mono text-[12.5px] text-faint">{'}}'}</span>
                  </div>
                  <select className={clsx(control, 'w-32 max-md:flex-1')} value={c.scope} disabled={readOnly} onChange={(e) => setCapture(c.id, { scope: e.target.value as Capture['scope'] })} aria-label="Save in">
                    {SCOPES.map((s) => (
                      <option key={s.value} value={s.value}>
                        {s.label}
                      </option>
                    ))}
                  </select>
                  {result && !result.pending && <ResultIcon pass={result.ok} title={result.ok ? `${result.message}: ${result.value}` : result.message} />}
                  {!readOnly && <Remove label={`Remove value ${i + 1}`} onClick={() => onChange({ ...tests, captures: tests.captures.filter((x) => x.id !== c.id) })} />}
                </li>
              );
            })}
          </ul>
        )}
        <p className="mt-2 text-[11.5px] leading-relaxed text-faint">
          <strong className="font-medium text-muted">Environment</strong> saves into the environment picked at the top (or Globals when none is picked). Values are shared with your workspace.
        </p>
      </section>

      <details className="rounded-lg border border-line bg-panel-2 px-3 py-2 text-[12px] text-muted">
        <summary className="cursor-pointer select-none font-medium text-fg">How JSON paths work</summary>
        <ul className="mt-2 space-y-1 font-mono text-[11.5px]">
          <li><span className="text-accent-fg">token</span> — a top-level field</li>
          <li><span className="text-accent-fg">data.user.id</span> — nested fields</li>
          <li><span className="text-accent-fg">items[0].id</span> — first item of a list (<span className="text-accent-fg">items[-1]</span> is the last)</li>
          <li><span className="text-accent-fg">items.length</span> — how many items</li>
          <li><span className="text-accent-fg">["odd.key"]</span> — a field whose name has dots or spaces</li>
        </ul>
      </details>
    </div>
  );
}

/** Keeps a check sensible when its type changes: "exists" has no value, "is of type" needs a type. */
function fixAssertion(a: Assertion, patch: Partial<Assertion>): Assertion {
  if (patch.op === 'type' && !VALUE_TYPES.includes(a.value as (typeof VALUE_TYPES)[number])) return { ...a, value: 'string' };
  if (patch.source && !needsPath(a.source)) return { ...a, path: '' };
  return a;
}

function Heading({ id, title, hint, action }: { id: string; title: string; hint: string; action?: ReactNode }) {
  return (
    <div className="mb-2.5 flex items-start justify-between gap-3">
      <div className="min-w-0">
        <h3 id={id} className="text-[13px] font-semibold text-fg">
          {title}
        </h3>
        <p className="text-xs text-muted">{hint}</p>
      </div>
      {action}
    </div>
  );
}

function AddButton({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" onClick={onClick} className="inline-flex h-7 shrink-0 items-center gap-1 rounded-md px-2 text-xs font-medium text-accent-fg transition-colors hover:bg-accent-soft cursor-pointer max-md:h-9">
      <Plus className="size-3.5" /> {children}
    </button>
  );
}

function Empty({ text, readOnly, children }: { text: string; readOnly?: boolean; children: ReactNode }) {
  return (
    <div className="rounded-lg border border-dashed border-line px-3 py-3 text-xs text-faint">
      <p>{text}</p>
      {!readOnly && <div className="mt-2 flex flex-wrap gap-1.5">{children}</div>}
    </div>
  );
}

function Suggestion({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" onClick={onClick} className="inline-flex items-center gap-1 rounded-full border border-line bg-panel px-2.5 py-1 text-xs text-muted transition-colors hover:border-accent/50 hover:text-fg cursor-pointer max-md:py-1.5">
      <Plus className="size-3" /> {children}
    </button>
  );
}

function Enabled({ checked, onChange, disabled, label }: { checked: boolean; onChange: (v: boolean) => void; disabled?: boolean; label: string }) {
  return (
    <label className="flex size-8 shrink-0 items-center justify-center cursor-pointer">
      <input type="checkbox" className="size-3.5 cursor-pointer accent-accent" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} aria-label={label} />
    </label>
  );
}

function Remove({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="flex size-8 shrink-0 items-center justify-center rounded-md text-faint transition-colors hover:bg-danger-soft hover:text-danger cursor-pointer" aria-label={label} title={label}>
      <Trash2 className="size-3.5" />
    </button>
  );
}

export function ResultIcon({ pass, title }: { pass: boolean; title?: string }) {
  return (
    <span
      className={clsx('flex size-5 shrink-0 items-center justify-center rounded-full', pass ? 'bg-success-soft text-success' : 'bg-danger-soft text-danger')}
      title={title}
      aria-label={title}
      role="img"
    >
      {pass ? <Check className="size-3" strokeWidth={3} /> : <X className="size-3" strokeWidth={3} />}
    </span>
  );
}

