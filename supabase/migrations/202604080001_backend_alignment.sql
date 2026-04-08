alter table public.assignment_states
  add column if not exists override_needs_review boolean not null default false,
  add column if not exists override_last_reconciled_at timestamptz,
  add column if not exists override_reconciliation_note text;

create index if not exists idx_reminder_deliveries_user_id_sent_at
  on public.reminder_deliveries(user_id, sent_at desc);
