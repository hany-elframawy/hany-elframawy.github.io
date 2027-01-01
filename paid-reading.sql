-- قراءة بمقابل — خدمة مدفوعة، مقفولة أثناء التشغيل التجريبي.
-- كل رقم يُحسب في القاعدة، لا في المتصفح. الصفحة تُدفع مرة واحدة لكل قارئ لكل كتاب.

create table if not exists public.paid_reading_settings (
  id            int primary key default 1 check (id = 1),
  rate_piasters int not null default 10,     -- ١٠ قروش للصفحة للقارئ الواحد
  site_share_pct int not null default 10,    -- نسبة الموقع من المبلغ المصروف
  min_days      int not null default 7,
  open          boolean not null default false -- مقفولة في التشغيل التجريبي
);
insert into public.paid_reading_settings (id) values (1) on conflict (id) do nothing;

create table if not exists public.paid_reading_books (
  id            uuid primary key default gen_random_uuid(),
  owner_id      uuid not null references auth.users(id) on delete cascade,
  title         text not null,
  pages         int  not null check (pages between 1 and 5000),
  readers_wanted int not null check (readers_wanted between 1 and 50),
  budget_piasters int not null check (budget_piasters > 0),
  days          int  not null check (days >= 7),
  options       text[] not null default '{}',
  starts_at     timestamptz,
  ends_at       timestamptz,
  status        text not null default 'draft' check (status in ('draft','open','closed','settled')),
  created_at    timestamptz not null default now(),
  settled_at    timestamptz
);

create table if not exists public.paid_reading_participants (
  id         uuid primary key default gen_random_uuid(),
  book_id    uuid not null references public.paid_reading_books(id) on delete cascade,
  reader_id  uuid not null references auth.users(id) on delete cascade,
  joined_at  timestamptz not null default now(),
  pages_read int not null default 0,
  payout_piasters int,
  unique (book_id, reader_id)
);

-- الصفحة تُدفع مرة واحدة لكل قارئ: المفتاح يمنع التكرار حتى مع قراءتين في نفس اللحظة.
create table if not exists public.paid_reading_pages (
  book_id   uuid not null references public.paid_reading_books(id) on delete cascade,
  reader_id uuid not null references auth.users(id) on delete cascade,
  page_no   int  not null check (page_no >= 1),
  read_at   timestamptz not null default now(),
  primary key (book_id, reader_id, page_no)
);

create table if not exists public.paid_reading_settlements (
  book_id        uuid primary key references public.paid_reading_books(id) on delete cascade,
  pages_paid     int not null,
  spent_piasters int not null,
  site_piasters  int not null,
  readers_piasters int not null,
  unspent_piasters int not null,
  settled_at     timestamptz not null default now()
);

alter table public.paid_reading_settings      enable row level security;
alter table public.paid_reading_books         enable row level security;
alter table public.paid_reading_participants  enable row level security;
alter table public.paid_reading_pages         enable row level security;
alter table public.paid_reading_settlements   enable row level security;

revoke all on public.paid_reading_settings     from anon, authenticated;
revoke all on public.paid_reading_books        from anon, authenticated;
revoke all on public.paid_reading_participants from anon, authenticated;
revoke all on public.paid_reading_pages        from anon, authenticated;
revoke all on public.paid_reading_settlements  from anon, authenticated;

grant select on public.paid_reading_settings to anon, authenticated;
grant select on public.paid_reading_books to authenticated;
grant select on public.paid_reading_participants to authenticated;
grant select on public.paid_reading_settlements to authenticated;

drop policy if exists prs_read on public.paid_reading_settings;
create policy prs_read on public.paid_reading_settings for select to anon, authenticated using (true);

drop policy if exists prb_read on public.paid_reading_books;
create policy prb_read on public.paid_reading_books for select to authenticated
  using (owner_id = auth.uid() or public.is_staff_admin() or status = 'open');

