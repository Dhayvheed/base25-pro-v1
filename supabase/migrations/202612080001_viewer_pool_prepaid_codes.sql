-- BASE25 Viewer Pool prepaid cash codes and pool-scoped balance.
-- Prerequisite: apply 202612050003_viewer_pool_manual_payments.sql first.
-- Branch migration only. Do not apply to production until legal/compliance approval.
create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;

create table if not exists public.viewer_pool_balances (
  user_id uuid not null references auth.users(id) on delete restrict,
  pool_id uuid not null references public.viewer_pools(id) on delete restrict,
  balance_kobo bigint not null default 0 check (balance_kobo >= 0),
  updated_at timestamptz not null default now(),
  primary key (user_id,pool_id)
);

create table if not exists public.viewer_pool_access_codes (
  id uuid primary key default gen_random_uuid(),
  pool_id uuid not null references public.viewer_pools(id) on delete restrict,
  code_hash bytea not null unique,
  amount_kobo bigint not null check (amount_kobo >= 10000 and amount_kobo % 10000 = 0),
  status text not null default 'issued' check (status in ('issued','redeemed','void')),
  issued_by uuid not null references auth.users(id),
  issued_at timestamptz not null default now(),
  expires_at timestamptz not null,
  redeemed_by uuid references auth.users(id),
  redeemed_at timestamptz
);
create index if not exists viewer_pool_access_codes_pool_status_idx
  on public.viewer_pool_access_codes(pool_id,status,issued_at desc);

alter table public.viewer_pool_balances enable row level security;
alter table public.viewer_pool_access_codes enable row level security;
drop policy if exists viewer_pool_balance_read_own on public.viewer_pool_balances;
create policy viewer_pool_balance_read_own on public.viewer_pool_balances
  for select to authenticated using (user_id=auth.uid() or private.viewer_pool_is_owner());
revoke all on public.viewer_pool_balances from anon,authenticated;
grant select on public.viewer_pool_balances to authenticated;
revoke all on public.viewer_pool_access_codes from public,anon,authenticated;

create or replace function public.viewer_pool_admin_issue_code(
  p_pool_id uuid,p_amount_kobo bigint,p_expires_at timestamptz default null
) returns jsonb
language plpgsql security definer set search_path=''
as $$
declare v_pool public.viewer_pools%rowtype; v_code text; v_exp timestamptz;
begin
  if auth.uid() is null or not private.viewer_pool_is_owner() then raise exception 'Active owner access required'; end if;
  if p_amount_kobo is null or p_amount_kobo<10000 or p_amount_kobo%10000<>0 then raise exception 'Credit must be at least ₦100 and in ₦100 steps'; end if;
  select * into v_pool from public.viewer_pools where id=p_pool_id for update;
  if not found or v_pool.state<>'open' or now()>=v_pool.locks_at then raise exception 'Pool is not open'; end if;
  v_exp:=coalesce(p_expires_at,least(v_pool.locks_at,now()+interval '24 hours'));
  if v_exp<=now() or v_exp>v_pool.locks_at then raise exception 'Code expiry must be before pool lock'; end if;
  v_code:='B25-'||upper(encode(gen_random_bytes(16),'hex'));
  insert into public.viewer_pool_access_codes(pool_id,code_hash,amount_kobo,issued_by,expires_at)
  values(p_pool_id,extensions.digest(v_code,'sha256'),p_amount_kobo,auth.uid(),v_exp);
  insert into public.viewer_pool_audit(pool_id,action,actor_user_id,details)
  values(p_pool_id,'prepaid_code_issued',auth.uid(),jsonb_build_object('amount_kobo',p_amount_kobo,'expires_at',v_exp));
  return jsonb_build_object('code',v_code,'amount_kobo',p_amount_kobo,'expires_at',v_exp);
end $$;

