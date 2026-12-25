import clsx from 'clsx';
import { AppWindow, BookOpen, Box, ChevronDown, FileText, Globe2, Layers, NotebookPen, Play, Plug, Plus, Settings, X } from 'lucide-react';
import { useState } from 'react';
import { Button, ContextMenu, Menu, Modal, type MenuItem } from '../../components/ui';
import { useIsMobile } from '../../lib/useIsMobile';
import { useMobileUi } from '../../store/mobileUi';
import { useEnvironments } from '../../api/hooks';
import { MethodText } from '../../components/MethodBadge';
import { newDraft, sameDraft, toDraft } from '../../lib/request';
import { uid } from '../../lib/utils';
import { confirm } from '../../store/confirm';
import { useWsStore } from '../../store/websocket';
import { draftChanged, useSnippetStore } from '../../store/snippets';
import { pageDraftChanged, usePageStore } from '../../store/pages';
import { useWorkspaceStore, useWsState, type Tab } from '../../store/workspace';
import { useQueries, useQueryClient } from '@tanstack/react-query';
import { keys, normalizeDetail } from '../../api/hooks';
import { api } from '../../lib/api';
import type { CollectionDetail, Snippet, WebSocketConnection } from '../../types';
import { useCollectionRuns } from './collectionRun';
import { useWs } from './context';
import { AgentIndicator } from './LocalAgent';

export function useNewScratch() {
  const { wsId } = useWs();
  const openTab = useWorkspaceStore((s) => s.openTab);
  const setDraft = useWorkspaceStore((s) => s.setDraft);
  return (draft = newDraft()) => {
    const id = `scratch-${uid()}`;
    setDraft(id, draft);
    openTab(wsId, { kind: 'scratch', id, title: draft.name });
  };
}

