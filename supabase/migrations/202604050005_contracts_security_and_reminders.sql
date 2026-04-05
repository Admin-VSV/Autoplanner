create type public.reminder_delivery_status as enum (
  'queued',
  'sent',
  'failed',
  'skipped'
);

create table public.device_push_tokens (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  expo_push_token text not null,
  platform text not null,
  is_active boolean not null default true,
  last_registered_at timestamptz not null default timezone('utc', now()),
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  unique (expo_push_token)
);

create table public.reminder_deliveries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  assignment_id uuid not null references public.assignments(id) on delete cascade,
  device_push_token_id uuid references public.device_push_tokens(id) on delete set null,
  channel public.reminder_channel not null default 'push',
  priority text not null,
  status public.reminder_delivery_status not null default 'queued',
  message text not null,
  provider_message_id text,
  error_message text,
  sent_at timestamptz,
  created_at timestamptz not null default timezone('utc', now())
);

create index idx_device_push_tokens_user_id on public.device_push_tokens(user_id);
create index idx_reminder_deliveries_user_id_created_at on public.reminder_deliveries(user_id, created_at desc);
create index idx_reminder_deliveries_assignment_id on public.reminder_deliveries(assignment_id);

create trigger device_push_tokens_set_updated_at
before update on public.device_push_tokens
for each row execute procedure public.set_updated_at();

alter table public.device_push_tokens enable row level security;
alter table public.reminder_deliveries enable row level security;

create policy "device push tokens are isolated per user"
on public.device_push_tokens
for all
using (auth.uid() = user_id)
with check (auth.uid() = user_id);

create policy "reminder deliveries are isolated per user"
on public.reminder_deliveries
for all
using (auth.uid() = user_id)
with check (auth.uid() = user_id);

create or replace function public.register_device_push_token(
  token text,
  platform_name text
)
returns public.device_push_tokens
language plpgsql
security invoker
as $$
declare
  upserted_row public.device_push_tokens;
begin
  insert into public.device_push_tokens (
    user_id,
    expo_push_token,
    platform,
    is_active,
    last_registered_at
  )
  values (
    auth.uid(),
    token,
    platform_name,
    true,
    timezone('utc', now())
  )
  on conflict (expo_push_token)
  do update set
    user_id = excluded.user_id,
    platform = excluded.platform,
    is_active = true,
    last_registered_at = excluded.last_registered_at
  returning * into upserted_row;

  return upserted_row;
end;
$$;

create or replace function public.mark_reminder_sent(
  target_assignment_id uuid
)
returns public.assignment_states
language plpgsql
security definer
as $$
declare
  updated_row public.assignment_states;
begin
  update public.assignment_states
  set
    reminder_last_sent_at = timezone('utc', now()),
    reminder_count = reminder_count + 1
  where assignment_id = target_assignment_id
  returning * into updated_row;

  return updated_row;
end;
$$;

create or replace function public.get_canvas_connection_status()
returns table (
  last_synced_at timestamptz,
  sync_status public.connection_sync_status,
  last_sync_error_message text,
  next_sync_at timestamptz
)
language sql
security invoker
as $$
  select
    cc.last_synced_at,
    cc.sync_status,
    cc.last_sync_error_message,
    cc.next_sync_at
  from public.canvas_connections cc
  where cc.user_id = auth.uid()
    and cc.is_active = true
  limit 1;
$$;

create or replace function public.get_dashboard_feed(limit_count integer default 50)
returns table (
  id uuid,
  course_id uuid,
  course_name text,
  name text,
  due_at timestamptz,
  points_possible numeric,
  canvas_submission_state text,
  override_status public.assignment_override_status,
  missing boolean,
  computed_importance_score integer,
  recommendation_reason text
)
language sql
security invoker
as $$
  select
    dac.id,
    dac.course_id,
    dac.course_name,
    dac.name,
    dac.due_at,
    dac.points_possible,
    dac.canvas_submission_state,
    dac.override_status,
    dac.missing,
    dac.computed_importance_score,
    dac.recommendation_reason
  from public.dashboard_assignment_candidates dac
  where dac.user_id = auth.uid()
    and dac.is_actionable = true
  order by dac.computed_importance_score desc, dac.due_at asc nulls last
  limit limit_count;
$$;

create or replace function public.get_due_reminder_candidates(limit_count integer default 50)
returns table (
  user_id uuid,
  assignment_id uuid,
  device_push_token_id uuid,
  expo_push_token text,
  assignment_name text,
  course_name text,
  due_at timestamptz,
  importance_score integer,
  priority text,
  message text
)
language sql
security definer
as $$
  select
    a.user_id,
    a.id as assignment_id,
    dpt.id as device_push_token_id,
    dpt.expo_push_token,
    a.name as assignment_name,
    c.name as course_name,
    a.due_at,
    a.computed_importance_score as importance_score,
    case
      when s.missing or (a.due_at is not null and a.due_at < timezone('utc', now())) then 'critical'
      when a.due_at is not null and a.due_at <= timezone('utc', now()) + interval '24 hours' then 'high'
      else 'medium'
    end as priority,
    case
      when s.missing or (a.due_at is not null and a.due_at < timezone('utc', now())) then
        'You may have a missing assignment. Check ' || a.name || ' in ' || c.name || '.'
      when a.due_at is not null and a.due_at <= timezone('utc', now()) + interval '24 hours' then
        a.name || ' is due soon in ' || c.name || '.'
      else
        a.name || ' is worth checking in ' || c.name || '.'
    end as message
  from public.assignments a
  join public.courses c on c.id = a.course_id
  join public.assignment_states s on s.assignment_id = a.id
  join public.reminder_preferences rp on rp.user_id = a.user_id
  join public.device_push_tokens dpt on dpt.user_id = a.user_id and dpt.is_active = true
  where rp.reminders_enabled = true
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

revoke all on public.canvas_connections from anon, authenticated;
grant execute on function public.get_canvas_connection_status() to authenticated;
grant execute on function public.get_dashboard_feed(integer) to authenticated;
grant execute on function public.register_device_push_token(text, text) to authenticated;
revoke all on function public.mark_reminder_sent(uuid) from public;
grant execute on function public.mark_reminder_sent(uuid) to service_role;
revoke all on function public.get_due_reminder_candidates(integer) from public;
grant execute on function public.get_due_reminder_candidates(integer) to service_role;
