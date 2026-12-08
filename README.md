# Task App

A single-user, responsive web app for task capture, capacity-based weekly
planning, and focused work with built-in time tracking.

Stack: Next.js (App Router) + TypeScript, Supabase (Postgres, Auth), Tailwind CSS,
dnd-kit, date-fns (weeks start Monday, Europe/London), Vercel, Vitest.

## Getting started

```bash
pnpm install
cp .env.example .env.local   # then fill in the values
pnpm dev                     # http://localhost:3000
```

### Supabase (free plan)

1. Create a project at supabase.com (free plan, region London).
2. In the SQL editor, run each file in `supabase/migrations/` in order
   (or `pnpm exec supabase link` then `pnpm exec supabase db push`).
3. Authentication > URL Configuration: set Site URL to your Vercel URL and add
   `http://localhost:3000/auth/confirm` and `https://<your-app>.vercel.app/auth/confirm`
   to Redirect URLs.
4. Project Settings > API: copy the URL and publishable key into `.env.local`
   (and into Vercel's environment variables), and set `ALLOWED_EMAIL` to your address.
5. After your first sign-in, turn off "Allow new users to sign up" under
   Authentication > Sign In / Providers, so nobody else can create an account.

The first sign-in creates the Work, Home and Personal areas and default settings.

## Checks

```bash
pnpm check      # lint, typecheck, unit tests, no-overdue check
pnpm test:db    # apply migrations to a throwaway Postgres and test the rules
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
