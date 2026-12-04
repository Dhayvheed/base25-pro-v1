-- BASE25 PRO: retain a visible notification for the challenged player after accepting.
-- Incoming challenge alerts are shown in "Needs your reply" while pending.
-- Once accepted, convert that alert into a visible accepted/upcoming challenge notice.
CREATE OR REPLACE FUNCTION private.create_player_challenge_notifications()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_challenger_name text;
  v_challenged_name text;
  v_updated_count integer := 0;
  v_schedule_label text;
BEGIN
  SELECT username INTO v_challenger_name FROM public.players WHERE id = new.challenger_player_id;
  SELECT username INTO v_challenged_name FROM public.players WHERE id = new.challenged_player_id;

  IF tg_op = 'INSERT' THEN
    INSERT INTO public.notifications(recipient_player_id, actor_player_id, notification_type, title, body, href)
    VALUES (
      new.challenged_player_id,
      new.challenger_player_id,
      'challenge_received',
      'New player challenge',
      coalesce(v_challenger_name, 'A BASE25 player') || ' challenged you to a match.',
      '/challenges'
    );
    RETURN new;
  END IF;

  IF new.status IS DISTINCT FROM old.status THEN
    IF new.status = 'accepted' THEN
      v_schedule_label := to_char(new.scheduled_at AT TIME ZONE 'Africa/Lagos', 'Dy, DD Mon YYYY, HH12:MI AM') || ' WAT';

      -- Convert the original incoming alert so the challenged player sees
      -- the accepted/upcoming challenge in the notification history.
      UPDATE public.notifications
      SET notification_type = 'challenge_accepted',
          title = 'Challenge accepted',
          body = 'You accepted ' || coalesce(v_challenger_name, 'your opponent') || '''s challenge. Match scheduled for ' || v_schedule_label || '.',
          href = '/challenges',
          read_at = NULL
      WHERE id = (
        SELECT n.id
        FROM public.notifications n
        WHERE n.recipient_player_id = new.challenged_player_id
          AND n.actor_player_id = new.challenger_player_id
          AND n.notification_type = 'challenge_received'
          AND n.created_at BETWEEN new.created_at - interval '2 minutes' AND new.created_at + interval '2 minutes'
        ORDER BY n.created_at DESC
        LIMIT 1
      );
      GET DIAGNOSTICS v_updated_count = ROW_COUNT;

      -- If the original alert was missing, still create a status notification.
      IF v_updated_count = 0 THEN
        INSERT INTO public.notifications(recipient_player_id, actor_player_id, notification_type, title, body, href)
        VALUES (
          new.challenged_player_id,
          new.challenger_player_id,
          'challenge_accepted',
          'Challenge accepted',
          'You accepted ' || coalesce(v_challenger_name, 'your opponent') || '''s challenge. Match scheduled for ' || v_schedule_label || '.',
          '/challenges'
        );
      END IF;

      INSERT INTO public.notifications(recipient_player_id, actor_player_id, notification_type, title, body, href)
      VALUES (
        new.challenger_player_id,
        new.challenged_player_id,
        'challenge_accepted',
        'Challenge accepted',
        coalesce(v_challenged_name, 'Your opponent') || ' accepted your challenge.',
        '/challenges'
      );
    ELSIF new.status = 'declined' THEN
      INSERT INTO public.notifications(recipient_player_id, actor_player_id, notification_type, title, body, href)
      VALUES (new.challenger_player_id, new.challenged_player_id, 'challenge_declined',
        'Challenge declined', coalesce(v_challenged_name, 'Your opponent') || ' declined your challenge.', '/challenges');
    ELSIF new.status = 'expired' THEN
      INSERT INTO public.notifications(recipient_player_id, notification_type, title, body, href)
      VALUES (new.challenger_player_id, 'challenge_expired', 'Challenge expired',
        'Your challenge to ' || coalesce(v_challenged_name, 'another player') || ' expired without a response.', '/challenges');
    ELSIF new.status = 'cancelled' THEN
      INSERT INTO public.notifications(recipient_player_id, actor_player_id, notification_type, title, body, href)
      VALUES (new.challenged_player_id, new.challenger_player_id, 'challenge_cancelled',
        'Challenge cancelled', coalesce(v_challenger_name, 'The challenger') || ' cancelled the challenge.', '/challenges');
    ELSIF new.status = 'completed' THEN
      INSERT INTO public.notifications(recipient_player_id, notification_type, title, body, href)
      VALUES
        (new.challenger_player_id, 'challenge_completed', 'Challenge completed',
          'Your challenge against ' || coalesce(v_challenged_name, 'your opponent') || ' has an official result.', '/matches/' || coalesce(new.official_match_id::text, '')),
        (new.challenged_player_id, 'challenge_completed', 'Challenge completed',
          'Your challenge against ' || coalesce(v_challenger_name, 'your opponent') || ' has an official result.', '/matches/' || coalesce(new.official_match_id::text, ''));
    END IF;
  END IF;
  RETURN new;
END;
$$;

REVOKE ALL ON FUNCTION private.create_player_challenge_notifications() FROM public, anon, authenticated;
