-- BASE25 PRO: mission assignment and completion notifications
-- Notifications are created only on meaningful state transitions, not every progress tick.

create or replace function private.create_player_mission_assignment_notification()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_title text;
  v_kind text;
  v_xp integer;
  v_href text;
begin
  if tg_op = 'INSERT' and new.status in ('assigned', 'accepted') then
    select d.title, d.challenge_type, d.xp_reward
      into v_title, v_kind, v_xp
    from public.challenge_definitions d
    where d.id = new.challenge_id;

    if v_title is null then
      return new;
    end if;

    v_href := case
      when v_kind = 'daily' then '/challenges?tab=Daily%20Missions'
      when v_kind = 'weekly' then '/challenges?tab=Weekly%20Missions'
      when v_kind = 'bounty' then '/challenges?tab=Bounty%20Board'
      else '/challenges'
    end;

    insert into public.notifications
      (recipient_player_id, notification_type, title, body, href)
    values
      (new.player_id, 'mission_assigned', 'New mission assigned',
       'Your mission "' || v_title || '" is ready. Earn ' || coalesce(v_xp, 0)::text || ' XP.',
       v_href);
  end if;

  return new;
end;
$$;

drop trigger if exists player_mission_assignment_notification_trigger
  on public.player_mission_assignments;
create trigger player_mission_assignment_notification_trigger
after insert on public.player_mission_assignments
for each row
execute function private.create_player_mission_assignment_notification();

create or replace function private.create_player_mission_completion_notification()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_title text;
  v_kind text;
  v_href text;
begin
  if new.status = 'completed'
     and (tg_op = 'INSERT' or old.status is distinct from new.status) then
    select d.title, d.challenge_type
      into v_title, v_kind
    from public.challenge_definitions d
    where d.id = new.challenge_id;

    if v_title is null then
      return new;
    end if;

    v_href := case
      when v_kind = 'daily' then '/challenges?tab=Daily%20Missions'
      when v_kind = 'weekly' then '/challenges?tab=Weekly%20Missions'
      when v_kind = 'bounty' then '/challenges?tab=Bounty%20Board'
      else '/challenges'
    end;

    insert into public.notifications
      (recipient_player_id, notification_type, title, body, href)
    values
      (new.player_id, 'mission_completed', 'Mission completed',
       'You completed "' || v_title || '". Your mission progress has been updated.',
       v_href);
  end if;

  return new;
end;
$$;

drop trigger if exists player_mission_completion_notification_trigger
  on public.player_challenge_progress;
create trigger player_mission_completion_notification_trigger
after insert or update of status on public.player_challenge_progress
for each row
execute function private.create_player_mission_completion_notification();

revoke all on function private.create_player_mission_assignment_notification() from public, anon, authenticated;
revoke all on function private.create_player_mission_completion_notification() from public, anon, authenticated;