drop policy if exists prp_read on public.paid_reading_participants;
create policy prp_read on public.paid_reading_participants for select to authenticated
  using (reader_id = auth.uid() or public.is_staff_admin()
         or exists (select 1 from public.paid_reading_books b where b.id = book_id and b.owner_id = auth.uid()));

drop policy if exists prst_read on public.paid_reading_settlements;
create policy prst_read on public.paid_reading_settlements for select to authenticated
  using (public.is_staff_admin()
         or exists (select 1 from public.paid_reading_books b where b.id = book_id and b.owner_id = auth.uid()));

-- ١) الحساب: كل الأرقام من الإعدادات، ولا شيء من المتصفح.
create or replace function public.paid_reading_quote(p_pages int, p_readers int, p_budget_piasters int)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  s public.paid_reading_settings;
  v_cap int;
  v_cost int;
  v_spent int;
begin
  select * into s from public.paid_reading_settings where id = 1;
  if p_pages is null or p_pages < 1 or p_readers is null or p_readers < 1 then
    raise exception 'bad_input' using errcode = '22023';
  end if;
  v_cap  := greatest(coalesce(p_budget_piasters, 0), 0);
  v_cost := p_pages * p_readers * s.rate_piasters;          -- أقصى ما يمكن أن يُصرف
  v_spent := least(v_cost, v_cap);
  return jsonb_build_object(
    'rate_piasters', s.rate_piasters,
    'site_share_pct', s.site_share_pct,
    'min_days', s.min_days,
    'open', s.open,
    'max_cost_piasters', v_cost,
    'spent_piasters', v_spent,
    'site_piasters', round(v_spent * s.site_share_pct / 100.0),
    'readers_piasters', v_spent - round(v_spent * s.site_share_pct / 100.0),
    'per_reader_piasters', (v_spent - round(v_spent * s.site_share_pct / 100.0)) / p_readers,
    'unspent_piasters', v_cap - v_spent,
    'max_pages_per_reader', p_pages
  );
end $$;

-- ٢) فتح كتاب للقراءة المدفوعة: مرفوض في التشغيل التجريبي.
create or replace function public.paid_reading_create(
  p_title text, p_pages int, p_readers int, p_budget_piasters int, p_days int, p_options text[] default '{}'
) returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.paid_reading_settings;
  v_id uuid;
begin
  select * into s from public.paid_reading_settings where id = 1;
  if not s.open then
    raise exception 'trial_closed' using errcode = '22023';
  end if;
  if auth.uid() is null then
    raise exception 'sign_in' using errcode = '28000';
  end if;
  if p_days is null or p_days < s.min_days then
    raise exception 'min_days' using errcode = '22023';
  end if;
  insert into public.paid_reading_books (owner_id, title, pages, readers_wanted, budget_piasters, days, options, status)
  values (auth.uid(), left(btrim(p_title), 200), p_pages, p_readers, p_budget_piasters, p_days, p_options, 'open')
  returning id into v_id;
  return v_id;
end $$;

-- ٣) عدّاد القراءة: يسجّل صفحات قرأها القارئ فعلًا، لا يزيد عن صفحات الكتاب، ولا يدفع الصفحة مرتين.
create or replace function public.paid_reading_mark_read(p_book uuid, p_pages int[])
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  b public.paid_reading_books;
  v_uid uuid := auth.uid();
  v_max int;
  v_added int := 0;
begin
  if v_uid is null then raise exception 'sign_in' using errcode = '28000'; end if;
  select * into b from public.paid_reading_books where id = p_book;
  if b.id is null or b.status <> 'open' then raise exception 'not_open' using errcode = '22023'; end if;
  if not exists (select 1 from public.paid_reading_participants p where p.book_id = p_book and p.reader_id = v_uid) then
    raise exception 'not_joined' using errcode = '22023';
  end if;
  if p_pages is null or array_length(p_pages, 1) is null then raise exception 'bad_input' using errcode = '22023'; end if;
  if exists (select 1 from unnest(p_pages) x where x < 1 or x > b.pages) then
    raise exception 'page_out_of_range' using errcode = '22023';
  end if;

  with ins as (
    insert into public.paid_reading_pages (book_id, reader_id, page_no)
    select p_book, v_uid, x from (select distinct unnest(p_pages) as x) q
    on conflict (book_id, reader_id, page_no) do nothing
    returning 1
  ) select count(*) into v_added from ins;

  update public.paid_reading_participants
     set pages_read = (select count(*) from public.paid_reading_pages where book_id = p_book and reader_id = v_uid)
   where book_id = p_book and reader_id = v_uid
  returning pages_read into v_max;

  return jsonb_build_object('added', v_added, 'pages_read', v_max, 'book_pages', b.pages);
