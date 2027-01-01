-- الحد الأدنى للتدقيق + إعدادات «اقرأ وقيم» القابلة للتعديل من لوحة الإدارة
insert into public.accounting_rates (key, label, value, unit)
values ('proof_min', 'تدقيق لغوي — الحد الأدنى للطلب', 100, 'جنيه/طلب')
on conflict (key) do update set label = excluded.label, unit = excluded.unit;

create or replace function public.pr_settings()
returns public.paid_reading_settings
language sql stable security definer set search_path to ''
as $$
  select * from public.paid_reading_settings where id = 1 and public.is_staff_admin();
$$;

create or replace function public.pr_set_settings(
  p_rate_piasters integer,
  p_site_share_pct numeric,
  p_completion_fee_piasters integer,
  p_withdraw_floor_piasters integer,
  p_min_days integer,
  p_pages_per_day integer,
  p_baseline_pages integer,
  p_base_days integer
) returns void
language plpgsql security definer set search_path to ''
as $$
begin
  if not public.is_staff_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  update public.paid_reading_settings set
    rate_piasters = greatest(coalesce(p_rate_piasters, rate_piasters), 0),
    site_share_pct = greatest(coalesce(p_site_share_pct, site_share_pct), 0),
    completion_fee_piasters = greatest(coalesce(p_completion_fee_piasters, completion_fee_piasters), 0),
    withdraw_floor_piasters = greatest(coalesce(p_withdraw_floor_piasters, withdraw_floor_piasters), 0),
    min_days = greatest(coalesce(p_min_days, min_days), 1),
    pages_per_day = greatest(coalesce(p_pages_per_day, pages_per_day), 1),
    baseline_pages = greatest(coalesce(p_baseline_pages, baseline_pages), 0),
    base_days = greatest(coalesce(p_base_days, base_days), 1)
  where id = 1;
end $$;

grant execute on function public.pr_settings() to authenticated;
grant execute on function public.pr_set_settings(integer, numeric, integer, integer, integer, integer, integer, integer) to authenticated;
