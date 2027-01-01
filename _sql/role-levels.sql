-- المستوى مش محفوظ في أي عمود: بيتحسب من النتيجة في لحظة القراءة.
-- level = 1 + floor(score / 100) — من غير سقف، وبيزيد وينقص مع النتيجة.
create or replace function public.role_level(p_score numeric)
returns integer language sql immutable parallel safe
as $$ select 1 + floor(greatest(0, coalesce(p_score, 0)) / 100)::int $$;

grant execute on function public.role_level(numeric) to anon, authenticated;

-- الدوال اللي بتعرض النقاط بقت ترجّع المستوى جنبها.
drop function if exists public.role_cards(uuid[]);
create function public.role_cards(p_users uuid[])
returns table(user_id uuid, segs jsonb, score numeric, level integer)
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
         a.score,
         public.role_level(a.score)
    from agg a;
$$;
grant execute on function public.role_cards(uuid[]) to anon, authenticated;

create or replace function public.role_of(p_user uuid, p_role text)
returns jsonb language sql stable security definer set search_path to ''
as $$
  select jsonb_build_object('score', rr.score, 'level', public.role_level(rr.score))
    from public.role_ratings rr
   where rr.user_id = p_user and rr.role = p_role
$$;
grant execute on function public.role_of(uuid, text) to anon, authenticated;

drop view if exists public.reviews_public;
create view public.reviews_public as
select r.id, r.novel_id, n.slug as novel_slug, n.title as novel_title, n.author as novel_author,
       r.rating, r.body, r.reader_name, r.created_at,
       r.user_id,
       rr.score as reader_score,
       public.role_level(rr.score) as reader_level
  from public.reviews r
  join public.novels n on n.id = r.novel_id
  left join public.role_ratings rr on rr.user_id = r.user_id and rr.role = 'reader'
 where r.status = 'published';

grant select on public.reviews_public to anon, authenticated;
