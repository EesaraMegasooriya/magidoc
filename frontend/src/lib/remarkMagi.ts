import type { Blockquote, Nodes, Paragraph, Parent, Root, RootContent, Text } from 'mdast';
import { CALLOUTS, MD_COLORS } from './mdEdit';

/**
 * MagiDoc's Markdown extras (no raw HTML involved, so nothing unsafe can be injected):
 *  - {color:red}text{/color} and {bg:yellow}text{/bg}: text colour / highlight from a fixed palette
 *    (theme-aware CSS classes md-color-* / md-bg-*). Works across **bold**, links etc. within a paragraph.
 *  - GitHub-style callouts: a quote starting with [!NOTE], [!TIP], [!IMPORTANT], [!WARNING] or [!CAUTION].
 * Unknown colours and unmatched markers stay as plain text.
 */
export function remarkMagi() {
  return (tree: Root) => {
    walk(tree);
  };
}

const COLORS = new Set<string>(MD_COLORS);
const MARK = /\{(color|bg):([a-z]+)\}|\{\/(color|bg)\}/g;
type Kind = 'color' | 'bg';
type Tok = { node: RootContent } | { open: Kind; name: string; raw: string } | { close: Kind; raw: string };

const text = (value: string) => ({ type: 'text', value }) as Text;

function walk(node: Nodes) {
  if (node.type === 'blockquote') calloutify(node);
  if ('children' in node) {
    marks(node);
    for (const child of node.children) walk(child as Nodes);
  }
}

function marks(parent: Parent) {
  const tokens: Tok[] = [];
  let found = false;
  for (const child of parent.children) {
    if (child.type !== 'text' || !child.value.includes('{')) {
      tokens.push({ node: child });
      continue;
    }
    const v = child.value;
    let last = 0;
    for (const m of v.matchAll(MARK)) {
      const isOpen = !!m[1];
      if (isOpen && !COLORS.has(m[2])) continue; // unknown colour: leave as text
      found = true;
      if (m.index > last) tokens.push({ node: text(v.slice(last, m.index)) });
      tokens.push(isOpen ? { open: m[1] as Kind, name: m[2], raw: m[0] } : { close: m[3] as Kind, raw: m[0] });
      last = m.index + m[0].length;
    }
    if (last < v.length) tokens.push({ node: text(v.slice(last)) });
  }
  if (!found) return;

  const out: RootContent[] = [];
  const stack: { kind: Kind; name: string; raw: string; children: RootContent[] }[] = [];
  const top = () => (stack.length ? stack[stack.length - 1].children : out);
  for (const t of tokens) {
    if ('node' in t) top().push(t.node);
    else if ('open' in t) stack.push({ kind: t.open, name: t.name, raw: t.raw, children: [] });
    else if (stack.length && stack[stack.length - 1].kind === t.close) {
      const w = stack.pop()!;
      top().push({
        type: 'magiMark',
        children: w.children,
        data: { hName: 'span', hProperties: { className: [w.kind === 'color' ? `md-color-${w.name}` : `md-bg-${w.name}`] } },
      } as unknown as RootContent);
    } else top().push(text(t.raw));
  }
  // Unclosed markers: show them as typed
  while (stack.length) {
    const w = stack.pop()!;
    top().push(text(w.raw), ...w.children);
  }
  // Merge neighbouring text nodes
  const merged: RootContent[] = [];
  for (const n of out) {
    const prev = merged[merged.length - 1];
    if (n.type === 'text' && prev?.type === 'text') prev.value += n.value;
    else merged.push(n);
  }
  parent.children = merged as Parent['children'];
}

const TITLES: Record<string, string> = { note: 'Note', tip: 'Tip', important: 'Important', warning: 'Warning', caution: 'Caution' };
const CALLOUT_RE = new RegExp(`^\\[!(${CALLOUTS.join('|')})\\][^\\S\\n]*\\n?`, 'i');

function calloutify(q: Blockquote) {
  const first = q.children[0];
  if (first?.type !== 'paragraph') return;
  const lead = first.children[0];
  if (lead?.type !== 'text') return;
  const m = CALLOUT_RE.exec(lead.value);
  if (!m) return;
  const type = m[1].toLowerCase();
  lead.value = lead.value.slice(m[0].length);
  if (!lead.value) first.children.shift();
  // A line break right after the marker
  if (first.children[0]?.type === 'break') first.children.shift();
  if (!first.children.length) q.children.shift();
  q.data = { ...q.data, hProperties: { className: ['callout', `callout-${type}`] } };
  const title: Paragraph = { type: 'paragraph', children: [text(TITLES[type])], data: { hProperties: { className: ['callout-title'] } } };
  q.children.unshift(title);
}
