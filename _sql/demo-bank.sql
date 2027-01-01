-- ============================================================
-- البنك التجريبي — «تشغيل تجريبي» داخل الموقع
-- كل صف هنا تجريبي وعليه is_demo. المال كله بالقرش (أعداد صحيحة).
-- لا بوابة دفع، ولا حقول بطاقة، ولا أي مسار يقدر يحرّك فلوس حقيقية.
-- مفتاح واحد (demo_settings.demo_on) يقفل التجربة كلها من غير ما يمسح تاريخ.
-- ============================================================

create table if not exists public.demo_settings (
  id                int primary key default 1 check (id = 1),
  demo_on           boolean not null default true,
  seed              bigint  not null default 424242,
  start_bank_piasters int   not null default 100000,   -- ١٠٠٠ ج.م لكل حساب
  sim_days          int     not null default 30,
  accounts_wanted   int     not null default 1000,
  sim_start         date    not null default date '2026-12-01',
  demo_password     text,
  updated_at        timestamptz not null default now()
);
insert into public.demo_settings (id) values (1) on conflict (id) do nothing;

-- حساب لكل مستخدم مسجّل + حساب للموقع نفسه (kind = 'site'، من غير user_id)
create table if not exists public.demo_accounts (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid unique references auth.users(id) on delete cascade,
  kind          text not null default 'user' check (kind in ('user', 'site')),
  role          text not null default 'reader',
  bank_piasters int  not null default 0,     -- البنك التجريبي
  wallet_piasters int not null default 0,    -- رصيد الموقع
  is_demo       boolean not null default true,
  created_at    timestamptz not null default now()
);
create unique index if not exists demo_site_single on public.demo_accounts (kind) where kind = 'site';

-- دفتر الحركات: كل حركة مكتوب فيها اليوم التجريبي والنوع والمرجع
create table if not exists public.demo_moves (
  id             bigserial primary key,
  account_id     uuid not null references public.demo_accounts(id) on delete cascade,
  side           text not null check (side in ('bank', 'wallet')),
  amount_piasters int not null,             -- بالإشارة: موجب داخل، سالب خارج
  kind           text not null,
  ref            text,
  sim_day        int,
  is_demo        boolean not null default true,
  note           text,
  created_at     timestamptz not null default now()
);
create index if not exists demo_moves_account on public.demo_moves (account_id, id desc);
create index if not exists demo_moves_day on public.demo_moves (sim_day);

-- الميزانية المحجوزة: تتجمّد كاملة لحظة فتح الكتاب
create table if not exists public.demo_holds (
  book_id          uuid primary key references public.paid_reading_books(id) on delete cascade,
  writer_user      uuid not null,
  amount_piasters  int  not null,           -- المحجوز كله
  spent_piasters   int  not null default 0, -- نصيب القرّاء + نصيب الموقع من الصفحات
  fees_piasters    int  not null default 0, -- رسوم الإتمام (٢ ج.م للقارئ اللي خلّص وقيّم)
  released_piasters int not null default 0, -- اللي رجع للكاتب
  is_demo          boolean not null default true,
  frozen_at        timestamptz not null default now(),
  closed_at        timestamptz
);

-- محاولات السحب: الناجحة والمرفوضة (الحد الأدنى ١٠٠ ج.م)
create table if not exists public.demo_withdrawals (
  id             uuid primary key default gen_random_uuid(),
  account_id     uuid not null references public.demo_accounts(id) on delete cascade,
  user_id        uuid,
  amount_piasters int not null,
  status         text not null check (status in ('paid', 'blocked_floor', 'blocked_funds')),
  sim_day        int,
  is_demo        boolean not null default true,
  created_at     timestamptz not null default now()
);

-- تعليم الصفوف التجريبية في جداول القراءة نفسها
alter table public.paid_reading_books        add column if not exists is_demo boolean not null default false;
alter table public.paid_reading_participants add column if not exists is_demo boolean not null default false;
alter table public.paid_reading_pages        add column if not exists is_demo boolean not null default false;
alter table public.paid_reading_evaluations  add column if not exists is_demo boolean not null default false;
alter table public.paid_reading_withdrawals  add column if not exists is_demo boolean not null default false;
alter table public.proof_requests            add column if not exists is_demo boolean not null default false;
alter table public.proof_jobs                add column if not exists is_demo boolean not null default false;
alter table public.competition_entries       add column if not exists is_demo boolean not null default false;

