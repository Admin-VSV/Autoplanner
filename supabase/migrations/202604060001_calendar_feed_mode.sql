create table public.calendar_feed_connections (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  feed_url text not null,
  provider text not null default 'canvas_calendar',
  is_active boolean not null default true,
  last_synced_at timestamptz,
  last_sync_error_at timestamptz,
  last_sync_error_message text,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  unique (user_id)
);

create table public.calendar_assignments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  calendar_feed_connection_id uuid not null references public.calendar_feed_connections(id) on delete cascade,
  external_event_id text not null,
  course_name text not null default 'Canvas calendar',
  title text not null,
  description text,
  due_at timestamptz,
  html_url text,
  bucket text not null default 'general',
  computed_importance_score integer not null default 0,
  computed_impact_score integer not null default 0,
  computed_urgency_score integer not null default 0,
  recommendation_reason text,
  override_status public.assignment_override_status not null default 'none',
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  last_synced_at timestamptz not null default timezone('utc', now()),
  unique (user_id, external_event_id)
);

create index idx_calendar_assignments_user_due_at
  on public.calendar_assignments(user_id, due_at);

create index idx_calendar_assignments_score
  on public.calendar_assignments(user_id, computed_importance_score desc, due_at asc);

create trigger calendar_feed_connections_set_updated_at
before update on public.calendar_feed_connections
for each row execute procedure public.set_updated_at();

create trigger calendar_assignments_set_updated_at
before update on public.calendar_assignments
for each row execute procedure public.set_updated_at();

alter table public.calendar_feed_connections enable row level security;
alter table public.calendar_assignments enable row level security;

create policy "calendar feed connections are isolated per user"
on public.calendar_feed_connections
for all
using (auth.uid() = user_id)
with check (auth.uid() = user_id);

create policy "calendar assignments are isolated per user"
on public.calendar_assignments
for all
using (auth.uid() = user_id)
with check (auth.uid() = user_id);

create or replace function public.mark_calendar_assignment_override(
  target_assignment_id uuid,
  next_status public.assignment_override_status
)
returns public.calendar_assignments
language plpgsql
security invoker
as $$
declare
  updated_row public.calendar_assignments;
begin
  update public.calendar_assignments
  set
    override_status = next_status,
    updated_at = timezone('utc', now())
  where id = target_assignment_id
    and user_id = auth.uid()
  returning * into updated_row;

  if updated_row.id is null then
    raise exception 'calendar assignment not found for current user';
  end if;

  return updated_row;
end;
$$;
