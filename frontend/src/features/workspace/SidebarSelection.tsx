import { useQueryClient } from '@tanstack/react-query';
import { Download, FolderInput, Trash2, X } from 'lucide-react';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type MouseEvent } from 'react';
import toast from 'react-hot-toast';
import { fetchCollection, useBulkDelete, useBulkMove, useCollection, useGroupSameNames } from '../../api/hooks';
import { Button, IconButton, Modal, Select } from '../../components/ui';
import { errorMessage } from '../../lib/api';
import { moveTargets, rangeKeys, sameNameGroups, summarize, type SelKey } from '../../lib/selection';
import { confirm } from '../../store/confirm';
import { useWorkspaceStore } from '../../store/workspace';
import { useWs } from './context';
import { downloadPart } from '../../lib/exportSubset';

interface SelectionState {
  collectionId: string | null;
  keys: Set<string>;
  /** Where the next Shift-click range starts (the last plain or Cmd/Ctrl click). */
  anchor: string | null;
}

export interface SidebarSelection {
  collectionId: string | null;
  keys: Set<string>;
  isSelected: (key: SelKey) => boolean;
  /**
   * Handles Shift-click (select a range) and Cmd/Ctrl-click (add/remove one item). Returns true when the click was a
   * selection gesture, so the row must NOT run its normal action (open / expand). A plain click clears the selection.
   */
  handleClick: (e: MouseEvent, collectionId: string, key: SelKey) => boolean;
  clear: () => void;
}

const EMPTY: SelectionState = { collectionId: null, keys: new Set(), anchor: null };
export const SelectionContext = createContext<SidebarSelection | null>(null);

export function useSelection(): SidebarSelection {
  const ctx = useContext(SelectionContext);
  if (!ctx) throw new Error('useSelection must be used inside the collections panel');
  return ctx;
}

/** Items of one collection in the order they're shown (only visible ones: collapsed or filtered-out rows don't count). */
function visibleKeys(collectionId: string): string[] {
  const root = document.querySelector(`[data-collection-tree="${CSS.escape(collectionId)}"]`);
  if (!root) return [];
  return [...root.querySelectorAll<HTMLElement>('[data-select-key]')]
    .filter((el) => el.getClientRects().length > 0)
    .map((el) => el.dataset.selectKey!);
}

