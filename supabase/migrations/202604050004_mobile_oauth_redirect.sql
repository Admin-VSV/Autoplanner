alter table public.canvas_oauth_states
  add column app_redirect_url text;

drop function if exists public.consume_canvas_oauth_state(text);

create or replace function public.consume_canvas_oauth_state(target_state text)
returns table (
  state text,
  user_id uuid,
  canvas_domain text,
  app_redirect_url text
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
  returning
    canvas_oauth_states.state,
    canvas_oauth_states.user_id,
    canvas_oauth_states.canvas_domain,
    canvas_oauth_states.app_redirect_url;
end;
$$;

revoke all on function public.consume_canvas_oauth_state(text) from public;
grant execute on function public.consume_canvas_oauth_state(text) to service_role;
