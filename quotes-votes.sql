-- ============================================================
-- لايك وديسلايك على الاقتباسات
-- One row per device per quote: changing your mind moves the vote,
-- it never adds a second one. Additive and idempotent.
-- Run in the Supabase SQL editor as postgres.
--
-- What this can and cannot do: there are no reader accounts, so a
-- vote is bound to a device id the browser generates and keeps, not
-- to a person. The primary key stops the same device counting twice
-- and stops a switch from becoming an extra vote. It does not stop
-- someone who clears storage or calls the API with a fresh id.
-- ============================================================

create table if not exists public.quote_votes (
  quote_id   uuid     not null references public.quotes(id) on delete cascade,
  voter_id   text     not null check (voter_id ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'),
  vote       smallint not null check (vote in (-1, 1)),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (quote_id, voter_id)
);

comment on table public.quote_votes is
  'صوت واحد لكل جهاز لكل اقتباس: تغيير الرأي بيحرّك الصوت، مش بيضيف صوت تاني';

alter table public.quote_votes enable row level security;
revoke all on public.quote_votes from anon, authenticated;

-- العدادات بس هي اللي بتخرج للجمهور، من غير أي معرّف جهاز
create or replace view public.quote_votes_public as
select quote_id,
       count(*) filter (where vote =  1)::int as likes,
       count(*) filter (where vote = -1)::int as dislikes
  from public.quote_votes
 group by quote_id;

grant select on public.quote_votes_public to anon, authenticated;

-- التصويت بيمر من هنا: بيتحقق من الشكل، وبيرجّع العدادات الجديدة
create or replace function public.quote_vote(p_quote uuid, p_voter text, p_vote smallint)
returns table (likes int, dislikes int)
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_vote is null or p_vote not in (-1, 0, 1) then
    raise exception 'vote must be -1, 0 or 1';
  end if;
  if p_voter is null
     or p_voter !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    raise exception 'voter id must be a lowercase uuid';
  end if;
  if not exists (select 1 from public.quotes q where q.id = p_quote) then
    raise exception 'no such quote';
  end if;

  if p_vote = 0 then
    delete from public.quote_votes v
     where v.quote_id = p_quote and v.voter_id = p_voter;
  else
    insert into public.quote_votes as v (quote_id, voter_id, vote)
    values (p_quote, p_voter, p_vote)
    on conflict (quote_id, voter_id) do update
      set vote = excluded.vote,
          updated_at = now()
      where v.vote is distinct from excluded.vote;
  end if;

  return query
    select count(*) filter (where v.vote =  1)::int,
           count(*) filter (where v.vote = -1)::int
      from public.quote_votes v
     where v.quote_id = p_quote;
end;
$$;

revoke all on function public.quote_vote(uuid, text, smallint) from public;
grant execute on function public.quote_vote(uuid, text, smallint) to anon, authenticated;
