create extension if not exists pgcrypto;

create type public.assignment_override_status as enum (
  'none',
  'done',
  'already_submitted',
  'snoozed'
);

create type public.reminder_channel as enum (
  'push',
  'email'
);

create type public.sync_status as enum (
  'queued',
  'running',
  'succeeded',
  'failed'
);

create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = timezone('utc', now());
  return new;
end;
$$;

create table public.profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  display_name text,
  grade_level text,
  timezone text not null default 'America/Los_Angeles',
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create table public.canvas_connections (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  canvas_domain text not null,
  access_token text not null,
  refresh_token text,
  token_expires_at timestamptz,
  canvas_user_id bigint,
  is_active boolean not null default true,
  last_synced_at timestamptz,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  unique (user_id)
);

create table public.courses (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  canvas_course_id bigint not null,
  name text not null,
  course_code text,
  workflow_state text,
  grade_current text,
  grade_final text,
  enrollment_type text,
  last_synced_at timestamptz,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  unique (user_id, canvas_course_id)
);

create table public.assignments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  course_id uuid not null references public.courses(id) on delete cascade,
  canvas_assignment_id bigint not null,
  name text not null,
  description text,
  html_url text,
  due_at timestamptz,
  unlock_at timestamptz,
  lock_at timestamptz,
  points_possible numeric(10, 2),
  grading_type text,
  submission_types text[] not null default '{}',
  has_submitted_submissions boolean not null default false,
  is_quiz_assignment boolean not null default false,
  published boolean not null default true,
  bucket text not null default 'someday',
  computed_importance_score integer not null default 0,
  computed_impact_score integer not null default 0,
  computed_urgency_score integer not null default 0,
  recommendation_reason text,
  last_synced_at timestamptz,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  unique (user_id, canvas_assignment_id)
);