end $$;

-- ٤) التسوية: تُحسب من الصفحات المسجّلة فعلًا، ويُسجَّل نصيب الموقع ونصيب كل قارئ. لا مال يتحرك.
create or replace function public.paid_reading_settle(p_book uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  b public.paid_reading_books;
  s public.paid_reading_settings;
  v_pages int;
  v_spent int;
  v_site int;
  v_readers int;
  r record;
  v_share int;
  v_left int;
  v_count int;
begin
  if not public.is_staff_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  select * into b from public.paid_reading_books where id = p_book for update;
  if b.id is null then raise exception 'not_found' using errcode = '22023'; end if;
  if b.status = 'settled' then raise exception 'already_settled' using errcode = '22023'; end if;
  select * into s from public.paid_reading_settings where id = 1;

  select coalesce(sum(pages_read), 0) into v_pages from public.paid_reading_participants where book_id = p_book;
  v_spent := least(v_pages * s.rate_piasters, b.budget_piasters);
  v_site  := round(v_spent * s.site_share_pct / 100.0);
  v_readers := v_spent - v_site;
  v_left := v_readers;

  -- نصيب كل قارئ بحسب ما قرأه فعلًا، وآخر قارئ يأخذ الباقي من التقريب
  select count(*) into v_count from public.paid_reading_participants where book_id = p_book and pages_read > 0;
  for r in select * from public.paid_reading_participants where book_id = p_book and pages_read > 0 order by pages_read desc, joined_at
  loop
    v_count := v_count - 1;
    if v_count = 0 then
      v_share := v_left;
    else
      v_share := round(v_readers * r.pages_read::numeric / v_pages);
      v_share := least(v_share, v_left);
    end if;
    update public.paid_reading_participants set payout_piasters = v_share where id = r.id;
    v_left := v_left - v_share;
  end loop;

  insert into public.paid_reading_settlements (book_id, pages_paid, spent_piasters, site_piasters, readers_piasters, unspent_piasters)
  values (p_book, v_pages, v_spent, v_site, v_readers, b.budget_piasters - v_spent)
  on conflict (book_id) do update set pages_paid = excluded.pages_paid, spent_piasters = excluded.spent_piasters,
    site_piasters = excluded.site_piasters, readers_piasters = excluded.readers_piasters,
    unspent_piasters = excluded.unspent_piasters, settled_at = now();

  update public.paid_reading_books set status = 'settled', settled_at = now() where id = p_book;

  return jsonb_build_object('pages', v_pages, 'spent_piasters', v_spent, 'site_piasters', v_site,
                            'readers_piasters', v_readers, 'unspent_piasters', b.budget_piasters - v_spent);
end $$;

revoke all on function public.paid_reading_quote(int,int,int) from public;
grant execute on function public.paid_reading_quote(int,int,int) to anon, authenticated;
revoke all on function public.paid_reading_create(text,int,int,int,int,text[]) from public;
grant execute on function public.paid_reading_create(text,int,int,int,int,text[]) to authenticated;
revoke all on function public.paid_reading_mark_read(uuid,int[]) from public;
grant execute on function public.paid_reading_mark_read(uuid,int[]) to authenticated;
revoke all on function public.paid_reading_settle(uuid) from public;
grant execute on function public.paid_reading_settle(uuid) to authenticated;

-- ٥) انضمام قارئ لكتاب مفتوح، في حدود عدد القرّاء المطلوب.
create or replace function public.paid_reading_join(p_book uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  b public.paid_reading_books;
  v_uid uuid := auth.uid();
  v_count int;
begin
  if v_uid is null then raise exception 'sign_in' using errcode = '28000'; end if;
  select * into b from public.paid_reading_books where id = p_book;
  if b.id is null or b.status <> 'open' then raise exception 'not_open' using errcode = '22023'; end if;
  select count(*) into v_count from public.paid_reading_participants where book_id = p_book;
  if v_count >= b.readers_wanted and not exists (select 1 from public.paid_reading_participants where book_id = p_book and reader_id = v_uid) then
    raise exception 'full' using errcode = '22023';
  end if;
  insert into public.paid_reading_participants (book_id, reader_id) values (p_book, v_uid)
  on conflict (book_id, reader_id) do nothing;
  return jsonb_build_object('joined', true, 'readers', (select count(*) from public.paid_reading_participants where book_id = p_book), 'wanted', b.readers_wanted);
end $$;
revoke all on function public.paid_reading_join(uuid) from public;
grant execute on function public.paid_reading_join(uuid) to authenticated;

-- ٦) لوحة صاحب الكتاب: أرقام حيّة لكل كتاب — قرّاء الآن، وصفحات قُرئت، والميزانية والمحجوز والمصروف والباقي.
drop function if exists public.paid_reading_owner_books();
create or replace function public.paid_reading_owner_books()
returns table (
  id uuid, title text, status text, pages int, readers_wanted int,
  readers_now bigint, pages_read bigint,
  budget_piasters int, reserved_piasters int, spent_piasters int, remaining_piasters int,
  ends_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  with s as (select rate_piasters from public.paid_reading_settings where id = 1)
  select b.id, b.title, b.status, b.pages, b.readers_wanted,
         (select count(*) from public.paid_reading_participants p where p.book_id = b.id),
         (select coalesce(sum(p.pages_read), 0) from public.paid_reading_participants p where p.book_id = b.id),
         b.budget_piasters,
         case when b.status = 'open' then b.budget_piasters
              else least((select coalesce(sum(p.pages_read),0) from public.paid_reading_participants p where p.book_id = b.id) * (select rate_piasters from s), b.budget_piasters) end,
         least((select coalesce(sum(p.pages_read),0) from public.paid_reading_participants p where p.book_id = b.id) * (select rate_piasters from s), b.budget_piasters),
         b.budget_piasters - least((select coalesce(sum(p.pages_read),0) from public.paid_reading_participants p where p.book_id = b.id) * (select rate_piasters from s), b.budget_piasters),
         b.ends_at
  from public.paid_reading_books b
  where b.owner_id = auth.uid() or public.is_staff_admin()
  order by b.created_at desc;
$$;
revoke all on function public.paid_reading_owner_books() from public;
grant execute on function public.paid_reading_owner_books() to authenticated;

-- ٧) المدة الدنيا سبعة أيام، والإيقاف مرفوض قبل انقضائها.
update public.paid_reading_settings set min_days = 7 where id = 1;
alter table public.paid_reading_settings alter column min_days set default 7;

