-- جدول حساب صاحب الكتاب: كل سطر فيه بيتجمع لغاية الإجمالي بالقرش
create or replace function public.paid_reading_quote(p_pages integer, p_readers integer, p_budget_piasters integer)
returns jsonb
language plpgsql stable security definer set search_path to ''
as $$
declare
  s public.paid_reading_settings;
  v_cap int;
  v_pages_counted int;
  v_page_money int;
  v_fees_max int;
  v_page_money_capped int;
  v_fees int;
  v_spent int;
  v_site int;
  v_readers_money int;
begin
  select * into s from public.paid_reading_settings where id = 1;
  if p_pages is null or p_pages < 1 or p_readers is null or p_readers < 1 then
    raise exception 'bad_input' using errcode = '22023';
  end if;
  v_cap := greatest(coalesce(p_budget_piasters, 0), 0);
  v_pages_counted := p_pages * p_readers;
  v_page_money := v_pages_counted * s.rate_piasters;
  v_fees_max := p_readers * s.completion_fee_piasters;

  v_page_money_capped := least(v_page_money, v_cap);
  v_fees := least(v_fees_max, greatest(v_cap - v_page_money_capped, 0));
  v_spent := v_page_money_capped + v_fees;

  v_site := round(v_page_money_capped * s.site_share_pct / 100.0) + v_fees;
  v_readers_money := v_page_money_capped - round(v_page_money_capped * s.site_share_pct / 100.0);

  return jsonb_build_object(
    'rate_piasters', s.rate_piasters,
    'site_share_pct', s.site_share_pct,
    'min_days', s.min_days,
    'open', s.open,
    'pages_each', p_pages,
    'pages_counted', v_pages_counted,
    'page_money_piasters', v_page_money_capped,
    'fees_piasters', v_fees,
    'max_cost_piasters', v_page_money + v_fees_max,
    'spent_piasters', v_spent,
    'site_piasters', v_site,
    'readers_piasters', v_readers_money,
    'per_reader_piasters', round(v_readers_money::numeric / p_readers, 2),
    'unspent_piasters', v_cap - v_spent,
    'max_pages_per_reader', p_pages
  );
end $$;

grant execute on function public.paid_reading_quote(integer, integer, integer) to authenticated;
