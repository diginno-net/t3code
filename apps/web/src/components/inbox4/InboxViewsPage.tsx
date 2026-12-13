import type { EnvironmentProject } from "@t3tools/client-runtime/state/models";
import { useNavigate, useRouter } from "@tanstack/react-router";
import { T, useGT, useMessages, Var } from "gt-react";
import { useEffect, useRef, useState } from "react";

import { ProjectFavicon } from "~/components/ProjectFavicon";
import { resolveThreadStatusPill } from "~/components/Sidebar.logic";
import { ThreadRowLeadingStatus } from "~/components/ThreadStatusIndicators";
import { WorkspaceBreadcrumb, WorkspaceBreadcrumbItem } from "~/components/WorkspaceBreadcrumb";
import { WorkspacePageContainer } from "~/components/WorkspacePageContainer";
import { WorkspacePageHeader } from "~/components/WorkspacePageHeader";
import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "~/components/ui/empty";
import { Kbd } from "~/components/ui/kbd";
import { SidebarInset } from "~/components/ui/sidebar";
import { Toggle, ToggleGroup } from "~/components/ui/toggle-group";
import { isCommandPaletteOpen } from "~/commandPaletteBus";
import { isElectron } from "~/env";
import { useNowMinute } from "~/hooks/useNowMinute";
import { cn } from "~/lib/utils";
import { workspaceAreaProps } from "~/lib/workspaceFocus";
import { useProjects, useQuietThreadShells } from "~/state/entities";
import { formatRelativeTimeLabel } from "~/timestampFormat";

import {
  buildInboxRows,
  buildProjectCards,
  countBuckets,
  groupInboxRows,
  INBOX_BUCKET_LABEL,
  INBOX_BUCKETS,
  INBOX_CARD_ROWS,
  INBOX_READ_PAGE,
  INBOX_VIEW_LABEL,
  INBOX_VIEWS,
  inboxProjectKey,
  matchesInboxQuery,
  rankProjectChips,
  stepSelection,
  type InboxBucket,
  type InboxRow,
  type InboxView,
} from "./inboxViews.logic";

const VIEW_STORAGE_KEY = "t3code:inbox4:view";

/** The colour of each bucket's heading mark, from the sidebar's status palette. */
const BUCKET_DOT_CLASS: Record<InboxBucket, string> = {
  needs: "bg-amber-500 dark:bg-amber-300/90",
  working: "bg-sky-500 dark:bg-sky-300/80",
  unread: "bg-teal-500 dark:bg-teal-300/90",
  read: "bg-muted-foreground/40",
};

function readStoredView(): InboxView {
  const stored = globalThis.localStorage?.getItem(VIEW_STORAGE_KEY);
  return INBOX_VIEWS.find((view) => view === stored) ?? "list";
}

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return (
    target.isContentEditable ||
    target.tagName === "INPUT" ||
    target.tagName === "TEXTAREA" ||
    target.tagName === "SELECT"
  );
}

function BucketDot({ bucket }: { bucket: InboxBucket }) {
  return (
    <span aria-hidden className={cn("size-1.5 shrink-0 rounded-full", BUCKET_DOT_CLASS[bucket])} />
  );
}

/**
 * The sidebar's status for a row; rows the sidebar shows no pill for (a seen
 * failure, for one) still name their bucket unless they are plainly seen.
 */
function RowStatus({ row }: { row: InboxRow }) {
  const messages = useMessages();
  if (resolveThreadStatusPill({ thread: row.thread }) !== null) {
    return <ThreadRowLeadingStatus thread={row.thread} />;
  }
  if (row.bucket === "read") return null;
  return (
    <span className="inline-flex shrink-0 items-center gap-1 text-3xs text-muted-foreground">
      <BucketDot bucket={row.bucket} />
      <span className="hidden md:inline">{messages(INBOX_BUCKET_LABEL[row.bucket])}</span>
    </span>
  );
}

function ProjectLabel({
  project,
  fallback,
}: {
  project: EnvironmentProject | undefined;
  fallback: string;
}) {
  return (
    <span className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
      {project ? <ProjectFavicon project={project} className="size-3.5 shrink-0" /> : null}
      <span className="truncate">{project?.title ?? fallback}</span>
    </span>
  );
}