create or replace function public.paid_reading_stop(p_book uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  b public.paid_reading_books;
  s public.paid_reading_settings;
begin
  if auth.uid() is null then raise exception 'sign_in' using errcode = '28000'; end if;
  select * into b from public.paid_reading_books where id = p_book for update;
  if b.id is null or (b.owner_id <> auth.uid() and not public.is_staff_admin()) then
    raise exception 'not_found' using errcode = '22023';
  end if;
  select * into s from public.paid_reading_settings where id = 1;
  if b.status <> 'open' then raise exception 'not_open' using errcode = '22023'; end if;
  if b.starts_at is null or now() < b.starts_at + make_interval(days => greatest(b.days, s.min_days)) then
    raise exception 'min_period' using errcode = '22023';
  end if;
  update public.paid_reading_books set status = 'closed' where id = p_book;
  return jsonb_build_object('stopped', true, 'spent_piasters',
    (select public.paid_reading_quote(b.pages, 1, b.budget_piasters) is not null)::int);
end $$;
revoke all on function public.paid_reading_stop(uuid) from public;
grant execute on function public.paid_reading_stop(uuid) to authenticated;

-- ٨) التقييم = إتمام: القارئ يخلّص الكتاب ويبعت تقييمه، فيتسجل الإتمام والرسم (٢ ج.م) ويتحوّل مكسبه من معلّق لـ متاح.
create table if not exists public.paid_reading_evaluations (
  book_id       uuid not null references public.paid_reading_books(id) on delete cascade,
  reader_id     uuid not null references auth.users(id) on delete cascade,
  answers       jsonb not null,
  avg_pct       numeric(6,2) not null,
  stars         numeric(3,2) not null,
  fee_piasters  int not null default 200, -- القيمة الفعلية من paid_reading_settings.completion_fee_piasters
  submitted_at  timestamptz not null default now(),
  primary key (book_id, reader_id)
);
alter table public.paid_reading_evaluations enable row level security;
revoke all on public.paid_reading_evaluations from anon, authenticated;
grant select on public.paid_reading_evaluations to authenticated;
drop policy if exists pre_read on public.paid_reading_evaluations;
create policy pre_read on public.paid_reading_evaluations for select to authenticated
  using (reader_id = auth.uid() or public.is_staff_admin()
         or exists (select 1 from public.paid_reading_books b where b.id = book_id and b.owner_id = auth.uid()));

