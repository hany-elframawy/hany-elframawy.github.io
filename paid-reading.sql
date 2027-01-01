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
