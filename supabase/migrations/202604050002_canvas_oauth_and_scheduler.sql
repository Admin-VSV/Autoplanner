create type public.connection_sync_status as enum (
  'idle',
  'syncing',
  'error'
);

create table public.canvas_oauth_states (
  state text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  canvas_domain text not null,
  expires_at timestamptz not null,
  created_at timestamptz not null default timezone('utc', now())
);

alter table public.canvas_connections
  add column sync_status public.connection_sync_status not null default 'idle',
  add column next_sync_at timestamptz not null default timezone('utc', now()),
  add column last_sync_error_at timestamptz,
  add column last_sync_error_message text;

create index idx_canvas_connections_next_sync
  on public.canvas_connections(is_active, next_sync_at)
  where is_active = true;

alter table public.canvas_oauth_states enable row level security;

create policy "canvas oauth states are isolated per user"
on public.canvas_oauth_states
for all
using (auth.uid() = user_id)
with check (auth.uid() = user_id);

create or replace function public.consume_canvas_oauth_state(target_state text)
returns table (
  state text,
  user_id uuid,
  canvas_domain text
)
language plpgsql
security definer
as $$
declare
  now_utc timestamptz := timezone('utc', now());
begin
  return query
  delete from public.canvas_oauth_states
  where canvas_oauth_states.state = target_state
    and expires_at > now_utc
  returning canvas_oauth_states.state, canvas_oauth_states.user_id, canvas_oauth_states.canvas_domain;
end;
$$;

revoke all on function public.consume_canvas_oauth_state(text) from public;
grant execute on function public.consume_canvas_oauth_state(text) to service_role;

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
  select
    cc.id,
    cc.user_id,
    cc.canvas_domain,
    cc.access_token,
    cc.refresh_token,
    cc.token_expires_at
  from public.canvas_connections cc
  where cc.is_active = true
    and cc.next_sync_at <= timezone('utc', now())
    and cc.sync_status <> 'syncing'
  order by cc.next_sync_at asc
  limit limit_count;
$$;

revoke all on function public.get_due_canvas_connections(integer) from public;
grant execute on function public.get_due_canvas_connections(integer) to service_role;