create or replace function public.paid_reading_submit_evaluation(p_book uuid, p_answers jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  b public.paid_reading_books;
  v_uid uuid := auth.uid();
  v_pages int;
  v_avg numeric;
  v_count int;
  v_sum numeric := 0;
  v_key text;
  v_val numeric;
begin
  if v_uid is null then raise exception 'sign_in' using errcode = '28000'; end if;
  select * into b from public.paid_reading_books where id = p_book;
  if b.id is null then raise exception 'not_found' using errcode = '22023'; end if;
  select pages_read into v_pages from public.paid_reading_participants where book_id = p_book and reader_id = v_uid;
  if v_pages is null then raise exception 'not_joined' using errcode = '22023'; end if;
  if v_pages < b.pages then raise exception 'not_finished' using errcode = '22023'; end if;
  if p_answers is null or jsonb_typeof(p_answers) <> 'object' then raise exception 'bad_answers' using errcode = '22023'; end if;
  select count(*), coalesce(sum((value)::text::numeric), 0) into v_count, v_sum from jsonb_each(p_answers);
  if v_count = 0 then raise exception 'bad_answers' using errcode = '22023'; end if;
  v_avg := round(v_sum / v_count, 2);
  insert into public.paid_reading_evaluations (book_id, reader_id, answers, avg_pct, stars)
  values (p_book, v_uid, p_answers, v_avg, round(v_avg / 20.0, 2))
  on conflict (book_id, reader_id) do nothing;
  return jsonb_build_object('avg_pct', v_avg, 'stars', round(v_avg / 20.0, 2),
    'available_piasters', (select available_piasters from public.paid_reading_balance() where reader_id = v_uid));
end $$;
revoke all on function public.paid_reading_submit_evaluation(uuid,jsonb) from public;
grant execute on function public.paid_reading_submit_evaluation(uuid,jsonb) to authenticated;

-- ٩) رصيد القارئ: المتاح (كتب خلّصها وقيّمها) والمعلّق (كتب لسه)، وحد السحب ١٠٠ ج.م.
create or replace function public.paid_reading_balance()
returns table (reader_id uuid, available_piasters int, pending_piasters int, completed_books int)
language sql
stable
security definer
set search_path = ''
as $$
  with s as (select rate_piasters from public.paid_reading_settings where id = 1),
  mine as (
    select p.book_id, p.reader_id, p.pages_read,
           (e.book_id is not null) as done
    from public.paid_reading_participants p
    left join public.paid_reading_evaluations e on e.book_id = p.book_id and e.reader_id = p.reader_id
    where p.reader_id = auth.uid() or public.is_staff_admin()
  )
  select reader_id,
         coalesce(sum(case when done then round(pages_read * (select rate_piasters from s) * 0.9) else 0 end), 0)::int as available_piasters,
         coalesce(sum(case when done then 0 else round(pages_read * (select rate_piasters from s) * 0.9) end), 0)::int as pending_piasters,
         count(*) filter (where done)::int as completed_books
  from mine group by reader_id;
