-- طلب الخدمة كان بيتعمل في proof_requests وما كانش بيبان في قائمة أعمال الكاتب،
-- لأن my_author_jobs كانت بتقرأ proof_jobs بس. بقت تجمع الاتنين:
-- الشغل اللي اتسند (proof_jobs) + الطلبات اللي لسه مستنية (proof_requests).
drop function if exists public.my_author_jobs();
create or replace function public.my_author_jobs()
returns table (id uuid, request_id uuid, work_id uuid, service text, work_title text, word_count int, status text, currency text,
               client_price_per_word int, client_total int, client_vat int, client_gross int,
               due_at timestamptz, stars int,
               rating_source text, proofreader_name text,
               created_at timestamptz, completed_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select j.id, j.request_id, j.work_id, j.service, coalesce(w.title, ''),
         j.word_count, j.status, j.currency, j.client_price_per_word,
         j.client_total, j.client_vat, j.client_gross,
         j.due_at, r.stars, r.source,
         coalesce(p.display_name, ''),
         j.created_at, j.completed_at
    from public.proof_jobs j
    left join public.works w on w.id = j.work_id
    left join public.job_ratings r on r.job_id = j.id
    left join public.profiles p on p.id = j.assignee_id
   where j.author_id = auth.uid()
  union all
  select q.id, q.id, q.work_id, q.service, coalesce(w.title, ''),
         q.word_count, case when q.status in ('new','answered') then 'new' else q.status end,
         q.currency, q.client_price_per_word,
         q.client_total, q.client_vat, q.client_gross,
         null::timestamptz, null::int, null::text, null::text,
         q.created_at, null::timestamptz
    from public.proof_requests q
    left join public.works w on w.id = q.work_id
   where q.owner_id = auth.uid()
     and not exists (select 1 from public.proof_jobs jj where jj.request_id = q.id)
  order by 17 desc;
$$;

revoke all on function public.my_author_jobs() from public, anon;
grant execute on function public.my_author_jobs() to authenticated;
