-- ============================================================
-- مساحة الكاتب — phase one schema
-- Project: yjvwpdsirrdfumobttne (hany-elframawy-site)
-- Run once in the Supabase SQL editor as postgres.
--
-- Confidentiality model, in one place:
--   * Every manuscript row carries owner_id and RLS allows only owner_id = auth.uid().
--   * There is NO admin policy on works or chapters. Hany cannot read a body.
--   * The owner's analytics come from public.admin_workspace_stats(), which
--     returns counts and timestamps only, never text and never a title.
--   * Contact details live in their own table, readable by the writer and by
--     the admin (the house has to be able to reach a writer).
--   * Every child row cascades from auth.users, so deleting the account
--     deletes everything the writer wrote.
-- ============================================================

begin;

-- ------------------------------------------------------------
-- 1. works — one manuscript
-- ------------------------------------------------------------
create table if not exists public.works (
  id           uuid primary key default gen_random_uuid(),
  owner_id     uuid not null references auth.users(id) on delete cascade,
  title        text not null default 'عمل بلا عنوان'
                 check (char_length(title) between 1 and 160),
  subtitle     text check (subtitle is null or char_length(subtitle) <= 160),
  kind         text not null default 'novel'
                 check (kind in ('novel','screenplay','short_story')),
  author_name  text check (author_name is null or char_length(author_name) <= 120),
  typeface     text not null default 'naskh'
                 check (typeface in ('naskh','amiri','system')),
  font_size    int  not null default 20 check (font_size between 14 and 34),
  line_height  numeric(3,2) not null default 2.00
                 check (line_height between 1.40 and 3.00),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  last_wrote_at timestamptz
);
create index if not exists works_owner_idx on public.works (owner_id, updated_at desc);

alter table public.works enable row level security;

drop policy if exists works_select_own on public.works;
create policy works_select_own on public.works
  for select to authenticated using (owner_id = (select auth.uid()));

drop policy if exists works_insert_own on public.works;
create policy works_insert_own on public.works
  for insert to authenticated with check (owner_id = (select auth.uid()));

drop policy if exists works_update_own on public.works;
create policy works_update_own on public.works
  for update to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));

drop policy if exists works_delete_own on public.works;
create policy works_delete_own on public.works
  for delete to authenticated using (owner_id = (select auth.uid()));

revoke all on public.works from anon, authenticated;
grant select, insert, update, delete on public.works to authenticated;

-- ------------------------------------------------------------
-- 2. chapters — the text
--    rev is the optimistic-concurrency counter: an update must
--    match the rev the client last saw, so two tabs or two
--    devices cannot silently overwrite each other.
-- ------------------------------------------------------------
create table if not exists public.chapters (
  id          uuid primary key default gen_random_uuid(),
  work_id     uuid not null references public.works(id) on delete cascade,
  owner_id    uuid not null references auth.users(id) on delete cascade,
  title       text not null default 'فصل'
                check (char_length(title) between 1 and 160),
  body        text not null default '' check (char_length(body) <= 2000000),
  position    int  not null default 0,
  rev         int  not null default 0 check (rev >= 0),
  word_count  int  not null default 0 check (word_count >= 0),
  char_count  int  not null default 0 check (char_count >= 0),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists chapters_work_idx on public.chapters (work_id, position, created_at);
create index if not exists chapters_owner_idx on public.chapters (owner_id);

alter table public.chapters enable row level security;

drop policy if exists chapters_select_own on public.chapters;
create policy chapters_select_own on public.chapters
  for select to authenticated using (owner_id = (select auth.uid()));

drop policy if exists chapters_insert_own on public.chapters;
create policy chapters_insert_own on public.chapters
  for insert to authenticated with check (
    owner_id = (select auth.uid())
    and exists (select 1 from public.works w
                 where w.id = work_id and w.owner_id = (select auth.uid()))
  );

drop policy if exists chapters_update_own on public.chapters;
create policy chapters_update_own on public.chapters
  for update to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));

drop policy if exists chapters_delete_own on public.chapters;
create policy chapters_delete_own on public.chapters
  for delete to authenticated using (owner_id = (select auth.uid()));

revoke all on public.chapters from anon, authenticated;
grant select, insert, update, delete on public.chapters to authenticated;

