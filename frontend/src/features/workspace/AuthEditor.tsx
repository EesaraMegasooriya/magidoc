import { Info, KeyRound, RefreshCw, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Button, Field, INPUT_CLASS, Input, Select } from '../../components/ui';
import { VariableInput } from '../../components/VariableInput';
import { errorMessage } from '../../lib/api';
import { fetchToken, isFresh, oauthKey, oauthProblem, useOAuthTokens } from '../../lib/oauth';
import type { VarMap } from '../../lib/variables';
import type { AuthConfig, AuthType, OAuthGrant } from '../../types';
import { useWs } from './context';

const LABELS: Record<AuthType, string> = {
  inherit: 'Inherit from collection',
  none: 'No auth',
  bearer: 'Bearer token',
  basic: 'Basic auth',
  apikey: 'API key',
  oauth2: 'OAuth 2.0',
};

export function AuthEditor({
  value,
  onChange,
  allowInherit = true,
  inherited,
  readOnly,
  scope,
}: {
  value: AuthConfig;
  onChange: (v: AuthConfig) => void;
  allowInherit?: boolean;
  inherited?: AuthConfig;
  readOnly?: boolean;
  /** When given, {{variables}} are coloured by status (not in the password field, which must stay hidden). */
  scope?: VarMap;
}) {
  const types: AuthType[] = allowInherit ? ['inherit', 'none', 'bearer', 'basic', 'apikey', 'oauth2'] : ['none', 'bearer', 'basic', 'apikey', 'oauth2'];
  const set = (patch: Partial<AuthConfig>) => onChange({ ...value, ...patch });

  return (
    <div className="grid gap-6 md:grid-cols-[220px_1fr]">
      <div className="space-y-2">
        <Field label="Type">
          <Select
            value={value.type}
            disabled={readOnly}
            onChange={(e) => {
              const type = e.target.value as AuthType;
              onChange(type === 'oauth2' ? { type, grantType: 'client_credentials', clientAuth: 'header' } : { type });
            }}
            aria-label="Auth type"
          >
            {types.map((t) => (
              <option key={t} value={t}>
                {LABELS[t]}
              </option>
            ))}
          </Select>
        </Field>
        <p className="text-xs leading-relaxed text-faint">
          Values support <code className="text-accent-fg">{'{{variables}}'}</code>. Keep secrets in environment variables marked as secret.
        </p>
      </div>
      <div className="max-w-lg space-y-4">
        {value.type === 'inherit' && (
          <Note>
            This request uses the collection's auth: <strong>{LABELS[inherited?.type ?? 'none']}</strong>.
          </Note>
        )}
        {value.type === 'none' && <Note>This request does not use any authorization.</Note>}
        {value.type === 'bearer' && (
          <Field label="Token">
            <VariableInput scope={scope} className={INPUT_CLASS} textClassName="px-3 font-mono text-[13px]" mirrorClassName="inset-px" readOnly={readOnly} value={value.token ?? ''} placeholder="{{accessToken}}" onChange={(e) => set({ token: e.target.value })} />
          </Field>
        )}
        {value.type === 'basic' && (
          <>
            <Field label="Username">
              <VariableInput scope={scope} className={INPUT_CLASS} textClassName="px-3 font-mono text-[13px]" mirrorClassName="inset-px" readOnly={readOnly} value={value.username ?? ''} onChange={(e) => set({ username: e.target.value })} />
            </Field>
            <Field label="Password">
              <Input className="font-mono" type="password" readOnly={readOnly} value={value.password ?? ''} onChange={(e) => set({ password: e.target.value })} autoComplete="off" />
            </Field>
          </>
        )}
        {value.type === 'oauth2' && <OAuthFields value={value} set={set} readOnly={readOnly} scope={scope} />}
        {value.type === 'apikey' && (
          <>
            <Field label="Key">
              <VariableInput scope={scope} className={INPUT_CLASS} textClassName="px-3 font-mono text-[13px]" mirrorClassName="inset-px" readOnly={readOnly} value={value.key ?? ''} placeholder="X-API-Key" onChange={(e) => set({ key: e.target.value })} />
            </Field>
            <Field label="Value">
              <VariableInput scope={scope} className={INPUT_CLASS} textClassName="px-3 font-mono text-[13px]" mirrorClassName="inset-px" readOnly={readOnly} value={value.value ?? ''} placeholder="{{apiKey}}" onChange={(e) => set({ value: e.target.value })} />
            </Field>
            <Field label="Add to">
              <Select disabled={readOnly} value={value.in ?? 'header'} onChange={(e) => set({ in: e.target.value as 'header' | 'query' })}>
                <option value="header">Header</option>
                <option value="query">Query params</option>
              </Select>
            </Field>
          </>
        )}
      </div>
    </div>
  );
}

function Note({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex items-start gap-2 rounded-lg bg-panel-2 px-3 py-2.5 text-sm text-muted border border-line">
      <Info className="mt-0.5 size-4 shrink-0 text-accent-fg" />
      <p>{children}</p>
    </div>
  );
}

