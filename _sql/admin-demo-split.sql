-- لوحة النشاط: فصل الديمو عن الحقيقي في كل رقم
-- الحسابات الديمو معروفة من جدول demo_accounts (user_id). أي صف مالكه مش في الجدول ده = حقيقي.
create or replace function public.admin_demo_split()
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
as $$
declare r jsonb;
begin
  if not (public.is_staff_admin() or public.is_admin()) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  select jsonb_build_object(
    'accounts', jsonb_build_object(
      'all', (select count(*) from profiles),
      'demo', (select count(*) from profiles p join demo_accounts d on d.user_id = p.id)),
    'reviews', jsonb_build_object(
      'all', (select count(*) from reviews),
      'demo', (select count(*) from reviews v join demo_accounts d on d.user_id = v.user_id)),
    'quotes', jsonb_build_object(
      'all', (select count(*) from quotes where not hidden),
      'demo', (select count(*) from quote_votes q join demo_accounts d on d.user_id = q.user_id)),
    'works', jsonb_build_object(
      'all', (select count(*) from works),
      'demo', (select count(*) from works w join demo_accounts d on d.user_id = w.owner_id)),
    'chapters', jsonb_build_object(
      'all', (select count(*) from chapters),
      'demo', (select count(*) from chapters c join works w on w.id = c.work_id
                 join demo_accounts d on d.user_id = w.owner_id)),
    'competition', jsonb_build_object(
      'all', (select count(*) from competition_entries),
      'demo', (select count(*) from competition_entries where coalesce(is_demo, false))),
    'reading', jsonb_build_object(
      'all', (select count(*) from paid_reading_books),
      'demo', (select count(*) from paid_reading_books where coalesce(is_demo, false))),
    'reader_notes', jsonb_build_object(
      'all', (select count(*) from reader_notes),
      'demo', 0),
    'novels', jsonb_build_object(
      'all', (select count(*) from novels),
      'demo', 0)
  ) into r;
  return r;
end $$;

revoke all on function public.admin_demo_split() from public, anon;
grant execute on function public.admin_demo_split() to authenticated;
