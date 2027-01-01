-- ============================================================
-- فحوصات على منطق الموقع نفسه (مش على المحاكاة)، وتقرير الشهر.
-- كل فحص بيسجّل: المتوقع، اللي حصل فعلًا، والحكم. ده أهم جزء في التشغيل التجريبي.
-- ============================================================

create table if not exists public.demo_findings (
  key        text primary key,
  title      text not null,
  expected   text,
  actual     text,
  verdict    text not null check (verdict in ('ok', 'broke')),
  note       text,
  is_demo    boolean not null default true,
  created_at timestamptz not null default now()
);
alter table public.demo_findings enable row level security;
revoke all on public.demo_findings from anon, authenticated;

create or replace function public.demo_checks()
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  s public.demo_settings;
  v_admin uuid;
  v_writer uuid;
  v_reader uuid;
  v_book uuid;
  v_book2 uuid;
  v_n int;
  v_txt text;
  v_pay int;
  v_fee int;
  v_rate int;
  v_pages int;
  v_site int;
  v_res jsonb;
begin
  if not public.is_staff_admin() then raise exception 'not_admin' using errcode = '42501'; end if;
  select * into s from public.demo_settings where id = 1;
  select uid into v_admin from public.admin_config where id = 1 and uid is not null;
  select user_id into v_writer from public.demo_accounts where is_demo and role = 'writer' order by user_id limit 1;
  select user_id into v_reader from public.demo_accounts where is_demo and role = 'paid_reader' order by user_id limit 1;
  select rate_piasters, completion_fee_piasters into v_rate, v_fee from public.paid_reading_settings where id = 1;

  delete from public.demo_findings;

  -- ١) تاريخ بداية الاشتراك: الدالة بتحفظه؟
  perform public.demo_act(v_writer);
  begin
    v_book := public.paid_reading_create('فحص تاريخ البداية', 200, 2, 20000, 10, array[]::text[]);
  exception when others then v_book := null; end;
  if v_book is null then
    insert into public.demo_findings values ('starts_at', 'تاريخ بداية الاشتراك',
      'الدالة تحدد بداية الاشتراك', 'تعذّر إنشاء الكتاب في الفحص', 'broke',
      'paid_reading_create رفضت الإنشاء وقت الفحص', true, now());
  else
    select count(*) into v_n from public.paid_reading_books where id = v_book and starts_at is null;
    insert into public.demo_findings values ('starts_at', 'تاريخ بداية الاشتراك',
      'الاشتراك له تاريخ بداية، والإيقاف يقدر يحسب المدة الدنيا',
      case when v_n = 1 then 'الكتاب اتخلق بـ starts_at فاضي' else 'البداية متسجلة' end,
      case when v_n = 1 then 'broke' else 'ok' end,
      'paid_reading_create بتعمل insert من غير starts_at و ends_at، فالإيقاف بيرفض دايمًا (min_period) لأن starts_at فاضي. المحاكاة كتبت التاريخ بنفسها.', true, now());
    -- ٢) الإيقاف قبل المدة الدنيا: بيرفض؟
    perform public.demo_act(v_writer);
    begin
      perform public.paid_reading_stop(v_book);
      insert into public.demo_findings values ('stop_early', 'الإيقاف قبل المدة الدنيا',
        'مرفوض', 'اتنفّذ!', 'broke', 'الإيقاف نجح قبل المدة الدنيا', true, now());
    exception when others then
      insert into public.demo_findings values ('stop_early', 'الإيقاف قبل المدة الدنيا',
        'مرفوض', 'مرفوض', 'ok',
        'الرفض حصل، بس سببه إن starts_at فاضي مش حساب المدة: الدالة بتقارن now() بـ starts_at.', true, now());
    end;
    delete from public.paid_reading_participants where book_id = v_book;
    delete from public.paid_reading_books where id = v_book;
  end if;

  -- ٣) صفحة أقل من ٧٠ ثانية: ما بتتحسبش وما بتحرّكش الموضع
  perform public.demo_act(v_writer);
  begin
    v_book2 := public.paid_reading_create('فحص عدّاد الصفحة', 20, 1, 20000, 7, array[]::text[]);
  exception when others then v_book2 := null; end;
  if v_book2 is not null then
    perform public.demo_act(v_reader);
    begin
      perform public.paid_reading_join(v_book2);
      perform public.paid_reading_page_seen(v_book2, 1, 60);   -- أقل من ٧٠
      select last_page, pages_read into v_pages, v_n from public.paid_reading_participants where book_id = v_book2 and reader_id = v_reader;
      insert into public.demo_findings values ('short_page', 'صفحة أقل من ٧٠ ثانية',
        'ما بتتحسبش، والموضع ما بيتحركش، والقارئ يكمّل من نفس الصفحة',
        'المحسوب ' || coalesce(v_n,0) || ' والموضع ' || coalesce(v_pages,0),
        case when coalesce(v_n,0) = 0 and coalesce(v_pages,1) = 1 then 'ok' else 'broke' end,
        'قبل الإصلاح كان الموضع بيتقدّم للصفحة اللي اتقلبت، فالصفحة تضيع للأبد والقارئ ما يوصلش لآخر الكتاب وما يتدفعش.', true, now());
      -- ويكمّل لحد آخر صفحة
      for i in 1 .. 20 loop
        perform public.paid_reading_page_seen(v_book2, i, 70);
      end loop;
      select pages_read into v_n from public.paid_reading_participants where book_id = v_book2 and reader_id = v_reader;
      insert into public.demo_findings values ('reader_reaches_end', 'القارئ يوصل لآخر صفحة',
        '20 صفحة', coalesce(v_n,0) || ' صفحة', case when coalesce(v_n,0) = 20 then 'ok' else 'broke' end,
        'بعد الإصلاح القارئ يقدر يكمّل لحد آخر صفحة ويستحق فلوسه.', true, now());
    exception when others then
      insert into public.demo_findings values ('short_page', 'صفحة أقل من ٧٠ ثانية',
        'ما بتتحسبش', 'تعذّر الفحص: ' || sqlerrm, 'broke', null, true, now());
    end;
    delete from public.paid_reading_participants where book_id = v_book2;
    delete from public.paid_reading_books where id = v_book2;
  end if;

  -- ٤) السحب من غير رصيد: الجدول بيرفض؟
  begin
    perform public.demo_act(v_reader);
    insert into public.paid_reading_withdrawals (reader_id, amount_piasters, status, is_demo)
    values (v_reader, 500000, 'requested', true);
    insert into public.demo_findings values ('withdraw_nofunds', 'سحب من غير رصيد',
      'مرفوض', 'اتقبل: صف سحب بـ ٥٠٠٠ ج.م لقارئ رصيده صفر', 'broke',
      'paid_reading_withdrawals مالوش أي فحص رصيد: السياسة بتتحقق من صاحب الصف والمبلغ فقط. أي قارئ يقدر يسجّل سحب بأي مبلغ.', true, now());
    delete from public.paid_reading_withdrawals where is_demo;
  exception when others then
    insert into public.demo_findings values ('withdraw_nofunds', 'سحب من غير رصيد',
      'مرفوض', 'مرفوض', 'ok', null, true, now());
  end;

  -- ٥) التسوية بتدفع للي ماقيّمش، وبتنسى رسوم الإتمام
  select p.book_id, p.reader_id into v_book, v_reader
    from public.paid_reading_participants p join public.paid_reading_books b on b.id = p.book_id
   where b.is_demo and b.status <> 'settled' and p.pages_read >= b.pages
     and not exists (select 1 from public.paid_reading_evaluations e where e.book_id = p.book_id and e.reader_id = p.reader_id)
   limit 1;
  if v_book is not null then
    perform public.demo_act(v_admin);
    begin
      v_res := public.paid_reading_settle(v_book);
      select coalesce(payout_piasters, 0) into v_pay from public.paid_reading_participants
       where book_id = v_book and reader_id = v_reader;
      v_site := (v_res->>'site_piasters')::int;
      v_fee := (v_res->>'fees_piasters')::int;
      insert into public.demo_findings values ('settle_no_eval', 'التسوية وشرط التقييم',
        'اللي ما قيّمش ما يتدفعش، والرسوم داخلة في نصيب الموقع',
        'نصيب القارئ اللي ماقيّمش ' || v_pay || ' قرش، ونصيب الموقع ' || v_site || ' قرش منها رسوم ' || v_fee,
        case when v_pay = 0 then 'ok' else 'broke' end,
        'قبل الإصلاح التسوية كانت بتدفع لكل قارئ قرأ صفحات ولو ماقيّمش، وتنسى رسوم الإتمام.', true, now());
      -- إثبات إن التسوية = رصيد القارئ
      select count(*) into v_n from public.paid_reading_participants p
       where p.book_id = v_book and p.payout_piasters is not null
         and p.payout_piasters <> case when exists (select 1 from public.paid_reading_evaluations e where e.book_id = p.book_id and e.reader_id = p.reader_id)
              then round(public.paid_reading_counted_pages(p.pages_read) * v_rate * 0.9) else 0 end;
      insert into public.demo_findings values ('settle_matches_balance', 'التسوية تساوي رصيد القارئ',
        'صفر اختلاف', v_n || ' اختلاف', case when v_n = 0 then 'ok' else 'broke' end,
        'كل قارئ قيّم: payout_piasters = round(صفحاته المحسوبة × ١٥ × ٠٫٩)، ونفس الرقم اللي بيحسبه paid_reading_balance.', true, now());
    exception when others then
      insert into public.demo_findings values ('settle_no_eval', 'التسوية وشرط التقييم',
        'اللي ما قيّمش ما يتدفعش', 'تعذّر الفحص: ' || sqlerrm, 'broke', null, true, now());
    end;
  end if;

  -- ٦) سقف الميزانية: العدّاد بيوقف عند اللي الميزانية تغطيه
  select completion_fee_piasters into v_fee from public.paid_reading_settings where id = 1;
  perform public.demo_act(v_writer);
  begin
    v_book2 := public.paid_reading_create('فحص سقف الميزانية', 20, 1, 5 * v_rate + v_fee, 7, array[]::text[]);
  exception when others then v_book2 := null; end;
  if v_book2 is not null then
    perform public.demo_act(v_reader);
    begin
      perform public.paid_reading_join(v_book2);
      for i in 1 .. 20 loop
        perform public.paid_reading_page_seen(v_book2, i, 70);
      end loop;
      select pages_read into v_n from public.paid_reading_participants where book_id = v_book2 and reader_id = v_reader;
      insert into public.demo_findings values ('budget_cap', 'سقف الميزانية في عدّاد الصفحات',
        '5 صفحات (اللي الميزانية تغطيها بعد حجز الرسوم)',
        coalesce(v_n,0) || ' صفحة اتحسبت من 20 (المدفوع منها ' || public.paid_reading_counted_pages(coalesce(v_n,0)) || ' والباقي مجاني)',
        case when public.paid_reading_counted_pages(coalesce(v_n,0)) <= 5 then 'ok' else 'broke' end,
        'قبل الإصلاح العدّاد ما كانش يعرف الميزانية، فقارئ واحد يستهلكها كلها والتسوية تقصّ نصيب الباقيين. دلوقتي الصفحة اللي الموقع مش قادر يدفعها ما بتتحسبش (reason = budget).', true, now());
    exception when others then
      insert into public.demo_findings values ('budget_cap', 'سقف الميزانية', '5 صفحات', 'تعذّر: ' || sqlerrm, 'broke', null, true, now());
    end;
    delete from public.paid_reading_participants where book_id = v_book2;
    delete from public.paid_reading_books where id = v_book2;
  end if;

  -- ٧) القارئ ما يشوفش ميزانية الكاتب (فحص صلاحيات)
  select count(*) into v_n from information_schema.column_privileges
   where table_name = 'paid_reading_books' and grantee = 'authenticated' and column_name = 'budget_piasters';
  insert into public.demo_findings values ('budget_private', 'ميزانية الكاتب مستورة',
    'القارئ ما يشوفش الميزانية', case when v_n = 0 then 'مشاهدة الأعمدة المالية ممنوعة' else 'العمود متاح' end,
    case when v_n = 0 then 'ok' else 'broke' end, null, true, now());

  -- ٨) كل الأرقام في مكانها (حفظ المال)
  select (select sum(bank_piasters) from public.demo_accounts where is_demo)
       + (select sum(wallet_piasters) from public.demo_accounts where is_demo)
       + (select coalesce(sum(amount_piasters - spent_piasters - fees_piasters - released_piasters), 0)
            from public.demo_holds where closed_at is null) into v_n;
  insert into public.demo_findings values ('conservation', 'المال ما بيضيعش',
    ((select count(*) from public.demo_accounts where is_demo and kind = 'user') * s.start_bank_piasters) || ' قرش', v_n || ' قرش',
    case when v_n = (select count(*) from public.demo_accounts where is_demo and kind = 'user') * s.start_bank_piasters then 'ok' else 'broke' end,
    'بنك + محافظ + محجوز = إجمالي اللي ابدأ بيه.', true, now());

  return (select jsonb_agg(jsonb_build_object('key', key, 'title', title, 'expected', expected,
            'actual', actual, 'verdict', verdict, 'note', note) order by key) from public.demo_findings);
