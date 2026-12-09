-- =====================================================================
-- BASE25 MATCH POOL v2 (pari-mutuel viewer pool with a cash BALANCE per code). ADDITIVE ONLY.
-- Replaces the earlier draft migration (never applied). Touches no existing table.
-- Money is integer KOBO (100 kobo = 1 naira).
-- Requirements: private.viewer_pool_is_owner(), pgcrypto in schema "extensions". Optional: public.players(id).
--
-- HOW THE BALANCE WORKS
--   * Staff receive cash, then create a code worth exactly that amount (credit_kobo).
--   * balance = credit - everything already staked with that code. It is never stored, always derived, so it cannot drift.
--   * A viewer may stake any whole-naira amount from N500 up to their balance, and may stake again later with what is left.
--     (A stake below N500 is allowed only when it uses the entire remaining balance, so no dust is stuck.)
--   * Every code backs ONE player: the first stake picks the side, later stakes go on the same side.
--   * Money never staked is returned in cash after the match; the admin desk shows exactly how much per code.
-- =====================================================================

-- 1. TABLES ------------------------------------------------------------
create table if not exists public.pool_matches (
  id               uuid primary key default gen_random_uuid(),
  title            text not null check (char_length(title) between 3 and 80),
  player_a_name    text not null check (char_length(player_a_name) between 1 and 40),
  player_b_name    text not null check (char_length(player_b_name) between 1 and 40),
  player_a_id      uuid references public.players(id) on delete set null,
  player_b_id      uuid references public.players(id) on delete set null,
  status           text not null default 'draft' check (status in ('draft','open','locked','settled','cancelled')),
  fee_bps          integer not null default 1000 check (fee_bps between 0 and 3000),   -- 1000 = 10.00%, always shown to viewers as a percentage
  min_stake_kobo   bigint  not null default 50000 check (min_stake_kobo >= 50000),      -- N500
  winner           text check (winner in ('a','b')),
  total_pool_kobo  bigint, fee_kobo bigint, paid_out_kobo bigint, dust_kobo bigint, unstaked_kobo bigint,   -- written when settled
  locked_at        timestamptz, settled_at timestamptz,
  created_by       uuid, created_at timestamptz not null default now(),
  constraint pool_players_differ check (lower(player_a_name) <> lower(player_b_name)),
  constraint pool_settled_needs_winner check (status <> 'settled' or (winner is not null and settled_at is not null)),
  constraint pool_never_overpay check (paid_out_kobo is null or total_pool_kobo is null or paid_out_kobo + coalesce(fee_kobo,0) <= total_pool_kobo)
);

create table if not exists public.pool_codes (
  id           uuid primary key default gen_random_uuid(),
  match_id     uuid not null references public.pool_matches(id) on delete cascade,
  ticket_no    integer not null,
  code_hash    text not null unique,                 -- sha256 of the normalised code. The plain code is shown to the admin once.
  holder_label text,                                 -- admin note, e.g. "Seat 12". Never shown to viewers.
  credit_kobo  bigint not null check (credit_kobo >= 50000 and credit_kobo % 100 = 0),   -- the cash actually received
  status       text not null default 'active' check (status in ('active','revoked')),
  paid_at      timestamptz,                          -- set when staff hand back winnings and/or unused balance in cash
  created_by   uuid, created_at timestamptz not null default now(),
  unique (match_id, ticket_no)
);

create table if not exists public.pool_viewers (        -- temporary profile, created the first time a code is used
  id           uuid primary key default gen_random_uuid(),
  code_id      uuid not null unique references public.pool_codes(id) on delete cascade,
  nickname     text not null,
  created_at   timestamptz not null default now(),
  last_seen_at timestamptz not null default now()
);

create table if not exists public.pool_stakes (          -- many stakes per code allowed, always on the same side
  id          uuid primary key default gen_random_uuid(),
  match_id    uuid not null references public.pool_matches(id) on delete cascade,
  code_id     uuid not null references public.pool_codes(id) on delete cascade,
  viewer_id   uuid not null references public.pool_viewers(id) on delete cascade,
  side        text not null check (side in ('a','b')),
  stake_kobo  bigint not null check (stake_kobo > 0 and stake_kobo % 100 = 0),
  placed_at   timestamptz not null default now(),
  payout_kobo bigint check (payout_kobo is null or payout_kobo >= 0),
  result      text check (result in ('won','lost','refunded'))
);
create index if not exists pool_stakes_match_idx on public.pool_stakes(match_id, side);
create index if not exists pool_stakes_code_idx  on public.pool_stakes(code_id);

create table if not exists public.pool_events (          -- audit trail
  id bigserial primary key, match_id uuid references public.pool_matches(id) on delete cascade,
  actor uuid, action text not null, detail jsonb not null default '{}'::jsonb, created_at timestamptz not null default now()
);
create table if not exists public.pool_attempts (        -- failed code attempts, for throttling
  id bigserial primary key, ip_hash text not null, attempted_at timestamptz not null default now()
);
create index if not exists pool_attempts_idx on public.pool_attempts(ip_hash, attempted_at);

-- 2. LOCK DOWN: tables are admin-read-only. Viewers only ever use the functions below. -----
alter table public.pool_matches  enable row level security;
alter table public.pool_codes    enable row level security;
alter table public.pool_viewers  enable row level security;
alter table public.pool_stakes   enable row level security;
alter table public.pool_events   enable row level security;
alter table public.pool_attempts enable row level security;
revoke all on public.pool_matches, public.pool_codes, public.pool_viewers, public.pool_stakes, public.pool_events, public.pool_attempts from anon, authenticated;
grant select on public.pool_matches, public.pool_codes, public.pool_viewers, public.pool_stakes, public.pool_events to authenticated;
create policy pool_matches_admin_read on public.pool_matches for select to authenticated using (private.viewer_pool_is_owner());
create policy pool_codes_admin_read   on public.pool_codes   for select to authenticated using (private.viewer_pool_is_owner());
create policy pool_viewers_admin_read on public.pool_viewers for select to authenticated using (private.viewer_pool_is_owner());
create policy pool_stakes_admin_read  on public.pool_stakes  for select to authenticated using (private.viewer_pool_is_owner());
create policy pool_events_admin_read  on public.pool_events  for select to authenticated using (private.viewer_pool_is_owner());
-- (No insert/update/delete grants: every write goes through the security-definer functions.)

