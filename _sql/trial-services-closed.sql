-- الفترة التجريبية: الخدمات المدفوعة مقفولة
-- قرار المالك (٢ يناير ٢٠٢٧): أي طلب خدمة مدفوعة من مساحة الكاتب يترفض برسالة واحدة ثابتة،
-- والسعر ميتعرضش على الشاشة طول الفترة دي. الخدمات المجانية (التقرير المقاس) شغالة زي ما هي.
--
-- عشان الفترة تخلص: update settings set value='true' where key='paid_services_open';

insert into public.settings(key, value) values ('paid_services_open', 'false')
on conflict (key) do update set value = 'false', updated_at = now();

create or replace function public.paid_services_open()
returns boolean
language sql
stable
security definer
set search_path to ''
as $$
  select coalesce((select s.value = 'true' from public.settings s where s.key = 'paid_services_open'), false);
$$;

revoke all on function public.paid_services_open() from public;
grant execute on function public.paid_services_open() to anon, authenticated;

create or replace FUNCTION public.request_service(p_service text, p_work uuid, p_chapters uuid[] DEFAULT '{}'::uuid[], p_contact_name text DEFAULT NULL::text, p_contact text DEFAULT NULL::text, p_note text DEFAULT NULL::text, p_brief jsonb DEFAULT NULL::jsonb)
 RETURNS TABLE(request_id uuid, service text, client_net integer, client_vat integer, client_gross integer, currency text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare q record; v_id uuid; r record;
begin
  select * into q from public.quote_service(p_service, p_work, p_chapters);
  -- الفترة التجريبية: أي خدمة ليها سعر بتترفض قبل ما يتعملها أي صف
  if coalesce(q.client_gross, 0) > 0 and not public.paid_services_open() then
    raise exception 'paid_services_closed_trial';
  end if;
  if q.client_gross = 0 then
    -- a measured service is free and never becomes a job
    insert into public.proof_requests (owner_id, work_id, kind, service, word_count, chapter_count, chapter_ids,
                                       contact_name, contact, note, client_price_per_word, client_total,
                                       vat_bp, client_vat, client_gross, currency, status)
    values (auth.uid(), p_work, coalesce((select kind from public.works where id = p_work), 'novel'), p_service,
            q.word_count, q.chapter_count, coalesce(p_chapters, '{}'), p_contact_name, p_contact, p_note,
            0, 0, 0, 0, 0, q.currency, 'answered')
    returning id into v_id;
    return query select v_id, p_service, 0, 0, 0, q.currency;
    return;
  end if;
  select sr.* into r from public.service_rates sr
    where sr.service = p_service and sr.active order by sr.created_at desc limit 1;
  insert into public.proof_requests (owner_id, work_id, kind, service, word_count, chapter_count, chapter_ids,
                                     contact_name, contact, note, brief,
                                     client_price_per_word, client_total, vat_bp, client_vat, client_gross, currency)
  values (auth.uid(), p_work, coalesce((select kind from public.works where id = p_work), 'novel'), p_service,
          q.word_count, q.chapter_count, coalesce(p_chapters, '{}'), p_contact_name, p_contact, p_note, p_brief,
          r.client_price_per_word, q.client_net, q.vat_bp, q.client_vat, q.client_gross, q.currency)
  returning id into v_id;
  insert into public.proof_quotes (request_id, client_price_per_word, payout_per_word, currency, word_count,
                                   vat_bp, client_vat, client_gross)
  values (v_id, r.client_price_per_word, r.payout_per_word, q.currency, q.word_count,
          q.vat_bp, q.client_vat, q.client_gross);
  return query select v_id, p_service, q.client_net, q.client_vat, q.client_gross, q.currency;
end; $function$;
