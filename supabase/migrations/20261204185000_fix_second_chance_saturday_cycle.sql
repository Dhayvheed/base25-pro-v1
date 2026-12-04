-- Align Second Chance grants with BASE25's Saturday-Friday leaderboard cycle.
-- Existing grants were keyed to Sunday; derive the canonical Saturday key from reset_at.
-- This migration intentionally aborts on a unique-key collision rather than deleting grant history.
update public.weekly_second_chances as sc
set week_start =
  (sc.reset_at at time zone 'Africa/Lagos')::date
  - ((extract(dow from (sc.reset_at at time zone 'Africa/Lagos')::date)::integer + 1) % 7)
where sc.week_start is distinct from (
  (sc.reset_at at time zone 'Africa/Lagos')::date
  - ((extract(dow from (sc.reset_at at time zone 'Africa/Lagos')::date)::integer + 1) % 7)
);

create or replace function public.admin_grant_weekly_second_chance(p_player_id uuid)
returns table(player_id uuid, week_start date, reset_at timestamp with time zone)
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_week_start date;
  v_reset_at timestamptz := now();
begin
  if (select auth.uid()) is null or not exists (
    select 1 from private.staff_accounts sa
    where sa.user_id = (select auth.uid()) and sa.is_active = true
  ) then
    raise exception 'Active staff access required';
  end if;

  -- Saturday is day 0 of the BASE25 weekly competition cycle.
  v_week_start := (now() at time zone 'Africa/Lagos')::date
    - ((extract(dow from (now() at time zone 'Africa/Lagos')::date)::integer + 1) % 7);

  if not exists (select 1 from public.players p where p.id = p_player_id) then
    raise exception 'Player not found';
  end if;

  return query
  insert into public.weekly_second_chances as sc (player_id, week_start, reset_at, granted_by)
  values (p_player_id, v_week_start, v_reset_at, (select auth.uid()))
  returning sc.player_id, sc.week_start, sc.reset_at;
exception
  when unique_violation then
    raise exception 'This player has already received a Second Chance this week';
end;
$function$;
