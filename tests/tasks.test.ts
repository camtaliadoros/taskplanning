import { describe, expect, it } from "vitest";
import {
  addedLabel,
  deadlineLabel,
  filterBacklog,
  fixedLabel,
  formatEstimate,
  isoToLondon,
  londonToISO,
  plannedLabel,
  sizeBucket,
  sizeStepIndex,
  sortBacklog,
  totalMinutes,
  type ListTask,
} from "@/lib/planning";

const t = (over: Partial<ListTask> & { id: string }): ListTask => ({
  title: over.id,
  area_id: "work",
  project_id: null,
  estimate_minutes: 60,
  priority: 2,
  impact: "medium",
  deadline: null,
  created_at: "2026-12-01T10:00:00Z",
  ...over,
});

describe("formatEstimate", () => {
  it.each([
    [null, "No estimate"],
    [15, "15m"],
    [60, "1h"],
    [90, "1h 30m"],
    [240, "Half day"],
    [300, "5h"],
    [480, "Full day"],
  ])("%s → %s", (m, label) => expect(formatEstimate(m)).toBe(label));
});

describe("sizeStepIndex", () => {
  it("finds the nearest slider stop", () => {
    expect([null, 0, 15, 20, 60, 100, 240, 480, 900].map(sizeStepIndex)).toEqual([
      -1, -1, 0, 0, 3, 4, 7, 9, 9,
    ]);
  });
});

describe("sizeBucket", () => {
  it("groups estimates", () => {
    expect([null, 10, 15, 45, 60, 61, 240].map(sizeBucket)).toEqual([
      "none", "quick", "quick", "hour", "hour", "long", "long",
    ]);
  });
});

describe("sortBacklog", () => {
  const tasks = [
    t({ id: "low-old", impact: "low", created_at: "2026-11-01T00:00:00Z" }),
    t({ id: "high-p2", impact: "high", priority: 2 }),
    t({ id: "high-p1", impact: "high", priority: 1 }),
    t({ id: "none", impact: null, created_at: "2026-11-20T00:00:00Z" }),
    t({ id: "medium-older", impact: "medium", created_at: "2026-11-10T00:00:00Z" }),
  ];

  it("defaults to high impact first, then priority, then oldest", () => {
    expect(sortBacklog(tasks).map((x) => x.id)).toEqual([
      "high-p1", "high-p2", "medium-older", "none", "low-old",
    ]);
  });

  it("can sort oldest first", () => {
    expect(sortBacklog(tasks, "oldest")[0].id).toBe("low-old");
  });

  it("does not change the input", () => {
    const copy = [...tasks];
    sortBacklog(tasks);
    expect(tasks).toEqual(copy);
  });
});

describe("filterBacklog", () => {
  const tasks = [
    t({ id: "a", area_id: "work", project_id: "p1", estimate_minutes: 15, title: "Edit gallery" }),
    t({ id: "b", area_id: "home", estimate_minutes: 240, title: "Clear loft" }),
    t({ id: "c", area_id: "work", estimate_minutes: null, title: "Newsletter" }),
  ];

  it("filters by area, project, size and text", () => {
    expect(filterBacklog(tasks, { areaId: "work" }).map((x) => x.id)).toEqual(["a", "c"]);
    expect(filterBacklog(tasks, { projectId: "p1" }).map((x) => x.id)).toEqual(["a"]);
    expect(filterBacklog(tasks, { projectId: "none" }).map((x) => x.id)).toEqual(["b", "c"]);
    expect(filterBacklog(tasks, { size: "none" }).map((x) => x.id)).toEqual(["c"]);
    expect(filterBacklog(tasks, { query: "LOFT" }).map((x) => x.id)).toEqual(["b"]);
    expect(filterBacklog(tasks, {}).length).toBe(3);
  });

  it("totals estimates", () => {
    expect(totalMinutes(tasks)).toBe(255);
  });
});

describe("labels", () => {
  it("describes when a task was added, by London day", () => {
    expect(addedLabel("2026-12-08T09:00:00Z", "2026-12-08")).toBe("added today");
    expect(addedLabel("2026-12-07T09:00:00Z", "2026-12-08")).toBe("added yesterday");
    expect(addedLabel("2026-12-04T09:00:00Z", "2026-12-08")).toBe("added 4 days ago");
    expect(addedLabel("2026-11-17T09:00:00Z", "2026-12-08")).toBe("added 3 weeks ago");
  });

  it("formats deadline and planned chips", () => {
    expect(deadlineLabel("2026-12-15")).toBe("Due 15 Dec");
    expect(plannedLabel("2026-12-08")).toBe("Planned Tue 8 Dec");
  });
});

describe("London fixed times", () => {
  it("converts wall-clock times in winter and summer", () => {
    expect(londonToISO("2026-12-09", "10:00")).toBe("2026-12-09T10:00:00.000Z");
    expect(londonToISO("2027-07-14", "10:00")).toBe("2027-07-14T09:00:00.000Z");
  });

  it("round-trips", () => {
    expect(isoToLondon(londonToISO("2027-07-14", "09:30"))).toEqual({ date: "2027-07-14", time: "09:30" });
  });

  it("labels a fixed slot", () => {
    expect(fixedLabel("2027-07-14T09:00:00Z", "2027-07-14T10:30:00Z")).toBe("Fixed 10:00–11:30");
  });
});
