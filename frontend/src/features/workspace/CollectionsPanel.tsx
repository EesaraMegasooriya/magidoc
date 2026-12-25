import clsx from 'clsx';
import { BookOpen, Box, ChevronRight, Copy, Download, FileChartColumn, FilePlus2, FileText, Folder as FolderIcon, FolderOpen, FolderPlus, FolderTree, GitMerge, Group, ListFilter, MoreHorizontal, Pencil, Play, Plus, Search, Share2, Trash2, Upload, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import {
  exportCollection,
  useCollection,
  useCollections,
  useCreateCollection,
  useCreateFolder,
  useCreatePage,
  useCreateRequest,
  useDeletePage,
  useSavePage,
  useDeleteCollection,
  useDeleteFolder,
  useDeleteRequest,
  useDuplicateCollection,
  useDuplicateRequest,
  useMoveFolder,
  useMoveRequest,
  useSaveRequest,
  useUpdateCollection,
  useUpdateFolder,
} from '../../api/hooks';
import { MethodText } from '../../components/MethodBadge';
import { Button, EmptyState, IconButton, Menu, Spinner, type MenuItem } from '../../components/ui';
import { errorMessage } from '../../lib/api';
import { buildTree, descendantFolderIds, pagesInFolder, type TreeNode } from '../../lib/tree';
import { downloadText, slug } from '../../lib/utils';
import { downloadCollection, downloadPart, type ExportFormat } from '../../lib/exportSubset';
import { confirm, prompt } from '../../store/confirm';
import { useWorkspaceStore, useWsState } from '../../store/workspace';
import type { CollectionDetail, CollectionPage, CollectionSummary } from '../../types';
import toast from 'react-hot-toast';
import { activatable } from '../../lib/a11y';
import { useWs } from './context';
import { ImportModal } from './ImportModal';
import { useOrganize } from './OrganizeFolders';
import { SelectionBar, SelectionContext, useGroupSame, useSelection, useSidebarSelection } from './SidebarSelection';
import { folderKey, pageKey, reqKey } from '../../lib/selection';
import { describeCounts, reportUrl, StatusIcon, StatusPicker, useStatusMenuItems } from './IntegrationStatus';
import { countByFolder, INTEGRATION_STATUSES, STATUS_FILTER_LABEL, matchesStatus, statusOf, type StatusCounts, type StatusFilter } from '../../lib/integration';

const DND_TYPE = 'application/x-magidoc-item';
interface DragItem {
  kind: 'request' | 'folder';
  id: string;
  collectionId: string;
}

export function CollectionsPanel() {
  const { wsId, canEdit } = useWs();
  const { data: collections, isLoading } = useCollections(wsId);
  const create = useCreateCollection(wsId);
  const openTab = useWorkspaceStore((s) => s.openTab);
  const [filter, setFilter] = useState('');
  const [status, setStatus] = useState<StatusFilter>('ALL');
  const selection = useSidebarSelection(canEdit);
  const [importOpen, setImportOpen] = useState(false);

  const newCollection = async () => {
    const name = await prompt({ title: 'New collection', label: 'Collection name', placeholder: 'e.g. Users API', confirmText: 'Create' });
    if (name) create.mutate({ name }, { onSuccess: (c) => openTab(wsId, { kind: 'collection', id: c.id, title: c.name }) });
  };

  return (
    <SelectionContext.Provider value={selection}>
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-between px-3 pb-2 pt-3">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-faint">Collections</h2>
        {canEdit && (
          <div className="flex items-center">
            <IconButton label="Import" onClick={() => setImportOpen(true)}>
              <Upload className="size-3.5" />
            </IconButton>
            <IconButton label="New collection" onClick={newCollection}>
              <Plus className="size-4" />
            </IconButton>
          </div>
        )}
      </div>
      <div className="px-3 pb-2">
        <div className="flex items-center gap-1">
          <div className="relative min-w-0 flex-1">
            <Search className="absolute left-2.5 top-2 size-3.5 text-faint" />
            <input
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              placeholder="Filter requests"
              aria-label="Filter requests"
              className="h-7 w-full rounded-md bg-panel-2 pl-8 pr-2 text-xs border border-line placeholder:text-faint focus:outline-none focus:ring-accent/40"
            />
          </div>
          <Menu
            align="right"
            width={190}
            items={(['ALL', ...INTEGRATION_STATUSES, 'UNMARKED'] as StatusFilter[]).map((s) => ({
              label: STATUS_FILTER_LABEL[s],
              icon: s === 'ALL' || s === 'UNMARKED' ? <ListFilter /> : <StatusIcon status={s} />,
              checked: status === s,
              onClick: () => setStatus(s),
            }))}
            trigger={(open) => (
              <button
                type="button"
                onClick={open}
                aria-label={`Filter by integration status: ${STATUS_FILTER_LABEL[status]}`}
                aria-haspopup="menu"
                title="Filter by integration status"
                className={clsx(
                  'flex size-7 shrink-0 items-center justify-center rounded-md border transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50',
                  status === 'ALL' ? 'border-line bg-panel-2 text-faint hover:text-fg' : 'border-accent/40 bg-accent-soft text-accent-fg',
                )}
              >
                <ListFilter className="size-3.5" />
              </button>
            )}
          />
        </div>
        {status !== 'ALL' && (
          <div className="mt-1.5 flex items-center gap-1.5 text-[11px] text-muted">
            {status !== 'UNMARKED' && <StatusIcon status={status} className="size-3" />}
            <span className="truncate">Showing: {STATUS_FILTER_LABEL[status]}</span>
            <button type="button" onClick={() => setStatus('ALL')} className="ml-auto flex items-center gap-0.5 rounded px-1 text-faint hover:text-fg cursor-pointer" aria-label="Clear status filter">
              <X className="size-3" /> Clear
            </button>
          </div>
        )}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-1.5 pb-4">
        {isLoading ? (
          <div className="flex justify-center py-8"><Spinner /></div>
        ) : !collections?.length ? (
          <EmptyState
            icon={<Box className="size-5" />}
            title="No collections"
            description="Group related requests and document them together."
            action={canEdit && (
              <div className="flex flex-col gap-2">
                <Button size="sm" variant="primary" onClick={newCollection}>New collection</Button>
                <Button size="sm" variant="ghost" onClick={() => setImportOpen(true)}>Import Postman / OpenAPI</Button>
              </div>
            )}
          />
        ) : (
          collections.map((c) => <CollectionNode key={c.id} summary={c} filter={filter.trim().toLowerCase()} status={status} />)
        )}
      </div>
      {canEdit && selection.keys.size === 0 && !!collections?.length && (
        <p className="border-t border-line px-3 py-1.5 text-[11px] text-faint max-md:hidden">
          Tip: <kbd className="font-sans font-semibold">Shift</kbd>-click to select a range, <kbd className="font-sans font-semibold">{isMac ? '⌘' : 'Ctrl'}</kbd>-click to pick items, then move or delete them together.
        </p>
      )}
      <SelectionBar />
      {importOpen && <ImportModal onClose={() => setImportOpen(false)} />}
    </div>
    </SelectionContext.Provider>
  );
}

const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);

