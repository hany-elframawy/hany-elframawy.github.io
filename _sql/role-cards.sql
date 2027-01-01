-- بطاقة الدور العامة: شرائح الحلقة النشطة + أعلى درجة، لكل الحسابات المطلوبة مرة واحدة.
alter table public.role_ratings drop constraint if exists role_ratings_role_check;
alter table public.role_ratings add constraint role_ratings_role_check
  check (role in ('reader','paid_reader','writer','competitor','proofreader','designer','screenwriter'));

drop function if exists public.role_cards(uuid[]);
create or replace function public.role_cards(p_users uuid[])
returns table(user_id uuid, segs jsonb, score numeric)
language sql stable security definer set search_path to ''
as $$
  with rr as (
    select r.user_id, r.role, r.score, coalesce(r.last_activity_at, r.updated_at) as seen
      from public.role_ratings r
     where r.user_id = any(p_users)
  ), agg as (
    select user_id,
           jsonb_agg(jsonb_build_object('role', role, 'state', case
                       when seen >= now() - interval '90 days'  then 'on'
                       when seen >= now() - interval '120 days' then 'dim'
                       else 'off' end)
                     order by array_position(array['reader','writer','competitor','proofreader','designer','screenwriter']::text[], role)) as segs,
           max(score) as score
      from rr
     group by user_id
  )
  select a.user_id,
         coalesce((select jsonb_agg(s) from jsonb_array_elements(a.segs) s where s->>'state' <> 'off'), '[]'::jsonb),
         a.score
    from agg a;
$$;

grant execute on function public.role_cards(uuid[]) to anon, authenticated;
