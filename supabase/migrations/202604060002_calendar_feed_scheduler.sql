alter table public.calendar_feed_connections
  add column sync_status public.connection_sync_status not null default 'idle',
  add column next_sync_at timestamptz not null default timezone('utc', now());

create index idx_calendar_feed_connections_next_sync
  on public.calendar_feed_connections(is_active, next_sync_at)
  where is_active = true;

create or replace function public.get_due_calendar_feed_connections(limit_count integer default 25)
returns table (
  id uuid,
  user_id uuid,
  feed_url text
)
language sql
security definer
as $$
  select
    cfc.id,
    cfc.user_id,
    cfc.feed_url
  from public.calendar_feed_connections cfc
  where cfc.is_active = true
    and cfc.next_sync_at <= timezone('utc', now())
    and cfc.sync_status <> 'syncing'
  order by cfc.next_sync_at asc
  limit limit_count;
$$;

revoke all on function public.get_due_calendar_feed_connections(integer) from public;
grant execute on function public.get_due_calendar_feed_connections(integer) to service_role;
