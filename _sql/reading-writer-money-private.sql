-- فلوس صاحب الكتاب مش من حق القارئ.
-- الأعمدة المالية في جدول الكتب تخرج من الـ REST، ولوحة صاحب الكتاب بتقرأ أرقامها من دالة محمية.
-- جدول الإعدادات (السعر والنسبة) مايتقريش من الويب خالص؛ الدوال المحمية هي اللي بتستخدمه.

revoke select on public.paid_reading_books from authenticated;
grant select (id, title, pages, readers_wanted, days, starts_at, ends_at, status, created_at)
  on public.paid_reading_books to authenticated;

revoke select on public.paid_reading_settings from anon, authenticated;

-- تقسيم النصّ لصفحات بشكل أوضح: كل صفحة تبدأ عند كل ٢٦٠ كلمة، والفقرات تفضل كاملة.
create or replace function public.pr_paginate(p_book uuid, p_text text)
returns integer
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_pages int;
begin
  delete from public.paid_reading_book_pages where book_id = p_book;

  with paras as (
    select row_number() over () as i,
           btrim(x) as body,
           coalesce(array_length(regexp_split_to_array(btrim(x), '\s+'), 1), 0) as w
      from regexp_split_to_table(btrim(coalesce(p_text, '')), E'\n[ \t\r]*\n+') as x
     where btrim(x) <> ''
  ), marked as (
    select i, body,
           1 + ((sum(w) over (order by i rows between unbounded preceding and current row) - w) / 260)::int as pg
      from paras
  ), grouped as (
    select pg, string_agg(body, E'\n\n' order by i) as body
      from marked group by pg
  ), numbered as (
    select row_number() over (order by pg) as page_no, body from grouped
  )
  insert into public.paid_reading_book_pages (book_id, page_no, body)
  select p_book, page_no, body from numbered;

  update public.paid_reading_books
     set pages = greatest(1, (select count(*) from public.paid_reading_book_pages where book_id = p_book))
   where id = p_book;
  select count(*) into v_pages from public.paid_reading_book_pages where book_id = p_book;
  return v_pages;
end $$;

revoke all on function public.pr_paginate(uuid, text) from public, anon, authenticated;