-- ------------------------------------------------------------
-- 3. workspace_exports — metadata only, for the activity view
-- ------------------------------------------------------------
create table if not exists public.workspace_exports (
  id            bigserial primary key,
  owner_id      uuid not null references auth.users(id) on delete cascade,
  work_id       uuid references public.works(id) on delete set null,
  kind          text not null check (kind in ('work','chapter')),
  chapter_count int  not null default 0,
  word_count    int  not null default 0,
  created_at    timestamptz not null default now()
);
create index if not exists exports_owner_idx on public.workspace_exports (owner_id, created_at desc);

alter table public.workspace_exports enable row level security;

drop policy if exists exports_select_own on public.workspace_exports;
create policy exports_select_own on public.workspace_exports
  for select to authenticated using (owner_id = (select auth.uid()));

drop policy if exists exports_insert_own on public.workspace_exports;
create policy exports_insert_own on public.workspace_exports
  for insert to authenticated with check (owner_id = (select auth.uid()));

revoke all on public.workspace_exports from anon, authenticated;
grant select, insert on public.workspace_exports to authenticated;
-- the bigserial needs its sequence, or an insert fails with "permission denied for sequence"
grant usage, select on all sequences in schema public to authenticated;

-- ------------------------------------------------------------
-- 4. writer_contacts — the writer's own contact details.
--    Private by default; the admin (the house) can read them,
--    because reaching a writer is the point of collecting them.
-- ------------------------------------------------------------
create table if not exists public.writer_contacts (
  owner_id   uuid primary key references auth.users(id) on delete cascade,
  full_name  text check (full_name is null or char_length(full_name) <= 120),
  email      text check (email is null or email ~* '^[^@\s]{1,64}@[^@\s]{1,190}\.[A-Za-z]{2,20}$'),
  phone      text check (phone is null or char_length(phone) <= 40),
  country    text check (country is null or char_length(country) <= 60),
  city       text check (city is null or char_length(city) <= 80),
  website    text check (website is null or website ~* '^https://[^ "<>]{4,300}$'),
  note       text check (note is null or char_length(note) <= 600),
  updated_at timestamptz not null default now()
);

alter table public.writer_contacts enable row level security;

drop policy if exists contacts_select on public.writer_contacts;
create policy contacts_select on public.writer_contacts
  for select to authenticated using (owner_id = (select auth.uid()) or public.is_admin());

drop policy if exists contacts_insert_own on public.writer_contacts;
create policy contacts_insert_own on public.writer_contacts
  for insert to authenticated with check (owner_id = (select auth.uid()));

drop policy if exists contacts_update_own on public.writer_contacts;
create policy contacts_update_own on public.writer_contacts
  for update to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));

drop policy if exists contacts_delete_own on public.writer_contacts;
create policy contacts_delete_own on public.writer_contacts
  for delete to authenticated using (owner_id = (select auth.uid()));

revoke all on public.writer_contacts from anon, authenticated;
grant select, insert, update, delete on public.writer_contacts to authenticated;

-- ------------------------------------------------------------
-- 4b. proof_requests — a writer asks for a proofreading quote.
--     The row carries a word count and a way to reach the writer.
--     It never carries the manuscript, and there is no price field:
--     nothing here can imply a fixed cost.
-- ------------------------------------------------------------
create table if not exists public.proof_requests (
  id           uuid primary key default gen_random_uuid(),
  owner_id     uuid not null references auth.users(id) on delete cascade,
  work_id      uuid references public.works(id) on delete set null,
  kind         text not null default 'novel',
  word_count   int  not null default 0 check (word_count >= 0),
  chapter_count int not null default 0 check (chapter_count >= 0),
  contact_name text check (contact_name is null or char_length(contact_name) <= 120),
  contact      text check (contact is null or char_length(contact) <= 200),
  note         text check (note is null or char_length(note) <= 600),
  status       text not null default 'new' check (status in ('new','answered','closed')),
  created_at   timestamptz not null default now()
);
create index if not exists proof_owner_idx on public.proof_requests (owner_id, created_at desc);

alter table public.proof_requests enable row level security;

drop policy if exists proof_select on public.proof_requests;
create policy proof_select on public.proof_requests
  for select to authenticated using (owner_id = (select auth.uid()) or public.is_admin());

drop policy if exists proof_insert_own on public.proof_requests;
create policy proof_insert_own on public.proof_requests
  for insert to authenticated with check (owner_id = (select auth.uid()));

drop policy if exists proof_update_admin on public.proof_requests;
create policy proof_update_admin on public.proof_requests
  for update to authenticated using (public.is_admin()) with check (public.is_admin());

