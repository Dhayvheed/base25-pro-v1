-- Admin actions are owner-only. The broader BASE25 staff helper includes managers and attendants.
create or replace function private.viewer_pool_is_owner()
returns boolean
language sql stable security definer set search_path = ''
as $
  select coalesce((
    select sa.is_active and sa.role='owner'
    from private.staff_accounts sa
    where sa.user_id=(select auth.uid())
    limit 1
  ),false);
$;
revoke all on function private.viewer_pool_is_owner() from public,anon;
grant execute on function private.viewer_pool_is_owner() to authenticated;

-- Viewer Pool V1: manual payment confirmation and manual payout ledger.
-- Feature branch only. Do not apply to production without explicit approval.
-- No payment provider, wallet debit, or automatic transfer is performed.

-- The foundation migration capped the fee at 20%; corrected product rules allow up to 30%.
alter table public.viewer_pools drop constraint if exists viewer_pools_fee_bps_check;
alter table public.viewer_pools add constraint viewer_pools_fee_bps_check check (fee_bps between 0 and 3000);

alter table public.viewer_pools
  add column if not exists rounding_remainder_kobo bigint not null default 0 check (rounding_remainder_kobo >= 0),
  add column if not exists player_one_backers integer not null default 0 check (player_one_backers >= 0),
  add column if not exists player_two_backers integer not null default 0 check (player_two_backers >= 0);

update public.viewer_pools p
set player_one_backers = (select count(distinct s.user_id)::integer from public.viewer_pool_stakes s where s.pool_id=p.id and s.player_id=p.player_one_id and s.status in ('active','won','lost','refunded')),
    player_two_backers = (select count(distinct s.user_id)::integer from public.viewer_pool_stakes s where s.pool_id=p.id and s.player_id=p.player_two_id and s.status in ('active','won','lost','refunded'));

create table if not exists public.viewer_pool_stake_requests (
  id uuid primary key default gen_random_uuid(),
  pool_id uuid not null references public.viewer_pools(id) on delete restrict,
  user_id uuid not null references auth.users(id) on delete restrict,
  player_id uuid not null references public.players(id) on delete restrict,
  amount_kobo bigint not null check (amount_kobo >= 10000 and amount_kobo % 10000 = 0),
  payment_reference text,
  request_key uuid not null,
  status text not null default 'pending' check (status in ('pending','confirmed','rejected')),
  stake_id uuid references public.viewer_pool_stakes(id) on delete restrict,
  confirmed_by uuid references auth.users(id),
  confirmed_at timestamptz,
  rejected_by uuid references auth.users(id),
  rejected_at timestamptz,
  rejection_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(user_id,request_key)
);

create index if not exists viewer_pool_stake_requests_pool_status_idx
  on public.viewer_pool_stake_requests(pool_id,status,created_at desc);
create index if not exists viewer_pool_stake_requests_user_idx
  on public.viewer_pool_stake_requests(user_id,created_at desc);

create table if not exists public.viewer_pool_payouts (
  id uuid primary key default gen_random_uuid(),
  pool_id uuid not null references public.viewer_pools(id) on delete restrict,
  stake_id uuid not null references public.viewer_pool_stakes(id) on delete restrict,
  user_id uuid not null references auth.users(id) on delete restrict,
  payout_type text not null check (payout_type in ('winnings','refund')),
  amount_kobo bigint not null check (amount_kobo >= 0),
  status text not null default 'pending' check (status in ('pending','paid')),
  payment_reference text,
  created_at timestamptz not null default now(),
  paid_by uuid references auth.users(id),
  paid_at timestamptz,
  unique(stake_id,payout_type)
);

create index if not exists viewer_pool_payouts_pool_status_idx
  on public.viewer_pool_payouts(pool_id,status,created_at);
create index if not exists viewer_pool_payouts_user_idx
  on public.viewer_pool_payouts(user_id,created_at desc);