export function TabBar() {
  const { wsId } = useWs();
  const { tabs, active, envId } = useWsState(wsId);
  const { setActive, closeTab, closeTabsWhere, setEnv } = useWorkspaceStore();
  const clearRequestDraft = useWorkspaceStore((s) => s.clearDraft);
  const [ctx, setCtx] = useState<{ x: number; y: number; tab: Tab } | null>(null);
  const drafts = useWorkspaceStore((s) => s.drafts);
  const { data: envs } = useEnvironments(wsId);
  const newScratch = useNewScratch();
  const qc = useQueryClient();
  const mobile = useIsMobile();
  const tabsOpen = useMobileUi((s) => s.tabsOpen);
  const setTabsOpen = useMobileUi((s) => s.setTabsOpen);
  // Keep the collections behind open request tabs loaded so tab metadata (method, dirty state) is accurate after reloads.
  const collectionIds = [...new Set(tabs.filter((t) => t.kind === 'request' && t.collectionId).map((t) => t.collectionId!))];
  useQueries({
    queries: collectionIds.map((id) => ({
      queryKey: keys.collection(id),
      queryFn: () => api.get<CollectionDetail>(`/collections/${id}`).then((r) => normalizeDetail(r.data)),
      staleTime: 30_000,
    })),
  });

  const wsDrafts = useWsStore((s) => s.drafts);
  const wsConns = useWsStore((s) => s.conns);
  const forgetWs = useWsStore((s) => s.forget);

  const snippetDrafts = useSnippetStore((s) => s.drafts);
  const clearSnippetDraft = useSnippetStore((s) => s.clearDraft);
  const pageDrafts = usePageStore((s) => s.drafts);
  const clearPageDraft = usePageStore((s) => s.clearDraft);

  const isDirty = (t: Tab) => {
    if (t.kind === 'page') {
      const d = pageDrafts[t.id];
      const saved = t.collectionId ? qc.getQueryData<CollectionDetail>(keys.collection(t.collectionId))?.pages.find((p) => p.id === t.id) : undefined;
      return !!d && !!saved && pageDraftChanged(d, saved);
    }
    if (t.kind === 'snippet') {
      const d = snippetDrafts[t.id];
      const saved = qc.getQueryData<Snippet>(keys.snippet(t.id));
      return !!d && !!saved && draftChanged(d, saved);
    }
    if (t.kind === 'websocket') {
      const d = wsDrafts[t.id];
      const saved = qc.getQueryData<WebSocketConnection[]>(keys.websockets(wsId))?.find((w) => w.id === t.id);
      return !!d && !!saved && JSON.stringify(d) !== JSON.stringify({ name: saved.name, url: saved.url, protocols: saved.protocols.join(', '), messages: saved.messages });
    }
    const d = drafts[t.id];
    if (!d) return false;
    if (t.kind === 'scratch') return !!(d.url.trim() || d.body.raw.trim() || d.headers.length);
    if (t.kind !== 'request' || !t.collectionId) return false;
    const col = qc.getQueryData<CollectionDetail>(keys.collection(t.collectionId));
    const base = col?.requests.find((r) => r.id === t.id);
    return base ? !sameDraft(d, toDraft(base)) : false;
  };

  const close = async (t: Tab) => {
    if (isDirty(t)) {
      const ok = await confirm({
        title: 'Discard unsaved changes?',
        message: `“${t.title}” has changes that haven't been saved.`,
        confirmText: 'Discard',
        danger: true,
      });
      if (!ok) return;
    }
    cleanUp(t);
    closeTab(wsId, t.key);
  };

  /** What closing a tab releases: an open socket, and unsaved drafts. */
  const cleanUp = (t: Tab) => {
    if (t.kind === 'websocket') forgetWs(t.id); // closing the tab disconnects the socket
    if (t.kind === 'snippet') clearSnippetDraft(t.id);
    if (t.kind === 'page') clearPageDraft(t.id);
    if (t.kind === 'request' || t.kind === 'scratch') clearRequestDraft(t.id);
    if (t.kind === 'runner') {
      useCollectionRuns.getState().stop(t.id); // closing the tab stops its run
      useCollectionRuns.getState().clear(t.id);
    }
  };

  /** Closes several tabs at once, asking once if any of them has unsaved changes. */
  const closeMany = async (targets: Tab[]) => {
    if (!targets.length) return;
    const dirty = targets.filter(isDirty);
    if (dirty.length) {
      const names = dirty.slice(0, 3).map((t) => `“${t.title}”`).join(', ') + (dirty.length > 3 ? ` and ${dirty.length - 3} more` : '');
      const ok = await confirm({
        title: `Discard unsaved changes in ${dirty.length} tab${dirty.length === 1 ? '' : 's'}?`,
        message: `${names} ${dirty.length === 1 ? 'has' : 'have'} changes that haven't been saved. Closing discards them.`,
        confirmText: `Close ${targets.length} tab${targets.length === 1 ? '' : 's'}`,
        danger: true,
      });
      if (!ok) return;
    }
    targets.forEach(cleanUp);
    const keys = new Set(targets.map((t) => t.key));
    closeTabsWhere(wsId, (t) => keys.has(t.key));
  };

  const tabMenu = (t: Tab): (MenuItem | 'divider')[] => {
    const i = tabs.findIndex((x) => x.key === t.key);
    const saved = tabs.filter((x) => !isDirty(x));
    return [
      { label: 'Close', icon: <X />, onClick: () => void close(t) },
      { label: 'Close others', onClick: () => void closeMany(tabs.filter((x) => x.key !== t.key)), disabled: tabs.length < 2 },
      { label: 'Close tabs to the right', onClick: () => void closeMany(tabs.slice(i + 1)), disabled: i === tabs.length - 1 },
      'divider',
      { label: 'Close saved tabs', hint: saved.length ? String(saved.length) : undefined, onClick: () => void closeMany(saved), disabled: !saved.length },
      { label: 'Close all', danger: true, onClick: () => void closeMany(tabs) },
    ];
  };

  const activeTab = tabs.find((t) => t.key === active);
  const barMenu: (MenuItem | 'divider')[] = [
    { label: 'Close all tabs', icon: <X />, onClick: () => void closeMany(tabs), disabled: !tabs.length },
    { label: 'Close saved tabs', onClick: () => void closeMany(tabs.filter((x) => !isDirty(x))), disabled: !tabs.some((x) => !isDirty(x)) },
    { label: 'Close other tabs', onClick: () => activeTab && void closeMany(tabs.filter((x) => x.key !== activeTab.key)), disabled: !activeTab || tabs.length < 2 },
    { label: 'Close tabs to the right', onClick: () => activeTab && void closeMany(tabs.slice(tabs.findIndex((x) => x.key === activeTab.key) + 1)), disabled: !activeTab || tabs[tabs.length - 1]?.key === activeTab.key },
  ];

  const icon = (t: Tab) => {
    switch (t.kind) {
      case 'request':
      case 'scratch': {
        const method = drafts[t.id]?.method ?? (t.collectionId ? qc.getQueryData<CollectionDetail>(keys.collection(t.collectionId))?.requests.find((r) => r.id === t.id)?.method : undefined);
        return <MethodText method={method ?? 'GET'} className="w-7 text-left" />;
      }
      case 'collection':
        return <Box className="size-3.5 text-accent-fg" />;
      case 'environment':
        return <Layers className="size-3.5 text-info" />;
      case 'settings':
        return <Settings className="size-3.5 text-muted" />;
      case 'docs':
        return <BookOpen className="size-3.5 text-accent-fg" />;
      case 'snippet':
        return <NotebookPen className="size-3.5 text-warning" />;
      case 'page':
        return <FileText className="size-3.5 text-info" />;
      case 'runner':
        return <Play className="size-3.5 text-success" />;
      case 'websocket':
        return (
          <span className="relative">
            <Plug className="size-3.5 text-m-patch" />
            {wsConns[t.id]?.status === 'open' && <span className="absolute -right-0.5 -top-0.5 size-1.5 rounded-full bg-success" aria-label="Connected" />}
          </span>
        );
    }
  };

  const nonGlobal = (envs ?? []).filter((e) => !e.global);

  const envSelect = (className: string) => (
    <select
      value={envId ?? ''}
      onChange={(e) => setEnv(wsId, e.target.value || null)}
      className={className}
      aria-label="Active environment"
    >
      <option value="">No environment</option>
      {nonGlobal.map((e) => (
        <option key={e.id} value={e.id}>
          {e.name}
        </option>
      ))}
    </select>
  );

  if (mobile) {
    // Phones: one row with the current tab (tap for the list of open tabs), new request and environment
    return (
      <>
        <div className="flex h-12 shrink-0 items-center gap-1 border-b border-line bg-panel px-2" data-mobile-tabbar>
          <button
            type="button"
            onClick={() => setTabsOpen(true)}
            className="flex h-9 min-w-0 flex-1 items-center gap-2 rounded-lg px-2 text-left active:bg-panel-2 cursor-pointer"
            aria-label="Open tabs"
          >
            {activeTab ? icon(activeTab) : <AppWindow className="size-4 text-faint" />}
            <span className={clsx('truncate text-[15px] font-medium', !activeTab && 'text-muted', activeTab?.kind === 'scratch' && 'italic')}>{activeTab?.title ?? 'No tab open'}</span>
            {activeTab && isDirty(activeTab) && <span className="size-2 shrink-0 rounded-full bg-accent" aria-label="Unsaved changes" />}
            <ChevronDown className="size-4 shrink-0 text-faint" />
          </button>
          <button type="button" onClick={() => newScratch()} className="flex size-9 shrink-0 items-center justify-center rounded-lg text-muted active:bg-panel-2 cursor-pointer" aria-label="New request">
            <Plus className="size-5" />
          </button>
          {envSelect('h-9 max-w-[8.5rem] shrink-0 cursor-pointer truncate rounded-lg border border-line bg-panel-2 px-2 text-fg focus:outline-none')}
        </div>
        <Modal
          open={tabsOpen}
          onClose={() => setTabsOpen(false)}
          title={`Open tabs${tabs.length ? ` (${tabs.length})` : ''}`}
          footer={
            tabs.length > 0 ? (
              <>
                <Button onClick={() => void closeMany(tabs.filter((x) => !isDirty(x)))} disabled={!tabs.some((x) => !isDirty(x))}>
                  Close saved
                </Button>
                <Button variant="danger" onClick={() => void closeMany(tabs)}>
                  Close all
                </Button>
              </>
            ) : undefined
          }
        >
          {tabs.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted">No open tabs. Open a request or document from Collections.</p>
          ) : (
            <ul className="-mx-2 space-y-0.5" data-mobile-tablist>
              {tabs.map((t) => (
                <li key={t.key} className={clsx('flex items-center rounded-lg', active === t.key && 'bg-accent-soft')}>
                  <button
                    type="button"
                    onClick={() => {
                      setActive(wsId, t.key);
                      setTabsOpen(false);
                    }}
                    className="flex h-12 min-w-0 flex-1 items-center gap-3 px-3 text-left cursor-pointer"
                    aria-current={active === t.key ? 'page' : undefined}
                  >
                    <span className="flex w-8 shrink-0 justify-center">{icon(t)}</span>
                    <span className={clsx('truncate text-[15px]', active === t.key ? 'font-semibold text-fg' : 'text-fg', t.kind === 'scratch' && 'italic')}>{t.title}</span>
                    {isDirty(t) && <span className="size-2 shrink-0 rounded-full bg-accent" aria-label="Unsaved changes" />}
                  </button>
                  <button type="button" onClick={() => close(t)} className="flex size-12 shrink-0 items-center justify-center text-faint active:text-fg cursor-pointer" aria-label={`Close ${t.title}`}>
                    <X className="size-4.5" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Modal>
      </>
    );
  }

  return (
    <div className="flex h-10 shrink-0 items-stretch border-b border-line bg-panel">
      <div className="flex min-w-0 flex-1 items-stretch overflow-x-auto">
        {tabs.map((t) => (
          <div
            key={t.key}
            onClick={() => setActive(wsId, t.key)}
            onAuxClick={(e) => e.button === 1 && close(t)}
            onContextMenu={(e) => {
              e.preventDefault();
              setCtx({ x: e.clientX, y: e.clientY, tab: t });
            }}
            data-tab-key={t.key}
            className={clsx(
              'group relative flex max-w-56 shrink-0 cursor-pointer items-center gap-2 border-r border-line pl-3 pr-1.5 text-[13px] transition',
              active === t.key ? 'bg-bg text-fg' : 'text-muted hover:bg-panel-2 hover:text-fg',
            )}
            title={t.title}
          >
            {active === t.key && <span className="absolute inset-x-0 top-0 h-0.5 bg-accent" />}
            {icon(t)}
            <span className={clsx('truncate', t.kind === 'scratch' && 'italic')}>{t.title}</span>
            <button
              onClick={(e) => {
                e.stopPropagation();
                close(t);
              }}
              className="relative flex size-5 shrink-0 items-center justify-center rounded text-faint hover:bg-panel-3 hover:text-fg cursor-pointer"
              aria-label={`Close ${t.title}`}
            >
              {isDirty(t) ? (
                <>
                  <span className="size-2 rounded-full bg-accent group-hover:hidden" />
                  <X className="hidden size-3.5 group-hover:block" />
                </>
              ) : (
                <X className="size-3.5 opacity-0 group-hover:opacity-100" />
              )}
            </button>
          </div>
        ))}
        <button onClick={() => newScratch()} className="flex w-9 shrink-0 items-center justify-center text-muted hover:text-fg cursor-pointer" title="New request" aria-label="New request">
          <Plus className="size-4" />
        </button>
      </div>
      {tabs.length > 0 && (
        <div className="flex shrink-0 items-center border-l border-line px-1">
          <Menu
            align="right"
            width={220}
            items={barMenu}
            trigger={(open) => (
              <button
                type="button"
                onClick={open}
                className="flex h-7 items-center gap-1 rounded-md px-1.5 text-xs text-muted hover:bg-panel-3 hover:text-fg cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
                aria-label="Tab actions"
                title="Close tabs…"
              >
                <span className="tabular-nums">{tabs.length}</span>
                <ChevronDown className="size-3.5" />
              </button>
            )}
          />
        </div>
      )}
      {ctx && <ContextMenu x={ctx.x} y={ctx.y} items={tabMenu(ctx.tab)} onClose={() => setCtx(null)} />}
      <div className="flex shrink-0 items-center gap-2 border-l border-line px-3">
        <AgentIndicator />
        <Globe2 className="size-3.5 text-faint" />
        {envSelect('h-7 max-w-44 cursor-pointer rounded-md bg-panel-2 px-2 text-xs text-fg border border-line focus:outline-none focus:ring-accent/40')}
      </div>
    </div>
  );
}
