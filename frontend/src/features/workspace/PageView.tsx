import axios from 'axios';
import { AlertTriangle, Copy, Download, Ellipsis, FileText, Maximize2, Minimize2, RefreshCw, Save, Trash2 } from 'lucide-react';
import toast from 'react-hot-toast';
import { useIsMobile } from '../../lib/useIsMobile';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useCollection, useDeletePage, useSavePage } from '../../api/hooks';
import { CopyButton } from '../../components/CodeView';
import { Markdown } from '../../components/Markdown';
import { Comments } from './Comments';
import { Button, EmptyState, FullPageSpinner, IconButton, Menu, Segmented } from '../../components/ui';
import { folderPath } from '../../lib/tree';
import { downloadText, slug, timeAgo } from '../../lib/utils';
import { confirm } from '../../store/confirm';
import { pageDraftChanged, pageDraftFrom, usePageStore, type PageDraft } from '../../store/pages';
import { useWorkspaceStore, type Tab } from '../../store/workspace';
import type { CollectionDetail, CollectionPage } from '../../types';
import { FormattingGuide, MarkdownToolbar, useMarkdownEditor, useTableEditor } from './MarkdownToolbar';
import { docStats } from '../../lib/mdEdit';
import clsx from 'clsx';
import { useWs } from './context';

/** A document tab: the page is read from its collection (so the sidebar and the tab always agree). */
export function PageView({ tab }: Readonly<{ tab: Tab }>) {
  const { data: detail, isLoading } = useCollection(tab.collectionId);
  if (isLoading) return <FullPageSpinner />;
  const page = detail?.pages.find((p) => p.id === tab.id);
  if (!detail || !page) return <EmptyState icon={<FileText />} title="Document not found" description="It may have been deleted or moved to another collection." />;
  return <PageEditor key={page.id} page={page} detail={detail} tabKey={tab.key} />;
}

