create type public.canvas_connection_auth_method as enum (
  'oauth',
  'personal_token'
);

alter table public.canvas_connections
  add column auth_method public.canvas_connection_auth_method not null default 'oauth',
  add column token_last_validated_at timestamptz;
