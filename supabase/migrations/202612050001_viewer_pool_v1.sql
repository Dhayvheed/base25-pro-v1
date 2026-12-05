-- Viewer Pool V1 schema foundation.
-- This migration is committed to the feature branch only; do not apply to production before legal/payment approval.
-- All amounts are integer kobo. No deposits, withdrawals, or real-money movement are enabled by this schema.

create table if not exists public.viewer_pools (
  id uuid primary key default gen_random_uuid(),
  match_id uuid not null unique references public.matches(id) on delete restrict,
  player_one_id uuid not null references public.players(id) on delete restrict,
  player_two_id uuid not null references public.players(id) on delete restrict,
  state text not null default 'draft' check (state in ('draft','open','locked','settled','voided')),
  opens_at timestamptz,
  locks_at timestamptz,
  fee_bps integer not null default 1000 check (fee_bps between 0 and 2000),
  total_kobo bigint not null default 0 check (total_kobo >= 0),
  player_one_total_kobo bigint not null default 0 check (player_one_total_kobo >= 0),
  player_two_total_kobo bigint not null default 0 check (player_two_total_kobo >= 0),
  locked_at timestamptz,
  settled_at timestamptz,
  settled_winner_id uuid references public.players(id),
  void_reason text,
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (player_one_id <> player_two_id),
  check (settled_winner_id is null or settled_winner_id in (player_one_id,player_two_id))
);

create table if not exists public.viewer_pool_wallets (
  user_id uuid primary key references auth.users(id) on delete restrict,
  balance_kobo bigint not null default 0 check (balance_kobo >= 0),
  updated_at timestamptz not null default now()
);

create table if not exists public.viewer_pool_stakes (
  id uuid primary key default gen_random_uuid(),
  pool_id uuid not null references public.viewer_pools(id) on delete restrict,
  user_id uuid not null references auth.users(id) on delete restrict,
  player_id uuid not null references public.players(id) on delete restrict,
  amount_kobo bigint not null check (amount_kobo >= 10000),
  status text not null default 'active' check (status in ('active','won','lost','refunded')),
  payout_kobo bigint not null default 0 check (payout_kobo >= 0),
  created_at timestamptz not null default now(),
  settled_at timestamptz
);
create index if not exists viewer_pool_stakes_pool_idx on public.viewer_pool_stakes(pool_id,created_at);
create index if not exists viewer_pool_stakes_user_idx on public.viewer_pool_stakes(user_id,created_at desc);

create table if not exists public.viewer_pool_ledger (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete restrict,
  pool_id uuid references public.viewer_pools(id) on delete restrict,
  stake_id uuid references public.viewer_pool_stakes(id) on delete restrict,
  entry_type text not null check (entry_type in ('stake_debit','payout_credit','refund_credit','admin_adjustment')),
  amount_kobo bigint not null check (amount_kobo <> 0),
  balance_after_kobo bigint not null check (balance_after_kobo >= 0),
  idempotency_key text not null unique,
  created_at timestamptz not null default now()
);
create index if not exists viewer_pool_ledger_user_idx on public.viewer_pool_ledger(user_id,created_at desc);

alter table public.viewer_pools enable row level security;
alter table public.viewer_pool_wallets enable row level security;
alter table public.viewer_pool_stakes enable row level security;
alter table public.viewer_pool_ledger enable row level security;

drop policy if exists viewer_pools_read on public.viewer_pools;
create policy viewer_pools_read on public.viewer_pools for select to authenticated using (state in ('open','locked','settled','voided') or private.can_operate_base25());

drop policy if exists viewer_wallet_own_read on public.viewer_pool_wallets;
create policy viewer_wallet_own_read on public.viewer_pool_wallets for select to authenticated using (user_id = (select auth.uid()) or private.can_operate_base25());

drop policy if exists viewer_stakes_own_read on public.viewer_pool_stakes;
create policy viewer_stakes_own_read on public.viewer_pool_stakes for select to authenticated using (user_id = (select auth.uid()) or private.can_operate_base25());

drop policy if exists viewer_ledger_own_read on public.viewer_pool_ledger;
create policy viewer_ledger_own_read on public.viewer_pool_ledger for select to authenticated using (user_id = (select auth.uid()) or private.can_operate_base25());

revoke insert,update,delete on public.viewer_pools from anon, authenticated;
revoke insert,update,delete on public.viewer_pool_wallets from anon, authenticated;
revoke insert,update,delete on public.viewer_pool_stakes from anon, authenticated;
revoke insert,update,delete on public.viewer_pool_ledger from anon, authenticated;
grant select on public.viewer_pools to authenticated;
grant select on public.viewer_pool_wallets to authenticated;
grant select on public.viewer_pool_stakes to authenticated;
grant select on public.viewer_pool_ledger to authenticated;

comment on table public.viewer_pool_wallets is 'Viewer Pool wallet balance in kobo. Funding and withdrawals are not enabled until compliance and payment integrations are approved.';
comment on table public.viewer_pool_ledger is 'Append-only accounting record for Viewer Pool balance movements; direct client writes are revoked.';
