-- Server-enforced pick locking, point decay, and safe public leaderboard.
alter table public.prediction_picks
  add column if not exists points_locked integer not null default 0 check (points_locked >= 0);

drop policy if exists "prediction picks own insert" on public.prediction_picks;
drop policy if exists "prediction picks own update" on public.prediction_picks;

create or replace function public.predictions_submit_pick(
  p_question_id uuid,
  p_selected_option text,
  p_player_id uuid default null,
  p_player_name text default 'BASE25 Player'
)
returns table(points_locked integer, updated_at timestamptz)
language plpgsql
security definer
set search_path = public
as $$
declare
  q public.prediction_questions%rowtype;
  v_points integer;
  v_fraction numeric;
  v_floor integer;
begin
  if auth.uid() is null then raise exception 'Log in to submit a prediction.'; end if;
  select * into q from public.prediction_questions where id = p_question_id for update;
  if not found then raise exception 'Prediction question not found.'; end if;
  if q.status <> 'open' or now() < q.opens_at or now() >= q.closes_at then
    raise exception 'This prediction is locked.';
  end if;
  if not exists (
    select 1 from jsonb_array_elements(q.options) opt
    where coalesce(opt->>'value', opt->>'label') = p_selected_option
  ) then raise exception 'Choose a valid option.'; end if;

  v_floor := greatest(1, floor(q.points * 0.10)::integer);
  if q.closes_at <= q.opens_at then
    v_points := v_floor;
  else
    v_fraction := greatest(0, least(1,
      extract(epoch from (q.closes_at - now())) /
      extract(epoch from (q.closes_at - q.opens_at))
    ));
    v_points := greatest(v_floor, floor(v_floor + (q.points - v_floor) * v_fraction)::integer);
  end if;

  insert into public.prediction_picks
    (question_id, auth_user_id, player_id, player_name, selected_option, points_locked, points_awarded, updated_at)
  values
    (q.id, auth.uid(), p_player_id, left(coalesce(nullif(trim(p_player_name), ''), 'BASE25 Player'), 80),
     p_selected_option, v_points, 0, now())
  on conflict (question_id, auth_user_id) do update
    set player_id = excluded.player_id,
        player_name = excluded.player_name,
        selected_option = excluded.selected_option,
        points_locked = excluded.points_locked,
        points_awarded = 0,
        updated_at = now();

  return query select v_points, now();
end;
$$;

revoke all on function public.predictions_submit_pick(uuid,text,uuid,text) from public;
grant execute on function public.predictions_submit_pick(uuid,text,uuid,text) to authenticated;

create or replace function public.predictions_score_question()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.correct_option is distinct from old.correct_option and new.correct_option is not null then
    update public.prediction_picks
      set points_awarded = case when selected_option = new.correct_option then points_locked else 0 end,
          updated_at = now()
      where question_id = new.id;
    new.status := 'settled';
  end if;
  return new;
end;
$$;

create or replace view public.prediction_leaderboard_public as
select p.player_id, max(p.player_name) as player_name,
       sum(p.points_awarded)::integer as total_points,
       count(*) filter (where p.points_awarded > 0)::integer as correct_picks,
       count(*)::integer as picks_made
from public.prediction_picks p
join public.prediction_questions q on q.id = p.question_id
join public.prediction_weeks w on w.id = q.week_id
where w.week_start = (select max(week_start) from public.prediction_weeks)
group by p.player_id, p.player_name;

grant select on public.prediction_leaderboard_public to anon, authenticated;
