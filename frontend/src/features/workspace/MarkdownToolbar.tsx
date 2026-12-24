import clsx from 'clsx';
import {
  AlertTriangle,
  AlignCenter,
  AlignLeft,
  AlignRight,
  BadgeAlert,
  Bold,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  CircleHelp,
  Code,
  Eraser,
  Heading,
  Heading1,
  Heading2,
  Heading3,
  Heading4,
  Highlighter,
  Image,
  Info,
  Italic,
  Lightbulb,
  Link,
  List,
  ListChecks,
  ListOrdered,
  MessageSquareWarning,
  Minus,
  OctagonAlert,
  Palette,
  Pilcrow,
  Plus,
  Quote,
  Redo2,
  SquareCode,
  Strikethrough,
  Table,
  Trash2,
  Undo2,
  X,
} from 'lucide-react';
import { useCallback, useState, type ClipboardEvent, type KeyboardEvent, type ReactNode, type RefObject } from 'react';
import { Markdown } from '../../components/Markdown';
import { Button, Menu, Modal, type MenuItem } from '../../components/ui';
import {
  callout,
  codeBlock,
  continueList,
  divider,
  emptyTable,
  findTableAt,
  indent,
  insertBlock,
  insertLink,
  MD_COLORS,
  serializeTable,
  setHeading,
  setMark,
  toggleList,
  toggleWrap,
  type Align,
  type Callout,
  type Edit,
  type MdColor,
  type Sel,
  type TableModel,
} from '../../lib/mdEdit';

const MAC = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);
const MOD = MAC ? '⌘' : 'Ctrl+';
const MOD_ALT = MAC ? '⌥⌘' : 'Ctrl+Alt+';

/** Swatch colours for the menus (the rendered colours come from the md-color-* / md-bg-* classes). */
const SWATCH: Record<MdColor, string> = {
  red: '#ef4444',
  orange: '#f97316',
  yellow: '#eab308',
  green: '#22c55e',
  teal: '#14b8a6',
  blue: '#3b82f6',
  purple: '#a855f7',
  pink: '#ec4899',
  gray: '#64748b',
};
const label = (c: string) => c[0].toUpperCase() + c.slice(1);

/**
 * Apply an edit as one native "insert text" step so the browser's undo (⌘Z) and redo work as with typing.
 * Falls back to setRangeText + an input event where execCommand isn't available.
 */
export function applyEdit(el: HTMLTextAreaElement, e: Edit) {
  el.focus();
  el.setSelectionRange(e.from, e.to);
  let ok = false;
  try {
    ok = e.text ? document.execCommand('insertText', false, e.text) : e.from === e.to || document.execCommand('delete');
  } catch {
    ok = false;
  }
  if (!ok) {
    el.setRangeText(e.text, e.from, e.to, 'end');
    el.dispatchEvent(new Event('input', { bubbles: true }));
  }
  el.setSelectionRange(e.selStart, e.selEnd);
}

const selOf = (el: HTMLTextAreaElement): Sel => ({ value: el.value, start: el.selectionStart, end: el.selectionEnd });

