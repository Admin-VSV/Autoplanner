alter type public.sync_status add value if not exists 'partial';

alter table public.sync_runs
  add column failed_courses integer not null default 0,
  add column failed_assignments integer not null default 0,
  add column warnings jsonb not null default '[]'::jsonb;

create table public.sync_run_issues (
  id uuid primary key default gen_random_uuid(),
  sync_run_id uuid not null references public.sync_runs(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  canvas_course_id bigint,
  canvas_assignment_id bigint,
  phase text not null,
  error_message text not null,
  created_at timestamptz not null default timezone('utc', now())
);

create index idx_sync_run_issues_sync_run_id on public.sync_run_issues(sync_run_id);
create index idx_sync_run_issues_user_id on public.sync_run_issues(user_id);

alter table public.sync_run_issues enable row level security;

create policy "sync run issues are isolated per user"
on public.sync_run_issues
for all
using (auth.uid() = user_id)
with check (auth.uid() = user_id);