create table public.assignment_states (
  assignment_id uuid primary key references public.assignments(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  canvas_submission_state text,
  canvas_score numeric(10, 2),
  canvas_grade text,
  submitted_at timestamptz,
  missing boolean not null default false,
  late boolean not null default false,
  excused boolean not null default false,
  override_status public.assignment_override_status not null default 'none',
  override_note text,
  override_updated_at timestamptz,
  reminder_last_sent_at timestamptz,
  reminder_count integer not null default 0,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create table public.reminder_preferences (
  user_id uuid primary key references auth.users(id) on delete cascade,
  reminders_enabled boolean not null default true,
  preferred_channel public.reminder_channel not null default 'push',
  quiet_hours_start time,
  quiet_hours_end time,
  max_daily_reminders integer not null default 2,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create table public.sync_runs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  canvas_connection_id uuid not null references public.canvas_connections(id) on delete cascade,
  status public.sync_status not null default 'queued',
  trigger_source text not null,
  started_at timestamptz,
  completed_at timestamptz,
  courses_seen integer not null default 0,
  assignments_seen integer not null default 0,
  assignments_updated integer not null default 0,
  error_message text,
  created_at timestamptz not null default timezone('utc', now())
);

create index idx_courses_user_id on public.courses(user_id);
create index idx_assignments_user_id_due_at on public.assignments(user_id, due_at);
create index idx_assignments_course_id on public.assignments(course_id);
create index idx_assignments_score on public.assignments(user_id, computed_importance_score desc, due_at asc);
create index idx_assignment_states_user_id on public.assignment_states(user_id);
create index idx_sync_runs_user_id_created_at on public.sync_runs(user_id, created_at desc);

create trigger profiles_set_updated_at
before update on public.profiles
for each row execute procedure public.set_updated_at();

create trigger canvas_connections_set_updated_at
before update on public.canvas_connections
for each row execute procedure public.set_updated_at();

create trigger courses_set_updated_at
before update on public.courses
for each row execute procedure public.set_updated_at();

create trigger assignments_set_updated_at
before update on public.assignments
for each row execute procedure public.set_updated_at();

create trigger assignment_states_set_updated_at
before update on public.assignment_states
for each row execute procedure public.set_updated_at();

create trigger reminder_preferences_set_updated_at
before update on public.reminder_preferences
for each row execute procedure public.set_updated_at();

alter table public.profiles enable row level security;
alter table public.canvas_connections enable row level security;
alter table public.courses enable row level security;
alter table public.assignments enable row level security;
alter table public.assignment_states enable row level security;
alter table public.reminder_preferences enable row level security;
alter table public.sync_runs enable row level security;

create policy "profiles are isolated per user"
on public.profiles
for all
using (auth.uid() = user_id)
with check (auth.uid() = user_id);

create policy "canvas connections are isolated per user"
on public.canvas_connections
for all
using (auth.uid() = user_id)
with check (auth.uid() = user_id);

create policy "courses are isolated per user"
on public.courses
for all
using (auth.uid() = user_id)
with check (auth.uid() = user_id);

create policy "assignments are isolated per user"
on public.assignments
for all
using (auth.uid() = user_id)
with check (auth.uid() = user_id);

create policy "assignment states are isolated per user"
on public.assignment_states
for all
using (auth.uid() = user_id)
with check (auth.uid() = user_id);

create policy "reminder preferences are isolated per user"
on public.reminder_preferences
for all
using (auth.uid() = user_id)
with check (auth.uid() = user_id);

create policy "sync runs are isolated per user"
on public.sync_runs
for all
using (auth.uid() = user_id)
with check (auth.uid() = user_id);

create or replace function public.assignment_is_actionable(
  override_status public.assignment_override_status,
  canvas_submission_state text,
  due_at timestamptz,
  missing boolean,
  excused boolean
)
returns boolean
language sql
stable
as $$
  select case
    when excused then false
    when override_status in ('done', 'already_submitted') then false
    when canvas_submission_state in ('submitted', 'graded') and not missing then false
    when due_at is null then true
    else true
  end;
$$;

create or replace view public.dashboard_assignment_candidates as
select
  a.id,
  a.user_id,
  a.course_id,
  c.name as course_name,
  a.name,
  a.due_at,
  a.points_possible,
  a.bucket,
  a.computed_importance_score,
  a.computed_impact_score,
  a.computed_urgency_score,
  a.recommendation_reason,
  s.canvas_submission_state,
  s.override_status,
  s.missing,
  s.late,
  public.assignment_is_actionable(
    s.override_status,
    s.canvas_submission_state,
    a.due_at,
    s.missing,
    s.excused
  ) as is_actionable
from public.assignments a
join public.courses c on c.id = a.course_id
join public.assignment_states s on s.assignment_id = a.id;

create or replace function public.get_dashboard_candidates(limit_count integer default 10)
returns table (
  assignment_id uuid,
  course_id uuid,
  course_name text,
  assignment_name text,
  due_at timestamptz,
  bucket text,
  importance_score integer,
  impact_score integer,
  urgency_score integer,
  recommendation_reason text
)
language sql
security invoker
as $$
  select
    id as assignment_id,
    course_id,
    course_name,
    name as assignment_name,
    due_at,
    bucket,
    computed_importance_score as importance_score,
    computed_impact_score as impact_score,
    computed_urgency_score as urgency_score,
    recommendation_reason
  from public.dashboard_assignment_candidates
  where user_id = auth.uid()
    and is_actionable = true
  order by computed_importance_score desc, due_at asc nulls last
  limit limit_count;
$$;

create or replace function public.mark_assignment_override(
  target_assignment_id uuid,
  next_status public.assignment_override_status,
  note text default null
)
returns public.assignment_states
language plpgsql
security invoker
as $$
declare
  updated_row public.assignment_states;
begin
  update public.assignment_states
  set
    override_status = next_status,
    override_note = note,
    override_updated_at = timezone('utc', now())
  where assignment_id = target_assignment_id
    and user_id = auth.uid()
  returning * into updated_row;

  if updated_row.assignment_id is null then
    raise exception 'assignment state not found for current user';
  end if;

  return updated_row;
end;
$$;

create or replace function public.get_reminder_candidates(limit_count integer default 20)
returns table (
  assignment_id uuid,
  assignment_name text,
  course_name text,
  due_at timestamptz,
  importance_score integer,
  reminder_count integer,
  reminder_last_sent_at timestamptz
)
language sql
security invoker
as $$
  select
    a.id as assignment_id,
    a.name as assignment_name,
    c.name as course_name,
    a.due_at,
    a.computed_importance_score as importance_score,
    s.reminder_count,
    s.reminder_last_sent_at
  from public.assignments a
  join public.courses c on c.id = a.course_id
  join public.assignment_states s on s.assignment_id = a.id
  join public.reminder_preferences rp on rp.user_id = a.user_id
  where a.user_id = auth.uid()
    and rp.reminders_enabled = true
    and public.assignment_is_actionable(
      s.override_status,
      s.canvas_submission_state,
      a.due_at,
      s.missing,
      s.excused
    ) = true
    and (s.reminder_last_sent_at is null or s.reminder_last_sent_at < timezone('utc', now()) - interval '12 hours')
  order by a.computed_importance_score desc, a.due_at asc nulls last
  limit limit_count;
$$;
