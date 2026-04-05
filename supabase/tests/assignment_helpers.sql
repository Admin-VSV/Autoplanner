begin;

create extension if not exists pgtap;
select plan(3);

select is(
  public.assignment_is_actionable('already_submitted', 'submitted', timezone('utc', now()), false, false),
  false,
  'manual already_submitted override wins over Canvas submission state'
);

select is(
  public.assignment_is_actionable('none', 'submitted', timezone('utc', now()), true, false),
  true,
  'missing submitted work remains actionable'
);

select is(
  public.assignment_is_actionable('none', 'graded', timezone('utc', now()), false, true),
  false,
  'excused work is not actionable'
);

select * from finish();
rollback;