create table if not exists public.viewer_pool_audit (
  id uuid primary key default gen_random_uuid(),
  pool_id uuid references public.viewer_pools(id) on delete restrict,
  action text not null,
  actor_user_id uuid references auth.users(id),
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists viewer_pool_audit_pool_created_idx
  on public.viewer_pool_audit(pool_id,created_at desc);

create or replace function public.viewer_pool_audit_created()
returns trigger language plpgsql security definer set search_path = ''
as $
begin
  insert into public.viewer_pool_audit(pool_id,action,actor_user_id,details)
  values(new.id,'pool_created',new.created_by,jsonb_build_object('player_one_id',new.player_one_id,'player_two_id',new.player_two_id,'fee_bps',new.fee_bps,'locks_at',new.locks_at));
  return new;
end $;

drop trigger if exists viewer_pool_audit_created_trigger on public.viewer_pools;
create trigger viewer_pool_audit_created_trigger
after insert on public.viewer_pools
for each row execute function public.viewer_pool_audit_created();
create or replace function public.viewer_pool_admin_open(
  p_player_one_id uuid,
  p_player_two_id uuid,
  p_opens_at timestamptz,
  p_locks_at timestamptz,
  p_scheduled_for timestamptz,
  p_fee_bps integer default 1000
) returns uuid
language plpgsql security definer set search_path = ''
as $
declare v_id uuid; v_one public.players%rowtype; v_two public.players%rowtype;
begin
  if auth.uid() is null or not private.viewer_pool_is_owner() then raise exception 'Active owner access required'; end if;
  if p_player_one_id is null or p_player_two_id is null or p_player_one_id=p_player_two_id then raise exception 'Choose two different players'; end if;
  if p_opens_at is null or p_locks_at is null or p_scheduled_for is null or p_locks_at<=p_opens_at or p_scheduled_for<=p_locks_at then raise exception 'Pool open, lock and match times must be in order'; end if;
  if p_fee_bps not between 0 and 3000 then raise exception 'Fee must be between 0% and 30%'; end if;
  select * into v_one from public.players where id=p_player_one_id;
  if not found then raise exception 'Player 1 not found'; end if;
  select * into v_two from public.players where id=p_player_two_id;
  if not found then raise exception 'Player 2 not found'; end if;
  if v_one.designation<>'regular' or v_two.designation<>'regular' then raise exception 'Viewer Pool is only available for regular players'; end if;
  insert into public.viewer_pools(player_one_id,player_two_id,state,opens_at,locks_at,scheduled_for,fee_bps,created_by)
  values(p_player_one_id,p_player_two_id,'open',p_opens_at,p_locks_at,p_scheduled_for,p_fee_bps,auth.uid())
  returning id into v_id;
  return v_id;
end $;

revoke all on function public.viewer_pool_audit_created() from public,anon,authenticated;


alter table public.viewer_pool_stake_requests enable row level security;
alter table public.viewer_pool_payouts enable row level security;
alter table public.viewer_pool_audit enable row level security;
alter table public.viewer_pool_stakes enable row level security;

drop policy if exists viewer_pool_stakes_read_own_or_owner on public.viewer_pool_stakes;
create policy viewer_pool_stakes_read_own_or_owner
  on public.viewer_pool_stakes for select to authenticated
  using (user_id = auth.uid() or private.viewer_pool_is_owner());

-- Replace foundation policies that allowed any staff member to inspect all wallet/stake records.
drop policy if exists viewer_stakes_own_read on public.viewer_pool_stakes;
create policy viewer_stakes_own_read on public.viewer_pool_stakes for select to authenticated
  using (user_id=auth.uid() or private.viewer_pool_is_owner());
drop policy if exists viewer_wallet_own_read on public.viewer_pool_wallets;
create policy viewer_wallet_own_read on public.viewer_pool_wallets for select to authenticated
  using (user_id=auth.uid() or private.viewer_pool_is_owner());
drop policy if exists viewer_ledger_own_read on public.viewer_pool_ledger;
create policy viewer_ledger_own_read on public.viewer_pool_ledger for select to authenticated
  using (user_id=auth.uid() or private.viewer_pool_is_owner());

-- Pool status and confirmed public totals are readable without signing in.
-- Keep owner access to draft pools in a separate authenticated-only policy.
drop policy if exists viewer_pools_read on public.viewer_pools;
drop policy if exists viewer_pools_public_read on public.viewer_pools;
drop policy if exists viewer_pools_owner_read on public.viewer_pools;
create policy viewer_pools_public_read on public.viewer_pools for select to anon, authenticated
  using (state in ('open','locked','settled','voided'));
create policy viewer_pools_owner_read on public.viewer_pools for select to authenticated
  using (private.viewer_pool_is_owner());
grant select on public.viewer_pools to anon, authenticated;

drop policy if exists viewer_pool_stake_requests_read_own_or_owner on public.viewer_pool_stake_requests;
create policy viewer_pool_stake_requests_read_own_or_owner
  on public.viewer_pool_stake_requests for select to authenticated
  using (user_id = auth.uid() or private.viewer_pool_is_owner());

drop policy if exists viewer_pool_payouts_read_own_or_owner on public.viewer_pool_payouts;
create policy viewer_pool_payouts_read_own_or_owner
  on public.viewer_pool_payouts for select to authenticated
  using (user_id = auth.uid() or private.viewer_pool_is_owner());

drop policy if exists viewer_pool_audit_owner_read on public.viewer_pool_audit;
create policy viewer_pool_audit_owner_read
  on public.viewer_pool_audit for select to authenticated
  using (private.viewer_pool_is_owner());

revoke all on public.viewer_pool_stake_requests from anon, authenticated;
revoke all on public.viewer_pool_payouts from anon, authenticated;
revoke all on public.viewer_pool_audit from anon, authenticated;
revoke insert, update, delete on public.viewer_pool_stakes from anon, authenticated;
grant select on public.viewer_pool_stakes to authenticated;
grant select on public.viewer_pool_stake_requests to authenticated;
grant select on public.viewer_pool_payouts to authenticated;
grant select on public.viewer_pool_audit to authenticated;

-- The former wallet-debit RPC is disabled. All Viewer Pool stakes now require
-- a manual payment request and staff confirmation.
revoke all on function public.viewer_pool_place_stake(uuid,uuid,bigint,uuid) from public, anon, authenticated;

create or replace function public.viewer_pool_request_stake(
  p_pool_id uuid,
  p_player_id uuid,
  p_amount_kobo bigint,
  p_request_key uuid,
  p_payment_reference text default null
) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_pool public.viewer_pools%rowtype;
  v_profile jsonb;
  v_player_id uuid;
  v_request_id uuid;
  v_existing public.viewer_pool_stake_requests%rowtype;
begin
  if v_uid is null then raise exception 'Log in to request a stake'; end if;
  if exists(select 1 from private.staff_accounts sa where sa.user_id=v_uid) then
    raise exception 'Staff and owner accounts cannot stake';
  end if;
  if p_amount_kobo is null or p_amount_kobo < 10000 or p_amount_kobo % 10000 <> 0 then
    raise exception 'Minimum stake is ₦100 and amounts must be in ₦100 steps';
  end if;
  if p_player_id is null then raise exception 'Choose a player'; end if;
  if p_request_key is null then raise exception 'Request key is required'; end if;

  -- Resolve the signed-in BASE25 player through the existing profile RPC.
  select to_jsonb(profile_row) into v_profile
  from public.get_my_base25_player_profile() profile_row
  limit 1;
  v_player_id := nullif(v_profile->>'id','')::uuid;
  if v_player_id is null then raise exception 'Your BASE25 player profile is not linked'; end if;

  select * into v_pool from public.viewer_pools where id=p_pool_id for update;
  if not found or v_pool.state <> 'open' then raise exception 'Pool is not open'; end if;
  if now() < v_pool.opens_at or now() >= v_pool.locks_at then raise exception 'Staking window is closed'; end if;
  if p_player_id not in (v_pool.player_one_id,v_pool.player_two_id) then raise exception 'Selected player is not in this pool'; end if;
  if v_player_id in (v_pool.player_one_id,v_pool.player_two_id) then raise exception 'Players cannot stake on their own match'; end if;

  insert into public.viewer_pool_stake_requests(pool_id,user_id,player_id,amount_kobo,payment_reference,request_key)
  values(p_pool_id,v_uid,p_player_id,p_amount_kobo,nullif(trim(coalesce(p_payment_reference,'')),''),p_request_key)
  on conflict(user_id,request_key) do nothing
  returning id into v_request_id;

  if v_request_id is null then
    select * into v_existing from public.viewer_pool_stake_requests
    where user_id=v_uid and request_key=p_request_key;
    if not found then raise exception 'Stake request could not be recovered'; end if;
    if v_existing.pool_id<>p_pool_id or v_existing.player_id<>p_player_id or v_existing.amount_kobo<>p_amount_kobo then
      raise exception 'Request key was already used for a different stake';
    end if;
    return v_existing.id;
  end if;

  insert into public.viewer_pool_audit(pool_id,action,actor_user_id,details)
  values(p_pool_id,'stake_requested',v_uid,jsonb_build_object('request_id',v_request_id,'player_id',p_player_id,'amount_kobo',p_amount_kobo));

  return v_request_id;
end $$;

create or replace function public.viewer_pool_admin_confirm_stake(p_request_id uuid)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_request public.viewer_pool_stake_requests%rowtype;
  v_pool public.viewer_pools%rowtype;
  v_stake_id uuid;
  v_new_backer boolean;
begin
  if auth.uid() is null or not private.viewer_pool_is_owner() then raise exception 'Active owner access required'; end if;
  select * into v_request from public.viewer_pool_stake_requests where id=p_request_id for update;
  if not found or v_request.status <> 'pending' then raise exception 'Payment request is not pending'; end if;
  select * into v_pool from public.viewer_pools where id=v_request.pool_id for update;
  if not found or v_pool.state <> 'open' or now() >= v_pool.locks_at then raise exception 'Pool is locked; payment cannot be confirmed'; end if;

  select not exists(
    select 1 from public.viewer_pool_stakes s
    where s.pool_id=v_request.pool_id and s.user_id=v_request.user_id and s.player_id=v_request.player_id
  ) into v_new_backer;

  insert into public.viewer_pool_stakes(pool_id,user_id,player_id,amount_kobo,status)
  values(v_request.pool_id,v_request.user_id,v_request.player_id,v_request.amount_kobo,'active')
  returning id into v_stake_id;

  update public.viewer_pools
  set total_kobo=total_kobo+v_request.amount_kobo,
      player_one_total_kobo=player_one_total_kobo+case when v_request.player_id=player_one_id then v_request.amount_kobo else 0 end,
      player_two_total_kobo=player_two_total_kobo+case when v_request.player_id=player_two_id then v_request.amount_kobo else 0 end,
      player_one_backers=player_one_backers+case when v_request.player_id=player_one_id and v_new_backer then 1 else 0 end,
      player_two_backers=player_two_backers+case when v_request.player_id=player_two_id and v_new_backer then 1 else 0 end,
      updated_at=now()
  where id=v_request.pool_id;

  update public.viewer_pool_stake_requests
  set status='confirmed',stake_id=v_stake_id,confirmed_by=auth.uid(),confirmed_at=now(),updated_at=now()
  where id=p_request_id;

  insert into public.viewer_pool_audit(pool_id,action,actor_user_id,details)
  values(v_request.pool_id,'payment_confirmed',auth.uid(),jsonb_build_object('request_id',p_request_id,'stake_id',v_stake_id,'amount_kobo',v_request.amount_kobo));

  return v_stake_id;
end $$;

create or replace function public.viewer_pool_admin_reject_stake(p_request_id uuid,p_reason text default null)
returns void
language plpgsql security definer set search_path = ''
as $$
declare v_request public.viewer_pool_stake_requests%rowtype;
begin
  if auth.uid() is null or not private.viewer_pool_is_owner() then raise exception 'Active owner access required'; end if;
  select * into v_request from public.viewer_pool_stake_requests where id=p_request_id for update;
  if not found or v_request.status <> 'pending' then raise exception 'Payment request is not pending'; end if;
  update public.viewer_pool_stake_requests
  set status='rejected',rejected_by=auth.uid(),rejected_at=now(),rejection_reason=nullif(trim(coalesce(p_reason,'')),''),updated_at=now()
  where id=p_request_id;
  insert into public.viewer_pool_audit(pool_id,action,actor_user_id,details)
  values(v_request.pool_id,'payment_rejected',auth.uid(),jsonb_build_object('request_id',p_request_id,'reason',p_reason));
end $$;

create or replace function public.viewer_pool_admin_mark_paid(p_payout_id uuid,p_payment_reference text default null)
returns void
language plpgsql security definer set search_path = ''
as $$
declare v_payout public.viewer_pool_payouts%rowtype;
begin
  if auth.uid() is null or not private.viewer_pool_is_owner() then raise exception 'Active owner access required'; end if;
  select * into v_payout from public.viewer_pool_payouts where id=p_payout_id for update;
  if not found or v_payout.status <> 'pending' then raise exception 'Payout is not pending'; end if;
  update public.viewer_pool_payouts
  set status='paid',paid_by=auth.uid(),paid_at=now(),payment_reference=nullif(trim(coalesce(p_payment_reference,'')), '')
  where id=p_payout_id;
  insert into public.viewer_pool_audit(pool_id,action,actor_user_id,details)
  values(v_payout.pool_id,'payout_marked_paid',auth.uid(),jsonb_build_object('payout_id',p_payout_id,'amount_kobo',v_payout.amount_kobo,'payment_reference',p_payment_reference));
end $$;

create or replace function public.viewer_pool_admin_settle(p_pool_id uuid)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_pool public.viewer_pools%rowtype;
  v_match public.matches%rowtype;
  v_total bigint;
  v_side_one_total bigint;
  v_side_two_total bigint;
  v_winning_total bigint;
  v_fee bigint;
  v_net bigint;
  v_paid bigint := 0;
  v_remainder bigint;
  v_row record;
  v_pay bigint;
  v_refunds integer := 0;
  v_winners integer := 0;
  v_payout_id uuid;
begin
  if auth.uid() is null or not private.viewer_pool_is_owner() then raise exception 'Active owner access required'; end if;
  select * into v_pool from public.viewer_pools where id=p_pool_id for update;
  if not found or v_pool.state <> 'locked' then raise exception 'Pool must be locked before settlement'; end if;
  if v_pool.match_id is null then raise exception 'Link the official match result before settlement'; end if;
  select * into v_match from public.matches where id=v_pool.match_id;
  if not found then raise exception 'Official match not found'; end if;

  -- Recompute from confirmed active stake rows and compare against public aggregates.
  -- Never settle from a stale/corrupted total that could overstate available funds.
  select coalesce(sum(amount_kobo),0)::bigint,
         coalesce(sum(case when player_id=v_pool.player_one_id then amount_kobo else 0 end),0)::bigint,
         coalesce(sum(case when player_id=v_pool.player_two_id then amount_kobo else 0 end),0)::bigint
    into v_total,v_side_one_total,v_side_two_total
  from public.viewer_pool_stakes
  where pool_id=p_pool_id and status='active';

  if v_total<>v_pool.total_kobo
     or v_side_one_total<>v_pool.player_one_total_kobo
     or v_side_two_total<>v_pool.player_two_total_kobo then
    raise exception 'Pool totals do not reconcile with confirmed stakes; settlement stopped';
  end if;

  if v_match.winner_id is null or v_match.winner_id not in (v_pool.player_one_id,v_pool.player_two_id) then
    for v_row in select * from public.viewer_pool_stakes where pool_id=p_pool_id and status='active' order by created_at,id for update loop
      insert into public.viewer_pool_payouts(pool_id,stake_id,user_id,payout_type,amount_kobo)
      values(p_pool_id,v_row.id,v_row.user_id,'refund',v_row.amount_kobo)
      on conflict(stake_id,payout_type) do nothing;
      update public.viewer_pool_stakes set status='refunded',payout_kobo=v_row.amount_kobo,settled_at=now() where id=v_row.id;
      v_refunds:=v_refunds+1;
    end loop;
    update public.viewer_pool_stake_requests
      set status='rejected',rejection_reason='Official match has no valid winner',updated_at=now()
      where pool_id=p_pool_id and status='pending';
    update public.viewer_pools set state='settled',settled_at=now(),settled_winner_id=null,house_fee_kobo=0,rounding_remainder_kobo=0,updated_at=now() where id=p_pool_id;
    insert into public.viewer_pool_audit(pool_id,action,actor_user_id,details)
      values(p_pool_id,'settled_refund_no_winner',auth.uid(),jsonb_build_object('refunds',v_refunds));
    return jsonb_build_object('status','no_winner_refund','refunded_stakes',v_refunds,'fee_kobo',0);
  end if;

  if v_total=0 then
    update public.viewer_pools set state='settled',settled_at=now(),settled_winner_id=v_match.winner_id,house_fee_kobo=0,rounding_remainder_kobo=0,updated_at=now() where id=p_pool_id;
    insert into public.viewer_pool_audit(pool_id,action,actor_user_id,details) values(p_pool_id,'settled_empty',auth.uid(),jsonb_build_object('winner_id',v_match.winner_id));
    return jsonb_build_object('status','settled_empty','total_kobo',0);
  end if;

  v_winning_total := case when v_match.winner_id=v_pool.player_one_id then v_side_one_total else v_side_two_total end;

  -- If either side has no confirmed backers, or nobody backed the official winner,
  -- this is a refund case. No fee is taken and staff pays refunds manually.
  if v_side_one_total=0 or v_side_two_total=0 or v_winning_total=0 then
    for v_row in select * from public.viewer_pool_stakes where pool_id=p_pool_id and status='active' order by created_at,id for update loop
      insert into public.viewer_pool_payouts(pool_id,stake_id,user_id,payout_type,amount_kobo)
      values(p_pool_id,v_row.id,v_row.user_id,'refund',v_row.amount_kobo)
      on conflict(stake_id,payout_type) do nothing;
      update public.viewer_pool_stakes set status='refunded',payout_kobo=v_row.amount_kobo,settled_at=now() where id=v_row.id;
      v_refunds:=v_refunds+1;
    end loop;
    update public.viewer_pool_stake_requests
      set status='rejected',rejection_reason='Pool settled before payment confirmation',updated_at=now()
      where pool_id=p_pool_id and status='pending';
    update public.viewer_pools set state='settled',settled_at=now(),settled_winner_id=v_match.winner_id,house_fee_kobo=0,rounding_remainder_kobo=0,updated_at=now() where id=p_pool_id;
    insert into public.viewer_pool_audit(pool_id,action,actor_user_id,details)
    values(p_pool_id,'settled_refund',auth.uid(),jsonb_build_object('refunds',v_refunds,'reason','one_sided_or_no_winner_backers'));
    return jsonb_build_object('status','refund','refunded_stakes',v_refunds,'fee_kobo',0);
  end if;

  v_fee := floor(v_total::numeric*v_pool.fee_bps/10000)::bigint;
  v_net := v_total-v_fee;

  for v_row in
    select * from public.viewer_pool_stakes
    where pool_id=p_pool_id and status='active' and player_id=v_match.winner_id
    order by created_at,id for update
  loop
    v_pay := floor(v_row.amount_kobo::numeric*v_net/v_winning_total)::bigint;
    v_paid := v_paid+v_pay;
    update public.viewer_pool_stakes set status='won',payout_kobo=v_pay,settled_at=now() where id=v_row.id;
    if v_pay>0 then
      insert into public.viewer_pool_payouts(pool_id,stake_id,user_id,payout_type,amount_kobo)
      values(p_pool_id,v_row.id,v_row.user_id,'winnings',v_pay)
      on conflict(stake_id,payout_type) do nothing;
    end if;
    v_winners:=v_winners+1;
  end loop;

  if v_paid>v_net then raise exception 'Settlement invariant failed: payouts exceed net pool'; end if;
  v_remainder:=v_net-v_paid;

  update public.viewer_pool_stakes set status='lost',settled_at=now()
  where pool_id=p_pool_id and status='active' and player_id<>v_match.winner_id;

  update public.viewer_pool_stake_requests
  set status='rejected',rejection_reason='Pool settled before payment confirmation',updated_at=now()
  where pool_id=p_pool_id and status='pending';

  update public.viewer_pools
  set state='settled',settled_at=now(),settled_winner_id=v_match.winner_id,
      house_fee_kobo=v_fee,rounding_remainder_kobo=v_remainder,updated_at=now()
  where id=p_pool_id;

  if v_paid+v_fee+v_remainder<>v_total then raise exception 'Settlement invariant failed: accounting does not reconcile'; end if;

  insert into public.viewer_pool_audit(pool_id,action,actor_user_id,details)
  values(p_pool_id,'settled',auth.uid(),jsonb_build_object('winner_id',v_match.winner_id,'total_kobo',v_total,'fee_kobo',v_fee,'net_kobo',v_net,'payouts_kobo',v_paid,'rounding_remainder_kobo',v_remainder,'winner_stakes',v_winners));

  return jsonb_build_object('status','settled','winner_id',v_match.winner_id,'total_kobo',v_total,'fee_kobo',v_fee,'net_kobo',v_net,'payouts_kobo',v_paid,'rounding_remainder_kobo',v_remainder,'winner_stakes',v_winners);
end $$;

create or replace function public.viewer_pool_admin_void(p_pool_id uuid,p_reason text)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare v_pool public.viewer_pools%rowtype; v_row record; v_count integer:=0;
begin
  if auth.uid() is null or not private.viewer_pool_is_owner() then raise exception 'Active owner access required'; end if;
  select * into v_pool from public.viewer_pools where id=p_pool_id for update;
  if not found or v_pool.state not in ('open','locked') then raise exception 'Pool cannot be voided'; end if;
  if length(trim(coalesce(p_reason,'')))<3 then raise exception 'Enter a reason for voiding'; end if;
  for v_row in select * from public.viewer_pool_stakes where pool_id=p_pool_id and status='active' order by created_at,id for update loop
    insert into public.viewer_pool_payouts(pool_id,stake_id,user_id,payout_type,amount_kobo)
    values(p_pool_id,v_row.id,v_row.user_id,'refund',v_row.amount_kobo)
    on conflict(stake_id,payout_type) do nothing;
    update public.viewer_pool_stakes set status='refunded',payout_kobo=v_row.amount_kobo,settled_at=now() where id=v_row.id;
    v_count:=v_count+1;
  end loop;
  update public.viewer_pool_stake_requests set status='rejected',rejection_reason='Pool voided: '||trim(p_reason),updated_at=now()
  where pool_id=p_pool_id and status='pending';
  update public.viewer_pools set state='voided',void_reason=trim(p_reason),settled_at=now(),house_fee_kobo=0,rounding_remainder_kobo=0,updated_at=now() where id=p_pool_id;
  insert into public.viewer_pool_audit(pool_id,action,actor_user_id,details)
  values(p_pool_id,'voided_refunds_created',auth.uid(),jsonb_build_object('reason',trim(p_reason),'refunds',v_count));
  return jsonb_build_object('status','voided','refunds_created',v_count);
end $$;

create or replace function public.viewer_pool_admin_lock(p_pool_id uuid)
returns void language plpgsql security definer set search_path = ''
as $$
declare v_pool public.viewer_pools%rowtype;
begin
  if auth.uid() is null or not private.viewer_pool_is_owner() then raise exception 'Active owner access required'; end if;
  select * into v_pool from public.viewer_pools where id=p_pool_id for update;
  if not found or v_pool.state<>'open' then raise exception 'Pool is not open'; end if;
  if now()<v_pool.opens_at then raise exception 'Pool has not opened yet'; end if;
  update public.viewer_pool_stake_requests
  set status='rejected',rejection_reason='Pool locked before payment confirmation',updated_at=now()
  where pool_id=p_pool_id and status='pending';
  update public.viewer_pools set state='locked',locked_at=now(),updated_at=now() where id=p_pool_id;
  insert into public.viewer_pool_audit(pool_id,action,actor_user_id,details) values(p_pool_id,'locked',auth.uid(),'{}'::jsonb);
end $$;

-- Lock expired pools automatically. Stake and payment-confirm RPCs independently
-- enforce locks_at, so no request can slip through between cron runs.
create or replace function public.viewer_pool_auto_lock_expired()
returns integer
language plpgsql security definer set search_path = ''
as $
declare v_pool record; v_count integer:=0;
begin
  for v_pool in
    update public.viewer_pools
    set state='locked',locked_at=coalesce(locked_at,now()),updated_at=now()
    where state='open' and locks_at is not null and locks_at<=now()
    returning id
  loop
    update public.viewer_pool_stake_requests
    set status='rejected',rejection_reason='Pool locked before payment confirmation',updated_at=now()
    where pool_id=v_pool.id and status='pending';
    insert into public.viewer_pool_audit(pool_id,action,actor_user_id,details)
    values(v_pool.id,'auto_locked',null,jsonb_build_object('locked_at',now()));
    v_count:=v_count+1;
  end loop;
  return v_count;
end $;

revoke all on function public.viewer_pool_auto_lock_expired() from public,anon,authenticated;

do $
declare v_job_id bigint;
begin
  select jobid into v_job_id from cron.job where jobname='viewer-pool-auto-lock';
  if v_job_id is not null then perform cron.unschedule(v_job_id); end if;
  perform cron.schedule('viewer-pool-auto-lock','* * * * *','select public.viewer_pool_auto_lock_expired();');
end $;

create or replace function public.viewer_pool_admin_attach_match(p_pool_id uuid,p_match_id uuid)
returns void language plpgsql security definer set search_path = ''
as $
declare v_pool public.viewer_pools%rowtype; v_match public.matches%rowtype;
begin
  if auth.uid() is null or not private.viewer_pool_is_owner() then raise exception 'Active owner access required'; end if;
  select * into v_pool from public.viewer_pools where id=p_pool_id for update;
  if not found or v_pool.state<>'locked' or v_pool.match_id is not null then raise exception 'Pool must be locked and not already linked'; end if;
  select * into v_match from public.matches where id=p_match_id;
  if not found then raise exception 'Official match not found'; end if;
  if not ((v_match.player_one_id=v_pool.player_one_id and v_match.player_two_id=v_pool.player_two_id) or (v_match.player_one_id=v_pool.player_two_id and v_match.player_two_id=v_pool.player_one_id)) then raise exception 'Official match players do not match this pool'; end if;
  update public.viewer_pools set match_id=p_match_id,updated_at=now() where id=p_pool_id;
  insert into public.viewer_pool_audit(pool_id,action,actor_user_id,details) values(p_pool_id,'official_match_attached',auth.uid(),jsonb_build_object('match_id',p_match_id));
end $$;

revoke all on function public.viewer_pool_request_stake(uuid,uuid,bigint,uuid,text) from public,anon;
revoke all on function public.viewer_pool_admin_confirm_stake(uuid) from public,anon;
revoke all on function public.viewer_pool_admin_reject_stake(uuid,text) from public,anon;
revoke all on function public.viewer_pool_admin_mark_paid(uuid,text) from public,anon;
revoke all on function public.viewer_pool_admin_settle(uuid) from public,anon;
revoke all on function public.viewer_pool_admin_void(uuid,text) from public,anon;
revoke all on function public.viewer_pool_admin_lock(uuid) from public,anon;
revoke all on function public.viewer_pool_admin_attach_match(uuid,uuid) from public,anon;

grant execute on function public.viewer_pool_request_stake(uuid,uuid,bigint,uuid,text) to authenticated;
grant execute on function public.viewer_pool_admin_confirm_stake(uuid) to authenticated;
grant execute on function public.viewer_pool_admin_reject_stake(uuid,text) to authenticated;
grant execute on function public.viewer_pool_admin_mark_paid(uuid,text) to authenticated;
grant execute on function public.viewer_pool_admin_settle(uuid) to authenticated;
grant execute on function public.viewer_pool_admin_void(uuid,text) to authenticated;
grant execute on function public.viewer_pool_admin_lock(uuid) to authenticated;
grant execute on function public.viewer_pool_admin_attach_match(uuid,uuid) to authenticated;
