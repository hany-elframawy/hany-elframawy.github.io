-- جدول المحاسبة وجدول أسعار الخدمات لازم يمشوا مع بعض:
-- أي تعديل في جدول المحاسبة يتنقل فورًا لأسعار الخدمات الحقيقية، والعكس لو حصل تعديل مباشر.
create or replace function public.acc_rate_to_service(p_key text, p_value numeric)
returns numeric language sql immutable
as $$
  select case p_key
    when 'proof_client_per_word' then round(p_value * 100)
    when 'proof_payout_per_word' then round(p_value * 100)
    when 'proof_min' then round(p_value * 100)
    when 'cover_client' then round(p_value * 100)
    when 'cover_payout' then round(p_value * 100)
    when 'cover_rev_client' then round(p_value * 100)
    when 'cover_rev_payout' then round(p_value * 100)
    when 'editorial_client_per_1000' then round(p_value * 100)
    when 'editorial_payout_per_1000' then round(p_value * 100)
    else null end;
$$;

create or replace function public.acc_rates_push()
returns trigger language plpgsql security definer set search_path to ''
as $$
declare v int;
begin
  v := public.acc_rate_to_service(new.key, new.value);
  if v is null then return new; end if;
  if new.key in ('proof_client_per_word') then
    update public.service_rates set client_price_per_word = v, updated_at = now() where service in ('proofreading','article_proofreading');
  elsif new.key in ('proof_payout_per_word') then
    update public.service_rates set payout_per_word = v, updated_at = now() where service in ('proofreading','article_proofreading');
  elsif new.key in ('proof_min') then
    update public.service_rates set min_net = v, updated_at = now() where service in ('proofreading','article_proofreading');
  elsif new.key = 'cover_client' then
    update public.service_rates set client_price_per_word = v, min_net = v, updated_at = now() where service = 'cover_design';
  elsif new.key = 'cover_payout' then
    update public.service_rates set payout_per_word = v, updated_at = now() where service = 'cover_design';
  elsif new.key = 'cover_rev_client' then
    update public.service_rates set client_price_per_word = v, min_net = v, updated_at = now() where service = 'cover_revision';
  elsif new.key = 'cover_rev_payout' then
    update public.service_rates set payout_per_word = v, updated_at = now() where service = 'cover_revision';
  elsif new.key = 'editorial_client_per_1000' then
    update public.service_rates set client_price_per_word = v, min_net = round(v * 10), updated_at = now() where service = 'editorial';
  elsif new.key = 'editorial_payout_per_1000' then
    update public.service_rates set payout_per_word = v, updated_at = now() where service = 'editorial';
  end if;
  return new;
end $$;

drop trigger if exists acc_rates_push on public.accounting_rates;
create trigger acc_rates_push after update of value on public.accounting_rates
for each row execute function public.acc_rates_push();

-- فحص أي اختلاف بين الجدولين
create or replace function public.acc_rates_drift()
returns table(key text, accounting_value numeric, service text, service_value numeric)
language sql stable security definer set search_path to ''
as $$
  select r.key, r.value,
         s.service, s.client_price_per_word
  from public.accounting_rates r
  join public.service_rates s on (
       (r.key = 'proof_client_per_word' and s.service = 'proofreading')
    or (r.key = 'proof_payout_per_word' and s.service = 'proofreading')
    or (r.key = 'proof_min' and s.service = 'proofreading')
    or (r.key = 'cover_client' and s.service = 'cover_design')
    or (r.key = 'cover_payout' and s.service = 'cover_design')
    or (r.key = 'cover_rev_client' and s.service = 'cover_revision')
    or (r.key = 'cover_rev_payout' and s.service = 'cover_revision')
    or (r.key = 'editorial_client_per_1000' and s.service = 'editorial')
    or (r.key = 'editorial_payout_per_1000' and s.service = 'editorial'))
  where public.is_staff_admin()
    and round(r.value * 100) <> case
      when r.key in ('proof_payout_per_word','cover_payout','cover_rev_payout','editorial_payout_per_1000')
        then s.payout_per_word
      when r.key = 'proof_min' then s.min_net
      when r.key = 'editorial_client_per_1000' then s.min_net
      when r.key in ('cover_client','cover_rev_client') then s.min_net
      else s.client_price_per_word end;
$$;

grant execute on function public.acc_rates_drift() to authenticated;
