-- Keep challenge notification links focused on the Player Challenges tab.
create or replace function private.create_player_challenge_notifications()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_challenger_name text;
  v_challenged_name text;
  v_challenges_href text := '/challenges?tab=Player%20Challenges';
begin
  select username into v_challenger_name from public.players where id = new.challenger_player_id;
  select username into v_challenged_name from public.players where id = new.challenged_player_id;

  if tg_op = 'INSERT' then
    insert into public.notifications(recipient_player_id, actor_player_id, notification_type, title, body, href)
    values (
      new.challenged_player_id,
      new.challenger_player_id,
      'challenge_received',
      'New player challenge',
      coalesce(v_challenger_name, 'A BASE25 player') || ' challenged you to a match.',
      v_challenges_href
    );
    return new;
  end if;

  if new.status is distinct from old.status then
    if new.status = 'accepted' then
      insert into public.notifications(recipient_player_id, actor_player_id, notification_type, title, body, href)
      values (new.challenger_player_id, new.challenged_player_id, 'challenge_accepted',
        'Challenge accepted', coalesce(v_challenged_name, 'Your opponent') || ' accepted your challenge.', v_challenges_href);
    elsif new.status = 'declined' then
      insert into public.notifications(recipient_player_id, actor_player_id, notification_type, title, body, href)
      values (new.challenger_player_id, new.challenged_player_id, 'challenge_declined',
        'Challenge declined', coalesce(v_challenged_name, 'Your opponent') || ' declined your challenge.', v_challenges_href);
    elsif new.status = 'expired' then
      insert into public.notifications(recipient_player_id, notification_type, title, body, href)
      values (new.challenger_player_id, 'challenge_expired', 'Challenge expired',
        'Your challenge to ' || coalesce(v_challenged_name, 'another player') || ' expired without a response.', v_challenges_href);
    elsif new.status = 'cancelled' then
      insert into public.notifications(recipient_player_id, actor_player_id, notification_type, title, body, href)
      values (new.challenged_player_id, new.challenger_player_id, 'challenge_cancelled',
        'Challenge cancelled', coalesce(v_challenger_name, 'The challenger') || ' cancelled the challenge.', v_challenges_href);
    elsif new.status = 'completed' then
      insert into public.notifications(recipient_player_id, notification_type, title, body, href)
      values
        (new.challenger_player_id, 'challenge_completed', 'Challenge completed',
          'Your challenge against ' || coalesce(v_challenged_name, 'your opponent') || ' has an official result.', '/matches/' || coalesce(new.official_match_id::text, '')),
        (new.challenged_player_id, 'challenge_completed', 'Challenge completed',
          'Your challenge against ' || coalesce(v_challenger_name, 'your opponent') || ' has an official result.', '/matches/' || coalesce(new.official_match_id::text, ''));
    end if;
  end if;
  return new;
end;
$$;

revoke all on function private.create_player_challenge_notifications() from public, anon, authenticated;