/** Shift-clicks would otherwise highlight text across the sidebar. */
const noTextSelect = (e: React.MouseEvent) => {
  if (e.shiftKey) e.preventDefault();
};

const exportMenu = (run: (format: ExportFormat) => void, what: string): MenuItem[] => [
  { label: `Export ${what} (MagiDoc JSON)`, icon: <Download />, onClick: () => run('magidoc') },
  { label: `Export ${what} (Postman v2.1)`, icon: <Download />, onClick: () => run('postman') },
  { label: `Export ${what} (OpenAPI 3)`, icon: <Download />, onClick: () => run('openapi') },
];

function CollectionNode({ summary, filter, status }: { summary: CollectionSummary; filter: string; status: StatusFilter }) {
  const { wsId, canEdit } = useWs();
  const [open, setOpen] = useState(false);
  const filtering = !!filter || status !== 'ALL';
  const expanded = open || filtering;
  const { data: detail, isLoading } = useCollection(expanded ? summary.id : undefined);
  const openTab = useWorkspaceStore((s) => s.openTab);
  const closeTabsWhere = useWorkspaceStore((s) => s.closeTabsWhere);
  const del = useDeleteCollection(wsId);
  const dup = useDuplicateCollection(wsId);
  const update = useUpdateCollection(wsId);
  const createFolder = useCreateFolder(wsId);
  const createRequest = useCreateRequest(wsId);
  const createPage = useCreatePage(wsId);
  const { drop, dragOver, isOver, onDragLeave } = useDropTarget(summary.id, null, detail);
  const [mergeOpen, setMergeOpen] = useState(false);
  const organize = useOrganize(detail);
  const groupSame = useGroupSame(summary.id, summary.name);

  const addRequest = async (folderId: string | null) => {
    const name = await prompt({ title: 'New request', label: 'Request name', placeholder: 'e.g. List users', confirmText: 'Create' });
    if (!name) return;
    setOpen(true);
    createRequest.mutate(
      { collectionId: summary.id, folderId, draft: { name, method: 'GET', url: '' } },
      { onSuccess: (r) => openTab(wsId, { kind: 'request', id: r.id, collectionId: r.collectionId, title: r.name }) },
    );
  };
  const addFolder = async (parentId: string | null) => {
    const name = await prompt({ title: 'New folder', label: 'Folder name', confirmText: 'Create' });
    if (!name) return;
    setOpen(true);
    createFolder.mutate({ collectionId: summary.id, name, parentId });
  };
  const addPage = async (folderId: string | null) => {
    const name = await prompt({ title: 'New document', label: 'Document name', placeholder: 'e.g. Registration flow', confirmText: 'Create' });
    if (!name) return;
    setOpen(true);
    createPage.mutate(
      { collectionId: summary.id, folderId, name },
      { onSuccess: (pg) => openTab(wsId, { kind: 'page', id: pg.id, collectionId: pg.collectionId, title: pg.name }) },
    );
  };
  const doExport = async (format: ExportFormat) => {
    try {
      downloadCollection(await exportCollection(summary.id), slug(summary.name), format);
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  const items: (MenuItem | 'divider')[] = [
    { label: 'Overview', icon: <Box />, onClick: () => openTab(wsId, { kind: 'collection', id: summary.id, title: summary.name }) },
    { label: 'View docs', icon: <BookOpen />, onClick: () => openTab(wsId, { kind: 'docs', id: summary.id, title: `Docs · ${summary.name}` }) },
    { label: 'Run collection', icon: <Play />, onClick: () => openTab(wsId, { kind: 'runner', id: summary.id, collectionId: summary.id, title: `Run · ${summary.name}` }) },
    { label: 'Integration report', icon: <FileChartColumn />, onClick: () => window.open(reportUrl(wsId, summary.id), '_blank', 'noopener') },
    ...(canEdit
      ? ([
          'divider',
          { label: 'Add request', icon: <FilePlus2 />, onClick: () => addRequest(null) },
          { label: 'Add folder', icon: <FolderPlus />, onClick: () => addFolder(null) },
          { label: 'Add document', icon: <FileText />, onClick: () => addPage(null) },
          {
            label: 'Rename',
            icon: <Pencil />,
            onClick: async () => {
              const name = await prompt({ title: 'Rename collection', initial: summary.name });
              if (name) update.mutate({ id: summary.id, name });
            },
          },
          { label: 'Duplicate', icon: <Copy />, onClick: () => dup.mutate(summary.id) },
          { label: 'Merge JSON into…', icon: <GitMerge />, onClick: () => setMergeOpen(true) },
          { label: 'Organize into folders', icon: <FolderTree />, onClick: () => void organize.run(), disabled: !detail },
          { label: 'Group same-name requests', icon: <Group />, onClick: () => void groupSame.run() },
          { label: 'Share & publish', icon: <Share2 />, onClick: () => openTab(wsId, { kind: 'collection', id: summary.id, title: summary.name }) },
        ] as (MenuItem | 'divider')[])
      : []),
    'divider',
    { label: 'Export collection (MagiDoc JSON)', icon: <Download />, onClick: () => doExport('magidoc') },
    { label: 'Export collection (Postman v2.1)', icon: <Download />, onClick: () => doExport('postman') },
    { label: 'Export collection (OpenAPI 3)', icon: <Download />, onClick: () => doExport('openapi') },
    ...(canEdit
      ? ([
          'divider',
          {
            label: 'Delete',
            icon: <Trash2 />,
            danger: true,
            onClick: async () => {
              if (await confirm({ title: `Delete “${summary.name}”?`, message: `All ${summary.requestCount} requests, folders and share links will be removed.`, confirmText: 'Delete', danger: true }))
                del.mutate(summary.id, { onSuccess: () => closeTabsWhere(wsId, (t) => t.id === summary.id || t.collectionId === summary.id) });
            },
          },
        ] as (MenuItem | 'divider')[])
      : []),
  ];

  const tree = useMemo(() => (detail ? buildTree(detail.folders, detail.requests) : []), [detail]);
  // Folder progress only appears once the team has started marking statuses in this collection.
  const folderCounts = useMemo(() => (detail?.requests.some((r) => statusOf(r)) ? countByFolder(tree) : null), [detail, tree]);

  return (
    <div data-collection-tree={summary.id}>
      <div
        onDragOver={dragOver}
        onDragLeave={onDragLeave}
        onDrop={drop}
        className={clsx('group flex h-8 cursor-pointer items-center gap-1 rounded-md pl-1 pr-1 text-sm hover:bg-panel-3', isOver && 'bg-accent-soft outline-1 outline-dashed outline-accent')}
        onClick={() => setOpen(!open)}
        {...activatable(() => setOpen(!open), summary.name)}
      >
        <ChevronRight className={clsx('size-3.5 shrink-0 text-faint transition', expanded && 'rotate-90')} />
        <Box className="size-3.5 shrink-0 text-accent-fg" />
        <span className="flex-1 truncate font-medium">{summary.name}</span>
        <span className="text-[10px] text-faint group-hover:hidden">{summary.requestCount}</span>
        <Menu
          align="right"
          width={240}
          items={items}
          trigger={(openMenu) => (
            <button onClick={openMenu} className="rounded p-0.5 text-muted opacity-0 pointer-coarse:opacity-100 transition-opacity hover:text-fg group-hover:opacity-100 focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50 cursor-pointer" aria-label="Collection actions">
              <MoreHorizontal className="size-4" />
            </button>
          )}
        />
      </div>
      {expanded && (
        <div className="ml-3 border-l border-line pl-1">
          {isLoading && <div className="py-2 pl-4"><Spinner className="size-4" /></div>}
          {canEdit && organize.names.length > 0 && (
            <button
              type="button"
              onClick={() => void organize.run()}
              disabled={organize.pending}
              className="my-1 ml-1 flex w-[calc(100%-0.5rem)] items-center gap-2 rounded-md border border-info/25 bg-info-soft px-2 py-1.5 text-left text-xs text-info hover:border-info/50 cursor-pointer disabled:opacity-60"
            >
              <FolderTree className="size-3.5 shrink-0" />
              <span className="flex-1">{organize.names.length} items look like “Folder/Name”. Organize into folders</span>
            </button>
          )}
          {detail && <TreeNodes nodes={tree} folderId={null} detail={detail} filter={filter} status={status} counts={folderCounts} depth={0} onAddRequest={addRequest} onAddFolder={addFolder} onAddPage={addPage} />}
          {detail && filtering && (tree.length > 0 || detail.pages.length > 0) && !tree.some((n) => matchesFilter(n, filter, status, detail.pages)) && !pagesInFolder(detail.pages, null).some((pg) => pageMatches(pg, filter, status)) && (
            <p className="py-1.5 pl-5 text-xs text-faint">No matching requests</p>
          )}
          {detail && tree.length === 0 && detail.pages.length === 0 && (
            <p className="py-1.5 pl-5 text-xs text-faint">
              Empty —{' '}
              {canEdit ? (
                <button className="text-accent-fg hover:underline cursor-pointer" onClick={() => addRequest(null)}>add a request</button>
              ) : (
                'no requests yet'
              )}
            </p>
          )}
        </div>
      )}
      {mergeOpen && <ImportModal initialCollectionId={summary.id} onClose={() => setMergeOpen(false)} />}
    </div>
  );
}

/** Text matches a request's name/URL or a folder's name; a status filter only ever matches requests. */
/** Documents have no integration status, so they only show while no status filter is active. */
function pageMatches(p: CollectionPage, filter: string, status: StatusFilter): boolean {
  return status === 'ALL' && (!filter || p.name.toLowerCase().includes(filter));
}

/** Text matches a request's name/URL, a document's name or a folder's name; a status filter only matches requests. */
function matchesFilter(node: TreeNode, filter: string, status: StatusFilter, pages: CollectionPage[] = []): boolean {
  if (!filter && status === 'ALL') return true;
  if (node.type === 'request') {
    const r = node.request;
    return matchesStatus(r, status) && (!filter || r.name.toLowerCase().includes(filter) || r.url.toLowerCase().includes(filter));
  }
  if (status === 'ALL' && node.folder.name.toLowerCase().includes(filter)) return true;
  if (pages.some((p) => p.folderId === node.folder.id && pageMatches(p, filter, status))) return true;
  return node.children.some((c) => matchesFilter(c, filter, status, pages));
}

function TreeNodes(props: {
  nodes: TreeNode[];
  /** The folder these nodes are in (null = top of the collection); its documents are listed here too. */
  folderId: string | null;
  detail: CollectionDetail;
  filter: string;
  status: StatusFilter;
  counts: Map<string, StatusCounts> | null;
  depth: number;
  onAddRequest: (f: string | null) => void;
  onAddFolder: (f: string | null) => void;
  onAddPage: (f: string | null) => void;
}) {
  const visible = (n: TreeNode) => matchesFilter(n, props.filter, props.status, props.detail.pages);
  // Folders first, then documents, then requests.
  return (
    <>
      {/* Non-matching items are hidden, not removed, so folders keep their open/closed state when a filter is cleared. */}
      {props.nodes.map((n) =>
        n.type === 'folder' ? (
          <div key={n.folder.id} hidden={!visible(n)}>
            <FolderNode node={n} {...props} />
          </div>
        ) : null,
      )}
      {pagesInFolder(props.detail.pages, props.folderId).map((pg) => (
        <div key={pg.id} hidden={!pageMatches(pg, props.filter, props.status)}>
          <PageNode page={pg} detail={props.detail} />
        </div>
      ))}
      {props.nodes.map((n) =>
        n.type === 'request' ? (
          <div key={n.request.id} hidden={!visible(n)}>
            <RequestNode node={n} detail={props.detail} />
          </div>
        ) : null,
      )}
    </>
  );
}

function FolderNode({ node, ...props }: { node: Extract<TreeNode, { type: 'folder' }> } & Parameters<typeof TreeNodes>[0]) {
  const { wsId, canEdit } = useWs();
  const [open, setOpen] = useState(false);
  const expanded = open || !!props.filter || props.status !== 'ALL';
  const del = useDeleteFolder(wsId);
  const selection = useSelection();
  const selKey = folderKey(node.folder.id);
  const selected = selection.isSelected(selKey);
  const update = useUpdateFolder(wsId);
  const move = useMoveFolder(wsId);
  const openTab = useWorkspaceStore((s) => s.openTab);
  const f = node.folder;
  const { drop, dragOver, isOver, onDragLeave } = useDropTarget(f.collectionId, f.id, props.detail);

  const invalidTargets = descendantFolderIds(props.detail.folders, f.id);
  const moveTargets = props.detail.folders.filter((x) => !invalidTargets.has(x.id) && x.id !== f.parentId);

  const exports = exportMenu((format) => downloadPart(props.detail, { folderIds: [f.id] }, f.name, format), 'folder');
  const runFolder: MenuItem = { label: 'Run folder', icon: <Play />, onClick: () => openTab(wsId, { kind: 'runner', id: f.id, collectionId: f.collectionId, title: `Run · ${f.name}` }) };
  const items: (MenuItem | 'divider')[] = canEdit
    ? [
        runFolder,
        'divider',
        { label: 'Add request', icon: <FilePlus2 />, onClick: () => { setOpen(true); props.onAddRequest(f.id); } },
        { label: 'Add folder', icon: <FolderPlus />, onClick: () => { setOpen(true); props.onAddFolder(f.id); } },
        { label: 'Add document', icon: <FileText />, onClick: () => { setOpen(true); props.onAddPage(f.id); } },
        {
          label: 'Rename',
          icon: <Pencil />,
          onClick: async () => {
            const name = await prompt({ title: 'Rename folder', initial: f.name });
            if (name) update.mutate({ id: f.id, collectionId: f.collectionId, name });
          },
        },
        ...(f.parentId ? [{ label: 'Move to root', icon: <FolderOpen />, onClick: () => move.mutate({ id: f.id, collectionId: f.collectionId, parentId: null }) }] : []),
        ...moveTargets.slice(0, 6).map((t) => ({ label: `Move to ${t.name}`, icon: <FolderIcon />, onClick: () => move.mutate({ id: f.id, collectionId: f.collectionId, parentId: t.id }) })),
        'divider',
        {
          label: 'Delete',
          icon: <Trash2 />,
          danger: true,
          onClick: async () => {
            if (await confirm({ title: `Delete folder “${f.name}”?`, message: 'All requests and sub-folders inside will be deleted.', confirmText: 'Delete', danger: true }))
              del.mutate({ id: f.id, collectionId: f.collectionId });
          },
        },
        'divider',
        ...exports,
      ]
    : [runFolder, 'divider', ...exports];

  return (
    <div>
      <div
        draggable={canEdit}
        onDragStart={(e) => startDrag(e, { kind: 'folder', id: f.id, collectionId: f.collectionId })}
        onDragOver={dragOver}
        onDragLeave={onDragLeave}
        onDrop={drop}
        data-select-key={selKey}
        data-selected={selected || undefined}
        onMouseDown={noTextSelect}
        onClick={(e) => {
          if (!selection.handleClick(e, f.collectionId, selKey)) setOpen(!open);
        }}
        {...activatable(() => setOpen(!open), `Folder ${f.name}`)}
        className={clsx(
          'group flex h-7 cursor-pointer items-center gap-1 rounded-md pl-1 pr-1 text-[13px] hover:bg-panel-3 hover:text-fg',
          selected ? 'bg-accent/15 text-fg ring-1 ring-inset ring-accent/40' : 'text-muted',
          isOver && 'bg-accent-soft outline-1 outline-dashed outline-accent',
        )}
      >
        <ChevronRight className={clsx('size-3 shrink-0 text-faint transition', expanded && 'rotate-90')} />
        {expanded ? <FolderOpen className="size-3.5 shrink-0 text-warning" /> : <FolderIcon className="size-3.5 shrink-0 text-warning" />}
        <span className="flex-1 truncate" title={f.name}>{f.name}</span>
        {props.counts && <FolderProgress counts={props.counts.get(f.id)} />}
        <Menu
          align="right"
          width={240}
          items={items}
          trigger={(openMenu) => (
            <button onClick={openMenu} className="rounded p-0.5 text-muted opacity-0 pointer-coarse:opacity-100 transition-opacity hover:text-fg group-hover:opacity-100 focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50 cursor-pointer" aria-label="Folder actions">
              <MoreHorizontal className="size-3.5" />
            </button>
          )}
        />
      </div>
      {expanded && (
        <div className="ml-3 border-l border-line pl-1">
          <TreeNodes {...props} nodes={node.children} folderId={f.id} depth={props.depth + 1} />
          {node.children.length === 0 && pagesInFolder(props.detail.pages, f.id).length === 0 && <p className="py-1 pl-5 text-xs text-faint">Empty folder</p>}
        </div>
      )}
    </div>
  );
}

/** Compact "integrated / total" for a folder row, with the full breakdown in the tooltip. */
function FolderProgress({ counts }: { counts: StatusCounts | undefined }) {
  if (!counts || counts.total === 0) return null;
  const done = counts.INTEGRATED === counts.total;
  return (
    <span
      className={clsx('shrink-0 rounded px-1 text-[10px] tabular-nums', done ? 'bg-success-soft font-semibold text-success' : 'text-faint')}
      title={describeCounts(counts)}
      data-folder-progress
    >
      {counts.INTEGRATED}/{counts.total}
    </span>
  );
}

function RequestNode({ node, detail }: { node: Extract<TreeNode, { type: 'request' }>; detail: CollectionDetail }) {
  const { wsId, canEdit } = useWs();
  const r = node.request;
  const selection = useSelection();
  const selKey = reqKey(r.id);
  const selected = selection.isSelected(selKey);
  const { tabs, active } = useWsState(wsId);
  const openTab = useWorkspaceStore((s) => s.openTab);
  const closeTabsWhere = useWorkspaceStore((s) => s.closeTabsWhere);
  const renameTab = useWorkspaceStore((s) => s.renameTab);
  const draftMethod = useWorkspaceStore((s) => s.drafts[r.id]?.method);
  const del = useDeleteRequest(wsId);
  const dup = useDuplicateRequest(wsId);
  const move = useMoveRequest(wsId);
  const save = useSaveRequest(wsId);
  const isActive = active === `request:${r.id}`;
  const isOpen = tabs.some((t) => t.id === r.id);
  const open = () => openTab(wsId, { kind: 'request', id: r.id, collectionId: r.collectionId, title: r.name });
  const statusItems = useStatusMenuItems(r);

  const items: (MenuItem | 'divider')[] = [
    { label: 'Open', icon: <FilePlus2 />, onClick: open },
    ...exportMenu((format) => downloadPart(detail, { requestIds: [r.id] }, r.name, format), 'request'),
    ...(canEdit
      ? ([
          'divider',
          ...statusItems.flatMap((i) => (i === 'divider' ? [] : [{ ...i, label: i.checked === undefined ? i.label : `Status: ${i.label}` }])),
          'divider',
          {
            label: 'Rename',
            icon: <Pencil />,
            onClick: async () => {
              const name = await prompt({ title: 'Rename request', initial: r.name });
              if (name) save.mutate({ id: r.id, draft: { name } }, { onSuccess: () => renameTab(wsId, `request:${r.id}`, name) });
            },
          },
          { label: 'Duplicate', icon: <Copy />, onClick: () => dup.mutate({ id: r.id, collectionId: r.collectionId }) },
          ...(r.folderId ? [{ label: 'Move to root', icon: <FolderOpen />, onClick: () => move.mutate({ id: r.id, collectionId: r.collectionId, folderId: null }) }] : []),
          ...detail.folders
            .filter((f) => f.id !== r.folderId)
            .slice(0, 6)
            .map((f) => ({ label: `Move to ${f.name}`, icon: <FolderIcon />, onClick: () => move.mutate({ id: r.id, collectionId: r.collectionId, folderId: f.id }) })),
          'divider',
          {
            label: 'Delete',
            icon: <Trash2 />,
            danger: true,
            onClick: async () => {
              if (await confirm({ title: `Delete “${r.name}”?`, confirmText: 'Delete', danger: true }))
                del.mutate({ id: r.id, collectionId: r.collectionId }, { onSuccess: () => closeTabsWhere(wsId, (t) => t.id === r.id) });
            },
          },
        ] as (MenuItem | 'divider')[])
      : []),
  ];

  return (
    <div
      draggable={canEdit}
      onDragStart={(e) => startDrag(e, { kind: 'request', id: r.id, collectionId: r.collectionId })}
      data-select-key={selKey}
      data-selected={selected || undefined}
      onMouseDown={noTextSelect}
      onClick={(e) => {
        if (!selection.handleClick(e, r.collectionId, selKey)) open();
      }}
      {...activatable(open, `${r.method} ${r.name}`)}
      className={clsx(
        'group flex h-7 cursor-pointer items-center gap-2 rounded-md pl-5 pr-1 text-[13px] transition',
        selected
          ? 'bg-accent/15 text-fg ring-1 ring-inset ring-accent/40'
          : isActive
            ? 'bg-accent-soft text-fg'
            : isOpen
              ? 'text-fg hover:bg-panel-3'
              : 'text-muted hover:bg-panel-3 hover:text-fg',
      )}
    >
      <MethodText method={draftMethod ?? r.method} className="w-8 shrink-0" />
      <span className="flex-1 truncate" title={r.name}>{r.name}</span>
      <StatusPicker request={r} canEdit={canEdit} variant="icon" />
      <Menu
        align="right"
        width={240}
        items={items}
        trigger={(openMenu) => (
          <button onClick={openMenu} className="rounded p-0.5 text-muted opacity-0 pointer-coarse:opacity-100 transition-opacity hover:text-fg group-hover:opacity-100 focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50 cursor-pointer" aria-label="Request actions">
            <MoreHorizontal className="size-3.5" />
          </button>
        )}
      />
    </div>
  );
}

/** A document row: opens in its own tab; selectable with Shift / Cmd-Ctrl like requests. */
function PageNode({ page, detail }: { page: CollectionPage; detail: CollectionDetail }) {
  const { wsId, canEdit } = useWs();
  const selection = useSelection();
  const selKey = pageKey(page.id);
  const selected = selection.isSelected(selKey);
  const { active } = useWsState(wsId);
  const openTab = useWorkspaceStore((s) => s.openTab);
  const closeTabsWhere = useWorkspaceStore((s) => s.closeTabsWhere);
  const renameTab = useWorkspaceStore((s) => s.renameTab);
  const save = useSavePage(wsId);
  const del = useDeletePage(wsId);
  const isActive = active === `page:${page.id}`;
  const open = () => openTab(wsId, { kind: 'page', id: page.id, collectionId: page.collectionId, title: page.name });

  const items: (MenuItem | 'divider')[] = [
    { label: 'Open', icon: <FileText />, onClick: open },
    { label: 'Download as Markdown (.md)', icon: <Download />, onClick: () => downloadText(`${slug(page.name) || 'document'}.md`, page.content, 'text/markdown;charset=utf-8') },
    ...exportMenu((format) => downloadPart(detail, { pageIds: [page.id] }, page.name, format), 'document').slice(0, 1),
    ...(canEdit
      ? ([
          'divider',
          {
            label: 'Rename',
            icon: <Pencil />,
            onClick: async () => {
              const name = await prompt({ title: 'Rename document', initial: page.name });
              if (!name || name === page.name) return;
              save.mutate(
                { id: page.id, collectionId: page.collectionId, name, version: page.version },
                {
                  onSuccess: (saved) => renameTab(wsId, `page:${page.id}`, saved.name),
                  onError: () => toast.error('A teammate just changed this document. Try renaming again.'),
                },
              );
            },
          },
          {
            label: 'Delete',
            icon: <Trash2 />,
            danger: true,
            onClick: async () => {
              if (await confirm({ title: `Delete “${page.name}”?`, message: 'It will be removed for everyone in this workspace.', confirmText: 'Delete', danger: true }))
                del.mutate({ id: page.id, collectionId: page.collectionId }, { onSuccess: () => closeTabsWhere(wsId, (t) => t.id === page.id) });
            },
          },
        ] as (MenuItem | 'divider')[])
      : []),
  ];

  return (
    <div
      data-select-key={selKey}
      data-selected={selected || undefined}
      onMouseDown={noTextSelect}
      onClick={(e) => {
        if (!selection.handleClick(e, page.collectionId, selKey)) open();
      }}
      {...activatable(open, `Document ${page.name}`)}
      className={clsx(
        'group flex h-7 cursor-pointer items-center gap-2 rounded-md pl-5 pr-1 text-[13px] transition',
        selected ? 'bg-accent/15 text-fg ring-1 ring-inset ring-accent/40' : isActive ? 'bg-accent-soft text-fg' : 'text-muted hover:bg-panel-3 hover:text-fg',
      )}
    >
      <span className="flex w-8 shrink-0" aria-hidden="true"><FileText className="size-3.5 text-info" /></span>
      <span className="flex-1 truncate" title={page.name}>{page.name}</span>
      <Menu
        align="right"
        width={240}
        items={items}
        trigger={(openMenu) => (
          <button onClick={openMenu} className="rounded p-0.5 text-muted opacity-0 pointer-coarse:opacity-100 transition-opacity hover:text-fg group-hover:opacity-100 focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50 cursor-pointer" aria-label="Document actions">
            <MoreHorizontal className="size-3.5" />
          </button>
        )}
      />
    </div>
  );
}

function startDrag(e: React.DragEvent, item: DragItem) {
  e.stopPropagation();
  e.dataTransfer.setData(DND_TYPE, JSON.stringify(item));
  e.dataTransfer.effectAllowed = 'move';
}

/** Drop target for a collection root (folderId = null) or a folder. Moves within the same collection. */
function useDropTarget(collectionId: string, folderId: string | null, detail: CollectionDetail | undefined) {
  const { wsId, canEdit } = useWs();
  const [isOver, setIsOver] = useState(false);
  const moveRequest = useMoveRequest(wsId);
  const moveFolder = useMoveFolder(wsId);

  const dragOver = (e: React.DragEvent) => {
    if (!canEdit || !e.dataTransfer.types.includes(DND_TYPE)) return;
    e.preventDefault();
    e.stopPropagation();
    setIsOver(true);
  };
  const onDragLeave = () => setIsOver(false);
  const drop = (e: React.DragEvent) => {
    setIsOver(false);
    const raw = e.dataTransfer.getData(DND_TYPE);
    if (!raw) return;
    e.preventDefault();
    e.stopPropagation();
    const item = JSON.parse(raw) as DragItem;
    if (item.collectionId !== collectionId) {
      toast.error('Items can only be moved within the same collection');
      return;
    }
    if (item.kind === 'request') {
      const current = detail?.requests.find((r) => r.id === item.id);
      if (current && current.folderId === folderId) return;
      moveRequest.mutate({ id: item.id, collectionId, folderId });
    } else {
      if (folderId && detail && descendantFolderIds(detail.folders, item.id).has(folderId)) return;
      const current = detail?.folders.find((f) => f.id === item.id);
      if (current && current.parentId === folderId) return;
      moveFolder.mutate({ id: item.id, collectionId, parentId: folderId });
    }
  };
  return { drop, dragOver, isOver, onDragLeave };
}
