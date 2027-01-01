-- ============================================================
-- شهر واحد من التشغيل، ٣٠ يومًا، عبر دوال الموقع نفسها (مش إدخال صفوف في الدفتر).
-- كل عشوائية من بذرة ثابتة، والناتج قابل للتكرار بعد demo_wipe_activity().
-- الترتيب اليومي: زيارات، مراجعات، تقييمات كتب، إعجاب بالاقتباسات،
-- اشتراكات قراءة بمقابل، انضمام وقراءة وتقييم، طلبات تدقيق وأغلفة،
-- مسابقة، سحب. وفي آخر اليوم بيتم ختم تواريخ الصفوف على اليوم التجريبي.
-- ============================================================

create table if not exists public.demo_errors (
  id bigserial primary key,
  sim_day int,
  stage text,
  msg text,
  is_demo boolean not null default true,
  created_at timestamptz not null default now()
);
alter table public.demo_errors enable row level security;
revoke all on public.demo_errors from anon, authenticated;

create or replace function public.demo_err(p_day int, p_stage text, p_msg text)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.demo_errors (sim_day, stage, msg) values (p_day, p_stage, left(coalesce(p_msg, '?'), 400));
end $$;

create or replace function public.demo_act(p_user uuid)
returns void language sql security definer set search_path = ''
as $$
  select set_config('request.jwt.claims',
                    json_build_object('sub', p_user::text, 'role', 'authenticated')::text, true);
$$;

-- يمسح نشاط المحاكاة بس (الحسابات والبنك بيفضلوا)، عشان الشهر يتكرر بنفس البذرة
create or replace function public.demo_wipe_activity()
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v_users uuid[] := array(select user_id from public.demo_accounts where is_demo and user_id is not null);
  v_books uuid[] := array(select id from public.paid_reading_books where is_demo);
  v_reqs  uuid[] := array(select id from public.proof_requests where is_demo);
  v_works uuid[] := array(select id from public.works where owner_id = any(v_users));
  v_site  uuid := public.demo_site_id();
begin
  if not public.is_staff_admin() then raise exception 'not_admin' using errcode = '42501'; end if;
  delete from public.paid_reading_pages where is_demo or book_id = any(v_books);
  delete from public.paid_reading_evaluations where is_demo or book_id = any(v_books);
  delete from public.paid_reading_participants where is_demo or book_id = any(v_books);
  delete from public.paid_reading_settlements where book_id = any(v_books);
  delete from public.paid_reading_book_pages where book_id = any(v_books);
  delete from public.paid_reading_books where is_demo;
  delete from public.job_ratings where author_id = any(v_users) or proofreader_id = any(v_users);
  delete from public.proof_jobs where is_demo or author_id = any(v_users);
  delete from public.proof_quotes where request_id = any(v_reqs);
  delete from public.proof_requests where is_demo or owner_id = any(v_users);
  delete from public.competition_entries where is_demo or user_id = any(v_users);
  delete from public.reviews where user_id = any(v_users);
  delete from public.reading_work_ratings where user_id = any(v_users);
  delete from public.reading_works where user_id = any(v_users);
  delete from public.quote_votes where user_id = any(v_users);
  delete from public.role_points where user_id = any(v_users);
  delete from public.notifications where user_id = any(v_users);
  delete from public.chapters where owner_id = any(v_users) or work_id = any(v_works);
  delete from public.works where owner_id = any(v_users);
  delete from public.demo_errors;
  delete from public.demo_withdrawals;
  delete from public.demo_holds;
  delete from public.demo_moves;
  update public.demo_accounts set wallet_piasters = 0,
         bank_piasters = (select start_bank_piasters from public.demo_settings where id = 1)
   where is_demo and kind = 'user';
  update public.demo_accounts set bank_piasters = 0, wallet_piasters = 0 where id = v_site;
  update public.role_ratings set score = 1, degree = public.role_degree(1), last_activity_at = null
   where user_id = any(v_users);
  return jsonb_build_object('wiped', true);
end $$;

grant execute on function public.demo_wipe_activity() to authenticated;