/** Editing commands, keyboard shortcuts and smart paste for a Markdown textarea. */
export function useMarkdownEditor(ref: RefObject<HTMLTextAreaElement | null>) {
  const run = useCallback(
    (op: (s: Sel) => Edit | null) => {
      const el = ref.current;
      if (!el || el.readOnly) return;
      const edit = op(selOf(el));
      if (edit) applyEdit(el, edit);
      else el.focus();
    },
    [ref],
  );

  const onKeyDown = useCallback(
    (e: KeyboardEvent<HTMLTextAreaElement>) => {
      if (e.nativeEvent.isComposing) return;
      const mod = e.metaKey || e.ctrlKey;
      const k = e.key.toLowerCase();
      let op: ((s: Sel) => Edit | null) | null = null;
      // ⌘⌥1…4 / Ctrl+Alt+1…4 headings, …0 normal text (⌘1…9 alone switch browser tabs)
      if (mod && e.altKey && !e.shiftKey && /^Digit[0-4]$/.test(e.code)) {
        const level = Number(e.code.slice(5));
        e.preventDefault();
        e.stopPropagation();
        run((s) => setHeading(s, level));
        return;
      }
      if (mod && !e.altKey) {
        if (k === 'b' && !e.shiftKey) op = (s) => toggleWrap(s, '**', '**', 'bold text');
        else if (k === 'i' && !e.shiftKey) op = (s) => toggleWrap(s, '_', '_', 'italic text');
        else if (k === 'k' && !e.shiftKey) op = (s) => insertLink(s);
        else if (k === 'e' && !e.shiftKey) op = (s) => toggleWrap(s, '`', '`', 'code');
        else if (k === 'x' && e.shiftKey) op = (s) => toggleWrap(s, '~~', '~~', 'text');
        else if (e.shiftKey && (e.code === 'Digit7' || e.code === 'Digit8' || e.code === 'Digit9')) op = (s) => toggleList(s, e.code === 'Digit7' ? 'ol' : e.code === 'Digit8' ? 'ul' : 'task');
        if (op) {
          e.preventDefault();
          e.stopPropagation(); // don't also trigger app shortcuts (e.g. ⌘B sidebar, ⌘K command palette)
          run(op);
        }
        return;
      }
      if (e.key === 'Tab' && !e.altKey) {
        e.preventDefault();
        const dir = e.shiftKey ? -1 : 1;
        run((s) => indent(s, dir));
        return;
      }
      if (e.key === 'Enter' && !e.shiftKey && !e.altKey) {
        const el = e.currentTarget;
        const edit = continueList(selOf(el));
        if (edit) {
          e.preventDefault();
          applyEdit(el, edit);
        }
      }
    },
    [run],
  );

  /** Pasting a link over selected text turns it into [text](url). */
  const onPaste = useCallback((e: ClipboardEvent<HTMLTextAreaElement>) => {
    const url = e.clipboardData.getData('text/plain').trim();
    const el = e.currentTarget;
    const { start, end, value } = selOf(el);
    const picked = value.slice(start, end);
    if (start === end || !/^https?:\/\/\S+$/.test(url) || picked.includes('\n') || /^https?:\/\//.test(picked.trim())) return;
    e.preventDefault();
    const text = `[${picked}](${url})`;
    applyEdit(el, { from: start, to: end, text, selStart: start + text.length, selEnd: start + text.length });
  }, []);

  return { run, onKeyDown, onPaste };
}

/* ------------------------------------------------------------------ toolbar */

function Tool({ label: name, shortcut, onClick, children, pressed }: { label: string; shortcut?: string; onClick: () => void; children: ReactNode; pressed?: boolean }) {
  return (
    <button
      type="button"
      aria-label={name}
      aria-pressed={pressed}
      title={shortcut ? `${name} (${shortcut})` : name}
      onMouseDown={(e) => e.preventDefault()} // keep the text selection
      onClick={onClick}
      className={clsx(
        'inline-flex h-7 min-w-7 shrink-0 items-center justify-center gap-0.5 rounded-md px-1 text-muted transition-colors hover:bg-panel-3 hover:text-fg cursor-pointer max-md:h-10 max-md:min-w-10 max-md:[&_svg]:size-[18px]',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50 [&_svg]:size-4',
        pressed && 'bg-panel-3 text-fg',
      )}
    >
      {children}
    </button>
  );
}

function ToolMenu({ label: name, icon, items, width = 200 }: { label: string; icon: ReactNode; items: (MenuItem | 'divider')[]; width?: number }) {
  return (
    <Menu
      width={width}
      items={items}
      trigger={(open) => (
        <Tool label={name} onClick={open}>
          {icon}
          <ChevronDown className="!size-3 opacity-60" />
        </Tool>
      )}
    />
  );
}

const Sep = () => <span className="mx-1 h-5 w-px shrink-0 bg-line" aria-hidden="true" />;
const Dot = ({ color, soft }: { color: string; soft?: boolean }) => (
  <span className="inline-block size-3.5 rounded-full border border-black/10" style={{ background: soft ? `${color}55` : color }} />
);

/** Runs after a menu has closed so the textarea gets focus back. */
const later = (fn: () => void) => requestAnimationFrame(fn);

export function MarkdownToolbar({
  editor,
  textareaRef,
  onOpenTable,
  onOpenGuide,
}: {
  editor: ReturnType<typeof useMarkdownEditor>;
  textareaRef: RefObject<HTMLTextAreaElement | null>;
  onOpenTable: () => void;
  onOpenGuide: () => void;
}) {
  const { run } = editor;
  // Menus don't move focus when they close, so apply right away: typing straight after lands in the editor
  const menuRun = (op: (s: Sel) => Edit | null) => () => run(op);
  const history = (cmd: 'undo' | 'redo') => {
    const el = textareaRef.current;
    if (!el) return;
    el.focus();
    try {
      document.execCommand(cmd);
    } catch {
      /* not supported: the keyboard shortcut still works */
    }
  };

  const headingItems: MenuItem[] = [
    { label: 'Normal text', icon: <Pilcrow />, hint: `${MOD_ALT}0`, onClick: menuRun((s) => setHeading(s, 0)) },
    { label: 'Heading 1', icon: <Heading1 />, hint: `${MOD_ALT}1`, onClick: menuRun((s) => setHeading(s, 1)) },
    { label: 'Heading 2', icon: <Heading2 />, hint: `${MOD_ALT}2`, onClick: menuRun((s) => setHeading(s, 2)) },
    { label: 'Heading 3', icon: <Heading3 />, hint: `${MOD_ALT}3`, onClick: menuRun((s) => setHeading(s, 3)) },
    { label: 'Heading 4', icon: <Heading4 />, hint: `${MOD_ALT}4`, onClick: menuRun((s) => setHeading(s, 4)) },
  ];
  const colorItems = (kind: 'color' | 'bg'): (MenuItem | 'divider')[] => [
    ...MD_COLORS.map((c) => ({ label: label(c), icon: <Dot color={SWATCH[c]} soft={kind === 'bg'} />, onClick: menuRun((s) => setMark(s, kind, c)) })),
    'divider',
    { label: kind === 'color' ? 'Remove colour' : 'Remove highlight', icon: <Eraser />, onClick: menuRun((s) => setMark(s, kind, null)) },
  ];
  const calloutIcons: Record<Callout, ReactNode> = {
    note: <Info />,
    tip: <Lightbulb />,
    important: <BadgeAlert />,
    warning: <AlertTriangle />,
    caution: <OctagonAlert />,
  };
  const calloutItems: MenuItem[] = (Object.keys(calloutIcons) as Callout[]).map((c) => ({ label: label(c), icon: calloutIcons[c], onClick: menuRun((s) => callout(s, c)) }));
  const langs: [string, string][] = [
    ['', 'Plain text'],
    ['json', 'JSON'],
    ['javascript', 'JavaScript'],
    ['typescript', 'TypeScript'],
    ['bash', 'Bash / shell'],
    ['sql', 'SQL'],
    ['http', 'HTTP'],
    ['xml', 'XML / HTML'],
    ['yaml', 'YAML'],
    ['java', 'Java'],
    ['python', 'Python'],
  ];
  const codeItems: MenuItem[] = langs.map(([l, name]) => ({ label: name, onClick: menuRun((s) => codeBlock(s, l)) }));

  return (
    <div role="toolbar" aria-label="Formatting" className="flex flex-wrap items-center gap-0.5 max-md:w-max max-md:flex-nowrap" data-md-toolbar>
      <Tool label="Undo" shortcut={`${MOD}Z`} onClick={() => history('undo')}>
        <Undo2 />
      </Tool>
      <Tool label="Redo" shortcut={MAC ? '⇧⌘Z' : 'Ctrl+Y'} onClick={() => history('redo')}>
        <Redo2 />
      </Tool>
      <Sep />
      <ToolMenu label="Text style" icon={<Heading />} items={headingItems} />
      <Tool label="Bold" shortcut={`${MOD}B`} onClick={() => run((s) => toggleWrap(s, '**', '**', 'bold text'))}>
        <Bold />
      </Tool>
      <Tool label="Italic" shortcut={`${MOD}I`} onClick={() => run((s) => toggleWrap(s, '_', '_', 'italic text'))}>
        <Italic />
      </Tool>
      <Tool label="Strikethrough" shortcut={MAC ? '⇧⌘X' : 'Ctrl+Shift+X'} onClick={() => run((s) => toggleWrap(s, '~~', '~~', 'text'))}>
        <Strikethrough />
      </Tool>
      <Tool label="Inline code" shortcut={`${MOD}E`} onClick={() => run((s) => toggleWrap(s, '`', '`', 'code'))}>
        <Code />
      </Tool>
      <ToolMenu label="Text colour" icon={<Palette />} items={colorItems('color')} width={190} />
      <ToolMenu label="Highlight" icon={<Highlighter />} items={colorItems('bg')} width={190} />
      <Sep />
      <Tool label="Link" shortcut={`${MOD}K`} onClick={() => run((s) => insertLink(s))}>
        <Link />
      </Tool>
      <Tool label="Image" onClick={() => run((s) => insertLink(s, true))}>
        <Image />
      </Tool>
      <Sep />
      <Tool label="Bulleted list" shortcut={MAC ? '⇧⌘8' : 'Ctrl+Shift+8'} onClick={() => run((s) => toggleList(s, 'ul'))}>
        <List />
      </Tool>
      <Tool label="Numbered list" shortcut={MAC ? '⇧⌘7' : 'Ctrl+Shift+7'} onClick={() => run((s) => toggleList(s, 'ol'))}>
        <ListOrdered />
      </Tool>
      <Tool label="Checklist" shortcut={MAC ? '⇧⌘9' : 'Ctrl+Shift+9'} onClick={() => run((s) => toggleList(s, 'task'))}>
        <ListChecks />
      </Tool>
      <Tool label="Quote" onClick={() => run((s) => toggleList(s, 'quote'))}>
        <Quote />
      </Tool>
      <ToolMenu label="Callout" icon={<MessageSquareWarning />} items={calloutItems} width={170} />
      <Sep />
      <ToolMenu label="Code block" icon={<SquareCode />} items={codeItems} width={170} />
      <Tool label="Table" onClick={onOpenTable}>
        <Table />
      </Tool>
      <Tool label="Divider" onClick={() => run(divider)}>
        <Minus />
      </Tool>
      <Sep />
      <Tool label="Formatting guide" onClick={onOpenGuide}>
        <CircleHelp />
      </Tool>
    </div>
  );
}

/* ------------------------------------------------------------- table editor */

const MAX_COLS = 20;
const MAX_ROWS = 300;

/**
 * Opens the visual table editor: edits the table under the caret, or inserts a new one. Returns the modal element.
 */
export function useTableEditor(textareaRef: RefObject<HTMLTextAreaElement | null>) {
  const [state, setState] = useState<{ model: TableModel; range: { from: number; to: number } | null; sel: { start: number; end: number } } | null>(null);

  const open = () => {
    const el = textareaRef.current;
    if (!el) return;
    const found = findTableAt(el.value, el.selectionStart);
    setState(
      found
        ? { model: found.model, range: { from: found.from, to: found.to }, sel: { start: el.selectionStart, end: el.selectionEnd } }
        : { model: emptyTable(), range: null, sel: { start: el.selectionStart, end: el.selectionEnd } },
    );
  };

  const finish = (model: TableModel | null) => {
    const el = textareaRef.current;
    const s = state;
    setState(null);
    if (!el || !s) return;
    later(() => {
      if (s.range) {
        const text = model ? serializeTable(model) : '';
        // Deleting a table also removes the blank line it leaves behind
        const to = !model && el.value[s.range.to] === '\n' ? s.range.to + 1 : s.range.to;
        applyEdit(el, { from: s.range.from, to, text, selStart: s.range.from, selEnd: s.range.from + text.length });
      } else if (model) {
        applyEdit(el, insertBlock({ value: el.value, start: s.sel.start, end: s.sel.end }, serializeTable(model)));
      } else el.focus();
    });
  };

  const modal = state && <TableEditorModal initial={state.model} editing={!!state.range} onCancel={() => { setState(null); later(() => textareaRef.current?.focus()); }} onDone={finish} />;
  return { open, modal };
}

function TableEditorModal({ initial, editing, onCancel, onDone }: { initial: TableModel; editing: boolean; onCancel: () => void; onDone: (m: TableModel | null) => void }) {
  const [t, setT] = useState<TableModel>(initial);
  const cols = t.header.length;
  const update = (fn: (d: TableModel) => void) =>
    setT((prev) => {
      const d: TableModel = { header: [...prev.header], rows: prev.rows.map((r) => [...r]), align: [...prev.align] };
      fn(d);
      return d;
    });

  const addCol = (at = cols) =>
    update((d) => {
      if (d.header.length >= MAX_COLS) return;
      d.header.splice(at, 0, `Column ${d.header.length + 1}`);
      d.align.splice(at, 0, null);
      d.rows.forEach((r) => r.splice(at, 0, ''));
    });
  const removeCol = (i: number) =>
    update((d) => {
      if (d.header.length <= 1) return;
      d.header.splice(i, 1);
      d.align.splice(i, 1);
      d.rows.forEach((r) => r.splice(i, 1));
    });
  const moveCol = (i: number, by: -1 | 1) =>
    update((d) => {
      const j = i + by;
      if (j < 0 || j >= d.header.length) return;
      const swap = <T,>(a: T[]) => ([a[i], a[j]] = [a[j], a[i]]);
      swap(d.header);
      swap(d.align);
      d.rows.forEach(swap);
    });
  const addRow = (at = t.rows.length) =>
    update((d) => {
      if (d.rows.length < MAX_ROWS) d.rows.splice(at, 0, Array.from({ length: d.header.length }, () => ''));
    });
  const removeRow = (i: number) => update((d) => d.rows.splice(i, 1));
  const moveRow = (i: number, by: -1 | 1) =>
    update((d) => {
      const j = i + by;
      if (j >= 0 && j < d.rows.length) [d.rows[i], d.rows[j]] = [d.rows[j], d.rows[i]];
    });
  const setAlign = (i: number, a: Align) => update((d) => (d.align[i] = d.align[i] === a ? null : a));

  /** Paste a block copied from Excel / Google Sheets / Numbers (tab-separated) starting at this cell. */
  const pasteGrid = (e: ClipboardEvent<HTMLInputElement>, row: number, col: number) => {
    const raw = e.clipboardData.getData('text/plain');
    if (!raw.includes('\t') && !raw.includes('\n')) return;
    e.preventDefault();
    const grid = raw.replace(/\r/g, '').replace(/\n+$/, '').split('\n').map((l) => l.split('\t'));
    update((d) => {
      const needCols = Math.min(MAX_COLS, col + Math.max(...grid.map((g) => g.length)));
      while (d.header.length < needCols) {
        d.header.push(`Column ${d.header.length + 1}`);
        d.align.push(null);
        d.rows.forEach((r) => r.push(''));
      }
      grid.forEach((cells, gi) => {
        const r = row + gi; // row -1 = header
        if (r >= 0) while (d.rows.length <= r && d.rows.length < MAX_ROWS) d.rows.push(Array.from({ length: d.header.length }, () => ''));
        cells.forEach((v, ci) => {
          const c = col + ci;
          if (c >= d.header.length) return;
          if (r < 0) d.header[c] = v.trim();
          else if (r < d.rows.length) d.rows[r][c] = v.trim();
        });
      });
    });
  };

  /** Enter moves down a row (adding one at the end), like a spreadsheet. */
  const onCellKey = (e: KeyboardEvent<HTMLInputElement>, row: number, col: number) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const next = row + 1;
    if (next >= t.rows.length) addRow();
    requestAnimationFrame(() => document.querySelector<HTMLInputElement>(`[data-cell="${next}:${col}"]`)?.focus());
  };

  const cell = 'h-8 w-full min-w-28 rounded-md border border-line bg-bg px-2 text-[13px] focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/30';
  const mini = 'inline-flex size-6 items-center justify-center rounded text-muted hover:bg-panel-3 hover:text-fg cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed [&_svg]:size-3.5';
  const preview = serializeTable(t);

  return (
    <Modal
      open
      onClose={onCancel}
      width="max-w-5xl"
      title={editing ? 'Edit table' : 'Insert table'}
      description="Type in the cells, set each column's alignment, and add, move or remove rows and columns. Paste straight from Excel or Google Sheets. Cells can use Markdown like **bold**, `code`, links and colours."
      footer={
        <>
          {editing && (
            <Button variant="ghost" icon={<Trash2 />} className="mr-auto text-danger" onClick={() => onDone(null)}>
              Delete table
            </Button>
          )}
          <Button onClick={onCancel}>Cancel</Button>
          <Button variant="primary" onClick={() => onDone(t)} data-table-save>
            {editing ? 'Update table' : 'Insert table'}
          </Button>
        </>
      }
    >
      <div className="flex flex-wrap items-center gap-2 text-[13px]">
        <span className="text-muted">
          {cols} column{cols === 1 ? '' : 's'} · {t.rows.length} row{t.rows.length === 1 ? '' : 's'}
        </span>
        <span className="flex-1" />
        <Button size="sm" icon={<Plus />} onClick={() => addCol()} disabled={cols >= MAX_COLS}>
          Add column
        </Button>
        <Button size="sm" icon={<Plus />} onClick={() => addRow()} disabled={t.rows.length >= MAX_ROWS}>
          Add row
        </Button>
      </div>
      <div className="mt-3 max-h-[46vh] overflow-auto rounded-lg border border-line p-2" data-table-editor>
        <table className="border-separate border-spacing-1">
          <thead>
            <tr>
              {t.header.map((_, i) => (
                <th key={i} className="px-0.5 pb-1 font-normal">
                  <div className="flex items-center justify-between gap-0.5">
                    <span className="flex">
                      {(['left', 'center', 'right'] as const).map((a) => (
                        <button
                          key={a}
                          type="button"
                          className={clsx(mini, t.align[i] === a && 'bg-accent-soft text-accent-fg')}
                          aria-label={`Align column ${i + 1} ${a}`}
                          aria-pressed={t.align[i] === a}
                          title={`Align ${a}`}
                          onClick={() => setAlign(i, a)}
                        >
                          {a === 'left' ? <AlignLeft /> : a === 'center' ? <AlignCenter /> : <AlignRight />}
                        </button>
                      ))}
                    </span>
                    <span className="flex">
                      <button type="button" className={mini} aria-label={`Move column ${i + 1} left`} title="Move left" disabled={i === 0} onClick={() => moveCol(i, -1)}>
                        <ChevronLeft />
                      </button>
                      <button type="button" className={mini} aria-label={`Move column ${i + 1} right`} title="Move right" disabled={i === cols - 1} onClick={() => moveCol(i, 1)}>
                        <ChevronRight />
                      </button>
                      <button type="button" className={clsx(mini, 'hover:text-danger')} aria-label={`Delete column ${i + 1}`} title="Delete column" disabled={cols <= 1} onClick={() => removeCol(i)}>
                        <X />
                      </button>
                    </span>
                  </div>
                </th>
              ))}
              <th />
            </tr>
            <tr>
              {t.header.map((h, i) => (
                <th key={i} className="p-0">
                  <input
                    value={h}
                    aria-label={`Header ${i + 1}`}
                    data-cell={`-1:${i}`}
                    onChange={(e) => update((d) => (d.header[i] = e.target.value))}
                    onPaste={(e) => pasteGrid(e, -1, i)}
                    onKeyDown={(e) => onCellKey(e, -1, i)}
                    className={clsx(cell, 'bg-panel-2 font-semibold')}
                    style={{ textAlign: t.align[i] ?? 'left' }}
                  />
                </th>
              ))}
              <th />
            </tr>
          </thead>
          <tbody>
            {t.rows.map((r, ri) => (
              <tr key={ri}>
                {r.map((c, ci) => (
                  <td key={ci} className="p-0">
                    <input
                      value={c}
                      aria-label={`Row ${ri + 1}, column ${ci + 1}`}
                      data-cell={`${ri}:${ci}`}
                      onChange={(e) => update((d) => (d.rows[ri][ci] = e.target.value))}
                      onPaste={(e) => pasteGrid(e, ri, ci)}
                      onKeyDown={(e) => onCellKey(e, ri, ci)}
                      className={cell}
                      style={{ textAlign: t.align[ci] ?? 'left' }}
                    />
                  </td>
                ))}
                <td className="whitespace-nowrap pl-1">
                  <button type="button" className={mini} aria-label={`Move row ${ri + 1} up`} title="Move up" disabled={ri === 0} onClick={() => moveRow(ri, -1)}>
                    <ChevronUp />
                  </button>
                  <button type="button" className={mini} aria-label={`Move row ${ri + 1} down`} title="Move down" disabled={ri === t.rows.length - 1} onClick={() => moveRow(ri, 1)}>
                    <ChevronDown />
                  </button>
                  <button type="button" className={mini} aria-label={`Insert row below row ${ri + 1}`} title="Insert row below" onClick={() => addRow(ri + 1)}>
                    <Plus />
                  </button>
                  <button type="button" className={clsx(mini, 'hover:text-danger')} aria-label={`Delete row ${ri + 1}`} title="Delete row" onClick={() => removeRow(ri)}>
                    <X />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-4 mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-faint">Preview</p>
      <div className="max-h-56 overflow-auto rounded-lg border border-line bg-panel px-4 py-1" data-table-preview>
        <Markdown>{preview}</Markdown>
      </div>
    </Modal>
  );
}

/* ---------------------------------------------------------- formatting guide */

const GUIDE: [string, string][] = [
  ['# Heading 1 … #### Heading 4', 'Titles (a space after # is needed)'],
  ['**bold**  _italic_  ~~strike~~', 'Text styles'],
  ['`code`', 'Inline code'],
  ['{color:red}text{/color}', 'Text colour: red, orange, yellow, green, teal, blue, purple, pink, gray'],
  ['{bg:yellow}text{/bg}', 'Highlight with the same colours'],
  ['[text](https://…)  ![alt](https://…)', 'Link and image'],
  ['- item   1. item   - [ ] task', 'Lists (Enter continues, Tab / Shift+Tab nests)'],
  ['> quote', 'Quote'],
  ['> [!NOTE]  [!TIP]  [!IMPORTANT]  [!WARNING]  [!CAUTION]', 'Callout boxes (first line of a quote)'],
  ['```json … ```', 'Code block with highlighting language'],
  ['| A | B |  then  | --- | :-: |', 'Table (use the table button to edit visually)'],
  ['---', 'Divider'],
];

export function FormattingGuide({ open, onClose }: { open: boolean; onClose: () => void }) {
  const keys: [string, string][] = [
    [`${MOD}B`, 'Bold'],
    [`${MOD}I`, 'Italic'],
    [`${MOD}E`, 'Inline code'],
    [`${MOD}K`, 'Link'],
    [MAC ? '⇧⌘X' : 'Ctrl+Shift+X', 'Strikethrough'],
    [`${MOD_ALT}1 … 4 / ${MOD_ALT}0`, 'Heading level / normal text'],
    [MAC ? '⇧⌘8 / ⇧⌘7 / ⇧⌘9' : 'Ctrl+Shift+8 / 7 / 9', 'Bullets / numbers / checklist'],
    ['Tab / Shift+Tab', 'Indent / outdent'],
    [`${MOD}Z / ${MAC ? '⇧⌘Z' : 'Ctrl+Y'}`, 'Undo / redo'],
    [`${MOD}S`, 'Save'],
    ['Paste a link on selected text', 'Makes it a link'],
  ];
  return (
    <Modal open={open} onClose={onClose} title="Formatting guide" width="max-w-2xl" footer={<Button onClick={onClose}>Close</Button>}>
      <table className="w-full text-[13px]">
        <tbody>
          {GUIDE.map(([syntax, what]) => (
            <tr key={syntax} className="border-b border-line last:border-0">
              <td className="py-2 pr-4 align-top">
                <code className="whitespace-pre-wrap break-words font-mono text-[12px] text-accent-fg">{syntax}</code>
              </td>
              <td className="py-2 align-top text-muted">{what}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-5 mb-2 text-[11px] font-semibold uppercase tracking-wide text-faint">Keyboard shortcuts</p>
      <div className="grid gap-x-6 gap-y-1.5 text-[13px] sm:grid-cols-2">
        {keys.map(([k, what]) => (
          <div key={k} className="flex items-center justify-between gap-3">
            <span className="text-muted">{what}</span>
            <kbd className="rounded border border-line bg-panel-2 px-1.5 py-0.5 font-mono text-[11px]">{k}</kbd>
          </div>
        ))}
      </div>
    </Modal>
  );
}
