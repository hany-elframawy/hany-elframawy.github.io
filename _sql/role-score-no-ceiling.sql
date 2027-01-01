-- النقاط بقت رقم بلا سقف: ١٠٠ مش حد. الانحدار زي ما هو (−١ كل ١٠ أيام، والأرضية ٠).
alter table public.role_ratings drop constraint if exists role_ratings_score_check;
alter table public.role_ratings add constraint role_ratings_score_check check (score >= 0);

-- الدرجات مالهاش معنى بعد ما اتشالت من الواجهة: العمود فضل للتاريخ، ومش بيتكتب فيه حاجة.
alter table public.role_ratings alter column degree drop default;
alter table public.role_ratings alter column degree drop not null;
update public.role_ratings set degree = null where degree is not null;

drop function if exists public.role_degree(numeric);
