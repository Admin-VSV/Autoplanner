create or replace function public.handle_new_user_defaults()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (user_id)
  values (new.id)
  on conflict (user_id) do nothing;

  insert into public.reminder_preferences (
    user_id,
    reminders_enabled,
    preferred_channel,
    max_daily_reminders
  )
  values (
    new.id,
    true,
    'push',
    2
  )
  on conflict (user_id) do nothing;

  return new;
end;
$$;

drop trigger if exists on_auth_user_created_defaults on auth.users;

create trigger on_auth_user_created_defaults
after insert on auth.users
for each row execute procedure public.handle_new_user_defaults();

insert into public.reminder_preferences (
  user_id,
  reminders_enabled,
  preferred_channel,
  max_daily_reminders
)
select
  au.id,
  true,
  'push',
  2
from auth.users au
where not exists (
  select 1
  from public.reminder_preferences rp
  where rp.user_id = au.id
);

create or replace function public.get_reminder_preferences()
returns public.reminder_preferences
language plpgsql
security invoker
as $$
declare
  current_row public.reminder_preferences;
begin
  insert into public.reminder_preferences (
    user_id,
    reminders_enabled,
    preferred_channel,
    max_daily_reminders
  )
  values (
    auth.uid(),
    true,
    'push',
    2
  )
  on conflict (user_id) do nothing;

  select *
  into current_row
  from public.reminder_preferences
  where user_id = auth.uid();

  return current_row;
end;
$$;

create or replace function public.upsert_reminder_preferences(
  next_reminders_enabled boolean,
  next_preferred_channel public.reminder_channel,
  next_quiet_hours_start time default null,
  next_quiet_hours_end time default null,
  next_max_daily_reminders integer default 2
)
returns public.reminder_preferences
language plpgsql
security invoker
as $$
declare
  upserted_row public.reminder_preferences;
begin
  insert into public.reminder_preferences (
    user_id,
    reminders_enabled,
    preferred_channel,
    quiet_hours_start,
    quiet_hours_end,
    max_daily_reminders
  )
  values (
    auth.uid(),
    next_reminders_enabled,
    next_preferred_channel,
    next_quiet_hours_start,
    next_quiet_hours_end,
    greatest(0, coalesce(next_max_daily_reminders, 2))
  )
  on conflict (user_id)
  do update set
    reminders_enabled = excluded.reminders_enabled,
    preferred_channel = excluded.preferred_channel,
    quiet_hours_start = excluded.quiet_hours_start,
    quiet_hours_end = excluded.quiet_hours_end,
    max_daily_reminders = excluded.max_daily_reminders
  returning * into upserted_row;

  return upserted_row;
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
security definer
set search_path = public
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

revoke all on function public.get_due_reminder_candidates(integer) from public;
revoke all on function public.get_due_reminder_candidates(integer) from service_role;

comment on function public.get_due_reminder_candidates(integer)
is 'Deprecated. Use the StudyPlanner snapshot service plus reminder-dispatch worker as the reminder source of truth.';

grant execute on function public.get_reminder_preferences() to authenticated;
grant execute on function public.upsert_reminder_preferences(boolean, public.reminder_channel, time, time, integer) to authenticated;
grant execute on function public.get_canvas_connection_status() to authenticated;