$$;
revoke all on function public.paid_reading_balance() from public;
grant execute on function public.paid_reading_balance() to authenticated;

-- ١٠) طلب السحب: الحد الأدنى ١٠٠ ج.م، وما دون الحد يفضل في الرصيد.
create table if not exists public.paid_reading_withdrawals (
  id uuid primary key default gen_random_uuid(),
  reader_id uuid not null references auth.users(id) on delete cascade,
  amount_piasters int not null check (amount_piasters >= 10000),
  status text not null default 'requested' check (status in ('requested','paid','cancelled')),
  created_at timestamptz not null default now()
);
alter table public.paid_reading_withdrawals enable row level security;
revoke all on public.paid_reading_withdrawals from anon, authenticated;
grant select, insert on public.paid_reading_withdrawals to authenticated;
drop policy if exists prw_read on public.paid_reading_withdrawals;
create policy prw_read on public.paid_reading_withdrawals for select to authenticated
  using (reader_id = auth.uid() or public.is_staff_admin());
drop policy if exists prw_insert on public.paid_reading_withdrawals;
create policy prw_insert on public.paid_reading_withdrawals for insert to authenticated
  with check (reader_id = auth.uid() and amount_piasters >= 10000);

-- ١١) أرقام صاحب الكتاب: الإتمامات والرسم، ونصيب الموقع يتسجل عند الإتمام لا عند الصفحة.
drop function if exists public.paid_reading_owner_books();
create or replace function public.paid_reading_owner_books()
returns table (
  id uuid, title text, status text, pages int, readers_wanted int,
  readers_now bigint, pages_read bigint, completed bigint,
  budget_piasters int, reserved_piasters int, pages_spent_piasters int, fees_piasters int,
  site_piasters int, spent_piasters int, remaining_piasters int,
  ends_at timestamptz, stop_unlocks_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  with s as (select rate_piasters, site_share_pct, min_days from public.paid_reading_settings where id = 1),
  agg as (
    select b.id,
      (select count(*) from public.paid_reading_participants p where p.book_id = b.id) as readers_now,
      (select coalesce(sum(p.pages_read),0) from public.paid_reading_participants p where p.book_id = b.id) as pages_read,
      (select count(*) from public.paid_reading_evaluations e where e.book_id = b.id) as completed
    from public.paid_reading_books b
  )
  select b.id, b.title, b.status, b.pages, b.readers_wanted,
         a.readers_now, a.pages_read, a.completed,
         b.budget_piasters,
         case when b.status = 'open' then b.budget_piasters else
           least(a.pages_read * (select rate_piasters from s) + a.completed * 200, b.budget_piasters) end,
         least(a.pages_read * (select rate_piasters from s), b.budget_piasters)::int,
         (a.completed * 200)::int,
         (round(least(a.pages_read * (select rate_piasters from s), b.budget_piasters) * (select site_share_pct from s) / 100.0) + a.completed * 200)::int,
         least(a.pages_read * (select rate_piasters from s) + a.completed * 200, b.budget_piasters)::int,
         (b.budget_piasters - least(a.pages_read * (select rate_piasters from s) + a.completed * 200, b.budget_piasters))::int,
         b.ends_at,
         coalesce(b.starts_at, b.created_at) + make_interval(days => greatest(b.days, (select min_days from s)))
  from public.paid_reading_books b join agg a on a.id = b.id
  where b.owner_id = auth.uid() or public.is_staff_admin()
  order by b.created_at desc;
$$;
revoke all on function public.paid_reading_owner_books() from public;
grant execute on function public.paid_reading_owner_books() to authenticated;

-- ١٢) كل نسبة في جدول قابل للتعديل: رسم الإتمام وحد السحب برضه، مش مكتوبين في الكود.
alter table public.paid_reading_settings add column if not exists completion_fee_piasters int not null default 200;
alter table public.paid_reading_settings add column if not exists withdraw_floor_piasters int not null default 10000;

