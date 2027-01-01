-- تقييم الأدوار: درجة لكل دور من ١ لـ ١٠٠، ودفتر نقاط يشرح كل حركة.
-- الدرجات فخرية: ما تفتحش شغلًا مدفوعًا ولا خصمًا ولا أي حاجة ليها فلوس.

create table if not exists public.role_ratings (
  user_id        uuid not null references auth.users(id) on delete cascade,
  role           text not null check (role in ('reader','paid_reader','writer','competitor')),
  score          numeric(5,1) not null default 1 check (score >= 0 and score <= 100),
  degree         text not null default 'مبتدئ',
  last_activity_at timestamptz,
  last_decay_at  timestamptz,
  updated_at     timestamptz not null default now(),
  primary key (user_id, role)
);

create table if not exists public.role_points (
  id         bigserial primary key,
  user_id    uuid not null references auth.users(id) on delete cascade,
  role       text not null,
  delta      numeric(6,1) not null,
  reason     text not null,
  source     text,
  source_id  text,
  scored     boolean not null default true,
  score_after numeric(5,1),
  created_at timestamptz not null default now()
);

-- الحركة الواحدة تتحسب مرة واحدة: مفتاح على (المستخدم، الدور، المصدر، معرّف المصدر)
create unique index if not exists role_points_once
  on public.role_points (user_id, role, source, source_id)
  where source_id is not null;

create index if not exists role_points_user_day on public.role_points (user_id, role, created_at desc);

alter table public.role_ratings enable row level security;
alter table public.role_points  enable row level security;
revoke all on public.role_ratings from anon, authenticated;
revoke all on public.role_points  from anon, authenticated;
grant select on public.role_ratings to anon, authenticated;
grant select on public.role_points  to authenticated;

drop policy if exists rr_read on public.role_ratings;
create policy rr_read on public.role_ratings for select to anon, authenticated using (true);

drop policy if exists rp_read on public.role_points;
create policy rp_read on public.role_points for select to authenticated
  using (user_id = auth.uid() or public.is_staff_admin());

-- الدرجة من الرقم
create or replace function public.role_degree(p_score numeric)
returns text language sql immutable set search_path to ''
as $$
  select case
    when coalesce(p_score, 0) <= 20 then 'مبتدئ'
    when p_score <= 40 then 'نشيط'
    when p_score <= 60 then 'موثوق'
    when p_score <= 80 then 'مميز'
    else 'رائد' end
$$;

-- كل حركة نقاط تمر من هنا: السقف اليومي ٥ لكل دور، واللي يعدّيه يتسجّل من غير ما يتحسب.
create or replace function public.role_award(
  p_user uuid, p_role text, p_points numeric, p_reason text,
  p_source text default null, p_source_id text default null
) returns numeric
language plpgsql security definer set search_path to ''
as $$
declare
  v_today numeric;
  v_scored boolean;
  v_score numeric;
begin
  if p_user is null or p_role not in ('reader','paid_reader','writer','competitor') then return null; end if;
  if p_source_id is not null and exists (
       select 1 from public.role_points
        where user_id = p_user and role = p_role and source = p_source and source_id = p_source_id
     ) then
    return null;
  end if;

  select coalesce(sum(delta), 0) into v_today
    from public.role_points
   where user_id = p_user and role = p_role and delta > 0
     and created_at >= date_trunc('day', now());

  v_scored := p_points <= 0 or (v_today + p_points) <= 5;

  insert into public.role_ratings (user_id, role) values (p_user, p_role)
  on conflict (user_id, role) do nothing;

  if v_scored then
    update public.role_ratings
       set score = least(100, greatest(0, score + p_points)),
           degree = public.role_degree(least(100, greatest(0, score + p_points))),
           last_activity_at = now(),
           updated_at = now()
     where user_id = p_user and role = p_role
    returning score into v_score;
  else
    select score into v_score from public.role_ratings where user_id = p_user and role = p_role;
  end if;

  insert into public.role_points (user_id, role, delta, reason, source, source_id, scored, score_after)
  values (p_user, p_role, p_points, p_reason, p_source, p_source_id, v_scored, v_score);

  return v_score;
end $$;

revoke all on function public.role_award(uuid, text, numeric, text, text, text) from public, anon, authenticated;

-- زيارة القارئ: نقطة واحدة في أول زيارة كل يوم
create or replace function public.role_reader_visit()
returns jsonb language plpgsql security definer set search_path to ''
as $$
declare
  v_uid uuid := auth.uid();
  v_day text := to_char(now() at time zone 'Africa/Cairo', 'YYYY-MM-DD');
  v_score numeric;
begin
  if v_uid is null then raise exception 'sign_in' using errcode = '28000'; end if;
  v_score := public.role_award(v_uid, 'reader', 1, 'زيارة اليوم', 'visit', v_day);
  return jsonb_build_object('awarded', v_score is not null, 'score', v_score);
end $$;
grant execute on function public.role_reader_visit() to authenticated;

-- ---------- الحركات على الجداول ----------

-- مراجعة اتنشرت: +3
create or replace function public.role_trg_review() returns trigger
language plpgsql security definer set search_path to ''
as $$
begin
  if new.user_id is not null and new.status = 'published'
     and (tg_op = 'INSERT' or coalesce(old.status, '') <> 'published') then
    perform public.role_award(new.user_id, 'reader', 3, 'مراجعة معتمدة', 'review', new.id::text);
  end if;
  return new;
end $$;

drop trigger if exists role_review on public.reviews;
create trigger role_review after insert or update of status on public.reviews
  for each row execute function public.role_trg_review();

