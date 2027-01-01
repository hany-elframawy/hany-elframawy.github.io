-- ============================================================
-- إصلاحات على منطق القراءة بمقابل — من غير أي تغيير في أرقام صاحب الموقع
-- (١٥ قرش للصفحة، ٩٠٪ للقارئ، ١٠٪ للموقع، ٢ ج.م رسم إتمام، ٥ صفحات مجانية،
-- ٧٠ ثانية، ٧ + (الصفحات − ١٤٠) / ٢٥ يومًا، حد السحب ١٠٠ ج.م).
-- ============================================================

-- ١) الاشتراك له تاريخ بداية ونهاية، والإيقاف بيرفض بسبب المدة فعلًا
create or replace function public.paid_reading_create(p_title text, p_pages integer, p_readers integer, p_budget_piasters integer, p_days integer, p_options text[] DEFAULT '{}'::text[])
returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  s public.paid_reading_settings;
  v_id uuid;
  v_min int;
begin
  select * into s from public.paid_reading_settings where id = 1;
  if not s.open then raise exception 'trial_closed' using errcode = '22023'; end if;
  if auth.uid() is null then raise exception 'sign_in' using errcode = '28000'; end if;
  v_min := public.paid_reading_min_days(p_pages);
  if p_days is null or p_days < v_min then raise exception 'min_days' using errcode = '22023'; end if;
  insert into public.paid_reading_books (owner_id, title, pages, readers_wanted, budget_piasters, days, options, status, starts_at, ends_at)
  values (auth.uid(), left(btrim(p_title), 200), p_pages, p_readers, p_budget_piasters, p_days, p_options, 'open',
          now(), now() + make_interval(days => greatest(p_days, v_min)))
  returning id into v_id;
  return v_id;
end $$;

-- ٢) الصفحة اللي بتتقلب قبل ٧٠ ثانية ما بتحرّكش الموضع، فالقارئ يقدر يرجع لها ويكمّل
create or replace function public.paid_reading_page_seen(p_book uuid, p_page integer, p_seconds integer)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  b public.paid_reading_books;
  s public.paid_reading_settings;
  v_uid uuid := auth.uid();
  v_page int;
  v_added int := 0;
  v_total int;
  v_all_pages int;
  v_cap int;
begin
  if v_uid is null then raise exception 'sign_in' using errcode = '28000'; end if;
  select * into b from public.paid_reading_books where id = p_book;
  if b.id is null or b.status <> 'open' then raise exception 'not_open' using errcode = '22023'; end if;
  if not exists (select 1 from public.paid_reading_participants p where p.book_id = p_book and p.reader_id = v_uid) then
    raise exception 'not_joined' using errcode = '22023';
  end if;
  select * into s from public.paid_reading_settings where id = 1;
  v_page := least(greatest(coalesce(p_page, 1), 1), b.pages);

  if coalesce(p_seconds, 0) < s.page_seconds then
    -- الموضع ما بيتحركش: القارئ لسه على نفس الصفحة
    update public.paid_reading_participants set last_seen_at = now()
      where book_id = p_book and reader_id = v_uid;
    select pages_read into v_total from public.paid_reading_participants where book_id = p_book and reader_id = v_uid;
    return jsonb_build_object('counted', false, 'reason', 'short', 'need', s.page_seconds,
                              'pages_read', coalesce(v_total,0), 'pages', b.pages,
                              'last_page', greatest(coalesce(v_total,0) + 1, 1));
  end if;

  -- ٤) سقف الميزانية: ما نعدّش صفحة الموقع مش قادر يدفعها، والرسوم محجوزة قبل الصفحات
  v_cap := floor(greatest(b.budget_piasters - b.readers_wanted * s.completion_fee_piasters, 0)::numeric / greatest(s.rate_piasters, 1))::int;
  select coalesce(sum(public.paid_reading_counted_pages(pages_read)), 0) into v_all_pages
    from public.paid_reading_participants where book_id = p_book;
  if v_all_pages >= v_cap and not exists (select 1 from public.paid_reading_pages where book_id = p_book and reader_id = v_uid and page_no = v_page) then
    select pages_read into v_total from public.paid_reading_participants where book_id = p_book and reader_id = v_uid;
    return jsonb_build_object('counted', false, 'reason', 'budget', 'budget_cap_pages', v_cap,
                              'pages_read', coalesce(v_total,0), 'pages', b.pages);
  end if;

  with ins as (
    insert into public.paid_reading_pages (book_id, reader_id, page_no)
    values (p_book, v_uid, v_page)
    on conflict (book_id, reader_id, page_no) do nothing
    returning 1
  ) select count(*) into v_added from ins;

  update public.paid_reading_participants
     set pages_read = (select count(*) from public.paid_reading_pages where book_id = p_book and reader_id = v_uid),
         last_page = v_page, last_seen_at = now()
   where book_id = p_book and reader_id = v_uid
  returning pages_read into v_total;

  return jsonb_build_object('counted', v_added > 0, 'already', v_added = 0,
                            'pages_read', v_total, 'pages', b.pages, 'last_page', v_page);
end $$;

-- الموضع المحفوظ ما يعدّيش أول صفحة لسه ما اتقرتش
create or replace function public.paid_reading_save_position(p_book uuid, p_page integer)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  b public.paid_reading_books;
  v_page int;
  v_read int;
