-- لوحة النشاط: قراءة واحدة ترجع كل الأرقام. لا نصوص من الكتب ولا بيانات شخصية.
create or replace function public._admin_dashboard_raw()
returns jsonb language sql stable security definer set search_path = public as $$
with
  inc as (select coalesce(sum(amount_piasters),0) v from accounting_income),
  exp as (select coalesce(sum(amount_piasters),0) v from accounting_expense),
  led as (select state, coalesce(sum(amount),0) s, count(*) n from ledger_entries group by state),
  wd  as (select status, coalesce(sum(amount_piasters),0) s, count(*) n from paid_reading_withdrawals group by status),
  prb as (select count(*) n,
                 count(*) filter (where status = 'active') active,
                 coalesce(sum(budget_piasters),0) budget,
                 coalesce(sum(pages),0) pages,
                 count(*) filter (where settled_at is not null) settled
          from paid_reading_books where coalesce(is_demo,false) = false),
  acc as (select count(*) n,
                 count(*) filter (where is_writer) writers,
                 count(*) filter (where owner_account) owners,
                 count(*) filter (where created_at >= now() - interval '7 days') d7,
                 count(*) filter (where created_at >= now() - interval '30 days') d30
          from profiles),
  rol as (select role, count(*) n from role_ratings group by role),
  cmp as (select count(*) n,
                 count(*) filter (where status = 'approved') approved,
                 count(*) filter (where status = 'pending') pending,
                 count(*) filter (where status = 'rejected') rejected
          from competition_entries where coalesce(is_demo,false) = false),
  cnt as (select
            (select count(*) from novels where not hidden) novels,
            (select count(*) from novels) novels_all,
            (select count(*) from reviews) reviews,
            (select count(*) from reviews where status = 'pending') reviews_pending,
            (select count(*) from quotes where not hidden) quotes,
            (select count(*) from works) works,
            (select count(*) from chapters) chapters,
            (select count(*) from reading_works) reading_works,
            (select count(*) from reading_works where status = 'pending') reading_pending)
select jsonb_build_object(
  'money', jsonb_build_object(
    'income', (select v from inc), 'expense', (select v from exp),
    'net', (select v from inc) - (select v from exp),
    'ledger', coalesce((select jsonb_object_agg(state, jsonb_build_object('sum', s, 'count', n)) from led), '{}'::jsonb),
    'withdrawals', coalesce((select jsonb_object_agg(status, jsonb_build_object('sum', s, 'count', n)) from wd), '{}'::jsonb)),
  'accounts', jsonb_build_object(
    'total', (select n from acc), 'writers', (select writers from acc),
    'owners', (select owners from acc), 'new7', (select d7 from acc), 'new30', (select d30 from acc),
    'roles', coalesce((select jsonb_object_agg(role, n) from rol), '{}'::jsonb)),
  'reading', jsonb_build_object(
    'books', (select n from prb), 'active', (select active from prb),
    'budget', (select budget from prb), 'pages', (select pages from prb), 'settled', (select settled from prb)),
  'competition', jsonb_build_object(
    'entries', (select n from cmp), 'approved', (select approved from cmp),
    'pending', (select pending from cmp), 'rejected', (select rejected from cmp)),
  'content', (select to_jsonb(cnt) from cnt),
  'at', now());
$$;

create or replace function public.admin_dashboard()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not (public.is_staff_admin() or public.is_admin()) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  return public._admin_dashboard_raw();
end $$;

revoke all on function public._admin_dashboard_raw() from public, anon, authenticated;
revoke all on function public.admin_dashboard() from public, anon;
grant execute on function public.admin_dashboard() to authenticated;
