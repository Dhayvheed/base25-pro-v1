-- Viewer Pool V1 server operations.
-- Committed on the feature branch only. Do not apply to production before legal/payment approval.
-- This module uses integer kobo and server-side transactions. No funding or withdrawal API is provided.

alter table public.viewer_pools alter column match_id drop not null;
alter table public.viewer_pools add column if not exists house_fee_kobo bigint not null default 0 check (house_fee_kobo >= 0);
alter table public.viewer_pools add column if not exists scheduled_for timestamptz;

create or replace function public.viewer_pool_admin_open(
  p_player_one_id uuid,
  p_player_two_id uuid,
  p_opens_at timestamptz,
  p_locks_at timestamptz,
  p_scheduled_for timestamptz,
  p_fee_bps integer default 1000
) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare v_id uuid; v_one public.players%rowtype; v_two public.players%rowtype;
begin
  if auth.uid() is null or not private.can_operate_base25() then raise exception 'Staff access required'; end if;
  if p_player_one_id is null or p_player_two_id is null or p_player_one_id=p_player_two_id then raise exception 'Choose two different players'; end if;
  if p_opens_at is null or p_locks_at is null or p_scheduled_for is null or p_locks_at<=p_opens_at or p_scheduled_for<=p_locks_at then raise exception 'Pool open, lock and match times must be in order'; end if;
  if p_fee_bps not between 0 and 2000 then raise exception 'Fee must be between 0% and 20%'; end if;
  select * into v_one from public.players where id=p_player_one_id;
  select * into v_two from public.players where id=p_player_two_id;
  if not found or v_one.id is null or v_two.id is null then raise exception 'Player not found'; end if;
  if v_one.designation<>'regular' or v_two.designation<>'regular' then raise exception 'Viewer Pool is only available for regular players'; end if;
  insert into public.viewer_pools(player_one_id,player_two_id,state,opens_at,locks_at,scheduled_for,fee_bps,created_by)
  values(p_player_one_id,p_player_two_id,'open',p_opens_at,p_locks_at,p_scheduled_for,p_fee_bps,auth.uid())
  returning id into v_id;
  return v_id;
end $$;

create or replace function public.viewer_pool_admin_lock(p_pool_id uuid)
returns void language plpgsql security definer set search_path=''
as $$
declare v_pool public.viewer_pools%rowtype;
begin
 if auth.uid() is null or not private.can_operate_base25() then raise exception 'Staff access required'; end if;
 select * into v_pool from public.viewer_pools where id=p_pool_id for update;
 if not found or v_pool.state<>'open' then raise exception 'Pool is not open'; end if;
 if now()<v_pool.opens_at then raise exception 'Pool has not opened yet'; end if;
 update public.viewer_pools set state='locked',locked_at=now(),updated_at=now() where id=p_pool_id;
end $$;

create or replace function public.viewer_pool_admin_attach_match(p_pool_id uuid,p_match_id uuid)
returns void language plpgsql security definer set search_path=''
as $$
declare v_pool public.viewer_pools%rowtype; v_match public.matches%rowtype;
begin
 if auth.uid() is null or not private.can_operate_base25() then raise exception 'Staff access required'; end if;
 select * into v_pool from public.viewer_pools where id=p_pool_id for update;
 if not found or v_pool.state<>'locked' or v_pool.match_id is not null then raise exception 'Pool must be locked and not already linked'; end if;
 select * into v_match from public.matches where id=p_match_id;
 if not found then raise exception 'Official match not found'; end if;
 if not ((v_match.player_one_id=v_pool.player_one_id and v_match.player_two_id=v_pool.player_two_id) or (v_match.player_one_id=v_pool.player_two_id and v_match.player_two_id=v_pool.player_one_id)) then raise exception 'Official match players do not match this pool'; end if;
 update public.viewer_pools set match_id=p_match_id,updated_at=now() where id=p_pool_id;
end $$;

