# LifeOS AI

A private personal productivity workspace built with Next.js App Router, Supabase Auth/Postgres, and the OpenAI Responses API. The first release focuses on authenticated task, goal, and activity capture, grounded assistant conversations, and persistent reminder records.

## Architecture and layout

- `app/` — responsive pages, authentication callback, assistant and scheduled reminder routes.
- `components/lifeos.tsx` — workspace views and authenticated data interactions.
- `lib/supabase/` — browser, cookie-aware server, middleware, and server-only admin clients.
- `supabase/migrations/` — PostgreSQL schema, ownership policies, signup defaults, and idempotent reminder processing.
- `vercel.json` — five-minute Vercel Cron schedule for the reminder worker.

Postgres tables currently include profiles, preferences, goals, tasks, activities, reminders, notifications, conversations, and messages. Personal tables use `auth.users` ownership keys and RLS. The reminder worker uses a server-only service key and atomically changes due reminders into in-app notification rows.

## Local setup

1. Install Node.js 20+ and create a Supabase project.
2. Copy `.env.example` to `.env.local` and set the Supabase project URL and anon key, the server-only service-role key, a random `CRON_SECRET`, and optionally an OpenAI API key/model.
3. Apply `supabase/migrations/202610120001_initial_schema.sql` in the Supabase SQL editor or with the Supabase CLI (`supabase db push` after linking the project).
4. In Supabase Auth settings, set the site URL to `http://localhost:3000` and allow `http://localhost:3000/auth/callback` as a redirect URL. Configure email confirmation to suit your account policy.
5. Run `npm install`, `npm run dev`, then open `http://localhost:3000`.

`OPENAI_API_KEY` is required for AI chat and is only used in the server route. Without it, chat reports a clear configuration error; saved task/goal/activity features remain available. Select a Responses API compatible model via `OPENAI_MODEL`.

## Reminders and deployment

Reminders are saved in Postgres. Vercel Cron calls `/api/cron/reminders` every five minutes with `Authorization: Bearer $CRON_SECRET`; the server uses `SUPABASE_SERVICE_ROLE_KEY` to run `process_due_reminders()`. This is idempotent and writes an in-app notification row once per reminder. Deploy to Vercel, configure all environment variables there, and keep the service role key server-only. Vercel Cron availability depends on the selected account plan. For other hosts, schedule the same authenticated GET request externally.

The current UI surfaces upcoming reminders and asks before enabling browser notification permission. Processing produces durable in-app notification rows; a notification center/polling display and closed-browser Web Push delivery still need to be added before claiming users receive due notifications directly. Browser notification permission alone does not provide reliable background push.

## Included now

- Supabase email/password registration and sign-in, cookie session refresh, and sign-out.
- Responsive dark command-center dashboard with live local clock and tracked-data metrics.
- Persistent create/complete/reopen/delete task flows, priority, estimates, and due dates.
- Persistent goal creation/progress display and activity logging.
- Persistent custom reminders, upcoming dates, and idempotent scheduled reminder processing.
- Private server-side OpenAI Responses API chat with validated task/goal/activity retrieval and task create/update tools.
- Database row-level ownership, input validation, and no exposure of the OpenAI or service-role key to the browser.

## Known gaps / next phase

The broad product brief describes a multi-phase product. This repository currently implements a useful foundation, not every acceptance item: AI-generated plans are conversational suggestions rather than a persisted deterministic time-block planner; only part of the database model is present; conversation history is currently held in the active browser view; there is no notification center/polling display, push provider, email delivery, calendar sync, task edit/search/kanban, habit tracking, review workflow, export/deletion UI, rate limiting, or full analytics. No external credentials were supplied, so real sign-in/database/AI behavior must be connected to your projects before runtime use. These features are not represented as working when they are not configured.

## Practical verification checklist

- Apply the migration and verify a new signup produces a profile/preferences row.
- Register two accounts; confirm each only sees its own tasks, goals, activities, reminders, and notifications.
- Create and complete/reopen/delete a task; refresh and confirm persistence.
- Add goals and activities; confirm dashboard and activity views reflect saved values.
- Ask the assistant about saved records, create a task through an explicit request, and verify the saved row. Confirm missing OpenAI config is shown clearly.
- Create a reminder in the past, call `GET /api/cron/reminders` with the cron bearer secret, and verify exactly one notification row. Repeat and confirm no duplicate notification.
- Check responsive layout at desktop and mobile widths and confirm notification permission is requested only after user action.

Run `npm run typecheck` and `npm run build` after setting up the environment. Supabase credentials, OpenAI API key, and the database migration are setup actions that require access to the user's own external accounts.
