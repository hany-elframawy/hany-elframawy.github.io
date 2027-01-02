-- كل حساب مسجّل يفتح البنك التجريبي أول مرة: الحساب بيتعمل لوحده برصيد البداية،
-- وبعد كده demo_state بيلاقيه. مفيش حساب بيتعمل لغير المسجّل.
create or replace function public.demo_ensure_account()
returns public.demo_accounts
language plpgsql security definer set search_path = ''
as $$
declare
  s public.demo_settings;
  a public.demo_accounts;
begin
  if auth.uid() is null then
    raise exception 'sign_in' using errcode = '28000';
  end if;

  select * into a from public.demo_accounts where user_id = auth.uid() and kind = 'user';
  if a.id is not null then return a; end if;

  select * into s from public.demo_settings where id = 1;

  insert into public.demo_accounts (user_id, kind, role, bank_piasters, wallet_piasters, is_demo)
  values (auth.uid(), 'user', 'reader', coalesce(s.start_bank_piasters, 100000), 0, true)
  on conflict (user_id) do nothing
  returning * into a;

  if a.id is null then
    select * into a from public.demo_accounts where user_id = auth.uid() and kind = 'user';
    return a;
  end if;

  insert into public.demo_moves (account_id, side, amount_piasters, kind, ref, sim_day, note)
  values (a.id, 'bank', a.bank_piasters, 'seed', 'seed', 0, 'رصيد البداية');

  return a;
end $$;

revoke all on function public.demo_ensure_account() from public, anon;
grant execute on function public.demo_ensure_account() to authenticated;

-- demo_state بقى بينشئ الحساب قبل ما يقرأه
create or replace function public.demo_state()
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  s public.demo_settings;
  a public.demo_accounts;
  v_pending int := 0; v_avail int := 0; v_done int := 0;
  v_moves jsonb;
begin
  if auth.uid() is null then raise exception 'sign_in' using errcode = '28000'; end if;
  select * into s from public.demo_settings where id = 1;

  select * into a from public.demo_accounts where user_id = auth.uid() and kind = 'user';
  if a.id is null then
    a := public.demo_ensure_account();
  end if;

  select coalesce(max(pending_piasters), 0), coalesce(max(available_piasters), 0), coalesce(max(completed_books), 0)
    into v_pending, v_avail, v_done
    from public.paid_reading_balance() where reader_id = auth.uid();

  select coalesce(jsonb_agg(jsonb_build_object(
           'side', m.side, 'amount', m.amount_piasters, 'kind', m.kind,
           'day', m.sim_day, 'at', m.created_at, 'note', m.note, 'is_demo', m.is_demo)
         order by m.id desc), '[]'::jsonb)
    into v_moves
    from (select * from public.demo_moves where account_id = a.id order by id desc limit 40) m;

  return jsonb_build_object(
    'account', true,
    'demo_on', s.demo_on,
    'is_demo', true,
    'role', a.role,
    'bank_piasters', a.bank_piasters,
    'wallet_piasters', a.wallet_piasters,
    'earned_available_piasters', v_avail,
    'pending_piasters', v_pending,
    'completed_books', v_done,
    'withdraw_floor_piasters', (select withdraw_floor_piasters from public.paid_reading_settings where id = 1),
    'moves', v_moves
  );
end $$;
