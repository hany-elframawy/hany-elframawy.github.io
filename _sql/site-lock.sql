-- قفل الموقع على صاحبه: مفيش قراءة ولا كتابة لأي حد غير حساباته
-- ١) is_owner(): الحسابين المسموحين بس.
-- ٢) سحب كل صلاحيات anon على جداول وviews الموقع.
-- ٣) كل سياسة على جدول في public بقت بتشترط is_owner() فوق شرطها الأصلي.
--    (الدوال security definer شغالة زي ما هي، فلوحة الإدارة ما بتتأثرش.)

create or replace function public.is_owner()
returns boolean
language sql
stable
security definer
set search_path to ''
as $$
  select auth.uid() in (
    'f07180dd-d2c7-4c81-bfe5-e200eef065e4'::uuid,  -- hany.r.elframawy@gmail.com
    'e7a00486-41be-4b72-8fef-1792cc972380'::uuid   -- writer@egyptos.press
  );
$$;

revoke all on function public.is_owner() from public;
grant execute on function public.is_owner() to anon, authenticated;

-- anon: مفيش أي صلاحية على أي جدول أو view في public
do $$
declare t record;
begin
  for t in
    select c.relname, c.relkind
      from pg_class c join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public' and c.relkind in ('r','v','m','p')
  loop
    execute format('revoke all on public.%I from anon', t.relname);
  end loop;
end $$;

-- كل السياسات: is_owner() شرط إضافي فوق الشرط الموجود
do $$
declare p record; q text; w text;
begin
  for p in
    select schemaname, tablename, policyname, cmd, qual, with_check
      from pg_policies
     where schemaname = 'public'
  loop
    q := case when p.qual is null then null else format('(public.is_owner() and (%s))', p.qual) end;
    w := case when p.with_check is null then null else format('(public.is_owner() and (%s))', p.with_check) end;

    execute format('drop policy %I on public.%I', p.policyname, p.tablename);

    if p.cmd = 'SELECT' then
      execute format('create policy %I on public.%I for select to authenticated using %s', p.policyname, p.tablename, q);
    elsif p.cmd = 'INSERT' then
      execute format('create policy %I on public.%I for insert to authenticated with check %s', p.policyname, p.tablename, w);
    elsif p.cmd = 'UPDATE' then
      execute format('create policy %I on public.%I for update to authenticated using %s with check %s',
                     p.policyname, p.tablename, coalesce(q, 'true'), coalesce(w, 'true'));
    elsif p.cmd = 'DELETE' then
      execute format('create policy %I on public.%I for delete to authenticated using %s', p.policyname, p.tablename, q);
    else
      execute format('create policy %I on public.%I for all to authenticated using %s with check %s',
                     p.policyname, p.tablename, coalesce(q, 'true'), coalesce(w, 'true'));
    end if;
  end loop;
end $$;