-- 3. PURE MONEY MATHS ----------------------------------------------------
-- Fee is taken from the LOSING pool only, so winners always get at least their stake back.
-- payout = stake + floor( stake * (losing_pool - fee) / winning_pool ). Floors => payouts + fee <= total staked, always.
-- If the other side is empty there is nothing to win, so the stake is simply returned (no fee).
create or replace function public.pool_payout(p_stake bigint, p_side_pool bigint, p_other_pool bigint, p_fee_bps integer)
returns bigint language sql immutable set search_path = '' as $$
  select case
    when p_stake <= 0 or p_side_pool <= 0 then 0::bigint
    when p_other_pool <= 0 then p_stake
    else p_stake + floor( (p_stake::numeric * (p_other_pool - (p_other_pool * p_fee_bps / 10000))::numeric) / p_side_pool::numeric )::bigint
  end $$;

create or replace function public.pool_normalize_code(p text) returns text language sql immutable set search_path = '' as $$
  select upper(regexp_replace(coalesce(p, ''), '[^A-Za-z0-9]', '', 'g')) $$;
create or replace function public.pool_hash_code(p text) returns text language sql immutable set search_path = '' as $$
  select encode(extensions.digest(public.pool_normalize_code(p), 'sha256'), 'hex') $$;
create or replace function public.pool_random_code() returns text language plpgsql volatile set search_path = '' as $$
declare alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; b bytea := extensions.gen_random_bytes(10); s text := ''; i integer;
begin
  for i in 0..9 loop s := s || substr(alphabet, (get_byte(b, i) & 31) + 1, 1); end loop;
  return substr(s, 1, 5) || '-' || substr(s, 6, 5);
end $$;
revoke all on function public.pool_random_code() from public, anon, authenticated;
revoke all on function public.pool_normalize_code(text) from public, anon, authenticated;
revoke all on function public.pool_hash_code(text) from public, anon, authenticated;

-- 4. INTERNAL HELPERS -------------------------------------------------------
create or replace function public.pool_require_admin() returns uuid language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null or not private.viewer_pool_is_owner() then raise exception 'Only a BASE25 administrator can do this'; end if;
  return auth.uid();
end $$;
revoke all on function public.pool_require_admin() from public, anon, authenticated;

-- The single place that decides what a viewer may see.
create or replace function public.pool_build_state(p_code_id uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  c public.pool_codes%rowtype; m public.pool_matches%rowtype; v public.pool_viewers%rowtype;
  a_pool bigint; b_pool bigint; a_n integer; b_n integer; my_side text; my_staked bigint; my_if_win bigint := 0; my_result text; my_payout bigint; balance bigint; due bigint;
begin
  select * into c from public.pool_codes where id = p_code_id;
  select * into m from public.pool_matches where id = c.match_id;
  select * into v from public.pool_viewers where code_id = c.id;
  select coalesce(sum(stake_kobo) filter (where side = 'a'), 0), coalesce(sum(stake_kobo) filter (where side = 'b'), 0),
         count(distinct code_id) filter (where side = 'a'), count(distinct code_id) filter (where side = 'b')
    into a_pool, b_pool, a_n, b_n from public.pool_stakes where match_id = m.id;
  select min(side), coalesce(sum(stake_kobo), 0), min(result), sum(payout_kobo) into my_side, my_staked, my_result, my_payout from public.pool_stakes where code_id = c.id;
  balance := c.credit_kobo - my_staked;
  if my_side is not null then
    select coalesce(sum(public.pool_payout(stake_kobo, case my_side when 'a' then a_pool else b_pool end, case my_side when 'a' then b_pool else a_pool end, m.fee_bps)), 0)
      into my_if_win from public.pool_stakes where code_id = c.id;     -- live: moves as other people stake
  end if;
  due := case when m.status in ('settled', 'cancelled') then coalesce(my_payout, 0) + balance else null end;

  return jsonb_build_object(
    'viewer', jsonb_build_object('nickname', v.nickname, 'ticket_no', c.ticket_no, 'credit_kobo', c.credit_kobo, 'staked_kobo', my_staked, 'balance_kobo', balance),
    'match', jsonb_build_object('id', m.id, 'title', m.title, 'status', m.status, 'player_a', m.player_a_name, 'player_b', m.player_b_name,
      'fee_percent', m.fee_bps / 100.0, 'min_stake_kobo', m.min_stake_kobo, 'winner', case when m.status = 'settled' then m.winner else null end),
    'pools', jsonb_build_object('a_kobo', a_pool, 'b_kobo', b_pool, 'total_kobo', a_pool + b_pool, 'a_voters', a_n, 'b_voters', b_n),
    'my', jsonb_build_object('side', my_side, 'staked_kobo', my_staked, 'if_win_kobo', case when my_side is null then null else my_if_win end,
      'result', my_result, 'payout_kobo', my_payout, 'cash_due_kobo', due, 'collected', c.paid_at is not null),
    'server_time', now());
end $$;
revoke all on function public.pool_build_state(uuid) from public, anon, authenticated;

-- 5. VIEWER FUNCTIONS (anyone holding a valid code). Errors come back as {ok:false,error:"..."}; never raw database errors. ----
create or replace function public.pool_viewer_enter(p_code text) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_ip text; v_hash text; c public.pool_codes%rowtype; v_id uuid;
begin
  v_ip := coalesce(nullif(current_setting('request.headers', true), '')::json ->> 'x-forwarded-for', 'unknown');
  v_hash := encode(extensions.digest(v_ip, 'sha256'), 'hex');
  delete from public.pool_attempts where attempted_at < now() - interval '1 day';
  if (select count(*) from public.pool_attempts where ip_hash = v_hash and attempted_at > now() - interval '10 minutes') >= 10 then
    return jsonb_build_object('ok', false, 'error', 'too_many_attempts');
  end if;
  select * into c from public.pool_codes where code_hash = public.pool_hash_code(p_code);
  if c.id is null then
    insert into public.pool_attempts(ip_hash) values (v_hash);
    return jsonb_build_object('ok', false, 'error', 'invalid_code');
  end if;
  if c.status = 'revoked' then return jsonb_build_object('ok', false, 'error', 'code_revoked'); end if;
  -- First use creates the temporary profile. Later use, even from another phone, returns the SAME profile.
  insert into public.pool_viewers(code_id, nickname) values (c.id, 'Viewer ' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 4)))
  on conflict (code_id) do update set last_seen_at = now() returning id into v_id;
  return jsonb_build_object('ok', true, 'state', public.pool_build_state(c.id));
end $$;

create or replace function public.pool_viewer_state(p_code text) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare c public.pool_codes%rowtype;
begin
  select * into c from public.pool_codes where code_hash = public.pool_hash_code(p_code);
  if c.id is null then return jsonb_build_object('ok', false, 'error', 'invalid_code'); end if;
  if c.status = 'revoked' then return jsonb_build_object('ok', false, 'error', 'code_revoked'); end if;
  update public.pool_viewers set last_seen_at = now() where code_id = c.id;
  return jsonb_build_object('ok', true, 'state', public.pool_build_state(c.id));
