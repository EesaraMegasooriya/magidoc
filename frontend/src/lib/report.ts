/* Integration report for a collection: summary, per-folder progress, and every request with its status. */
import type { CollectionDetail, HttpMethod, IntegrationStatus } from '../types';
import { countByFolder, countStatuses, INTEGRATION_LABEL, integratedPercent, matchesStatus, statusOf, type StatusCounts, type StatusFilter } from './integration';
import { buildTree, type TreeNode } from './tree';

export interface ReportFolderRow {
  id: string;
  name: string;
  /** "External User / Quiz" */
  path: string;
  depth: number;
  counts: StatusCounts;
}

export interface ReportRequestRow {
  id: string;
  name: string;
  method: HttpMethod;
  url: string;
  status: IntegrationStatus | null;
  /** Folder path, '' for requests at the top of the collection. */
  folder: string;
}

export interface Report {
  collection: string;
  counts: StatusCounts;
  folders: ReportFolderRow[];
  requests: ReportRequestRow[];
}

/** Everything in tree order (folders first, then requests, like the sidebar). */
export function buildReport(detail: CollectionDetail): Report {
  const tree = buildTree(detail.folders, detail.requests);
  const byFolder = countByFolder(tree);
  const folders: ReportFolderRow[] = [];
  const requests: ReportRequestRow[] = [];

  const walk = (nodes: TreeNode[], trail: string[]) => {
    for (const n of nodes) {
      if (n.type === 'folder') {
        const path = [...trail, n.folder.name];
        folders.push({ id: n.folder.id, name: n.folder.name, path: path.join(' / '), depth: trail.length, counts: byFolder.get(n.folder.id)! });
        walk(n.children, path);
      } else {
        const r = n.request;
        requests.push({ id: r.id, name: r.name, method: r.method, url: r.url, status: statusOf(r), folder: trail.join(' / ') });
      }
    }
  };
  walk(tree, []);

  // Top-level requests first, then each folder's requests in tree order.
  requests.sort((a, b) => (a.folder === '' ? 0 : 1) - (b.folder === '' ? 0 : 1));
  return { collection: detail.collection.name, counts: countStatuses(detail.requests), folders, requests };
}

export function filterRequests(rows: ReportRequestRow[], filter: StatusFilter): ReportRequestRow[] {
  return rows.filter((r) => matchesStatus({ integrationStatus: r.status }, filter));
}

/** Requests grouped by folder, keeping report order. */
export function groupByFolder(rows: ReportRequestRow[]): { folder: string; rows: ReportRequestRow[] }[] {
  const groups: { folder: string; rows: ReportRequestRow[] }[] = [];
  for (const r of rows) {
    const last = groups[groups.length - 1];
    if (last && last.folder === r.folder) last.rows.push(r);
    else groups.push({ folder: r.folder, rows: [r] });
  }
  return groups;
}

export const statusText = (s: IntegrationStatus | null) => (s ? INTEGRATION_LABEL[s] : 'Not marked');

// ---------- CSV ----------

/**
 * One CSV cell. Quotes when needed, and neutralises spreadsheet formulas: a cell starting with = + - @ (or a tab /
 * carriage return) would run as a formula in Excel/Sheets, so it gets a leading apostrophe.
 */
export function csvCell(value: string): string {
  const v = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
}

export function toCsv(rows: ReportRequestRow[]): string {
  const lines = [['Folder', 'Request', 'Method', 'URL', 'Status']];
  for (const r of rows) lines.push([r.folder, r.name, r.method, r.url, statusText(r.status)]);
  // BOM so Excel opens UTF-8 (names like “Quiz”, Sinhala/Tamil text) correctly; CRLF per RFC 4180.
  return '﻿' + lines.map((l) => l.map(csvCell).join(',')).join('\r\n') + '\r\n';
}

// ---------- Markdown summary (paste into Slack, email, a PR or an issue) ----------

const mdCell = (s: string) => s.replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');

export function toMarkdown(report: Report, generatedAt: Date): string {
  const c = report.counts;
  const lines = [
    `## Integration report: ${mdCell(report.collection)}`,
    '',
    `**${c.INTEGRATED} of ${c.total} integrated (${integratedPercent(c)}%)** · ${c.IN_PROGRESS} integrating · ${c.NOT_STARTED} not yet · ${c.UNMARKED} not marked`,
    '',
    `_Generated ${generatedAt.toLocaleString()}_`,
  ];
  const top = report.folders.filter((f) => f.depth === 0);
  if (top.length) {
    lines.push('', '| Folder | Integrated | Integrating | Not yet | Not marked | Done |', '| --- | ---: | ---: | ---: | ---: | ---: |');
    for (const f of top) {
      const k = f.counts;
      lines.push(`| ${mdCell(f.name)} | ${k.INTEGRATED}/${k.total} | ${k.IN_PROGRESS} | ${k.NOT_STARTED} | ${k.UNMARKED} | ${k.total ? `${integratedPercent(k)}%` : '—'} |`);
    }
  }
  return lines.join('\n') + '\n';
}