create or replace function public.viewer_pool_redeem_code(p_code text)
returns jsonb
language plpgsql security definer set search_path=''
as $$
declare v_uid uuid:=auth.uid(); v_row public.viewer_pool_access_codes%rowtype; v_pool public.viewer_pools%rowtype; v_balance bigint;
begin
  if v_uid is null then raise exception 'Log in to redeem your BASE25 code'; end if;
  if exists(select 1 from private.staff_accounts where user_id=v_uid) then raise exception 'Staff accounts cannot redeem viewer codes'; end if;
  if length(trim(coalesce(p_code,'')))<8 then raise exception 'Enter a valid access code'; end if;
  select * into v_row from public.viewer_pool_access_codes where code_hash=extensions.digest(upper(trim(p_code)),'sha256') for update;
  if not found or v_row.status<>'issued' then raise exception 'Code is invalid or already used'; end if;
  if now()>=v_row.expires_at then update public.viewer_pool_access_codes set status='void' where id=v_row.id; raise exception 'Access code has expired'; end if;
  select * into v_pool from public.viewer_pools where id=v_row.pool_id for update;
  if not found or v_pool.state<>'open' or now()>=v_pool.locks_at then raise exception 'This pool is closed'; end if;
  insert into public.viewer_pool_balances(user_id,pool_id,balance_kobo)
  values(v_uid,v_row.pool_id,v_row.amount_kobo)
  on conflict(user_id,pool_id) do update set balance_kobo=public.viewer_pool_balances.balance_kobo+excluded.balance_kobo,updated_at=now()
  returning balance_kobo into v_balance;
  update public.viewer_pool_access_codes set status='redeemed',redeemed_by=v_uid,redeemed_at=now() where id=v_row.id;
  insert into public.viewer_pool_ledger(user_id,pool_id,entry_type,amount_kobo,balance_after_kobo,idempotency_key)
  values(v_uid,v_row.pool_id,'admin_adjustment',v_row.amount_kobo,v_balance,'code-credit:'||v_row.id::text);
  insert into public.viewer_pool_audit(pool_id,action,actor_user_id,details)
  values(v_row.pool_id,'prepaid_code_redeemed',v_uid,jsonb_build_object('code_id',v_row.id,'amount_kobo',v_row.amount_kobo));
  return jsonb_build_object('pool_id',v_row.pool_id,'credited_kobo',v_row.amount_kobo,'balance_kobo',v_balance);
end $$;

create or replace function public.viewer_pool_place_prepaid_stake(
  p_pool_id uuid,p_player_id uuid,p_amount_kobo bigint,p_request_key uuid
) returns uuid
language plpgsql security definer set search_path=''
as $$
declare
  v_uid uuid:=auth.uid(); v_pool public.viewer_pools%rowtype; v_profile jsonb; v_player uuid;
  v_balance bigint; v_stake uuid; v_existing public.viewer_pool_ledger%rowtype; v_new_backer boolean;