end $$;

-- Stake part (or all) of the balance on a player. The database, not the screen, enforces every limit.
create or replace function public.pool_viewer_place(p_code text, p_side text, p_amount_kobo bigint) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare c public.pool_codes%rowtype; m public.pool_matches%rowtype; v public.pool_viewers%rowtype; cur_side text; staked bigint; balance bigint;
begin
  if p_side not in ('a', 'b') then return jsonb_build_object('ok', false, 'error', 'invalid_side'); end if;
  if p_amount_kobo is null or p_amount_kobo <= 0 or p_amount_kobo % 100 <> 0 then return jsonb_build_object('ok', false, 'error', 'invalid_amount'); end if;
  select * into c from public.pool_codes where code_hash = public.pool_hash_code(p_code);
  if c.id is null then return jsonb_build_object('ok', false, 'error', 'invalid_code'); end if;
  if c.status = 'revoked' then return jsonb_build_object('ok', false, 'error', 'code_revoked'); end if;

  select * into m from public.pool_matches where id = c.match_id for share;       -- admin "lock" takes FOR UPDATE: no stake can slip in after the lock
  if m.status <> 'open' then return jsonb_build_object('ok', false, 'error', case when m.status = 'draft' then 'not_open' else 'pool_closed' end); end if;

  perform 1 from public.pool_codes where id = c.id for update;                     -- two quick taps on one code are processed one after the other
  select * into v from public.pool_viewers where code_id = c.id;
  if v.id is null then
    insert into public.pool_viewers(code_id, nickname) values (c.id, 'Viewer ' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 4))) returning * into v;
  end if;
  select min(side), coalesce(sum(stake_kobo), 0) into cur_side, staked from public.pool_stakes where code_id = c.id;
  balance := c.credit_kobo - staked;

  if p_amount_kobo > balance then return jsonb_build_object('ok', false, 'error', 'insufficient_balance'); end if;
  if cur_side is not null and cur_side <> p_side then return jsonb_build_object('ok', false, 'error', 'side_locked'); end if;
  if p_amount_kobo < m.min_stake_kobo and p_amount_kobo <> balance then return jsonb_build_object('ok', false, 'error', 'below_minimum'); end if;

  insert into public.pool_stakes(match_id, code_id, viewer_id, side, stake_kobo) values (m.id, c.id, v.id, p_side, p_amount_kobo);
  return jsonb_build_object('ok', true, 'state', public.pool_build_state(c.id));
end $$;

-- 6. ADMIN FUNCTIONS (each checks is_base25_admin) ----------------------------
create or replace function public.pool_admin_create_match(p_title text, p_a_name text, p_b_name text, p_a_id uuid default null, p_b_id uuid default null,
  p_fee_bps integer default 1000, p_min_stake_kobo bigint default 50000) returns uuid language plpgsql volatile security definer set search_path = '' as $$
declare v_admin uuid := public.pool_require_admin(); v_id uuid;
begin
  insert into public.pool_matches(title, player_a_name, player_b_name, player_a_id, player_b_id, fee_bps, min_stake_kobo, created_by)
  values (trim(p_title), trim(p_a_name), trim(p_b_name), p_a_id, p_b_id, p_fee_bps, p_min_stake_kobo, v_admin) returning id into v_id;
  insert into public.pool_events(match_id, actor, action, detail) values (v_id, v_admin, 'MATCH_CREATED', jsonb_build_object('fee_bps', p_fee_bps));
  return v_id;
end $$;

create or replace function public.pool_admin_open(p_match uuid) returns void language plpgsql volatile security definer set search_path = '' as $$
declare v_admin uuid := public.pool_require_admin(); m public.pool_matches%rowtype;
begin
  select * into m from public.pool_matches where id = p_match for update;
  if m.id is null then raise exception 'Match not found'; end if;
  if m.status <> 'draft' then raise exception 'Only a draft match can be opened'; end if;
  update public.pool_matches set status = 'open' where id = m.id;
  insert into public.pool_events(match_id, actor, action) values (m.id, v_admin, 'POOL_OPENED');
end $$;

create or replace function public.pool_admin_lock(p_match uuid) returns void language plpgsql volatile security definer set search_path = '' as $$
declare v_admin uuid := public.pool_require_admin(); m public.pool_matches%rowtype;
begin
  select * into m from public.pool_matches where id = p_match for update;          -- waits for any in-flight stake, then blocks new ones
  if m.id is null then raise exception 'Match not found'; end if;
  if m.status <> 'open' then raise exception 'Only an open pool can be locked'; end if;
  update public.pool_matches set status = 'locked', locked_at = now() where id = m.id;
  insert into public.pool_events(match_id, actor, action) values (m.id, v_admin, 'POOL_LOCKED');
end $$;

-- The admin states the cash received FIRST; each code is worth exactly that amount.
create or replace function public.pool_admin_generate_codes(p_match uuid, p_count integer, p_credit_kobo bigint, p_labels text[] default null) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare v_admin uuid := public.pool_require_admin(); m public.pool_matches%rowtype; i integer; n integer; v_code text; tries integer; res jsonb := '[]'::jsonb; lbl text;
begin
  select * into m from public.pool_matches where id = p_match for update;
  if m.id is null then raise exception 'Match not found'; end if;
  if m.status not in ('draft', 'open') then raise exception 'Codes can only be created before the pool is locked'; end if;
  if p_count < 1 or p_count > 100 then raise exception 'Create between 1 and 100 codes at a time'; end if;
  if p_credit_kobo is null or p_credit_kobo < m.min_stake_kobo or p_credit_kobo % 100 <> 0 then raise exception 'Enter the cash received in whole naira (minimum N500)'; end if;
  select coalesce(max(ticket_no), 0) into n from public.pool_codes where match_id = m.id;
  for i in 1..p_count loop
    n := n + 1; tries := 0; lbl := nullif(trim(coalesce(p_labels[i], '')), '');
    loop
      v_code := public.pool_random_code(); tries := tries + 1;
      begin
        insert into public.pool_codes(match_id, ticket_no, code_hash, holder_label, credit_kobo, created_by)
        values (m.id, n, public.pool_hash_code(v_code), lbl, p_credit_kobo, v_admin);
        exit;
      exception when unique_violation then
        if tries >= 5 then raise exception 'Could not generate a unique code. Try again'; end if;
      end;
    end loop;
    res := res || jsonb_build_object('ticket_no', n, 'code', v_code, 'credit_kobo', p_credit_kobo, 'holder_label', lbl);   -- plain code returned ONCE, never stored
  end loop;
  insert into public.pool_events(match_id, actor, action, detail) values (m.id, v_admin, 'CODES_CREATED', jsonb_build_object('count', p_count, 'credit_kobo', p_credit_kobo));
  return res;
