-- BASE25 PRO: universal player-to-player challenge creation.
-- All active/new players, including Boardman and House Ghosts, may challenge and be challenged.
CREATE OR REPLACE FUNCTION public.create_player_challenge_any_player(
  p_opponent_player_id uuid,
  p_scheduled_at timestamptz,
  p_reply_hours integer,
  p_wager_amount integer DEFAULT NULL,
  p_message text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_player_id uuid;
  v_challenge_id uuid;
  v_expires_at timestamptz;
  v_last_cooldown timestamptz;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sign-in required'; END IF;

  SELECT l.player_id INTO v_player_id
  FROM private.player_account_links l
  JOIN public.players p ON p.id = l.player_id
  WHERE l.user_id = auth.uid() AND p.account_status IN ('active', 'new')
  LIMIT 1;

  IF v_player_id IS NULL THEN
    RAISE EXCEPTION 'Your login is not linked to an active BASE25 player';
  END IF;

  IF p_opponent_player_id IS NULL OR p_opponent_player_id = v_player_id THEN
    RAISE EXCEPTION 'Choose another player';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.players opponent
    WHERE opponent.id = p_opponent_player_id
      AND opponent.account_status IN ('active', 'new')
  ) THEN
    RAISE EXCEPTION 'That player cannot receive challenges';
  END IF;

  IF p_reply_hours IS NULL OR p_reply_hours NOT IN (1, 6, 12, 24) THEN
    RAISE EXCEPTION 'Choose a valid reply deadline';
  END IF;

  IF p_scheduled_at IS NULL
     OR p_scheduled_at < now() + interval '30 minutes'
     OR p_scheduled_at > now() + interval '8 days' THEN
    RAISE EXCEPTION 'Choose a match time at least 30 minutes from now and within the next 7 days';
  END IF;

  IF p_wager_amount IS NOT NULL AND p_wager_amount < 100 THEN
    RAISE EXCEPTION 'Wager must be at least ₦100';
  END IF;

  IF p_message IS NOT NULL AND char_length(p_message) > 80 THEN
    RAISE EXCEPTION 'Message must be 80 characters or fewer';
  END IF;

  v_expires_at := least(
    now() + (p_reply_hours || ' hours')::interval,
    p_scheduled_at - interval '30 minutes'
  );

  IF v_expires_at <= now() THEN
    RAISE EXCEPTION 'The reply deadline must be before the match and in the future';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.player_challenges
    WHERE challenger_player_id = v_player_id
      AND (status = 'accepted' OR (status = 'pending' AND expires_at > now()))
    GROUP BY challenger_player_id
    HAVING count(*) >= 3
  ) THEN
    RAISE EXCEPTION 'You already have 3 open challenges';
  END IF;

  IF (
    SELECT count(*)
    FROM public.player_challenges
    WHERE challenger_player_id = v_player_id
      AND created_at > now() - interval '1 hour'
  ) >= 10 THEN
    RAISE EXCEPTION 'Challenge limit reached. Try again later';
  END IF;

  SELECT max(coalesce(
    responded_at,
    CASE WHEN status = 'expired' THEN expires_at ELSE created_at END
  ))
  INTO v_last_cooldown
  FROM public.player_challenges
  WHERE status IN ('declined', 'expired', 'cancelled')
    AND (
      (challenger_player_id = v_player_id AND challenged_player_id = p_opponent_player_id)
      OR
      (challenger_player_id = p_opponent_player_id AND challenged_player_id = v_player_id)
    );

  IF v_last_cooldown > now() - interval '1 hour' THEN
    RAISE EXCEPTION 'You can challenge this player again after the 1-hour cooldown';
  END IF;

  UPDATE public.player_challenges
  SET status = 'expired'
  WHERE status = 'pending'
    AND expires_at <= now()
    AND (
      (challenger_player_id = v_player_id AND challenged_player_id = p_opponent_player_id)
      OR
      (challenger_player_id = p_opponent_player_id AND challenged_player_id = v_player_id)
    );

  INSERT INTO public.player_challenges (
    challenger_player_id,
    challenged_player_id,
    scheduled_at,
    reply_hours,
    wager_amount,
    message,
    expires_at
  )
  VALUES (
    v_player_id,
    p_opponent_player_id,
    p_scheduled_at,
    p_reply_hours,
    p_wager_amount,
    nullif(trim(p_message), ''),
    v_expires_at
  )
  RETURNING id INTO v_challenge_id;

  RETURN v_challenge_id;
EXCEPTION WHEN unique_violation THEN
  RAISE EXCEPTION 'There is already an active challenge between these players';
END;
$function$;

REVOKE ALL ON FUNCTION public.create_player_challenge_any_player(uuid, timestamptz, integer, integer, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_player_challenge_any_player(uuid, timestamptz, integer, integer, text) TO authenticated;


-- Keep the established RPC name compatible for older BASE25 clients.
-- It now delegates to the same universal player-to-player challenge policy.
CREATE OR REPLACE FUNCTION public.create_player_challenge(
  p_opponent_player_id uuid,
  p_scheduled_at timestamptz,
  p_reply_hours integer,
  p_wager_amount integer DEFAULT NULL,
  p_message text DEFAULT NULL
)
RETURNS uuid
LANGUAGE sql
SECURITY DEFINER
SET search_path TO ''
AS $function$
  SELECT public.create_player_challenge_any_player(
    p_opponent_player_id,
    p_scheduled_at,
    p_reply_hours,
    p_wager_amount,
    p_message
  );
$function$;

REVOKE ALL ON FUNCTION public.create_player_challenge(uuid, timestamptz, integer, integer, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_player_challenge(uuid, timestamptz, integer, integer, text) TO authenticated;
