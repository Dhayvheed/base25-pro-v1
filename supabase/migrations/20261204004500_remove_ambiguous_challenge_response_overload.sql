-- Remove the legacy two-argument overload so PostgREST can resolve challenge responses.
-- The three-argument function has p_reason DEFAULT NULL, so existing two-argument calls remain supported.
DROP FUNCTION IF EXISTS public.respond_to_player_challenge(uuid,boolean);
