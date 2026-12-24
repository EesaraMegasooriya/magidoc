import { ChevronRight, FileChartColumn, Circle, CircleCheck, CircleDashed, CirclePlus, Folder as FolderIcon, X } from 'lucide-react';
import { Fragment, useMemo, useState, type ReactNode } from 'react';
import { useSetIntegrationStatus } from '../../api/hooks';
import { cn } from '../../lib/cn';
import { countByFolder, countStatuses, INTEGRATION_DESCRIPTION, INTEGRATION_LABEL, INTEGRATION_STATUSES, integratedPercent, statusOf, type StatusCounts } from '../../lib/integration';
import { buildTree, type TreeNode } from '../../lib/tree';
import type { ApiRequest, CollectionDetail, IntegrationStatus } from '../../types';
import { Menu, type MenuItem } from '../../components/ui';
import { useWs } from './context';

/** Colour + shape per status, so it reads even for colour-blind users (empty ring → dashed ring → check). */
export const STATUS_TEXT_CLASS: Record<IntegrationStatus, string> = {
  NOT_STARTED: 'text-danger',
  IN_PROGRESS: 'text-warning',
  INTEGRATED: 'text-success',
};

export const STATUS_PILL_CLASS: Record<IntegrationStatus, string> = {
  NOT_STARTED: 'border-danger/30 bg-danger-soft text-danger',
  IN_PROGRESS: 'border-warning/30 bg-warning-soft text-warning',
  INTEGRATED: 'border-success/30 bg-success-soft text-success',
};

export const STATUS_BAR_CLASS: Record<IntegrationStatus, string> = {
  NOT_STARTED: 'bg-danger',
  IN_PROGRESS: 'bg-warning',
  INTEGRATED: 'bg-success',
};

export function StatusIcon({ status, className }: { status: IntegrationStatus; className?: string }) {
  const cls = cn('size-3.5 shrink-0', STATUS_TEXT_CLASS[status], className);
  if (status === 'INTEGRATED') return <CircleCheck className={cls} aria-hidden="true" />;
  if (status === 'IN_PROGRESS') return <CircleDashed className={cls} aria-hidden="true" />;
  return <Circle className={cls} aria-hidden="true" />;
}

/** Read-only pill: icon + label. */
export function StatusPill({ status, className }: { status: IntegrationStatus; className?: string }) {
  return (
    <span className={cn('inline-flex h-6 items-center gap-1.5 rounded-full border px-2 text-xs font-medium', STATUS_PILL_CLASS[status], className)}>
      <StatusIcon status={status} className="size-3" />
      {INTEGRATION_LABEL[status]}
    </span>
  );
}

type StatusRequest = Pick<ApiRequest, 'id' | 'collectionId' | 'name' | 'integrationStatus'>;

/** "Set status" menu items, shared by the picker and the request's ⋯ menu. */
export function useStatusMenuItems(request: StatusRequest): (MenuItem | 'divider')[] {
  const set = useSetIntegrationStatus(useWs().wsId);
  const current = statusOf(request);
  const choose = (status: IntegrationStatus | null) => {
    if (status !== current) set.mutate({ id: request.id, collectionId: request.collectionId, status });
  };
  return [
    ...INTEGRATION_STATUSES.map((s) => ({
      label: INTEGRATION_LABEL[s],
      icon: <StatusIcon status={s} />,
      checked: current === s,
      onClick: () => choose(s),
    })),
    'divider',
    { label: 'Clear status', icon: <X />, disabled: current === null, onClick: () => choose(null) },
  ];
}

/**
 * Status control for a request. Editors get a button that opens the picker; viewers see the status only.
 * `variant="icon"` is the compact sidebar form; `variant="pill"` is the labelled form for headers.
 */
export function StatusPicker({
  request,
  canEdit,
  variant,
  className,
}: {
  request: StatusRequest;
  canEdit: boolean;
  variant: 'icon' | 'pill';
  className?: string;
}) {
  const items = useStatusMenuItems(request);
  const status = statusOf(request);
  const name = status ? INTEGRATION_LABEL[status] : 'Not marked';
  const tooltip = status ? `${name}: ${INTEGRATION_DESCRIPTION[status]}` : 'Integration status not marked';

  if (!canEdit) {
    if (!status) return variant === 'pill' ? <span className="text-xs text-faint">Not marked</span> : null;
    return variant === 'pill' ? (
      <span title={tooltip}><StatusPill status={status} /></span>
    ) : (
      <span title={tooltip} role="img" aria-label={`Integration status: ${name}`} className={cn('flex size-5 items-center justify-center', className)}>
        <StatusIcon status={status} />
      </span>
    );
  }

  let content: ReactNode;
  if (variant === 'pill') {
    content = status ? (
      <StatusPill status={status} className="cursor-pointer transition-[filter] hover:brightness-110" />
    ) : (
      <span className="inline-flex h-6 cursor-pointer items-center gap-1.5 rounded-full border border-dashed border-line-strong px-2 text-xs font-medium text-muted transition-colors hover:border-faint hover:text-fg">
        <CirclePlus className="size-3" aria-hidden="true" />
        Set status
      </span>
    );
  } else {
    content = status ? (
      <StatusIcon status={status} />
    ) : (
      // Unmarked rows stay clean: the "add" affordance only appears on hover/focus.
      <CirclePlus className="size-3.5 text-faint opacity-0 pointer-coarse:opacity-100 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100" aria-hidden="true" />
    );
  }

  return (
    <Menu
      align="right"
      width={190}
      items={items}
      trigger={(open) => (
        <button
          type="button"
          onClick={open}
          title={`${tooltip}. Click to change`}
          aria-label={`Integration status: ${name}. Change status`}
          aria-haspopup="menu"
          className={cn(
            'flex shrink-0 items-center justify-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50',
            variant === 'icon' && 'size-5 hover:bg-panel-2',
            className,
          )}
        >
          {content}
        </button>
      )}
    />
  );
}