-- ١٣) حساب «اقرأ وقيم» كامل: لكل كتاب وللمجموع، والتزامات القرّاء وحدود الكتاب المتبقية.
drop function if exists public.paid_reading_accounting();
create or replace function public.paid_reading_accounting()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with s as (select * from public.paid_reading_settings where id = 1),
  b as (
    select bk.id, bk.title, bk.status, bk.budget_piasters,
           coalesce((select sum(p.pages_read) from public.paid_reading_participants p where p.book_id = bk.id),0) as pages_read,
           coalesce((select count(*) from public.paid_reading_evaluations e where e.book_id = bk.id),0) as completions
    from public.paid_reading_books bk
  ),
  calc as (
    select b.*, s.rate_piasters, s.site_share_pct, s.completion_fee_piasters,
      least(b.pages_read * s.rate_piasters, b.budget_piasters) as pages_spent,
      least(b.completions * s.completion_fee_piasters, greatest(b.budget_piasters - least(b.pages_read * s.rate_piasters, b.budget_piasters),0)) as fees
    from b, s
  )
  select jsonb_build_object(
    'rates', (select jsonb_build_object(
        'page_rate_piasters', rate_piasters,
        'site_share_pct', site_share_pct,
        'completion_fee_piasters', completion_fee_piasters,
        'withdraw_floor_piasters', withdraw_floor_piasters,
        'min_days', min_days) from s),
    'per_book', coalesce((select jsonb_agg(jsonb_build_object(
        'title', title, 'status', status,
        'budget_piasters', budget_piasters,
        'reserved_piasters', case when status = 'open' then budget_piasters else pages_spent + fees end,
        'pages_read', pages_read, 'completions', completions,
        'pages_spent_piasters', pages_spent,
        'fees_piasters', fees,
        'site_piasters', round(pages_spent * site_share_pct / 100.0) + fees,
        'readers_piasters', pages_spent - round(pages_spent * site_share_pct / 100.0),
        'remaining_piasters', budget_piasters - (pages_spent + fees)))
      from calc), '[]'::jsonb),
    'totals', (select jsonb_build_object(
        'reserved_piasters', coalesce(sum(case when status='open' then budget_piasters else pages_spent+fees end),0),
        'pages_spent_piasters', coalesce(sum(pages_spent),0),
        'fees_piasters', coalesce(sum(fees),0),
        'site_piasters', coalesce(sum(round(pages_spent * site_share_pct / 100.0) + fees),0),
        'readers_piasters', coalesce(sum(pages_spent - round(pages_spent * site_share_pct / 100.0)),0),
        'remaining_piasters', coalesce(sum(budget_piasters - (pages_spent + fees)),0)) from calc),
    'readers_liability', (select jsonb_build_object(
        'available_piasters', coalesce(sum(available_piasters),0),
        'pending_piasters', coalesce(sum(pending_piasters),0),
        'completed_books', coalesce(sum(completed_books),0),
        'withdrawn_piasters', coalesce((select sum(amount_piasters) from public.paid_reading_withdrawals where status = 'paid'),0),
        'floor_piasters', (select withdraw_floor_piasters from s))
      from public.paid_reading_balance()),
    'writers_liability_piasters', (select coalesce(sum(budget_piasters - (pages_spent + fees)),0) from calc)
  );
$$;
revoke all on function public.paid_reading_accounting() from public;
grant execute on function public.paid_reading_accounting() to authenticated;

