import { MessageSquare, Send, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useAddComment, useComments, useDeleteComment, type CommentTarget } from '../../api/hooks';
import { Avatar, Button, Spinner, Textarea } from '../../components/ui';
import { confirm } from '../../store/confirm';
import { timeAgo } from '../../lib/utils';
import { useAuth } from '../../store/auth';
import { useWs } from './context';

const MAX = 4000;

/** Team comments on a saved request or document. Everyone who can see it (viewers too) can comment. */
export function Comments({ target, id }: { target: CommentTarget; id: string }) {
  const { wsId, canAdmin } = useWs();
  const me = useAuth((s) => s.user?.id);
  const { data, isLoading } = useComments(target, id);
  const add = useAddComment(wsId, target, id);
  const del = useDeleteComment(target, id);
  const [text, setText] = useState('');

  const submit = () => {
    const body = text.trim();
    if (!body || body.length > MAX || add.isPending) return;
    add.mutate(body, { onSuccess: () => setText('') });
  };

  return (
    <div className="flex flex-col gap-3" data-comments>
      {isLoading ? (
        <Spinner className="size-4" />
      ) : !data?.length ? (
        <p className="flex items-center gap-2 text-sm text-faint">
          <MessageSquare className="size-4" /> No comments yet. Ask a question or leave a note for your team.
        </p>
      ) : (
        <ul className="flex flex-col gap-3">
          {data.map((c) => (
            <li key={c.id} className="group flex gap-2.5 animate-[fade-in_.16s_ease-out]" data-comment>
              <Avatar name={c.authorName} color={c.authorAvatarColor} avatar={c.authorAvatar} size={26} />
              <div className="min-w-0 flex-1">
                <p className="flex items-baseline gap-2 text-xs">
                  <span className="font-semibold text-fg">{c.authorName}</span>
                  <span className="text-faint" title={new Date(c.createdAt).toLocaleString()}>
                    {timeAgo(c.createdAt)}
                  </span>
                  {(c.authorId === me || canAdmin) && (
                    <button
                      className="ml-auto rounded p-1 text-faint opacity-0 hover:text-danger group-hover:opacity-100 focus-visible:opacity-100 max-md:opacity-100 cursor-pointer"
                      aria-label="Delete comment"
                      onClick={async () => {
                        if (await confirm({ title: 'Delete this comment?', message: 'This can’t be undone.', confirmText: 'Delete', danger: true })) del.mutate(c.id);
                      }}
                    >
                      <Trash2 className="size-3.5" />
                    </button>
                  )}
                </p>
                <p className="mt-0.5 whitespace-pre-wrap break-words text-sm text-fg">{c.body}</p>
              </div>
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-col gap-2">
        <Textarea
          aria-label="Write a comment"
          placeholder="Write a comment…  (⌘/Ctrl + Enter to post)"
          rows={2}
          value={text}
          maxLength={MAX}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
              e.preventDefault();
              e.stopPropagation(); // don't also send the request
              submit();
            }
          }}
        />
        <div className="flex items-center justify-end gap-3">
          {text.length > MAX - 200 && <span className="text-xs text-faint tabular-nums">{MAX - text.length} left</span>}
          <Button size="sm" variant="primary" icon={<Send className="size-3.5" />} disabled={!text.trim()} loading={add.isPending} onClick={submit}>
            Comment
          </Button>
        </div>
      </div>
    </div>
  );
}