create or replace function public.viewer_pool_place_stake(
 p_pool_id uuid,p_player_id uuid,p_amount_kobo bigint,p_request_key uuid
) returns jsonb language plpgsql security definer set search_path=''
as $$
declare v_uid uuid:=auth.uid(); v_pool public.viewer_pools%rowtype; v_wallet public.viewer_pool_wallets%rowtype; v_stake uuid; v_balance bigint; v_key text;
begin
 if v_uid is null then raise exception 'Log in to stake'; end if;
 if p_amount_kobo<10000 or p_amount_kobo%100<>0 then raise exception 'Minimum stake is ₦100 and amounts must be in ₦100 steps'; end if;
 if p_request_key is null then raise exception 'Request key is required'; end if;
 v_key:='stake:'||v_uid::text||':'||p_request_key::text;
 select * into v_pool from public.viewer_pools where id=p_pool_id for update;
 if not found or v_pool.state<>'open' then raise exception 'Pool is not open'; end if;
 if now()<v_pool.opens_at or now()>=v_pool.locks_at then raise exception 'Staking window is closed'; end if;
 if p_player_id not in (v_pool.player_one_id,v_pool.player_two_id) then raise exception 'Selected player is not in this pool'; end if;
 if exists(select 1 from public.viewer_pool_ledger where idempotency_key=v_key) then
   select id into v_stake from public.viewer_pool_stakes where user_id=v_uid and pool_id=p_pool_id order by created_at desc limit 1;
   return jsonb_build_object('status','already_processed','stake_id',v_stake);
 end if;
 insert into public.viewer_pool_wallets(user_id,balance_kobo) values(v_uid,0) on conflict(user_id) do nothing;
 select * into v_wallet from public.viewer_pool_wallets where user_id=v_uid for update;
 if v_wallet.balance_kobo<p_amount_kobo then raise exception 'Insufficient available balance'; end if;
 v_balance:=v_wallet.balance_kobo-p_amount_kobo;
 update public.viewer_pool_wallets set balance_kobo=v_balance,updated_at=now() where user_id=v_uid;
 insert into public.viewer_pool_stakes(pool_id,user_id,player_id,amount_kobo) values(p_pool_id,v_uid,p_player_id,p_amount_kobo) returning id into v_stake;
 insert into public.viewer_pool_ledger(user_id,pool_id,stake_id,entry_type,amount_kobo,balance_after_kobo,idempotency_key)
 values(v_uid,p_pool_id,v_stake,'stake_debit',-p_amount_kobo,v_balance,v_key);
 update public.viewer_pools set total_kobo=total_kobo+p_amount_kobo,
   player_one_total_kobo=player_one_total_kobo+case when p_player_id=player_one_id then p_amount_kobo else 0 end,
   player_two_total_kobo=player_two_total_kobo+case when p_player_id=player_two_id then p_amount_kobo else 0 end,
   updated_at=now() where id=p_pool_id;
 return jsonb_build_object('status','staked','stake_id',v_stake,'balance_kobo',v_balance);
end $$;

create or replace function public.viewer_pool_admin_settle(p_pool_id uuid)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare v_pool public.viewer_pools%rowtype; v_match public.matches%rowtype; v_total bigint; v_winning_total bigint; v_fee bigint; v_net bigint; v_paid bigint:=0; v_left bigint; v_row record; v_pay bigint; v_balance bigint; v_first_stake uuid; v_refunds integer:=0; v_winners integer:=0;
begin
 if auth.uid() is null or not private.can_operate_base25() then raise exception 'Staff access required'; end if;
 select * into v_pool from public.viewer_pools where id=p_pool_id for update;
 if not found or v_pool.state<>'locked' then raise exception 'Pool must be locked before settlement'; end if;
 if v_pool.match_id is null then raise exception 'Link the official match result before settlement'; end if;
 select * into v_match from public.matches where id=v_pool.match_id;
 if not found or v_match.winner_id is null then raise exception 'Official match must have a recorded winner'; end if;
 if v_match.winner_id not in (v_pool.player_one_id,v_pool.player_two_id) then raise exception 'Official winner does not match this pool'; end if;
 v_total:=v_pool.total_kobo;
 if v_total=0 then update public.viewer_pools set state='settled',settled_at=now(),settled_winner_id=v_match.winner_id,house_fee_kobo=0,updated_at=now() where id=p_pool_id; return jsonb_build_object('status','settled_empty','fee_kobo',0); end if;
 if v_pool.player_one_total_kobo=0 or v_pool.player_two_total_kobo=0 then
   for v_row in select * from public.viewer_pool_stakes where pool_id=p_pool_id and status='active' for update loop
     insert into public.viewer_pool_wallets(user_id,balance_kobo) values(v_row.user_id,0) on conflict(user_id) do nothing;
     update public.viewer_pool_wallets set balance_kobo=balance_kobo+v_row.amount_kobo,updated_at=now() where user_id=v_row.user_id returning balance_kobo into v_balance;
     insert into public.viewer_pool_ledger(user_id,pool_id,stake_id,entry_type,amount_kobo,balance_after_kobo,idempotency_key)
     values(v_row.user_id,p_pool_id,v_row.id,'refund_credit',v_row.amount_kobo,v_balance,'refund:'||v_row.id::text);
     update public.viewer_pool_stakes set status='refunded',payout_kobo=v_row.amount_kobo,settled_at=now() where id=v_row.id;
     v_refunds:=v_refunds+1;
   end loop;
   update public.viewer_pools set state='settled',settled_at=now(),settled_winner_id=v_match.winner_id,house_fee_kobo=0,updated_at=now() where id=p_pool_id;
   return jsonb_build_object('status','one_sided_refund','refunded_stakes',v_refunds,'fee_kobo',0);
 end if;
 v_winning_total:=case when v_match.winner_id=v_pool.player_one_id then v_pool.player_one_total_kobo else v_pool.player_two_total_kobo end;
 v_fee:=floor(v_total::numeric*v_pool.fee_bps/10000)::bigint;
 v_net:=v_total-v_fee;
 for v_row in select * from public.viewer_pool_stakes where pool_id=p_pool_id and status='active' and player_id=v_match.winner_id order by amount_kobo desc,created_at,id for update loop
   v_pay:=floor(v_net::numeric*v_row.amount_kobo/v_winning_total)::bigint;
   if v_first_stake is null then v_first_stake:=v_row.id; end if;
   v_paid:=v_paid+v_pay;
   update public.viewer_pool_stakes set status='won',payout_kobo=v_pay,settled_at=now() where id=v_row.id;
   insert into public.viewer_pool_wallets(user_id,balance_kobo) values(v_row.user_id,0) on conflict(user_id) do nothing;
   update public.viewer_pool_wallets set balance_kobo=balance_kobo+v_pay,updated_at=now() where user_id=v_row.user_id returning balance_kobo into v_balance;
   insert into public.viewer_pool_ledger(user_id,pool_id,stake_id,entry_type,amount_kobo,balance_after_kobo,idempotency_key)
   values(v_row.user_id,p_pool_id,v_row.id,'payout_credit',v_pay,v_balance,'payout:'||v_row.id::text);
   v_winners:=v_winners+1;
 end loop;
 v_left:=v_net-v_paid;
 if v_left>0 and v_first_stake is not null then
   select user_id into v_row from public.viewer_pool_stakes where id=v_first_stake;
   update public.viewer_pool_stakes set payout_kobo=payout_kobo+v_left where id=v_first_stake;
   update public.viewer_pool_wallets set balance_kobo=balance_kobo+v_left,updated_at=now() where user_id=v_row.user_id returning balance_kobo into v_balance;
   insert into public.viewer_pool_ledger(user_id,pool_id,stake_id,entry_type,amount_kobo,balance_after_kobo,idempotency_key)
   values(v_row.user_id,p_pool_id,v_first_stake,'payout_credit',v_left,v_balance,'payout_remainder:'||p_pool_id::text);
 end if;
 update public.viewer_pool_stakes set status='lost',settled_at=now() where pool_id=p_pool_id and status='active' and player_id<>v_match.winner_id;
 update public.viewer_pools set state='settled',settled_at=now(),settled_winner_id=v_match.winner_id,house_fee_kobo=v_fee,updated_at=now() where id=p_pool_id;
 return jsonb_build_object('status','settled','winner_id',v_match.winner_id,'total_kobo',v_total,'fee_kobo',v_fee,'net_kobo',v_net,'winner_stakes',v_winners);