revoke all on public.proof_requests from anon, authenticated;
grant select, insert, update on public.proof_requests to authenticated;

-- ------------------------------------------------------------
-- 5. Triggers: timestamps, and last_wrote_at on the work
-- ------------------------------------------------------------
create or replace function public.works_touch()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  new.updated_at := now();
  if new.title is null or btrim(new.title) = '' then new.title := 'عمل بلا عنوان'; end if;
  return new;
end; $$;

drop trigger if exists works_touch_t on public.works;
create trigger works_touch_t before update on public.works
  for each row execute function public.works_touch();

create or replace function public.chapters_touch()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' then
    new.updated_at := now();
    if new.owner_id <> old.owner_id then raise exception 'immutable_owner'; end if;
    if new.work_id  <> old.work_id  then raise exception 'immutable_work';  end if;
  end if;
  update public.works
     set last_wrote_at = now(), updated_at = now()
   where id = new.work_id;
  return new;
end; $$;

drop trigger if exists chapters_touch_t on public.chapters;
create trigger chapters_touch_t before insert or update on public.chapters
  for each row execute function public.chapters_touch();

-- ------------------------------------------------------------
-- 6. Owner analytics — counts and timestamps, never text
-- ------------------------------------------------------------
create or replace function public.admin_workspace_stats()
returns table (
  owner_id      uuid,
  username      text,
  display_name  text,
  works_count   int,
  chapters_count int,
  words         bigint,
  chars         bigint,
  last_wrote_at timestamptz,
  exports_count int,
  last_export_at timestamptz,
  has_contact   boolean
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'not_admin' using errcode = '42501';
  end if;
  return query
    select p.id,
           p.username,
           p.display_name,
           coalesce(w.n, 0)::int,
           coalesce(c.n, 0)::int,
           coalesce(c.words, 0)::bigint,
           coalesce(c.chars, 0)::bigint,
           c.last_write,
           coalesce(e.n, 0)::int,
           e.last_export,
           (ct.owner_id is not null)
      from public.profiles p
      left join (select w0.owner_id, count(*) n, max(w0.updated_at) last_write
                   from public.works w0 group by w0.owner_id) w on w.owner_id = p.id
      left join (select c0.owner_id, count(*) n, sum(c0.word_count) words,
                        sum(c0.char_count) chars, max(c0.updated_at) last_write
                   from public.chapters c0 group by c0.owner_id) c on c.owner_id = p.id
      left join (select e0.owner_id, count(*) n, max(e0.created_at) last_export
                   from public.workspace_exports e0 group by e0.owner_id) e on e.owner_id = p.id
      left join public.writer_contacts ct on ct.owner_id = p.id
     order by coalesce(c.last_write, w.last_write) desc nulls last, p.created_at desc;
end; $$;

revoke all on function public.admin_workspace_stats() from public, anon;
grant execute on function public.admin_workspace_stats() to authenticated;

-- ------------------------------------------------------------
-- 6b. If an older copy of this file already created works, add kind.
-- ------------------------------------------------------------
alter table public.works add column if not exists kind text not null default 'novel'
  check (kind in ('novel','screenplay','short_story'));


-- ============================================================
-- 8. Staff, rates and proofreading jobs (a ledger, not a payment system)
--    Money is stored as integers in the smallest unit (piastres).
--    A job copies the rate that applied to it when it is created and
--    never recomputes it: changing a rate later changes new work only.
-- ============================================================

-- 8.1 staff and roles. A person can hold more than one role.
create table if not exists public.staff (
  user_id      uuid primary key references auth.users(id) on delete cascade,
  roles        text[] not null default '{}'
                 check (roles <@ array['admin','editor','proofreader']),
  display_name text check (display_name is null or char_length(display_name) <= 120),
  active       boolean not null default true,
  created_at   timestamptz not null default now()
);
alter table public.staff enable row level security;
revoke all on public.staff from anon, authenticated;

create or replace function public.has_role(p_role text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.staff s
     where s.user_id = auth.uid() and s.active and p_role = any (s.roles)
  );
$$;
revoke all on function public.has_role(text) from public;
grant execute on function public.has_role(text) to authenticated;

create or replace function public.is_staff_admin()
returns boolean language sql stable security definer set search_path = '' as $$
  select public.is_admin() or public.has_role('admin');
$$;
revoke all on function public.is_staff_admin() from public;
grant execute on function public.is_staff_admin() to authenticated;

-- 8.2 rates, per service and per role. He edits a row; no deploy.
create table if not exists public.service_rates (
  id                   uuid primary key default gen_random_uuid(),
  service              text not null default 'proofreading',
  role                 text not null default 'proofreader',
  client_price_per_word int not null check (client_price_per_word >= 0),
  payout_per_word       int not null check (payout_per_word >= 0),
  currency             text not null default 'EGP' check (char_length(currency) = 3),
  active               boolean not null default true,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  check (payout_per_word <= client_price_per_word)
);
create unique index if not exists service_rates_one_active
  on public.service_rates (service, role) where active;

alter table public.service_rates enable row level security;
revoke all on public.service_rates from anon, authenticated;
grant select, insert, update on public.service_rates to authenticated;

drop policy if exists rates_admin on public.service_rates;
create policy rates_admin on public.service_rates
  for all to authenticated using (public.is_staff_admin()) with check (public.is_staff_admin());

insert into public.service_rates (service, role, client_price_per_word, payout_per_word, currency)
select 'proofreading', 'proofreader', 10, 6, 'EGP'
where not exists (select 1 from public.service_rates where service = 'proofreading' and active);

-- 8.3 jobs. Every figure is computed here and stored here.
create table if not exists public.proof_jobs (
  id                    uuid primary key default gen_random_uuid(),
  request_id            uuid references public.proof_requests(id) on delete set null,
  work_id               uuid references public.works(id) on delete set null,
  author_id             uuid not null references auth.users(id) on delete cascade,
  assignee_id           uuid references auth.users(id) on delete set null,
  word_count            int  not null check (word_count >= 0),
  status                text not null default 'new'
                          check (status in ('new','assigned','in_progress','done','cancelled')),
  currency              text not null default 'EGP',
  client_price_per_word int  not null check (client_price_per_word >= 0),
  payout_per_word       int  not null check (payout_per_word >= 0),
  client_total          int  not null default 0 check (client_total >= 0),
  payout_total          int  not null default 0 check (payout_total >= 0),
  margin                int  not null default 0 check (margin >= 0),
  created_at            timestamptz not null default now(),
  assigned_at           timestamptz,
  completed_at          timestamptz,
  updated_at            timestamptz not null default now()
);
create index if not exists jobs_author_idx on public.proof_jobs (author_id, created_at desc);
create index if not exists jobs_assignee_idx on public.proof_jobs (assignee_id, created_at desc);

alter table public.proof_jobs enable row level security;
revoke all on public.proof_jobs from anon, authenticated;
grant select on public.proof_jobs to authenticated;

drop policy if exists jobs_admin_read on public.proof_jobs;
create policy jobs_admin_read on public.proof_jobs
  for select to authenticated using (public.is_staff_admin());

create or replace function public.proof_jobs_before()
returns trigger language plpgsql security definer set search_path = '' as $$
declare r record;
begin
  if tg_op = 'INSERT' then
    if new.client_price_per_word is null or new.payout_per_word is null then
      select * into r from public.service_rates
        where service = 'proofreading' and role = 'proofreader' and active
        order by created_at desc limit 1;
      if not found then raise exception 'no_active_rate'; end if;
      new.client_price_per_word := coalesce(new.client_price_per_word, r.client_price_per_word);
      new.payout_per_word       := coalesce(new.payout_per_word, r.payout_per_word);
      new.currency              := coalesce(new.currency, r.currency);
    end if;
    new.client_total := new.client_price_per_word * new.word_count;
    new.payout_total := new.payout_per_word * new.word_count;
    new.margin       := new.client_total - new.payout_total;
    new.updated_at   := now();
    if new.assignee_id is not null then new.assigned_at := now(); end if;
  else
    if new.client_price_per_word <> old.client_price_per_word
       or new.payout_per_word <> old.payout_per_word
       or new.word_count <> old.word_count
       or new.client_total <> old.client_total
       or new.payout_total <> old.payout_total
       or new.margin <> old.margin then
      raise exception 'job_figures_immutable';
    end if;
    new.updated_at := now();
    if new.assignee_id is distinct from old.assignee_id then new.assigned_at := now(); end if;
    if new.status = 'done' and old.status <> 'done' then new.completed_at := now(); end if;
    if new.status <> 'done' then new.completed_at := null; end if;
  end if;
  return new;
end; $$;

drop trigger if exists proof_jobs_before_t on public.proof_jobs;
create trigger proof_jobs_before_t before insert or update on public.proof_jobs
  for each row execute function public.proof_jobs_before();


-- 8.4 Who may do what, and what each side is allowed to see.
--     The base table has no policy for an author or a proofreader, so a
--     direct query returns nothing for them. The only way in is a function
--     whose return type does not contain the other side's number.
create or replace function public.admin_create_job(p_request_id uuid, p_assignee uuid default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare r record; v_id uuid;
begin
  if not public.is_staff_admin() then raise exception 'not_admin' using errcode = '42501'; end if;
  select * into r from public.proof_requests where id = p_request_id;
  if not found then raise exception 'request_not_found'; end if;
  if exists (select 1 from public.proof_jobs where request_id = p_request_id) then
    raise exception 'job_exists';
  end if;
  insert into public.proof_jobs
    (request_id, work_id, author_id, assignee_id, word_count, status)
  values
    (p_request_id, r.work_id, r.owner_id, p_assignee, r.word_count,
     case when p_assignee is null then 'new' else 'assigned' end)
  returning id into v_id;
  update public.proof_requests set status = 'answered' where id = p_request_id;
  return v_id;
end; $$;

create or replace function public.admin_assign_job(p_job uuid, p_assignee uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_staff_admin() then raise exception 'not_admin' using errcode = '42501'; end if;
  update public.proof_jobs
     set assignee_id = p_assignee,
         status = case when status = 'new' then 'assigned' else status end
   where id = p_job;
  if not found then raise exception 'job_not_found'; end if;
end; $$;

create or replace function public.staff_set_job_status(p_job uuid, p_status text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_status not in ('in_progress','done') then raise exception 'bad_status'; end if;
  update public.proof_jobs
     set status = p_status
   where id = p_job and assignee_id = auth.uid() and status in ('assigned','in_progress');
  if not found then raise exception 'not_yours' using errcode = '42501'; end if;
end; $$;

-- author: what they pay, never the payout or the margin
create or replace function public.my_author_jobs()
returns table (id uuid, request_id uuid, work_id uuid, word_count int, status text, currency text,
               client_price_per_word int, client_total int, created_at timestamptz, completed_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select j.id, j.request_id, j.work_id, j.word_count, j.status, j.currency,
         j.client_price_per_word, j.client_total, j.created_at, j.completed_at
    from public.proof_jobs j
   where j.author_id = auth.uid()
   order by j.created_at desc;
$$;

-- proofreader: what they earn, never the client price or the margin
create or replace function public.my_staff_jobs()
returns table (id uuid, word_count int, status text, currency text,
               payout_per_word int, payout_total int, created_at timestamptz, completed_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select j.id, j.word_count, j.status, j.currency,
         j.payout_per_word, j.payout_total, j.created_at, j.completed_at
    from public.proof_jobs j
   where j.assignee_id = auth.uid()
   order by j.created_at desc;
$$;

create or replace function public.my_staff_earnings()
returns table (currency text, jobs_done int, words_done bigint,
               earned int, pending int, jobs_open int)
language sql stable security definer set search_path = '' as $$
  select j.currency,
         count(*) filter (where j.status = 'done')::int,
         coalesce(sum(j.word_count) filter (where j.status = 'done'), 0)::bigint,
         coalesce(sum(j.payout_total) filter (where j.status = 'done'), 0)::int,
         coalesce(sum(j.payout_total) filter (where j.status in ('assigned','in_progress')), 0)::int,
         count(*) filter (where j.status in ('assigned','in_progress'))::int
    from public.proof_jobs j
   where j.assignee_id = auth.uid()
   group by j.currency;
$$;

-- admin: everything, both numbers and the margin
create or replace function public.admin_jobs()
returns table (id uuid, request_id uuid, author text, assignee text, word_count int, status text,
               currency text, client_price_per_word int, payout_per_word int,
               client_total int, payout_total int, margin int,
               created_at timestamptz, completed_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_staff_admin() then raise exception 'not_admin' using errcode = '42501'; end if;
  return query
    select j.id, j.request_id,
           coalesce(ap.username, j.author_id::text),
           coalesce(sp.username, '—'),
           j.word_count, j.status, j.currency,
           j.client_price_per_word, j.payout_per_word,
           j.client_total, j.payout_total, j.margin,
           j.created_at, j.completed_at
      from public.proof_jobs j
      left join public.profiles ap on ap.id = j.author_id
      left join public.profiles sp on sp.id = j.assignee_id
     order by j.created_at desc;
end; $$;

create or replace function public.admin_staff_summary()
returns table (user_id uuid, username text, display_name text, roles text[],
               jobs_done int, words_done bigint, earned int, pending int, currency text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_staff_admin() then raise exception 'not_admin' using errcode = '42501'; end if;
  return query
    select s.user_id, coalesce(p.username, s.user_id::text),
           coalesce(s.display_name, p.display_name), s.roles,
           count(j.id) filter (where j.status = 'done')::int,
           coalesce(sum(j.word_count) filter (where j.status = 'done'), 0)::bigint,
           coalesce(sum(j.payout_total) filter (where j.status = 'done'), 0)::int,
           coalesce(sum(j.payout_total) filter (where j.status in ('assigned','in_progress')), 0)::int,
           coalesce(max(j.currency), 'EGP')
      from public.staff s
      left join public.profiles p on p.id = s.user_id
      left join public.proof_jobs j on j.assignee_id = s.user_id
     where s.active
     group by s.user_id, p.username, s.display_name, p.display_name, s.roles
     order by 7 desc, 2;
end; $$;

create or replace function public.admin_staff_list()
returns table (user_id uuid, username text, display_name text, roles text[])
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_staff_admin() then raise exception 'not_admin' using errcode = '42501'; end if;
  return query
    select s.user_id, coalesce(p.username, s.user_id::text),
           coalesce(s.display_name, p.display_name, '—'), s.roles
      from public.staff s
      left join public.profiles p on p.id = s.user_id
     where s.active and 'proofreader' = any (s.roles)
     order by 3;
end; $$;

-- 8.5 staff are created by him, not by signup
create or replace function public.admin_add_staff(p_email text, p_roles text[])
returns void language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  if not public.is_staff_admin() then raise exception 'not_admin' using errcode = '42501'; end if;
  if p_roles is null or array_length(p_roles, 1) is null then raise exception 'no_roles'; end if;
  if not (p_roles <@ array['admin','editor','proofreader']) then raise exception 'bad_roles'; end if;
  select u.id into v_id from auth.users u where lower(u.email) = lower(btrim(p_email));
  if v_id is null then raise exception 'no_such_user'; end if;
  insert into public.staff (user_id, roles) values (v_id, p_roles)
  on conflict (user_id) do update set roles = excluded.roles, active = true;
end; $$;

create or replace function public.admin_remove_staff(p_user_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_staff_admin() then raise exception 'not_admin' using errcode = '42501'; end if;
  update public.staff set active = false where user_id = p_user_id;
end; $$;

revoke all on function public.admin_create_job(uuid, uuid) from public, anon;
revoke all on function public.admin_assign_job(uuid, uuid) from public, anon;
revoke all on function public.staff_set_job_status(uuid, text) from public, anon;
revoke all on function public.my_author_jobs() from public, anon;
revoke all on function public.my_staff_jobs() from public, anon;
revoke all on function public.my_staff_earnings() from public, anon;
revoke all on function public.admin_jobs() from public, anon;
revoke all on function public.admin_staff_summary() from public, anon;
revoke all on function public.admin_staff_list() from public, anon;
revoke all on function public.admin_add_staff(text, text[]) from public, anon;
revoke all on function public.admin_remove_staff(uuid) from public, anon;

grant execute on function public.admin_create_job(uuid, uuid) to authenticated;
grant execute on function public.admin_assign_job(uuid, uuid) to authenticated;
grant execute on function public.staff_set_job_status(uuid, text) to authenticated;
grant execute on function public.my_author_jobs() to authenticated;
grant execute on function public.my_staff_jobs() to authenticated;
grant execute on function public.my_staff_earnings() to authenticated;
grant execute on function public.admin_jobs() to authenticated;
grant execute on function public.admin_staff_summary() to authenticated;
grant execute on function public.admin_staff_list() to authenticated;
grant execute on function public.admin_add_staff(text, text[]) to authenticated;
grant execute on function public.admin_remove_staff(uuid) to authenticated;

-- ------------------------------------------------------------
-- 7. Health check: nothing here should ever return a body.
--    Run after the script; both rows must come back false.
-- ------------------------------------------------------------
-- select has_table_privilege('anon', 'public.chapters', 'select') as anon_can_read_chapters,
--        has_table_privilege('anon', 'public.works',    'select') as anon_can_read_works;

commit;
