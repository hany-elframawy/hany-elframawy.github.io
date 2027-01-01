-- رقم الدرجة واسمها جنب الاسم في المراجعات
create or replace view public.reviews_public as
select r.id, r.novel_id, n.slug as novel_slug, n.title as novel_title, n.author as novel_author,
       r.rating, r.body, r.reader_name, r.created_at,
       r.user_id,
       rr.score  as reader_score,
       rr.degree as reader_degree
  from public.reviews r
  join public.novels n on n.id = r.novel_id
  left join public.role_ratings rr on rr.user_id = r.user_id and rr.role = 'reader'
 where r.status = 'published';

grant select on public.reviews_public to anon, authenticated;
