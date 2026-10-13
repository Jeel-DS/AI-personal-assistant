create extension if not exists pgcrypto;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text,
  timezone text not null default 'Asia/Kolkata',
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table if not exists public.goals (
  id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id) on delete cascade,
  title text not null check (char_length(title) between 1 and 180), description text,
  category text, status text not null default 'active' check (status in ('active','paused','completed','archived')),
  progress integer not null default 0 check (progress between 0 and 100), target_date date,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table if not exists public.tasks (
  id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id) on delete cascade,
  goal_id uuid references public.goals(id) on delete set null, title text not null check (char_length(title) between 1 and 180),
  description text, status text not null default 'todo' check (status in ('todo','in_progress','completed','cancelled')),
  priority text not null default 'medium' check (priority in ('critical','high','medium','low')),
  estimated_minutes integer not null default 30 check (estimated_minutes between 1 and 1440),
  actual_minutes integer check (actual_minutes >= 0), due_date date, completed_at timestamptz,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index if not exists tasks_user_status_due_idx on public.tasks(user_id,status,due_date);
create table if not exists public.activities (
  id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id) on delete cascade,
  task_id uuid references public.tasks(id) on delete set null, goal_id uuid references public.goals(id) on delete set null,
  category text not null default 'Other', notes text, duration_minutes integer not null check (duration_minutes > 0),
  started_at timestamptz not null default now(), ended_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists activities_user_started_idx on public.activities(user_id,started_at desc);
create table if not exists public.reminders (
  id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id) on delete cascade,
  task_id uuid references public.tasks(id) on delete cascade, title text not null,
  scheduled_for timestamptz not null, status text not null default 'pending' check(status in ('pending','delivered','dismissed','snoozed')),
  delivered_at timestamptz, created_at timestamptz not null default now()
);
create index if not exists reminders_due_idx on public.reminders(scheduled_for) where status = 'pending';
create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id) on delete cascade,
  reminder_id uuid references public.reminders(id) on delete cascade, title text not null, body text not null default '',
  read_at timestamptz, created_at timestamptz not null default now(), unique(reminder_id)
);
create table if not exists public.conversations (
  id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id) on delete cascade,
  title text, created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(), conversation_id uuid not null references public.conversations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade, role text not null check(role in ('user','assistant')),
  content text not null, created_at timestamptz not null default now()
);
create table if not exists public.user_preferences (
  user_id uuid primary key references auth.users(id) on delete cascade, timezone text not null default 'Asia/Kolkata',
  quiet_hours_start time, quiet_hours_end time, browser_notifications boolean not null default false,
  updated_at timestamptz not null default now()
);

create or replace function public.process_due_reminders() returns integer language plpgsql security definer set search_path = public as $$
declare delivered integer;
begin
  with due as (
    update reminders set status='delivered', delivered_at=now()
    where status='pending' and scheduled_for <= now()
    returning id,user_id,title
  ), inserted as (
    insert into notifications(reminder_id,user_id,title,body)
    select id,user_id,title,'Your reminder is due.' from due
    on conflict(reminder_id) do nothing returning id
  ) select count(*)::integer into delivered from inserted;
  return delivered;
end; $$;
revoke all on function public.process_due_reminders() from public, anon, authenticated;
grant execute on function public.process_due_reminders() to service_role;

do $$ declare t text; begin
  foreach t in array array['profiles','goals','tasks','activities','reminders','notifications','conversations','messages','user_preferences'] loop
    execute format('alter table public.%I enable row level security',t);
  end loop;
end $$;
drop policy if exists profile_owner on public.profiles; create policy profile_owner on public.profiles for all using(id=auth.uid()) with check(id=auth.uid());
drop policy if exists goals_owner on public.goals; create policy goals_owner on public.goals for all using(user_id=auth.uid()) with check(user_id=auth.uid());
drop policy if exists tasks_owner on public.tasks; create policy tasks_owner on public.tasks for all using(user_id=auth.uid()) with check(user_id=auth.uid());
drop policy if exists activities_owner on public.activities; create policy activities_owner on public.activities for all using(user_id=auth.uid()) with check(user_id=auth.uid());
drop policy if exists reminders_owner on public.reminders; create policy reminders_owner on public.reminders for all using(user_id=auth.uid()) with check(user_id=auth.uid());
drop policy if exists notifications_owner on public.notifications; create policy notifications_owner on public.notifications for all using(user_id=auth.uid()) with check(user_id=auth.uid());
drop policy if exists conversations_owner on public.conversations; create policy conversations_owner on public.conversations for all using(user_id=auth.uid()) with check(user_id=auth.uid());
drop policy if exists messages_owner on public.messages; create policy messages_owner on public.messages for all using(user_id=auth.uid()) with check(user_id=auth.uid());
drop policy if exists preferences_owner on public.user_preferences; create policy preferences_owner on public.user_preferences for all using(user_id=auth.uid()) with check(user_id=auth.uid());
grant usage on schema public to authenticated;
grant select,insert,update,delete on public.profiles,public.goals,public.tasks,public.activities,public.reminders,public.notifications,public.conversations,public.messages,public.user_preferences to authenticated;

create or replace function public.handle_new_user() returns trigger language plpgsql security definer set search_path = public as $$
begin
 insert into public.profiles(id,display_name) values(new.id,coalesce(new.raw_user_meta_data->>'name',split_part(new.email,'@',1))) on conflict do nothing;
 insert into public.user_preferences(user_id) values(new.id) on conflict do nothing;
 return new;
end; $$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users for each row execute procedure public.handle_new_user();
