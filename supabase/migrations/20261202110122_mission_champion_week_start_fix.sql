-- BASE25 PRO mission progress logic currently verified in the live database.
-- Historical migration version: 20261202110122 (mission_champion_week_start_fix).
-- This file records the applied live fix for repository reproducibility.
-- Do not re-apply manually; production migration history already contains this version.

CREATE OR REPLACE FUNCTION private.refresh_player_challenge_progress(p_player_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_today date := (now() at time zone 'Africa/Lagos')::date;
  v_week_start date;
  v_month_start date;
  d record;
  v_period_key text;
  v_start timestamptz;
  v_end timestamptz;
  v_count integer;
  v_status text;
  v_completed_at timestamptz;
  v_threshold integer;
begin
  if p_player_id is null then return; end if;
  v_week_start := v_today - ((extract(dow from v_today)::integer + 1) % 7);
  v_month_start := date_trunc('month',v_today)::date;
  perform private.assign_player_missions(p_player_id,'activity_engine');

  for d in
    select cd.*
    from public.challenge_definitions cd
    join public.player_mission_assignments a on a.challenge_id=cd.id and a.player_id=p_player_id
      and a.period_key=case
        when cd.challenge_type='daily' then 'daily:'||v_today::text
        when cd.challenge_type='weekly' then 'weekly:'||v_week_start::text
        when cd.challenge_type='monthly' then 'monthly:'||v_month_start::text
        else 'bounty:'||cd.id
      end
    where cd.is_active=true and a.status in ('assigned','accepted','completed')
      and (cd.starts_at is null or cd.starts_at<=now())
      and (cd.ends_at is null or cd.ends_at>now())
    group by cd.id
    order by (cd.condition_key='monthly_master')
  loop
    if d.challenge_type='daily' then
      v_period_key:='daily:'||v_today::text;
      v_start:=v_today::timestamp at time zone 'Africa/Lagos';
      v_end:=(v_today+1)::timestamp at time zone 'Africa/Lagos';
    elsif d.challenge_type='weekly' then
      v_period_key:='weekly:'||v_week_start::text;
      v_start:=v_week_start::timestamp at time zone 'Africa/Lagos';
      v_end:=(v_week_start+7)::timestamp at time zone 'Africa/Lagos';
    elsif d.challenge_type='monthly' then
      v_period_key:='monthly:'||v_month_start::text;
      v_start:=v_month_start::timestamp at time zone 'Africa/Lagos';
      v_end:=(v_month_start+interval '1 month')::timestamp at time zone 'Africa/Lagos';
    else
      v_period_key:='bounty:'||d.id;
      v_start:=coalesce(d.starts_at,'-infinity'::timestamptz);
      v_end:=coalesce(d.ends_at,'infinity'::timestamptz);
    end if;

    v_threshold:=greatest(0,coalesce((d.eligibility_rule->>'min_balls_remaining')::integer,3));
    if d.condition_key='play_matches' then
      select count(*)::integer into v_count from public.matches m
      where p_player_id in(m.player_one_id,m.player_two_id) and m.played_at>=v_start and m.played_at<v_end;
    elsif d.condition_key='win_matches' then
      select count(*)::integer into v_count from public.matches m
      where m.winner_id=p_player_id and m.played_at>=v_start and m.played_at<v_end;
    elsif d.condition_key='beat_boardman' then
      select count(*)::integer into v_count from public.matches m
      join public.players b on b.designation='boardman' and b.id in(m.player_one_id,m.player_two_id)
      where m.winner_id=p_player_id and p_player_id<>b.id and m.played_at>=v_start and m.played_at<v_end;
    elsif d.condition_key='weekly_champions' then
      select count(*)::integer into v_count from public.weekly_champions wc
      where wc.player_id=p_player_id and wc.week_start>=v_month_start and wc.week_start<(v_month_start+interval '1 month')::date;
    elsif d.condition_key='play_on_days' then
      select count(distinct (m.played_at at time zone 'Africa/Lagos')::date)::integer into v_count
      from public.matches m where p_player_id in(m.player_one_id,m.player_two_id)
        and m.played_at>=v_start and m.played_at<v_end;
    elsif d.condition_key='win_with_balls_remaining' then
      select count(*)::integer into v_count
      from public.match_racks r join public.matches m on m.id=r.match_id
      where r.winner_id=p_player_id
        and r.loser_balls_remaining>=v_threshold
        and (d.eligibility_rule->>'max_balls_remaining' is null
          or r.loser_balls_remaining<=(d.eligibility_rule->>'max_balls_remaining')::integer)
        and m.played_at>=v_start and m.played_at<v_end;
    elsif d.condition_key='comeback_wins' then
      select count(*)::integer into v_count
      from public.matches m
      where m.winner_id=p_player_id and m.played_at>=v_start and m.played_at<v_end
        and exists (
          select 1 from public.match_racks first_rack
          where first_rack.match_id=m.id and first_rack.rack_number=1
            and first_rack.winner_id<>p_player_id
        );
    elsif d.condition_key='rival_hunter' then
      select coalesce(max(opponent_wins),0)::integer into v_count
      from (
        select case when m.player_one_id=p_player_id then m.player_two_id else m.player_one_id end as opponent_id,
          count(*)::integer as opponent_wins
        from public.matches m
        where m.winner_id=p_player_id and p_player_id in(m.player_one_id,m.player_two_id)
          and m.played_at>=v_start and m.played_at<v_end
        group by case when m.player_one_id=p_player_id then m.player_two_id else m.player_one_id end
      ) rival_counts;
    elsif d.condition_key='giant_slayer' then
      select count(*)::integer into v_count from public.matches m
      where m.winner_id=p_player_id and m.played_at>=v_start and m.played_at<v_end
        and ((m.player_one_id=p_player_id and m.player_two_elo_before-m.player_one_elo_before>=150)
          or (m.player_two_id=p_player_id and m.player_one_elo_before-m.player_two_elo_before>=150));
    elsif d.condition_key='monthly_master' then
      select count(*)::integer into v_count
      from public.player_challenge_progress p
      where p.player_id=p_player_id and p.period_key=v_period_key
        and p.status='completed' and p.challenge_id<>'monthly_title_6_of_9';
    else
      v_count:=0;
    end if;

    v_status:=case when v_count>=d.target_count then 'completed' else 'active' end;
    v_completed_at:=case when v_status='completed' then now() else null end;
    insert into public.player_challenge_progress(player_id,challenge_id,period_key,progress_count,status,completed_at,updated_at)
    values(p_player_id,d.id,v_period_key,v_count,v_status,v_completed_at,now())
    on conflict(player_id,challenge_id,period_key) do update
    set progress_count=excluded.progress_count,status=excluded.status,
      completed_at=case when excluded.status='completed' then coalesce(public.player_challenge_progress.completed_at,now()) else null end,
      updated_at=now();

    if v_status='completed' and d.xp_reward>0 then
      insert into public.player_xp_events(player_id,event_type,source_key,source_label,xp_delta,metadata)
      values(p_player_id,'mission_completed','mission:'||p_player_id::text||':'||d.id||':'||v_period_key,
        d.title,d.xp_reward,jsonb_build_object('challenge_id',d.id,'period_key',v_period_key))
      on conflict(source_key) do nothing;
      update public.player_mission_assignments set status='completed',completed_at=coalesce(completed_at,now())
      where player_id=p_player_id and challenge_id=d.id and period_key=v_period_key;
    end if;
  end loop;
end;
$function$

