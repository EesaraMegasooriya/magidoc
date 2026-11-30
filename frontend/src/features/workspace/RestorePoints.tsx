import { Bookmark, History, RotateCcw } from 'lucide-react';
import { useCreateRestorePoint, useRestore, useRestorePoints } from '../../api/hooks';
import { Button, EmptyState, Spinner } from '../../components/ui';
import { timeAgo } from '../../lib/utils';
import { confirm, prompt } from '../../store/confirm';
import type { CollectionDetail, RestorePoint } from '../../types';
import { useWs } from './context';

const fullDate = (iso: string) => new Date(iso).toLocaleString();

/** Rollback for a collection: saved copies taken before merges, organizes and restores, or on demand. */
export function RestorePoints({ detail }: { detail: CollectionDetail }) {
  const { wsId, canEdit } = useWs();
  const collectionId = detail.collection.id;
  const { data: points, isLoading } = useRestorePoints(collectionId);
  const create = useCreateRestorePoint(wsId);
  const restore = useRestore(wsId);

  const save = async () => {
    const label = await prompt({
      title: 'Save a restore point',
      label: 'Name',
      placeholder: 'e.g. Before the v2 import',
      initial: 'Restore point',
      confirmText: 'Save',
    });
    if (label) create.mutate({ collectionId, label });
  };

  const doRestore = async (point: RestorePoint) => {
    const ok = await confirm({
      title: `Restore “${point.label}”?`,
      message:
        `“${detail.collection.name}” goes back to how it was on ${fullDate(point.createdAt)}: ` +
        `${point.requestCount} requests in ${point.folderCount} folders, with their docs, variables, auth and integration statuses. ` +
        `Changes made since then are replaced. The current state is saved as a restore point first, so you can undo this.`,
      confirmText: 'Restore',
    });
    if (ok) restore.mutate({ collectionId, point });
  };

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div className="max-w-xl">
          <h3 className="font-semibold">Restore points</h3>
          <p className="mt-1 text-sm text-muted">
            MagiDoc saves one automatically before every merge, folder organize and restore. Restoring puts the whole
            collection back exactly as it was, and saves the current state first so you can undo it. The latest 25 are kept.
          </p>
        </div>
        {canEdit && (
          <Button variant="secondary" icon={<Bookmark />} loading={create.isPending} onClick={save}>
            Save restore point
          </Button>
        )}
      </div>

      {isLoading ? (
        <div className="flex justify-center py-10"><Spinner /></div>
      ) : !points?.length ? (
        <EmptyState
          compact
          icon={<History />}
          title="No restore points yet"
          description="One is saved automatically the next time this collection is merged or organized."
        />
      ) : (
        <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-panel" aria-label="Restore points">
          {points.map((p, i) => (
            <li key={p.id} className="flex items-center gap-3 px-4 py-3" data-restore-point={p.label}>
              <span
                className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-panel-2 text-muted"
                title={p.automatic ? 'Saved automatically' : 'Saved by a person'}
              >
                {p.automatic ? <History className="size-4" /> : <Bookmark className="size-4" />}
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium" title={p.label}>
                  {p.label}
                  {i === 0 && <span className="ml-2 rounded-full bg-accent-soft px-1.5 py-0.5 text-[10px] font-semibold text-accent-fg">Latest</span>}
                </p>
                <p className="text-xs text-faint">
                  <time dateTime={p.createdAt} title={fullDate(p.createdAt)}>{timeAgo(p.createdAt)}</time>
                  {' · '}
                  {p.requestCount} requests · {p.folderCount} folders
                  {p.createdByName && ` · ${p.automatic ? 'during an action by' : 'by'} ${p.createdByName}`}
                </p>
              </div>
              {canEdit && (
                <Button
                  size="sm"
                  variant="secondary"
                  icon={<RotateCcw className="size-3.5" />}
                  disabled={restore.isPending}
                  onClick={() => doRestore(p)}
                  aria-label={`Restore ${p.label}`}
                >
                  Restore
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
