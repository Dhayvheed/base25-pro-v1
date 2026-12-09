-- MATCH POOL v2 SELF-TEST. Run on a DEV BRANCH after applying the migration. Ends with an intentional error that rolls everything back.
-- The error message lists the results: every line must start with "ok". Any "FAIL" means do not launch.
DO $$
DECLARE
  v_admin uuid; r text := ''; mid uuid; codes jsonb; first_batch jsonb; c1 text; c2 text; c3_id uuid; j jsonb; ids uuid[]; i integer; request_one uuid := gen_random_uuid();
BEGIN
  SELECT user_id INTO v_admin FROM private.staff_accounts WHERE is_active AND role='owner' LIMIT 1;
  IF v_admin IS NULL THEN RAISE EXCEPTION 'No active admin found. Add one first.'; END IF;

  -- ADMIN: create + open + issue codes worth N2,000 and N3,000 (the cash received)
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.headers', json_build_object('x-forwarded-for', 'match-pool-selftest-' || gen_random_uuid()::text)::text, true);
  SET LOCAL ROLE authenticated;
  mid := public.pool_admin_create_match('Self test', 'Player A', 'Player B', null, null, 1000, 50000);
  PERFORM public.pool_admin_open(mid);
  first_batch := public.pool_admin_generate_codes_idempotent(mid, 1, 200000, ARRAY['seat 1'], request_one);
  codes := first_batch || public.pool_admin_generate_codes_idempotent(mid, 1, 300000, ARRAY['seat 2'], gen_random_uuid());
  c1 := codes->0->>'code'; c2 := codes->1->>'code';
  j := public.pool_admin_generate_codes_idempotent(mid, 1, 200000, ARRAY['seat 1'], request_one);
  IF j->0->>'code' <> c1 THEN r := r || E'\nFAIL idempotent retry returned a different code'; END IF;
  j := public.pool_admin_recover_code_batch(request_one);
  r := r || E'\nok  code batch can be retried and recovered without duplicate issuance';
  IF j->0->>'code' <> c1 OR (SELECT count(*) FROM public.pool_codes WHERE match_id=mid) <> 2 THEN
    r := r || E'\nFAIL idempotent recovery created duplicate codes';
  END IF;
  BEGIN
    PERFORM public.pool_admin_generate_codes_idempotent(mid, 1, 300000, ARRAY['seat 1'], request_one);
    r := r || E'\nFAIL request ID accepted a changed payload';
  EXCEPTION WHEN OTHERS THEN
    r := r || E'\nok  request ID cannot be reused with a different payload';
  END;
  BEGIN PERFORM public.pool_admin_generate_codes_idempotent(mid, 1, 10000, null, gen_random_uuid()); r := r || E'\nFAIL amount below N500 accepted'; EXCEPTION WHEN OTHERS THEN r := r || E'\nok  amount below N500 rejected'; END;
  RESET ROLE;

  -- VIEWERS
  PERFORM set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
  SET LOCAL ROLE anon;
  j := public.pool_viewer_enter('WRONG');
  r := r || E'\n' || CASE WHEN j->>'error' = 'invalid_code' THEN 'ok  invalid code rejected' ELSE 'FAIL invalid code' END;
  FOR i IN 1..9 LOOP
    IF i % 3 = 0 THEN j := public.pool_viewer_state('BAD-STATE-' || i);
    ELSIF i % 3 = 1 THEN j := public.pool_viewer_enter('BAD-ENTER-' || i);
    ELSE j := public.pool_viewer_place('BAD-PLACE-' || i, 'a', 50000);
    END IF;
  END LOOP;
  j := public.pool_viewer_state('BAD-FINAL');
  r := r || E'\n' || CASE WHEN j->>'error' = 'too_many_attempts' THEN 'ok  shared throttle blocks guessing across enter/state/place' ELSE 'FAIL endpoint throttle bypass' END;
  j := public.pool_viewer_enter(c1); j := public.pool_viewer_enter(c2);
  j := public.pool_viewer_state(c1);
  r := r || E'\n' || CASE WHEN (j->'state'->'viewer'->>'balance_kobo')::bigint = 200000 THEN 'ok  viewer sees balance N2,000' ELSE 'FAIL balance' END;

  j := public.pool_viewer_place(c1, 'a', 12345);
  r := r || E'\n' || CASE WHEN j->>'error' = 'invalid_amount' THEN 'ok  non-whole-naira amount rejected' ELSE 'FAIL invalid amount' END;
  j := public.pool_viewer_place(c1, 'a', 50000);
  r := r || E'\n' || CASE WHEN (j->>'ok')::boolean AND (j->'state'->'viewer'->>'balance_kobo')::bigint = 150000 THEN 'ok  staked N500: balance now N1,500' ELSE 'FAIL first stake ' || j::text END;
  j := public.pool_viewer_place(c1, 'a', 100000);
  r := r || E'\n' || CASE WHEN (j->>'ok')::boolean AND (j->'state'->'viewer'->>'balance_kobo')::bigint = 50000 THEN 'ok  staked N1,000 more with the remaining balance: N500 left' ELSE 'FAIL second stake' END;
  j := public.pool_viewer_place(c1, 'a', 100000);
  r := r || E'\n' || CASE WHEN j->>'error' = 'insufficient_balance' THEN 'ok  cannot stake more than the balance' ELSE 'FAIL overstake allowed' END;
  j := public.pool_viewer_place(c1, 'b', 50000);
  r := r || E'\n' || CASE WHEN j->>'error' = 'side_locked' THEN 'ok  cannot switch to the other player' ELSE 'FAIL side switch allowed' END;
  j := public.pool_viewer_place(c1, 'a', 20000);
  r := r || E'\n' || CASE WHEN j->>'error' = 'below_minimum' THEN 'ok  below N500 rejected unless it is the whole balance' ELSE 'FAIL below minimum allowed' END;
  j := public.pool_viewer_place(c2, 'b', 200000);
  r := r || E'\n' || CASE WHEN (j->>'ok')::boolean AND (j->'state'->'viewer'->>'balance_kobo')::bigint = 100000 THEN 'ok  second viewer staked N2,000 on B, N1,000 left' ELSE 'FAIL second viewer' END;
  j := public.pool_viewer_state(c1);
  r := r || E'\n' || CASE WHEN (j->'state'->'pools'->>'a_kobo')::bigint = 150000 AND (j->'state'->'pools'->>'b_kobo')::bigint = 200000 AND (j->'state'->'my'->>'if_win_kobo')::bigint = 330000
                          THEN 'ok  pools A=N1,500 B=N2,000 and live payout if A wins = N3,300' ELSE 'FAIL pools/live ' || (j->'state')::text END;
  BEGIN PERFORM 1 FROM public.pool_stakes LIMIT 1; r := r || E'\nFAIL anon can read stakes'; EXCEPTION WHEN OTHERS THEN r := r || E'\nok  anon cannot read tables'; END;
  BEGIN PERFORM public.pool_admin_lock(mid); r := r || E'\nFAIL anon can lock'; EXCEPTION WHEN OTHERS THEN r := r || E'\nok  anon cannot call admin functions'; END;
  RESET ROLE;

  -- ADMIN: overview + lock
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;
  -- Revoke an unused N1,000 code and verify its cash remains visible until refunded.
  codes := public.pool_admin_generate_codes_idempotent(mid, 1, 100000, ARRAY['seat 3'], gen_random_uuid());
  SELECT id INTO c3_id FROM public.pool_codes WHERE match_id=mid AND ticket_no=3;
  PERFORM public.pool_admin_revoke_code(c3_id);
  j := public.pool_admin_overview(mid);
  r := r || E'\n' || CASE WHEN (j->'codes'->>'credit_kobo')::bigint = 600000 AND (j->'codes'->>'active_credit_kobo')::bigint = 500000 AND (j->'codes'->>'revoked_refund_due_kobo')::bigint = 100000
                          THEN 'ok  gross receipts include revoked code and refund is separately due' ELSE 'FAIL revoked cash reconciliation ' || j::text END;
  PERFORM public.pool_admin_mark_paid(c3_id);
  j := public.pool_admin_overview(mid);
  r := r || E'\n' || CASE WHEN (j->'codes'->>'revoked_refund_due_kobo')::bigint = 0 AND (j->'codes'->>'revoked_refunded_kobo')::bigint = 100000
                          THEN 'ok  revoked cash refund is recorded separately' ELSE 'FAIL revoked refund payment ' || j::text END;
  r := r || E'\n' || CASE WHEN (j->'codes'->>'unstaked_now_kobo')::bigint = 150000 AND (j->'exposure'->'if_a_wins'->>'max_payout_kobo')::bigint = 330000
                          THEN 'ok  active credit and payout exposure exclude refunded revoked code' ELSE 'FAIL active credit overview ' || j::text END;
  PERFORM public.pool_admin_lock(mid);
  RESET ROLE;
  PERFORM set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true); SET LOCAL ROLE anon;
  j := public.pool_viewer_place(c2, 'b', 100000);
  r := r || E'\n' || CASE WHEN j->>'error' = 'pool_closed' THEN 'ok  after lock nobody can stake (view only)' ELSE 'FAIL staked after lock' END;
  RESET ROLE;

  -- ADMIN: publish A. Expect pool N3,500 = payouts N3,300 + fee N200; unused balances N1,500.
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;
  j := public.pool_admin_publish_winner(mid, 'a');
  r := r || E'\n' || CASE WHEN (j->>'total_kobo')::bigint = 350000 AND (j->>'fee_kobo')::bigint = 20000 AND (j->>'paid_out_kobo')::bigint = 330000 AND (j->>'dust_kobo')::bigint = 0 AND (j->>'unstaked_kobo')::bigint = 150000
                          THEN 'ok  settlement: staked N3,500 = winners N3,300 + fee N200; unused N1,500 returned' ELSE 'FAIL settlement ' || j::text END;
  BEGIN PERFORM public.pool_admin_publish_winner(mid, 'b'); r := r || E'\nFAIL published twice'; EXCEPTION WHEN OTHERS THEN r := r || E'\nok  cannot publish twice'; END;
  RESET ROLE;
  PERFORM set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true); SET LOCAL ROLE anon;
  j := public.pool_viewer_state(c1);
  r := r || E'\n' || CASE WHEN j->'state'->'my'->>'result' = 'won' AND (j->'state'->'my'->>'payout_kobo')::bigint = 330000 AND (j->'state'->'my'->>'cash_due_kobo')::bigint = 380000
                          THEN 'ok  winner collects N3,300 winnings + N500 unused = N3,800' ELSE 'FAIL winner view ' || (j->'state'->'my')::text END;
  j := public.pool_viewer_state(c2);
  r := r || E'\n' || CASE WHEN j->'state'->'my'->>'result' = 'lost' AND (j->'state'->'my'->>'cash_due_kobo')::bigint = 100000 THEN 'ok  loser gets back only the unused N1,000' ELSE 'FAIL loser view' END;
  RESET ROLE;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true); SET LOCAL ROLE authenticated;
  PERFORM public.pool_admin_mark_paid((SELECT id FROM public.pool_codes WHERE match_id = mid AND ticket_no = 1));
  BEGIN PERFORM public.pool_admin_mark_paid((SELECT id FROM public.pool_codes WHERE match_id = mid AND ticket_no = 1)); r := r || E'\nFAIL paid twice'; EXCEPTION WHEN OTHERS THEN r := r || E'\nok  cash handed back once, cannot repeat'; END;

  -- EDGE: leftover under N500 may be staked only as the whole balance
  mid := public.pool_admin_create_match('Edge', 'Left', 'Right', null, null, 1000, 50000);
  PERFORM public.pool_admin_open(mid);
  codes := public.pool_admin_generate_codes_idempotent(mid, 1, 130000, null, gen_random_uuid()); c1 := codes->0->>'code';
  RESET ROLE; PERFORM set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true); SET LOCAL ROLE anon;
  j := public.pool_viewer_enter(c1); j := public.pool_viewer_place(c1, 'a', 100000);
  j := public.pool_viewer_place(c1, 'a', 20000);
  r := r || E'\n' || CASE WHEN j->>'error' = 'below_minimum' THEN 'ok  N200 of the remaining N300 rejected' ELSE 'FAIL partial dust allowed' END;
  j := public.pool_viewer_place(c1, 'a', 30000);
  r := r || E'\n' || CASE WHEN (j->>'ok')::boolean AND (j->'state'->'viewer'->>'balance_kobo')::bigint = 0 THEN 'ok  whole remaining N300 can be staked, balance N0' ELSE 'FAIL whole-balance stake' END;
  RESET ROLE;

  RAISE EXCEPTION E'MATCH POOL v2 SELF-TEST (rolled back). Every line must start with ok:%', r;
END $$;