/** Collection-level progress: a stacked bar plus a legend with counts. */
export function IntegrationProgress({ detail }: { detail: CollectionDetail }) {
  const { wsId } = useWs();
  const counts = countStatuses(detail.requests);
  if (counts.total === 0) return null;
  const pct = integratedPercent(counts);
  const nothingMarked = counts.UNMARKED === counts.total;
  const summary = `${counts.INTEGRATED} of ${counts.total} requests integrated (${pct}%), ${counts.IN_PROGRESS} integrating, ${counts.NOT_STARTED} not yet, ${counts.UNMARKED} not marked`;

  return (
    <section className="mb-6 rounded-xl border border-line bg-panel p-4" aria-label="Integration progress">
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="flex items-center gap-3 font-semibold">
          Integration progress
          <a
            href={reportUrl(wsId, detail.collection.id)}
            target="_blank"
            rel="noopener"
            className="inline-flex items-center gap-1 text-xs font-medium text-accent-fg hover:underline"
          >
            <FileChartColumn className="size-3.5" /> Open report
          </a>
        </h3>
        <p className="text-sm text-muted">
          <span className="font-semibold text-fg">{counts.INTEGRATED}</span> of {counts.total} integrated
          <span className="ml-2 rounded-full bg-success-soft px-2 py-0.5 text-xs font-semibold text-success">{pct}%</span>
        </p>
      </div>
      <StatusBar counts={counts} label={summary} className="h-2" />
      <ul className="mt-3 flex flex-wrap gap-x-5 gap-y-1.5 text-xs text-muted">
        {INTEGRATION_STATUSES.map((s) => (
          <li key={s} className="flex items-center gap-1.5">
            <StatusIcon status={s} className="size-3" />
            {INTEGRATION_LABEL[s]} <span className="font-semibold text-fg">{counts[s]}</span>
          </li>
        ))}
        <li className="flex items-center gap-1.5">
          <span className="size-3 rounded-full border border-dashed border-faint" aria-hidden="true" />
          Not marked <span className="font-semibold text-fg">{counts.UNMARKED}</span>
        </li>
      </ul>
      {nothingMarked && (
        <p className="mt-3 text-xs text-faint">
          Mark each request as <b>Not yet</b>, <b>Integrating</b> or <b>Integrated</b> with the status icon beside it in the sidebar, or the status button at the top of an open request.
        </p>
      )}
      {detail.folders.length > 0 && <FolderBreakdown detail={detail} />}
    </section>
  );
}

/** Stacked bar: integrated → integrating → not yet; the rest (not marked) is the empty track. */
export function StatusBar({ counts, label, className }: { counts: StatusCounts; label: string; className?: string }) {
  return (
    <div className={cn('flex gap-0.5 overflow-hidden rounded-full bg-panel-3', className)} role="img" aria-label={label}>
      {counts.total > 0 &&
        (['INTEGRATED', 'IN_PROGRESS', 'NOT_STARTED'] as IntegrationStatus[]).map((s) =>
          counts[s] > 0 ? <div key={s} className={cn('h-full', STATUS_BAR_CLASS[s])} style={{ width: `${(counts[s] / counts.total) * 100}%` }} /> : null,
        )}
    </div>
  );
}

/** "12 of 40 integrated · 3 integrating · 5 not yet · 20 not marked" */
export function describeCounts(c: StatusCounts): string {
  if (c.total === 0) return 'No requests';
  return `${c.INTEGRATED} of ${c.total} integrated · ${c.IN_PROGRESS} integrating · ${c.NOT_STARTED} not yet · ${c.UNMARKED} not marked`;
}

type FolderNodeT = Extract<TreeNode, { type: 'folder' }>;

