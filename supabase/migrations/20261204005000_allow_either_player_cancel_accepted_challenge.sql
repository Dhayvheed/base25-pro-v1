-- Allow either participant to cancel an accepted player challenge.
-- Pending challenges remain cancellable only by the challenger.
CREATE OR REPLACE FUNCTION public.cancel_player_challenge(p_challenge_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_player_id uuid;
  v_challenge public.player_challenges%rowtype;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sign-in required'; END IF;
  SELECT l.player_id INTO v_player_id FROM private.player_account_links l WHERE l.user_id=auth.uid() LIMIT 1;
  IF v_player_id IS NULL THEN RAISE EXCEPTION 'Player profile not linked'; END IF;
  SELECT * INTO v_challenge FROM public.player_challenges WHERE id=p_challenge_id FOR UPDATE;
  IF NOT FOUND OR v_player_id NOT IN (v_challenge.challenger_player_id, v_challenge.challenged_player_id) THEN
    RAISE EXCEPTION 'Challenge not found';
  END IF;
  IF v_challenge.status NOT IN ('pending','accepted') THEN
    RAISE EXCEPTION 'Only pending or accepted challenges can be cancelled';
  END IF;
  IF v_challenge.status='pending' AND v_player_id<>v_challenge.challenger_player_id THEN
    RAISE EXCEPTION 'Only the challenger can cancel a pending challenge';
  END IF;
  UPDATE public.player_challenges SET status='cancelled', responded_at=now() WHERE id=p_challenge_id;
END;
$$;
REVOKE ALL ON FUNCTION public.cancel_player_challenge(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.cancel_player_challenge(uuid) TO authenticated;

-- Preserve the existing challenge notification trigger behavior while directing
-- cancellation notices to the participant who did not cancel.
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
  v_cancelled_by uuid;
  v_cancelled_by_name text;
  v_cancel_recipient uuid;
BEGIN
  SELECT username INTO v_challenger_name FROM public.players WHERE id=new.challenger_player_id;
  SELECT username INTO v_challenged_name FROM public.players WHERE id=new.challenged_player_id;
  IF tg_op='INSERT' THEN
    INSERT INTO public.notifications(recipient_player_id,actor_player_id,notification_type,title,body,href)
    VALUES(new.challenged_player_id,new.challenger_player_id,'challenge_received','New player challenge',
      coalesce(v_challenger_name,'A BASE25 player') || ' challenged you to a match.','/challenges');
    RETURN new;
  END IF;
  IF new.status IS DISTINCT FROM old.status THEN
    IF new.status='accepted' THEN
      v_schedule_label:=to_char(new.scheduled_at AT TIME ZONE 'Africa/Lagos','Dy, DD Mon YYYY, HH12:MI AM') || ' WAT';
      UPDATE public.notifications
      SET notification_type='challenge_accepted',title='Challenge accepted',
          body='You accepted ' || coalesce(v_challenger_name,'your opponent') || '''s challenge. Match scheduled for ' || v_schedule_label || '.',
          href='/duel/' || new.id::text,read_at=NULL
      WHERE id=(
        SELECT n.id FROM public.notifications n
        WHERE n.recipient_player_id=new.challenged_player_id
          AND n.actor_player_id=new.challenger_player_id
          AND n.notification_type='challenge_received'
          AND n.created_at BETWEEN new.created_at-interval '2 minutes' AND new.created_at+interval '2 minutes'
        ORDER BY n.created_at DESC LIMIT 1
      );
      GET DIAGNOSTICS v_updated_count=ROW_COUNT;
      IF v_updated_count=0 THEN
        INSERT INTO public.notifications(recipient_player_id,actor_player_id,notification_type,title,body,href)
        VALUES(new.challenged_player_id,new.challenger_player_id,'challenge_accepted','Challenge accepted',
          'You accepted ' || coalesce(v_challenger_name,'your opponent') || '''s challenge. Match scheduled for ' || v_schedule_label || '.',
          '/duel/' || new.id::text);
      END IF;
      INSERT INTO public.notifications(recipient_player_id,actor_player_id,notification_type,title,body,href)
      VALUES(new.challenger_player_id,new.challenged_player_id,'challenge_accepted','Challenge accepted',
        coalesce(v_challenged_name,'Your opponent') || ' accepted your challenge.','/duel/' || new.id::text);
    ELSIF new.status='declined' THEN
      INSERT INTO public.notifications(recipient_player_id,actor_player_id,notification_type,title,body,href)
      VALUES(new.challenger_player_id,new.challenged_player_id,'challenge_declined','Challenge declined',
        coalesce(v_challenged_name,'Your opponent') || ' declined your challenge.','/duel/' || new.id::text);
    ELSIF new.status='expired' THEN
      INSERT INTO public.notifications(recipient_player_id,notification_type,title,body,href)
      VALUES(new.challenger_player_id,'challenge_expired','Challenge expired',
        'Your challenge to ' || coalesce(v_challenged_name,'another player') || ' expired without a response.','/duel/' || new.id::text);
    ELSIF new.status='cancelled' THEN
      SELECT l.player_id INTO v_cancelled_by FROM private.player_account_links l WHERE l.user_id=auth.uid() LIMIT 1;
      IF v_cancelled_by=new.challenged_player_id THEN
        v_cancelled_by_name:=coalesce(v_challenged_name,'Your opponent');
        v_cancel_recipient:=new.challenger_player_id;
      ELSE
        v_cancelled_by_name:=coalesce(v_challenger_name,'The challenger');
        v_cancel_recipient:=new.challenged_player_id;
      END IF;
      INSERT INTO public.notifications(recipient_player_id,actor_player_id,notification_type,title,body,href)
      VALUES(v_cancel_recipient,v_cancelled_by,'challenge_cancelled','Challenge cancelled',
        v_cancelled_by_name || ' cancelled the accepted challenge.','/duel/' || new.id::text);
    ELSIF new.status='completed' THEN
      INSERT INTO public.notifications(recipient_player_id,notification_type,title,body,href)
      VALUES
        (new.challenger_player_id,'challenge_completed','Challenge completed',
          'Your challenge against ' || coalesce(v_challenged_name,'your opponent') || ' has an official result.','/matches/' || coalesce(new.official_match_id::text,'')),
        (new.challenged_player_id,'challenge_completed','Challenge completed',
          'Your challenge against ' || coalesce(v_challenger_name,'your opponent') || ' has an official result.','/matches/' || coalesce(new.official_match_id::text,''));
    END IF;
  END IF;
  RETURN new;
END;
$$;
REVOKE ALL ON FUNCTION private.create_player_challenge_notifications() FROM public, anon, authenticated;
