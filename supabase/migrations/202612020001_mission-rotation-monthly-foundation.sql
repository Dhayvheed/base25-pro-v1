-- BASE25 PRO mission rotation + monthly challenge foundations
-- Safe to apply as a migration; does not alter matches, Elo, FIFA, or Kombat tables.

alter table public.challenge_definitions
  drop constraint if exists challenge_definitions_challenge_type_check,
  drop constraint if exists challenge_definitions_condition_key_check;
alter table public.challenge_definitions
  add constraint challenge_definitions_challenge_type_check
  check (challenge_type in ('daily','weekly','monthly','bounty')),
  add constraint challenge_definitions_condition_key_check
  check (condition_key in ('play_matches','win_matches','beat_boardman','weekly_champions','play_on_days','win_with_balls_remaining','giant_slayer','monthly_master','comeback_wins','rival_hunter'));

-- Daily/weekly mission assignment now selects a maximum of three definitions
-- per player/period from the active catalogue. Monthly challenges are assigned
-- once per calendar month. Bounties remain separately managed.
create or replace function private.assign_player_missions(p_player_id uuid, p_reason text default 'activity_engine')
returns integer
language plpgsql
security definer
set search_path = ''
as $function$
declare
  d record;
  v_today date := (now() at time zone 'Africa/Lagos')::date;
  v_week_start date;
  v_month_start date;
  v_period_key text;
  v_count integer := 0;
begin
  if p_player_id is null then return 0; end if;
  v_week_start := v_today - ((extract(dow from v_today)::integer + 1) % 7);
  v_month_start := date_trunc('month',v_today)::date;

  -- Remove stale, still-assigned daily/weekly missions from the current
  -- period so players do not keep legacy assignments alongside the rotated 3.
  delete from public.player_mission_assignments a
  using public.challenge_definitions cd
  where a.player_id=p_player_id and a.challenge_id=cd.id and a.status='assigned'
    and (
      (cd.challenge_type='daily' and a.period_key='daily:'||v_today::text)
      or (cd.challenge_type='weekly' and a.period_key='weekly:'||v_week_start::text)
    )
    and cd.id not in (
      select chosen.id from (
        select cd2.id,
          row_number() over(partition by cd2.challenge_type order by
            md5(p_player_id::text||':'||case when cd2.challenge_type='daily' then v_today::text else v_week_start::text end||':'||cd2.id),
            cd2.sort_order,cd2.id) as rotation_rank
        from public.challenge_definitions cd2
        where cd2.is_active=true and cd2.auto_enroll=true
          and cd2.challenge_type in ('daily','weekly')
          and (cd2.starts_at is null or cd2.starts_at<=now())
          and (cd2.ends_at is null or cd2.ends_at>now())
          and (cd2.assignment_mode='automatic'
            or (cd2.assignment_mode='personalized' and private.player_matches_eligibility(p_player_id,cd2.eligibility_rule)))
      ) chosen where chosen.rotation_rank<=3
    );

  for d in
    select * from (
      select cd.*,
        row_number() over(partition by cd.challenge_type order by md5(p_player_id::text||':'||case when cd.challenge_type='daily' then v_today::text when cd.challenge_type='weekly' then v_week_start::text else v_month_start::text end||':'||cd.id),cd.sort_order,cd.id) as rotation_rank
      from public.challenge_definitions cd
      where cd.is_active=true
        and cd.auto_enroll=true
        and (cd.starts_at is null or cd.starts_at<=now())
        and (cd.ends_at is null or cd.ends_at>now())
        and (
          cd.assignment_mode='automatic'
          or (cd.assignment_mode='personalized' and private.player_matches_eligibility(p_player_id,cd.eligibility_rule))
        )
        and cd.challenge_type in ('daily','weekly')
    ) ranked
    where ranked.rotation_rank<=3

    union all

    select cd.*, 1 as rotation_rank
    from public.challenge_definitions cd
    where cd.id='monthly_title_6_of_9'
      and cd.is_active=true and cd.auto_enroll=true
      and (cd.starts_at is null or cd.starts_at<=now())
      and (cd.ends_at is null or cd.ends_at>now())
    union all
    select ranked.* from (
      select cd.*,
        row_number() over(order by md5(p_player_id::text||':'||v_month_start::text||':'||cd.id),cd.sort_order,cd.id) as rotation_rank
      from public.challenge_definitions cd
      where cd.is_active=true and cd.auto_enroll=true
        and cd.challenge_type='monthly' and cd.id<>'monthly_title_6_of_9'
        and (cd.starts_at is null or cd.starts_at<=now())
        and (cd.ends_at is null or cd.ends_at>now())
        and (cd.assignment_mode='automatic' or (cd.assignment_mode='personalized' and private.player_matches_eligibility(p_player_id,cd.eligibility_rule)))
    ) ranked where ranked.rotation_rank<=9
    order by challenge_type,rotation_rank
  loop
    if d.challenge_type='daily' then
      v_period_key := 'daily:'||v_today::text;
    elsif d.challenge_type='weekly' then
      v_period_key := 'weekly:'||v_week_start::text;
    elsif d.challenge_type='monthly' then
      v_period_key := 'monthly:'||v_month_start::text;
    else
      continue;
    end if;
    insert into public.player_mission_assignments(player_id,challenge_id,period_key,status,assignment_reason,metadata)
    values(p_player_id,d.id,v_period_key,'assigned',p_reason,private.player_activity_snapshot(p_player_id))
    on conflict(player_id,challenge_id,period_key) do nothing;
    if found then v_count:=v_count+1; end if;
  end loop;
  return v_count;
