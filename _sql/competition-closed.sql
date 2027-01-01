-- إغلاق استقبال أعمال المسابقة على مستوى الداتابيز، مش الصفحة بس.
-- الفتح لاحقًا: update public.competition_settings set uploads_open = true where id = 1;

-- دالة آمنة للقراءة (الجدول نفسه مش مقروء من الويب بعد إخفاء الجوائز).
create or replace function public.competition_uploads_open()
returns boolean
language sql
stable
security definer
set search_path to ''
as $$
  select coalesce((select s.uploads_open from public.competition_settings s where s.id = 1), false);
$$;

revoke all on function public.competition_uploads_open() from public;
grant execute on function public.competition_uploads_open() to anon, authenticated;

-- ١) تسجيل المشاركة في الجدول: مرفوض طول ما الاستقبال مقفول.
drop policy if exists entries_insert_own on public.competition_entries;
create policy entries_insert_own on public.competition_entries
  for insert to authenticated
  with check (user_id = auth.uid() and public.competition_uploads_open());

-- ٢) رفع الملفات: مرفوض كذلك، فالملف ما بيوصلش للمخزن أصلًا.
drop policy if exists comp_upload_own on storage.objects;
create policy comp_upload_own on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'competition'
    and (storage.foldername(name))[1] = (auth.uid())::text
    and public.competition_uploads_open()
  );
