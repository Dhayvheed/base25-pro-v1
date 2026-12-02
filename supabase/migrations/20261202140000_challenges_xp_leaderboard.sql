-- Challenges XP leaderboard: aggregate XP ledger without exposing individual XP events.
create or replace function public.get_challenges_xp_leaderboard(p_period text default 'weekly')
returns table (
  rank bigint,
  player_id uuid,
  username text,
  total_xp bigint,
  xp_events bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_start timestamptz := null;
  v_now_local timestamp := now() at time zone 'Africa/Lagos';
  v_local_date date := (now() at time zone 'Africa/Lagos')::date;
begin
  if p_period not in ('weekly', 'monthly', 'all_time') then
    raise exception 'Invalid leaderboard period';
  end if;

  if p_period = 'weekly' then
    -- BASE25 challenge week starts Saturday, in Lagos time.
    v_start := (v_local_date - ((extract(dow from v_local_date) + 1)::integer % 7))::timestamp
      at time zone 'Africa/Lagos';
  elsif p_period = 'monthly' then
    v_start := date_trunc('month', v_now_local)::timestamp
      at time zone 'Africa/Lagos';
  end if;

  return query
  with xp_totals as (
    select e.player_id,
           sum(e.xp_delta)::bigint as total_xp,
           count(*) filter (where e.xp_delta > 0)::bigint as xp_events
    from public.player_xp_events e
    where (v_start is null or e.created_at >= v_start)
    group by e.player_id
  ),
  ranked as (
    select
      row_number() over (order by x.total_xp desc, p.username asc)::bigint as leaderboard_rank,
      p.id as ranked_player_id,
      p.username as ranked_username,
      x.total_xp,
      x.xp_events
    from xp_totals x
    join public.players p on p.id = x.player_id
    where p.account_status in ('active', 'new')
      and p.designation is distinct from 'boardman'
      and x.total_xp > 0
  )
  select r.leaderboard_rank, r.ranked_player_id, r.ranked_username,
         r.total_xp, r.xp_events
  from ranked r
  where r.leaderboard_rank <= 100
  order by r.leaderboard_rank;
end;
$$;

revoke all on function public.get_challenges_xp_leaderboard(text) from public;
grant execute on function public.get_challenges_xp_leaderboard(text) to anon, authenticated;
