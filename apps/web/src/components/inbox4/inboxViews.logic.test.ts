import { ProjectId, ThreadId } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import { makeThreadFixture } from "../../test-fixtures";
import {
  buildInboxRows,
  buildProjectCards,
  countBuckets,
  groupInboxRows,
  inboxBucketOf,
  matchesInboxQuery,
  rankProjectChips,
  stepSelection,
} from "./inboxViews.logic";

const projectA = ProjectId.make("project-a");
const projectB = ProjectId.make("project-b");

describe("inboxBucketOf", () => {
  it("puts a pending approval in front of the user and an idle thread with it seen", () => {
    expect(inboxBucketOf(makeThreadFixture({ hasPendingApprovals: true }))).toBe("needs");
    expect(inboxBucketOf(makeThreadFixture({ hasPendingUserInput: true }))).toBe("needs");
    expect(inboxBucketOf(makeThreadFixture())).toBe("read");
  });
});

describe("buildInboxRows", () => {
  it("drops archived threads and orders by latest activity", () => {
    const rows = buildInboxRows([
      makeThreadFixture({ id: ThreadId.make("old"), updatedAt: "2026-12-01T10:00:00.000Z" }),
      makeThreadFixture({ id: ThreadId.make("new"), updatedAt: "2026-12-02T10:00:00.000Z" }),
      makeThreadFixture({ id: ThreadId.make("gone"), archivedAt: "2026-12-02T11:00:00.000Z" }),
    ]);
    expect(rows.map((row) => row.thread.id)).toEqual(["new", "old"]);
  });
});

describe("grouping and cards", () => {
  const rows = buildInboxRows([
    makeThreadFixture({
      id: ThreadId.make("a-wait"),
      projectId: projectA,
      hasPendingApprovals: true,
    }),
    makeThreadFixture({ id: ThreadId.make("a-seen"), projectId: projectA }),
    makeThreadFixture({ id: ThreadId.make("b-seen-1"), projectId: projectB }),
    makeThreadFixture({ id: ThreadId.make("b-seen-2"), projectId: projectB }),
  ]);

  it("counts and filters by bucket and project", () => {
    expect(countBuckets(rows)).toEqual({ needs: 1, working: 0, unread: 0, read: 3 });
    const onlyB = groupInboxRows(rows, { projectKey: rows[2]!.projectKey, bucket: null });
    expect(onlyB.read.map((row) => row.thread.id).toSorted()).toEqual(["b-seen-1", "b-seen-2"]);
    expect(groupInboxRows(rows, { projectKey: null, bucket: "needs" }).read).toEqual([]);
  });

  it("leads with the project that has waiting work, and its waiting row first", () => {
    const cards = buildProjectCards(rows);
    expect(cards[0]?.rows[0]?.thread.id).toBe("a-wait");
    expect(cards[0]?.counts.needs).toBe(1);
    expect(rankProjectChips(rows)[0]?.open).toBe(1);
  });
});

describe("stepSelection", () => {
  it("starts at the first row and stops at both ends", () => {
    expect(stepSelection(["a", "b", "c"], null, 1)).toBe("a");
    expect(stepSelection(["a", "b", "c"], "c", 1)).toBe("c");
    expect(stepSelection(["a", "b", "c"], "a", -1)).toBe("a");
    expect(stepSelection(["a", "b", "c"], "a", 1)).toBe("b");
    expect(stepSelection([], "a", 1)).toBeNull();
  });
});

describe("matchesInboxQuery", () => {
  const [row] = buildInboxRows([makeThreadFixture({ title: "Sửa lỗi đăng nhập" })]);
  const project = { title: "Kế toán", workspaceRoot: "/Users/me/code/ke-toan-app" };

  it("finds a row by project name, folder or thread title without diacritics", () => {
    expect(matchesInboxQuery(row!, project, "ke toan")).toBe(true);
    expect(matchesInboxQuery(row!, project, "toan-app")).toBe(true);
    expect(matchesInboxQuery(row!, project, "dang nhap")).toBe(true);
    expect(matchesInboxQuery(row!, project, "  ")).toBe(true);
  });

  it("needs every word to match", () => {
    expect(matchesInboxQuery(row!, project, "ke toan payroll")).toBe(false);
    expect(matchesInboxQuery(row!, undefined, "ke toan")).toBe(false);
  });
});
