-- إخفاء قيم جوائز المسابقة عن الزوار مع الاحتفاظ بها في الداتابيز.
-- للرجوع: update public.competition_settings set prizes_hidden = false where id = 1;

alter table public.competition_settings
  add column if not exists prizes_hidden boolean not null default true;

create or replace function public.competition_settings_public()
returns jsonb
language sql
stable
security definer
set search_path to ''
as $$
  select (to_jsonb(s) - 'prize_1' - 'prize_2' - 'prize_3' - 'prize_4' - 'prize_5')
         || case
              when coalesce(s.prizes_hidden, true) then '{}'::jsonb
              else jsonb_build_object(
                'prize_1', s.prize_1, 'prize_2', s.prize_2, 'prize_3', s.prize_3,
                'prize_4', s.prize_4, 'prize_5', s.prize_5)
            end
    from public.competition_settings s
   where s.id = 1;
$$;

revoke all on function public.competition_settings_public() from public;
grant execute on function public.competition_settings_public() to anon, authenticated;

-- مفيش قراءة مباشرة للجدول من الويب بعد كده؛ الصفحة بتقرأ من الدالة وحدها.
revoke select on public.competition_settings from anon, authenticated;
