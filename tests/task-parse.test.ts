import { describe, expect, it } from "vitest";
import { parseBlock, parseCapture, parseTaskForm } from "@/lib/tasks/parse";

const AREA = "11111111-1111-1111-1111-111111111111";
const PROJECT = "22222222-2222-2222-2222-222222222222";
const fd = (o: Record<string, string>) => {
  const f = new FormData();
  Object.entries(o).forEach(([k, v]) => f.append(k, v));
  return f;
};

describe("parseCapture", () => {
  it("accepts a title and area", () => {
    expect(parseCapture(fd({ title: "  Renew insurance ", area_id: AREA }))).toEqual({
      ok: true,
      value: { title: "Renew insurance", area_id: AREA, estimate_minutes: null },
    });
  });

  it("reads a size", () => {
    const r = parseCapture(fd({ title: "x", area_id: AREA, estimate_minutes: "240" }));
    expect(r.ok && r.value.estimate_minutes).toBe(240);
  });

  it("refuses an empty title or missing area", () => {
    expect(parseCapture(fd({ title: " ", area_id: AREA })).ok).toBe(false);
    expect(parseCapture(fd({ title: "x", area_id: "" })).ok).toBe(false);
  });
});

describe("parseTaskForm", () => {
  const base = { title: "Client call", area_id: AREA, priority: "1", impact: "high" };

  it("keeps planned day, deadline and fixed time separate", () => {
    const r = parseTaskForm(fd({ ...base, planned_date: "2026-12-10", deadline: "2026-12-15" }));
    expect(r.ok && r.value).toMatchObject({
      planned_date: "2026-12-10",
      deadline: "2026-12-15",
      fixed_start: null,
      priority: 1,
      impact: "high",
    });
  });

  it("turns a London fixed time into UTC and uses its day as the planned day", () => {
    const r = parseTaskForm(
      fd({ ...base, planned_date: "2026-12-10", fixed_date: "2027-07-14", fixed_start: "10:00", fixed_end: "11:30" }),
    );
    expect(r.ok && r.value).toMatchObject({
      planned_date: "2027-07-14",
      fixed_start: "2027-07-14T09:00:00.000Z",
      fixed_end: "2027-07-14T10:30:00.000Z",
    });
  });

  it("refuses a fixed end before the start", () => {
    const r = parseTaskForm(fd({ ...base, fixed_date: "2026-12-10", fixed_start: "10:00", fixed_end: "09:00" }));
    expect(r.ok).toBe(false);
  });

  it("handles projects: existing, none, or a new one by name", () => {
    expect(parseTaskForm(fd({ ...base, project_id: PROJECT })).ok).toBe(true);
    const none = parseTaskForm(fd(base));
    expect(none.ok && none.value.project_id).toBeNull();
    const created = parseTaskForm(fd({ ...base, project_id: "new", new_project: "Garden redesign" }));
    expect(created.ok && created.newProject).toBe("Garden redesign");
    expect(parseTaskForm(fd({ ...base, project_id: "new" })).ok).toBe(false);
  });

  it("handles task types: existing, none, or a new one by name", () => {
    const existing = parseTaskForm(fd({ ...base, task_type_id: PROJECT }));
    expect(existing.ok && existing.value.task_type_id).toBe(PROJECT);
    const none = parseTaskForm(fd(base));
    expect(none.ok && none.value.task_type_id).toBeNull();
    const created = parseTaskForm(fd({ ...base, task_type_id: "new", new_task_type: " Gallery edit " }));
    expect(created.ok && created.newTaskType).toBe("Gallery edit");
    expect(created.ok && created.value.task_type_id).toBeNull();
    expect(parseTaskForm(fd({ ...base, task_type_id: "new" })).ok).toBe(false);
    expect(parseTaskForm(fd({ ...base, task_type_id: "nope" })).ok).toBe(false);
  });
});

describe("parseBlock", () => {
  it("takes an optional note", () => {
    expect(parseBlock(fd({ blocked_note: "" }))).toEqual({ ok: true, note: null, checkBack: null });
    expect(parseBlock(fd({ blocked_note: "Waiting on client", blocked_check_back: "2026-12-12" }))).toEqual({
      ok: true,
      note: "Waiting on client",
      checkBack: "2026-12-12",
    });
  });
});
