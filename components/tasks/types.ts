import type { AreaRow, ProjectRow, TaskRow } from "@/lib/db/types";

export type AreaOption = Pick<AreaRow, "id" | "name" | "colour">;
export type ProjectOption = Pick<ProjectRow, "id" | "title" | "area_id">;
export type Task = TaskRow;
