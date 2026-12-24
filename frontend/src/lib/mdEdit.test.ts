import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { Markdown } from '../components/Markdown';
import {
  callout,
  codeBlock,
  continueList,
  docStats,
  findTableAt,
  indent,
  insertBlock,
  insertLink,
  parseTable,
  serializeTable,
  setHeading,
  setMark,
  toggleList,
  toggleWrap,
  type Edit,
  type Sel,
} from './mdEdit';

/** Apply an edit and show the selection as [ ] (or | for a caret). */
function run(value: string, op: (s: Sel) => Edit | null) {
  const a = value.indexOf('[');
  const b = value.indexOf(']');
  const caret = value.indexOf('|');
  const sel: Sel =
    caret >= 0 && a < 0
      ? { value: value.replace('|', ''), start: caret, end: caret }
      : { value: value.replace('[', '').replace(']', ''), start: a, end: b - 1 };
  const e = op(sel);
  if (!e) return null;
  const out = sel.value.slice(0, e.from) + e.text + sel.value.slice(e.to);
  return e.selStart === e.selEnd ? out.slice(0, e.selStart) + '|' + out.slice(e.selStart) : out.slice(0, e.selStart) + '[' + out.slice(e.selStart, e.selEnd) + ']' + out.slice(e.selEnd);
}

const html = (md: string) => renderToStaticMarkup(createElement(Markdown, null, md));

describe('inline styles', () => {
  it('wraps, unwraps and inserts placeholders', () => {
    expect(run('say [hello] now', (s) => toggleWrap(s, '**', '**', 'bold'))).toBe('say **[hello]** now');
    expect(run('say **[hello]** now', (s) => toggleWrap(s, '**', '**', 'bold'))).toBe('say [hello] now');
    expect(run('say [**hello**] now', (s) => toggleWrap(s, '**', '**', 'bold'))).toBe('say [hello] now');
    expect(run('a |b', (s) => toggleWrap(s, '_', '_', 'italic'))).toBe('a _[italic]_b');
    expect(run('[hello ]x', (s) => toggleWrap(s, '**', '**', 'bold'))).toBe('**[hello]** x'); // no space inside markers
    expect(run('[one\n\ntwo]', (s) => toggleWrap(s, '~~', '~~', 'x'))).toBe('[~~one~~\n\n~~two~~]');
    expect(run('[**a**]', (s) => toggleWrap(s, '*', '*', 'x'))).toBe('[a]'.replace('a', '*a*')); // "*" toggles the outer pair
  });

  it('colours, recolours and removes colour', () => {
    expect(run('a [b] c', (s) => setMark(s, 'color', 'red'))).toBe('a {color:red}[b]{/color} c');
    expect(run('a {color:red}[b]{/color} c', (s) => setMark(s, 'color', 'blue'))).toBe('a {color:blue}[b]{/color} c');
    expect(run('a {color:red}[b]{/color} c', (s) => setMark(s, 'color', null))).toBe('a [b] c');
    expect(run('a [{bg:yellow}b{/bg}] c', (s) => setMark(s, 'bg', null))).toBe('a [b] c');
    expect(run('[x {color:red}y{/color} z]', (s) => setMark(s, 'color', null))).toBe('[x y z]');
    expect(run('plain [text]', (s) => setMark(s, 'color', null))).toBeNull();
  });

  it('links and images', () => {
    expect(run('see [docs]', (s) => insertLink(s))).toBe('see [docs]([https://])');
    expect(run('[https://x.io]', (s) => insertLink(s))).toBe('[[link text]](https://x.io)');
    expect(run('|', (s) => insertLink(s, true))).toBe('![[image description]](https://)');
  });
});

