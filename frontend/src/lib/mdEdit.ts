/**
 * Markdown editing operations for the document editor. Each takes the text and the selection and returns the
 * smallest replacement to make ({from, to, text}) plus the selection afterwards, or null when nothing changes.
 * The editor applies it as one native "insert text" step, so ⌘Z / Ctrl+Z undoes it like typing.
 */

export interface Sel {
  value: string;
  start: number;
  end: number;
}

export interface Edit {
  from: number;
  to: number;
  text: string;
  selStart: number;
  selEnd: number;
}

/** Colours available for text colour and highlight. They map to theme-aware classes (md-color-*, md-bg-*). */
export const MD_COLORS = ['red', 'orange', 'yellow', 'green', 'teal', 'blue', 'purple', 'pink', 'gray'] as const;
export type MdColor = (typeof MD_COLORS)[number];

export const CALLOUTS = ['note', 'tip', 'important', 'warning', 'caution'] as const;
export type Callout = (typeof CALLOUTS)[number];

/* ------------------------------------------------------------------ helpers */

const lineStartAt = (v: string, i: number) => (i <= 0 ? 0 : v.lastIndexOf('\n', i - 1) + 1);
const lineEndAt = (v: string, i: number) => {
  const n = v.indexOf('\n', i);
  return n === -1 ? v.length : n;
};

/** The whole lines touched by the selection (a selection ending right after a newline doesn't take the next line). */
export function lineRange(v: string, start: number, end: number) {
  const from = lineStartAt(v, start);
  const e = end > start && v[end - 1] === '\n' ? end - 1 : end;
  return { from, to: lineEndAt(v, Math.max(e, from)) };
}

