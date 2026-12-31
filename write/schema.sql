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
                 check (kind in ('novel','series','short_story','screenplay','tv_series','nonfiction')),
  author_name  text check (author_name is null or char_length(author_name) <= 120),
  typeface     text not null default 'naskh'
                 check (typeface in ('naskh','amiri','plex','system')),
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
  website    text check (website is null or (website ~* '^https://[^ "<>]+$' and char_length(website) <= 300)),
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
  service      text not null default 'proofreading',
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
declare v_words int;
begin
  -- the counts are the database's, not the page's: whatever the client sent is
  -- overwritten from the body, so a quote can never rest on a number the writer chose.
  new.char_count := coalesce(char_length(new.body), 0);
  if btrim(coalesce(new.body, '')) = '' then
    v_words := 0;
  else
    v_words := array_length(regexp_split_to_array(btrim(new.body), '\s+'), 1);
  end if;
  new.word_count := coalesce(v_words, 0);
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
  check (kind in ('novel','series','short_story','screenplay','tv_series','nonfiction'));

-- ------------------------------------------------------------
-- 6c. The writer picks one of six types when the work is created, and the
--     screenplay face needs 'plex' to be a legal typeface. Both lists are
--     widened here for a database created by an older copy of this file.
-- ------------------------------------------------------------
do $widen$
declare c record;
begin
  for c in
    select conname from pg_constraint
    where conrelid = 'public.works'::regclass and contype = 'c'
      and (pg_get_constraintdef(oid) ilike '%screenplay%' or pg_get_constraintdef(oid) ilike '%naskh%')
  loop
    execute format('alter table public.works drop constraint %I', c.conname);
  end loop;
  alter table public.works add constraint works_kind_check
    check (kind in ('novel','series','short_story','screenplay','tv_series','nonfiction'));
  alter table public.works add constraint works_typeface_check
    check (typeface in ('naskh','amiri','plex','system'));
end $widen$;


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
                 check (roles <@ array['admin','editor','proofreader','reader','designer']),
  display_name text check (display_name is null or char_length(display_name) <= 120),
  active       boolean not null default true,
  created_at   timestamptz not null default now()
);
alter table public.staff enable row level security;
revoke all on public.staff from anon, authenticated;

-- the roles a service can name: proofreading is a proofreader's, an editorial
-- report is a reader's, a cover is a designer's. An older copy of this file
-- allowed only the first three, which made two of the services unreachable.
do $roles$
declare c record;
begin
  for c in
    select conname from pg_constraint
    where conrelid = 'public.staff'::regclass and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%proofreader%'
  loop
    execute format('alter table public.staff drop constraint %I', c.conname);
  end loop;
  alter table public.staff add constraint staff_roles_check
    check (roles <@ array['admin','editor','proofreader','reader','designer']);
end $roles$;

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
select 'proofreading', 'proofreader', 15, 10, 'EGP'
where not exists (select 1 from public.service_rates where service = 'proofreading' and active);

