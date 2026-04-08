create or replace function public.get_canvas_connection_details()
returns table (
  canvas_domain text,
  last_synced_at timestamptz,
  sync_status public.connection_sync_status,
  last_sync_error_message text,
  next_sync_at timestamptz
)
language sql
security invoker
as $$
  select
    cc.canvas_domain,
    cc.last_synced_at,
    cc.sync_status,
    cc.last_sync_error_message,
    cc.next_sync_at
  from public.canvas_connections cc
  where cc.user_id = auth.uid()
    and cc.is_active = true
  limit 1;
$$;

grant execute on function public.get_canvas_connection_details() to authenticated;
