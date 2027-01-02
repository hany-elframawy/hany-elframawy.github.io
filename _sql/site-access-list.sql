-- قائمة المسموح لهم بالدخول على الموقع المقفول (بدل ما تكون أرقام جوه الدالة)
create table if not exists public.site_access (
  user_id uuid primary key,
  note text,
  created_at timestamptz not null default now()
);
alter table public.site_access enable row level security;
revoke all on public.site_access from anon, authenticated;

insert into public.site_access(user_id, note) values
  ('f07180dd-d2c7-4c81-bfe5-e200eef065e4', 'hany.r.elframawy@gmail.com'),
  ('e7a00486-41be-4b72-8fef-1792cc972380', 'writer@egyptos.press')
on conflict (user_id) do nothing;

create or replace function public.is_owner()
returns boolean
language sql
stable
security definer
set search_path to ''
as $$
  select exists (select 1 from public.site_access a where a.user_id = auth.uid());
$$;

revoke all on function public.is_owner() from public;
grant execute on function public.is_owner() to anon, authenticated;

-- دور writer بقى مسموح في جدول staff (الكتابة كانت علم على profiles بس)
alter table public.staff drop constraint if exists staff_roles_check;
alter table public.staff add constraint staff_roles_check
  check (roles <@ array['admin','editor','proofreader','reader','designer','writer']::text[]);