begin
  if v_uid is null then raise exception 'Log in to stake'; end if;
  if exists(select 1 from private.staff_accounts where user_id=v_uid) then raise exception 'Staff and owner accounts cannot stake'; end if;
  if p_amount_kobo is null or p_amount_kobo<10000 or p_amount_kobo%10000<>0 then raise exception 'Minimum stake is ₦100 and amounts must be in ₦100 steps'; end if;
  if p_player_id is null or p_request_key is null then raise exception 'Choose a player and retry'; end if;
  select to_jsonb(p) into v_profile from public.get_my_base25_player_profile() p limit 1;
  v_player:=nullif(v_profile->>'id','')::uuid;
  if v_player is null then raise exception 'Your BASE25 player profile is not linked'; end if;
  select * into v_pool from public.viewer_pools where id=p_pool_id for update;
  if not found or v_pool.state<>'open' or now()<v_pool.opens_at or now()>=v_pool.locks_at then raise exception 'Pool is closed'; end if;
  if p_player_id not in (v_pool.player_one_id,v_pool.player_two_id) then raise exception 'Selected player is not in this pool'; end if;
  if v_player in (v_pool.player_one_id,v_pool.player_two_id) then raise exception 'Players cannot stake on their own match'; end if;
  select * into v_existing from public.viewer_pool_ledger where idempotency_key='prepaid-stake:'||v_uid::text||':'||p_request_key::text;
  if found then
    if v_existing.pool_id<>p_pool_id or v_existing.amount_kobo<>-p_amount_kobo then raise exception 'Request key reused for a different stake'; end if;
    return v_existing.stake_id;
  end if;
  select balance_kobo into v_balance from public.viewer_pool_balances where user_id=v_uid and pool_id=p_pool_id for update;
  if not found then raise exception 'Redeem a BASE25 cash code first'; end if;
  if v_balance<p_amount_kobo then raise exception 'Stake exceeds your available pool balance'; end if;
  select not exists(select 1 from public.viewer_pool_stakes where pool_id=p_pool_id and user_id=v_uid and player_id=p_player_id) into v_new_backer;
  insert into public.viewer_pool_stakes(pool_id,user_id,player_id,amount_kobo,status)
  values(p_pool_id,v_uid,p_player_id,p_amount_kobo,'active') returning id into v_stake;
  update public.viewer_pool_balances set balance_kobo=balance_kobo-p_amount_kobo,updated_at=now()
  where user_id=v_uid and pool_id=p_pool_id returning balance_kobo into v_balance;
  update public.viewer_pools set total_kobo=total_kobo+p_amount_kobo,
    player_one_total_kobo=player_one_total_kobo+case when p_player_id=player_one_id then p_amount_kobo else 0 end,
    player_two_total_kobo=player_two_total_kobo+case when p_player_id=player_two_id then p_amount_kobo else 0 end,
    player_one_backers=player_one_backers+case when p_player_id=player_one_id and v_new_backer then 1 else 0 end,
    player_two_backers=player_two_backers+case when p_player_id=player_two_id and v_new_backer then 1 else 0 end,
    updated_at=now() where id=p_pool_id;
  insert into public.viewer_pool_ledger(user_id,pool_id,stake_id,entry_type,amount_kobo,balance_after_kobo,idempotency_key)
  values(v_uid,p_pool_id,v_stake,'stake_debit',-p_amount_kobo,v_balance,'prepaid-stake:'||v_uid::text||':'||p_request_key::text);
  insert into public.viewer_pool_audit(pool_id,action,actor_user_id,details)
  values(p_pool_id,'prepaid_stake_placed',v_uid,jsonb_build_object('stake_id',v_stake,'player_id',p_player_id,'amount_kobo',p_amount_kobo,'balance_after_kobo',v_balance));
  return v_stake;
end $$;

revoke all on function public.viewer_pool_admin_issue_code(uuid,bigint,timestamptz) from public,anon;
revoke all on function public.viewer_pool_redeem_code(text) from public,anon;
revoke all on function public.viewer_pool_place_prepaid_stake(uuid,uuid,bigint,uuid) from public,anon;
grant execute on function public.viewer_pool_admin_issue_code(uuid,bigint,timestamptz) to authenticated;
grant execute on function public.viewer_pool_redeem_code(text) to authenticated;
grant execute on function public.viewer_pool_place_prepaid_stake(uuid,uuid,bigint,uuid) to authenticated;

-- Retire the legacy pay-later request/confirmation path. Prepaid codes are now
-- the only route to add a stake to the public pool.
create or replace function public.viewer_pool_request_stake(
  p_pool_id uuid,p_player_id uuid,p_amount_kobo bigint,p_request_key uuid,p_payment_reference text default null
) returns uuid
language plpgsql security definer set search_path=''
as $$
begin
  raise exception 'Prepaid BASE25 access code required. Redeem cash credit before placing a stake';
end $$;
revoke all on function public.viewer_pool_admin_confirm_stake(uuid) from public,anon,authenticated;
revoke all on function public.viewer_pool_request_stake(uuid,uuid,bigint,uuid,text) from public,anon;
grant execute on function public.viewer_pool_request_stake(uuid,uuid,bigint,uuid,text) to authenticated;