/** Per-folder progress as an expandable table (counts include sub-folders). */
function FolderBreakdown({ detail }: { detail: CollectionDetail }) {
  const tree = useMemo(() => buildTree(detail.folders, detail.requests), [detail.folders, detail.requests]);
  const counts = useMemo(() => countByFolder(tree), [tree]);
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  const rootRequests = useMemo(() => countStatuses(tree.flatMap((n) => (n.type === 'request' ? [n.request] : []))), [tree]);
  const foldersWithChildren = detail.folders.filter((f) => detail.folders.some((c) => c.parentId === f.id));
  const allExpanded = foldersWithChildren.length > 0 && foldersWithChildren.every((f) => expanded.has(f.id));

  const toggle = (id: string) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const rows = (nodes: TreeNode[], depth: number): ReactNode[] =>
    nodes
      .filter((n): n is FolderNodeT => n.type === 'folder')
      .map((n) => {
        const c = counts.get(n.folder.id)!;
        const hasSub = n.children.some((ch) => ch.type === 'folder');
        const open = expanded.has(n.folder.id);
        return (
          <Fragment key={n.folder.id}>
            <BreakdownRow
              name={n.folder.name}
              counts={c}
              depth={depth}
              expandable={hasSub}
              open={open}
              onToggle={() => toggle(n.folder.id)}
            />
            {hasSub && open && rows(n.children, depth + 1)}
          </Fragment>
        );
      });

  return (
    <div className="mt-5 border-t border-line pt-4">
      <div className="mb-2 flex items-center justify-between">
        <h4 className="text-sm font-semibold">By folder</h4>
        {foldersWithChildren.length > 0 && (
          <button
            type="button"
            onClick={() => setExpanded(allExpanded ? new Set() : new Set(foldersWithChildren.map((f) => f.id)))}
            className="rounded px-1.5 py-0.5 text-xs text-accent-fg hover:underline cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
          >
            {allExpanded ? 'Collapse all' : 'Expand all'}
          </button>
        )}
      </div>
      <div className="-mx-1 overflow-x-auto">
        <table className="w-full min-w-[520px] border-separate border-spacing-0 text-[13px]" aria-label="Integration progress by folder">
          <thead>
            <tr className="text-left text-[11px] uppercase tracking-wide text-faint">
              <th scope="col" className="px-1 pb-1.5 font-medium">Folder</th>
              <th scope="col" className="px-2 pb-1.5 font-medium">Progress</th>
              {INTEGRATION_STATUSES.map((st) => (
                <th key={st} scope="col" className="w-12 px-1 pb-1.5 text-center font-medium" title={INTEGRATION_LABEL[st]}>
                  <StatusIcon status={st} className="mx-auto size-3" />
                  <span className="sr-only">{INTEGRATION_LABEL[st]}</span>
                </th>
              ))}
              <th scope="col" className="w-12 px-1 pb-1.5 text-center font-medium" title="Not marked">
                <span className="mx-auto block size-3 rounded-full border border-dashed border-faint" aria-hidden="true" />
                <span className="sr-only">Not marked</span>
              </th>
              <th scope="col" className="w-16 px-1 pb-1.5 text-right font-medium">Done</th>
            </tr>
          </thead>
          <tbody>
            {rows(tree, 0)}
            {rootRequests.total > 0 && <BreakdownRow name="Not in a folder" counts={rootRequests} depth={0} muted />}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function BreakdownRow({
  name,
  counts,
  depth,
  expandable,
  open,
  onToggle,
  muted,
}: {
  name: string;
  counts: StatusCounts;
  depth: number;
  expandable?: boolean;
  open?: boolean;
  onToggle?: () => void;
  muted?: boolean;
}) {
  const pct = integratedPercent(counts);
  const done = counts.total > 0 && counts.INTEGRATED === counts.total;
  const cell = 'border-t border-line px-1 py-1.5';
  return (
    <tr className="hover:bg-panel-2" data-folder-row={name}>
      <td className={cell}>
        <div className="flex min-w-0 items-center gap-1.5" style={{ paddingLeft: depth * 16 }}>
          {expandable ? (
            <button
              type="button"
              onClick={onToggle}
              aria-expanded={open}
              aria-label={`${open ? 'Collapse' : 'Expand'} ${name}`}
              className="flex size-4 shrink-0 items-center justify-center rounded text-faint hover:text-fg cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
            >
              <ChevronRight className={cn('size-3.5 transition-transform', open && 'rotate-90')} />
            </button>
          ) : (
            <span className="size-4 shrink-0" />
          )}
          <FolderIcon className={cn('size-3.5 shrink-0', muted ? 'text-faint' : 'text-warning')} aria-hidden="true" />
          <span className={cn('truncate', muted && 'italic text-muted')} title={name}>{name}</span>
        </div>
      </td>
      <td className={cn(cell, 'w-[32%] px-2')}>
        <StatusBar counts={counts} label={`${name}: ${describeCounts(counts)}`} className="h-1.5" />
      </td>
      {(['NOT_STARTED', 'IN_PROGRESS', 'INTEGRATED', 'UNMARKED'] as const).map((k) => (
        <td key={k} className={cn(cell, 'text-center tabular-nums', counts[k] ? 'text-fg' : 'text-faint')}>
          {counts[k]}
        </td>
      ))}
      <td className={cn(cell, 'text-right tabular-nums')}>
        {counts.total === 0 ? (
          <span className="text-faint">—</span>
        ) : (
          <span className={cn('font-semibold', done ? 'text-success' : 'text-fg')}>{pct}%</span>
        )}
      </td>
    </tr>
  );
}

/** The printable report page for a collection (opens in its own tab). */
export const reportUrl = (wsId: string, collectionId: string) => `/w/${wsId}/collections/${collectionId}/report`;
