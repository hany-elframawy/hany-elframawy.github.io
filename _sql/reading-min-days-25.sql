-- يوم إضافي لكل ٢٥ صفحة فوق ١٤٠، والقاعدة نفسها بترفض أي مدة أقل من الحد المحسوب
update public.paid_reading_settings set pages_per_day = 25 where id = 1;

create or replace function public.paid_reading_create(p_title text, p_pages integer, p_readers integer, p_budget_piasters integer, p_days integer, p_options text[] DEFAULT '{}'::text[])
returns uuid
language plpgsql security definer set search_path to ''
as $$
declare
  s public.paid_reading_settings;
  v_id uuid;
  v_min int;
begin
  select * into s from public.paid_reading_settings where id = 1;
  if not s.open then
    raise exception 'trial_closed' using errcode = '22023';
  end if;
  if auth.uid() is null then
    raise exception 'sign_in' using errcode = '28000';
  end if;
  v_min := public.paid_reading_min_days(p_pages);
  if p_days is null or p_days < v_min then
    raise exception 'min_days' using errcode = '22023';
  end if;
  insert into public.paid_reading_books (owner_id, title, pages, readers_wanted, budget_piasters, days, options, status)
  values (auth.uid(), left(btrim(p_title), 200), p_pages, p_readers, p_budget_piasters, p_days, p_options, 'open')
  returning id into v_id;
  return v_id;
end $$;

grant execute on function public.paid_reading_create(text, integer, integer, integer, integer, text[]) to authenticated;
