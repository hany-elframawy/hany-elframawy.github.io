-- أول خمس صفحات في الكتاب مش محسوبة: عمود في الإعدادات، ومستخدم في كل حساب
alter table public.paid_reading_settings
  add column if not exists free_pages integer not null default 5;

update public.paid_reading_settings set free_pages = 5 where id = 1 and (free_pages is null);

create or replace function public.paid_reading_counted_pages(p_pages integer)
returns integer language sql stable security definer set search_path to ''
as $$
  select greatest(coalesce(p_pages, 0) - (select free_pages from public.paid_reading_settings where id = 1), 0);
$$;

-- جدول حساب صاحب الكتاب
create or replace function public.paid_reading_quote(p_pages integer, p_readers integer, p_budget_piasters integer)
returns jsonb language plpgsql stable security definer set search_path to ''
as $$
declare
  s public.paid_reading_settings;
  v_cap int;
  v_each int;
  v_pages_counted int;
  v_page_money int;
  v_fees_max int;
  v_page_money_capped int;
  v_fees int;
  v_spent int;
  v_site int;
  v_readers_money int;
begin
  select * into s from public.paid_reading_settings where id = 1;
  if p_pages is null or p_pages < 1 or p_readers is null or p_readers < 1 then
    raise exception 'bad_input' using errcode = '22023';
  end if;
  v_cap := greatest(coalesce(p_budget_piasters, 0), 0);
  v_each := public.paid_reading_counted_pages(p_pages);
  v_pages_counted := v_each * p_readers;
  v_page_money := v_pages_counted * s.rate_piasters;
  v_fees_max := p_readers * s.completion_fee_piasters;

  v_page_money_capped := least(v_page_money, v_cap);
  v_fees := least(v_fees_max, greatest(v_cap - v_page_money_capped, 0));
  v_spent := v_page_money_capped + v_fees;

  v_site := round(v_page_money_capped * s.site_share_pct / 100.0) + v_fees;
  v_readers_money := v_page_money_capped - round(v_page_money_capped * s.site_share_pct / 100.0);

  return jsonb_build_object(
    'rate_piasters', s.rate_piasters,
    'site_share_pct', s.site_share_pct,
    'min_days', s.min_days,
    'min_days_for_pages', public.paid_reading_min_days(p_pages),
    'open', s.open,
    'free_pages', s.free_pages,
    'pages_each', v_each,
    'pages_counted', v_pages_counted,
    'page_money_piasters', v_page_money_capped,
    'fees_piasters', v_fees,
    'max_cost_piasters', v_page_money + v_fees_max,
    'spent_piasters', v_spent,
    'site_piasters', v_site,
    'readers_piasters', v_readers_money,
    'per_reader_piasters', round(v_readers_money::numeric / p_readers, 2),
    'unspent_piasters', v_cap - v_spent,
    'max_pages_per_reader', v_each
  );
end $$;

-- رصيد القارئ
create or replace function public.paid_reading_balance()
returns table(reader_id uuid, available_piasters integer, pending_piasters integer, completed_books integer)
language sql stable security definer set search_path to ''
as $$
  with s as (select rate_piasters, site_share_pct from public.paid_reading_settings where id = 1),
  mine as (
    select p.book_id, p.reader_id, public.paid_reading_counted_pages(p.pages_read) as counted,
           (e.book_id is not null) as done
    from public.paid_reading_participants p
    left join public.paid_reading_evaluations e on e.book_id = p.book_id and e.reader_id = p.reader_id
    where p.reader_id = auth.uid() or public.is_staff_admin()
  )
  select reader_id,
         coalesce(sum(case when done then round(counted * (select rate_piasters from s) * (100 - (select site_share_pct from s)) / 100.0) else 0 end), 0)::int as available_piasters,
         coalesce(sum(case when done then 0 else round(counted * (select rate_piasters from s) * (100 - (select site_share_pct from s)) / 100.0) end), 0)::int as pending_piasters,
         count(*) filter (where done)::int as completed_books
  from mine group by reader_id;
$$;

