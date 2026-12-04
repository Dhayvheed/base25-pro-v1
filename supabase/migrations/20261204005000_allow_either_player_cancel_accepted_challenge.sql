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

-- Notify the other participant regardless of which player cancelled.
CREATE OR REPLACE FUNCTION private.create_player_challenge_notifications()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_challenger_name text;
  v_challenged_name text;
  v_cancelled_by uuid;
  v_cancelled_by_name text;
  v_cancel_recipient uuid;
BEGIN
  SELECT username INTO v_challenger_name FROM public.players WHERE id=new.challenger_player_id;
  SELECT username INTO v_challenged_name FROM public.players WHERE id=new.challenged_player_id;
  IF new.status IS DISTINCT FROM old.status AND new.status='cancelled' THEN
    SELECT l.player_id INTO v_cancelled_by
    FROM private.player_account_links l WHERE l.user_id=auth.uid() LIMIT 1;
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
  END IF;
  RETURN new;
END;
$$;
REVOKE ALL ON FUNCTION private.create_player_challenge_notifications() FROM public, anon, authenticated;