/**
 * Every thread in one page, by what it needs from the user: List, Projects,
 * Table and Board views over the same rows, status tiles and project chips that
 * filter them, and page keys. A click opens the thread.
 */
export function InboxViewsPage() {
  const gt = useGT();
  const messages = useMessages();
  const navigate = useNavigate();
  const router = useRouter();
  const searchRef = useRef<HTMLInputElement>(null);
  const threads = useQuietThreadShells();
  const projects = useProjects();
  const nowMs = Date.parse(`${useNowMinute()}:00.000Z`);

  const [view, setView] = useState<InboxView>(readStoredView);
  const [bucketFilter, setBucketFilter] = useState<InboxBucket | null>(null);
  const [projectFilter, setProjectFilter] = useState<string | null>(null);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [readLimit, setReadLimit] = useState(INBOX_READ_PAGE);
  const [query, setQuery] = useState("");

  const projectByKey = new Map(
    projects.map((project) => [
      inboxProjectKey({ environmentId: project.environmentId, projectId: project.id }),
      project,
    ]),
  );
  const noProject = gt`No project`;
  const projectTitle = (key: string) => projectByKey.get(key)?.title ?? noProject;

  const allRows = buildInboxRows(threads);
  const rows =
    query.trim() === ""
      ? allRows
      : allRows.filter((row) => matchesInboxQuery(row, projectByKey.get(row.projectKey), query));
  const scopedRows =
    projectFilter === null ? rows : rows.filter((row) => row.projectKey === projectFilter);
  const counts = countBuckets(scopedRows);
  const chips = rankProjectChips(rows);
  const groups = groupInboxRows(rows, { projectKey: projectFilter, bucket: bucketFilter });
  const visibleRead = groups.read.slice(0, readLimit);
  const ordered = [...groups.needs, ...groups.working, ...groups.unread, ...visibleRead];

  const openRow = (row: InboxRow) => {
    void navigate({
      to: "/$environmentId/$threadId",
      params: { environmentId: row.thread.environmentId, threadId: row.thread.id },
    });
  };
  const closePage = () => {
    if (router.history.canGoBack()) router.history.back();
    else void navigate({ to: "/" });
  };
  const changeView = (next: InboxView) => {
    setView(next);
    globalThis.localStorage?.setItem(VIEW_STORAGE_KEY, next);
  };

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- window keydown listener for the page keys while the page is mounted
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;
      if (isTypingTarget(event.target) || isCommandPaletteOpen()) return;
      const key = event.key.toLowerCase();
      if (key === "/") {
        event.preventDefault();
        searchRef.current?.focus();
        return;
      }
      const viewIndex = ["1", "2", "3", "4"].indexOf(key);
      if (viewIndex !== -1) {
        changeView(INBOX_VIEWS[viewIndex] ?? "list");
      } else if (
        key === "j" ||
        key === "k" ||
        event.key === "ArrowDown" ||
        event.key === "ArrowUp"
      ) {
        const next = stepSelection(
          ordered.map((row) => row.key),
          selectedKey,
          key === "j" || event.key === "ArrowDown" ? 1 : -1,
        );
        if (next === null) return;
        setSelectedKey(next);
        requestAnimationFrame(() => {
          document
            .querySelector(`[data-inbox-row="${CSS.escape(next)}"]`)
            ?.scrollIntoView({ block: "nearest" });
        });
      } else if (event.key === "Enter" && selectedKey !== null) {
        const row = ordered.find((item) => item.key === selectedKey);
        if (row === undefined) return;
        openRow(row);
      } else if (event.key === "Escape" && selectedKey !== null) {
        setSelectedKey(null);
      } else if (event.key === "Escape") {
        closePage();
      } else {
        return;
      }
      event.preventDefault();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });

  const age = (row: InboxRow) => formatRelativeTimeLabel(row.thread.updatedAt, nowMs, messages);
  const rowState = (row: InboxRow) => ({
    "data-inbox-row": row.key,
    "aria-current": selectedKey === row.key ? ("true" as const) : undefined,
    onClick: () => openRow(row),
  });
  const rowSurface = (row: InboxRow) =>
    selectedKey === row.key ? "bg-accent" : "hover:bg-accent/60";

  const groupHeading = (bucket: InboxBucket, count: number) => (
    <h2 className="flex items-center gap-2 px-3 text-xs font-medium text-muted-foreground">
      <BucketDot bucket={bucket} />
      <span>{messages(INBOX_BUCKET_LABEL[bucket])}</span>
      <span className="tabular-nums">{count}</span>
    </h2>
  );

  const listView = (
    <div className="flex flex-col gap-5">
      {INBOX_BUCKETS.map((bucket) => {
        const bucketRows = bucket === "read" ? visibleRead : groups[bucket];
        if (bucketRows.length === 0) return null;
        return (
          <section key={bucket} className="flex flex-col gap-1">
            {groupHeading(bucket, groups[bucket].length)}
            {bucketRows.map((row) => (
              <button
                key={row.key}
                type="button"
                {...rowState(row)}
                className={cn(
                  "flex w-full items-center gap-3 rounded-md px-3 py-2 text-left [content-visibility:auto] [contain-intrinsic-block-size:52px]",
                  rowSurface(row),
                )}
              >
                <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span
                    className={cn(
                      "truncate text-sm",
                      row.bucket === "read"
                        ? "text-muted-foreground"
                        : "font-medium text-foreground",
                    )}
                  >
                    {row.thread.title}
                  </span>
                  <span className="flex min-w-0 items-center gap-3">
                    <ProjectLabel project={projectByKey.get(row.projectKey)} fallback={noProject} />
                    {row.thread.branch ? (
                      <span className="truncate font-mono text-xs text-muted-foreground/80">
                        {row.thread.branch}
                      </span>
                    ) : null}
                  </span>
                </span>
                <RowStatus row={row} />
                <span className="w-14 shrink-0 text-right text-xs tabular-nums text-muted-foreground">
                  {age(row)}
                </span>
              </button>
            ))}
            {bucket === "read" && groups.read.length > readLimit ? (
              <Button
                variant="ghost"
                size="compact"
                className="self-start"
                onClick={() => setReadLimit(readLimit + INBOX_READ_PAGE)}
              >
                <T>
                  Show <Var>{groups.read.length - readLimit}</Var> more
                </T>
              </Button>
            ) : null}
          </section>
        );
      })}
    </div>
  );

  const projectsView = (
    <div className="grid grid-cols-1 items-start gap-3 md:grid-cols-2 xl:grid-cols-3">
      {buildProjectCards(ordered).map((card) => {
        const project = projectByKey.get(card.projectKey);
        return (
          <section
            key={card.projectKey}
            className="flex flex-col overflow-hidden rounded-lg border border-border bg-card"
          >
            <div className="flex items-center gap-2 border-b border-border px-3 py-2.5">
              {project ? <ProjectFavicon project={project} className="size-4 shrink-0" /> : null}
              <span className="min-w-0 flex-1 truncate text-sm font-medium">
                {projectTitle(card.projectKey)}
              </span>
              {INBOX_BUCKETS.filter((bucket) => bucket !== "read" && card.counts[bucket] > 0).map(
                (bucket) => (
                  <span
                    key={bucket}
                    className="flex items-center gap-1 text-xs tabular-nums text-muted-foreground"
                    aria-label={messages(INBOX_BUCKET_LABEL[bucket])}
                  >
                    <BucketDot bucket={bucket} />
                    {card.counts[bucket]}
                  </span>
                ),
              )}
            </div>
            <div className="flex flex-col p-1">
              {card.rows.slice(0, INBOX_CARD_ROWS).map((row) => (
                <button
                  key={row.key}
                  type="button"
                  {...rowState(row)}
                  className={cn(
                    "flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left",
                    rowSurface(row),
                  )}
                >
                  <span
                    className={cn(
                      "min-w-0 flex-1 truncate text-sm",
                      row.bucket === "read" ? "text-muted-foreground" : "font-medium",
                    )}
                  >
                    {row.thread.title}
                  </span>
                  {row.bucket === "read" ? (
                    <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
                      {age(row)}
                    </span>
                  ) : (
                    <RowStatus row={row} />
                  )}
                </button>
              ))}
              {card.rows.length > INBOX_CARD_ROWS ? (
                <span className="px-2 py-1.5 text-xs text-muted-foreground">
                  <T>
                    <Var>{card.rows.length - INBOX_CARD_ROWS}</Var> more threads
                  </T>
                </span>
              ) : null}
            </div>
          </section>
        );
      })}
    </div>
  );

  const tableView = (
    <div className="overflow-hidden rounded-lg border border-border">
      <table className="w-full table-fixed text-sm">
        <thead>
          <tr className="border-b border-border text-left text-xs text-muted-foreground">
            <th className="w-36 px-3 py-2 font-medium">
              <T>Status</T>
            </th>
            <th className="w-48 px-3 py-2 font-medium">
              <T>Project</T>
            </th>
            <th className="px-3 py-2 font-medium">
              <T>Thread</T>
            </th>
            <th className="w-40 px-3 py-2 font-medium">
              <T>Branch</T>
            </th>
            <th className="w-24 px-3 py-2 text-right font-medium">
              <T>Updated</T>
            </th>
          </tr>
        </thead>
        <tbody>
          {ordered.map((row) => (
            <tr
              key={row.key}
              {...rowState(row)}
              className={cn(
                "cursor-pointer border-b border-border/60 last:border-b-0",
                rowSurface(row),
              )}
            >
              <td className="px-3 py-2">
                <span className="flex items-center gap-2">
                  <BucketDot bucket={row.bucket} />
                  <span className="truncate text-xs text-muted-foreground">
                    {messages(INBOX_BUCKET_LABEL[row.bucket])}
                  </span>
                </span>
              </td>
              <td className="px-3 py-2">
                <ProjectLabel project={projectByKey.get(row.projectKey)} fallback={noProject} />
              </td>
              <td
                className={cn(
                  "truncate px-3 py-2",
                  row.bucket === "read" ? "text-muted-foreground" : "font-medium",
                )}
              >
                {row.thread.title}
              </td>
              <td className="truncate px-3 py-2 font-mono text-xs text-muted-foreground">
                {row.thread.branch ?? ""}
              </td>
              <td className="px-3 py-2 text-right text-xs tabular-nums text-muted-foreground">
                {age(row)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );

  const boardView = (
    <div className="grid grid-cols-1 items-start gap-3 md:grid-cols-2 xl:grid-cols-4">
      {INBOX_BUCKETS.map((bucket) => {
        const bucketRows = bucket === "read" ? groups.read.slice(0, 12) : groups[bucket];
        return (
          <section key={bucket} className="flex flex-col gap-1.5 rounded-lg bg-muted/50 p-2">
            <div className="pb-1">{groupHeading(bucket, groups[bucket].length)}</div>
            {bucketRows.map((row) => (
              <button
                key={row.key}
                type="button"
                {...rowState(row)}
                className={cn(
                  "flex w-full flex-col gap-1.5 rounded-md border border-border bg-card p-2.5 text-left transition-shadow hover:shadow-sm",
                  selectedKey === row.key && "ring-2 ring-ring",
                )}
              >
                <ProjectLabel project={projectByKey.get(row.projectKey)} fallback={noProject} />
                <span className="text-sm font-medium leading-snug">{row.thread.title}</span>
                <span className="flex items-center justify-between gap-2">
                  <RowStatus row={row} />
                  <span className="text-xs tabular-nums text-muted-foreground">{age(row)}</span>
                </span>
              </button>
            ))}
          </section>
        );
      })}
    </div>
  );

  return (
    <SidebarInset
      {...workspaceAreaProps("inbox4", 1)}
      className="h-dvh min-h-0 overflow-hidden overscroll-y-none"
    >
      <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-background">
        <WorkspacePageHeader electron={isElectron} className="relative bg-background">
          <WorkspaceBreadcrumb ariaLabel={gt`Inbox breadcrumb`}>
            <WorkspaceBreadcrumbItem current>
              <h1 className="truncate">
                <T context="page title, every thread by what it needs">Inbox</T>
              </h1>
            </WorkspaceBreadcrumbItem>
          </WorkspaceBreadcrumb>
          <div className="min-w-0 flex-1" />
          <ToggleGroup
            aria-label={gt`Inbox view`}
            className="[-webkit-app-region:no-drag]"
            value={[view]}
            onValueChange={(next) => {
              const value = INBOX_VIEWS.find((item) => item === next[0]);
              if (value !== undefined) changeView(value);
            }}
          >
            {INBOX_VIEWS.map((item, index) => (
              <Toggle key={item} value={item}>
                {messages(INBOX_VIEW_LABEL[item])}
                <Kbd className="hidden sm:inline-flex">{index + 1}</Kbd>
              </Toggle>
            ))}
          </ToggleGroup>
        </WorkspacePageHeader>

        <div className="topbar-scroll-fade scrollbar-gutter-both min-h-0 flex-1 overflow-y-auto">
          <WorkspacePageContainer width="expanded" className="min-h-full gap-4">
            <div className="grid grid-cols-2 overflow-hidden rounded-lg border border-border sm:grid-cols-4">
              {INBOX_BUCKETS.map((bucket) => (
                <button
                  key={bucket}
                  type="button"
                  aria-pressed={bucketFilter === bucket}
                  onClick={() => setBucketFilter(bucketFilter === bucket ? null : bucket)}
                  className={cn(
                    "flex flex-col items-start gap-0.5 border-border px-4 py-3 text-left not-first:border-l",
                    bucketFilter === bucket ? "bg-accent" : "hover:bg-accent/60",
                  )}
                >
                  <span className="text-xl font-semibold tabular-nums">{counts[bucket]}</span>
                  <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                    <BucketDot bucket={bucket} />
                    {messages(INBOX_BUCKET_LABEL[bucket])}
                  </span>
                </button>
              ))}
            </div>

            <Input
              ref={searchRef}
              type="search"
              size="sm"
              value={query}
              aria-label={gt`Search by project, folder or thread`}
              placeholder={gt`Search by project, folder or thread`}
              onChange={(event) => {
                setQuery(event.target.value);
                setSelectedKey(null);
              }}
              onKeyDown={(event) => {
                if (event.key === "Escape") {
                  event.preventDefault();
                  if (query === "") searchRef.current?.blur();
                  else setQuery("");
                } else if (event.key === "Enter") {
                  const first = ordered[0];
                  if (first !== undefined) openRow(first);
                }
              }}
            />

            {chips.length > 1 ? (
              <div
                className="flex gap-1 overflow-x-auto pb-1"
                role="group"
                aria-label={gt`Filter by project`}
              >
                <Button
                  variant={projectFilter === null ? "secondary" : "ghost"}
                  size="compact"
                  onClick={() => setProjectFilter(null)}
                >
                  <T>All projects</T>
                </Button>
                {chips.map((chip) => {
                  const project = projectByKey.get(chip.projectKey);
                  return (
                    <Button
                      key={chip.projectKey}
                      variant={projectFilter === chip.projectKey ? "secondary" : "ghost"}
                      size="compact"
                      className="shrink-0"
                      onClick={() =>
                        setProjectFilter(projectFilter === chip.projectKey ? null : chip.projectKey)
                      }
                    >
                      {project ? <ProjectFavicon project={project} className="size-3.5" /> : null}
                      {projectTitle(chip.projectKey)}
                      {chip.open > 0 ? (
                        <span className="tabular-nums text-muted-foreground">{chip.open}</span>
                      ) : null}
                    </Button>
                  );
                })}
              </div>
            ) : null}

            {allRows.length > 0 && rows.length === 0 ? (
              <Empty>
                <EmptyHeader>
                  <EmptyTitle>
                    <T>No matching threads</T>
                  </EmptyTitle>
                  <EmptyDescription>
                    <T>Try another project name, folder or thread title.</T>
                  </EmptyDescription>
                </EmptyHeader>
              </Empty>
            ) : rows.length === 0 ? (
              <Empty>
                <EmptyHeader>
                  <EmptyTitle>
                    <T>No threads yet</T>
                  </EmptyTitle>
                  <EmptyDescription>
                    <T>Start a thread in a project and it shows up here.</T>
                  </EmptyDescription>
                </EmptyHeader>
              </Empty>
            ) : view === "list" ? (
              listView
            ) : view === "projects" ? (
              projectsView
            ) : view === "table" ? (
              tableView
            ) : (
              boardView
            )}

            <p className="text-xs text-muted-foreground">
              <T>
                Keys: / searches, 1 to 4 switch view, J and K move, Enter opens, Esc clears or
                closes. Click a row to open it.
              </T>
            </p>
          </WorkspacePageContainer>
        </div>
      </div>
    </SidebarInset>
  );
}
