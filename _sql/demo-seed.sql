-- ============================================================
-- زرع ١٠٠٠ حساب تجريبي + حساب مشرف للتجربة، وكلهم عليهم is_demo.
-- كل حساب يبدأ بـ ١٠٠٠ ج.م في البنك التجريبي.
-- المسح: public.demo_reset() — بيمسح التجربة كلها ويسيب الجداول الحقيقية زي ما هي.
-- ============================================================

create or replace function public.demo_seed(p_accounts int default null, p_password text default null)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  s public.demo_settings;
  n int;
  i int;
  v_role text;
  v_uid uuid;
  v_email text;
  v_name text;
  v_first text;
  v_family text;
  v_pw text;
  v_firsts text[] := array['أحمد','محمود','مصطفى','سارة','منى','خالد','ياسمين','عمر','هدى','طارق',
                            'نور','رامي','سلمى','حسام','دينا','كريم','أمل','شريف','رنا','وليد'];
  v_families text[] := array['عبد الله','السيد','فؤاد','حسن','إبراهيم','صابر','منصور','رشدي','عادل','فتحي'];
begin
  if not public.is_staff_admin() then raise exception 'not_admin' using errcode = '42501'; end if;
  select * into s from public.demo_settings where id = 1;
  if exists (select 1 from public.demo_accounts where is_demo and kind = 'user') then
    return jsonb_build_object('seeded', false, 'existing',
      (select count(*) from public.demo_accounts where is_demo and kind = 'user'));
  end if;
  n := coalesce(p_accounts, s.accounts_wanted);
  v_pw := coalesce(nullif(btrim(coalesce(p_password, '')), ''), s.demo_password, 'Demo-2027-egyptos');
  update public.demo_settings set demo_password = v_pw, accounts_wanted = n, updated_at = now() where id = 1;

  for i in 1 .. n loop
    v_role := case
      when i <= (n * 0.48) then 'reader'
      when i <= (n * 0.78) then 'paid_reader'
      when i <= (n * 0.93) then 'writer'
      when i <= (n * 0.97) then 'competitor'
      when i <= (n * 0.99) then 'proofreader'
      else 'designer' end;
    v_uid   := gen_random_uuid();
    v_email := 'demo' || lpad(i::text, 4, '0') || '@demo.egyptos.press';
    v_first := v_firsts[1 + floor(random() * array_length(v_firsts, 1))::int];
    v_family := v_families[1 + floor(random() * array_length(v_families, 1))::int];
    v_name := v_first || ' ' || v_family;

    insert into auth.users (
      instance_id, id, aud, role, email, encrypted_password,
      email_confirmed_at, created_at, updated_at,
      raw_app_meta_data, raw_user_meta_data, is_sso_user, is_anonymous
    ) values (
      '00000000-0000-0000-0000-000000000000', v_uid, 'authenticated', 'authenticated', v_email,
      extensions.crypt(v_pw, extensions.gen_salt('bf')), now(), now(), now(),
      jsonb_build_object('provider', 'email', 'providers', array['email']),
      jsonb_build_object('demo', true, 'display_name', v_name),
      false, false
    );
    insert into auth.identities (id, user_id, identity_data, provider, provider_id, last_sign_in_at, created_at, updated_at)
    values (gen_random_uuid(), v_uid,
            jsonb_build_object('sub', v_uid::text, 'email', v_email, 'email_verified', true),
            'email', v_email, now(), now(), now());

    insert into public.demo_accounts (user_id, kind, role, bank_piasters, wallet_piasters, is_demo)
    values (v_uid, 'user', v_role, s.start_bank_piasters, 0, true);
    perform public.demo_move((select id from public.demo_accounts where user_id = v_uid), 'bank',
                             s.start_bank_piasters, 'seed', null, 0);

    insert into public.role_ratings (user_id, role)
    values (v_uid, case when v_role in ('reader', 'paid_reader', 'writer', 'competitor') then v_role else 'reader' end)
    on conflict do nothing;
    if v_role = 'writer' or v_role = 'competitor' then
      insert into public.role_ratings (user_id, role) values (v_uid, 'reader') on conflict do nothing;
    end if;
    if v_role in ('proofreader', 'designer') then
      insert into public.staff (user_id, roles, display_name, active)
      values (v_uid, array[v_role], v_name, true)
      on conflict (user_id) do update set roles = excluded.roles, active = true;
    end if;
  end loop;

  -- مشرف التجربة: بيشوف حساب الموقع ويشغّل المحاكاة من المتصفح
  v_uid := gen_random_uuid();
  insert into auth.users (
    instance_id, id, aud, role, email, encrypted_password,
    email_confirmed_at, created_at, updated_at, raw_app_meta_data, raw_user_meta_data, is_sso_user, is_anonymous
  ) values (
    '00000000-0000-0000-0000-000000000000', v_uid, 'authenticated', 'authenticated',
    'demo-admin@demo.egyptos.press', extensions.crypt(v_pw, extensions.gen_salt('bf')), now(), now(), now(),
    jsonb_build_object('provider', 'email', 'providers', array['email']),
    jsonb_build_object('demo', true, 'display_name', 'مشرف التجربة'), false, false
  );
  insert into auth.identities (id, user_id, identity_data, provider, provider_id, last_sign_in_at, created_at, updated_at)
  values (gen_random_uuid(), v_uid,
          jsonb_build_object('sub', v_uid::text, 'email', 'demo-admin@demo.egyptos.press', 'email_verified', true),
          'email', 'demo-admin@demo.egyptos.press', now(), now(), now());
  insert into public.demo_accounts (user_id, kind, role, bank_piasters, wallet_piasters, is_demo)
  values (v_uid, 'user', 'admin', s.start_bank_piasters, 0, true);
  perform public.demo_move((select id from public.demo_accounts where user_id = v_uid), 'bank',
                           s.start_bank_piasters, 'seed', null, 0);
  insert into public.staff (user_id, roles, display_name, active)
  values (v_uid, array['admin'], 'مشرف التجربة', true)
  on conflict (user_id) do update set roles = excluded.roles, active = true;

  return jsonb_build_object(
    'seeded', true, 'accounts', n, 'admin_email', 'demo-admin@demo.egyptos.press',
    'bank_each_piasters', s.start_bank_piasters,
    'total_bank_piasters', (select sum(bank_piasters) from public.demo_accounts where is_demo and kind = 'user')
  );