-- تقييم كتاب بالنجوم: +1
create or replace function public.role_trg_rating() returns trigger
language plpgsql security definer set search_path to ''
as $$
begin
  if new.user_id is not null then
    perform public.role_award(new.user_id, 'reader', 1, 'تقييم كتاب', 'book_rating', new.id::text);
  end if;
  return new;
end $$;

drop trigger if exists role_rating on public.reading_work_ratings;
create trigger role_rating after insert on public.reading_work_ratings
  for each row execute function public.role_trg_rating();

-- عمل الكاتب: +10 اعتماد، +5 نشر
create or replace function public.role_trg_work() returns trigger
language plpgsql security definer set search_path to ''
as $$
begin
  if new.user_id is null then return new; end if;
  if new.status = 'approved' and (tg_op = 'INSERT' or coalesce(old.status, '') <> 'approved') then
    perform public.role_award(new.user_id, 'writer', 10, 'عمل معتمد', 'work_approved', new.id::text);
  end if;
  if new.status = 'published' and (tg_op = 'INSERT' or coalesce(old.status, '') <> 'published') then
    perform public.role_award(new.user_id, 'writer', 5, 'عمل منشور', 'work_published', new.id::text);
  end if;
  return new;
end $$;

drop trigger if exists role_work on public.reading_works;
create trigger role_work after insert or update of status on public.reading_works
  for each row execute function public.role_trg_work();

-- قارئ بأجر خلّص الكتاب وقيّمه: +10
create or replace function public.role_trg_eval() returns trigger
language plpgsql security definer set search_path to ''
as $$
begin
  if new.reader_id is not null then
    perform public.role_award(new.reader_id, 'paid_reader', 10, 'كتاب مكتمل مع التقييم', 'eval', new.book_id::text);
  end if;
  return new;
end $$;

drop trigger if exists role_eval on public.paid_reading_evaluations;
create trigger role_eval after insert on public.paid_reading_evaluations
  for each row execute function public.role_trg_eval();

-- قارئ بدأ كتاب وسابه: −2 عند إغلاق الكتاب
create or replace function public.role_trg_book_closed() returns trigger
language plpgsql security definer set search_path to ''
as $$
declare r record;
begin
  if new.status in ('closed','settled') and coalesce(old.status, '') not in ('closed','settled') then
    for r in select reader_id from public.paid_reading_participants
              where book_id = new.id and pages_read = 0 loop
      perform public.role_award(r.reader_id, 'paid_reader', -2, 'كتاب بدأه وسابه', 'abandon', new.id::text);
    end loop;
  end if;
  return new;
end $$;

drop trigger if exists role_book_closed on public.paid_reading_books;
create trigger role_book_closed after update of status on public.paid_reading_books
  for each row execute function public.role_trg_book_closed();

-- المسابقة: +5 قبول، +10 لكل مرحلة يعدّيها
create or replace function public.role_trg_comp() returns trigger
language plpgsql security definer set search_path to ''
as $$
begin
  if new.user_id is null then return new; end if;
  if new.status is not null and new.status not in ('pending','rejected','')
     and (tg_op = 'INSERT' or coalesce(old.status, '') <> new.status) then
    if coalesce(old.status, 'pending') = 'pending' then
      perform public.role_award(new.user_id, 'competitor', 5, 'دخول مقبول', 'comp_accept', new.id::text);
    else
      perform public.role_award(new.user_id, 'competitor', 10, 'تقدّم مرحلة', 'comp_stage', new.id::text || ':' || new.status);
    end if;
  end if;
  return new;
end $$;

drop trigger if exists role_comp on public.competition_entries;
create trigger role_comp after insert or update of status on public.competition_entries
  for each row execute function public.role_trg_comp();

-- ---------- التقادم: −1 كل ١٠ أيام بلا نشاط في الدور، والأرضية صفر ----------
create or replace function public.role_decay()
returns integer language plpgsql security definer set search_path to ''
as $$
declare
  r record;
  v_steps int;
  v_n int := 0;
begin
  for r in
    select user_id, role, score, coalesce(last_activity_at, updated_at) as last_at, last_decay_at
      from public.role_ratings
     where score > 0
       and coalesce(last_activity_at, updated_at) < now() - interval '10 days'
  loop
    v_steps := floor(extract(epoch from (now() - greatest(r.last_at, coalesce(r.last_decay_at, r.last_at)))) / 864000)::int;
    if v_steps < 1 then continue; end if;
    update public.role_ratings
       set score = greatest(0, score - v_steps),
           degree = public.role_degree(greatest(0, score - v_steps)),
           last_decay_at = now(),
           updated_at = now()
     where user_id = r.user_id and role = r.role;
    insert into public.role_points (user_id, role, delta, reason, source, source_id, scored, score_after)
    values (r.user_id, r.role, -v_steps, 'تقادم', 'decay', to_char(now(), 'YYYY-MM-DD'),
            true, greatest(0, r.score - v_steps));
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;

revoke all on function public.role_decay() from public, anon, authenticated;

-- ---------- القراءة العامة: رقم ودرجة أي مستخدم في دور معيّن ----------
create or replace function public.role_of(p_user uuid, p_role text)
returns jsonb language sql stable security definer set search_path to ''
as $$
  select jsonb_build_object('score', rr.score, 'degree', rr.degree)
    from public.role_ratings rr
   where rr.user_id = p_user and rr.role = p_role
$$;

grant execute on function public.role_of(uuid, text) to anon, authenticated;
