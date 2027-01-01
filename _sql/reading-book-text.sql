-- نصّ العمل: صاحب الكتاب يرفع نصّه عند فتح العمل، والصفحات تتقسّم من النصّ نفسه.
-- النصّ لا يُقرأ إلا لقارئ انضمّ للكتاب، ولا يُخزَّن في صفحة الويب.

create table if not exists public.paid_reading_book_pages (
  book_id uuid not null references public.paid_reading_books(id) on delete cascade,
  page_no int  not null check (page_no >= 1),
  body    text not null,
  primary key (book_id, page_no)
);

alter table public.paid_reading_book_pages enable row level security;
revoke all on public.paid_reading_book_pages from anon, authenticated;

-- تقسيم النصّ إلى صفحات: كل صفحة حوالى ٢٦٠ كلمة، ولا تتعدّى ٣٠٠ كلمة.
-- الدالة داخلية، بتتنادى من paid_reading_set_text بعد التحقق من الصلاحية.
create or replace function public.pr_paginate(p_book uuid, p_text text)
returns integer
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_paras text[];
  p text;
  v_cur text := '';
  v_words int := 0;
  v_page int := 1;
  v_n int;
  c_target constant int := 260;
  c_max    constant int := 300;
begin
  delete from public.paid_reading_book_pages where book_id = p_book;
  v_paras := regexp_split_to_array(btrim(coalesce(p_text, '')), E'\n[ \t\r]*\n+');
  foreach p in array v_paras loop
    p := btrim(p);
    continue when p = '';
    v_n := coalesce(array_length(regexp_split_to_array(p, '\s+'), 1), 0);
    if v_words > 0 and v_words + v_n > c_max then
      insert into public.paid_reading_book_pages (book_id, page_no, body) values (p_book, v_page, v_cur);
      v_page := v_page + 1;
      v_cur := p;
      v_words := v_n;
    else
      v_cur := case when v_cur = '' then p else v_cur || E'\n\n' || p end;
      v_words := v_words + v_n;
    end if;
    if v_words >= c_target then
      insert into public.paid_reading_book_pages (book_id, page_no, body) values (p_book, v_page, v_cur);
      v_page := v_page + 1;
      v_cur := '';
      v_words := 0;
    end if;
  end loop;
  if btrim(coalesce(v_cur, '')) <> '' then
    insert into public.paid_reading_book_pages (book_id, page_no, body) values (p_book, v_page, v_cur);
  end if;
  update public.paid_reading_books
     set pages = greatest(1, (select count(*) from public.paid_reading_book_pages where book_id = p_book))
   where id = p_book;
  return (select count(*) from public.paid_reading_book_pages where book_id = p_book);
end $$;

revoke all on function public.pr_paginate(uuid, text) from public, anon, authenticated;

-- صاحب الكتاب يرفع نصّه. ممنوع بعد ما يبدأ أي قارئ في القراءة، لأن عدد الصفحات بيدخل في الحساب.
create or replace function public.paid_reading_set_text(p_book uuid, p_text text)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $$
declare
  b public.paid_reading_books;
  v_pages int;
  v_words int;
begin
  if auth.uid() is null then raise exception 'sign_in' using errcode = '28000'; end if;
  select * into b from public.paid_reading_books where id = p_book;
  if b.id is null then raise exception 'not_found' using errcode = '22023'; end if;
  if not (b.owner_id = auth.uid() or public.is_staff_admin()) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if btrim(coalesce(p_text, '')) = '' then raise exception 'empty' using errcode = '22023'; end if;
  if exists (select 1 from public.paid_reading_pages pp where pp.book_id = p_book) then
    raise exception 'has_reads' using errcode = '22023';
  end if;
  v_pages := public.pr_paginate(p_book, p_text);
  select coalesce(sum(array_length(regexp_split_to_array(body, '\s+'), 1)), 0) into v_words
    from public.paid_reading_book_pages where book_id = p_book;
  return jsonb_build_object('pages', v_pages, 'words', v_words);
end $$;

grant execute on function public.paid_reading_set_text(uuid, text) to authenticated;

-- صفحة واحدة لقارئ منضمّ للكتاب. غير المنضمّ لا يقرأ نصًّا.
create or replace function public.paid_reading_page_text(p_book uuid, p_page integer)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $$
declare
  b public.paid_reading_books;
  v_uid uuid := auth.uid();
  v_page int;
  v_body text;
begin
  if v_uid is null then raise exception 'sign_in' using errcode = '28000'; end if;
  select * into b from public.paid_reading_books where id = p_book;
  if b.id is null then raise exception 'not_found' using errcode = '22023'; end if;
  if not (b.owner_id = v_uid or public.is_staff_admin()
          or exists (select 1 from public.paid_reading_participants p
                      where p.book_id = p_book and p.reader_id = v_uid)) then
    raise exception 'not_joined' using errcode = '22023';
  end if;
  v_page := least(greatest(coalesce(p_page, 1), 1), b.pages);
  select body into v_body from public.paid_reading_book_pages where book_id = p_book and page_no = v_page;
  return jsonb_build_object('page_no', v_page, 'pages', b.pages,
                            'body', coalesce(v_body, ''),
                            'has_text', v_body is not null);
end $$;

grant execute on function public.paid_reading_page_text(uuid, integer) to authenticated;
