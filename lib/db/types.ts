/**
 * Database types, hand-written to match supabase/migrations.
 * Regenerate with `pnpm db:types` once a Supabase project is linked, and keep
 * this file in step with any new migration.
 */

export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

/** "skipped" is only for a missed routine copy: kept for the record, never shown. */
export type TaskStatus = "backlog" | "planned" | "done" | "blocked" | "skipped";
export type TaskImpact = "high" | "medium" | "low";
export type TimerMode = "pomodoro" | "flow" | "countdown";
export type RoutineRule = "workday" | "weekly" | "monthly" | "cycle" | "custom" | "every_n_days";
export type RoutineDayMode = "set_day" | "any_day";
export type MissedPolicy = "skip" | "move_once";
export type CycleStatus = "draft" | "active" | "done";

type Owned = { user_id: string };
type Stamped = { created_at: string; updated_at: string };

export type AreaRow = Owned & Stamped & {
  id: string;
  name: string;
  colour: string;
  usual_week: Json;
  default_windows: Json;
  track_time: boolean;
  sort_order: number;
};

export type CycleRow = Owned & Stamped & {
  id: string;
  name: string;
  start_date: string;
  weeks: number;
  fill_target: number;
  goal_sentence: string | null;
  income_goal: number | null;
  status: CycleStatus;
};

export type ProjectRow = Owned & Stamped & {
  id: string;
  title: string;
  area_id: string;
  priority: number;
  cycle_id: string | null;
  cycle_slot: number | null;
  done_when: string | null;
  deadline: string | null;
};

export type TaskTypeRow = Owned & {
  id: string;
  name: string;
  area_id: string;
  created_at: string;
};

export type RoutineRow = Owned & Stamped & {
  id: string;
  title: string;
  area_id: string;
  duration_minutes: number;
  rule: RoutineRule;
  times_per_period: number;
  interval: number;
  day_mode: RoutineDayMode;
  /** ISO weekdays, Monday = 1 ... Sunday = 7. */
  days_of_week: number[];
  starts_on: string;
  missed_policy: MissedPolicy;
  active: boolean;
};

export type TaskRow = Owned & Stamped & {
  id: string;
  title: string;
  notes: string | null;
  area_id: string;
  project_id: string | null;
  task_type_id: string | null;
  estimate_minutes: number | null;
  priority: number;
  impact: TaskImpact | null;
  status: TaskStatus;
  planned_date: string | null;
  sort_order: number;
  deadline: string | null;
  fixed_start: string | null;
  fixed_end: string | null;
  cycle_id: string | null;
  cycle_week: number | null;
  blocked_note: string | null;
  blocked_check_back: string | null;
  skip_count: number;
  top_pick_date: string | null;
  completed_at: string | null;
  routine_id: string | null;
  occurrence_key: string | null;
  /** A routine copy already moved once; it is skipped rather than moved again. */
  routine_moved: boolean;
};

export type CapacityWeekRow = Owned & Stamped & {
  id: string;
  week_start: string;
  area_id: string;
  hours: number;
  client_reserve_hours: number;
  windows: Json | null;
};

export type CapacityDayRow = Owned & Stamped & {
  id: string;
  date: string;
  area_id: string;
  hours: number;
};

export type TimeEntryRow = Owned & {
  id: string;
  task_id: string;
  started_at: string;
  ended_at: string | null;
  duration_seconds: number | null;
  mode: TimerMode;
  created_at: string;
};

export type UserSettingsRow = Owned & Stamped & {
  fill_target: number;
  client_reserve_hours: number;
  timer_default_mode: TimerMode;
  pomodoro_work_minutes: number;
  pomodoro_break_minutes: number;
  flow_nudge_minutes: number;
  timer_sound: boolean;
  morning_checkin_time: string;
  evening_review_time: string;
  weekly_plan_day: number;
};

export type FocusLineRow = Owned & {
  id: string;
  body: string;
  starts_on: string;
  created_at: string;
};

export type TimerPhase = "focus" | "break";

export type TimerSessionRow = Owned & {
  task_id: string;
  mode: TimerMode;
  phase: TimerPhase;
  phase_banked_seconds: number;
  running_since: string | null;
  focus_banked_seconds: number;
  nudge_from_seconds: number;
  break_minutes: number | null;
  tracked: boolean;
  entry_id: string | null;
  started_at: string;
  updated_at: string;
};

/** A row of the task_type_recent view: one of a type's last 10 tracked, completed tasks. */
export type TaskTypeRecentRow = {
  user_id: string;
  task_id: string;
  task_type_id: string;
  area_id: string;
  title: string;
  estimate_minutes: number | null;
  completed_at: string;
  actual_seconds: number;
  recency: number;
};

/** Columns the database fills in for you. */
type Generated = "id" | "user_id" | "created_at" | "updated_at" | "duration_seconds";

type Table<Row, Required extends keyof Row> = {
  Row: Row;
  Insert: Pick<Row, Required> & Partial<Omit<Row, Required | "duration_seconds">>;
  Update: Partial<Omit<Row, Generated>>;
  Relationships: [];
};

export type Database = {
  public: {
    Tables: {
      areas: Table<AreaRow, "name" | "colour">;
      cycles: Table<CycleRow, "name" | "start_date">;
      projects: Table<ProjectRow, "title" | "area_id">;
      task_types: Table<TaskTypeRow, "name" | "area_id">;
      routines: Table<RoutineRow, "title" | "area_id" | "duration_minutes" | "rule">;
      tasks: Table<TaskRow, "title" | "area_id">;
      capacity_weeks: Table<CapacityWeekRow, "week_start" | "area_id" | "hours">;
      capacity_days: Table<CapacityDayRow, "date" | "area_id" | "hours">;
      time_entries: Table<TimeEntryRow, "task_id" | "mode">;
      user_settings: Table<UserSettingsRow, never>;
      timer_sessions: Table<TimerSessionRow, "task_id" | "mode" | "tracked">;
      focus_lines: Table<FocusLineRow, "body" | "starts_on">;
    };
    Views: {
      task_type_recent: { Row: TaskTypeRecentRow; Relationships: [] };
    };
    Functions: {
      timer_start: { Args: { p_task_id: string; p_mode: TimerMode }; Returns: TimerSessionRow };
      timer_pause: { Args: Record<string, never>; Returns: TimerSessionRow | null };
      timer_resume: { Args: Record<string, never>; Returns: TimerSessionRow | null };
      timer_start_break: { Args: { p_minutes: number; p_at?: string | null }; Returns: TimerSessionRow | null };
      timer_end_break: { Args: { p_run: boolean; p_at?: string | null }; Returns: TimerSessionRow | null };
      timer_keep_going: { Args: Record<string, never>; Returns: TimerSessionRow | null };
      timer_set_mode: { Args: { p_mode: TimerMode }; Returns: TimerSessionRow | null };
      timer_finish: { Args: { p_done: boolean }; Returns: string | null };
    };
    Enums: {
      task_status: TaskStatus;
      task_impact: TaskImpact;
      timer_mode: TimerMode;
      routine_rule: RoutineRule;
      routine_day_mode: RoutineDayMode;
      missed_policy: MissedPolicy;
      cycle_status: CycleStatus;
    };
    CompositeTypes: { [_ in never]: never };
  };
};