function PageEditor({ page, detail, tabKey }: Readonly<{ page: CollectionPage; detail: CollectionDetail; tabKey: string }>) {
  const { wsId, canEdit } = useWs();
  const id = page.id;
  const stored = usePageStore((s) => s.drafts[id]);
  const setDraft = usePageStore((s) => s.setDraft);
  const clearDraft = usePageStore((s) => s.clearDraft);
  const draft: PageDraft = stored ?? pageDraftFrom(page);
  const dirty = !!stored && pageDraftChanged(stored, page);
  const save = useSavePage(wsId);
  const del = useDeletePage(wsId);
  const renameTab = useWorkspaceStore((s) => s.renameTab);
  const closeTab = useWorkspaceStore((s) => s.closeTab);
  const collectionQuery = useCollection(page.collectionId);
  const [mode, setMode] = useState<'write' | 'split' | 'preview'>(page.content ? 'preview' : 'write');
  const [focusMode, setFocusMode] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const editor = useMarkdownEditor(textareaRef);
  const table = useTableEditor(textareaRef);
  const mobile = useIsMobile();
  // Split view needs two columns; phones fall back to Write
  useEffect(() => {
    if (mobile && mode === 'split') setMode('write');
  }, [mobile, mode]);
  const editing = canEdit && mode !== 'preview';
  const [conflict, setConflict] = useState(false);

  // A teammate saved a newer version while this tab had local edits.
  const staleDraft = !!stored && stored.baseVersion < page.version;
  const edit = (patch: Partial<PageDraft>) => setDraft(id, { ...draft, ...patch });

  const persist = useCallback(
    (version: number) => {
      save.mutate(
        { id, collectionId: page.collectionId, name: draft.name.trim() || page.name, content: draft.content, version },
        {
          onSuccess: (saved) => {
            clearDraft(id);
            setConflict(false);
            renameTab(wsId, tabKey, saved.name);
          },
          onError: (e) => {
            if (axios.isAxiosError(e) && e.response?.status === 409) setConflict(true);
          },
        },
      );
    },
    [save, id, page.collectionId, page.name, draft, clearDraft, renameTab, wsId, tabKey],
  );

  const onSave = useCallback(() => {
    if (canEdit && dirty && !save.isPending) persist(draft.baseVersion);
  }, [canEdit, dirty, save.isPending, persist, draft.baseVersion]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        onSave();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onSave]);

  useEffect(() => {
    if (!focusMode) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !document.querySelector('[role="dialog"]')) setFocusMode(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [focusMode]);

  const loadLatest = async () => {
    clearDraft(id);
    setConflict(false);
    await collectionQuery.refetch();
  };
  const overwrite = async () => {
    const fresh = await collectionQuery.refetch();
    const latest = fresh.data?.pages.find((p) => p.id === id);
    if (latest) persist(latest.version);
  };

  const download = () => downloadText(`${slug(draft.name || page.name) || 'document'}.md`, draft.content, 'text/markdown;charset=utf-8');
  const remove = async () => {
    if (await confirm({ title: `Delete “${page.name}”?`, message: 'It will be removed for everyone in this workspace.', confirmText: 'Delete', danger: true }))
      del.mutate(
        { id, collectionId: page.collectionId },
        {
          onSuccess: () => {
            clearDraft(id);
            closeTab(wsId, tabKey);
          },
        },
      );
  };
  const copyAll = () =>
    navigator.clipboard.writeText(draft.content).then(
      () => toast.success('Copied'),
      () => toast.error('Could not copy'),
    );
  const stats = docStats(draft.content);
  const where = [detail.collection.name, folderPath(detail.folders, page.folderId)].filter(Boolean).join(' / ');

  return (
    <div className={clsx('flex min-h-0 flex-col bg-bg', focusMode ? 'fixed inset-0 z-50' : 'h-full')} data-doc-editor>
      {/* Header */}
      <div className="flex flex-wrap items-center gap-3 border-b border-line px-4 py-2.5 max-md:flex-nowrap max-md:gap-2 max-md:px-3">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-info-soft text-info max-md:hidden">
          <FileText className="size-4" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-[11px] text-faint">{where}</p>
          <input
            value={draft.name}
            readOnly={!canEdit}
            onChange={(e) => edit({ name: e.target.value })}
            className="w-full truncate bg-transparent text-[15px] font-semibold focus:outline-none"
            aria-label="Document name"
            maxLength={200}
          />
          <p className="text-xs text-muted max-md:truncate">
            Edited {timeAgo(page.updatedAt)}
            {page.updatedByName ? ` by ${page.updatedByName}` : ''}
            {dirty && <span className="font-medium text-warning"> · Unsaved changes</span>}
          </p>
        </div>
        {/* Phones: Save stays visible, the rest goes into a menu */}
        <div className="flex shrink-0 items-center gap-1 md:hidden">
          {canEdit && (
            <Button size="md" variant={dirty ? 'primary' : 'secondary'} icon={<Save />} disabled={!dirty} loading={save.isPending} onClick={onSave} aria-label="Save">
              Save
            </Button>
          )}
          <Menu
            align="right"
            items={[
              { label: 'Copy Markdown', icon: <Copy />, onClick: () => void copyAll() },
              { label: 'Download (.md)', icon: <Download />, onClick: download },
              ...(canEdit ? ['divider' as const, { label: 'Delete document', icon: <Trash2 />, danger: true, onClick: () => void remove() }] : []),
            ]}
            trigger={(open) => (
              <IconButton label="Document actions" onClick={open} className="size-9">
                <Ellipsis />
              </IconButton>
            )}
          />
        </div>
        <div className="flex items-center gap-1 max-md:hidden">
          <CopyButton text={draft.content} label="Copy" />
          <IconButton
            label="Download as Markdown (.md)"
            onClick={download}
          >
            <Download />
          </IconButton>
          {canEdit && (
            <IconButton
              label="Delete document"
              onClick={remove}
            >
              <Trash2 />
            </IconButton>
          )}
          {canEdit && (
            <Button size="sm" variant={dirty ? 'primary' : 'secondary'} icon={<Save />} disabled={!dirty} loading={save.isPending} onClick={onSave} title="Save (⌘/Ctrl+S)" className="ml-1">
              Save
            </Button>
          )}
        </div>
      </div>

      {/* Conflict / staleness banners */}
      {conflict && (
        <div role="alert" className="flex flex-wrap items-center gap-3 border-b border-warning/30 bg-warning-soft px-4 py-2.5 text-[13px] text-warning">
          <AlertTriangle className="size-4 shrink-0" />
          <span className="flex-1">A teammate saved this document while you were editing. Your changes are still here.</span>
          <Button size="sm" icon={<RefreshCw />} onClick={loadLatest}>Load latest (discard mine)</Button>
          <Button size="sm" variant="primary" onClick={overwrite} loading={save.isPending}>Overwrite with mine</Button>
        </div>
      )}
      {!conflict && staleDraft && (
        <div className="flex flex-wrap items-center gap-3 border-b border-line bg-info-soft px-4 py-2 text-[13px] text-info">
          <span className="flex-1">A newer version was saved by {page.updatedByName ?? 'a teammate'}.</span>
          <Button size="sm" icon={<RefreshCw />} onClick={loadLatest}>Load latest</Button>
        </div>
      )}

      {/* Mode + stats */}
      <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-2">
        {canEdit && (
          <Segmented
            variant="pill"
            value={mode}
            onChange={setMode}
            options={[
              { value: 'write', label: 'Write' },
              ...(mobile ? [] : [{ value: 'split' as const, label: 'Split' }]),
              { value: 'preview', label: 'Preview' },
            ]}
          />
        )}
        <span className="ml-auto text-[11px] tabular-nums text-faint" data-doc-stats>
          {stats.words.toLocaleString()} word{stats.words === 1 ? '' : 's'}
          <span className="max-md:hidden"> · {stats.minutes} min read · {stats.chars.toLocaleString()} characters</span>
        </span>
        <IconButton label={focusMode ? 'Exit focus mode (Esc)' : 'Focus mode'} size="sm" onClick={() => setFocusMode((v) => !v)}>
          {focusMode ? <Minimize2 /> : <Maximize2 />}
        </IconButton>
      </div>

      {/* Formatting */}
      {editing && (
        <div className="border-b border-line px-3 py-1.5 max-md:overflow-x-auto max-md:px-1.5 max-md:[scrollbar-width:none]">
          <MarkdownToolbar editor={editor} textareaRef={textareaRef} onOpenTable={table.open} onOpenGuide={() => setGuideOpen(true)} />
        </div>
      )}

      {/* Body */}
      <div className={clsx('min-h-0 flex-1', editing && mode === 'split' ? 'grid grid-cols-1 gap-4 overflow-hidden p-4 lg:grid-cols-2' : 'overflow-auto p-4 max-md:p-3')}>
        {editing ? (
          <>
            <textarea
              ref={textareaRef}
              value={draft.content}
              onChange={(e) => edit({ content: e.target.value })}
              onKeyDown={editor.onKeyDown}
              onPaste={editor.onPaste}
              spellCheck
              placeholder={'# Title\n\nWrite documentation for your team: guides, flows, decisions, error codes…\nUse the toolbar above for headings, lists, colours, callouts and tables.'}
              aria-label="Document text"
              className={clsx(
                'code-area w-full resize-none rounded-lg border border-line bg-bg p-3 font-mono text-[13px] leading-relaxed text-fg placeholder:text-faint focus:outline-none focus:ring-2 focus:ring-accent/30',
                'h-full min-h-64',
                focusMode && mode === 'write' && 'mx-auto block max-w-4xl',
              )}
            />
            {mode === 'split' && (
              <div className="min-h-0 overflow-auto rounded-xl border border-line bg-panel p-6" data-doc-preview>
                {draft.content.trim() ? <Markdown>{draft.content}</Markdown> : <p className="text-sm text-faint">The preview appears here as you write.</p>}
              </div>
            )}
          </>
        ) : (
          <>
            {draft.content.trim() ? (
              <div className="mx-auto max-w-3xl rounded-xl border border-line bg-panel p-6 max-md:rounded-none max-md:border-0 max-md:bg-transparent max-md:px-1 max-md:py-0" data-doc-preview>
                <Markdown>{draft.content}</Markdown>
              </div>
            ) : (
              <EmptyState compact icon={<FileText />} title="This document is empty" description={canEdit ? 'Switch to Write to add content.' : undefined} />
            )}
            {!focusMode && (
              <section className="mx-auto mt-6 max-w-3xl border-t border-line pt-5 max-md:px-1" aria-label="Comments">
                <h3 className="mb-3 text-sm font-semibold">Comments</h3>
                <Comments target="pages" id={page.id} />
              </section>
            )}
          </>
        )}
      </div>
      {table.modal}
      <FormattingGuide open={guideOpen} onClose={() => setGuideOpen(false)} />
    </div>
  );
}