describe('blocks', () => {
  it('headings: set, change, toggle off, and fix "#Title" without a space', () => {
    expect(run('#Conference Create Form|', (s) => setHeading(s, 1))).toBe('# Conference Create Form|');
    expect(run('Title|', (s) => setHeading(s, 2))).toBe('## Title|');
    expect(run('## Title|', (s) => setHeading(s, 3))).toBe('### Title|');
    expect(run('## Title|', (s) => setHeading(s, 2))).toBe('Title|');
    expect(run('## Title|', (s) => setHeading(s, 0))).toBe('Title|');
    expect(run('|', (s) => setHeading(s, 1))).toBe('# |');
  });

  it('lists: bullets, numbers, checklists, quotes, toggling and switching', () => {
    expect(run('[a\nb\n\nc]', (s) => toggleList(s, 'ol'))).toBe('[1. a\n2. b\n\n3. c]');
    expect(run('[- a\n- b]', (s) => toggleList(s, 'ul'))).toBe('[a\nb]');
    expect(run('[- a\n- b]', (s) => toggleList(s, 'task'))).toBe('[- [ ] a\n- [ ] b]');
    expect(run('x|', (s) => toggleList(s, 'quote'))).toBe('> x|');
    expect(run('  [a]', (s) => toggleList(s, 'ul'))).toBe('[  - a]');
  });

  it('Enter continues lists and ends them on an empty item; not inside code', () => {
    expect(run('- a|', continueList)).toBe('- a\n- |');
    expect(run('9. a|', continueList)).toBe('9. a\n10. |');
    const v = '  - [x] a';
    const e = continueList({ value: v, start: v.length, end: v.length })!;
    expect(v.slice(0, e.from) + e.text).toBe('  - [x] a\n  - [ ] ');
    expect(e.selStart).toBe(e.from + e.text.length);
    expect(run('> a|', continueList)).toBe('> a\n> |');
    expect(run('- a\n- |', continueList)).toBe('- a\n\n|');
    expect(run('- |', continueList)).toBe('|');
    expect(run('```\n- a|', continueList)).toBeNull();
    expect(run('plain|', continueList)).toBeNull();
  });

  it('Tab / Shift+Tab', () => {
    expect(run('ab|', (s) => indent(s, 1))).toBe('ab  |');
    expect(run('- a|', (s) => indent(s, 1))).toBe('  - a|');
    expect(run('  - a|', (s) => indent(s, -1))).toBe('- a|');
    expect(run('[a\nb]', (s) => indent(s, 1))).toBe('[  a\n  b]');
    expect(run('a|', (s) => indent(s, -1))).toBeNull();
  });

  it('blocks get blank lines around them', () => {
    expect(run('text|', (s) => insertBlock(s, '---'))).toBe('text\n\n---\n|');
    expect(run('a\n\n|\n\nb', (s) => insertBlock(s, '---'))).toBe('a\n\n---\n|\nb');
    expect(run('|', (s) => codeBlock(s, 'json'))).toBe('```json\n[code]\n```\n');
    expect(run('x\n[a\nb]', (s) => codeBlock(s))).toBe('x\n\n```\n[a\nb]\n```\n');
    expect(run('[Be careful]', (s) => callout(s, 'warning'))).toBe('[> [!WARNING]\n> Be careful]\n');
  });
});

describe('tables', () => {
  const md = '| Name | Type |\n| :--- | ---: |\n| id | `a\\|b` |\n| x |';
  it('parses, pads short rows and keeps escaped pipes', () => {
    expect(parseTable(md)).toEqual({ header: ['Name', 'Type'], align: ['left', 'right'], rows: [['id', '`a\\|b`'], ['x', '']] });
    expect(parseTable('| a |\n| b |')).toBeNull();
  });
  it('serializes aligned, escaping pipes and newlines', () => {
    const out = serializeTable({ header: ['A', 'Bee'], align: ['center', null], rows: [['x|y', 'line1\nline2']] });
    expect(out).toBe('|  A   | Bee         |\n| :--: | ----------- |\n| x\\|y | line1 line2 |');
    expect(parseTable(out)!.rows[0]).toEqual(['x\\|y', 'line1 line2']);
  });
  it('finds the table around the caret', () => {
    const doc = 'intro\n\n' + md + '\n\nafter';
    const at = findTableAt(doc, doc.indexOf('id'));
    expect(at && doc.slice(at.from, at.to)).toBe(md);
    expect(findTableAt(doc, 2)).toBeNull();
  });
});

describe('rendering extras', () => {
  it('colours and highlights, across bold, with unknown colours left alone', () => {
    expect(html('a {color:red}b **c**{/color} d')).toContain('<span class="md-color-red">b <strong>c</strong></span>');
    expect(html('{bg:yellow}hi{/bg}')).toContain('<span class="md-bg-yellow">hi</span>');
    expect(html('{color:evil}x{/color}')).toContain('{color:evil}x{/color}');
    expect(html('{color:red}open')).toContain('{color:red}open');
    expect(html('`{color:red}code{/color}`')).toContain('<code>{color:red}code{/color}</code>');
    expect(html('# {color:blue}Title{/color}')).toContain('<h1><span class="md-color-blue">Title</span></h1>');
    expect(html('| a |\n| - |\n| {color:green}ok{/color} |')).toContain('<span class="md-color-green">ok</span>');
  });
  it('callouts', () => {
    const out = html('> [!WARNING]\n> Be **careful**');
    expect(out).toContain('<blockquote class="callout callout-warning">');
    expect(out).toContain('<p class="callout-title">Warning</p>');
    expect(out).toContain('Be <strong>careful</strong>');
    expect(out).not.toContain('[!WARNING]');
    expect(html('> just a quote')).toContain('<blockquote>');
  });
  it('word count', () => {
    expect(docStats('Hello world, it’s me')).toEqual({ words: 4, chars: 20, minutes: 1 });
  });
});
