-- BASE25 PRO Predictions League V1
create table if not exists public.prediction_weeks (
  id uuid primary key default gen_random_uuid(),
  week_start date not null unique,
  week_end date not null,
  status text not null default 'open' check (status in ('open','locked','settled')),
  created_at timestamptz not null default now()
);

create table if not exists public.prediction_questions (
  id uuid primary key default gen_random_uuid(),
  week_id uuid not null references public.prediction_weeks(id) on delete cascade,
  question_key text not null,
  prompt text not null,
  options jsonb not null default '[]'::jsonb,
  points integer not null default 50 check (points >= 0),
  opens_at timestamptz not null default now(),
  closes_at timestamptz not null,
  correct_option text,
  status text not null default 'open' check (status in ('open','locked','settled','waiting')),
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  unique (week_id, question_key)
);

create table if not exists public.prediction_picks (
  id uuid primary key default gen_random_uuid(),
  question_id uuid not null references public.prediction_questions(id) on delete cascade,
  auth_user_id uuid not null references auth.users(id) on delete cascade,
  player_id uuid,
  player_name text not null default 'BASE25 Player',
  selected_option text not null,
  points_awarded integer not null default 0 check (points_awarded >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (question_id, auth_user_id)
);

create index if not exists prediction_questions_week_idx on public.prediction_questions(week_id, sort_order);
create index if not exists prediction_picks_user_idx on public.prediction_picks(auth_user_id);
create index if not exists prediction_picks_question_idx on public.prediction_picks(question_id);

alter table public.prediction_weeks enable row level security;
alter table public.prediction_questions enable row level security;
alter table public.prediction_picks enable row level security;

create or replace function public.predictions_is_staff()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((select is_active from public.get_my_staff_access() limit 1), false);
$$;

grant execute on function public.predictions_is_staff() to authenticated;

drop policy if exists "prediction weeks readable" on public.prediction_weeks;
create policy "prediction weeks readable" on public.prediction_weeks for select to anon, authenticated using (true);
drop policy if exists "prediction weeks staff manage" on public.prediction_weeks;
create policy "prediction weeks staff manage" on public.prediction_weeks for all to authenticated using (public.predictions_is_staff()) with check (public.predictions_is_staff());

drop policy if exists "prediction questions readable" on public.prediction_questions;
create policy "prediction questions readable" on public.prediction_questions for select to anon, authenticated using (true);
drop policy if exists "prediction questions staff manage" on public.prediction_questions;
create policy "prediction questions staff manage" on public.prediction_questions for all to authenticated using (public.predictions_is_staff()) with check (public.predictions_is_staff());

drop policy if exists "prediction picks own read" on public.prediction_picks;
create policy "prediction picks own read" on public.prediction_picks for select to authenticated using (auth_user_id = auth.uid() or public.predictions_is_staff());
drop policy if exists "prediction picks own insert" on public.prediction_picks;
create policy "prediction picks own insert" on public.prediction_picks for insert to authenticated with check (
  auth_user_id = auth.uid()
  and exists (
    select 1 from public.prediction_questions q
    where q.id = question_id and q.status = 'open'
      and now() >= q.opens_at and now() < q.closes_at
  )
);
drop policy if exists "prediction picks own update" on public.prediction_picks;
create policy "prediction picks own update" on public.prediction_picks for update to authenticated using (
  auth_user_id = auth.uid()
  and exists (select 1 from public.prediction_questions q where q.id = question_id and q.status = 'open' and now() < q.closes_at)
) with check (
  auth_user_id = auth.uid()
  and exists (select 1 from public.prediction_questions q where q.id = question_id and q.status = 'open' and now() < q.closes_at)
);
drop policy if exists "prediction picks staff update" on public.prediction_picks;
create policy "prediction picks staff update" on public.prediction_picks for update to authenticated using (public.predictions_is_staff()) with check (public.predictions_is_staff());

create or replace function public.predictions_score_question()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.correct_option is distinct from old.correct_option and new.correct_option is not null then
    update public.prediction_picks
      set points_awarded = case when selected_option = new.correct_option then new.points else 0 end,
          updated_at = now()
      where question_id = new.id;
    new.status := 'settled';
  end if;
  return new;
end;
$$;

drop trigger if exists prediction_question_score on public.prediction_questions;
create trigger prediction_question_score
before update of correct_option on public.prediction_questions
for each row execute function public.predictions_score_question();

create or replace view public.prediction_leaderboard as
select p.auth_user_id, p.player_id, max(p.player_name) as player_name,
       sum(p.points_awarded)::integer as total_points,
       count(*) filter (where p.points_awarded > 0)::integer as correct_picks,
       count(*)::integer as picks_made
from public.prediction_picks p
join public.prediction_questions q on q.id = p.question_id
join public.prediction_weeks w on w.id = q.week_id
where w.week_start = (
  select max(week_start) from public.prediction_weeks
)
group by p.auth_user_id, p.player_id;

grant select on public.prediction_leaderboard to authenticated;
