-- قراءة بس: صلاحية الكتابة بقت على مستوى الصف في site_access، مش على مستوى الواجهة
alter table public.site_access add column if not exists can_write boolean not null default true;

create or replace function public.can_write()
returns boolean
language sql
stable
security definer
set search_path to ''
as $$
  select exists (select 1 from public.site_access a where a.user_id = auth.uid() and a.can_write);
$$;

revoke all on function public.can_write() from public;
grant execute on function public.can_write() to anon, authenticated;

-- كل سياسة كتابة (إضافة/تعديل/حذف) بقت بتشترط can_write() فوق is_owner()
do $$
declare p record; q text; w text;
begin
  for p in
    select schemaname, tablename, policyname, cmd, qual, with_check
      from pg_policies
     where schemaname = 'public' and cmd in ('INSERT','UPDATE','DELETE','ALL')
  loop
    q := case when p.qual is null then null else replace(replace(p.qual, 'public.is_owner()', 'public.is_owner()'), 'is_owner()', '(is_owner() and public.can_write())') end;
    w := case when p.with_check is null then null else replace(replace(p.with_check, 'public.is_owner()', 'public.is_owner()'), 'is_owner()', '(is_owner() and public.can_write())') end;
    execute format('drop policy %I on public.%I', p.policyname, p.tablename);
    if p.cmd = 'INSERT' then
      execute format('create policy %I on public.%I for insert to authenticated with check %s', p.policyname, p.tablename, w);
    elsif p.cmd = 'UPDATE' then
      execute format('create policy %I on public.%I for update to authenticated using %s with check %s', p.policyname, p.tablename, coalesce(q,'true'), coalesce(w,'true'));
    elsif p.cmd = 'DELETE' then
      execute format('create policy %I on public.%I for delete to authenticated using %s', p.policyname, p.tablename, q);
    else
      execute format('create policy %I on public.%I for all to authenticated using %s with check %s', p.policyname, p.tablename, coalesce(q,'true'), coalesce(w,'true'));
    end if;
  end loop;
end $$;