end $$;

create or replace function public.pool_admin_revoke_code(p_code_id uuid) returns void language plpgsql volatile security definer set search_path = '' as $$
declare v_admin uuid := public.pool_require_admin(); c public.pool_codes%rowtype; m public.pool_matches%rowtype;
begin
  select * into c from public.pool_codes where id = p_code_id;
  if c.id is null then raise exception 'Code not found'; end if;
  select * into m from public.pool_matches where id = c.match_id for update;
  if m.status in ('settled', 'cancelled') then raise exception 'This match is already closed'; end if;
  if exists (select 1 from public.pool_stakes where code_id = c.id) then raise exception 'A stake was already placed with this code. Cancel the match to refund instead'; end if;
  update public.pool_codes set status = 'revoked' where id = c.id;
  insert into public.pool_events(match_id, actor, action, detail) values (m.id, v_admin, 'CODE_REVOKED', jsonb_build_object('ticket_no', c.ticket_no));
end $$;

-- Publish the winner: every payout in one transaction, with a hard safety check.
create or replace function public.pool_admin_publish_winner(p_match uuid, p_winner text) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_admin uuid := public.pool_require_admin(); m public.pool_matches%rowtype;
  a_pool bigint; b_pool bigint; total bigint; win_pool bigint; lose_pool bigint; fee bigint := 0; paid bigint; dust bigint; credits bigint; unstaked bigint; refunded boolean := false;
begin
  if p_winner not in ('a', 'b') then raise exception 'Winner must be a or b'; end if;
  select * into m from public.pool_matches where id = p_match for update;
  if m.id is null then raise exception 'Match not found'; end if;
  if m.status <> 'locked' then raise exception 'Lock the pool before publishing the winner'; end if;

  select coalesce(sum(stake_kobo) filter (where side = 'a'), 0), coalesce(sum(stake_kobo) filter (where side = 'b'), 0) into a_pool, b_pool from public.pool_stakes where match_id = m.id;
  total := a_pool + b_pool;
  win_pool := case p_winner when 'a' then a_pool else b_pool end;
  lose_pool := total - win_pool;

  if win_pool = 0 or lose_pool = 0 then          -- nobody backed the winner, or nobody backed the loser: return every stake, no fee
    refunded := true;
    update public.pool_stakes set payout_kobo = stake_kobo, result = 'refunded' where match_id = m.id;
    paid := total; fee := 0; dust := 0;
  else
    fee := lose_pool * m.fee_bps / 10000;
    update public.pool_stakes set
      payout_kobo = case when side = p_winner then public.pool_payout(stake_kobo, win_pool, lose_pool, m.fee_bps) else 0 end,
      result = case when side = p_winner then 'won' else 'lost' end
    where match_id = m.id;
    select coalesce(sum(payout_kobo), 0) into paid from public.pool_stakes where match_id = m.id;
    dust := total - paid - fee;
  end if;
  if paid + fee > total or dust < 0 then raise exception 'Safety check failed: payouts would exceed the pool. Nothing was saved'; end if;

  select coalesce(sum(credit_kobo), 0) into credits from public.pool_codes where match_id = m.id and status = 'active';
  unstaked := credits - total;                   -- cash received but never staked: returned to holders

  update public.pool_matches set status = 'settled', winner = p_winner, settled_at = now(),
    total_pool_kobo = total, fee_kobo = fee, paid_out_kobo = paid, dust_kobo = dust, unstaked_kobo = unstaked where id = m.id;
  insert into public.pool_events(match_id, actor, action, detail)
  values (m.id, v_admin, 'WINNER_PUBLISHED', jsonb_build_object('winner', p_winner, 'total', total, 'fee', fee, 'paid_out', paid, 'dust', dust, 'unstaked', unstaked, 'refunded', refunded));
  return jsonb_build_object('total_kobo', total, 'fee_kobo', fee, 'paid_out_kobo', paid, 'dust_kobo', dust, 'unstaked_kobo', unstaked, 'refunded', refunded);
end $$;

create or replace function public.pool_admin_cancel(p_match uuid, p_reason text) returns void language plpgsql volatile security definer set search_path = '' as $$
declare v_admin uuid := public.pool_require_admin(); m public.pool_matches%rowtype; total bigint; credits bigint;
begin
  if char_length(trim(coalesce(p_reason, ''))) < 5 then raise exception 'Enter a reason (at least 5 characters)'; end if;
  select * into m from public.pool_matches where id = p_match for update;
  if m.id is null then raise exception 'Match not found'; end if;
  if m.status in ('settled', 'cancelled') then raise exception 'This match is already closed'; end if;
  update public.pool_stakes set payout_kobo = stake_kobo, result = 'refunded' where match_id = m.id;
  select coalesce(sum(stake_kobo), 0) into total from public.pool_stakes where match_id = m.id;
  select coalesce(sum(credit_kobo), 0) into credits from public.pool_codes where match_id = m.id and status = 'active';
  update public.pool_matches set status = 'cancelled', unstaked_kobo = credits - total where id = m.id;
  insert into public.pool_events(match_id, actor, action, detail) values (m.id, v_admin, 'MATCH_CANCELLED', jsonb_build_object('reason', trim(p_reason)));
end $$;

-- Cash handed back for one code = winnings (or refunded stakes) + unused balance.
create or replace function public.pool_admin_mark_paid(p_code_id uuid) returns void language plpgsql volatile security definer set search_path = '' as $$
declare v_admin uuid := public.pool_require_admin(); c public.pool_codes%rowtype; m public.pool_matches%rowtype; due bigint;
begin
  select * into c from public.pool_codes where id = p_code_id for update;
  if c.id is null then raise exception 'Code not found'; end if;
  select * into m from public.pool_matches where id = c.match_id;
  if m.status not in ('settled', 'cancelled') then raise exception 'Cash can only be handed back after the match is settled or cancelled'; end if;
  due := coalesce((select sum(payout_kobo) from public.pool_stakes where code_id = c.id), 0) + c.credit_kobo - coalesce((select sum(stake_kobo) from public.pool_stakes where code_id = c.id), 0);
  if due <= 0 then raise exception 'Nothing to pay out for this code'; end if;
  if c.paid_at is not null then raise exception 'Already marked as paid'; end if;
  update public.pool_codes set paid_at = now() where id = c.id;
  insert into public.pool_events(match_id, actor, action, detail) values (m.id, v_admin, 'CASH_HANDED_BACK', jsonb_build_object('ticket_no', c.ticket_no, 'amount_kobo', due));
end $$;