end $$;

grant execute on function public.demo_checks() to authenticated;

-- ---------- تقرير الشهر ----------
create or replace function public.demo_report()
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  s public.demo_settings;
  v jsonb;
begin
  if not public.is_staff_admin() then raise exception 'not_admin' using errcode = '42501'; end if;
  select * into s from public.demo_settings where id = 1;

  with acc as (select * from public.demo_accounts where is_demo),
  mov as (select * from public.demo_moves where is_demo),
  hold as (select * from public.demo_holds where is_demo),
  bk as (select * from public.paid_reading_books where is_demo),
  part as (select * from public.paid_reading_participants where is_demo),
  ev as (select * from public.paid_reading_evaluations where is_demo),
  wd as (select * from public.demo_withdrawals where is_demo)
  select jsonb_build_object(
    'is_demo', true,
    'generated_at', now(),
    'window', jsonb_build_object('from', s.sim_start, 'to', s.sim_start + (s.sim_days - 1), 'days', s.sim_days),
    'settings', (select jsonb_build_object(
        'rate_piasters', rate_piasters, 'site_share_pct', site_share_pct,
        'completion_fee_piasters', completion_fee_piasters, 'withdraw_floor_piasters', withdraw_floor_piasters,
        'free_pages', free_pages, 'page_seconds', page_seconds,
        'baseline_pages', baseline_pages, 'pages_per_day', pages_per_day, 'base_days', base_days)
      from public.paid_reading_settings where id = 1),
    'accounts', jsonb_build_object(
      'total', (select count(*) from acc where kind = 'user'),
      'by_role', (select coalesce(jsonb_object_agg(role, n), '{}'::jsonb) from (select role, count(*) n from acc where kind = 'user' group by 1) x),
      'bank_each_piasters', s.start_bank_piasters),
    'money', jsonb_build_object(
      'start_total_piasters', (select count(*) from acc where kind = 'user') * s.start_bank_piasters,
      'bank_total_piasters', (select coalesce(sum(bank_piasters), 0) from acc),
      'wallet_total_piasters', (select coalesce(sum(wallet_piasters), 0) from acc),
      'site_piasters', (select wallet_piasters from acc where kind = 'site'),
      'holds_open_piasters', (select coalesce(sum(amount_piasters - spent_piasters - fees_piasters - released_piasters), 0) from hold where closed_at is null),
      'end_total_piasters', (select coalesce(sum(bank_piasters), 0) + coalesce(sum(wallet_piasters), 0) from acc)
        + (select coalesce(sum(amount_piasters - spent_piasters - fees_piasters - released_piasters), 0) from hold where closed_at is null)),
    'flows', (select jsonb_build_object(
      'topups_piasters', coalesce(sum(amount_piasters) filter (where kind = 'topup' and side = 'wallet'), 0),
      'withdrawn_piasters', coalesce(sum(-amount_piasters) filter (where kind = 'withdraw' and side = 'wallet'), 0),
      'page_earnings_piasters', coalesce(sum(amount_piasters) filter (where kind = 'page_earning'), 0),
      'site_page_share_piasters', coalesce(sum(amount_piasters) filter (where kind = 'page_share'), 0),
      'site_fees_piasters', coalesce(sum(amount_piasters) filter (where kind = 'completion_fee'), 0),
      'service_paid_piasters', coalesce(sum(-amount_piasters) filter (where kind = 'service_paid'), 0),
      'service_payout_piasters', coalesce(sum(amount_piasters) filter (where kind = 'service_payout'), 0),
      'service_margin_piasters', coalesce(sum(amount_piasters) filter (where kind = 'service_margin'), 0),
      'budget_frozen_piasters', coalesce(sum(-amount_piasters) filter (where kind = 'budget_freeze'), 0),
      'budget_released_piasters', coalesce(sum(amount_piasters) filter (where kind = 'budget_release'), 0)) from mov),
    'by_role', (select coalesce(jsonb_agg(jsonb_build_object('role', role, 'users', users, 'bank', bank, 'wallet', wallet) order by wallet desc), '[]'::jsonb)
      from (select role, count(*) users, sum(bank_piasters) bank, sum(wallet_piasters) wallet from acc where kind = 'user' group by 1) x),
    'reading', jsonb_build_object(
      'books', (select count(*) from bk), 'books_closed', (select count(*) from bk where status in ('closed','settled')),
      'pages_counted', (select coalesce(sum(public.paid_reading_counted_pages(pages_read)), 0) from part),
      'participants', (select count(*) from part),
      'finished', (select count(*) from part p join bk b on b.id = p.book_id where p.pages_read >= b.pages),
      'evaluated', (select count(*) from ev),
      'eval_rate_pct', (select case when count(*) = 0 then 0 else round(100.0 * (select count(*) from ev) / count(*)::numeric, 1) end
                          from part p join bk b on b.id = p.book_id where p.pages_read >= b.pages),
      'avg_score_pct', (select round(avg(avg_pct), 1) from ev),
      'avg_stars', (select round(avg(stars), 2) from ev),
      'reader_money_piasters', (select coalesce(sum(amount_piasters), 0) from mov where kind = 'page_earning'),
      'site_share_piasters', (select coalesce(sum(amount_piasters), 0) from mov where kind = 'page_share'),
      'fees_piasters', (select coalesce(sum(amount_piasters), 0) from mov where kind = 'completion_fee')),
    'holds', jsonb_build_object(
      'frozen_piasters', (select coalesce(sum(amount_piasters), 0) from hold),
      'spent_piasters', (select coalesce(sum(spent_piasters), 0) from hold),
      'fees_piasters', (select coalesce(sum(fees_piasters), 0) from hold),
      'released_piasters', (select coalesce(sum(released_piasters), 0) from hold),
      'still_open', (select count(*) from hold where closed_at is null)),
    'withdrawals', jsonb_build_object(
      'paid_n', (select count(*) from wd where status = 'paid'),
      'paid_piasters', (select coalesce(sum(amount_piasters), 0) from wd where status = 'paid'),
      'floor_n', (select count(*) from wd where status = 'blocked_floor'),
      'floor_piasters', (select coalesce(sum(amount_piasters), 0) from wd where status = 'blocked_floor'),
      'funds_n', (select count(*) from wd where status = 'blocked_funds'),
      'funds_piasters', (select coalesce(sum(amount_piasters), 0) from wd where status = 'blocked_funds')),
    'activity', jsonb_build_object(
      'visits', (select count(*) from public.role_points where user_id in (select user_id from acc) and source = 'visit'),
      'reviews', (select count(*) from public.reviews where user_id in (select user_id from acc)),
      'reviews_published', (select count(*) from public.reviews where user_id in (select user_id from acc) and status = 'published'),
      'ratings', (select count(*) from public.reading_work_ratings where user_id in (select user_id from acc)),
      'likes', (select count(*) from public.quote_votes where user_id in (select user_id from acc)),
      'competition_entries', (select count(*) from public.competition_entries where is_demo),
      'service_orders', (select count(*) from public.proof_jobs where is_demo),
      'service_gross_piasters', (select coalesce(sum(client_gross), 0) from public.proof_jobs where is_demo),
      'service_payout_piasters', (select coalesce(sum(payout_total), 0) from public.proof_jobs where is_demo)),
    'daily', (select coalesce(jsonb_agg(d order by day), '[]'::jsonb) from (
        select m.sim_day as day,
               coalesce(sum(m.amount_piasters) filter (where m.kind = 'page_earning'), 0) reader_money,
               coalesce(sum(m.amount_piasters) filter (where m.kind = 'page_share'), 0) site_share,
               coalesce(sum(m.amount_piasters) filter (where m.kind = 'completion_fee'), 0) fees,
               coalesce(sum(m.amount_piasters) filter (where m.kind = 'topup' and m.side = 'wallet'), 0) topups,
               coalesce(sum(-m.amount_piasters) filter (where m.kind = 'withdraw' and m.side = 'wallet'), 0) withdrawn,
               coalesce(sum(-m.amount_piasters) filter (where m.kind = 'service_paid'), 0) services
          from mov m where m.sim_day is not null group by 1) d),
    'daily_reading', (select coalesce(jsonb_agg(d order by day), '[]'::jsonb) from (
        select extract(day from read_at)::int - extract(day from (s.sim_start)::timestamptz)::int + 1 as day,
               count(*) pages
          from public.paid_reading_pages where is_demo group by 1) d),
    'checks', (select coalesce(jsonb_agg(jsonb_build_object('key', key, 'title', title, 'expected', expected,
                'actual', actual, 'verdict', verdict, 'note', note) order by key), '[]'::jsonb) from public.demo_findings)
  ) into v;
  return v;
end $$;

grant execute on function public.demo_report() to authenticated;
