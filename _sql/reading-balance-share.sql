-- نصيب القارئ يتبع نسبة الموقع من جدول الإعدادات، مش رقم ثابت في الدالة
create or replace function public.paid_reading_balance()
returns table(reader_id uuid, available_piasters integer, pending_piasters integer, completed_books integer)
language sql stable security definer set search_path to ''
as $$
  with s as (select rate_piasters, site_share_pct from public.paid_reading_settings where id = 1),
  mine as (
    select p.book_id, p.reader_id, p.pages_read,
           (e.book_id is not null) as done
    from public.paid_reading_participants p
    left join public.paid_reading_evaluations e on e.book_id = p.book_id and e.reader_id = p.reader_id
    where p.reader_id = auth.uid() or public.is_staff_admin()
  )
  select reader_id,
         coalesce(sum(case when done then round(pages_read * (select rate_piasters from s) * (100 - (select site_share_pct from s)) / 100.0) else 0 end), 0)::int as available_piasters,
         coalesce(sum(case when done then 0 else round(pages_read * (select rate_piasters from s) * (100 - (select site_share_pct from s)) / 100.0) end), 0)::int as pending_piasters,
         count(*) filter (where done)::int as completed_books
  from mine group by reader_id;
$$;

grant execute on function public.paid_reading_balance() to authenticated;