create or replace function public.pool_admin_list_matches() returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.pool_require_admin();
  return coalesce((select jsonb_agg(x order by (x ->> 'created_at') desc) from (
    select jsonb_build_object('id', m.id, 'title', m.title, 'player_a', m.player_a_name, 'player_b', m.player_b_name, 'status', m.status, 'fee_percent', m.fee_bps / 100.0,
      'created_at', m.created_at,
      'a_kobo', coalesce((select sum(stake_kobo) from public.pool_stakes s where s.match_id = m.id and s.side = 'a'), 0),
      'b_kobo', coalesce((select sum(stake_kobo) from public.pool_stakes s where s.match_id = m.id and s.side = 'b'), 0)) as x
    from public.pool_matches m) t), '[]'::jsonb);
end $$;

-- Everything the admin desk needs for one match, including every potential winner and every balance.
create or replace function public.pool_admin_overview(p_match uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare m public.pool_matches%rowtype; a_pool bigint; b_pool bigint; a_n integer; b_n integer; total bigint; fee_a bigint; fee_b bigint; rows jsonb; codes_n integer; redeemed integer; credits bigint;
begin
  perform public.pool_require_admin();
  select * into m from public.pool_matches where id = p_match;
  if m.id is null then raise exception 'Match not found'; end if;
  select coalesce(sum(stake_kobo) filter (where side = 'a'), 0), coalesce(sum(stake_kobo) filter (where side = 'b'), 0),
         count(distinct code_id) filter (where side = 'a'), count(distinct code_id) filter (where side = 'b') into a_pool, b_pool, a_n, b_n from public.pool_stakes where match_id = m.id;
  total := a_pool + b_pool;
  fee_a := case when a_pool > 0 and b_pool > 0 then b_pool * m.fee_bps / 10000 else 0 end;     -- fee if A wins (from B's pool)
  fee_b := case when a_pool > 0 and b_pool > 0 then a_pool * m.fee_bps / 10000 else 0 end;
  select count(*), count(*) filter (where exists (select 1 from public.pool_viewers v where v.code_id = c.id)), coalesce(sum(credit_kobo), 0)
    into codes_n, redeemed, credits from public.pool_codes c where c.match_id = m.id and c.status = 'active';

  select coalesce(jsonb_agg(t.j order by t.ticket_no), '[]'::jsonb) into rows from (
    select c.ticket_no, jsonb_build_object('code_id', c.id, 'ticket_no', c.ticket_no, 'holder_label', c.holder_label, 'code_status', c.status,
      'redeemed', v.id is not null, 'nickname', v.nickname, 'credit_kobo', c.credit_kobo, 'staked_kobo', st.staked, 'balance_kobo', c.credit_kobo - st.staked,
      'side', st.side, 'if_wins_kobo', st.if_wins, 'payout_kobo', st.payout, 'result', st.result,
      'cash_due_kobo', case when m.status in ('settled', 'cancelled') then coalesce(st.payout, 0) + c.credit_kobo - st.staked end, 'paid_at', c.paid_at) as j
    from public.pool_codes c
    left join public.pool_viewers v on v.code_id = c.id
    left join lateral (
      select min(s.side) as side, coalesce(sum(s.stake_kobo), 0) as staked, sum(s.payout_kobo) as payout, min(s.result) as result,
             case when count(*) = 0 then null else sum(public.pool_payout(s.stake_kobo, case s.side when 'a' then a_pool else b_pool end, case s.side when 'a' then b_pool else a_pool end, m.fee_bps)) end as if_wins
      from public.pool_stakes s where s.code_id = c.id) st on true
    where c.match_id = m.id) t;

  return jsonb_build_object(
    'match', jsonb_build_object('id', m.id, 'title', m.title, 'status', m.status, 'player_a', m.player_a_name, 'player_b', m.player_b_name, 'fee_percent', m.fee_bps / 100.0,
      'winner', m.winner, 'total_pool_kobo', m.total_pool_kobo, 'fee_kobo', m.fee_kobo, 'paid_out_kobo', m.paid_out_kobo, 'dust_kobo', m.dust_kobo, 'unstaked_kobo', m.unstaked_kobo),
    'pools', jsonb_build_object('a_kobo', a_pool, 'b_kobo', b_pool, 'total_kobo', total, 'a_voters', a_n, 'b_voters', b_n),
    'codes', jsonb_build_object('active', codes_n, 'redeemed', redeemed, 'credit_kobo', credits, 'unstaked_now_kobo', credits - total),
    'exposure', jsonb_build_object(
      'if_a_wins', jsonb_build_object('fee_kobo', fee_a, 'max_payout_kobo', case when a_pool > 0 and b_pool > 0 then a_pool + (b_pool - fee_a) else total end),
      'if_b_wins', jsonb_build_object('fee_kobo', fee_b, 'max_payout_kobo', case when a_pool > 0 and b_pool > 0 then b_pool + (a_pool - fee_b) else total end)),
    'tickets', rows);
end $$;

-- 7. FUNCTION PERMISSIONS ---------------------------------------------------------
revoke all on function public.pool_viewer_enter(text), public.pool_viewer_state(text), public.pool_viewer_place(text, text, bigint) from public;
grant execute on function public.pool_viewer_enter(text), public.pool_viewer_state(text), public.pool_viewer_place(text, text, bigint) to anon, authenticated;

revoke all on function public.pool_admin_create_match(text, text, text, uuid, uuid, integer, bigint), public.pool_admin_open(uuid), public.pool_admin_lock(uuid),
  public.pool_admin_generate_codes(uuid, integer, bigint, text[]), public.pool_admin_revoke_code(uuid), public.pool_admin_publish_winner(uuid, text),
  public.pool_admin_cancel(uuid, text), public.pool_admin_mark_paid(uuid), public.pool_admin_list_matches(), public.pool_admin_overview(uuid) from public, anon;
grant execute on function public.pool_admin_create_match(text, text, text, uuid, uuid, integer, bigint), public.pool_admin_open(uuid), public.pool_admin_lock(uuid),
  public.pool_admin_generate_codes(uuid, integer, bigint, text[]), public.pool_admin_revoke_code(uuid), public.pool_admin_publish_winner(uuid, text),
  public.pool_admin_cancel(uuid, text), public.pool_admin_mark_paid(uuid), public.pool_admin_list_matches(), public.pool_admin_overview(uuid) to authenticated;


-- =====================================================================
-- MATCH POOL V2 AUDIT HARDENING (2026-12-09)
-- Admin identity is the existing BASE25 owner helper, not a parallel
-- is_base25_admin/admin_users model.
--
-- REQUIRED SECRET:
-- Before issuing any codes, create a Supabase Vault secret named
-- base25_match_pool_code_encryption_key with a random value of at least
-- 32 characters. Plain codes remain SHA-256 hashed in pool_codes;
-- idempotent delivery copies are encrypted with this Vault secret.
-- =====================================================================

-- 1. Shared failed-code throttle. All three code-authenticated RPCs use it,
-- so callers cannot bypass the throttle by switching endpoints.
create or replace function public.pool_register_failed_attempt()
returns boolean
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_headers jsonb := '{}'::jsonb;
  v_ip text;
  v_hash text;
  v_count integer;
begin
  begin
    v_headers := coalesce(nullif(current_setting('request.headers', true), '')::jsonb, '{}'::jsonb);
  exception when others then
    v_headers := '{}'::jsonb;
  end;
  v_ip := split_part(coalesce(nullif(v_headers->>'x-forwarded-for',''), nullif(v_headers->>'x-real-ip',''), 'unknown'), ',', 1);
  v_hash := encode(extensions.digest(v_ip, 'sha256'), 'hex');
  perform pg_advisory_xact_lock(hashtextextended(v_hash, 0));
  delete from public.pool_attempts where attempted_at < now() - interval '1 day';
  select count(*) into v_count
    from public.pool_attempts
    where ip_hash = v_hash and attempted_at > now() - interval '10 minutes';
  if v_count >= 10 then return false; end if;
  insert into public.pool_attempts(ip_hash) values (v_hash);
  return true;
end $$;
revoke all on function public.pool_register_failed_attempt() from public, anon, authenticated;

-- 2. Include each existing stake in the viewer state so the client preview
-- can apply the same per-stake floor as settlement.
create or replace function public.pool_build_state(p_code_id uuid)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  c public.pool_codes%rowtype; m public.pool_matches%rowtype; v public.pool_viewers%rowtype;
  a_pool bigint; b_pool bigint; a_n integer; b_n integer;
  my_side text; my_staked bigint; my_result text; my_payout bigint;
  my_if_win bigint := 0; balance bigint; due bigint; my_stakes bigint[];
begin
  select * into c from public.pool_codes where id = p_code_id;
  select * into m from public.pool_matches where id = c.match_id;
  select * into v from public.pool_viewers where code_id = c.id;
  select
    coalesce(sum(stake_kobo) filter (where side = 'a'), 0),
    coalesce(sum(stake_kobo) filter (where side = 'b'), 0),
    count(distinct code_id) filter (where side = 'a'),
    count(distinct code_id) filter (where side = 'b')
  into a_pool, b_pool, a_n, b_n
  from public.pool_stakes where match_id = m.id;
  select
    min(side), coalesce(sum(stake_kobo), 0), min(result), sum(payout_kobo),
    coalesce(array_agg(stake_kobo order by placed_at, id), array[]::bigint[])
  into my_side, my_staked, my_result, my_payout, my_stakes
  from public.pool_stakes where code_id = c.id;
  balance := c.credit_kobo - my_staked;
  if my_side is not null then
    select coalesce(sum(public.pool_payout(
      stake_kobo,
      case my_side when 'a' then a_pool else b_pool end,
      case my_side when 'a' then b_pool else a_pool end,
      m.fee_bps
    )), 0)
    into my_if_win from public.pool_stakes where code_id = c.id;
  end if;
  due := case when m.status in ('settled', 'cancelled') then coalesce(my_payout, 0) + balance else null end;
  return jsonb_build_object(
    'viewer', jsonb_build_object('nickname', v.nickname, 'ticket_no', c.ticket_no, 'credit_kobo', c.credit_kobo, 'staked_kobo', my_staked, 'balance_kobo', balance),
    'match', jsonb_build_object('id', m.id, 'title', m.title, 'status', m.status, 'player_a', m.player_a_name, 'player_b', m.player_b_name,
      'fee_percent', m.fee_bps / 100.0, 'min_stake_kobo', m.min_stake_kobo, 'winner', case when m.status = 'settled' then m.winner else null end),
    'pools', jsonb_build_object('a_kobo', a_pool, 'b_kobo', b_pool, 'total_kobo', a_pool + b_pool, 'a_voters', a_n, 'b_voters', b_n),
    'my', jsonb_build_object('side', my_side, 'staked_kobo', my_staked, 'stakes_kobo', my_stakes, 'if_win_kobo', case when my_side is null then null else my_if_win end,
      'result', my_result, 'payout_kobo', my_payout, 'cash_due_kobo', due, 'collected', c.paid_at is not null),
    'server_time', now()
  );
end $$;
revoke all on function public.pool_build_state(uuid) from public, anon, authenticated;

-- 3. Apply the same failed-code throttle regardless of which viewer RPC is hit.
create or replace function public.pool_viewer_enter(p_code text)
returns jsonb language plpgsql volatile security definer set search_path = ''
as $$
declare c public.pool_codes%rowtype; v_id uuid;
begin
  select * into c from public.pool_codes where code_hash = public.pool_hash_code(p_code);
  if c.id is null then
    if not public.pool_register_failed_attempt() then return jsonb_build_object('ok', false, 'error', 'too_many_attempts'); end if;
    return jsonb_build_object('ok', false, 'error', 'invalid_code');
  end if;
  if c.status = 'revoked' then return jsonb_build_object('ok', false, 'error', 'code_revoked'); end if;
  insert into public.pool_viewers(code_id, nickname)
  values (c.id, 'Viewer ' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 4)))
  on conflict (code_id) do update set last_seen_at = now()
  returning id into v_id;
  return jsonb_build_object('ok', true, 'state', public.pool_build_state(c.id));