-- التسوية
create or replace function public.paid_reading_settle(p_book uuid)
returns jsonb language plpgsql security definer set search_path to ''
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

  select coalesce(sum(public.paid_reading_counted_pages(pages_read)), 0) into v_pages
    from public.paid_reading_participants where book_id = p_book;
  v_spent := least(v_pages * s.rate_piasters, b.budget_piasters);
  v_site  := round(v_spent * s.site_share_pct / 100.0);
  v_readers := v_spent - v_site;
  v_left := v_readers;

  select count(*) into v_count from public.paid_reading_participants
    where book_id = p_book and public.paid_reading_counted_pages(pages_read) > 0;
  for r in select * from public.paid_reading_participants
           where book_id = p_book and public.paid_reading_counted_pages(pages_read) > 0
           order by public.paid_reading_counted_pages(pages_read) desc, joined_at
  loop
    v_count := v_count - 1;
    if v_count = 0 then
      v_share := v_left;
    else
      v_share := round(v_readers * public.paid_reading_counted_pages(r.pages_read)::numeric / v_pages);
      v_share := least(v_share, v_left);
    end if;
    update public.paid_reading_participants set payout_piasters = v_share where id = r.id;
    v_left := v_left - v_share;
  end loop;

  update public.paid_reading_participants set payout_piasters = 0
    where book_id = p_book and public.paid_reading_counted_pages(pages_read) = 0 and payout_piasters is null;

  insert into public.paid_reading_settlements (book_id, pages_paid, spent_piasters, site_piasters, readers_piasters, unspent_piasters)
  values (p_book, v_pages, v_spent, v_site, v_readers, b.budget_piasters - v_spent)
  on conflict (book_id) do update set pages_paid = excluded.pages_paid, spent_piasters = excluded.spent_piasters,
    site_piasters = excluded.site_piasters, readers_piasters = excluded.readers_piasters,
    unspent_piasters = excluded.unspent_piasters, settled_at = now();

  update public.paid_reading_books set status = 'settled', settled_at = now() where id = p_book;

  return jsonb_build_object('pages', v_pages, 'spent_piasters', v_spent, 'site_piasters', v_site,
                            'readers_piasters', v_readers, 'unspent_piasters', b.budget_piasters - v_spent);
end $$;

-- محاسبة «اقرأ وقيم»
create or replace function public.paid_reading_accounting()
returns jsonb language sql stable security definer set search_path to ''
as $$
  with s as (select * from public.paid_reading_settings where id = 1),
  b as (
    select bk.id, bk.title, bk.status, bk.budget_piasters,
           coalesce((select sum(public.paid_reading_counted_pages(p.pages_read)) from public.paid_reading_participants p where p.book_id = bk.id),0) as pages_read,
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
        'free_pages', free_pages,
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

-- أرقام صاحب الكتاب
create or replace function public.paid_reading_owner_books()
returns table(id uuid, title text, status text, pages integer, readers_wanted integer, readers_now bigint, pages_read bigint, completed bigint, budget_piasters integer, reserved_piasters integer, pages_spent_piasters integer, fees_piasters integer, site_piasters integer, spent_piasters integer, remaining_piasters integer, ends_at timestamp with time zone, stop_unlocks_at timestamp with time zone, min_days integer)
language sql stable security definer set search_path to ''
as $$
  with s as (select rate_piasters, site_share_pct, completion_fee_piasters from public.paid_reading_settings where id = 1),
  agg as (
    select b.id,
      (select count(*) from public.paid_reading_participants p where p.book_id = b.id) as readers_now,
      (select coalesce(sum(p.pages_read),0) from public.paid_reading_participants p where p.book_id = b.id) as pages_read,
      (select coalesce(sum(public.paid_reading_counted_pages(p.pages_read)),0) from public.paid_reading_participants p where p.book_id = b.id) as pages_counted,
      (select count(*) from public.paid_reading_evaluations e where e.book_id = b.id) as completed
    from public.paid_reading_books b
  ),
  calc as (
    select b.*, a.readers_now, a.pages_read, a.pages_counted, a.completed,
      least(a.pages_counted * (select rate_piasters from s), b.budget_piasters) as pages_spent,
      least(a.completed * (select completion_fee_piasters from s),
            greatest(b.budget_piasters - least(a.pages_counted * (select rate_piasters from s), b.budget_piasters), 0)) as fees,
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

-- إعدادات قابلة للتعديل: نضيف الصفحات المجانية
create or replace function public.pr_set_settings(
  p_rate_piasters integer,
  p_site_share_pct numeric,
  p_completion_fee_piasters integer,
  p_withdraw_floor_piasters integer,
  p_min_days integer,
  p_pages_per_day integer,
  p_baseline_pages integer,
  p_base_days integer,
  p_free_pages integer
) returns void language plpgsql security definer set search_path to ''
as $$
begin
  if not public.is_staff_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  update public.paid_reading_settings set
    rate_piasters = greatest(coalesce(p_rate_piasters, rate_piasters), 0),
    site_share_pct = greatest(coalesce(p_site_share_pct, site_share_pct), 0),
    completion_fee_piasters = greatest(coalesce(p_completion_fee_piasters, completion_fee_piasters), 0),
    withdraw_floor_piasters = greatest(coalesce(p_withdraw_floor_piasters, withdraw_floor_piasters), 0),
    min_days = greatest(coalesce(p_min_days, min_days), 1),
    pages_per_day = greatest(coalesce(p_pages_per_day, pages_per_day), 1),
    baseline_pages = greatest(coalesce(p_baseline_pages, baseline_pages), 0),
    base_days = greatest(coalesce(p_base_days, base_days), 1),
    free_pages = greatest(coalesce(p_free_pages, free_pages), 0)
  where id = 1;
end $$;

drop function if exists public.pr_set_settings(integer, numeric, integer, integer, integer, integer, integer, integer);
grant execute on function public.pr_set_settings(integer, numeric, integer, integer, integer, integer, integer, integer, integer) to authenticated;
grant execute on function public.paid_reading_counted_pages(integer) to authenticated;
