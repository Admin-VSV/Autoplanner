-- Scale safety: make background workers claim bounded batches instead of scanning global tables.

create index if not exists idx_device_push_tokens_active_user_id_id
  on public.device_push_tokens(user_id, id)
  where is_active = true;

create index if not exists idx_reminder_preferences_enabled_user_id
  on public.reminder_preferences(user_id)
  where reminders_enabled = true;

create or replace function public.get_due_canvas_connections(limit_count integer default 25)
returns table (
  id uuid,
  user_id uuid,
  canvas_domain text,
  access_token text,
  refresh_token text,
  token_expires_at timestamptz
)
language sql
security definer
as $$
  with bounded as (
    select least(greatest(coalesce(limit_count, 25), 1), 100) as batch_limit
  ),
  due as (
    select cc.id
    from public.canvas_connections cc, bounded
    where cc.is_active = true
      and cc.next_sync_at <= timezone('utc', now())
      and cc.sync_status <> 'syncing'
    order by cc.next_sync_at asc
    limit (select batch_limit from bounded)
    for update of cc skip locked
  ),
  claimed as (
    update public.canvas_connections cc
    set
      sync_status = 'syncing',
      updated_at = timezone('utc', now())
    from due
    where cc.id = due.id
    returning
      cc.id,
      cc.user_id,
      cc.canvas_domain,
      cc.access_token,
      cc.refresh_token,
      cc.token_expires_at
  )
  select * from claimed;
$$;

create or replace function public.get_due_calendar_feed_connections(limit_count integer default 25)
returns table (
  id uuid,
  user_id uuid,
  feed_url text
)
language sql
security definer
as $$
  with bounded as (
    select least(greatest(coalesce(limit_count, 25), 1), 100) as batch_limit
  ),
  due as (
    select cfc.id
    from public.calendar_feed_connections cfc, bounded
    where cfc.is_active = true
      and cfc.next_sync_at <= timezone('utc', now())
      and cfc.sync_status <> 'syncing'
    order by cfc.next_sync_at asc
    limit (select batch_limit from bounded)
    for update of cfc skip locked
  ),
  claimed as (
    update public.calendar_feed_connections cfc
    set
      sync_status = 'syncing',
      updated_at = timezone('utc', now())
    from due
    where cfc.id = due.id
    returning
      cfc.id,
      cfc.user_id,
      cfc.feed_url
  )
  select * from claimed;
$$;

create or replace function public.get_active_reminder_user_batch(
  limit_count integer default 100,
  cursor_user_id uuid default null,
  shard_count integer default 1,
  shard_index integer default 0
)
returns table (
  user_id uuid
)
language sql
security definer
as $$
  with bounded as (
    select
      least(greatest(coalesce(limit_count, 100), 1), 500) as batch_limit,
      least(greatest(coalesce(shard_count, 1), 1), 4096) as total_shards,
      greatest(coalesce(shard_index, 0), 0) as requested_shard
  )
  select distinct dpt.user_id
  from public.device_push_tokens dpt
  left join public.reminder_preferences rp on rp.user_id = dpt.user_id
  cross join bounded
  where dpt.is_active = true
    and coalesce(rp.reminders_enabled, true) = true
    and (cursor_user_id is null or dpt.user_id > cursor_user_id)
    and bounded.requested_shard < bounded.total_shards
    and mod(
      hashtext(dpt.user_id::text)::bigint + 2147483648,
      bounded.total_shards::bigint
    ) = bounded.requested_shard
  order by dpt.user_id asc
  limit (select batch_limit from bounded);
$$;

revoke all on function public.get_due_canvas_connections(integer) from public;
grant execute on function public.get_due_canvas_connections(integer) to service_role;

revoke all on function public.get_due_calendar_feed_connections(integer) from public;
grant execute on function public.get_due_calendar_feed_connections(integer) to service_role;

revoke all on function public.get_active_reminder_user_batch(integer, uuid, integer, integer) from public;
grant execute on function public.get_active_reminder_user_batch(integer, uuid, integer, integer) to service_role;
