-- حذف ملفات «إقرأ»: كان المخزن بلا سياسة حذف أصلًا، فأي ملف يرفعه زائر يفضل في المخزن للأبد.
-- تُنفَّذ مرة واحدة. الحذف للإدارة وحدها؛ الزائر لا يحذف شيئًا.
create policy reading_admin_delete on storage.objects
  for delete to authenticated
  using (bucket_id = 'reading' and public.is_staff_admin());