-- ١٤) المدة الدنيا = ٧ + floor((الصفحات − ١٤٠) / ٢٠)، وبحد أدنى ٧. الأرقام كلها في الإعدادات.
alter table public.paid_reading_settings add column if not exists pages_per_day int not null default 20;
alter table public.paid_reading_settings add column if not exists baseline_pages int not null default 140;
alter table public.paid_reading_settings add column if not exists base_days int not null default 7;

create or replace function public.paid_reading_min_days(p_pages int)
returns int
language sql
stable
security definer
set search_path = ''
as $$
  select greatest(s.base_days, s.base_days + floor((coalesce(p_pages,0) - s.baseline_pages)::numeric / greatest(s.pages_per_day,1))::int)
  from public.paid_reading_settings s where s.id = 1;
$$;
revoke all on function public.paid_reading_min_days(int) from public;
grant execute on function public.paid_reading_min_days(int) to anon, authenticated;

-- الإيقاف يستخدم نفس المعادلة
create or replace function public.paid_reading_stop(p_book uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  b public.paid_reading_books;
  v_days int;
begin
  if auth.uid() is null then raise exception 'sign_in' using errcode = '28000'; end if;
  select * into b from public.paid_reading_books where id = p_book for update;
  if b.id is null or (b.owner_id <> auth.uid() and not public.is_staff_admin()) then
    raise exception 'not_found' using errcode = '22023';
  end if;
  if b.status <> 'open' then raise exception 'not_open' using errcode = '22023'; end if;
  v_days := public.paid_reading_min_days(b.pages);
  if b.starts_at is null or now() < b.starts_at + make_interval(days => greatest(b.days, v_days)) then
    raise exception 'min_period' using errcode = '22023';
  end if;
  update public.paid_reading_books set status = 'closed' where id = p_book;
  return jsonb_build_object('stopped', true);
end $$;

-- أرقام صاحب الكتاب: تاريخ فك الإيقاف من نفس المعادلة
drop function if exists public.paid_reading_owner_books();
create or replace function public.paid_reading_owner_books()
returns table (
  id uuid, title text, status text, pages int, readers_wanted int,
  readers_now bigint, pages_read bigint, completed bigint,
  budget_piasters int, reserved_piasters int, pages_spent_piasters int, fees_piasters int,
  site_piasters int, spent_piasters int, remaining_piasters int,
  ends_at timestamptz, stop_unlocks_at timestamptz, min_days int
)
language sql
stable
security definer
set search_path = ''
as $$
  with s as (select rate_piasters, site_share_pct, completion_fee_piasters from public.paid_reading_settings where id = 1),
  agg as (
    select b.id,
      (select count(*) from public.paid_reading_participants p where p.book_id = b.id) as readers_now,
      (select coalesce(sum(p.pages_read),0) from public.paid_reading_participants p where p.book_id = b.id) as pages_read,
      (select count(*) from public.paid_reading_evaluations e where e.book_id = b.id) as completed
    from public.paid_reading_books b
  ),
  calc as (
    select b.*, a.readers_now, a.pages_read, a.completed,
      least(a.pages_read * (select rate_piasters from s), b.budget_piasters) as pages_spent,
      least(a.completed * (select completion_fee_piasters from s),
            greatest(b.budget_piasters - least(a.pages_read * (select rate_piasters from s), b.budget_piasters), 0)) as fees,
      public.paid_reading_min_days(b.pages) as md
    from public.paid_reading_books b join agg a on a.id = b.id
  )
  select id, title, status, pages, readers_wanted, readers_now, pages_read, completed,
         budget_piasters,
         case when status = 'open' then budget_piasters else pages_spent + fees end,
         pages_spent::int, fees::int,
         (round(pages_spent * (select site_share_pct from s) / 100.0) + fees)::int,
         (pages_spent + fees)::int,
         (budget_piasters - (pages_spent + fees))::int,
         ends_at,
         coalesce(starts_at, created_at) + make_interval(days => greatest(days, md)),
         md
  from calc
  where owner_id = auth.uid() or public.is_staff_admin()
  order by created_at desc;
$$;
revoke all on function public.paid_reading_owner_books() from public;
grant execute on function public.paid_reading_owner_books() to authenticated;