const varInput = { className: INPUT_CLASS, textClassName: 'px-3 font-mono text-[13px]', mirrorClassName: 'inset-px' };

function OAuthFields({ value, set, readOnly, scope = {} }: { value: AuthConfig; set: (p: Partial<AuthConfig>) => void; readOnly?: boolean; scope?: VarMap }) {
  const { wsId } = useWs();
  const key = oauthKey(value, scope);
  const token = useOAuthTokens((s) => s.tokens[key]);
  const remove = useOAuthTokens((s) => s.remove);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);
  const problem = oauthProblem(value, scope);
  const fresh = isFresh(token, now);
  const grant = value.grantType ?? 'client_credentials';

  const getToken = async () => {
    setBusy(true);
    setError(null);
    try {
      await fetchToken(wsId, value, scope);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4" data-oauth>
      <Field label="Grant type">
        <Select disabled={readOnly} value={grant} onChange={(e) => set({ grantType: e.target.value as OAuthGrant })}>
          <option value="client_credentials">Client credentials (app to app)</option>
          <option value="password">Password (username and password)</option>
        </Select>
      </Field>
      <Field label="Token URL">
        <VariableInput scope={scope} {...varInput} readOnly={readOnly} value={value.tokenUrl ?? ''} placeholder="https://auth.example.com/oauth/token" onChange={(e) => set({ tokenUrl: e.target.value })} aria-label="Token URL" />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Client ID">
          <VariableInput scope={scope} {...varInput} readOnly={readOnly} value={value.clientId ?? ''} placeholder="{{clientId}}" onChange={(e) => set({ clientId: e.target.value })} aria-label="Client ID" />
        </Field>
        <Field label="Client secret">
          <Input className="font-mono" type="password" readOnly={readOnly} value={value.clientSecret ?? ''} placeholder="{{clientSecret}}" onChange={(e) => set({ clientSecret: e.target.value })} autoComplete="off" aria-label="Client secret" />
        </Field>
      </div>
      {grant === 'password' && (
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Username">
            <VariableInput scope={scope} {...varInput} readOnly={readOnly} value={value.username ?? ''} onChange={(e) => set({ username: e.target.value })} aria-label="Username" />
          </Field>
          <Field label="Password">
            <Input className="font-mono" type="password" readOnly={readOnly} value={value.password ?? ''} onChange={(e) => set({ password: e.target.value })} autoComplete="off" aria-label="Password" />
          </Field>
        </div>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Scope (optional)">
          <VariableInput scope={scope} {...varInput} readOnly={readOnly} value={value.scope ?? ''} placeholder="read write" onChange={(e) => set({ scope: e.target.value })} aria-label="Scope" />
        </Field>
        <Field label="Audience (optional)">
          <VariableInput scope={scope} {...varInput} readOnly={readOnly} value={value.audience ?? ''} placeholder="https://api.example.com" onChange={(e) => set({ audience: e.target.value })} aria-label="Audience" />
        </Field>
      </div>
      <Field label="Send client credentials">
        <Select disabled={readOnly} value={value.clientAuth ?? 'header'} onChange={(e) => set({ clientAuth: e.target.value as 'header' | 'body' })}>
          <option value="header">As a Basic auth header (most servers)</option>
          <option value="body">In the request body</option>
        </Select>
      </Field>

      <div className="rounded-lg border border-line bg-panel-2 p-3" data-oauth-token>
        <div className="flex flex-wrap items-center gap-3">
          <KeyRound className={fresh ? 'size-4 text-success' : 'size-4 text-faint'} />
          <p className="min-w-0 flex-1 text-[13px]">
            {fresh ? (
              <>
                <span className="font-medium text-fg">Token ready</span>
                <span className="text-muted"> · {token.expiresAt ? `expires in ${Math.max(1, Math.round((token.expiresAt - now) / 60_000))} min` : 'no expiry given'}</span>
              </>
            ) : token ? (
              <span className="text-warning">The token expired. A new one is fetched on the next send.</span>
            ) : (
              <span className="text-muted">No token yet. One is fetched automatically on the first send.</span>
            )}
          </p>
          {token && (
            <button type="button" onClick={() => remove(key)} className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs text-muted hover:bg-panel-3 hover:text-danger cursor-pointer">
              <Trash2 className="size-3.5" /> Clear
            </button>
          )}
          <Button size="sm" variant="secondary" icon={<RefreshCw />} loading={busy} disabled={!!problem} onClick={getToken} title={problem ?? undefined}>
            Get new token
          </Button>
        </div>
        {(error || problem) && <p className={error ? 'mt-2 text-xs text-danger' : 'mt-2 text-xs text-faint'}>{error ?? problem}</p>}
        <p className="mt-2 text-[11.5px] text-faint">Tokens stay in this browser only. They're never saved with the request or shared with your workspace.</p>
      </div>
    </div>
  );
}