end $$;

create or replace function public.pool_viewer_state(p_code text)
returns jsonb language plpgsql volatile security definer set search_path = ''
as $$
declare c public.pool_codes%rowtype;
begin
  select * into c from public.pool_codes where code_hash = public.pool_hash_code(p_code);
  if c.id is null then
    if not public.pool_register_failed_attempt() then return jsonb_build_object('ok', false, 'error', 'too_many_attempts'); end if;
    return jsonb_build_object('ok', false, 'error', 'invalid_code');
  end if;
  if c.status = 'revoked' then return jsonb_build_object('ok', false, 'error', 'code_revoked'); end if;
  update public.pool_viewers set last_seen_at = now() where code_id = c.id;
  return jsonb_build_object('ok', true, 'state', public.pool_build_state(c.id));
end $$;

create or replace function public.pool_viewer_place(p_code text, p_side text, p_amount_kobo bigint)
returns jsonb language plpgsql volatile security definer set search_path = ''
as $$
declare c public.pool_codes%rowtype; m public.pool_matches%rowtype; v public.pool_viewers%rowtype;
  cur_side text; staked bigint; balance bigint;
begin
  select * into c from public.pool_codes where code_hash = public.pool_hash_code(p_code);
  if c.id is null then
    if not public.pool_register_failed_attempt() then return jsonb_build_object('ok', false, 'error', 'too_many_attempts'); end if;
    return jsonb_build_object('ok', false, 'error', 'invalid_code');
  end if;
  if c.status = 'revoked' then return jsonb_build_object('ok', false, 'error', 'code_revoked'); end if;
  if p_side not in ('a', 'b') then return jsonb_build_object('ok', false, 'error', 'invalid_side'); end if;
  if p_amount_kobo is null or p_amount_kobo <= 0 or p_amount_kobo % 100 <> 0 then return jsonb_build_object('ok', false, 'error', 'invalid_amount'); end if;
  select * into m from public.pool_matches where id = c.match_id for share;
  if m.status <> 'open' then return jsonb_build_object('ok', false, 'error', case when m.status = 'draft' then 'not_open' else 'pool_closed' end); end if;
  perform 1 from public.pool_codes where id = c.id for update;
  select * into v from public.pool_viewers where code_id = c.id;
  if v.id is null then
    insert into public.pool_viewers(code_id, nickname)
    values (c.id, 'Viewer ' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 4)))
    returning * into v;
  end if;
  select min(side), coalesce(sum(stake_kobo), 0) into cur_side, staked
    from public.pool_stakes where code_id = c.id;
  balance := c.credit_kobo - staked;
  if p_amount_kobo > balance then return jsonb_build_object('ok', false, 'error', 'insufficient_balance'); end if;
  if cur_side is not null and cur_side <> p_side then return jsonb_build_object('ok', false, 'error', 'side_locked'); end if;
  if p_amount_kobo < m.min_stake_kobo and p_amount_kobo <> balance then return jsonb_build_object('ok', false, 'error', 'below_minimum'); end if;
  insert into public.pool_stakes(match_id, code_id, viewer_id, side, stake_kobo)
  values (m.id, c.id, v.id, p_side, p_amount_kobo);
  return jsonb_build_object('ok', true, 'state', public.pool_build_state(c.id));