alter table public.demo_settings    enable row level security;
alter table public.demo_accounts    enable row level security;
alter table public.demo_moves       enable row level security;
alter table public.demo_holds       enable row level security;
alter table public.demo_withdrawals enable row level security;
revoke all on public.demo_settings, public.demo_accounts, public.demo_moves, public.demo_holds, public.demo_withdrawals from anon, authenticated;

-- حساب الموقع: صف واحد ثابت
insert into public.demo_accounts (user_id, kind, role, bank_piasters, wallet_piasters, is_demo)
select null, 'site', 'site', 0, 0, true
where not exists (select 1 from public.demo_accounts where kind = 'site');

-- ---------- أدوات داخلية ----------

create or replace function public.demo_site_id()
returns uuid language sql stable security definer set search_path = ''
as $$ select id from public.demo_accounts where kind = 'site' $$;

create or replace function public.demo_move(
  p_account uuid, p_side text, p_amount int, p_kind text,
  p_ref text default null, p_day int default null, p_note text default null
) returns void language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.demo_moves (account_id, side, amount_piasters, kind, ref, sim_day, note)
  values (p_account, p_side, p_amount, p_kind, p_ref, p_day, p_note);
end $$;

create or replace function public.demo_credit_site(p_amount int, p_kind text, p_ref text default null, p_day int default null)
returns void language plpgsql security definer set search_path = ''
as $$
declare v uuid := public.demo_site_id();
begin
  if coalesce(p_amount, 0) = 0 then return; end if;
  update public.demo_accounts set wallet_piasters = wallet_piasters + p_amount where id = v;
  perform public.demo_move(v, 'wallet', p_amount, p_kind, p_ref, p_day);
end $$;

-- ---------- القراءة من الصفحة ----------

-- حالة الحساب التجريبي لصاحب الجلسة: البنك، رصيد الموقع، المعلّق، الحركات
create or replace function public.demo_state()
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  s public.demo_settings;
  a public.demo_accounts;
  v_pending int := 0; v_avail int := 0; v_done int := 0;
  v_moves jsonb;
begin
  if auth.uid() is null then raise exception 'sign_in' using errcode = '28000'; end if;
  select * into s from public.demo_settings where id = 1;
  select * into a from public.demo_accounts where user_id = auth.uid() and kind = 'user';
  if a.id is null then
    return jsonb_build_object('account', false, 'demo_on', s.demo_on);
  end if;
  select coalesce(max(pending_piasters), 0), coalesce(max(available_piasters), 0), coalesce(max(completed_books), 0)
    into v_pending, v_avail, v_done
    from public.paid_reading_balance() where reader_id = auth.uid();
  select coalesce(jsonb_agg(jsonb_build_object(
           'side', m.side, 'amount', m.amount_piasters, 'kind', m.kind,
           'day', m.sim_day, 'at', m.created_at, 'note', m.note, 'is_demo', m.is_demo)
         order by m.id desc), '[]'::jsonb)
    into v_moves
    from (select * from public.demo_moves where account_id = a.id order by id desc limit 40) m;
  return jsonb_build_object(
    'account', true,
    'demo_on', s.demo_on,
    'is_demo', true,
    'role', a.role,
    'bank_piasters', a.bank_piasters,
    'wallet_piasters', a.wallet_piasters,
    'earned_available_piasters', v_avail,
    'pending_piasters', v_pending,
    'completed_books', v_done,
    'withdraw_floor_piasters', (select withdraw_floor_piasters from public.paid_reading_settings where id = 1),
    'moves', v_moves
  );
end $$;

-- تحويل من البنك التجريبي إلى رصيد الموقع
create or replace function public.demo_deposit(p_piasters int)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare s public.demo_settings; a public.demo_accounts;
begin
  if auth.uid() is null then raise exception 'sign_in' using errcode = '28000'; end if;
  select * into s from public.demo_settings where id = 1;
  if not s.demo_on then raise exception 'demo_off' using errcode = '22023'; end if;
  select * into a from public.demo_accounts where user_id = auth.uid() and kind = 'user' for update;
  if a.id is null then raise exception 'no_demo_account' using errcode = '22023'; end if;
  if p_piasters is null or p_piasters <= 0 then raise exception 'bad_amount' using errcode = '22023'; end if;
  if p_piasters > a.bank_piasters then raise exception 'insufficient_bank' using errcode = '22023'; end if;
  update public.demo_accounts
     set bank_piasters = bank_piasters - p_piasters,
         wallet_piasters = wallet_piasters + p_piasters
   where id = a.id;
  perform public.demo_move(a.id, 'bank',   -p_piasters, 'topup');
  perform public.demo_move(a.id, 'wallet',  p_piasters, 'topup');
  return public.demo_state();
