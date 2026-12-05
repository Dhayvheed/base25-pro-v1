CREATE OR REPLACE FUNCTION private.snapshot_weekly_leaderboard(p_week_start date, p_snapshot_by uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_archive_id uuid;
  v_start timestamptz;
  v_end timestamptz;
  v_cutoff timestamptz;
  v_ratings jsonb := '{}'::jsonb;
  v_counts jsonb := '{}'::jsonb;
  v_wins jsonb := '{}'::jsonb;
  m record;
  r record;
  v_p1 numeric; v_p2 numeric; v_expected numeric; v_delta integer;
  v_bonus1 integer; v_bonus2 integer; v_prior1 integer; v_prior2 integer; v_k integer;
  v_new1 integer; v_new2 integer; v_reset_base integer;
  v_rank integer := 0;
begin
  if p_week_start is null or extract(isodow from p_week_start) <> 6 then
    raise exception 'Week must start on a Saturday';
  end if;

  v_start := p_week_start::timestamp at time zone 'Africa/Lagos';
  v_end := (p_week_start + 7)::timestamp at time zone 'Africa/Lagos';
  v_cutoff := least(now(), v_end);

  insert into public.weekly_leaderboard_archives(week_start, week_end, snapshot_at, snapshot_by)
  values(p_week_start, p_week_start + 6, now(), p_snapshot_by)
  on conflict(week_start) do nothing
  returning id into v_archive_id;

  -- Existing snapshots are intentionally immutable.
  if v_archive_id is null then
    select id into v_archive_id
    from public.weekly_leaderboard_archives
    where week_start = p_week_start;
    return v_archive_id;
  end if;

  for m in
    select event_type,event_at,event_order,created_at,match_id,reset_player_id,
      player_one_id,player_two_id,winner_id
    from (
      select 'reset'::text event_type,sc.reset_at event_at,0 event_order,sc.created_at,
        null::uuid match_id,sc.player_id reset_player_id,null::uuid player_one_id,
        null::uuid player_two_id,null::uuid winner_id
      from public.weekly_second_chances sc
      where sc.week_start=p_week_start and sc.reset_at>=v_start and sc.reset_at<v_cutoff
      union all
      select 'match'::text,mt.played_at,1,mt.created_at,mt.id,null::uuid,
        mt.player_one_id,mt.player_two_id,mt.winner_id
      from public.matches mt
      where mt.played_at>=v_start and mt.played_at<v_cutoff
    ) events
    order by event_at,event_order,created_at,match_id
  loop
    if m.event_type='reset' then
      select case when p.designation='boardman' and p_week_start>=date '2026-11-28'
        then 1500 else 1000 end
      into v_reset_base from public.players p where p.id=m.reset_player_id;
      v_ratings:=jsonb_set(v_ratings,array[m.reset_player_id::text],
        to_jsonb(coalesce(v_reset_base,1000)),true);
      v_counts:=jsonb_set(v_counts,array[m.reset_player_id::text],to_jsonb(0),true);
      v_wins:=jsonb_set(v_wins,array[m.reset_player_id::text],to_jsonb(0),true);
      continue;
    end if;

    v_p1 := coalesce((v_ratings->>m.player_one_id::text)::numeric,
      (select case when p.designation='boardman' and p_week_start>=date '2026-11-28'
        then 1500 else 1000 end from public.players p where p.id=m.player_one_id),1000);
    v_p2 := coalesce((v_ratings->>m.player_two_id::text)::numeric,
      (select case when p.designation='boardman' and p_week_start>=date '2026-11-28'
        then 1500 else 1000 end from public.players p where p.id=m.player_two_id),1000);
    v_prior1 := coalesce((v_counts->>m.player_one_id::text)::integer,0);
    v_prior2 := coalesce((v_counts->>m.player_two_id::text)::integer,0);
    v_k := case when v_prior1 >= 10 and v_prior2 >= 10 then 24 else 40 end;
    if m.winner_id = m.player_one_id then
      v_expected := 1/(1+power(10::numeric,(v_p2-v_p1)/400));
    else
      v_expected := 1/(1+power(10::numeric,(v_p1-v_p2)/400));
    end if;
    v_delta := round(v_k*(1-v_expected))::integer;
    v_bonus1 := 0; v_bonus2 := 0;
    for r in
      select winner_id,loser_balls_remaining,black_ball_finish
      from public.match_racks where match_id=m.match_id order by rack_number
    loop
      if not r.black_ball_finish then
        if r.winner_id=m.player_one_id then v_bonus1 := v_bonus1 + least(r.loser_balls_remaining,7);
        elsif r.winner_id=m.player_two_id then v_bonus2 := v_bonus2 + least(r.loser_balls_remaining,7);
        end if;
      end if;
    end loop;
    if m.winner_id=m.player_one_id then
      v_new1 := greatest(0,round(v_p1+v_delta+v_bonus1)::integer);
      v_new2 := greatest(0,round(v_p2-v_delta+v_bonus2)::integer);
    else
      v_new1 := greatest(0,round(v_p1-v_delta+v_bonus1)::integer);
      v_new2 := greatest(0,round(v_p2+v_delta+v_bonus2)::integer);
    end if;
    v_ratings := jsonb_set(v_ratings,array[m.player_one_id::text],to_jsonb(v_new1),true);
    v_ratings := jsonb_set(v_ratings,array[m.player_two_id::text],to_jsonb(v_new2),true);
    v_counts := jsonb_set(v_counts,array[m.player_one_id::text],to_jsonb(v_prior1+1),true);
    v_counts := jsonb_set(v_counts,array[m.player_two_id::text],to_jsonb(v_prior2+1),true);
    v_wins := jsonb_set(v_wins,array[m.winner_id::text],to_jsonb(coalesce((v_wins->>m.winner_id::text)::integer,0)+1),true);
  end loop;

  for m in
    select p.id,p.player_code,p.username,p.photo_url,p.created_at,
      coalesce((select o.rating from public.weekly_rating_overrides o
        where o.player_id=p.id and o.week_start=p_week_start),
        coalesce((v_ratings->>p.id::text)::integer,
          case when p.designation='boardman' and p_week_start>=date '2026-11-28'
            then 1500 else 1000 end)) as weekly_elo,
      coalesce((v_counts->>p.id::text)::integer,0) as matches_played,
      coalesce((v_wins->>p.id::text)::integer,0) as wins
    from public.players p
    order by (
      coalesce((v_counts->>p.id::text)::integer,0)>0
      or exists(select 1 from public.weekly_second_chances sc where sc.player_id=p.id and sc.week_start=p_week_start)
      or exists(select 1 from public.weekly_rating_overrides o where o.player_id=p.id and o.week_start=p_week_start)
    ) desc,
    coalesce((select o.rating from public.weekly_rating_overrides o
      where o.player_id=p.id and o.week_start=p_week_start),
      coalesce((v_ratings->>p.id::text)::integer,
        case when p.designation='boardman' and p_week_start>=date '2026-11-28'
          then 1500 else 1000 end)) desc,
    p.created_at asc
  loop
    v_rank := v_rank + 1;
    insert into public.weekly_leaderboard_archive_entries(
      archive_id,player_id,rank,player_code,username,photo_url,weekly_elo,
      matches_played,wins,losses,win_percentage
    ) values (
      v_archive_id,m.id,v_rank,m.player_code,m.username,m.photo_url,m.weekly_elo,
      m.matches_played,m.wins,m.matches_played-m.wins,
      case when m.matches_played=0 then 0::numeric else round(100.0*m.wins/m.matches_played,1) end
    );
  end loop;

  return v_archive_id;
end;
$function$;

-- Repair the affected 2026-11-28 archive using the canonical live leaderboard.
-- Move ranks out of the unique rank range first to avoid transient collisions.
update public.weekly_leaderboard_archive_entries e
set rank=rank+100000
where e.archive_id=(select id from public.weekly_leaderboard_archives where week_start=date '2026-11-28');

with live as (
  select l.id,l.elo_rating,l.matches_played,l.wins,l.losses,l.win_percentage
  from public.get_period_leaderboard('last_week') l
),
ranked as (
  select e.id,e.archive_id,e.player_id,
    row_number() over(
      order by (coalesce(l.matches_played,e.matches_played)>0
        or exists(select 1 from public.weekly_second_chances sc where sc.player_id=e.player_id and sc.week_start=date '2026-11-28')
        or exists(select 1 from public.weekly_rating_overrides o where o.player_id=e.player_id and o.week_start=date '2026-11-28')) desc,
        coalesce(l.elo_rating,e.weekly_elo) desc,
        p.created_at asc
    )::integer as corrected_rank,
    l.elo_rating,l.matches_played,l.wins,l.losses,l.win_percentage
  from public.weekly_leaderboard_archive_entries e
  join public.weekly_leaderboard_archives a on a.id=e.archive_id
  join public.players p on p.id=e.player_id
  left join live l on l.id=e.player_id
  where a.week_start=date '2026-11-28'
)
update public.weekly_leaderboard_archive_entries e
set rank=r.corrected_rank,
    weekly_elo=coalesce(r.elo_rating,e.weekly_elo),
    matches_played=coalesce(r.matches_played,e.matches_played),
    wins=coalesce(r.wins,e.wins),
    losses=coalesce(r.losses,e.losses),
    win_percentage=coalesce(r.win_percentage,e.win_percentage)
from ranked r
where e.id=r.id;