end;
$function$;

-- Daily/weekly and bounty progress engine. New conditions are backed by the
-- existing official match and rack records only.
create or replace function private.refresh_player_challenge_progress(p_player_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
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
      where wc.player_id=p_player_id
        and wc.week_start>=v_month_start
        and wc.week_start<(v_month_start+interval '1 month')::date;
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
$function$;

-- Seed the agreed 3 daily + 3 weekly structure. Existing IDs are updated in
-- place; these definitions are Billiards-only and do not touch other arenas.
update public.challenge_definitions
set title='First Rack',description='Play 1 official match today.',challenge_type='daily',
    condition_key='play_matches',target_count=1,xp_reward=25,is_active=true,auto_enroll=true,
    assignment_mode='automatic',sort_order=10
where id='daily_first_match';

update public.challenge_definitions
set title='Get a Win',description='Win 1 official match today.',challenge_type='daily',
    condition_key='win_matches',target_count=1,xp_reward=50,is_active=true,auto_enroll=true,
    assignment_mode='automatic',sort_order=20
where id='daily_first_win';

insert into public.challenge_definitions
(id,title,description,category,challenge_type,condition_key,target_count,xp_reward,is_active,auto_enroll,sort_order,eligibility_rule,assignment_mode)
values
('daily_clean_victory','Clean Victory','Win an official rack with at least 3 balls remaining for your opponent.','Daily Missions','daily','win_with_balls_remaining',1,75,true,true,30,'{"min_balls_remaining":3}'::jsonb,'automatic')
on conflict(id) do update set title=excluded.title,description=excluded.description,challenge_type=excluded.challenge_type,
condition_key=excluded.condition_key,target_count=excluded.target_count,xp_reward=excluded.xp_reward,is_active=true,
auto_enroll=true,sort_order=excluded.sort_order,eligibility_rule=excluded.eligibility_rule,assignment_mode='automatic';

update public.challenge_definitions
set title='Regular Player',description='Play official matches on 4 different days this week.',challenge_type='weekly',
    condition_key='play_on_days',target_count=4,xp_reward=100,is_active=true,auto_enroll=true,
    assignment_mode='automatic',sort_order=10
where id='weekly_three_matches';

update public.challenge_definitions
set title='Weekly Warrior',description='Win 3 official matches this week.',challenge_type='weekly',
    condition_key='win_matches',target_count=3,xp_reward=150,is_active=true,auto_enroll=true,
    assignment_mode='automatic',sort_order=20
where id='weekly_two_wins';

insert into public.challenge_definitions
(id,title,description,category,challenge_type,condition_key,target_count,xp_reward,is_active,auto_enroll,sort_order,eligibility_rule,assignment_mode)
values
('weekly_dominator','Dominator','Win 3 official racks with at least 3 balls remaining for your opponent this week.','Weekly Missions','weekly','win_with_balls_remaining',3,250,true,true,30,'{"min_balls_remaining":3}'::jsonb,'automatic')
on conflict(id) do update set title=excluded.title,description=excluded.description,challenge_type=excluded.challenge_type,
condition_key=excluded.condition_key,target_count=excluded.target_count,xp_reward=excluded.xp_reward,is_active=true,
auto_enroll=true,sort_order=excluded.sort_order,eligibility_rule=excluded.eligibility_rule,assignment_mode='automatic';

-- Monthly challenge: 9 rotating objective templates; complete 6 for the title.
insert into public.challenge_definitions
(id,title,description,category,challenge_type,condition_key,target_count,xp_reward,is_active,auto_enroll,sort_order,eligibility_rule,assignment_mode)
values
('monthly_title_6_of_9','Monthly Champion','Complete any 6 of your 9 monthly objectives to earn the monthly title.','Monthly Challenge','monthly','monthly_master',6,1000,true,true,0,'{}'::jsonb,'automatic'),
('monthly_clutch_finish','Clutch Finish','Win a rack with exactly 1 ball remaining for your opponent.','Monthly Objectives','monthly','win_with_balls_remaining',1,150,true,true,10,'{"min_balls_remaining":1,"max_balls_remaining":1}'::jsonb,'automatic'),
('monthly_clean_finish','Clean Finish','Win 3 racks with at least 3 balls remaining for your opponent.','Monthly Objectives','monthly','win_with_balls_remaining',3,200,true,true,20,'{"min_balls_remaining":3}'::jsonb,'automatic'),
('monthly_comeback_king','Comeback King','Win a multi-rack match after losing the first rack.','Monthly Objectives','monthly','comeback_wins',1,200,true,true,30,'{}'::jsonb,'automatic'),
('monthly_giant_slayer','Giant Slayer','Beat an opponent rated at least 150 Elo above you.','Monthly Objectives','monthly','giant_slayer',1,200,true,true,40,'{}'::jsonb,'automatic'),
('monthly_rival_hunter','Rival Hunter','Beat the same opponent at least twice this month.','Monthly Objectives','monthly','rival_hunter',2,200,true,true,50,'{}'::jsonb,'automatic'),
('monthly_boardman_hunter','Boardman Hunter','Defeat Boardman once this month.','Monthly Objectives','monthly','beat_boardman',1,200,true,true,60,'{}'::jsonb,'automatic'),
('monthly_consistent_one','The Consistent One','Play official matches on 8 different days this month.','Monthly Objectives','monthly','play_on_days',8,250,true,true,70,'{}'::jsonb,'automatic'),
('monthly_championship_winner','Championship Winner','Win one weekly championship this month.','Monthly Objectives','monthly','weekly_champions',1,250,true,true,80,'{}'::jsonb,'automatic'),
('monthly_four_time_champion','Four-Time Champion','Win 4 weekly championships this month.','Monthly Objectives','monthly','weekly_champions',4,500,true,true,90,'{}'::jsonb,'automatic')
on conflict(id) do update set title=excluded.title,description=excluded.description,category=excluded.category,
challenge_type=excluded.challenge_type,condition_key=excluded.condition_key,target_count=excluded.target_count,
xp_reward=excluded.xp_reward,is_active=true,auto_enroll=true,sort_order=excluded.sort_order,
eligibility_rule=excluded.eligibility_rule,assignment_mode='automatic';

-- Expand the daily/weekly catalogue; the assignment engine rotates 3 from each pool.
insert into public.challenge_definitions
(id,title,description,category,challenge_type,condition_key,target_count,xp_reward,is_active,auto_enroll,sort_order,eligibility_rule,assignment_mode)
values
('daily_two_matches','Two at the Table','Play 2 official matches today.','Daily Missions','daily','play_matches',2,40,true,true,40,'{}'::jsonb,'automatic'),
('daily_three_matches','Keep Playing','Play 3 official matches today.','Daily Missions','daily','play_matches',3,60,true,true,50,'{}'::jsonb,'automatic'),
('daily_two_wins','Double Victory','Win 2 official matches today.','Daily Missions','daily','win_matches',2,100,true,true,60,'{}'::jsonb,'automatic'),
('daily_boardman','Boardman Hunter','Defeat Boardman today.','Daily Missions','daily','beat_boardman',1,100,true,true,70,'{}'::jsonb,'automatic'),
('daily_clean_rack','Clean Rack','Win a rack with 3+ balls remaining for your opponent.','Daily Missions','daily','win_with_balls_remaining',1,80,true,true,80,'{"min_balls_remaining":3}'::jsonb,'automatic'),
('weekly_two_days','Two-Day Regular','Play official matches on 2 different days this week.','Weekly Missions','weekly','play_on_days',2,80,true,true,40,'{}'::jsonb,'automatic'),
('weekly_three_days','Three-Day Regular','Play official matches on 3 different days this week.','Weekly Missions','weekly','play_on_days',3,120,true,true,50,'{}'::jsonb,'automatic'),
('weekly_five_wins','Five Wins','Win 5 official matches this week.','Weekly Missions','weekly','win_matches',5,300,true,true,60,'{}'::jsonb,'automatic'),
('weekly_boardman_two','Boardman Double','Defeat Boardman twice this week.','Weekly Missions','weekly','beat_boardman',2,250,true,true,70,'{}'::jsonb,'automatic'),
('weekly_giant_slayer','Giant Slayer','Beat an opponent rated 150 Elo above you this week.','Weekly Missions','weekly','giant_slayer',1,250,true,true,80,'{}'::jsonb,'automatic'),
('weekly_clean_racks','Clean Racks','Win 2 racks with 3+ balls remaining for your opponent this week.','Weekly Missions','weekly','win_with_balls_remaining',2,200,true,true,90,'{"min_balls_remaining":3}'::jsonb,'automatic')
on conflict(id) do update set title=excluded.title,description=excluded.description,category=excluded.category,
challenge_type=excluded.challenge_type,condition_key=excluded.condition_key,target_count=excluded.target_count,
xp_reward=excluded.xp_reward,is_active=true,auto_enroll=true,sort_order=excluded.sort_order,
eligibility_rule=excluded.eligibility_rule,assignment_mode='automatic';
