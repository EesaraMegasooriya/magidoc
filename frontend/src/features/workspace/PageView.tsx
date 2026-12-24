import axios from 'axios';
import { AlertTriangle, Download, FileText, RefreshCw, Save, Trash2 } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { useCollection, useDeletePage, useSavePage } from '../../api/hooks';
import { CopyButton } from '../../components/CodeView';
import { Markdown } from '../../components/Markdown';
import { Button, EmptyState, FullPageSpinner, IconButton, Segmented } from '../../components/ui';
import { folderPath } from '../../lib/tree';
import { downloadText, slug, timeAgo } from '../../lib/utils';
import { confirm } from '../../store/confirm';
import { pageDraftChanged, pageDraftFrom, usePageStore, type PageDraft } from '../../store/pages';
import { useWorkspaceStore, type Tab } from '../../store/workspace';
import type { CollectionDetail, CollectionPage } from '../../types';
import { CodeTextarea } from './BodyEditor';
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
  const [mode, setMode] = useState<'write' | 'preview'>(page.content ? 'preview' : 'write');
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

  const where = [detail.collection.name, folderPath(detail.folders, page.folderId)].filter(Boolean).join(' / ');

  return (
    <div className="flex h-full min-h-0 flex-col">
      {/* Header */}
      <div className="flex flex-wrap items-center gap-3 border-b border-line px-4 py-2.5">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-info-soft text-info">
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
          <p className="text-xs text-muted">
            Edited {timeAgo(page.updatedAt)}
            {page.updatedByName ? ` by ${page.updatedByName}` : ''}
            {dirty && <span className="font-medium text-warning"> · Unsaved changes</span>}
          </p>
        </div>
        <div className="flex items-center gap-1">
          <CopyButton text={draft.content} label="Copy" />
          <IconButton
            label="Download as Markdown (.md)"
            onClick={() => downloadText(`${slug(draft.name || page.name) || 'document'}.md`, draft.content, 'text/markdown;charset=utf-8')}
          >
            <Download />
          </IconButton>
          {canEdit && (
            <IconButton
              label="Delete document"
              onClick={async () => {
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
              }}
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

      {/* Toolbar */}
      <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-2">
        {canEdit && (
          <Segmented
            variant="pill"
            value={mode}
            onChange={setMode}
            options={[
              { value: 'write', label: 'Write' },
              { value: 'preview', label: 'Preview' },
            ]}
          />
        )}
        {canEdit && <span className="text-[11px] text-faint">Markdown supported: headings, lists, tables, code, links</span>}
        <span className="ml-auto text-[11px] tabular-nums text-faint">{draft.content.length.toLocaleString()} characters</span>
      </div>

      {/* Body */}
      <div className="min-h-0 flex-1 overflow-auto p-4">
        {canEdit && mode === 'write' ? (
          <CodeTextarea
            value={draft.content}
            onChange={(content) => edit({ content })}
            placeholder={'# Title\n\nWrite documentation for your team: guides, flows, decisions, error codes…'}
            className="h-full min-h-64 font-sans text-sm"
            aria-label="Document text"
          />
        ) : draft.content.trim() ? (
          <div className="mx-auto max-w-3xl rounded-xl border border-line bg-panel p-6">
            <Markdown>{draft.content}</Markdown>
          </div>
        ) : (
          <EmptyState compact icon={<FileText />} title="This document is empty" description={canEdit ? 'Switch to Write to add content.' : undefined} />
        )}
      </div>
    </div>
  );
}