-- Unused prepaid credit must be refunded when the pool closes; it must not
-- remain trapped in a closed pool balance.
create table if not exists public.viewer_pool_balance_refunds (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete restrict,
  pool_id uuid not null references public.viewer_pools(id) on delete restrict,
  amount_kobo bigint not null check (amount_kobo>0),
  status text not null default 'pending' check (status in ('pending','paid')),
  created_at timestamptz not null default now(),
  payment_reference text,
  paid_by uuid references auth.users(id),
  paid_at timestamptz,
  unique(user_id,pool_id)
);
alter table public.viewer_pool_balance_refunds enable row level security;
drop policy if exists viewer_pool_balance_refunds_read_own_or_owner on public.viewer_pool_balance_refunds;
create policy viewer_pool_balance_refunds_read_own_or_owner
  on public.viewer_pool_balance_refunds for select to authenticated
  using (user_id=auth.uid() or private.viewer_pool_is_owner());
revoke all on public.viewer_pool_balance_refunds from anon,authenticated;
grant select on public.viewer_pool_balance_refunds to authenticated;

create or replace function public.viewer_pool_admin_create_unused_refunds(p_pool_id uuid)
returns integer language plpgsql security definer set search_path=''
as $$
declare v_pool public.viewer_pools%rowtype; v_row record; v_refund uuid; v_amount bigint; v_count integer:=0;
begin
  if auth.uid() is null or not private.viewer_pool_is_owner() then raise exception 'Active owner access required'; end if;
  select * into v_pool from public.viewer_pools where id=p_pool_id for update;
  if not found or v_pool.state not in ('locked','settled','voided') then raise exception 'Pool must be closed before unused balances are refunded'; end if;
  for v_row in select * from public.viewer_pool_balances where pool_id=p_pool_id and balance_kobo>0 order by user_id for update loop
    v_amount:=v_row.balance_kobo;
    v_refund:=null;
    insert into public.viewer_pool_balance_refunds(user_id,pool_id,amount_kobo)
    values(v_row.user_id,p_pool_id,v_amount)
    on conflict(user_id,pool_id) do nothing returning id into v_refund;
    if v_refund is null then continue; end if;
    update public.viewer_pool_balances set balance_kobo=0,updated_at=now()
    where user_id=v_row.user_id and pool_id=p_pool_id;
    insert into public.viewer_pool_ledger(user_id,pool_id,entry_type,amount_kobo,balance_after_kobo,idempotency_key)
    values(v_row.user_id,p_pool_id,'admin_adjustment',-v_amount,0,'unused-credit-refund:'||p_pool_id::text||':'||v_row.user_id::text);
    v_count:=v_count+1;
  end loop;
  insert into public.viewer_pool_audit(pool_id,action,actor_user_id,details)
  values(p_pool_id,'unused_balance_refunds_created',auth.uid(),jsonb_build_object('refund_count',v_count));
  return v_count;
end $$;

create or replace function public.viewer_pool_admin_mark_balance_refund_paid(
  p_refund_id uuid,p_payment_reference text default null
) returns void language plpgsql security definer set search_path=''
as $$
declare v_refund public.viewer_pool_balance_refunds%rowtype;
begin
  if auth.uid() is null or not private.viewer_pool_is_owner() then raise exception 'Active owner access required'; end if;
  select * into v_refund from public.viewer_pool_balance_refunds where id=p_refund_id for update;
  if not found or v_refund.status<>'pending' then raise exception 'Balance refund is not pending'; end if;
  update public.viewer_pool_balance_refunds set status='paid',paid_by=auth.uid(),paid_at=now(),
    payment_reference=nullif(trim(coalesce(p_payment_reference,'')),'')
  where id=p_refund_id;
  insert into public.viewer_pool_audit(pool_id,action,actor_user_id,details)
  values(v_refund.pool_id,'unused_balance_refund_paid',auth.uid(),jsonb_build_object('refund_id',p_refund_id,'amount_kobo',v_refund.amount_kobo,'payment_reference',p_payment_reference));
end $$;

revoke all on function public.viewer_pool_admin_create_unused_refunds(uuid) from public,anon;
revoke all on function public.viewer_pool_admin_mark_balance_refund_paid(uuid,text) from public,anon;
grant execute on function public.viewer_pool_admin_create_unused_refunds(uuid) to authenticated;
grant execute on function public.viewer_pool_admin_mark_balance_refund_paid(uuid,text) to authenticated;