-- 8.3 jobs. Every figure is computed here and stored here.
create table if not exists public.proof_jobs (
  id                    uuid primary key default gen_random_uuid(),
  request_id            uuid references public.proof_requests(id) on delete set null,
  work_id               uuid references public.works(id) on delete set null,
  service               text not null,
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
declare r record; q record; v_unit text; v_units int; v_frozen boolean := false;
begin
  if tg_op = 'INSERT' then
    if new.client_price_per_word is null or new.payout_per_word is null then
      select sr.* into r from public.service_rates sr
        where sr.service = new.service and sr.active
        order by sr.created_at desc limit 1;
      if not found then raise exception 'no_active_rate'; end if;
      new.client_price_per_word := coalesce(new.client_price_per_word, r.client_price_per_word);
      new.payout_per_word       := coalesce(new.payout_per_word, r.payout_per_word);
      new.currency              := coalesce(new.currency, r.currency);
    end if;
    -- the VAT rate is the one frozen on the request, not today's
    if new.request_id is not null then
      select * into q from public.proof_requests where id = new.request_id;
      if found then
        v_frozen := true;
        new.vat_bp := coalesce(q.vat_bp, new.vat_bp);
      end if;
    end if;
    -- a service is priced by its own unit: a word, a thousand words, or the
    -- work itself. Counting words for a cover would multiply its price by the
    -- manuscript's length.
    select sv.unit into v_unit from public.services sv where sv.code = new.service;
    v_units := case coalesce(v_unit, 'word')
                 when 'word' then new.word_count
                 when '1000_words' then greatest(1, ceil(new.word_count / 1000.0)::int)
                 else 1 end;
    if v_frozen then
      -- what the writer was quoted is what the job carries, to the piastre
      new.client_total := coalesce(q.client_total, new.client_price_per_word * v_units);
      new.client_vat   := coalesce(q.client_vat,
                             round(new.client_total::numeric * new.vat_bp / 10000)::int);
      new.client_gross := coalesce(q.client_gross, new.client_total + new.client_vat);
    else
      new.client_total := new.client_price_per_word * v_units;
      new.client_vat   := round(new.client_total::numeric * new.vat_bp / 10000)::int;
      new.client_gross := new.client_total + new.client_vat;
    end if;
    new.payout_total := new.payout_per_word * v_units;
    /* الهامش صافي، من غير الضريبة: الضريبة مش دخل، دي أمانة للضرائب */
    new.margin       := new.client_total - new.payout_total;
    new.updated_at   := now();
    if new.assignee_id is not null then new.assigned_at := now(); end if;
  else
    if new.client_price_per_word <> old.client_price_per_word
       or new.payout_per_word <> old.payout_per_word
       or new.word_count <> old.word_count
       or new.client_total <> old.client_total
       or new.client_vat <> old.client_vat
       or new.client_gross <> old.client_gross
       or new.vat_bp <> old.vat_bp
       or new.payout_total <> old.payout_total
       or new.margin <> old.margin then
      raise exception 'job_figures_immutable';
    end if;
    new.updated_at := now();
    if new.assignee_id is distinct from old.assignee_id then new.assigned_at := now(); end if;
    -- the clock starts on acceptance, never on publication
    if new.accepted_at is not null
       and (old.accepted_at is null or new.accepted_at <> old.accepted_at or new.due_days <> old.due_days) then
      new.due_at := new.accepted_at + make_interval(days => new.due_days);
    end if;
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
    (request_id, work_id, author_id, assignee_id, word_count, status, service,
     client_price_per_word, payout_per_word, currency)
  select p_request_id, r.work_id, r.owner_id, p_assignee, r.word_count,
         case when p_assignee is null then 'new' else 'assigned' end, r.service,
         q.client_price_per_word, q.payout_per_word, q.currency
    from (select 1) one
    left join public.proof_quotes q on q.request_id = p_request_id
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

-- my_author_jobs() and my_staff_jobs() are defined in section 9.6,
-- which owns their current shape. Do not define them here.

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
drop function if exists public.admin_jobs();
create or replace function public.admin_jobs()
returns table (id uuid, request_id uuid, author text, assignee text, word_count int, status text,
               currency text, client_price_per_word int, payout_per_word int,
               client_total int, client_vat int, client_gross int, payout_total int, margin int,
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
           j.client_total, j.client_vat, j.client_gross, j.payout_total, j.margin,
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
revoke all on function public.my_staff_earnings() from public, anon;
revoke all on function public.admin_jobs() from public, anon;
revoke all on function public.admin_staff_summary() from public, anon;
revoke all on function public.admin_staff_list() from public, anon;
revoke all on function public.admin_add_staff(text, text[]) from public, anon;
revoke all on function public.admin_remove_staff(uuid) from public, anon;

grant execute on function public.admin_create_job(uuid, uuid) to authenticated;
grant execute on function public.admin_assign_job(uuid, uuid) to authenticated;
grant execute on function public.staff_set_job_status(uuid, text) to authenticated;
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

-- The job's service comes from its request. It used to default to
-- 'proofreading', which silently turned a cover or an editorial job into a
-- proofreading job: the wrong pool, the wrong role, the wrong figures.
alter table public.proof_jobs alter column service drop default;

-- ============================================================
-- 9. Proofreading workflow: selection and quote, the pool and
--    the deadline, per-chapter delivery, ratings, the 3.5 floor.
--    Section 8 owns the rate, the job figures and the ledger.
--    Nothing here moves money; every amount is integer piastres.
-- ============================================================

-- 9.1 The writer's selection and the quoted price, frozen on the request.
--     word_count is computed here from the chapters table, never sent by
--     the page, so the number on screen and the number stored cannot differ.
alter table public.proof_requests add column if not exists chapter_ids uuid[] not null default '{}';
alter table public.proof_requests add column if not exists client_price_per_word int;
alter table public.proof_requests add column if not exists client_total int;
alter table public.proof_requests add column if not exists currency text not null default 'EGP';
alter table public.proof_requests add column if not exists vat_bp int not null default 1400;
alter table public.proof_requests add column if not exists client_vat int not null default 0;
alter table public.proof_requests add column if not exists client_gross int not null default 0;

-- The quoted pair is frozen here, not on the request: the writer may read his
-- own request row, and the proofreader's share must never be in it.
create table if not exists public.proof_quotes (
  request_id            uuid primary key references public.proof_requests(id) on delete cascade,
  client_price_per_word int not null check (client_price_per_word >= 0),
  payout_per_word       int not null check (payout_per_word >= 0),
  currency              text not null default 'EGP',
  word_count            int not null default 0,
  vat_bp                int not null default 1400,
  client_vat            int not null default 0,
  client_gross          int not null default 0,
  created_at            timestamptz not null default now()
);
alter table public.proof_quotes add column if not exists vat_bp int not null default 1400;
alter table public.proof_quotes add column if not exists client_vat int not null default 0;
alter table public.proof_quotes add column if not exists client_gross int not null default 0;
alter table public.proof_quotes enable row level security;
revoke all on public.proof_quotes from anon, authenticated;

drop function if exists public.quote_proof(uuid, uuid[]);
create function public.quote_proof(p_work uuid, p_chapters uuid[] default '{}')
returns table (word_count int, chapter_count int, client_price_per_word int,
               client_total int, client_vat int, client_gross int, vat_bp int, currency text)
language plpgsql stable security definer set search_path = '' as $$
declare v_words int; v_chapters int; r record; v_vat int;
begin
  if auth.uid() is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  if not exists (select 1 from public.works w where w.id = p_work and w.owner_id = auth.uid()) then
    raise exception 'work_not_yours' using errcode = '42501';
  end if;
  if coalesce(array_length(p_chapters, 1), 0) > 0 then
    if exists (select 1 from unnest(p_chapters) x
                where not exists (select 1 from public.chapters c
                                   where c.id = x and c.work_id = p_work and c.owner_id = auth.uid())) then
      raise exception 'chapter_not_yours' using errcode = '42501';
    end if;
  end if;
  select coalesce(sum(c.word_count), 0)::int, count(*)::int into v_words, v_chapters
    from public.chapters c
   where c.work_id = p_work and c.owner_id = auth.uid()
     and (coalesce(array_length(p_chapters, 1), 0) = 0 or c.id = any (p_chapters));
  select * into r from public.service_rates
    where service = 'proofreading' and role = 'proofreader' and active
    order by created_at desc limit 1;
  if not found then raise exception 'no_active_rate'; end if;
  v_vat := round(r.client_price_per_word::numeric * v_words * r.vat_bp / 10000)::int;
  return query select v_words, v_chapters, r.client_price_per_word,
                      r.client_price_per_word * v_words, v_vat,
                      (r.client_price_per_word * v_words) + v_vat, r.vat_bp, r.currency;
end; $$;

drop function if exists public.request_proof(uuid, uuid[], text, text, text);
create function public.request_proof(p_work uuid, p_chapters uuid[] default '{}',
  p_contact_name text default null, p_contact text default null, p_note text default null)
returns table (request_id uuid, word_count int, chapter_count int, client_price_per_word int,
               client_total int, client_vat int, client_gross int, currency text)
language plpgsql security definer set search_path = '' as $$
declare q record; v_id uuid; r record;
begin
  select * into q from public.quote_proof(p_work, p_chapters);
  select * into r from public.service_rates
    where service = 'proofreading' and role = 'proofreader' and active
    order by created_at desc limit 1;
  insert into public.proof_requests
    (owner_id, work_id, kind, word_count, chapter_count, chapter_ids,
     contact_name, contact, note, client_price_per_word, client_total,
     vat_bp, client_vat, client_gross, currency)
  values
    (auth.uid(), p_work,
     coalesce((select kind from public.works where id = p_work), 'novel'),
     q.word_count, q.chapter_count, coalesce(p_chapters, '{}'),
     p_contact_name, p_contact, p_note,
     q.client_price_per_word, q.client_total,
     q.vat_bp, q.client_vat, q.client_gross, q.currency)
  returning id into v_id;
  insert into public.proof_quotes
    (request_id, client_price_per_word, payout_per_word, currency, word_count,
     vat_bp, client_vat, client_gross)
  values (v_id, q.client_price_per_word, r.payout_per_word, q.currency, q.word_count,
          q.vat_bp, q.client_vat, q.client_gross);
  return query select v_id, q.word_count, q.chapter_count, q.client_price_per_word,
                      q.client_total, q.client_vat, q.client_gross, q.currency;
end; $$;

-- 9.2 The pool, the deadline, and acceptance starting the clock.
alter table public.proof_jobs add column if not exists due_days int not null default 7
  check (due_days between 1 and 365);
alter table public.proof_jobs add column if not exists vat_bp int not null default 1400;
alter table public.proof_jobs add column if not exists client_vat int not null default 0;
alter table public.proof_jobs add column if not exists client_gross int not null default 0;
alter table public.proof_jobs add column if not exists accepted_at timestamptz;
alter table public.proof_jobs add column if not exists due_at timestamptz;

create or replace function public.admin_set_job_due(p_job uuid, p_due_days int)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_staff_admin() then raise exception 'not_admin' using errcode = '42501'; end if;
  if p_due_days is null or p_due_days < 1 or p_due_days > 365 then raise exception 'bad_due_days'; end if;
  update public.proof_jobs
     set due_days = p_due_days,
         due_at = case when accepted_at is not null then accepted_at + make_interval(days => p_due_days) else null end
   where id = p_job;
  if not found then raise exception 'job_not_found'; end if;
end; $$;

-- staff_pool() is defined in section 13, which owns its current shape.

-- accepting claims the job and starts the clock, in one statement
create or replace function public.staff_accept_job(p_job uuid)
returns timestamptz language plpgsql security definer set search_path = '' as $$
declare v_due timestamptz; v_role text;
begin
  -- the job's own service names the role that may take it: a proofreading job
  -- is a proofreader's, an editorial report is a reader's, a cover is a
  -- designer's. staff_pool already shows the job by the same rule.
  select coalesce(s.role, 'proofreader') into v_role
    from public.proof_jobs j left join public.services s on s.code = j.service
   where j.id = p_job;
  if v_role is null then raise exception 'no_such_job' using errcode = '42501'; end if;
  if not public.has_role(v_role) then raise exception 'not_your_role' using errcode = '42501'; end if;
  update public.proof_jobs
     set assignee_id = auth.uid(), status = 'in_progress', accepted_at = now()
   where id = p_job and assignee_id is null and status = 'new'
  returning due_at into v_due;
  if not found then raise exception 'job_taken' using errcode = '42501'; end if;
  return v_due;
end; $$;

-- 9.3 Per-chapter text: the snapshot at publication and what comes back.
--     original_text and delivered_text sit side by side so a diff view can
--     be built later without redoing the model. No table access for anyone;
--     the three functions below are the only way in.
create table if not exists public.proof_chapters (
  id            uuid primary key default gen_random_uuid(),
  job_id        uuid not null references public.proof_jobs(id) on delete cascade,
  chapter_id    uuid references public.chapters(id) on delete set null,
  position      int not null default 0,
  title         text not null default 'فصل',
  original_text text not null default '',
  delivered_text text,
  updated_at    timestamptz not null default now(),
  unique (job_id, chapter_id)
);
create index if not exists proof_chapters_job_idx on public.proof_chapters (job_id, position);
alter table public.proof_chapters enable row level security;
revoke all on public.proof_chapters from anon, authenticated;

create or replace function public.proof_jobs_snapshot()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_ids uuid[];
begin
  select coalesce(r.chapter_ids, '{}') into v_ids from public.proof_requests r where r.id = new.request_id;
  insert into public.proof_chapters (job_id, chapter_id, position, title, original_text)
  select new.id, c.id, c.position, c.title, c.body
    from public.chapters c
   where c.work_id = new.work_id
     and (coalesce(array_length(v_ids, 1), 0) = 0 or c.id = any (v_ids))
   order by c.position;
  return new;
end; $$;

drop trigger if exists proof_jobs_snapshot_t on public.proof_jobs;
create trigger proof_jobs_snapshot_t after insert on public.proof_jobs
  for each row execute function public.proof_jobs_snapshot();

drop function if exists public.staff_job_text(uuid);
create or replace function public.staff_job_text(p_job uuid)
returns table (chapter_id uuid, title text, ord int, original_text text, delivered_text text, kind text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.proof_jobs j
                  where j.id = p_job and j.assignee_id = auth.uid()) then
    raise exception 'not_your_job' using errcode = '42501';
  end if;
  return query select pc.chapter_id, pc.title, pc.position as ord, pc.original_text, pc.delivered_text,
                      (select w.kind from public.proof_jobs j2 join public.works w on w.id = j2.work_id where j2.id = p_job)
    from public.proof_chapters pc where pc.job_id = p_job order by pc.position;
end; $$;

create or replace function public.staff_save_text(p_job uuid, p_chapter uuid, p_text text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.proof_jobs j
                  where j.id = p_job and j.assignee_id = auth.uid()
                    and j.status in ('in_progress','done')) then
    raise exception 'not_your_job' using errcode = '42501';
  end if;
  if p_text is null or char_length(p_text) > 2000000 then raise exception 'bad_text'; end if;
  update public.proof_chapters
     set delivered_text = p_text, updated_at = now()
   where job_id = p_job and chapter_id = p_chapter;
  if not found then raise exception 'chapter_not_in_job'; end if;
end; $$;

-- the writer's copy: only after the job is done
drop function if exists public.author_job_text(uuid);
create or replace function public.author_job_text(p_job uuid)
returns table (chapter_id uuid, title text, ord int, original_text text, delivered_text text, kind text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.proof_jobs j
                  where j.id = p_job and j.author_id = auth.uid() and j.status = 'done') then
    raise exception 'not_ready' using errcode = '42501';
  end if;
  return query select pc.chapter_id, pc.title, pc.position as ord, pc.original_text, pc.delivered_text,
                      (select w.kind from public.proof_jobs j2 join public.works w on w.id = j2.work_id where j2.id = p_job)
    from public.proof_chapters pc where pc.job_id = p_job order by pc.position;
end; $$;

-- 9.4 Ratings: one per finished job, written by that work's author.
create table if not exists public.job_ratings (
  id             uuid primary key default gen_random_uuid(),
  job_id         uuid not null unique references public.proof_jobs(id) on delete cascade,
  author_id      uuid not null references auth.users(id) on delete cascade,
  proofreader_id uuid references auth.users(id) on delete set null,
  stars          int not null check (stars between 1 and 5),
  note           text check (note is null or char_length(note) <= 1000),
  source         text not null default 'writer' check (source in ('writer','auto')),
  created_at     timestamptz not null default now()
);
alter table public.job_ratings enable row level security;

drop policy if exists ratings_read on public.job_ratings;
create policy ratings_read on public.job_ratings
  for select to authenticated using (author_id = (select auth.uid()) or public.is_staff_admin());
revoke all on public.job_ratings from anon, authenticated;
grant select on public.job_ratings to authenticated;

create or replace function public.rate_job(p_job uuid, p_stars int, p_note text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare j record;
begin
  if p_stars is null or p_stars < 1 or p_stars > 5 then raise exception 'bad_stars'; end if;
  select * into j from public.proof_jobs where id = p_job;
  if not found then raise exception 'job_not_found'; end if;
  if j.author_id <> auth.uid() then raise exception 'not_your_job' using errcode = '42501'; end if;
  if j.status <> 'done' then raise exception 'not_done' using errcode = '42501'; end if;
  insert into public.job_ratings (job_id, author_id, proofreader_id, stars, note)
  values (p_job, auth.uid(), j.assignee_id, p_stars, p_note);
end; $$;

-- 9.5 The floor: a new rating that leaves the average under 3.5 raises a
--     report to the admin, carrying the writer's notes on that job. The
--     proofreader is never told and cannot read the report.
create table if not exists public.staff_reports (
  id             uuid primary key default gen_random_uuid(),
  proofreader_id uuid not null references auth.users(id) on delete cascade,
  job_id         uuid unique references public.proof_jobs(id) on delete set null,
  avg_stars      numeric(3,2) not null,
  threshold      numeric(3,2) not null default 3.50,
  stars          int,
  note           text,
  status         text not null default 'open' check (status in ('open','closed')),
  created_at     timestamptz not null default now(),
  closed_at      timestamptz
);
alter table public.staff_reports enable row level security;
drop policy if exists reports_admin on public.staff_reports;
create policy reports_admin on public.staff_reports
  for all to authenticated using (public.is_staff_admin()) with check (public.is_staff_admin());
revoke all on public.staff_reports from anon, authenticated;
grant select, update on public.staff_reports to authenticated;

create or replace function public.job_ratings_after()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_avg numeric; v_n int;
begin
  if new.proofreader_id is null then return new; end if;
  select avg(r.stars)::numeric(3,2), count(*)::int into v_avg, v_n
    from public.job_ratings r where r.proofreader_id = new.proofreader_id;
  if v_avg is not null and v_avg < 3.50 then
    insert into public.staff_reports (proofreader_id, job_id, avg_stars, stars, note)
    values (new.proofreader_id, new.job_id, v_avg, new.stars, new.note)
    on conflict (job_id) do nothing;
  end if;
  return new;
end; $$;

drop trigger if exists job_ratings_after_t on public.job_ratings;
create trigger job_ratings_after_t after insert on public.job_ratings
  for each row execute function public.job_ratings_after();

create or replace function public.staff_rating(p_user uuid default null)
returns table (user_id uuid, jobs_rated int, avg_stars numeric)
language plpgsql stable security definer set search_path = '' as $$
declare v uuid;
begin
  v := coalesce(p_user, auth.uid());
  if v is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  if v <> auth.uid() and not public.is_staff_admin() then raise exception 'not_allowed' using errcode = '42501'; end if;
  return query select v, count(*)::int, round(avg(r.stars)::numeric, 2)
    from public.job_ratings r where r.proofreader_id = v;
end; $$;

create or replace function public.admin_staff_ratings()
returns table (user_id uuid, display_name text, jobs_rated int, avg_stars numeric, open_reports int)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_staff_admin() then raise exception 'not_admin' using errcode = '42501'; end if;
  return query
    select s.user_id, coalesce(s.display_name, p.display_name, ''),
           coalesce((select count(*)::int from public.job_ratings r where r.proofreader_id = s.user_id), 0),
           (select round(avg(r.stars)::numeric, 2) from public.job_ratings r where r.proofreader_id = s.user_id),
           coalesce((select count(*)::int from public.staff_reports rep where rep.proofreader_id = s.user_id and rep.status = 'open'), 0)
      from public.staff s
      left join public.profiles p on p.id = s.user_id
     where s.active and 'proofreader' = any (s.roles)
     order by 4 nulls last;
end; $$;

create or replace function public.admin_reports()
returns table (id uuid, proofreader text, job_id uuid, avg_stars numeric, stars int, note text, status text, created_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_staff_admin() then raise exception 'not_admin' using errcode = '42501'; end if;
  return query
    select rep.id, coalesce(p.display_name, s.display_name, rep.proofreader_id::text),
           rep.job_id, rep.avg_stars, rep.stars, rep.note, rep.status, rep.created_at
      from public.staff_reports rep
      left join public.profiles p on p.id = rep.proofreader_id
      left join public.staff s on s.user_id = rep.proofreader_id
     order by (rep.status = 'open') desc, rep.created_at desc;
end; $$;

create or replace function public.admin_close_report(p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_staff_admin() then raise exception 'not_admin' using errcode = '42501'; end if;
  update public.staff_reports set status = 'closed', closed_at = now() where id = p_id;
  if not found then raise exception 'report_not_found'; end if;
end; $$;

-- 9.6 The two ledger reads gain the deadline and the work title.
drop function if exists public.my_author_jobs();
create or replace function public.my_author_jobs()
returns table (id uuid, request_id uuid, work_id uuid, service text, work_title text, word_count int, status text, currency text,
               client_price_per_word int, client_total int, client_vat int, client_gross int,
               due_at timestamptz, stars int,
               rating_source text, proofreader_name text,
               created_at timestamptz, completed_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select j.id, j.request_id, j.work_id, j.service, coalesce(w.title, ''),
         j.word_count, j.status, j.currency, j.client_price_per_word,
         j.client_total, j.client_vat, j.client_gross,
         j.due_at, r.stars, r.source,
         coalesce(p.display_name, ''),
         j.created_at, j.completed_at
    from public.proof_jobs j
    left join public.works w on w.id = j.work_id
    left join public.job_ratings r on r.job_id = j.id
    left join public.profiles p on p.id = j.assignee_id
   where j.author_id = auth.uid()
   order by j.created_at desc;
$$;

drop function if exists public.my_staff_jobs();
create or replace function public.my_staff_jobs()
returns table (id uuid, service text, work_title text, word_count int, status text, currency text,
               payout_per_word int, payout_total int, due_days int, due_at timestamptz, accepted_at timestamptz,
               created_at timestamptz, completed_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select j.id, j.service, coalesce(w.title, ''), j.word_count, j.status, j.currency,
         j.payout_per_word, j.payout_total, j.due_days, j.due_at, j.accepted_at,
         j.created_at, j.completed_at
    from public.proof_jobs j
    left join public.works w on w.id = j.work_id
   where j.assignee_id = auth.uid()
   order by j.created_at desc;
$$;

-- 9.7 Grants. Nothing new is reachable by anon.
revoke all on function public.quote_proof(uuid, uuid[]) from public, anon;
revoke all on function public.request_proof(uuid, uuid[], text, text, text) from public, anon;
revoke all on function public.admin_set_job_due(uuid, int) from public, anon;
revoke all on function public.staff_accept_job(uuid) from public, anon;
revoke all on function public.staff_job_text(uuid) from public, anon;
revoke all on function public.staff_save_text(uuid, uuid, text) from public, anon;
revoke all on function public.author_job_text(uuid) from public, anon;
revoke all on function public.rate_job(uuid, int, text) from public, anon;
revoke all on function public.staff_rating(uuid) from public, anon;
revoke all on function public.admin_staff_ratings() from public, anon;
revoke all on function public.admin_reports() from public, anon;
revoke all on function public.admin_close_report(uuid) from public, anon;

grant execute on function public.quote_proof(uuid, uuid[]) to authenticated;
grant execute on function public.request_proof(uuid, uuid[], text, text, text) to authenticated;
grant execute on function public.admin_set_job_due(uuid, int) to authenticated;
grant execute on function public.staff_accept_job(uuid) to authenticated;
grant execute on function public.staff_job_text(uuid) to authenticated;
grant execute on function public.staff_save_text(uuid, uuid, text) to authenticated;
grant execute on function public.author_job_text(uuid) to authenticated;
grant execute on function public.rate_job(uuid, int, text) to authenticated;
grant execute on function public.staff_rating(uuid) to authenticated;
grant execute on function public.admin_staff_ratings() to authenticated;
grant execute on function public.admin_reports() to authenticated;
grant execute on function public.admin_close_report(uuid) to authenticated;


-- ============================================================
-- 10. The ledger. Sending is acceptance: the amount becomes a
--     debt the moment the writer sends. The proofreader's share
--     accrues at delivery and becomes available when the job is
--     rated, or ten days after delivery with an automatic rating.
--     Every row names its request and its job. No bare numbers,
--     and no money moves: this is a record, not a wallet.
-- ============================================================

create table if not exists public.ledger_entries (
  id          bigserial primary key,
  user_id     uuid not null references auth.users(id) on delete cascade,
  job_id      uuid references public.proof_jobs(id) on delete set null,
  request_id  uuid references public.proof_requests(id) on delete set null,
  kind        text not null check (kind in ('debt','earning','payout')),
  state       text not null default 'open'
                check (state in ('open','pending','available','settled','void')),
  amount      int not null check (amount >= 0),
  currency    text not null default 'EGP',
  note        text check (note is null or char_length(note) <= 300),
  release_at  timestamptz,
  settled_at  timestamptz,
  created_at  timestamptz not null default now()
);
create unique index if not exists ledger_one_per_job_kind
  on public.ledger_entries (job_id, kind) where job_id is not null and kind in ('debt','earning');
create index if not exists ledger_user_idx on public.ledger_entries (user_id, created_at desc);
alter table public.ledger_entries enable row level security;
revoke all on public.ledger_entries from anon, authenticated;

-- 10.1 the debt, written when the writer sends, linked when the job exists
create or replace function public.proof_requests_ledger()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_amount int;
begin
  v_amount := coalesce(nullif(new.client_gross, 0), new.client_total, 0);
  if v_amount > 0 then
    insert into public.ledger_entries (user_id, request_id, kind, state, amount, currency, note)
    values (new.owner_id, new.id, 'debt', 'open', v_amount, new.currency,
            'التدقيق: ' || new.word_count || ' كلمة (منها ' ||
            coalesce(new.client_vat, 0) || ' قرش ضريبة)');
  end if;
  return new;
end; $$;

drop trigger if exists proof_requests_ledger_t on public.proof_requests;
create trigger proof_requests_ledger_t after insert on public.proof_requests
  for each row execute function public.proof_requests_ledger();

create or replace function public.proof_jobs_ledger()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.request_id is not null then
    update public.ledger_entries
       set job_id = new.id
     where request_id = new.request_id and kind = 'debt' and job_id is null;
  end if;
  /* an unassigned job has nobody to credit; writing a null user_id would
     abort the whole status change, so the earning waits for an assignee */
  if new.status = 'done' and new.assignee_id is not null then
    insert into public.ledger_entries (user_id, job_id, request_id, kind, state, amount, currency, release_at, note)
    values (new.assignee_id, new.id, new.request_id, 'earning', 'pending',
            new.payout_total, new.currency,
            coalesce(new.completed_at, now()) + interval '10 days',
            'التدقيق: ' || new.word_count || ' كلمة')
    on conflict do nothing;
  end if;
  return new;
end; $$;

drop trigger if exists proof_jobs_ledger_ins on public.proof_jobs;
create trigger proof_jobs_ledger_ins after insert on public.proof_jobs
  for each row execute function public.proof_jobs_ledger();
drop trigger if exists proof_jobs_ledger_upd on public.proof_jobs;
create trigger proof_jobs_ledger_upd after update of status on public.proof_jobs
  for each row execute function public.proof_jobs_ledger();

-- 10.2 a rating releases the earning; the source of the rating is recorded
alter table public.job_ratings add column if not exists source text not null default 'writer'
  check (source in ('writer','auto'));

create or replace function public.job_ratings_release()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.ledger_entries
     set state = 'available'
   where job_id = new.job_id and kind = 'earning' and state = 'pending';
  return new;
end; $$;

drop trigger if exists job_ratings_release_t on public.job_ratings;
create trigger job_ratings_release_t after insert on public.job_ratings
  for each row execute function public.job_ratings_release();

-- 10.3 the ten-day fallback, materialised on demand so no scheduler is needed.
--     4 stars, marked automatic, never the floor and never a 5.
create or replace function public.apply_due_auto_ratings()
returns int language plpgsql security definer set search_path = '' as $$
declare n int := 0;
begin
  if auth.uid() is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  insert into public.job_ratings (job_id, author_id, proofreader_id, stars, note, source)
  select j.id, j.author_id, j.assignee_id, 4, null, 'auto'
    from public.proof_jobs j
   where j.status = 'done'
     and j.assignee_id is not null
     and coalesce(j.completed_at, j.updated_at) < now() - interval '10 days'
     and not exists (select 1 from public.job_ratings r where r.job_id = j.id)
  on conflict (job_id) do nothing;
  get diagnostics n = row_count;
  return n;
end; $$;

-- 10.4 the two balances. A row is a fact about a job, never a free number.
create or replace function public.my_balance()
returns table (currency text, owed int, paid int, pending int, available int, received int)
language sql stable security definer set search_path = '' as $$
  select l.currency,
         coalesce(sum(l.amount) filter (where l.kind = 'debt' and l.state = 'open'), 0)::int,
         coalesce(sum(l.amount) filter (where l.kind = 'debt' and l.state = 'settled'), 0)::int,
         coalesce(sum(l.amount) filter (where l.kind = 'earning' and l.state = 'pending'
                                          and l.release_at > now()), 0)::int,
         greatest(coalesce(sum(l.amount) filter (where l.kind = 'earning'
                                          and (l.state = 'available'
                                               or (l.state = 'pending' and l.release_at <= now()))), 0)
                  - coalesce(sum(l.amount) filter (where l.kind = 'payout'), 0), 0)::int,
         coalesce(sum(l.amount) filter (where l.kind = 'payout'), 0)::int
    from public.ledger_entries l
   where l.user_id = auth.uid()
   group by l.currency;
$$;

create or replace function public.my_ledger(p_limit int default 100)
returns table (id bigint, created_at timestamptz, kind text, state text, amount int, currency text,
               job_id uuid, request_id uuid, work_title text, note text, release_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select l.id, l.created_at, l.kind, l.state, l.amount, l.currency, l.job_id, l.request_id,
         coalesce(w.title, ''), l.note, l.release_at
    from public.ledger_entries l
    left join public.proof_jobs j on j.id = l.job_id
    left join public.works w on w.id = j.work_id
   where l.user_id = auth.uid()
   order by l.created_at desc
   limit greatest(1, least(coalesce(p_limit, 100), 500));
$$;

create or replace function public.admin_ledger()
returns table (user_id uuid, display_name text, owed int, paid int, pending int, available int, received int, currency text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_staff_admin() then raise exception 'not_admin' using errcode = '42501'; end if;
  return query
    select l.user_id, coalesce(p.display_name, s.display_name, l.user_id::text),
           coalesce(sum(l.amount) filter (where l.kind = 'debt' and l.state = 'open'), 0)::int,
           coalesce(sum(l.amount) filter (where l.kind = 'debt' and l.state = 'settled'), 0)::int,
           coalesce(sum(l.amount) filter (where l.kind = 'earning' and l.state = 'pending' and l.release_at > now()), 0)::int,
           greatest(coalesce(sum(l.amount) filter (where l.kind = 'earning'
                                            and (l.state = 'available' or (l.state = 'pending' and l.release_at <= now()))), 0)
                    - coalesce(sum(l.amount) filter (where l.kind = 'payout'), 0), 0)::int,
           coalesce(sum(l.amount) filter (where l.kind = 'payout'), 0)::int,
           l.currency
      from public.ledger_entries l
      left join public.profiles p on p.id = l.user_id
      left join public.staff s on s.user_id = l.user_id
     group by l.user_id, p.display_name, s.display_name, l.currency
     order by 3 desc, 6 desc;
end; $$;

-- 10.5 the house records what it settled outside the site, and can void a charge
create or replace function public.admin_record_payout(p_user uuid, p_amount int, p_note text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare v_left int;
begin
  if not public.is_staff_admin() then raise exception 'not_admin' using errcode = '42501'; end if;
  if p_amount is null or p_amount <= 0 then raise exception 'bad_amount'; end if;
  select coalesce(sum(amount) filter (where kind = 'earning'
                     and (state = 'available' or (state = 'pending' and release_at <= now()))), 0)::int
         - coalesce(sum(amount) filter (where kind = 'payout'), 0)::int
    into v_left
    from public.ledger_entries where user_id = p_user;
  if p_amount > v_left then raise exception 'more_than_available'; end if;
  insert into public.ledger_entries (user_id, kind, state, amount, note, settled_at)
  values (p_user, 'payout', 'settled', p_amount, p_note, now());
end; $$;

create or replace function public.admin_void_charge(p_entry bigint, p_note text default null)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_staff_admin() then raise exception 'not_admin' using errcode = '42501'; end if;
  update public.ledger_entries
     set state = 'void', note = coalesce(p_note, note)
   where id = p_entry and kind = 'debt' and state = 'open';
  if not found then raise exception 'not_voidable'; end if;
end; $$;

create or replace function public.admin_settle_debt(p_entry bigint)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_staff_admin() then raise exception 'not_admin' using errcode = '42501'; end if;
  update public.ledger_entries set state = 'settled', settled_at = now()
   where id = p_entry and kind = 'debt' and state = 'open';
  if not found then raise exception 'not_settleable'; end if;
end; $$;

revoke all on function public.apply_due_auto_ratings() from public, anon;
revoke all on function public.my_balance() from public, anon;
revoke all on function public.my_ledger(int) from public, anon;
revoke all on function public.admin_ledger() from public, anon;
revoke all on function public.admin_record_payout(uuid, int, text) from public, anon;
revoke all on function public.admin_void_charge(bigint, text) from public, anon;
revoke all on function public.admin_settle_debt(bigint) from public, anon;

grant execute on function public.apply_due_auto_ratings() to authenticated;
grant execute on function public.my_balance() to authenticated;
grant execute on function public.my_ledger(int) to authenticated;
grant execute on function public.admin_ledger() to authenticated;
grant execute on function public.admin_record_payout(uuid, int, text) to authenticated;
grant execute on function public.admin_void_charge(bigint, text) to authenticated;
grant execute on function public.admin_settle_debt(bigint) to authenticated;


-- ============================================================
-- 11. The house settles by hand, so it needs the rows.
-- ============================================================
create or replace function public.admin_ledger_entries(p_limit int default 200)
returns table (id bigint, created_at timestamptz, user_id uuid, display_name text, kind text, state text,
               amount int, currency text, job_id uuid, work_title text, note text, release_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_staff_admin() then raise exception 'not_admin' using errcode = '42501'; end if;
  return query
    select l.id, l.created_at, l.user_id, coalesce(p.display_name, s.display_name, ''),
           l.kind, l.state, l.amount, l.currency, l.job_id, coalesce(w.title, ''), l.note, l.release_at
      from public.ledger_entries l
      left join public.profiles p on p.id = l.user_id
      left join public.staff s on s.user_id = l.user_id
      left join public.proof_jobs j on j.id = l.job_id
      left join public.works w on w.id = j.work_id
     order by l.created_at desc
     limit greatest(1, least(coalesce(p_limit, 200), 500));
end; $$;

revoke all on function public.admin_ledger_entries(int) from public, anon;
grant execute on function public.admin_ledger_entries(int) to authenticated;


-- ============================================================
-- 12. The services catalogue, and cover design.
--     A service is a row here plus a rate row. Nothing else.
--     Cover design adds the first file delivery and the first
--     chat, both closed to anyone who is not on the job.
-- ============================================================

create table if not exists public.services (
  code          text primary key,
  name_ar       text not null,
  blurb_ar      text,
  kind          text not null check (kind in ('measured','human')),
  unit          text not null default 'word' check (unit in ('word','1000_words','work')),
  role          text,
  vat_rate      numeric(4,2) not null default 0.14,
  default_due_days int not null default 7 check (default_due_days between 1 and 365),
  rounds_included int not null default 0,
  includes      text[] not null default '{}',
  why_ar        text,
  active        boolean not null default true,
  sort          int not null default 0,
  created_at    timestamptz not null default now()
);
alter table public.services enable row level security;
revoke all on public.services from anon, authenticated;
grant select on public.services to authenticated;
drop policy if exists services_read on public.services;
create policy services_read on public.services for select to authenticated using (true);
drop policy if exists services_admin on public.services;
create policy services_admin on public.services for all to authenticated
  using (public.is_staff_admin()) with check (public.is_staff_admin());

insert into public.services (code, name_ar, blurb_ar, kind, unit, role, rounds_included, includes, why_ar, sort, active) values
  ('proofreading', 'تدقيق لغوي', 'مدقق يقرأ النص ويصحح اللغة والإملاء والترقيم، ويرجعلك النص مصححًا مع تقرير بالتعديلات.', 'human', 'word', 'proofreader', 0, '{}', null, 1, true),
  ('article_proofreading', 'تدقيق مقالات', 'مدقق يقرأ المقال ويصحح اللغة والإملاء والترقيم، ويرجعلك المقال مصححًا مع تقرير بالتعديلات. للمقال والبحث القصير والفصل المنشور — مش للمخطوط كله.', 'human', 'word', 'proofreader', 0, '{}', null, 2, true),
  ('analysis',     'تقرير قياس النص', 'أرقام عن نصك: عدد كلمات كل فصل، الفروق بينها، منحنى الإيقاع، نسبة الحوار للسرد، الجمل المكررة. قياس مش حكم.', 'measured', 'work', null, 0, '{}', null, 3, true),
  ('editorial',    'تقرير تحريري', 'قارئ محترف يقرأ مخطوطتك ويكتبلك رأيه: فين الإيقاع بيقع، إيه اللي شايل كل فصل، وأنهي فصل بيخسر القارئ وليه.', 'human', '1000_words', 'reader', 0, '{}', null, 4, true),
  ('cover_design', 'تصميم غلاف', 'مصمم يعمل غلاف لروايتك على أساس موجز بتكتبه إنت، ومعاه شات تطلب فيه تعديلاتك.', 'human', 'work', 'designer', 2,
    array['الغلاف الأمامي والخلفي والكعب',
          'عرض الكعب محسوب من عدد الصفحات النهائي ونوع الورق، مش تخمين',
          'ملف PDF جاهز للمطبعة بالـ bleed',
          'صورة JPG للنسخة الإلكترونية بمقاسات كيندل',
          'موك أب واحد',
          'ملفات المصدر بتتسلم لك',
          'جولتان تعديل',
          'مصمم باسمه'],
    'إيه اللي بتاخده هنا ومش بتاخده من غلاف بـ 50 جنيه: كعب محسوب على عدد صفحاتك الحقيقي، ملف مطبعة مش هيرجع لك، ملفات المصدر، مصمم باسمه، وغلاف متصمم عشان يقعد مع التنسيق الداخلي اللي بتشتريه مننا. مش السعر اللي بيفرق — الستة دول.', 5, true),
  ('cover_revision', 'جولة تعديل إضافية للغلاف', 'جولة تعديل زيادة بعد الجولتين المشمولتين في تصميم الغلاف.', 'human', 'work', 'designer', 0, '{}', null, 6, true)
on conflict (code) do update set
  name_ar = excluded.name_ar, blurb_ar = excluded.blurb_ar, kind = excluded.kind,
  unit = excluded.unit, role = excluded.role, rounds_included = excluded.rounds_included,
  includes = excluded.includes, why_ar = excluded.why_ar,
  sort = excluded.sort, active = excluded.active;

update public.services set default_due_days = 7 where code = 'cover_design';

-- the rate table gains a unit and a minimum, and the new rows.
-- Amounts are NET; the gross is derived with the service's VAT rate.
alter table public.service_rates add column if not exists unit text not null default 'word';
alter table public.service_rates add column if not exists vat_bp int not null default 1400
  check (vat_bp between 0 and 10000);
alter table public.service_rates add column if not exists min_net int not null default 0;

-- 10 piastres a word to the writer, 6 to the proofreader, and a 100 EGP
-- minimum on the writer's price before VAT. The floor is the writer's price,
-- not extra work, so the proofreader's share stays on the real word count.
update public.service_rates set client_price_per_word = 10, payout_per_word = 6, min_net = 10000
 where service = 'proofreading' and role = 'proofreader' and active;

-- article proofreading: same shape, its own service, the same price and floor.
insert into public.service_rates (service, role, client_price_per_word, payout_per_word, currency, unit, min_net, active)
select 'article_proofreading', 'proofreader', 10, 6, 'EGP', 'word', 10000, true
where not exists (select 1 from public.service_rates where service = 'article_proofreading');
update public.service_rates set client_price_per_word = 10, payout_per_word = 6,
       unit = 'word', min_net = 10000, active = true
 where service = 'article_proofreading';

insert into public.service_rates (service, role, client_price_per_word, payout_per_word, currency, unit, min_net)
select 'editorial', 'reader', 17544, 12000, 'EGP', '1000_words', 175439
where not exists (select 1 from public.service_rates where service = 'editorial' and active);

-- cover design has no price yet: the row exists, inactive, so nothing can be ordered.
-- cover design: 1,500 net to the writer, 1,000 to the designer, 1,710 gross
insert into public.service_rates (service, role, client_price_per_word, payout_per_word, currency, unit, min_net, active)
select 'cover_design', 'designer', 150000, 100000, 'EGP', 'work', 150000, true
where not exists (select 1 from public.service_rates where service = 'cover_design');
update public.service_rates set client_price_per_word = 150000, payout_per_word = 100000,
       unit = 'work', min_net = 150000, active = true
 where service = 'cover_design';

-- an extra revision round: 300 net to the writer, 200 to the designer
insert into public.service_rates (service, role, client_price_per_word, payout_per_word, currency, unit, min_net, active)
select 'cover_revision', 'designer', 30000, 20000, 'EGP', 'work', 30000, true
where not exists (select 1 from public.service_rates where service = 'cover_revision');

-- a measured service is free: no rate row, and the quote returns zero.

-- 12.1 the two new roles
alter table public.staff drop constraint if exists staff_roles_check;
alter table public.staff add constraint staff_roles_check
  check (roles <@ array['admin','editor','proofreader','reader','designer']);

-- 12.2 requests and jobs carry their service
alter table public.proof_requests add column if not exists service text not null default 'proofreading';
alter table public.proof_jobs add column if not exists service text not null;

-- 12.3 the brief: what a designer quotes against, so price is not per word
create table if not exists public.job_briefs (
  id              uuid primary key default gen_random_uuid(),
  job_id          uuid not null unique references public.proof_jobs(id) on delete cascade,
  summary         text not null check (char_length(summary) between 1 and 4000),
  feel            text not null check (char_length(feel) between 1 and 2000),
  genre           text check (genre is null or char_length(genre) <= 120),
  comparables     text check (comparables is null or char_length(comparables) <= 1000),
  formats         text[] not null default '{}' check (formats <@ array['print','ebook']),
  trim_size       text check (trim_size is null or char_length(trim_size) <= 60),
  source_files    boolean not null default false,
  rounds_included int not null default 2 check (rounds_included between 0 and 10),
  note            text check (note is null or char_length(note) <= 1000),
  created_at      timestamptz not null default now()
);
alter table public.job_briefs enable row level security;
revoke all on public.job_briefs from anon, authenticated;

create or replace function public.job_brief(p_job uuid)
returns table (summary text, feel text, genre text, comparables text, formats text[],
               trim_size text, source_files boolean, rounds_included int, note text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.proof_jobs j
                  where j.id = p_job and (j.author_id = auth.uid() or j.assignee_id = auth.uid()
                                          or public.is_staff_admin())) then
    raise exception 'not_your_job' using errcode = '42501';
  end if;
  return query select b.summary, b.feel, b.genre, b.comparables, b.formats,
                      b.trim_size, b.source_files, b.rounds_included, b.note
    from public.job_briefs b where b.job_id = p_job;
end; $$;

-- 12.4 the chat. Text only, both sides, and the filter runs on the server.
create table if not exists public.job_messages (
  id         bigserial primary key,
  job_id     uuid not null references public.proof_jobs(id) on delete cascade,
  sender_id  uuid not null references auth.users(id) on delete cascade,
  body       text not null check (char_length(body) between 1 and 2000),
  created_at timestamptz not null default now()
);
create index if not exists job_messages_job_idx on public.job_messages (job_id, created_at);
alter table public.job_messages enable row level security;

drop policy if exists job_messages_read on public.job_messages;
create policy job_messages_read on public.job_messages
  for select to authenticated using (
    exists (select 1 from public.proof_jobs j
             where j.id = job_id and (j.author_id = (select auth.uid()) or j.assignee_id = (select auth.uid())))
    or public.is_staff_admin()
  );
revoke all on public.job_messages from anon, authenticated;
grant select on public.job_messages to authenticated;

-- every refusal is kept for the admin, with the text that was refused
create table if not exists public.job_message_refusals (
  id         bigserial primary key,
  job_id     uuid not null references public.proof_jobs(id) on delete cascade,
  sender_id  uuid not null references auth.users(id) on delete cascade,
  body       text not null,
  reason     text not null,
  created_at timestamptz not null default now()
);
alter table public.job_message_refusals enable row level security;
drop policy if exists refusals_admin on public.job_message_refusals;
create policy refusals_admin on public.job_message_refusals
  for select to authenticated using (public.is_staff_admin());
revoke all on public.job_message_refusals from anon, authenticated;
grant select on public.job_message_refusals to authenticated;

-- The filter. It catches the ordinary case and logs the deliberate one.
-- It is not, and does not claim to be, airtight.
create or replace function public.contact_reason(p_text text)
returns text language plpgsql immutable set search_path = '' as $$
declare t text; digits text;
begin
  t := coalesce(p_text, '');
  -- Arabic-Indic digits to ASCII, then a look at what is left
  t := translate(t, '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹', '01234567890123456789');
  if t ~* '(https?://|www\.|\b[a-z0-9-]+\.(com|net|org|io|me|ly|co|app|link|site)\b)' then return 'link'; end if;
  if t ~* '[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}' then return 'email'; end if;
  if t ~* '@[a-z0-9_.]{3,}' then return 'handle'; end if;
  if t ~* '(whats\s*app|whatsapp|telegram|telg|insta\s*gram|instagram|facebook|face\s*book|twitter|tiktok|tik\s*tok|snapchat|واتس|تلجرام|تليجرام|تيليجرام|انستجرام|إنستجرام|فيسبوك|فيس بوك|تويتر|تيك توك|سناب)' then return 'platform'; end if;
  digits := regexp_replace(t, '[^0-9]', '', 'g');
  if char_length(digits) >= 8 then return 'number'; end if;
  if t ~* '[0-9][^0-9a-z]{1,3}[0-9][^0-9a-z]{1,3}[0-9][^0-9a-z]{1,3}[0-9]' then return 'number'; end if;
  if t ~* '\m(at|dot)\M' and t ~* '[a-z]{3,}\s+(at|dot)\s+[a-z]{2,}' then return 'email'; end if;
  return null;
end; $$;

create or replace function public.job_post_message(p_job uuid, p_body text)
returns bigint language plpgsql security definer set search_path = '' as $$
declare v_reason text; v_id bigint;
begin
  if not exists (select 1 from public.proof_jobs j
                  where j.id = p_job and (j.author_id = auth.uid() or j.assignee_id = auth.uid())) then
    raise exception 'not_your_job' using errcode = '42501';
  end if;
  if p_body is null or btrim(p_body) = '' then raise exception 'empty_message'; end if;
  v_reason := public.contact_reason(p_body);
  if v_reason is not null then
    insert into public.job_message_refusals (job_id, sender_id, body, reason)
    values (p_job, auth.uid(), left(p_body, 2000), v_reason);
    raise exception 'contact_blocked:%', v_reason;
  end if;
  insert into public.job_messages (job_id, sender_id, body)
  values (p_job, auth.uid(), left(p_body, 2000)) returning id into v_id;
  return v_id;
end; $$;

create or replace function public.job_messages_for(p_job uuid)
returns table (id bigint, sender_id uuid, body text, created_at timestamptz, mine boolean)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.proof_jobs j
                  where j.id = p_job and (j.author_id = auth.uid() or j.assignee_id = auth.uid()
                                          or public.is_staff_admin())) then
    raise exception 'not_your_job' using errcode = '42501';
  end if;
  return query select m.id, m.sender_id, m.body, m.created_at, (m.sender_id = auth.uid())
    from public.job_messages m where m.job_id = p_job order by m.created_at;
end; $$;

create or replace function public.admin_message_refusals(p_limit int default 200)
returns table (id bigint, job_id uuid, sender text, body text, reason text, created_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_staff_admin() then raise exception 'not_admin' using errcode = '42501'; end if;
  return query
    select r.id, r.job_id, coalesce(p.display_name, ''), r.body, r.reason, r.created_at
      from public.job_message_refusals r
      left join public.profiles p on p.id = r.sender_id
     order by r.created_at desc
     limit greatest(1, least(coalesce(p_limit, 200), 500));
end; $$;

-- 12.5 storage: a private bucket, a derived path, and one policy question.
--     Guarded so the script also runs on a plain Postgres without the
--     storage schema, which is how the harness proves the rest.
create or replace function public.can_touch_delivery(p_name text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.proof_jobs j
     where j.id::text = split_part(p_name, '/', 2)
       and (j.author_id = auth.uid() or j.assignee_id = auth.uid() or public.is_staff_admin())
  );
$$;

do $storage$
begin
  if exists (select 1 from information_schema.schemata where schema_name = 'storage') then
    execute $b$
      insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
      values ('deliveries', 'deliveries', false, 20971520,
              array['image/png','image/jpeg','application/pdf'])
      on conflict (id) do update set public = false,
        file_size_limit = 20971520,
        allowed_mime_types = array['image/png','image/jpeg','application/pdf']
    $b$;
    execute 'drop policy if exists deliveries_read on storage.objects';
    execute $b$
      create policy deliveries_read on storage.objects for select to authenticated
        using (bucket_id = 'deliveries' and public.can_touch_delivery(name))
    $b$;
    execute 'drop policy if exists deliveries_write on storage.objects';
    execute $b$
      create policy deliveries_write on storage.objects for insert to authenticated
        with check (bucket_id = 'deliveries' and public.can_touch_delivery(name))
    $b$;
  end if;
end $storage$;

revoke all on function public.job_brief(uuid) from public, anon;
revoke all on function public.job_post_message(uuid, text) from public, anon;
revoke all on function public.job_messages_for(uuid) from public, anon;
revoke all on function public.admin_message_refusals(int) from public, anon;
grant execute on function public.job_brief(uuid) to authenticated;
grant execute on function public.job_post_message(uuid, text) to authenticated;
grant execute on function public.job_messages_for(uuid) to authenticated;
grant execute on function public.admin_message_refusals(int) to authenticated;


-- ============================================================
-- 13. The services, wired: a quote and a request that work for
--     any row in the catalogue, a brief that travels with the
--     request, an editorial report, and the measured report's
--     audit row. Nothing here is a second subsystem: it is the
--     same request, job, pool, ledger and rating, read per service.
-- ============================================================

-- 13.1 the writer's brief travels on the request and is copied to the job
alter table public.proof_requests add column if not exists brief jsonb;

create or replace function public.proof_jobs_brief_copy()
returns trigger language plpgsql security definer set search_path = '' as $$
declare b jsonb;
begin
  select r.brief into b from public.proof_requests r where r.id = new.request_id;
  if b is not null and new.service = 'cover_design' then
    insert into public.job_briefs (job_id, summary, feel, genre, comparables, formats, trim_size, source_files, rounds_included, note)
    values (new.id,
            coalesce(b->>'summary','—'), coalesce(b->>'feel','—'), b->>'genre', b->>'comparables',
            coalesce((select array_agg(x) from jsonb_array_elements_text(coalesce(b->'formats','[]'::jsonb)) x), '{}'),
            b->>'trim_size', coalesce((b->>'source_files')::boolean, false),
            coalesce((b->>'rounds_included')::int, 2), b->>'note')
    on conflict (job_id) do nothing;
  end if;
  return new;
end; $$;

drop trigger if exists proof_jobs_brief_copy_t on public.proof_jobs;
create trigger proof_jobs_brief_copy_t after insert on public.proof_jobs
  for each row execute function public.proof_jobs_brief_copy();

-- 13.2 one quote for every service, by its own unit and minimum
-- the quote carries the rate it was priced at, so the page can say when the
-- floor decided the price instead of the words.
drop function if exists public.quote_service(text, uuid, uuid[]);
create or replace function public.quote_service(p_service text, p_work uuid, p_chapters uuid[] default '{}')
returns table (service text, units int, unit text, word_count int, chapter_count int,
               client_net int, client_vat int, client_gross int, vat_bp int, currency text,
               client_price_per_word int)
language plpgsql stable security definer set search_path = '' as $$
declare v_words int; v_chapters int; v_units int; svc record; r record; v_net int; v_vat int;
begin
  if auth.uid() is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  select * into svc from public.services where code = p_service and active;
  if not found then raise exception 'no_such_service'; end if;
  if not exists (select 1 from public.works w where w.id = p_work and w.owner_id = auth.uid()) then
    raise exception 'work_not_yours' using errcode = '42501';
  end if;
  select coalesce(sum(c.word_count), 0)::int, count(*)::int into v_words, v_chapters
    from public.chapters c
   where c.work_id = p_work and c.owner_id = auth.uid()
     and (coalesce(array_length(p_chapters, 1), 0) = 0 or c.id = any (p_chapters));
  if svc.kind = 'measured' then
    return query select svc.code, 1, svc.unit, v_words, v_chapters, 0, 0, 0, 0, 'EGP'::text, 0;
    return;
  end if;
  v_units := case svc.unit when 'word' then v_words
                           when '1000_words' then greatest(1, ceil(v_words / 1000.0)::int)
                           else 1 end;
  select sr.* into r from public.service_rates sr
    where sr.service = p_service and sr.active order by sr.created_at desc limit 1;
  if not found then raise exception 'no_active_rate'; end if;
  v_net := greatest(r.client_price_per_word * v_units, coalesce(r.min_net, 0));
  v_vat := round(v_net::numeric * r.vat_bp / 10000)::int;
  return query select svc.code, v_units, svc.unit, v_words, v_chapters, v_net, v_vat, v_net + v_vat,
                      r.vat_bp, r.currency, r.client_price_per_word;
end; $$;

create or replace function public.request_service(p_service text, p_work uuid, p_chapters uuid[] default '{}',
  p_contact_name text default null, p_contact text default null, p_note text default null, p_brief jsonb default null)
returns table (request_id uuid, service text, client_net int, client_vat int, client_gross int, currency text)
language plpgsql security definer set search_path = '' as $$
declare q record; v_id uuid; r record;
begin
  select * into q from public.quote_service(p_service, p_work, p_chapters);
  if q.client_gross = 0 then
    -- a measured service is free and never becomes a job
    insert into public.proof_requests (owner_id, work_id, kind, service, word_count, chapter_count, chapter_ids,
                                       contact_name, contact, note, client_price_per_word, client_total,
                                       vat_bp, client_vat, client_gross, currency, status)
    values (auth.uid(), p_work, coalesce((select kind from public.works where id = p_work), 'novel'), p_service,
            q.word_count, q.chapter_count, coalesce(p_chapters, '{}'), p_contact_name, p_contact, p_note,
            0, 0, 0, 0, 0, q.currency, 'answered')
    returning id into v_id;
    return query select v_id, p_service, 0, 0, 0, q.currency;
    return;
  end if;
  select sr.* into r from public.service_rates sr
    where sr.service = p_service and sr.active order by sr.created_at desc limit 1;
  insert into public.proof_requests (owner_id, work_id, kind, service, word_count, chapter_count, chapter_ids,
                                     contact_name, contact, note, brief,
                                     client_price_per_word, client_total, vat_bp, client_vat, client_gross, currency)
  values (auth.uid(), p_work, coalesce((select kind from public.works where id = p_work), 'novel'), p_service,
          q.word_count, q.chapter_count, coalesce(p_chapters, '{}'), p_contact_name, p_contact, p_note, p_brief,
          r.client_price_per_word, q.client_net, q.vat_bp, q.client_vat, q.client_gross, q.currency)
  returning id into v_id;
  insert into public.proof_quotes (request_id, client_price_per_word, payout_per_word, currency, word_count,
                                   vat_bp, client_vat, client_gross)
  values (v_id, r.client_price_per_word, r.payout_per_word, q.currency, q.word_count,
          q.vat_bp, q.client_vat, q.client_gross);
  return query select v_id, p_service, q.client_net, q.client_vat, q.client_gross, q.currency;
end; $$;

-- 13.3 the pool is read per service, so a designer never sees a proofreading job
drop function if exists public.staff_pool();
create or replace function public.staff_pool(p_service text default null)
returns table (job_id uuid, service text, work_title text, chapter_count int, word_count int,
               currency text, payout_per_word int, payout_total int, due_days int, created_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not (public.has_role('proofreader') or public.has_role('reader') or public.has_role('designer')) then
    raise exception 'not_staff' using errcode = '42501';
  end if;
  return query
    select j.id, j.service, coalesce(w.title, 'عمل'), coalesce(array_length(r.chapter_ids, 1), 0),
           j.word_count, j.currency, j.payout_per_word, j.payout_total, j.due_days, j.created_at
      from public.proof_jobs j
      left join public.works w on w.id = j.work_id
      left join public.proof_requests r on r.id = j.request_id
     where j.assignee_id is null and j.status = 'new'
       and (p_service is null or j.service = p_service)
       and public.has_role(coalesce((select s.role from public.services s where s.code = j.service), 'proofreader'))
     order by j.created_at;
end; $$;


-- 13.4 the editorial report: the reader writes it, the writer reads it when done
create table if not exists public.job_reports (
  id         uuid primary key default gen_random_uuid(),
  job_id     uuid not null unique references public.proof_jobs(id) on delete cascade,
  body       text not null default '' check (char_length(body) <= 200000),
  updated_at timestamptz not null default now()
);
alter table public.job_reports enable row level security;
revoke all on public.job_reports from anon, authenticated;

create or replace function public.staff_save_report(p_job uuid, p_body text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.proof_jobs j
                  where j.id = p_job and j.assignee_id = auth.uid()
                    and j.status in ('in_progress','done')) then
    raise exception 'not_your_job' using errcode = '42501';
  end if;
  insert into public.job_reports (job_id, body) values (p_job, coalesce(p_body, ''))
  on conflict (job_id) do update set body = excluded.body, updated_at = now();
end; $$;

create or replace function public.job_report(p_job uuid)
returns text language plpgsql stable security definer set search_path = '' as $$
declare v text;
begin
  if not exists (select 1 from public.proof_jobs j
                  where j.id = p_job and (j.assignee_id = auth.uid()
                                          or (j.author_id = auth.uid() and j.status = 'done')
                                          or public.is_staff_admin())) then
    raise exception 'not_your_job' using errcode = '42501';
  end if;
  select b.body into v from public.job_reports b where b.job_id = p_job;
  return coalesce(v, '');
end; $$;

-- 13.5 the measured report leaves a count, never text
create table if not exists public.analysis_reports (
  id          bigserial primary key,
  owner_id    uuid not null references auth.users(id) on delete cascade,
  work_id     uuid references public.works(id) on delete cascade,
  chapters    int not null default 0,
  words       int not null default 0,
  created_at  timestamptz not null default now()
);
alter table public.analysis_reports enable row level security;
drop policy if exists analysis_own on public.analysis_reports;
create policy analysis_own on public.analysis_reports for select to authenticated
  using (owner_id = (select auth.uid()) or public.is_staff_admin());
revoke all on public.analysis_reports from anon, authenticated;
grant select, insert on public.analysis_reports to authenticated;

revoke all on function public.staff_pool(text) from public, anon;
revoke all on function public.quote_service(text, uuid, uuid[]) from public, anon;
revoke all on function public.request_service(text, uuid, uuid[], text, text, text, jsonb) from public, anon;
revoke all on function public.staff_save_report(uuid, text) from public, anon;
revoke all on function public.job_report(uuid) from public, anon;
grant execute on function public.staff_pool(text) to authenticated;
grant execute on function public.quote_service(text, uuid, uuid[]) to authenticated;
grant execute on function public.request_service(text, uuid, uuid[], text, text, text, jsonb) to authenticated;
grant execute on function public.staff_save_report(uuid, text) to authenticated;
grant execute on function public.job_report(uuid) to authenticated;


commit;

-- 15. The proofreading floor. quote_service already takes greatest(price * units,
-- min_net); quote_proof, the path the editor's proofreading request uses, was
-- still charging a 26-word work 2.60 EGP. It now applies the same floor, and
-- request_proof reuses its numbers, so a small work is quoted at the 100 EGP
-- minimum with VAT on top of that.
create or replace function public.quote_proof(p_work uuid, p_chapters uuid[] default '{}')
returns table (word_count int, chapter_count int, client_price_per_word int,
               client_total int, client_vat int, client_gross int, vat_bp int, currency text)
language plpgsql stable security definer set search_path = '' as $fn$
declare v_words int; v_chapters int; r record; v_total int; v_vat int;
begin
  if auth.uid() is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  if not exists (select 1 from public.works w where w.id = p_work and w.owner_id = auth.uid()) then
    raise exception 'work_not_yours' using errcode = '42501';
  end if;
  if coalesce(array_length(p_chapters, 1), 0) > 0 then
    if exists (select 1 from unnest(p_chapters) x
                where not exists (select 1 from public.chapters c
                                   where c.id = x and c.work_id = p_work and c.owner_id = auth.uid())) then
      raise exception 'chapter_not_yours' using errcode = '42501';
    end if;
  end if;
  select coalesce(sum(c.word_count), 0)::int, count(*)::int into v_words, v_chapters
    from public.chapters c
   where c.work_id = p_work and c.owner_id = auth.uid()
     and (coalesce(array_length(p_chapters, 1), 0) = 0 or c.id = any (p_chapters));
  select * into r from public.service_rates
    where service = 'proofreading' and role = 'proofreader' and active
    order by created_at desc limit 1;
  if not found then raise exception 'no_active_rate'; end if;
  v_total := greatest(r.client_price_per_word * v_words, coalesce(r.min_net, 0));
  v_vat := round(v_total::numeric * r.vat_bp / 10000)::int;
  return query select v_words, v_chapters, r.client_price_per_word,
                      v_total, v_vat, v_total + v_vat, r.vat_bp, r.currency;
end; $fn$;
