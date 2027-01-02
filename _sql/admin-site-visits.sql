-- كارت الزوار: أرقام Umami محفوظة في الداتابيز، والقراءة والكتابة للإدارة بس
create table if not exists public.site_visits (
  id integer primary key default 1,
  visitors_24h integer not null default 0,
  visits_24h   integer not null default 0,
  views_24h    integer not null default 0,
  visitors_7d  integer not null default 0,
  visits_7d    integer not null default 0,
  views_7d     integer not null default 0,
  updated_at   timestamptz not null default now(),
  constraint site_visits_one_row check (id = 1)
);

alter table public.site_visits enable row level security;
revoke all on public.site_visits from anon, authenticated;

create or replace function public.admin_site_visits()
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
as $$
begin
  if not (public.is_staff_admin() or public.is_admin()) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  return coalesce(
    (select to_jsonb(s) from public.site_visits s where s.id = 1),
    jsonb_build_object('visitors_24h', 0, 'visits_24h', 0, 'views_24h', 0,
                       'visitors_7d', 0, 'visits_7d', 0, 'views_7d', 0, 'updated_at', null));
end $$;

create or replace function public.admin_set_site_visits(
  p_visitors_24h integer, p_visits_24h integer, p_views_24h integer,
  p_visitors_7d integer, p_visits_7d integer, p_views_7d integer)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $$
begin
  if not (public.is_staff_admin() or public.is_admin()) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  insert into public.site_visits (id, visitors_24h, visits_24h, views_24h, visitors_7d, visits_7d, views_7d, updated_at)
  values (1, p_visitors_24h, p_visits_24h, p_views_24h, p_visitors_7d, p_visits_7d, p_views_7d, now())
  on conflict (id) do update set
    visitors_24h = excluded.visitors_24h, visits_24h = excluded.visits_24h, views_24h = excluded.views_24h,
    visitors_7d = excluded.visitors_7d, visits_7d = excluded.visits_7d, views_7d = excluded.views_7d,
    updated_at = now();
  return public.admin_site_visits();
end $$;

revoke all on function public.admin_site_visits() from public, anon;
revoke all on function public.admin_set_site_visits(integer, integer, integer, integer, integer, integer) from public, anon;
grant execute on function public.admin_site_visits() to authenticated;
grant execute on function public.admin_set_site_visits(integer, integer, integer, integer, integer, integer) to authenticated;
