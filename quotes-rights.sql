-- ============================================================
-- الاقتباسات: اقتباس من عمل ما ليناش حق الاقتباس منه ما يظهرش
-- A quote from a work we may not quote stays in the table but is
-- hidden from the page and from the public view. Nothing is deleted.
-- Additive and idempotent: safe to run twice.
-- Run in the Supabase SQL editor as postgres.
-- ============================================================

alter table public.quotes
  add column if not exists hidden boolean not null default false;

comment on column public.quotes.hidden is
  'الاقتباس مش بيتعرض على الموقع؛ الصف بيفضل موجود ويرجع بأول ما نرجّعه false';

-- الـview العام يحترم العلم، فالصف المخفي ما يوصلش للـAPI كمان
create or replace view public.quotes_public
with (security_invoker = true) as
select q.id,
       q.text,
       q.reference,
       q.sort_order,
       q.featured,
       q.novel_id,
       n.slug  as novel_slug,
       n.title as novel_title,
       coalesce(nullif(btrim(n.title), ''), q.source_title) as source_label,
       q.created_at
  from public.quotes q
  left join public.novels n on n.id = q.novel_id
 where q.hidden = false;

grant select on public.quotes_public to anon, authenticated;
