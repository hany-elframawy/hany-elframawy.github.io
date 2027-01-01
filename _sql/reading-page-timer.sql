-- القراءة: الصفحة بتتحسب بعد ٧٠ ثانية على الشاشة، والموضع بيتحفظ، ومفيش حد أدنى لعدد الصفحات
alter table public.paid_reading_settings add column if not exists page_seconds integer not null default 70;
alter table public.paid_reading_participants add column if not exists last_page integer not null default 1;
alter table public.paid_reading_participants add column if not exists last_seen_at timestamptz;

create or replace function public.paid_reading_reader_state(p_book uuid)
returns jsonb language plpgsql stable security definer set search_path to ''
as $$
declare
  b public.paid_reading_books;
  s public.paid_reading_settings;
  p public.paid_reading_participants;
begin
  if auth.uid() is null then raise exception 'sign_in' using errcode = '28000'; end if;
  select * into b from public.paid_reading_books where id = p_book;
  if b.id is null then raise exception 'not_found' using errcode = '22023'; end if;
  select * into s from public.paid_reading_settings where id = 1;
  select * into p from public.paid_reading_participants where book_id = p_book and reader_id = auth.uid();
  return jsonb_build_object(
    'book_id', b.id,
    'title', b.title,
    'pages', b.pages,
    'status', b.status,
    'joined', p.id is not null,
    'last_page', coalesce(p.last_page, 1),
    'pages_read', coalesce(p.pages_read, 0),
    'page_seconds', s.page_seconds,
    'free_pages', s.free_pages
  );
end $$;

create or replace function public.paid_reading_save_position(p_book uuid, p_page integer)
returns jsonb language plpgsql security definer set search_path to ''
as $$
declare
  b public.paid_reading_books;
  v_page int;
begin
  if auth.uid() is null then raise exception 'sign_in' using errcode = '28000'; end if;
  select * into b from public.paid_reading_books where id = p_book;
  if b.id is null then raise exception 'not_found' using errcode = '22023'; end if;
  v_page := least(greatest(coalesce(p_page, 1), 1), b.pages);
  update public.paid_reading_participants
     set last_page = v_page, last_seen_at = now()
   where book_id = p_book and reader_id = auth.uid();
  return jsonb_build_object('last_page', v_page);
end $$;

create or replace function public.paid_reading_page_seen(p_book uuid, p_page integer, p_seconds integer)
returns jsonb language plpgsql security definer set search_path to ''
as $$
declare
  b public.paid_reading_books;
  s public.paid_reading_settings;
  v_uid uuid := auth.uid();
  v_page int;
  v_added int := 0;
  v_total int;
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
    update public.paid_reading_participants set last_page = v_page, last_seen_at = now()
      where book_id = p_book and reader_id = v_uid;
    select pages_read into v_total from public.paid_reading_participants where book_id = p_book and reader_id = v_uid;
    return jsonb_build_object('counted', false, 'reason', 'short', 'need', s.page_seconds,
                              'pages_read', coalesce(v_total,0), 'pages', b.pages, 'last_page', v_page);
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

grant execute on function public.paid_reading_reader_state(uuid) to authenticated;
grant execute on function public.paid_reading_save_position(uuid, integer) to authenticated;
grant execute on function public.paid_reading_page_seen(uuid, integer, integer) to authenticated;

-- الإعدادات: نضيف ثواني الصفحة
create or replace function public.pr_set_settings(
  p_rate_piasters integer, p_site_share_pct numeric, p_completion_fee_piasters integer,
  p_withdraw_floor_piasters integer, p_min_days integer, p_pages_per_day integer,
  p_baseline_pages integer, p_base_days integer, p_free_pages integer, p_page_seconds integer
) returns void language plpgsql security definer set search_path to ''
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
    base_days = greatest(coalesce(p_base_days, base_days), 1),
    free_pages = greatest(coalesce(p_free_pages, free_pages), 0),
    page_seconds = greatest(coalesce(p_page_seconds, page_seconds), 1)
  where id = 1;
end $$;

drop function if exists public.pr_set_settings(integer, numeric, integer, integer, integer, integer, integer, integer, integer);
grant execute on function public.pr_set_settings(integer, numeric, integer, integer, integer, integer, integer, integer, integer, integer) to authenticated;
