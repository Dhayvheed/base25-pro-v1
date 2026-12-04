-- BASE25 PRO player challenge scheduling and guarded creation
alter table public.player_challenges
  add column if not exists scheduled_at timestamptz,
  add column if not exists reply_hours integer,
  add column if not exists wager_amount integer,
  add column if not exists message text;

alter table public.player_challenges
  drop constraint if exists player_challenges_reply_hours_check,
  add constraint player_challenges_reply_hours_check check (reply_hours is null or reply_hours in (1,6,12,24)),
  drop constraint if exists player_challenges_wager_amount_check,
  add constraint player_challenges_wager_amount_check check (wager_amount is null or wager_amount >= 100),
  drop constraint if exists player_challenges_message_length_check,
  add constraint player_challenges_message_length_check check (message is null or char_length(message) <= 80);

create or replace function public.create_player_challenge(
  p_opponent_player_id uuid,
  p_scheduled_at timestamptz,
  p_reply_hours integer,
  p_wager_amount integer default null,
  p_message text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_player_id uuid;
  v_challenge_id uuid;
  v_expires_at timestamptz;
  v_my_rank bigint;
  v_opponent_rank bigint;
  v_last_cooldown timestamptz;
begin
  if auth.uid() is null then raise exception 'Sign-in required'; end if;
  select l.player_id into v_player_id
  from private.player_account_links l
  join public.players p on p.id=l.player_id
  where l.user_id=auth.uid() and p.account_status in ('active','new')
  limit 1;
  if v_player_id is null then raise exception 'Your login is not linked to an active BASE25 player'; end if;
  if p_opponent_player_id is null or p_opponent_player_id=v_player_id then raise exception 'Choose another player'; end if;
  if p_reply_hours is null or p_reply_hours not in (1,6,12,24) then raise exception 'Choose a valid reply deadline'; end if;
  if p_scheduled_at is null or p_scheduled_at < now()+interval '30 minutes' or p_scheduled_at > now()+interval '8 days' then
    raise exception 'Choose a match time at least 30 minutes from now and within the next 7 days';
  end if;
  if p_wager_amount is not null and p_wager_amount<100 then raise exception 'Wager must be at least ₦100'; end if;
  if p_message is not null and char_length(p_message)>80 then raise exception 'Message must be 80 characters or fewer'; end if;
  v_expires_at:=least(now()+(p_reply_hours||' hours')::interval,p_scheduled_at-interval '30 minutes');
  if v_expires_at<=now() then raise exception 'The reply deadline must be before the match and in the future'; end if;

  with ranked as (
    select l.id,row_number() over(order by l.elo_rating desc,p.created_at asc) as rank
    from public.get_period_leaderboard_with_designation('this_week') l
    join public.players p on p.id=l.id
    where coalesce(p.designation,'regular') not in ('boardman','house_ghost')
  )
  select max(rank) filter(where id=v_player_id),max(rank) filter(where id=p_opponent_player_id)
  into v_my_rank,v_opponent_rank from ranked;
  if v_my_rank is null or v_opponent_rank is null or v_my_rank<2 or v_opponent_rank<>v_my_rank-1 then
    raise exception 'You can only challenge the player directly above you in this week’s Billiards ranking';
  end if;
  if exists(select 1 from public.player_challenges where challenger_player_id=v_player_id and (status='accepted' or (status='pending' and expires_at>now())) group by challenger_player_id having count(*)>=3) then
    raise exception 'You already have 3 open challenges';
  end if;
  if (select count(*) from public.player_challenges where challenger_player_id=v_player_id and created_at>now()-interval '1 hour')>=10 then
    raise exception 'Challenge limit reached. Try again later';
  end if;
  select max(created_at) into v_last_cooldown
  from public.player_challenges
  where status in ('declined','expired','cancelled')
    and ((challenger_player_id=v_player_id and challenged_player_id=p_opponent_player_id)
      or (challenger_player_id=p_opponent_player_id and challenged_player_id=v_player_id));
  if v_last_cooldown>now()-interval '1 hour' then raise exception 'You can challenge this player again after the 1-hour cooldown'; end if;

  update public.player_challenges set status='expired'
  where status='pending' and expires_at<=now()
    and ((challenger_player_id=v_player_id and challenged_player_id=p_opponent_player_id)
      or (challenger_player_id=p_opponent_player_id and challenged_player_id=v_player_id));

  insert into public.player_challenges(challenger_player_id,challenged_player_id,scheduled_at,reply_hours,wager_amount,message,expires_at)
  values(v_player_id,p_opponent_player_id,p_scheduled_at,p_reply_hours,p_wager_amount,nullif(trim(p_message),''),v_expires_at)
  returning id into v_challenge_id;
  return v_challenge_id;
exception when unique_violation then
  raise exception 'There is already an active challenge between these players';
end;
$$;

revoke all on function public.create_player_challenge(uuid) from public,anon,authenticated;
revoke all on function public.create_player_challenge(uuid,timestamptz,integer,integer,text) from public,anon;
grant execute on function public.create_player_challenge(uuid,timestamptz,integer,integer,text) to authenticated;