end $$;

-- 4. Store only an encrypted copy of the one-time code batch. A stable request
-- UUID makes a timed-out request safe to retry without creating extra codes.
create table if not exists public.pool_code_batches (
  request_id uuid primary key,
  match_id uuid not null references public.pool_matches(id) on delete cascade,
  created_by uuid not null,
  request_signature text not null,
  encrypted_codes bytea not null,
  created_at timestamptz not null default now()
);
alter table public.pool_code_batches enable row level security;
revoke all on public.pool_code_batches from public, anon, authenticated;

create or replace function public.pool_get_code_encryption_key()
returns text language plpgsql stable security definer set search_path = ''
as $$
declare v_key text;
begin
  begin
    execute 'select decrypted_secret from vault.decrypted_secrets where name = $1 limit 1'
      into v_key using 'base25_match_pool_code_encryption_key';
  exception when others then
    raise exception 'Configure the BASE25 Match Pool encryption secret in Supabase Vault before issuing codes';
  end;
  if v_key is null or length(v_key) < 32 then
    raise exception 'The BASE25 Match Pool encryption secret must contain at least 32 characters';
  end if;
  return v_key;
end $$;
revoke all on function public.pool_get_code_encryption_key() from public, anon, authenticated;

create or replace function public.pool_admin_generate_codes_idempotent(
  p_match uuid, p_count integer, p_credit_kobo bigint, p_labels text[], p_request_id uuid
) returns jsonb
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_admin uuid := public.pool_require_admin();
  v_key text;
  v_signature text;
  v_batch public.pool_code_batches%rowtype;
  v_result jsonb;
begin
  if p_request_id is null then raise exception 'A request ID is required'; end if;
  v_signature := encode(extensions.digest(convert_to(jsonb_build_object(
    'match', p_match, 'count', p_count, 'credit_kobo', p_credit_kobo, 'labels', coalesce(to_jsonb(p_labels), 'null'::jsonb)
  )::text, 'UTF8'), 'sha256'), 'hex');
  perform pg_advisory_xact_lock(hashtextextended(p_request_id::text, 0));
  select * into v_batch from public.pool_code_batches where request_id = p_request_id for update;
  v_key := public.pool_get_code_encryption_key();
  if found then
    if v_batch.created_by <> v_admin or v_batch.request_signature <> v_signature or v_batch.match_id <> p_match then
      raise exception 'This request ID is already tied to a different code batch';
    end if;
    return extensions.pgp_sym_decrypt(v_batch.encrypted_codes, v_key)::jsonb;
  end if;
  v_result := public.pool_admin_generate_codes(p_match, p_count, p_credit_kobo, p_labels);
  insert into public.pool_code_batches(request_id, match_id, created_by, request_signature, encrypted_codes)
  values (p_request_id, p_match, v_admin, v_signature, extensions.pgp_sym_encrypt(v_result::text, v_key));
  return v_result;
end $$;

create or replace function public.pool_admin_recover_code_batch(p_request_id uuid)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare v_admin uuid := public.pool_require_admin(); v_batch public.pool_code_batches%rowtype; v_key text;
begin
  select * into v_batch from public.pool_code_batches where request_id = p_request_id;
  if not found then return null; end if;
  if v_batch.created_by <> v_admin then raise exception 'Only the administrator who issued this batch can recover it'; end if;
  v_key := public.pool_get_code_encryption_key();
  return extensions.pgp_sym_decrypt(v_batch.encrypted_codes, v_key)::jsonb;
end $$;

revoke all on function public.pool_admin_generate_codes(uuid, integer, bigint, text[]) from public, anon, authenticated;
revoke all on function public.pool_admin_generate_codes_idempotent(uuid, integer, bigint, text[], uuid) from public, anon;
revoke all on function public.pool_admin_recover_code_batch(uuid) from public, anon;
grant execute on function public.pool_admin_generate_codes_idempotent(uuid, integer, bigint, text[], uuid) to authenticated;
grant execute on function public.pool_admin_recover_code_batch(uuid) to authenticated;

-- 5. Reconcile gross receipts, active credit and revoked-code refunds separately.
create or replace function public.pool_admin_overview(p_match uuid)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  m public.pool_matches%rowtype;
  a_pool bigint; b_pool bigint; a_n integer; b_n integer; total bigint;
  fee_a bigint; fee_b bigint; rows jsonb;
  codes_n integer; revoked_n integer; redeemed integer;
  gross_credits bigint; active_credits bigint; revoked_due bigint; revoked_paid bigint;
