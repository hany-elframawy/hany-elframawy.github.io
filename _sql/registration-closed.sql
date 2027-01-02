-- التسجيل مقفول: مفيش حساب جديد على الموقع طول ما هو مقفول
update public.settings set value = 'false', updated_at = now() where key = 'registration_open';
insert into public.settings(key, value) values ('registration_open', 'false')
on conflict (key) do update set value = 'false', updated_at = now();

create or replace function public.block_new_signups()
returns trigger
language plpgsql
security definer
set search_path to ''
as $$
begin
  raise exception 'signups_closed' using errcode = '42501';
end $$;

drop trigger if exists no_new_signups on auth.users;
create trigger no_new_signups before insert on auth.users
for each row execute function public.block_new_signups();
