-- قسم «إقرأ» — المرحلة الأولى: رفع الأعمال واعتماد الإدارة
-- يُنفَّذ مرة واحدة على قاعدة المشروع (Supabase / postgres).
-- المرحلة الثانية (التقييم بالنجوم) لها جدولها reading_work_ratings جاهز، وسياساته تُضاف مع الدخول.

create table if not exists public.reading_works (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid references auth.users(id) on delete set null,
  author_name text not null,
  work_title  text not null,
  work_type   text,
  word_count  integer,
  printed     text not null default 'no' check (printed in ('no','paper','digital')),
  buy_url     text,
  blurb       text,
  email       text not null,
  phone       text,
  country     text,
  file_path   text,
  file_name   text,
  status      text not null default 'pending' check (status in ('pending','approved','rejected')),
  admin_note  text,
  reviewed_at timestamptz,
  created_at  timestamptz not null default now()
);

create index if not exists reading_works_status_idx on public.reading_works (status, created_at desc);

alter table public.reading_works enable row level security;

-- لا قراءة ولا كتابة مباشرة للزوار: الكتابة عبر الدالة، والقراءة العامة لأعمدة محددة وبعد الاعتماد فقط.
revoke all on public.reading_works from anon, authenticated;
grant select (id, author_name, work_title, work_type, word_count, printed, buy_url, blurb, created_at)
  on public.reading_works to anon, authenticated;

drop policy if exists rw_public_read on public.reading_works;
create policy rw_public_read on public.reading_works
  for select to anon, authenticated
  using (status = 'approved');

-- جدول التقييم — المرحلة الثانية. نجم واحد لكل حساب لكل عمل.
create table if not exists public.reading_work_ratings (
  id         uuid primary key default gen_random_uuid(),
  work_id    uuid not null references public.reading_works(id) on delete cascade,
  user_id    uuid not null references auth.users(id) on delete cascade,
  stars      smallint not null check (stars between 1 and 5),
  review     text,
  created_at timestamptz not null default now(),
  unique (work_id, user_id)
);

alter table public.reading_work_ratings enable row level security;
revoke all on public.reading_work_ratings from anon, authenticated;

-- تقديم عمل: يُحفظ دائمًا «بانتظار الاعتماد».
create or replace function public.submit_reading_work(
  p_author    text,
  p_title     text,
  p_type      text default null,
  p_words     integer default null,
  p_printed   text default 'no',
  p_buy       text default null,
  p_blurb     text default null,
  p_email     text default null,
  p_phone     text default null,
  p_country   text default null,
  p_file_path text default null,
  p_file_name text default null,
  p_honeypot  text default null
) returns uuid
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_id    uuid;
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_author text := btrim(coalesce(p_author, ''));
  v_title  text := btrim(coalesce(p_title, ''));
begin
  if coalesce(btrim(p_honeypot), '') <> '' then
    raise exception 'spam' using errcode = '22023';
  end if;
  if v_author = '' or v_title = '' then
    raise exception 'missing_fields' using errcode = '22023';
  end if;
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'bad_email' using errcode = '22023';
  end if;
  if p_file_path is null or p_file_path !~
     '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/work-[0-9]+\.pdf$' then
    raise exception 'bad_file' using errcode = '22023';
  end if;
  if coalesce(p_printed, 'no') not in ('no', 'paper', 'digital') then
    raise exception 'bad_printed' using errcode = '22023';
  end if;

  insert into public.reading_works (
    user_id, author_name, work_title, work_type, word_count, printed, buy_url,
    blurb, email, phone, country, file_path, file_name, status
  ) values (
    auth.uid(), left(v_author, 120), left(v_title, 200),
    nullif(left(btrim(coalesce(p_type, '')), 60), ''),
    case when p_words is null or p_words < 1 then null else least(p_words, 10000000) end,
    coalesce(p_printed, 'no'),
    nullif(left(btrim(coalesce(p_buy, '')), 500), ''),
    nullif(left(btrim(coalesce(p_blurb, '')), 2000), ''),
    left(v_email, 200),
    nullif(left(btrim(coalesce(p_phone, '')), 40), ''),
    nullif(left(btrim(coalesce(p_country, '')), 60), ''),
    p_file_path, left(btrim(coalesce(p_file_name, '')), 200), 'pending'
  ) returning id into v_id;

  return v_id;
end;
$$;

revoke all on function public.submit_reading_work(text,text,text,integer,text,text,text,text,text,text,text,text,text) from public;
grant execute on function public.submit_reading_work(text,text,text,integer,text,text,text,text,text,text,text,text,text) to anon, authenticated;

-- قائمة الإدارة
create or replace function public.admin_reading_works()
returns table (
  id uuid, author_name text, work_title text, work_type text, word_count integer,
  printed text, buy_url text, blurb text, email text, phone text, country text,
  file_path text, file_name text, status text, admin_note text, created_at timestamptz
)
language plpgsql
stable
security definer
set search_path to ''
as $$
begin
  if not public.is_staff_admin() then raise exception 'not_admin' using errcode = '42501'; end if;
  return query
    select w.id, w.author_name, w.work_title, w.work_type, w.word_count,
           w.printed, w.buy_url, w.blurb, w.email, w.phone, w.country,
           w.file_path, w.file_name, w.status, w.admin_note, w.created_at
    from public.reading_works w
    order by (w.status = 'pending') desc, w.created_at desc;
end;
$$;

revoke all on function public.admin_reading_works() from public;
grant execute on function public.admin_reading_works() to authenticated;

-- اعتماد أو رفض
create or replace function public.admin_reading_set_status(
  p_id uuid, p_status text, p_note text default null
) returns table (id uuid, status text)
language plpgsql
security definer
set search_path to ''
as $$
begin
  if not public.is_staff_admin() then raise exception 'not_admin' using errcode = '42501'; end if;
  if p_status not in ('pending', 'approved', 'rejected') then
    raise exception 'bad_status' using errcode = '22023';
  end if;
  return query
    update public.reading_works w
       set status = p_status,
           admin_note = nullif(left(btrim(coalesce(p_note, '')), 500), ''),
           reviewed_at = now()
     where w.id = p_id
     returning w.id, w.status;
end;
$$;

revoke all on function public.admin_reading_set_status(uuid,text,text) from public;
grant execute on function public.admin_reading_set_status(uuid,text,text) to authenticated;

-- المخزن: ملفات الأعمال خاصة، والرفع متاح بدون حساب (المؤلف مش شرط يكون له حساب)،
-- والقراءة للإدارة فقط. لا قائمة ولا قراءة للزوار.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('reading', 'reading', false, 20971520, array['application/pdf'])
on conflict (id) do update
  set public = false, file_size_limit = 20971520, allowed_mime_types = array['application/pdf'];

drop policy if exists reading_upload on storage.objects;
create policy reading_upload on storage.objects
  for insert to anon, authenticated
  with check (
    bucket_id = 'reading'
    and name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/work-[0-9]+\.pdf$'
  );

drop policy if exists reading_admin_read on storage.objects;
create policy reading_admin_read on storage.objects
  for select to authenticated
  using (bucket_id = 'reading' and public.is_staff_admin());