begin
  perform public.pool_require_admin();
  select * into m from public.pool_matches where id = p_match;
  if m.id is null then raise exception 'Match not found'; end if;
  select
    coalesce(sum(stake_kobo) filter (where side = 'a'), 0),
    coalesce(sum(stake_kobo) filter (where side = 'b'), 0),
    count(distinct code_id) filter (where side = 'a'),
    count(distinct code_id) filter (where side = 'b')
  into a_pool, b_pool, a_n, b_n
  from public.pool_stakes where match_id = m.id;
  total := a_pool + b_pool;
  fee_a := case when a_pool > 0 and b_pool > 0 then b_pool * m.fee_bps / 10000 else 0 end;
  fee_b := case when a_pool > 0 and b_pool > 0 then a_pool * m.fee_bps / 10000 else 0 end;

  select
    count(*) filter (where status = 'active'),
    count(*) filter (where status = 'revoked'),
    count(*) filter (where status = 'active' and exists (select 1 from public.pool_viewers v where v.code_id = c.id)),
    coalesce(sum(credit_kobo), 0),
    coalesce(sum(credit_kobo) filter (where status = 'active'), 0),
    coalesce(sum(credit_kobo) filter (where status = 'revoked' and paid_at is null), 0),
    coalesce(sum(credit_kobo) filter (where status = 'revoked' and paid_at is not null), 0)
  into codes_n, revoked_n, redeemed, gross_credits, active_credits, revoked_due, revoked_paid
  from public.pool_codes c where c.match_id = m.id;

  select coalesce(jsonb_agg(t.j order by t.ticket_no), '[]'::jsonb) into rows
  from (
    select c.ticket_no, jsonb_build_object(
      'code_id', c.id, 'ticket_no', c.ticket_no, 'holder_label', c.holder_label, 'code_status', c.status,
      'redeemed', v.id is not null, 'nickname', v.nickname, 'credit_kobo', c.credit_kobo,
      'staked_kobo', st.staked, 'balance_kobo', c.credit_kobo - st.staked, 'side', st.side,
      'if_wins_kobo', st.if_wins, 'payout_kobo', st.payout, 'result', st.result,
      'cash_due_kobo', case
        when c.status = 'revoked' then c.credit_kobo - st.staked
        when m.status in ('settled', 'cancelled') then coalesce(st.payout, 0) + c.credit_kobo - st.staked
        else null end,
      'paid_at', c.paid_at
    ) as j
    from public.pool_codes c
    left join public.pool_viewers v on v.code_id = c.id
    left join lateral (
      select min(s.side) as side, coalesce(sum(s.stake_kobo), 0) as staked,
        sum(s.payout_kobo) as payout, min(s.result) as result,
        case when count(*) = 0 then null else sum(public.pool_payout(
          s.stake_kobo,
          case s.side when 'a' then a_pool else b_pool end,
          case s.side when 'a' then b_pool else a_pool end,
          m.fee_bps
        )) end as if_wins
      from public.pool_stakes s where s.code_id = c.id
    ) st on true
    where c.match_id = m.id
  ) t;

  return jsonb_build_object(
    'match', jsonb_build_object('id', m.id, 'title', m.title, 'status', m.status, 'player_a', m.player_a_name, 'player_b', m.player_b_name,
      'fee_percent', m.fee_bps / 100.0, 'winner', m.winner, 'total_pool_kobo', m.total_pool_kobo,
      'fee_kobo', m.fee_kobo, 'paid_out_kobo', m.paid_out_kobo, 'dust_kobo', m.dust_kobo, 'unstaked_kobo', m.unstaked_kobo),
    'pools', jsonb_build_object('a_kobo', a_pool, 'b_kobo', b_pool, 'total_kobo', total, 'a_voters', a_n, 'b_voters', b_n),
    'codes', jsonb_build_object(
      'active', codes_n, 'revoked', revoked_n, 'redeemed', redeemed,
      'credit_kobo', gross_credits, 'active_credit_kobo', active_credits,
      'revoked_refund_due_kobo', revoked_due, 'revoked_refunded_kobo', revoked_paid,
      'unstaked_now_kobo', active_credits - total
    ),
    'exposure', jsonb_build_object(
      'if_a_wins', jsonb_build_object('fee_kobo', fee_a, 'max_payout_kobo', case when a_pool > 0 and b_pool > 0 then a_pool + (b_pool - fee_a) else total end),
      'if_b_wins', jsonb_build_object('fee_kobo', fee_b, 'max_payout_kobo', case when a_pool > 0 and b_pool > 0 then b_pool + (a_pool - fee_b) else total end)
    ),
    'tickets', rows
  );
end $$;

-- Revoked codes can be refunded immediately, even while the match remains open.
create or replace function public.pool_admin_mark_paid(p_code_id uuid)
returns void language plpgsql volatile security definer set search_path = ''
as $$
declare v_admin uuid := public.pool_require_admin(); c public.pool_codes%rowtype; m public.pool_matches%rowtype; due bigint;
begin
  select * into c from public.pool_codes where id = p_code_id for update;
  if c.id is null then raise exception 'Code not found'; end if;
  select * into m from public.pool_matches where id = c.match_id;
  if m.status not in ('settled', 'cancelled') and c.status <> 'revoked' then
    raise exception 'Cash can only be handed back after the match is closed, unless this code was revoked';
  end if;
  due := coalesce((select sum(payout_kobo) from public.pool_stakes where code_id = c.id), 0)
       + c.credit_kobo
       - coalesce((select sum(stake_kobo) from public.pool_stakes where code_id = c.id), 0);
  if due <= 0 then raise exception 'Nothing to pay out for this code'; end if;
  if c.paid_at is not null then raise exception 'Already marked as paid'; end if;
  update public.pool_codes set paid_at = now() where id = c.id;
  insert into public.pool_events(match_id, actor, action, detail)
  values (m.id, v_admin, 'CASH_HANDED_BACK', jsonb_build_object('ticket_no', c.ticket_no, 'amount_kobo', due, 'code_status', c.status));
end $$;

revoke all on function public.pool_admin_overview(uuid) from public, anon;
revoke all on function public.pool_admin_mark_paid(uuid) from public, anon;
grant execute on function public.pool_admin_overview(uuid) to authenticated;
grant execute on function public.pool_admin_mark_paid(uuid) to authenticated;

-- Ensure the original admin helper itself is private and uses the existing owner model.
create or replace function public.pool_require_admin()
returns uuid language plpgsql stable security definer set search_path = ''
as $$
begin
  if auth.uid() is null or not private.viewer_pool_is_owner() then
    raise exception 'Active BASE25 owner access required';
  end if;
  return auth.uid();
end $$;
revoke all on function public.pool_require_admin() from public, anon, authenticated;


-- Small capability check so the UI exposes the owner desk only to the same
-- accounts accepted by every Match Pool admin RPC.
create or replace function public.pool_admin_can_access()
returns boolean language sql stable security definer set search_path = ''
as $$
  select auth.uid() is not null and private.viewer_pool_is_owner()
$$;
revoke all on function public.pool_admin_can_access() from public, anon;
grant execute on function public.pool_admin_can_access() to authenticated;
