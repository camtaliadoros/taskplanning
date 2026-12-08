import { describe, expect, it } from "vitest";
import { pickOne, todayQueue, type TodayTask } from "@/lib/planning";

type T = TodayTask & { estimate_minutes: number | null };
let n = 0;
const t = (over: Partial<T>): T => ({
  id: `t${++n}`,
  status: "planned",
  planned_date: "2026-12-08",
  fixed_start: null,
  top_pick_date: null,
  sort_order: n,
  completed_at: null,
  estimate_minutes: 30,
  ...over,
});

describe("todayQueue", () => {
  const tasks = [
    t({ id: "a" }),
    t({ id: "b" }),
    t({ id: "c", top_pick_date: "2026-12-08" }),
    t({ id: "d" }),
    t({ id: "e", status: "done", completed_at: "2026-12-08T10:00:00Z" }),
    t({ id: "fixed-late", fixed_start: "2026-12-08T15:00:00Z" }),
    t({ id: "fixed-early", fixed_start: "2026-12-08T09:00:00Z" }),
    t({ id: "yesterday", planned_date: "2026-12-07" }),
    t({ id: "blocked", status: "blocked" }),
  ];

  it("pins fixed items by time and shows three at a time, top picks first", () => {
    const q = todayQueue(tasks, "2026-12-08");
    expect(q.fixed.map((x) => x.id)).toEqual(["fixed-early", "fixed-late"]);
    expect(q.now.map((x) => x.id)).toEqual(["c", "a", "b"]);
    expect(q.later.map((x) => x.id)).toEqual(["d"]);
    expect(q.done.map((x) => x.id)).toEqual(["e"]);
    expect(q.total).toBe(5);
  });

  it("never pulls in an earlier day's task or a blocked one", () => {
    const q = todayQueue(tasks, "2026-12-08");
    const ids = [...q.fixed, ...q.now, ...q.later, ...q.done].map((x) => x.id);
    expect(ids).not.toContain("yesterday");
    expect(ids).not.toContain("blocked");
  });

  it("moves the next task up when one is done", () => {
    const after = tasks.map((x) => (x.id === "c" ? { ...x, status: "done" as const, completed_at: "2026-12-08T11:00:00Z" } : x));
    expect(todayQueue(after, "2026-12-08").now.map((x) => x.id)).toEqual(["a", "b", "d"]);
  });
});

describe("pickOne", () => {
  it("prefers a top pick, then the shortest task", () => {
    expect(pickOne(todayQueue([t({ id: "x", estimate_minutes: 10 }), t({ id: "y", top_pick_date: "2026-12-08" })], "2026-12-08"), "2026-12-08")?.id).toBe("y");
    expect(pickOne(todayQueue([t({ id: "long", estimate_minutes: 90 }), t({ id: "short", estimate_minutes: 15 })], "2026-12-08"), "2026-12-08")?.id).toBe("short");
    expect(pickOne(todayQueue([], "2026-12-08"), "2026-12-08")).toBeNull();
  });
});
