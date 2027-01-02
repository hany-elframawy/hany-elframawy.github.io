-- حماية الرقم القومي في المسابقة
-- ١) حساب ديمو كان شايل دور admin في جدول staff (demo-admin@demo.egyptos.press)،
--    وده كان بيدّيه وصول كامل للوحة الإدارة وللرقم القومي. القاعدة بقت ترفض أي حساب ديمو
--    من الأدوار الإدارية، والصف نفسه سايبه زي ما هو للعرض التجريبي.
-- ٢) منع قراءة national_id/email/phone من المتصفح لأي حساب مسجّل (RLS بتمنع الصفوف،
--    وده بيمنع الأعمدة كمان لو حصل خطأ في السياسة بعدين).

create or replace function public.has_role(p_role text)
returns boolean
language sql
stable
security definer
set search_path to ''
as $$
  select exists (
    select 1
      from public.staff s
      join auth.users u on u.id = s.user_id
     where s.user_id = auth.uid()
       and s.active
       and p_role = any (s.roles)
       and coalesce(u.email, '') not like '%@demo.egyptos.press'
  );
$$;

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path to 'public'
as $$
  select exists (
    select 1
      from public.admin_config c
      join auth.users u on u.id = c.uid
     where c.uid is not null
       and c.uid = auth.uid()
       and coalesce(u.email, '') not like '%@demo.egyptos.press'
  );
$$;

revoke select (national_id, email, phone) on public.competition_entries from authenticated;

-- منع قراءة national_id/email/phone من المتصفح لأي حساب مسجّل:
-- الصلاحية على مستوى الجدول بتغطي كل الأعمدة، فلازم تتشال وتتوزّع عمود عمود.
revoke select on public.competition_entries from authenticated;
grant select (id, user_id, author_name, work_title, word_count, category,
              summary_path, work_path, status, created_at, country, is_demo)
  on public.competition_entries to authenticated;