create or replace function public.demo_simulate(p_from int default 1, p_to int default null, p_wipe boolean default true)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  s public.demo_settings;
  v_admin uuid; v_site uuid;
  v_open_before boolean;
  v_day int; v_to int; dts timestamptz; d0 timestamptz;
  i int; j int;
  v_uid uuid; v_writer uuid; v_staff uuid;
  v_writers uuid[]; v_paid uuid[]; v_readers uuid[]; v_proofs uuid[]; v_designs uuid[];
  v_novels uuid[]; v_quotes uuid[];
  v_book uuid; v_work uuid; v_job uuid; v_req uuid;
  v_pages int; v_wanted int; v_budget int; v_days int; v_min int;
  v_rate int; v_share_pct numeric; v_fee int;
  v_reader_money int; v_site_money int;
  v_counted int; v_page_money int;
  v_hold public.demo_holds;
  b record;
  v_part record;
  v_res jsonb;
  v_wallet int;
  v_words int;
  v_pg int;
  v_books_open int;
  v_n int;
  -- عدادات التقرير
  c_visit int := 0; c_review int := 0; c_publish int := 0; c_rate int := 0; c_like int := 0;
  c_subs int := 0; c_join int := 0; c_pages int := 0; c_short int := 0; c_eval int := 0;
  c_finish int := 0; c_stop int := 0; c_proof int := 0; c_cover int := 0; c_comp int := 0;
  c_withdraw int := 0; c_floor int := 0; c_funds int := 0; c_err int := 0;
  c_clamp int := 0; c_unfunded int := 0;
  c_pending int := 0; c_full int := 0; c_budget int := 0;
  v_stage text := 'setup';
  v_stars numeric; v_sum_stars numeric := 0;
