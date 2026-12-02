-- BASE25 PRO: align Mission Manager RPC validation with monthly mission UI.
-- New migration; do not edit/replay the already-applied foundation migration.
-- Preserves existing function signatures and admin authorization checks.
-- Personalized missions must be assignment-eligible: the rotation engine filters
-- auto_enroll=true before it evaluates the personalized eligibility rule.
-- Opt-in bounties remain excluded from automatic assignment.

create or replace function public.admin_create_challenge_definition(
  p_id text,
  p_title text,
  p_description text,
  p_category text,
  p_challenge_type text,
  p_condition_key text,
  p_target_count integer,
  p_xp_reward integer,
  p_assignment_mode text,
  p_eligibility_rule jsonb,
  p_starts_at timestamp with time zone,
  p_ends_at timestamp with time zone
)
returns text
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if not private.is_base25_admin() then
    raise exception 'Admin access required';
  end if;

  if p_challenge_type not in ('daily','weekly','monthly','bounty') then
    raise exception 'Invalid mission type';
  end if;

  if p_condition_key not in (
    'play_matches',
    'win_matches',
    'beat_boardman',
    'weekly_champions',
    'play_on_days',
    'win_with_balls_remaining',
    'giant_slayer',
    'monthly_master',
    'comeback_wins',
    'rival_hunter'
  ) then
    raise exception 'Unsupported activity condition';
  end if;

  if p_assignment_mode not in ('automatic','personalized','opt_in') then
    raise exception 'Invalid assignment mode';
  end if;

  if p_target_count < 1 or p_xp_reward < 0 or p_xp_reward > 5000 then
    raise exception 'Invalid target or XP reward';
  end if;

  if p_starts_at is not null and p_ends_at is not null and p_ends_at <= p_starts_at then
    raise exception 'Mission end time must be after start time';
  end if;

  insert into public.challenge_definitions(
    id,title,description,category,challenge_type,condition_key,target_count,
    xp_reward,auto_enroll,is_active,starts_at,ends_at,assignment_mode,eligibility_rule
  )
  values(
    trim(p_id),trim(p_title),trim(p_description),
    coalesce(nullif(trim(p_category),''),'Missions'),
    p_challenge_type,p_condition_key,p_target_count,p_xp_reward,
    p_assignment_mode in ('automatic','personalized'),true,p_starts_at,p_ends_at,
    p_assignment_mode,coalesce(p_eligibility_rule,'{}'::jsonb)
  );

  return trim(p_id);
end;
$function$;

create or replace function public.admin_update_challenge_definition(
  p_id text,
  p_title text,
  p_description text,
  p_category text,
  p_challenge_type text,
  p_condition_key text,
  p_target_count integer,
  p_xp_reward integer,
  p_assignment_mode text,
  p_eligibility_rule jsonb,
  p_starts_at timestamp with time zone,
  p_ends_at timestamp with time zone,
  p_is_active boolean
)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if not private.is_base25_admin() then
    raise exception 'Admin access required';
  end if;

  if p_challenge_type not in ('daily','weekly','monthly','bounty') then
    raise exception 'Invalid mission type';
  end if;

  if p_condition_key not in (
    'play_matches',
    'win_matches',
    'beat_boardman',
    'weekly_champions',
    'play_on_days',
    'win_with_balls_remaining',
    'giant_slayer',
    'monthly_master',
    'comeback_wins',
    'rival_hunter'
  ) then
    raise exception 'Unsupported activity condition';
  end if;

  if p_assignment_mode not in ('automatic','personalized','opt_in') then
    raise exception 'Invalid assignment mode';
  end if;

  if p_target_count < 1 or p_xp_reward < 0 or p_xp_reward > 5000 then
    raise exception 'Invalid target or XP reward';
  end if;

  if p_starts_at is not null and p_ends_at is not null and p_ends_at <= p_starts_at then
    raise exception 'Mission end time must be after start time';
  end if;

  update public.challenge_definitions
  set title=trim(p_title),
      description=trim(p_description),
      category=trim(p_category),
      challenge_type=p_challenge_type,
      condition_key=p_condition_key,
      target_count=p_target_count,
      xp_reward=p_xp_reward,
      assignment_mode=p_assignment_mode,
      auto_enroll=(p_assignment_mode in ('automatic','personalized')),
      eligibility_rule=coalesce(p_eligibility_rule,'{}'::jsonb),
      starts_at=p_starts_at,
      ends_at=p_ends_at,
      is_active=p_is_active,
      updated_at=now()
  where id=p_id;

  if not found then
    raise exception 'Mission not found';
  end if;
end;
$function$;
