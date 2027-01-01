-- ============================================================
-- المراجعات تنتظر إدارة الموقع قبل النشر
-- Reader reviews wait for site administration before they are public.
-- Additive and idempotent: safe to run twice.
-- ============================================================

-- 1. allow 'pending' and make it the default for anything new
do $$
declare c record;
begin
  for c in
    select conname from pg_constraint
    where conrelid = 'public.reviews'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%status%'
  loop
    execute format('alter table public.reviews drop constraint %I', c.conname);
  end loop;

  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.reviews'::regclass and conname = 'reviews_status_check'
  ) then
    alter table public.reviews
      add constraint reviews_status_check check (status in ('pending','published','hidden'));
  end if;
end $$;

alter table public.reviews alter column status set default 'pending';

-- 2. the public submit path writes 'pending' and nothing else
drop function if exists public.submit_review(uuid,int,text,text,text,text);

create or replace function public.submit_review(
  p_novel_id uuid,
  p_rating   int,
  p_body     text,
  p_name     text,
  p_email    text,
  p_honeypot text default null
) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_body text := btrim(coalesce(p_body, ''));
  v_name text := btrim(coalesce(p_name, ''));
  v_mail text := btrim(coalesce(p_email, ''));
begin
  if coalesce(btrim(p_honeypot), '') <> '' then return; end if;

  if p_novel_id is null or not exists (select 1 from public.novels n where n.id = p_novel_id) then
    raise exception 'novel_not_found' using errcode = '22023';
  end if;
  if p_rating is null or p_rating < 1 or p_rating > 5 then
    raise exception 'bad_rating' using errcode = '22023';
  end if;
  if char_length(v_body) < 3 then
    raise exception 'review_too_short' using errcode = '22023';
  end if;
  if char_length(v_body) > 3000 then
    raise exception 'review_too_long' using errcode = '22023';
  end if;
  if char_length(v_name) < 2 or char_length(v_name) > 60 then
    raise exception 'bad_name' using errcode = '22023';
  end if;
  if v_mail = '' or v_mail !~ '^[^@[:space:]]+@[^@[:space:]]+\.[a-zA-Z]{2,}$' then
    raise exception 'bad_email' using errcode = '22023';
  end if;

  insert into public.reviews (novel_id, rating, body, reader_name, reader_email, status)
  values (p_novel_id, p_rating, v_body, v_name, v_mail, 'pending');
end $$;

revoke all on function public.submit_review(uuid,int,text,text,text,text) from public;
grant execute on function public.submit_review(uuid,int,text,text,text,text) to anon, authenticated;

-- 3. what the public can read: published rows only, through the view
--    (reviews_public already filters status = 'published'; nothing to change)
--    what administration reads: admin_reviews(p_status), already a function
--    of the status argument, so 'pending' works without a change.
