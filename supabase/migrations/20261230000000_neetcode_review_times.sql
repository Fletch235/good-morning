alter table public.neetcode_progress
  add column if not exists review_times timestamptz[] not null default '{}';

comment on column public.neetcode_progress.review_times is 'Time of every review after the problem was first marked done. Set by trigger; users can read it but not write it.';

create or replace function public.record_neetcode_review()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.review_times := old.review_times || now();
  return new;
end;
$$;

drop trigger if exists on_neetcode_review on public.neetcode_progress;
create trigger on_neetcode_review
  before update of review_card on public.neetcode_progress
  for each row execute function public.record_neetcode_review();