end $$;

-- سحب من رصيد الموقع إلى البنك التجريبي (الحد الأدنى ١٠٠ ج.م)
create or replace function public.demo_withdraw(p_piasters int)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  s public.demo_settings; a public.demo_accounts;
  v_floor int;
begin
  if auth.uid() is null then raise exception 'sign_in' using errcode = '28000'; end if;
  select * into s from public.demo_settings where id = 1;
  if not s.demo_on then raise exception 'demo_off' using errcode = '22023'; end if;
  select * into a from public.demo_accounts where user_id = auth.uid() and kind = 'user' for update;
  if a.id is null then raise exception 'no_demo_account' using errcode = '22023'; end if;
  if p_piasters is null or p_piasters <= 0 then raise exception 'bad_amount' using errcode = '22023'; end if;
  select withdraw_floor_piasters into v_floor from public.paid_reading_settings where id = 1;

  if p_piasters < v_floor then
    insert into public.demo_withdrawals (account_id, user_id, amount_piasters, status)
    values (a.id, a.user_id, p_piasters, 'blocked_floor');
    return jsonb_build_object('ok', false, 'reason', 'below_floor', 'floor_piasters', v_floor,
                              'wallet_piasters', a.wallet_piasters);
  end if;
  if p_piasters > a.wallet_piasters then
    insert into public.demo_withdrawals (account_id, user_id, amount_piasters, status)
    values (a.id, a.user_id, p_piasters, 'blocked_funds');
    return jsonb_build_object('ok', false, 'reason', 'insufficient_funds',
                              'wallet_piasters', a.wallet_piasters, 'floor_piasters', v_floor);
  end if;

  update public.demo_accounts
     set wallet_piasters = wallet_piasters - p_piasters,
         bank_piasters   = bank_piasters + p_piasters
   where id = a.id;
  insert into public.demo_withdrawals (account_id, user_id, amount_piasters, status)
  values (a.id, a.user_id, p_piasters, 'paid');
  perform public.demo_move(a.id, 'wallet', -p_piasters, 'withdraw');
  perform public.demo_move(a.id, 'bank',    p_piasters, 'withdraw');
  return public.demo_state() || jsonb_build_object('ok', true);
end $$;

-- حساب الموقع: للإدارة فقط
create or replace function public.demo_site_account()
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare a public.demo_accounts; v jsonb;
begin
  if not public.is_staff_admin() then raise exception 'not_admin' using errcode = '42501'; end if;
  select * into a from public.demo_accounts where kind = 'site';
  select coalesce(jsonb_agg(jsonb_build_object('amount', m.amount_piasters, 'kind', m.kind, 'day', m.sim_day, 'at', m.created_at)
           order by m.id desc), '[]'::jsonb)
    into v from (select * from public.demo_moves where account_id = a.id order by id desc limit 60) m;
  return jsonb_build_object(
    'is_demo', true,
    'wallet_piasters', a.wallet_piasters,
    'moves', v,
    'by_kind', (select coalesce(jsonb_object_agg(k, t), '{}'::jsonb) from (
        select kind as k, sum(amount_piasters) as t from public.demo_moves
         where account_id = a.id group by kind) x)
  );
end $$;

-- المفتاح: تشغيل/إيقاف التجربة كلها بدون مسح التاريخ
create or replace function public.demo_set_on(p_on boolean)
returns jsonb language plpgsql security definer set search_path = ''
as $$
begin
  if not public.is_staff_admin() then raise exception 'not_admin' using errcode = '42501'; end if;
  update public.demo_settings set demo_on = coalesce(p_on, false), updated_at = now() where id = 1;
  return jsonb_build_object('demo_on', coalesce(p_on, false));
end $$;

grant execute on function public.demo_state() to authenticated;
grant execute on function public.demo_deposit(int) to authenticated;
grant execute on function public.demo_withdraw(int) to authenticated;
grant execute on function public.demo_site_account() to authenticated;
grant execute on function public.demo_set_on(boolean) to authenticated;
