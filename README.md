# Task App

A single-user, responsive web app for task capture, capacity-based weekly
planning, and focused work with built-in time tracking.

Stack: Next.js (App Router) + TypeScript, Supabase (Postgres, Auth), Tailwind CSS,
dnd-kit, date-fns (weeks start Monday, Europe/London), Vercel, Vitest.

## Getting started

```bash
pnpm install
pnpm dev        # http://localhost:3000
```

## Checks

```bash
pnpm check      # lint, typecheck, unit tests, no-overdue check
pnpm build
```

## Project rules

- Planning logic lives in `lib/planning/` and stays framework-free (no Next,
  React or Supabase imports) so it can be unit tested on its own.
- Planned days are soft. Nothing ever shows as overdue; `pnpm check:no-overdue`
  fails the build if the word appears in app code. Deadlines are the only
  urgent signal.
- Fixed tasks are never moved automatically, and no move happens silently.

## Build phases

1. Capture, backlog, Week and Today
2. Timer and time tracking
3. Check-ins and planning help
4. Cycles
