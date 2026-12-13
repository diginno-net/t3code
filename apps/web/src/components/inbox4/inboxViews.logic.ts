import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { msg } from "gt-react";

import {
  hasUnseenCompletion,
  resolveThreadListStatus,
} from "@t3tools/client-runtime/state/thread-status";

/** What a thread asks of the user, in the order the page lists them. */
export type InboxBucket = "needs" | "working" | "unread" | "read";
export type InboxView = "list" | "projects" | "table" | "board";

export const INBOX_BUCKETS: readonly InboxBucket[] = ["needs", "working", "unread", "read"];
export const INBOX_VIEWS: readonly InboxView[] = ["list", "projects", "table", "board"];

export const INBOX_BUCKET_LABEL: Record<InboxBucket, string> = {
  needs: msg("Needs you"),
  working: msg("Working"),
  unread: msg("Finished, unread"),
  read: msg("Seen"),
};

export const INBOX_VIEW_LABEL: Record<InboxView, string> = {
  list: msg("List"),
  projects: msg("Projects"),
  table: msg("Table"),
  board: msg("Board"),
};

/** Seen rows a list shows before "Show more"; older threads stay one search away. */
export const INBOX_READ_PAGE = 30;
/** Rows per project card, most urgent first. */
export const INBOX_CARD_ROWS = 5;
/** Project chips shown, busiest first. */
const INBOX_CHIP_LIMIT = 10;

export interface InboxRow {
  readonly key: string;
  readonly thread: EnvironmentThreadShell;
  readonly bucket: InboxBucket;
  readonly projectKey: string;
  readonly updatedMs: number;
}

export interface InboxProjectCard {
  readonly projectKey: string;
  readonly rows: readonly InboxRow[];
  readonly counts: Record<InboxBucket, number>;
}

/**
 * A waiting request, a question, a guest request or a failed run needs the
 * user; a live run is working; a finished run the user has not opened is
 * unread; everything else is seen.
 */
export function inboxBucketOf(thread: EnvironmentThreadShell): InboxBucket {
  const status = resolveThreadListStatus(thread);
  switch (status) {
    case "approval":
    case "input":
    case "request":
    case "failed":
    case "limited":
      return "needs";
    case "preparing":
    case "working":
    case "waiting":
    case "connecting":
    case "reconnecting":
      return "working";
    case "offline":
    case "ready":
      return hasUnseenCompletion(thread) ? "unread" : "read";
  }
}

function inboxThreadKey(thread: Pick<EnvironmentThreadShell, "environmentId" | "id">) {
  return `${thread.environmentId}:${thread.id}`;
}

export function inboxProjectKey(
  thread: Pick<EnvironmentThreadShell, "environmentId" | "projectId">,
) {
  return `${thread.environmentId}:${thread.projectId}`;
}

/** Unarchived threads as rows, newest activity first. */
export function buildInboxRows(threads: ReadonlyArray<EnvironmentThreadShell>): InboxRow[] {
  const rows: InboxRow[] = [];
  for (const thread of threads) {
    if (thread.archivedAt !== null) continue;
    rows.push({
      key: inboxThreadKey(thread),
      thread,
      bucket: inboxBucketOf(thread),
      projectKey: inboxProjectKey(thread),
      updatedMs: Date.parse(thread.updatedAt) || 0,
    });
  }
  return rows.toSorted((left, right) => right.updatedMs - left.updatedMs);
}

function emptyBucketCounts(): Record<InboxBucket, number> {
  return { needs: 0, working: 0, unread: 0, read: 0 };
}

export function countBuckets(rows: readonly InboxRow[]): Record<InboxBucket, number> {
  const counts = emptyBucketCounts();
  for (const row of rows) counts[row.bucket] += 1;
  return counts;
}

/** Rows split by bucket, keeping only the chosen project and bucket. */
export function groupInboxRows(
  rows: readonly InboxRow[],
  filter: { readonly projectKey: string | null; readonly bucket: InboxBucket | null },
): Record<InboxBucket, InboxRow[]> {
  const groups: Record<InboxBucket, InboxRow[]> = { needs: [], working: [], unread: [], read: [] };
  for (const row of rows) {
    if (filter.projectKey !== null && row.projectKey !== filter.projectKey) continue;
    if (filter.bucket !== null && row.bucket !== filter.bucket) continue;
    groups[row.bucket].push(row);
  }
  return groups;
}

/** One card per project; projects with waiting, then running, then unread work lead. */
export function buildProjectCards(rows: readonly InboxRow[]): InboxProjectCard[] {
  const byProject = new Map<string, InboxRow[]>();
  for (const row of rows) {
    const list = byProject.get(row.projectKey);
    if (list === undefined) byProject.set(row.projectKey, [row]);
    else list.push(row);
  }
  const weight: Record<InboxBucket, number> = { needs: 1000, working: 100, unread: 10, read: 0 };
  const rank = (row: InboxRow) => INBOX_BUCKETS.indexOf(row.bucket);
  return [...byProject.entries()]
    .map(([projectKey, list]) => ({
      projectKey,
      rows: list.toSorted(
        (left, right) => rank(left) - rank(right) || right.updatedMs - left.updatedMs,
      ),
      counts: countBuckets(list),
    }))
    .toSorted((left, right) => {
      const score = (card: InboxProjectCard) =>
        INBOX_BUCKETS.reduce((sum, bucket) => sum + card.counts[bucket] * weight[bucket], 0);
      return (
        score(right) - score(left) ||
        (right.rows[0]?.updatedMs ?? 0) - (left.rows[0]?.updatedMs ?? 0)
      );
    });
}

/** Project chips: projects with open work first, then by thread count. */
export function rankProjectChips(
  rows: readonly InboxRow[],
): { readonly projectKey: string; readonly open: number }[] {
  const open = new Map<string, number>();
  const total = new Map<string, number>();
  for (const row of rows) {
    total.set(row.projectKey, (total.get(row.projectKey) ?? 0) + 1);
    if (row.bucket !== "read") open.set(row.projectKey, (open.get(row.projectKey) ?? 0) + 1);
  }
  return [...total.keys()]
    .toSorted(
      (left, right) =>
        (open.get(right) ?? 0) - (open.get(left) ?? 0) ||
        (total.get(right) ?? 0) - (total.get(left) ?? 0),
    )
    .slice(0, INBOX_CHIP_LIMIT)
    .map((projectKey) => ({ projectKey, open: open.get(projectKey) ?? 0 }));
}

function foldForSearch(text: string): string {
  return text
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .toLowerCase();
}

/**
 * Whether every word of the query appears in the row's project name, project
 * folder, thread title or branch, ignoring case and Vietnamese diacritics.
 */
export function matchesInboxQuery(
  row: InboxRow,
  project: { readonly title: string; readonly workspaceRoot: string } | undefined,
  query: string,
): boolean {
  const words = foldForSearch(query).split(/\s+/).filter(Boolean);
  if (words.length === 0) return true;
  const haystack = foldForSearch(
    [project?.title, project?.workspaceRoot, row.thread.title, row.thread.branch]
      .filter(Boolean)
      .join(" "),
  );
  return words.every((word) => haystack.includes(word));
}

/** The next selection for a J/K or arrow press over the visible rows. */
export function stepSelection(
  keys: readonly string[],
  current: string | null,
  step: 1 | -1,
): string | null {
  if (keys.length === 0) return null;
  const index = current === null ? -1 : keys.indexOf(current);
  if (index === -1) return keys[0] ?? null;
  return keys[Math.max(0, Math.min(keys.length - 1, index + step))] ?? null;
}