end $$;

grant execute on function public.demo_seed(int, text) to authenticated;

-- ---------- المسح الكامل: كل صف تجريبي يمشي، والحقيقي ما يتلمسش ----------
create or replace function public.demo_reset()
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v_users uuid[];
  v_books uuid[];
  v_works uuid[];
  v_reqs uuid[];
  v_site uuid;
  v_n int;
begin
  if not public.is_staff_admin() then raise exception 'not_admin' using errcode = '42501'; end if;
  v_users := array(select user_id from public.demo_accounts where is_demo and user_id is not null);
  v_books := array(select id from public.paid_reading_books where is_demo);
  v_works := array(select id from public.works where owner_id = any(v_users));
  v_reqs  := array(select id from public.proof_requests where is_demo);
  v_site  := public.demo_site_id();
  v_n     := coalesce(array_length(v_users, 1), 0);

  -- القراءة بمقابل
  delete from public.paid_reading_pages where is_demo or book_id = any(v_books);
  delete from public.paid_reading_evaluations where is_demo or book_id = any(v_books);
  delete from public.paid_reading_participants where is_demo or book_id = any(v_books);
  delete from public.paid_reading_settlements where book_id = any(v_books);
  delete from public.paid_reading_book_pages where book_id = any(v_books);
  delete from public.paid_reading_withdrawals where is_demo;
  delete from public.paid_reading_books where is_demo;

  -- الخدمات والمسابقة والتقييمات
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
  delete from public.role_ratings where user_id = any(v_users);
  delete from public.notifications where user_id = any(v_users);
  delete from public.chapters where owner_id = any(v_users) or work_id = any(v_works);
  delete from public.works where owner_id = any(v_users);
  delete from public.staff where user_id = any(v_users);

  -- البنك التجريبي
  delete from public.demo_withdrawals;
  delete from public.demo_holds;
  delete from public.demo_moves;
  delete from public.demo_accounts where is_demo and kind = 'user';
  update public.demo_accounts set bank_piasters = 0, wallet_piasters = 0 where id = v_site;
  update public.demo_settings set demo_password = null, updated_at = now() where id = 1;

  -- الحسابات نفسها (الحذف بيتسحب معاه أي صف تابع)
  if v_n > 0 then
    delete from auth.identities where user_id = any(v_users);
    delete from auth.users where id = any(v_users);
  end if;

  return jsonb_build_object('reset', true, 'users_removed', v_n, 'books_removed', coalesce(array_length(v_books, 1), 0),
                            'demo_users_left', (select count(*) from public.demo_accounts where is_demo and kind = 'user'));
end $$;

grant execute on function public.demo_reset() to authenticated;