export function useSidebarSelection(enabled: boolean): SidebarSelection {
  const [state, setState] = useState<SelectionState>(EMPTY);

  const clear = useCallback(() => setState((s) => (s.keys.size ? { ...s, keys: new Set() } : s)), []);

  const handleClick = useCallback(
    (e: MouseEvent, collectionId: string, key: SelKey) => {
      if (!enabled) return false;
      const additive = e.metaKey || e.ctrlKey;
      if (e.shiftKey) {
        setState((s) => {
          const sameCollection = s.collectionId === collectionId;
          const range = rangeKeys(visibleKeys(collectionId), sameCollection ? s.anchor : null, key);
          const keys = new Set(additive && sameCollection ? [...s.keys, ...range] : range);
          return { collectionId, keys, anchor: sameCollection && s.anchor ? s.anchor : key };
        });
        return true;
      }
      if (additive) {
        setState((s) => {
          const keys = new Set(s.collectionId === collectionId ? s.keys : []);
          if (keys.has(key)) keys.delete(key);
          else keys.add(key);
          return { collectionId, keys, anchor: key };
        });
        return true;
      }
      setState({ collectionId, keys: new Set(), anchor: key });
      return false;
    },
    [enabled],
  );

  // Esc clears the selection (unless a dialog is handling Esc).
  useEffect(() => {
    if (!state.keys.size) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || (document.activeElement && document.activeElement.closest('[role="dialog"], [role="menu"]'))) return;
      clear();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [state.keys.size, clear]);

  return useMemo(
    () => ({
      collectionId: state.collectionId,
      keys: state.keys,
      isSelected: (key: SelKey) => state.keys.has(key),
      handleClick,
      clear,
    }),
    [state, handleClick, clear],
  );
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** Action bar for the current selection, shown at the bottom of the collections sidebar. */
export function SelectionBar() {
  const { wsId } = useWs();
  const sel = useSelection();
  const { data: detail } = useCollection(sel.collectionId ?? undefined);
  const closeTabsWhere = useWorkspaceStore((s) => s.closeTabsWhere);
  const bulkDelete = useBulkDelete(wsId);
  const [moving, setMoving] = useState(false);

  const summary = useMemo(() => (detail ? summarize(detail, sel.keys) : null), [detail, sel.keys]);
  const count = summary ? summary.requestIds.length + summary.folderIds.length + summary.pageIds.length : 0;
  if (!sel.collectionId || !detail || !summary || count === 0) return null;

  const what = [
    summary.requestIds.length && plural(summary.requestIds.length, 'request'),
    summary.pageIds.length && plural(summary.pageIds.length, 'document'),
    summary.folderIds.length && plural(summary.folderIds.length, 'folder'),
  ]
    .filter(Boolean)
    .join(', ');

  const remove = async () => {
    const extra =
      summary.nestedRequests + summary.nestedFolders + summary.nestedPages > 0
        ? ` The selected folders' contents go too: ${[
            summary.nestedRequests && plural(summary.nestedRequests, 'request'),
            summary.nestedPages && plural(summary.nestedPages, 'document'),
            summary.nestedFolders && plural(summary.nestedFolders, 'sub-folder'),
          ]
            .filter(Boolean)
            .join(' and ')}.`
        : '';
    const ok = await confirm({
      title: `Delete ${what}?`,
      message: `From “${detail.collection.name}”.${extra} A restore point is saved first, so you can undo this from the collection's Restore points tab.`,
      confirmText: 'Delete',
      danger: true,
    });
    if (!ok) return;
    const removed = new Set([...summary.removedRequestIds, ...summary.removedPageIds]);
    bulkDelete.mutate(
      { collectionId: detail.collection.id, requestIds: summary.requestIds, folderIds: summary.folderIds, pageIds: summary.pageIds },
      {
        onSuccess: () => {
          closeTabsWhere(wsId, (t) => removed.has(t.id));
          sel.clear();
        },
      },
    );
  };

  return (
    <div className="border-t border-line bg-panel-2 px-3 py-2" role="region" aria-label="Selected items">
      <div className="flex items-center gap-2">
        <p className="min-w-0 flex-1 truncate text-xs font-medium" aria-live="polite" title={what}>
          {count} selected <span className="font-normal text-muted">· {what}</span>
        </p>
        <IconButton label="Clear selection (Esc)" size="sm" onClick={sel.clear}>
          <X className="size-3.5" />
        </IconButton>
      </div>
      <div className="mt-1.5 flex gap-1.5">
        <Button size="sm" variant="secondary" icon={<FolderInput />} className="flex-1" onClick={() => setMoving(true)}>
          Move…
        </Button>
        <IconButton
          label="Export selected as JSON"
          onClick={() => downloadPart(detail, { folderIds: summary.folderIds, requestIds: summary.requestIds, pageIds: summary.pageIds }, `${count} selected`, 'magidoc')}
        >
          <Download className="size-3.5" />
        </IconButton>
        <Button size="sm" variant="danger" icon={<Trash2 />} className="flex-1" loading={bulkDelete.isPending} onClick={remove}>
          Delete
        </Button>
      </div>
      {moving && <MoveDialog onClose={() => setMoving(false)} />}
    </div>
  );
}

const ROOT = '__root__';

function MoveDialog({ onClose }: { onClose: () => void }) {
  const { wsId } = useWs();
  const sel = useSelection();
  const { data: detail } = useCollection(sel.collectionId ?? undefined);
  const move = useBulkMove(wsId);
  const [target, setTarget] = useState('');
  if (!detail) return null;
  const summary = summarize(detail, sel.keys);
  const targets = moveTargets(detail, summary.folderIds);
  const count = summary.requestIds.length + summary.folderIds.length + summary.pageIds.length;

  const submit = () => {
    if (!target) return;
    move.mutate(
      {
        collectionId: detail.collection.id,
        requestIds: summary.requestIds,
        folderIds: summary.folderIds,
        pageIds: summary.pageIds,
        targetFolderId: target === ROOT ? null : target,
      },
      {
        onSuccess: () => {
          sel.clear();
          onClose();
        },
      },
    );
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={`Move ${plural(count, 'item')}`}
      description={`Choose where to put them in “${detail.collection.name}”. Folders move with everything inside them. A restore point is saved first.`}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button variant="primary" icon={<FolderInput />} disabled={!target} loading={move.isPending} onClick={submit}>
            Move
          </Button>
        </>
      }
    >
      <Select value={target} onChange={(e) => setTarget(e.target.value)} aria-label="Destination folder" className="w-full">
        <option value="" disabled>Choose a destination…</option>
        <option value={ROOT}>Top of the collection</option>
        {targets.map((t) => (
          <option key={t.id} value={t.id}>{t.path}</option>
        ))}
      </Select>
    </Modal>
  );
}

/** "Group same-name requests": previews what will be grouped, asks, then groups (loads the collection if needed). */
export function useGroupSame(collectionId: string, collectionName: string) {
  const { wsId } = useWs();
  const qc = useQueryClient();
  const group = useGroupSameNames(wsId);
  const run = async () => {
    let detail;
    try {
      detail = await fetchCollection(qc, collectionId);
    } catch (e) {
      toast.error(errorMessage(e));
      return;
    }
    const groups = sameNameGroups(detail);
    if (!groups.length) {
      toast('No requests share a name in the same folder, so there is nothing to group.');
      return;
    }
    const total = groups.reduce((n, g) => n + g.count, 0);
    const examples = groups
      .slice(0, 4)
      .map((g) => `“${g.name}” (${g.count})`)
      .join(', ');
    const ok = await confirm({
      title: `Group same-name requests in “${collectionName}”?`,
      message:
        `${plural(groups.length, 'name')} ${groups.length === 1 ? 'is' : 'are'} used by more than one request: ${examples}${groups.length > 4 ? ', …' : ''}. ` +
        `These ${total} requests go into a folder with their name (GET, POST, PATCH… side by side), inside the folder they're in now. ` +
        `Nothing is renamed or deleted. A restore point is saved first.`,
      confirmText: 'Group',
    });
    if (ok) group.mutate(collectionId);
  };
  return { run, pending: group.isPending };
}
