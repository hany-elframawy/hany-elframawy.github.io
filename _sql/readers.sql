-- ============================================================
-- رسائل القراء — reader notes
-- What a reader writes on readers.html / en-readers.html lands
-- here, and only site administration can read it. Nothing is
-- published from this table: it is an inbox, not a public shelf.
-- Additive and idempotent: safe to run twice.
-- ============================================================

create table if not exists public.reader_notes (
  id         uuid primary key default gen_random_uuid(),
  name       text not null check (char_length(btrim(name)) between 1 and 80),
  email      text check (email is null or char_length(email) <= 200),
  edition    text check (edition is null or char_length(edition) <= 40),
  finished   text check (finished is null or char_length(finished) <= 60),
  rating     int  check (rating is null or rating between 1 and 5),
  newsletter boolean not null default false,
  body       text not null check (char_length(btrim(body)) between 3 and 4000),
  status     text not null default 'new' check (status in ('new','read','archived')),
  created_at timestamptz not null default now()
);

create index if not exists reader_notes_created_idx on public.reader_notes (created_at desc);
create index if not exists reader_notes_status_idx  on public.reader_notes (status, created_at desc);

alter table public.reader_notes enable row level security;
revoke all on public.reader_notes from anon, authenticated;

drop policy if exists reader_notes_admin on public.reader_notes;
create policy reader_notes_admin on public.reader_notes
  for all to authenticated
  using (public.is_admin())
  with check (public.is_admin());

grant select, insert, update, delete on public.reader_notes to authenticated;

-- ------------------------------------------------------------
-- the public submit path: no read, no update, no delete
-- ------------------------------------------------------------
create or replace function public.submit_reader_note(
  p_name       text,
  p_email      text    default null,
  p_edition    text    default null,
  p_finished   text    default null,
  p_rating     int     default null,
  p_newsletter boolean default false,
  p_body       text    default null,
  p_honeypot   text    default null
) returns void
language plpgsql security definer set search_path = public as $$
declare v_body text := btrim(coalesce(p_body, ''));
begin
  -- a filled honeypot is a bot: accept and drop
  if coalesce(btrim(p_honeypot), '') <> '' then return; end if;

  if coalesce(btrim(p_name), '') = '' then
    raise exception 'name_required' using errcode = '22023';
  end if;
  if char_length(v_body) < 3 then
    raise exception 'note_too_short' using errcode = '22023';
  end if;
  if char_length(v_body) > 4000 then
    raise exception 'note_too_long' using errcode = '22023';
  end if;
  if p_rating is not null and (p_rating < 1 or p_rating > 5) then
    raise exception 'bad_rating' using errcode = '22023';
  end if;

  -- the same text twice within ten minutes is one message, not two
  if exists (
    select 1 from public.reader_notes n
    where n.body = v_body and n.created_at > now() - interval '10 minutes'
  ) then
    return;
  end if;

  insert into public.reader_notes (name, email, edition, finished, rating, newsletter, body)
  values (
    btrim(p_name),
    nullif(btrim(coalesce(p_email, '')), ''),
    nullif(btrim(coalesce(p_edition, '')), ''),
    nullif(btrim(coalesce(p_finished, '')), ''),
    p_rating,
    coalesce(p_newsletter, false),
    v_body
  );
end $$;

revoke all on function public.submit_reader_note(text,text,text,text,int,boolean,text,text) from public;
grant execute on function public.submit_reader_note(text,text,text,text,int,boolean,text,text) to anon, authenticated;

-- ------------------------------------------------------------
-- administration
-- ------------------------------------------------------------
create or replace function public.admin_reader_notes(p_status text default 'new', p_limit int default 200)
returns table (id uuid, name text, email text, edition text, finished text,
               rating int, newsletter boolean, body text, status text, created_at timestamptz)
language sql security definer set search_path = public as $$
  select n.id, n.name, n.email, n.edition, n.finished,
         n.rating, n.newsletter, n.body, n.status, n.created_at
  from public.reader_notes n
  where public.is_admin()
    and (coalesce(p_status, 'new') = 'all' or n.status = coalesce(p_status, 'new'))
  order by n.created_at desc
  limit least(coalesce(p_limit, 200), 500);
$$;

revoke all on function public.admin_reader_notes(text,int) from public, anon;
grant execute on function public.admin_reader_notes(text,int) to authenticated;

create or replace function public.admin_set_reader_note(p_id uuid, p_status text)
returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'not_admin' using errcode = '42501';
  end if;
  if p_status not in ('new', 'read', 'archived') then
    raise exception 'bad_status' using errcode = '22023';
  end if;
  update public.reader_notes set status = p_status where id = p_id;
end $$;

revoke all on function public.admin_set_reader_note(uuid,text) from public, anon;
grant execute on function public.admin_set_reader_note(uuid,text) to authenticated;

create or replace function public.admin_reader_notes_new_count()
returns int
language sql security definer set search_path = public as $$
  select case when public.is_admin()
              then (select count(*)::int from public.reader_notes where status = 'new')
              else 0 end;
$$;

revoke all on function public.admin_reader_notes_new_count() from public, anon;
grant execute on function public.admin_reader_notes_new_count() to authenticated;