/** Whether position i is inside a fenced code block. */
function inCodeFence(v: string, i: number) {
  const fences = v.slice(0, lineStartAt(v, i)).match(/^ {0,3}(```|~~~)/gm);
  return (fences?.length ?? 0) % 2 === 1;
}

/** Replace whole lines and keep a caret at the end of the line, or select the whole block. */
function replaceLines(sel: Sel, from: number, to: number, text: string): Edit | null {
  if (sel.value.slice(from, to) === text) return null;
  const caretOnly = sel.start === sel.end && !text.includes('\n');
  return caretOnly
    ? { from, to, text, selStart: from + text.length, selEnd: from + text.length }
    : { from, to, text, selStart: from, selEnd: from + text.length };
}

/** Trim the selection to its non-blank part (so "**word** " is produced instead of "**word **", which breaks). */
function trimmed(sel: Sel) {
  let s = sel.start;
  let e = sel.end;
  while (s < e && /\s/.test(sel.value[s])) s++;
  while (e > s && /\s/.test(sel.value[e - 1])) e--;
  return { s, e };
}

/* ------------------------------------------------------------ inline styles */

/** Toggle an inline wrapper like **bold**, _italic_, ~~strike~~ or `code`. */
export function toggleWrap(sel: Sel, before: string, after: string, placeholder: string): Edit {
  const { value } = sel;
  const { s, e } = trimmed(sel);
  if (s === e) {
    // Nothing (or only spaces) selected: insert a placeholder at the caret and select it for typing over
    const at = sel.start;
    return { from: at, to: at, text: before + placeholder + after, selStart: at + before.length, selEnd: at + before.length + placeholder.length };
  }
  const inner = value.slice(s, e);
  // Already wrapped just outside the selection → unwrap
  if (s - before.length >= 0 && value.slice(s - before.length, s) === before && value.slice(e, e + after.length) === after) {
    return { from: s - before.length, to: e + after.length, text: inner, selStart: s - before.length, selEnd: s - before.length + inner.length };
  }
  // Selection includes the wrapper → unwrap
  if (inner.length >= before.length + after.length && inner.startsWith(before) && inner.endsWith(after)) {
    const un = inner.slice(before.length, inner.length - after.length);
    return { from: s, to: e, text: un, selStart: s, selEnd: s + un.length };
  }
  // Several lines: wrap each non-empty line (inline styles can't span paragraphs)
  if (inner.includes('\n')) {
    const text = inner
      .split('\n')
      .map((l) => {
        const m = /^(\s*)(.*?)(\s*)$/.exec(l)!;
        return m[2] ? m[1] + before + m[2] + after + m[3] : l;
      })
      .join('\n');
    return { from: s, to: e, text, selStart: s, selEnd: s + text.length };
  }
  return { from: s, to: e, text: before + inner + after, selStart: s + before.length, selEnd: s + before.length + inner.length };
}

/**
 * Text colour ({color:red}…{/color}) or highlight ({bg:yellow}…{/bg}). Re-colouring an already coloured selection
 * swaps the colour; name=null removes it.
 */
export function setMark(sel: Sel, kind: 'color' | 'bg', name: MdColor | null): Edit | null {
  const { value } = sel;
  const open = (n: string) => `{${kind}:${n}}`;
  const close = `{/${kind}}`;
  const openRe = new RegExp(`\\{${kind}:([a-z]+)\\}$`);
  const { s, e } = trimmed(sel);

  // Selection sits exactly inside a wrapper
  const pre = openRe.exec(value.slice(Math.max(0, s - 24), s));
  if (s < e && pre && value.startsWith(close, e)) {
    const oFrom = s - pre[0].length;
    const inner = value.slice(s, e);
    const text = name ? open(name) + inner + close : inner;
    const innerAt = oFrom + (name ? open(name).length : 0);
    return { from: oFrom, to: e + close.length, text, selStart: innerAt, selEnd: innerAt + inner.length };
  }
  const inner = value.slice(s, e);
  // Selection includes the wrapper
  const whole = new RegExp(`^\\{${kind}:[a-z]+\\}([\\s\\S]*)\\{/${kind}\\}$`).exec(inner);
  if (whole) {
    const text = name ? open(name) + whole[1] + close : whole[1];
    const innerAt = s + (name ? open(name).length : 0);
    return { from: s, to: e, text, selStart: innerAt, selEnd: innerAt + whole[1].length };
  }
  if (!name) {
    const text = inner.replace(new RegExp(`\\{${kind}:[a-z]+\\}|\\{/${kind}\\}`, 'g'), '');
    return text === inner ? null : { from: s, to: e, text, selStart: s, selEnd: s + text.length };
  }
  return toggleWrap(sel, open(name), close, kind === 'color' ? 'coloured text' : 'highlighted text');
}

/* ------------------------------------------------------------- block styles */

const HEADING = /^ {0,3}(#{1,6})(?:\s+|$)/;

/** Make the touched lines a heading of the given level (0 = normal text). Applying the same level again removes it. */
export function setHeading(sel: Sel, level: number): Edit | null {
  const { from, to } = lineRange(sel.value, sel.start, sel.end);
  const lines = sel.value.slice(from, to).split('\n');
  // "#Title" (no space) isn't a heading in Markdown; treat any leading #s as the marker so it gets fixed
  const strip = (l: string) => l.replace(/^ {0,3}#{1,6}\s*/, '');
  const levelOf = (l: string) => HEADING.exec(l)?.[1].length ?? 0;
  const filled = lines.filter((l) => l.trim());
  const target = level > 0 && filled.length > 0 && filled.every((l) => levelOf(l) === level) ? 0 : level;
  const out = lines.map((l) => (!l.trim() && lines.length > 1 ? l : target ? `${'#'.repeat(target)} ${strip(l)}` : strip(l)));
  return replaceLines(sel, from, to, out.join('\n'));
}

export type ListKind = 'ul' | 'ol' | 'task' | 'quote';
const LIST = /^(\s*)(?:([-*+] \[[ xX]\] )|([-*+] )|(\d{1,9}[.)] )|(> ?))/;

function parseLine(l: string) {
  const m = LIST.exec(l);
  if (!m) {
    const indent = /^\s*/.exec(l)![0];
    return { indent, kind: null as ListKind | null, rest: l.slice(indent.length) };
  }
  const kind: ListKind = m[2] ? 'task' : m[3] ? 'ul' : m[4] ? 'ol' : 'quote';
  return { indent: m[1], kind, rest: l.slice(m[0].length) };
}

/** Bulleted / numbered / checklist / quote on the touched lines; toggles off when they already are. */
export function toggleList(sel: Sel, kind: ListKind): Edit | null {
  const { from, to } = lineRange(sel.value, sel.start, sel.end);
  const lines = sel.value.slice(from, to).split('\n');
  const parsed = lines.map(parseLine);
  const filled = parsed.filter((p, i) => lines[i].trim());
  const off = filled.length > 0 && filled.every((p) => p.kind === kind);
  let n = 0;
  const out = parsed.map((p, i) => {
    if (!lines[i].trim()) return kind === 'quote' && !off && lines.length > 1 ? '>' : lines[i];
    if (off) return p.indent + p.rest;
    n++;
    const prefix = kind === 'ul' ? '- ' : kind === 'task' ? '- [ ] ' : kind === 'ol' ? `${n}. ` : '> ';
    return p.indent + prefix + p.rest;
  });
  return replaceLines(sel, from, to, out.join('\n'));
}

/** Indent (Tab) or outdent (Shift+Tab). A caret in plain text just inserts two spaces. */
export function indent(sel: Sel, dir: 1 | -1): Edit | null {
  const { value, start, end } = sel;
  const { from, to } = lineRange(value, start, end);
  const single = start === end;
  if (single && dir === 1 && !LIST.test(value.slice(from, to))) {
    return { from: start, to: end, text: '  ', selStart: start + 2, selEnd: start + 2 };
  }
  const lines = value.slice(from, to).split('\n');
  const out = lines.map((l) => (dir === 1 ? (l.trim() ? '  ' + l : l) : l.replace(/^( {1,2}|\t)/, '')));
  const text = out.join('\n');
  if (text === value.slice(from, to)) return null;
  if (single) {
    const delta = out[0].length - lines[0].length;
    const caret = Math.max(from, start + delta);
    return { from, to, text, selStart: caret, selEnd: caret };
  }
  return { from, to, text, selStart: from, selEnd: from + text.length };
}

/** Enter inside a list or quote continues it; Enter on an empty item ends the list. */
export function continueList(sel: Sel): Edit | null {
  const { value, start, end } = sel;
  if (start !== end || inCodeFence(value, start)) return null;
  const ls = lineStartAt(value, start);
  const le = lineEndAt(value, start);
  const m = /^(\s*)(?:([-*+]) \[[ xX]\] |([-*+]) |(\d{1,9})([.)]) |(>) ?)/.exec(value.slice(ls, start));
  if (!m) return null;
  const content = value.slice(ls + m[0].length, le);
  if (!content.trim()) {
    // End the list. Leave a blank line after it, or the next paragraph would be swallowed into the last item.
    const prevFilled = ls > 0 && value.slice(lineStartAt(value, ls - 1), ls - 1).trim() !== '';
    const text = prevFilled ? '\n' : '';
    return { from: ls, to: le, text, selStart: ls + text.length, selEnd: ls + text.length };
  }
  const next = m[2] ? `${m[2]} [ ] ` : m[3] ? `${m[3]} ` : m[4] ? `${Number(m[4]) + 1}${m[5]} ` : '> ';
  const text = '\n' + m[1] + next;
  return { from: start, to: start, text, selStart: start + text.length, selEnd: start + text.length };
}

/* ------------------------------------------------------------------ inserts */

/** Put a block on its own lines with a blank line around it. `select` is a [from, to] range inside the block. */
export function insertBlock(sel: Sel, block: string, select?: [number, number], replaceFrom = sel.start, replaceTo = sel.end): Edit {
  const before = sel.value.slice(0, replaceFrom);
  const after = sel.value.slice(replaceTo);
  const pre = !before ? '' : before.endsWith('\n\n') ? '' : before.endsWith('\n') ? '\n' : '\n\n';
  const post = !after ? '\n' : after.startsWith('\n\n') ? '' : after.startsWith('\n') ? '\n' : '\n\n';
  const text = pre + block + post;
  const base = replaceFrom + pre.length;
  // By default the caret goes to the start of the line after the block, ready to keep writing
  const [a, b] = select ?? [block.length + 1, block.length + 1];
  return { from: replaceFrom, to: replaceTo, text, selStart: base + a, selEnd: base + b };
}

export function insertLink(sel: Sel, image = false): Edit {
  const { s, e } = trimmed(sel);
  const picked = sel.value.slice(s, e);
  const bang = image ? '!' : '';
  if (/^https?:\/\/\S+$/.test(picked)) {
    const label = image ? 'image description' : 'link text';
    const text = `${bang}[${label}](${picked})`;
    return { from: s, to: e, text, selStart: s + bang.length + 1, selEnd: s + bang.length + 1 + label.length };
  }
  const label = picked || (image ? 'image description' : 'link text');
  const text = `${bang}[${label}](https://)`;
  const urlAt = s + bang.length + label.length + 3;
  return picked
    ? { from: s, to: e, text, selStart: urlAt, selEnd: urlAt + 8 }
    : { from: s, to: e, text, selStart: s + bang.length + 1, selEnd: s + bang.length + 1 + label.length };
}

/** Wrap the touched lines in a fenced code block (or insert an empty one). */
export function codeBlock(sel: Sel, lang = ''): Edit {
  if (sel.start === sel.end) return insertBlock(sel, '```' + lang + '\ncode\n```', [4 + lang.length, 8 + lang.length]);
  const { from, to } = lineRange(sel.value, sel.start, sel.end);
  const body = sel.value.slice(from, to);
  return insertBlock(sel, '```' + lang + '\n' + body + '\n```', [4 + lang.length, 4 + lang.length + body.length], from, to);
}

const CALLOUT_TEXT: Record<Callout, string> = {
  note: 'Useful information for readers.',
  tip: 'A helpful hint.',
  important: 'Key information readers need.',
  warning: 'Something that needs attention.',
  caution: 'A risk or negative outcome.',
};

/** GitHub-style alert: > [!NOTE] … (selected lines become its body). */
export function callout(sel: Sel, type: Callout): Edit {
  const head = `> [!${type.toUpperCase()}]\n`;
  if (sel.start === sel.end) {
    const body = CALLOUT_TEXT[type];
    return insertBlock(sel, `${head}> ${body}`, [head.length + 2, head.length + 2 + body.length]);
  }
  const { from, to } = lineRange(sel.value, sel.start, sel.end);
  const body = sel.value
    .slice(from, to)
    .split('\n')
    .map((l) => (l.trim() ? `> ${parseLine(l).kind === 'quote' ? parseLine(l).rest : l}` : '>'))
    .join('\n');
  return insertBlock(sel, head + body, [0, head.length + body.length], from, to);
}

export function divider(sel: Sel): Edit {
  return insertBlock(sel, '---');
}

/* ------------------------------------------------------------------- tables */

export type Align = 'left' | 'center' | 'right' | null;
export interface TableModel {
  header: string[];
  rows: string[][];
  align: Align[];
}

const DELIM_CELL = /^\s*:?-{1,}:?\s*$/;

function splitRow(line: string): string[] {
  let l = line.trim();
  if (l.startsWith('|')) l = l.slice(1);
  if (l.endsWith('|') && !l.endsWith('\\|')) l = l.slice(0, -1);
  const cells: string[] = [];
  let cur = '';
  for (let i = 0; i < l.length; i++) {
    if (l[i] === '\\' && l[i + 1] === '|') {
      cur += '\\|';
      i++;
    } else if (l[i] === '|') {
      cells.push(cur.trim());
      cur = '';
    } else cur += l[i];
  }
  cells.push(cur.trim());
  return cells;
}

export function parseTable(text: string): TableModel | null {
  const lines = text.split('\n').filter((l) => l.trim());
  if (lines.length < 2) return null;
  const header = splitRow(lines[0]);
  const delim = splitRow(lines[1]);
  if (!delim.length || !delim.every((c) => DELIM_CELL.test(c))) return null;
  const cols = header.length;
  const align: Align[] = header.map((_, i) => {
    const d = (delim[i] ?? '').trim();
    const l = d.startsWith(':');
    const r = d.endsWith(':');
    return l && r ? 'center' : r ? 'right' : l ? 'left' : null;
  });
  const rows = lines.slice(2).map((l) => {
    const c = splitRow(l).slice(0, cols);
    while (c.length < cols) c.push('');
    return c;
  });
  return { header, rows, align };
}

/** Cell text is kept on one line, with literal pipes escaped so they don't split the cell. */
const cleanCell = (c: string) => c.replace(/\r?\n/g, ' ').replace(/(^|[^\\])\|/g, '$1\\|').trim();

export function serializeTable(t: TableModel): string {
  const cols = Math.max(1, t.header.length);
  const header = Array.from({ length: cols }, (_, i) => cleanCell(t.header[i] ?? ''));
  const rows = t.rows.map((r) => Array.from({ length: cols }, (_, i) => cleanCell(r[i] ?? '')));
  const width = header.map((h, i) => Math.max(3, h.length, ...rows.map((r) => r[i].length)));
  const pad = (c: string, i: number) => {
    const w = width[i];
    if (t.align[i] === 'right') return c.padStart(w);
    if (t.align[i] === 'center') {
      const left = Math.floor((w - c.length) / 2);
      return (' '.repeat(left) + c).padEnd(w);
    }
    return c.padEnd(w);
  };
  const line = (cells: string[]) => `| ${cells.map(pad).join(' | ')} |`;
  const delim = width.map((w, i) => {
    const a = t.align[i];
    return a === 'center' ? ':' + '-'.repeat(w - 2) + ':' : a === 'right' ? '-'.repeat(w - 1) + ':' : a === 'left' ? ':' + '-'.repeat(w - 1) : '-'.repeat(w);
  });
  return [line(header), `| ${delim.join(' | ')} |`, ...rows.map(line)].join('\n');
}

/** The table around the caret, if any: its line range and parsed model. */
export function findTableAt(value: string, caret: number): { from: number; to: number; model: TableModel } | null {
  if (inCodeFence(value, caret)) return null;
  const lines = value.split('\n');
  let idx = value.slice(0, caret).split('\n').length - 1;
  const isRow = (l: string | undefined) => l !== undefined && l.trim() !== '' && l.includes('|');
  if (!isRow(lines[idx])) return null;
  let first = idx;
  while (isRow(lines[first - 1])) first--;
  let last = idx;
  while (isRow(lines[last + 1])) last++;
  const model = parseTable(lines.slice(first, last + 1).join('\n'));
  if (!model) return null;
  idx = 0;
  let from = 0;
  for (; idx < first; idx++) from += lines[idx].length + 1;
  let to = from;
  for (let i = first; i <= last; i++) to += lines[i].length + (i < last ? 1 : 0);
  return { from, to, model };
}

export function emptyTable(cols = 3, rows = 2): TableModel {
  return {
    header: Array.from({ length: cols }, (_, i) => `Column ${i + 1}`),
    rows: Array.from({ length: rows }, () => Array.from({ length: cols }, () => '')),
    align: Array.from({ length: cols }, () => null),
  };
}

/* -------------------------------------------------------------------- stats */

export function docStats(text: string) {
  const words = (text.match(/[\p{L}\p{N}][\p{L}\p{N}'’_-]*/gu) ?? []).length;
  return { words, chars: text.length, minutes: Math.max(1, Math.round(words / 220)) };
}