end $$;

create or replace function public.viewer_pool_admin_void(p_pool_id uuid,p_reason text)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare v_pool public.viewer_pools%rowtype; v_row record; v_balance bigint; v_count integer:=0;
begin
 if auth.uid() is null or not private.can_operate_base25() then raise exception 'Staff access required'; end if;
 select * into v_pool from public.viewer_pools where id=p_pool_id for update;
 if not found or v_pool.state not in ('open','locked') then raise exception 'Pool cannot be voided'; end if;
 if length(trim(coalesce(p_reason,'')))<3 then raise exception 'Enter a reason for voiding'; end if;
 for v_row in select * from public.viewer_pool_stakes where pool_id=p_pool_id and status='active' for update loop
   insert into public.viewer_pool_wallets(user_id,balance_kobo) values(v_row.user_id,0) on conflict(user_id) do nothing;
   update public.viewer_pool_wallets set balance_kobo=balance_kobo+v_row.amount_kobo,updated_at=now() where user_id=v_row.user_id returning balance_kobo into v_balance;
   insert into public.viewer_pool_ledger(user_id,pool_id,stake_id,entry_type,amount_kobo,balance_after_kobo,idempotency_key)
   values(v_row.user_id,p_pool_id,v_row.id,'refund_credit',v_row.amount_kobo,v_balance,'void_refund:'||v_row.id::text);
   update public.viewer_pool_stakes set status='refunded',payout_kobo=v_row.amount_kobo,settled_at=now() where id=v_row.id;
   v_count:=v_count+1;
 end loop;
 update public.viewer_pools set state='voided',void_reason=trim(p_reason),settled_at=now(),house_fee_kobo=0,updated_at=now() where id=p_pool_id;
 return jsonb_build_object('status','voided','refunded_stakes',v_count);
end $$;

revoke all on function public.viewer_pool_admin_open(uuid,uuid,timestamptz,timestamptz,timestamptz,integer) from public,anon;
revoke all on function public.viewer_pool_admin_lock(uuid) from public,anon;
revoke all on function public.viewer_pool_admin_attach_match(uuid,uuid) from public,anon;
revoke all on function public.viewer_pool_place_stake(uuid,uuid,bigint,uuid) from public,anon;
revoke all on function public.viewer_pool_admin_settle(uuid) from public,anon;
revoke all on function public.viewer_pool_admin_void(uuid,text) from public,anon;
grant execute on function public.viewer_pool_admin_open(uuid,uuid,timestamptz,timestamptz,timestamptz,integer) to authenticated;
grant execute on function public.viewer_pool_admin_lock(uuid) to authenticated;
grant execute on function public.viewer_pool_admin_attach_match(uuid,uuid) to authenticated;
grant execute on function public.viewer_pool_place_stake(uuid,uuid,bigint,uuid) to authenticated;
grant execute on function public.viewer_pool_admin_settle(uuid) to authenticated;
grant execute on function public.viewer_pool_admin_void(uuid,text) to authenticated;