begin
  if not public.is_staff_admin() then raise exception 'not_admin' using errcode = '42501'; end if;
  select * into s from public.demo_settings where id = 1;
  if not s.demo_on then raise exception 'demo_off' using errcode = '22023'; end if;
  -- خطوات الإدارة (نشر مراجعة، إنشاء طلب، حالة مسابقة) بتتنفّذ بحساب إدارة الموقع الحقيقي
  select uid into v_admin from public.admin_config where id = 1 and uid is not null;
  if v_admin is null then raise exception 'no_site_admin' using errcode = '22023'; end if;
  v_site := public.demo_site_id();

  perform setseed(least(0.999999, greatest(-0.999999, (s.seed % 1000000)::float8 / 1000000.0)));
  v_to := least(coalesce(p_to, s.sim_days), s.sim_days);

  if coalesce(p_wipe, true) then
    perform public.demo_wipe_activity();
  end if;

  select count(*) into v_n from public.demo_accounts where is_demo and kind = 'user';
  select array_agg(user_id order by user_id) into v_writers from public.demo_accounts where is_demo and role = 'writer';
  select array_agg(user_id order by user_id) into v_paid    from public.demo_accounts where is_demo and role = 'paid_reader';
  -- القرّاء بأجر النشِطين: ٨٠ حسابًا بيدخلوا الكتب فعلًا
  v_paid := v_paid[1:least(50, array_length(v_paid, 1))];
  select array_agg(user_id order by user_id) into v_readers from public.demo_accounts where is_demo and role = 'reader';
  select array_agg(user_id order by user_id) into v_proofs  from public.demo_accounts where is_demo and role = 'proofreader';
  select array_agg(user_id order by user_id) into v_designs from public.demo_accounts where is_demo and role = 'designer';
  select array_agg(id order by id) into v_novels from (select id from public.novels where hidden = false limit 400) x;
  select array_agg(id order by id) into v_quotes from (select id from public.quotes where hidden = false) x;

  select rate_piasters, site_share_pct, completion_fee_piasters into v_rate, v_share_pct, v_fee
    from public.paid_reading_settings where id = 1;
  select open into v_open_before from public.paid_reading_settings where id = 1;
  update public.paid_reading_settings set open = true where id = 1;

  -- ---------- قبل الشهر: الكتّاب بيملّوا محافظهم من البنك التجريبي ----------
  if coalesce(p_wipe, true) then
  update public.demo_moves set sim_day = 0 where sim_day is null;

  -- أعمال «اقرأ وقيم» تجريبية باعتماد الإدارة (المسار الحقيقي)
  for i in 1 .. 10 loop
    v_writer := v_writers[1 + floor(random() * array_length(v_writers, 1))::int];
    insert into public.reading_works (user_id, author_name, work_title, work_type, word_count, printed, email, status)
    select v_writer, coalesce(x.display_name, 'كاتب'), 'عمل تجريبي ' || i, 'رواية', 40000 + i * 3000, 'no',
           'demo' || i || '@demo.egyptos.press', 'pending'
      from (select display_name from public.profiles where id = v_writer) x
    on conflict do nothing;
  end loop;
  perform public.demo_act(v_admin);
  for v_uid in select id from public.reading_works where user_id = any(v_writers) and status = 'pending' loop
    begin
      perform public.admin_reading_set_status(v_uid, 'approved', null);
    exception when others then perform public.demo_err(v_day, v_stage, sqlerrm); end;
  end loop;
  end if;

  -- ---------- الشهر ----------
  for v_day in greatest(1, coalesce(p_from, 1)) .. v_to loop
    d0  := clock_timestamp();
    dts := (s.sim_start + (v_day - 1))::timestamptz + interval '10 hours';

    -- زيارات اليوم: ٣٥٪ من الحسابات
    v_stage := 'visits';
    for i in 1 .. greatest(1, (v_n * 0.35)::int) loop
      v_uid := v_paid[1 + floor(random() * array_length(v_paid, 1))::int];
      if random() < 0.5 then v_uid := v_readers[1 + floor(random() * array_length(v_readers, 1))::int]; end if;
      perform public.demo_act(v_uid);
      begin
        perform public.role_reader_visit();
        c_visit := c_visit + 1;
      exception when others then c_err := c_err + 1; perform public.demo_err(v_day, v_stage, sqlerrm); end;
    end loop;

    -- مراجعات كتب: ١٢ في اليوم
    v_stage := 'reviews';
    -- ، و٧٠٪ منها بتتنشر بالإدارة
    for i in 1 .. 12 loop
      v_uid := v_readers[1 + floor(random() * array_length(v_readers, 1))::int];
      perform public.demo_act(v_uid);
      begin
        perform public.submit_review(
          v_novels[1 + floor(random() * array_length(v_novels, 1))::int],
          1 + floor(random() * 5)::int,
          'مراجعة تجريبية قصيرة رقم ' || i || ' لليوم ' || v_day || ' — رأي القارئ في العمل.',
          null, null, null);
        c_review := c_review + 1;
      exception when others then c_err := c_err + 1; perform public.demo_err(v_day, v_stage, sqlerrm); end;
    end loop;
    if v_day % 2 = 0 then
      perform public.demo_act(v_admin);
      for v_uid in select user_id from public.reviews where user_id = any(v_readers)
                     and status = 'pending' and created_at = now() limit 8 loop
        begin
          perform public.admin_set_review((select id from public.reviews where user_id = v_uid and status='pending' and created_at = now() limit 1), 'published');
          c_publish := c_publish + 1;
        exception when others then c_err := c_err + 1; perform public.demo_err(v_day, v_stage, sqlerrm); end;
      end loop;
    end if;

    -- تقييم كتب «اقرأ وقيم» بالنجوم
    v_stage := 'ratings';
    for i in 1 .. 8 loop
      v_uid := v_readers[1 + floor(random() * array_length(v_readers, 1))::int];
      begin
        insert into public.reading_work_ratings (work_id, user_id, stars, review)
        select w.id, v_uid, 1 + floor(random() * 5)::int, 'تقييم تجريبي'
          from public.reading_works w
         where w.status = 'approved' and not exists (
                 select 1 from public.reading_work_ratings r where r.work_id = w.id and r.user_id = v_uid)
         order by random() limit 1;
        c_rate := c_rate + 1;
      exception when others then c_err := c_err + 1; perform public.demo_err(v_day, v_stage, sqlerrm); end;
    end loop;

    -- إعجاب بالاقتباسات
    v_stage := 'likes';
    for i in 1 .. 20 loop
      v_uid := v_readers[1 + floor(random() * array_length(v_readers, 1))::int];
      perform public.demo_act(v_uid);
      begin
        perform public.quote_vote(v_quotes[1 + floor(random() * array_length(v_quotes, 1))::int], 1::smallint);
        c_like := c_like + 1;
      exception when others then c_err := c_err + 1; perform public.demo_err(v_day, v_stage, sqlerrm); end;
    end loop;

    -- اشتراك جديد: كتاب واحد في اليوم من كاتب عنده رصيد
    v_stage := 'subs';
    if v_day <= 28 then
      for i in 1 .. 3 loop
        v_writer := v_writers[1 + floor(random() * array_length(v_writers, 1))::int];
        select wallet_piasters into v_wallet from public.demo_accounts where user_id = v_writer;
        v_pages  := 250 + floor(random() * 200)::int;
        v_wanted := 3 + floor(random() * 4)::int;
        v_min    := public.paid_reading_min_days(v_pages);
        v_budget := public.paid_reading_counted_pages(v_pages) * v_wanted * v_rate
                    + v_wanted * v_fee + floor(random() * 3000)::int;
        v_days   := v_min + floor(random() * 3)::int;
        perform public.demo_act(v_writer);
        -- الكاتب بيملّي محفظته من البنك التجريبي قبل ما يحجز
        begin
          if coalesce(v_wallet, 0) < v_budget then
            perform public.demo_deposit(v_budget - coalesce(v_wallet, 0));
          end if;
        exception when others then c_unfunded := c_unfunded + 1; continue; end;
        begin
          v_book := public.paid_reading_create('كتاب تجريبي ' || v_day || '-' || i, v_pages, v_wanted, v_budget, v_days, array['review']);
        exception when others then v_book := null; c_err := c_err + 1; perform public.demo_err(v_day, 'create_book', sqlerrm); end;
        if v_book is null then continue; end if;
        -- الحجز الكامل لحظة الاشتراك
        update public.demo_accounts set wallet_piasters = wallet_piasters - v_budget where user_id = v_writer;
        perform public.demo_move((select id from public.demo_accounts where user_id = v_writer), 'wallet', -v_budget, 'budget_freeze', v_book::text, v_day);
        insert into public.demo_holds (book_id, writer_user, amount_piasters, is_demo)
        values (v_book, v_writer, v_budget, true);
        -- الموقع نفسه ما بيسجّلش تاريخ بداية، فبنكتبه هنا ونقولها في التقرير
        update public.paid_reading_books
           set starts_at = dts, created_at = dts, ends_at = dts + make_interval(days => v_days), is_demo = true
         where id = v_book;
        c_subs := c_subs + 1;
        exit;
      end loop;
    end if;

    -- انضمام قرّاء + قراءة الصفحات
    v_stage := 'reading';
    for b in select * from public.paid_reading_books where is_demo and status = 'open' order by created_at loop
      -- انضمام
      if v_day > 1 and (select count(*) from public.paid_reading_participants where book_id = b.id) < b.readers_wanted then
        for i in 1 .. 2 loop
          v_uid := v_paid[1 + floor(random() * array_length(v_paid, 1))::int];
          if exists (select 1 from public.paid_reading_participants where book_id = b.id and reader_id = v_uid) then continue; end if;
          perform public.demo_act(v_uid);
          begin
            perform public.paid_reading_join(b.id);
            c_join := c_join + 1;
          exception when others then
            if sqlerrm ilike '%full%' then c_full := c_full + 1;
            else c_err := c_err + 1; perform public.demo_err(v_day, v_stage, sqlerrm); end if;
          end;
        end loop;
      end if;
      -- قراءة: كل قارئ بيقرأ من ٣٠ لـ ٨٠ صفحة في اليوم
      for v_part in select * from public.paid_reading_participants where book_id = b.id and pages_read < b.pages loop
        perform public.demo_act(v_part.reader_id);
        v_pg := v_part.pages_read + 1;
        for i in 1 .. (30 + floor(random() * 50)::int) loop
          if v_pg > b.pages then exit; end if;
          begin
            if random() < 0.06 then
              -- صفحة اتقلبت قبل ٧٠ ثانية: ما بتتحسبش، والقارئ رجع لها تاني
              perform public.paid_reading_page_seen(b.id, v_pg, 45);
              c_short := c_short + 1;
            else
              v_res := public.paid_reading_page_seen(b.id, v_pg, 70);
              if (v_res->>'reason') = 'budget' then c_budget := c_budget + 1; exit; end if;
              v_pg := v_pg + 1;
              c_pages := c_pages + 1;
            end if;
          exception when others then c_err := c_err + 1; perform public.demo_err(v_day, v_stage, sqlerrm); exit; end;
        end loop;
        -- التقييم = الإتمام
        select pages_read into v_counted from public.paid_reading_participants where id = v_part.id;
        if v_counted >= b.pages then
          c_finish := c_finish + 1;
          if random() < 0.8 then
            begin
              perform public.paid_reading_submit_evaluation(b.id,
                jsonb_build_object('q1', 60 + floor(random() * 41)::int, 'q2', 60 + floor(random() * 41)::int,
                                   'q3', 60 + floor(random() * 41)::int, 'q4', 60 + floor(random() * 41)::int,
                                   'q5', 60 + floor(random() * 41)::int));
              c_eval := c_eval + 1;
            exception when others then c_err := c_err + 1; perform public.demo_err(v_day, v_stage, sqlerrm); end;
            -- الفلوس بتتحرك بس لو التقييم اتسجّل فعلًا
            if exists (select 1 from public.paid_reading_evaluations where book_id = b.id and reader_id = v_part.reader_id) then
              select * into v_hold from public.demo_holds where book_id = b.id for update;
              v_counted   := public.paid_reading_counted_pages(v_counted);
              v_page_money := v_counted * v_rate;
              if v_hold.spent_piasters + v_hold.fees_piasters + v_page_money + v_fee > v_hold.amount_piasters then
                v_page_money := greatest(v_hold.amount_piasters - v_hold.spent_piasters - v_hold.fees_piasters - v_fee, 0);
                c_clamp := c_clamp + 1;
              end if;
              v_site_money   := round(v_page_money * v_share_pct / 100.0);
              v_reader_money := v_page_money - v_site_money;
              update public.demo_accounts set wallet_piasters = wallet_piasters + v_reader_money
               where user_id = v_part.reader_id;
              perform public.demo_move((select id from public.demo_accounts where user_id = v_part.reader_id),
                                       'wallet', v_reader_money, 'page_earning', b.id::text, v_day);
              perform public.demo_credit_site(v_site_money, 'page_share', b.id::text, v_day);
              perform public.demo_credit_site(v_fee, 'completion_fee', b.id::text, v_day);
              update public.demo_holds
                 set spent_piasters = spent_piasters + v_page_money,
                     fees_piasters  = fees_piasters + v_fee
               where book_id = b.id;
            end if;
          end if;
        end if;
      end loop;
    end loop;

    -- إيقاف الكتب اللي عدّت المدة الدنيا: الباقي بيرجع للكاتب
    for b in select * from public.paid_reading_books where is_demo and status = 'open' loop
      v_min := public.paid_reading_min_days(b.pages);
      if (b.starts_at + make_interval(days => greatest(b.days, v_min))) <= dts + interval '1 day' then
        perform public.demo_act(b.owner_id);
        begin
          perform public.paid_reading_stop(b.id);
          c_stop := c_stop + 1;
        exception when others then perform public.demo_err(v_day, v_stage, sqlerrm); end;
        select * into v_hold from public.demo_holds where book_id = b.id for update;
        if v_hold.book_id is not null and v_hold.closed_at is null then
          v_res := jsonb_build_object('released',
            greatest(v_hold.amount_piasters - v_hold.spent_piasters - v_hold.fees_piasters, 0));
          update public.demo_accounts
             set wallet_piasters = wallet_piasters + (v_res->>'released')::int
           where user_id = v_hold.writer_user;
          perform public.demo_move((select id from public.demo_accounts where user_id = v_hold.writer_user),
                                   'wallet', (v_res->>'released')::int, 'budget_release', b.id::text, v_day);
          update public.demo_holds
             set released_piasters = (v_res->>'released')::int, closed_at = dts
           where book_id = b.id;
        end if;
      end if;
    end loop;

    -- طلب تدقيق لغوي: يوم بعد يوم
    v_stage := 'proof';
    if v_day % 2 = 0 then
      v_writer := v_writers[1 + floor(random() * array_length(v_writers, 1))::int];
      v_words  := 1200 + floor(random() * 2800)::int;
      perform public.demo_act(v_writer);
      begin
        select wallet_piasters into v_wallet from public.demo_accounts where user_id = v_writer;
        if v_wallet < ceil(greatest(v_words * 10, 10000) * 1.14) then
          perform public.demo_deposit(ceil(greatest(v_words * 10, 10000) * 1.14)::int - v_wallet);
        end if;
        insert into public.works (owner_id, title, kind, author_name)
        values (v_writer, 'عمل تدقيق تجريبي ' || v_day, 'novel', 'كاتب تجريبي') returning id into v_work;
        insert into public.chapters (work_id, owner_id, title, body, position, word_count, char_count)
        values (v_work, v_writer, 'فصل تجريبي', repeat('كلمة ', v_words), 1, v_words, v_words * 6);
        select to_jsonb(x) into v_res from public.request_service('proofreading', v_work, array[]::uuid[], null, null, 'طلب تجريبي', null) x;
        v_req := (v_res->>'request_id')::uuid;
        update public.proof_requests set is_demo = true, created_at = dts where id = v_req;
        update public.demo_accounts set wallet_piasters = wallet_piasters - (v_res->>'client_gross')::int where user_id = v_writer;
        perform public.demo_move((select id from public.demo_accounts where user_id = v_writer),
                                 'wallet', -(v_res->>'client_gross')::int, 'service_paid', v_req::text, v_day);
        perform public.demo_act(v_admin);
        v_job := public.admin_create_job(v_req, null);
        update public.proof_jobs set is_demo = true, created_at = dts where id = v_job;
        v_staff := v_proofs[1 + floor(random() * array_length(v_proofs, 1))::int];
        perform public.demo_act(v_staff);
        perform public.staff_accept_job(v_job);
        perform public.staff_set_job_status(v_job, 'done');
        select coalesce(payout_total, 0) into v_reader_money from public.proof_jobs where id = v_job;
        perform public.demo_credit_site((v_res->>'client_gross')::int - v_reader_money, 'service_margin', v_job::text, v_day);
        update public.demo_accounts set wallet_piasters = wallet_piasters + v_reader_money where user_id = v_staff;
        perform public.demo_move((select id from public.demo_accounts where user_id = v_staff),
                                 'wallet', v_reader_money, 'service_payout', v_job::text, v_day);
        perform public.demo_act(v_writer);
        perform public.rate_job(v_job, 4);
        c_proof := c_proof + 1;
      exception when others then c_err := c_err + 1; perform public.demo_err(v_day, v_stage, sqlerrm); end;
    end if;

    -- طلب غلاف (جولة تعديل ٣٠٠ ج.م): كل ٦ أيام
    v_stage := 'cover';
    if v_day % 6 = 0 then
      v_writer := v_writers[1 + floor(random() * array_length(v_writers, 1))::int];
      perform public.demo_act(v_writer);
      begin
        select wallet_piasters into v_wallet from public.demo_accounts where user_id = v_writer;
        if v_wallet < 34200 then
          perform public.demo_deposit(34200 - v_wallet);
        end if;
        insert into public.works (owner_id, title, kind, author_name)
        values (v_writer, 'غلاف تجريبي ' || v_day, 'novel', 'كاتب تجريبي') returning id into v_work;
        select to_jsonb(x) into v_res from public.request_service('cover_revision', v_work, array[]::uuid[], null, null, 'غلاف تجريبي', null) x;
        v_req := (v_res->>'request_id')::uuid;
        update public.proof_requests set is_demo = true, created_at = dts where id = v_req;
        update public.demo_accounts set wallet_piasters = wallet_piasters - (v_res->>'client_gross')::int where user_id = v_writer;
        perform public.demo_move((select id from public.demo_accounts where user_id = v_writer),
                                 'wallet', -(v_res->>'client_gross')::int, 'service_paid', v_req::text, v_day);
        perform public.demo_act(v_admin);
        v_job := public.admin_create_job(v_req, null);
        update public.proof_jobs set is_demo = true, created_at = dts where id = v_job;
        v_staff := v_designs[1 + floor(random() * array_length(v_designs, 1))::int];
        perform public.demo_act(v_staff);
        perform public.staff_accept_job(v_job);
        perform public.staff_set_job_status(v_job, 'done');
        select coalesce(payout_total, 0) into v_reader_money from public.proof_jobs where id = v_job;
        perform public.demo_credit_site((v_res->>'client_gross')::int - v_reader_money, 'service_margin', v_job::text, v_day);
        update public.demo_accounts set wallet_piasters = wallet_piasters + v_reader_money where user_id = v_staff;
        perform public.demo_move((select id from public.demo_accounts where user_id = v_staff),
                                 'wallet', v_reader_money, 'service_payout', v_job::text, v_day);
        c_cover := c_cover + 1;
      exception when others then c_err := c_err + 1; perform public.demo_err(v_day, v_stage, sqlerrm); end;
    end if;

    -- المسابقة: ٢ دخول في اليوم
    v_stage := 'competition';
    for i in 1 .. 2 loop
      v_uid := v_writers[1 + floor(random() * array_length(v_writers, 1))::int];
      begin
        insert into public.competition_entries (user_id, author_name, work_title, word_count, category, email, status, is_demo, created_at)
        select v_uid, coalesce(x.display_name, 'كاتب'), 'مشاركة تجريبية ' || v_day || '-' || i,
               30000 + floor(random() * 40000)::int, 'روائي', 'demo@demo.egyptos.press', 'new', true, dts
          from (select display_name from public.profiles where id = v_uid) x;
        c_comp := c_comp + 1;
      exception when others then c_err := c_err + 1; perform public.demo_err(v_day, v_stage, sqlerrm); end;
    end loop;
    if v_day % 5 = 0 then
      perform public.demo_act(v_admin);
      for v_uid in select id from public.competition_entries where is_demo and status = 'new' limit 3 loop
        begin
          perform public.admin_competition_set_status(v_uid, 'read');
        exception when others then perform public.demo_err(v_day, v_stage, sqlerrm); end;
      end loop;
    end if;

    -- السحب: ٤ محاولات في اليوم
    v_stage := 'withdraw';
    for i in 1 .. 6 loop
      -- اللي عنده رصيد بيسحب، واللي ماعندوش بيجرّب ويترفض
      v_uid := null;
      if random() < 0.6 then
        select user_id into v_uid from public.demo_accounts
         where is_demo and kind = 'user' and wallet_piasters >= 10000 order by random() limit 1;
      end if;
      if v_uid is null then
        v_uid := v_paid[1 + floor(random() * array_length(v_paid, 1))::int];
        if random() < 0.4 then v_uid := v_writers[1 + floor(random() * array_length(v_writers, 1))::int]; end if;
      end if;
      perform public.demo_act(v_uid);
      begin
        select wallet_piasters into v_wallet from public.demo_accounts where user_id = v_uid;
        v_res := case
          when random() < 0.35 then public.demo_withdraw(2000 + floor(random() * 7000)::int)
          when coalesce(v_wallet, 0) >= 10000 then
            public.demo_withdraw(10000 + floor(random() * least(greatest(v_wallet - 10000, 0), 50000))::int)
          else public.demo_withdraw(90000 + floor(random() * 50000)::int) end;
        if (v_res->>'ok')::boolean is true then c_withdraw := c_withdraw + 1;
        elsif v_res->>'reason' = 'below_floor' then c_floor := c_floor + 1;
        else c_funds := c_funds + 1; end if;
      exception when others then c_err := c_err + 1; perform public.demo_err(v_day, v_stage, sqlerrm); end;
    end loop;
    update public.demo_withdrawals set sim_day = v_day, created_at = dts where sim_day is null;
    update public.demo_moves set sim_day = v_day, created_at = dts where sim_day is null;

    -- ختم تواريخ اليوم على الصفوف اللي اتكتبت دلوقتي
    update public.paid_reading_pages        set read_at = dts, is_demo = true     where read_at = now();
    update public.paid_reading_participants set joined_at = dts, is_demo = true   where joined_at = now();
    update public.paid_reading_evaluations  set submitted_at = dts, is_demo = true where submitted_at = now();
    update public.reviews                   set created_at = dts                   where created_at = now();
    update public.reading_work_ratings      set created_at = dts                   where created_at = now();
  end loop;

  update public.paid_reading_settings set open = v_open_before where id = 1;

  return jsonb_build_object(
    'days', v_to - greatest(1, coalesce(p_from, 1)) + 1, 'from', p_from, 'to', v_to, 'visits', c_visit, 'reviews', c_review, 'reviews_published', c_publish,
    'ratings', c_rate, 'likes', c_like, 'subscriptions', c_subs, 'joins', c_join,
    'pages_counted', c_pages, 'short_page_attempts', c_short, 'finished', c_finish,
    'evaluations', c_eval, 'stopped', c_stop, 'proofreading_orders', c_proof, 'cover_orders', c_cover,
    'competition_entries', c_comp, 'withdrawals_paid', c_withdraw,
    'withdrawals_blocked_floor', c_floor, 'withdrawals_blocked_funds', c_funds,
    'budget_clamped', c_clamp, 'unfunded_subscriptions', c_unfunded, 'errors', c_err, 'join_full', c_full, 'budget_stops', c_budget
  );
end $$;

grant execute on function public.demo_simulate() to authenticated;