begin
  if auth.uid() is null then raise exception 'sign_in' using errcode = '28000'; end if;
  select * into b from public.paid_reading_books where id = p_book;
  if b.id is null then raise exception 'not_found' using errcode = '22023'; end if;
  select pages_read into v_read from public.paid_reading_participants where book_id = p_book and reader_id = auth.uid();
  v_page := least(greatest(coalesce(p_page, 1), 1), b.pages);
  if v_read is not null then
    v_page := least(v_page, greatest(v_read + 1, 1));
  end if;
  update public.paid_reading_participants
     set last_page = v_page, last_seen_at = now()
   where book_id = p_book and reader_id = auth.uid();
  return jsonb_build_object('last_page', v_page);
end $$;

-- ٣) التسوية: اللي ما قيّمش ما يتدفعش، والرسوم داخلة، ونفس أرقام paid_reading_balance
create or replace function public.paid_reading_settle(p_book uuid)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  b public.paid_reading_books;
  s public.paid_reading_settings;
  v_pages int;
  v_page_money int;
  v_fees int;
  v_site int;
  v_readers int;
  v_reader_sum int := 0;
  v_share int;
  r record;
begin
  if not public.is_staff_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  select * into b from public.paid_reading_books where id = p_book for update;
  if b.id is null then raise exception 'not_found' using errcode = '22023'; end if;
  if b.status = 'settled' then raise exception 'already_settled' using errcode = '22023'; end if;
  select * into s from public.paid_reading_settings where id = 1;

  -- الصفحات المحسوبة للي قيّموا بس
  select coalesce(sum(public.paid_reading_counted_pages(p.pages_read)), 0) into v_pages
    from public.paid_reading_participants p
   where p.book_id = p_book
     and exists (select 1 from public.paid_reading_evaluations e where e.book_id = p_book and e.reader_id = p.reader_id);
  v_page_money := least(v_pages * s.rate_piasters, b.budget_piasters);
  select least(count(*) * s.completion_fee_piasters, greatest(b.budget_piasters - v_page_money, 0)) into v_fees
    from public.paid_reading_evaluations where book_id = p_book;

  -- نصيب كل قارئ بنفس معادلة paid_reading_balance بالحرف
  for r in select p.id, public.paid_reading_counted_pages(p.pages_read) as counted
             from public.paid_reading_participants p
            where p.book_id = p_book
              and exists (select 1 from public.paid_reading_evaluations e where e.book_id = p_book and e.reader_id = p.reader_id)
  loop
    v_share := round(r.counted * s.rate_piasters * (100 - s.site_share_pct) / 100.0);
    update public.paid_reading_participants set payout_piasters = v_share where id = r.id;
    v_reader_sum := v_reader_sum + v_share;
  end loop;
  update public.paid_reading_participants set payout_piasters = 0
   where book_id = p_book and payout_piasters is null;

  v_readers := v_reader_sum;
  v_site := (v_page_money - v_readers) + v_fees;

  insert into public.paid_reading_settlements (book_id, pages_paid, spent_piasters, site_piasters, readers_piasters, unspent_piasters)
  values (p_book, v_pages, v_page_money + v_fees, v_site, v_readers, b.budget_piasters - (v_page_money + v_fees))
  on conflict (book_id) do update set pages_paid = excluded.pages_paid, spent_piasters = excluded.spent_piasters,
    site_piasters = excluded.site_piasters, readers_piasters = excluded.readers_piasters,
    unspent_piasters = excluded.unspent_piasters, settled_at = now();

  update public.paid_reading_books set status = 'settled', settled_at = now() where id = p_book;

  return jsonb_build_object('pages', v_pages, 'page_money_piasters', v_page_money, 'fees_piasters', v_fees,
                            'spent_piasters', v_page_money + v_fees, 'site_piasters', v_site,
                            'readers_piasters', v_readers, 'unspent_piasters', b.budget_piasters - (v_page_money + v_fees));
end $$;

-- ٥) السحب: ما يتعدّاش الرصيد المتاح فعلًا
create or replace function public.pr_withdraw_guard()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  v_avail int;
  v_taken int;
begin
  select coalesce(max(available_piasters), 0) into v_avail
    from public.paid_reading_balance() where reader_id = new.reader_id;
  select coalesce(sum(amount_piasters), 0) into v_taken
    from public.paid_reading_withdrawals
   where reader_id = new.reader_id and status in ('requested', 'paid');
  if new.amount_piasters > greatest(v_avail - v_taken, 0) then
    raise exception 'more_than_available' using errcode = '22023';
  end if;
  return new;
end $$;

drop trigger if exists pr_withdraw_guard on public.paid_reading_withdrawals;
create trigger pr_withdraw_guard before insert on public.paid_reading_withdrawals
  for each row execute function public.pr_withdraw_guard();

grant execute on function public.paid_reading_create(text, integer, integer, integer, integer, text[]) to authenticated;
grant execute on function public.paid_reading_page_seen(uuid, integer, integer) to authenticated;
grant execute on function public.paid_reading_save_position(uuid, integer) to authenticated;
grant execute on function public.paid_reading_settle(uuid) to authenticated;
