-- قسم المحاسبة في التحكم الخلفي. كل نسبة في جدول، ولا رقم في الكود.

create table if not exists public.accounting_rates (
  key         text primary key,
  label       text not null,
  value       numeric(12,4) not null,
  unit        text,
  updated_at  timestamptz not null default now()
);

insert into public.accounting_rates (key,label,value,unit) values
  ('proof_client_per_word','تدقيق لغوي — سعر الكلمة للعميل',0.10,'جنيه/كلمة'),
  ('proof_payout_per_word','تدقيق لغوي — نصيب المدقق للكلمة',0.06,'جنيه/كلمة'),
  ('editorial_client_per_1000','تقرير تحريري — لكل ١٠٠٠ كلمة للعميل',175.44,'جنيه/١٠٠٠ كلمة'),
  ('editorial_payout_per_1000','تقرير تحريري — نصيب القارئ لكل ١٠٠٠ كلمة',120.00,'جنيه/١٠٠٠ كلمة'),
  ('cover_client','تصميم غلاف — للعميل',1500.00,'جنيه/غلاف'),
  ('cover_payout','تصميم غلاف — نصيب المصمم',1000.00,'جنيه/غلاف'),
  ('cover_rev_client','جولة تعديل غلاف — للعميل',300.00,'جنيه/جولة'),
  ('cover_rev_payout','جولة تعديل غلاف — نصيب المصمم',200.00,'جنيه/جولة'),
  ('tax_inside_pct','نسبة المستقطع لمن يقيم في مصر',0,'%'),
  ('tax_outside_pct','نسبة المستقطع لمن يقيم خارج مصر',0,'%'),
  ('profit_tax_pct','ضريبة على الربح',0,'%')
on conflict (key) do nothing;

create table if not exists public.accounting_income (
  id uuid primary key default gen_random_uuid(),
  entry_date date not null default current_date,
  source text not null,
  description text,
  amount_piasters int not null check (amount_piasters >= 0),
  created_at timestamptz not null default now()
);

create table if not exists public.accounting_expense (
  id uuid primary key default gen_random_uuid(),
  entry_date date not null default current_date,
  category text not null,
  description text,
  amount_piasters int not null check (amount_piasters >= 0),
  created_at timestamptz not null default now()
);

alter table public.accounting_rates  enable row level security;
alter table public.accounting_income enable row level security;
alter table public.accounting_expense enable row level security;
revoke all on public.accounting_rates, public.accounting_income, public.accounting_expense from anon, authenticated;

create or replace function public.acc_rates()
returns setof public.accounting_rates language sql stable security definer set search_path='' as $$
  select * from public.accounting_rates where public.is_staff_admin() order by key;
$$;
create or replace function public.acc_set_rate(p_key text, p_value numeric)
returns void language plpgsql security definer set search_path='' as $$
begin
  if not public.is_staff_admin() then raise exception 'forbidden' using errcode='42501'; end if;
  update public.accounting_rates set value = p_value, updated_at = now() where key = p_key;
end $$;

create or replace function public.acc_add_income(p_source text, p_description text, p_amount_piasters int, p_date date default null)
returns uuid language plpgsql security definer set search_path='' as $$
declare v uuid;
begin
  if not public.is_staff_admin() then raise exception 'forbidden' using errcode='42501'; end if;
  insert into public.accounting_income (entry_date, source, description, amount_piasters)
  values (coalesce(p_date, current_date), p_source, p_description, p_amount_piasters) returning id into v;
  return v;
end $$;

create or replace function public.acc_add_expense(p_category text, p_description text, p_amount_piasters int, p_date date default null)
returns uuid language plpgsql security definer set search_path='' as $$
declare v uuid;
begin
  if not public.is_staff_admin() then raise exception 'forbidden' using errcode='42501'; end if;
  insert into public.accounting_expense (entry_date, category, description, amount_piasters)
  values (coalesce(p_date, current_date), p_category, p_description, p_amount_piasters) returning id into v;
  return v;
end $$;

-- الملخص: دخل، مصروف، استحقاقات (من سجل الشغل الحقيقي + قراءة بمقابل)، الوعاء الضريبي، المستقطع، الربح.
drop function if exists public.acc_summary();
create or replace function public.acc_summary()
returns jsonb language sql stable security definer set search_path='' as $$
  with r as (select key, value from public.accounting_rates),
  inc as (select coalesce(sum(amount_piasters),0) v from public.accounting_income),
  exp as (select coalesce(sum(amount_piasters),0) v from public.accounting_expense),
  jobs as (
    select l.*, coalesce(p.country,'') as country
    from public.ledger_entries l
    left join public.profiles p on p.id = l.user_id
    where l.state <> 'void'
  ),
  ent as (
    select
      coalesce(sum(case when kind ilike '%proof%' or kind ilike '%edit%' then amount else 0 end),0) as proof,
      coalesce(sum(case when kind ilike '%cover%' or kind ilike '%design%' then amount else 0 end),0) as design,
      coalesce(sum(case when kind ilike '%proof%' or kind ilike '%edit%' or kind ilike '%cover%' or kind ilike '%design%' then 0 else amount end),0) as editorial,
      coalesce(sum(case when country ilike '%مصر%' or country ilike 'eg%' then amount else 0 end),0) as inside_amt,
      coalesce(sum(case when country ilike '%مصر%' or country ilike 'eg%' then 0 else amount end),0) as outside_amt
    from jobs
  ),
  paid as (select public.paid_reading_accounting() as j)
  select jsonb_build_object(
    'income_piasters', (select v from inc),
    'expense_piasters', (select v from exp),
    'entitlements', jsonb_build_object(
      'proof_piasters', (select proof from ent),
      'editorial_piasters', (select editorial from ent),
      'design_piasters', (select design from ent),
      'paid_reading_site_piasters', (select (j->'totals'->>'site_piasters')::int from paid),
      'total_piasters', (select proof+design+editorial from ent) + (select (j->'totals'->>'site_piasters')::int from paid)
    ),
    'paid_reading', (select j from paid),
    'tax_base_piasters', (select v from inc) - ((select proof+design+editorial from ent) + (select (j->'totals'->>'site_piasters')::int from paid)),
    'withholding', jsonb_build_object(
      'inside_piasters', round((select inside_amt from ent) * (select value from r where key='tax_inside_pct')/100.0),
      'outside_piasters', round((select outside_amt from ent) * (select value from r where key='tax_outside_pct')/100.0)
    ),
    'profit_piasters', (select v from inc) - (select v from exp) - ((select proof+design+editorial from ent) + (select (j->'totals'->>'site_piasters')::int from paid))
  );
$$;
revoke all on function public.acc_summary() from public;
grant execute on function public.acc_summary() to authenticated;
revoke all on function public.acc_rates() from public;
grant execute on function public.acc_rates() to authenticated;
revoke all on function public.acc_set_rate(text,numeric) from public;
grant execute on function public.acc_set_rate(text,numeric) to authenticated;
revoke all on function public.acc_add_income(text,text,int,date) from public;
grant execute on function public.acc_add_income(text,text,int,date) to authenticated;
revoke all on function public.acc_add_expense(text,text,int,date) from public;
grant execute on function public.acc_add_expense(text,text,int,date) to authenticated;
