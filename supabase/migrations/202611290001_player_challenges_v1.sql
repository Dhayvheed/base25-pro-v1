-- BASE25 PRO Player Challenges v1
create table if not exists public.player_challenges (
  id uuid primary key default gen_random_uuid(),
  challenger_player_id uuid not null references public.players(id) on delete restrict,
  challenged_player_id uuid not null references public.players(id) on delete restrict,
  status text not null default 'pending' check (status in ('pending','accepted','declined','expired','cancelled','completed')),
  created_at timestamptz not null default now(),
  responded_at timestamptz,
  accepted_at timestamptz,
  expires_at timestamptz not null default (now() + interval '48 hours'),
  completed_at timestamptz,
  official_match_id uuid references public.matches(id) on delete set null,
  constraint player_challenges_distinct_players check (challenger_player_id <> challenged_player_id),
  constraint player_challenges_unique_match unique (official_match_id)
);
create index if not exists player_challenges_challenger_created_idx on public.player_challenges(challenger_player_id, created_at desc);
create index if not exists player_challenges_challenged_created_idx on public.player_challenges(challenged_player_id, created_at desc);
create unique index if not exists player_challenges_one_active_pair_idx
  on public.player_challenges (least(challenger_player_id, challenged_player_id), greatest(challenger_player_id, challenged_player_id))
  where status in ('pending','accepted');

alter table public.player_challenges enable row level security;
drop policy if exists "Players can read their own challenges" on public.player_challenges;
create policy "Players can read their own challenges" on public.player_challenges
for select to authenticated
using (
  exists (
    select 1 from private.player_account_links l
    where l.user_id = (select auth.uid())
      and l.player_id in (challenger_player_id, challenged_player_id)
  )
  or private.is_base25_admin()
);

create or replace function public.create_player_challenge(p_opponent_player_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_player_id uuid;
  v_challenge_id uuid;
begin
  if auth.uid() is null then raise exception 'Sign-in required'; end if;
  select l.player_id into v_player_id
  from private.player_account_links l
  join public.players p on p.id = l.player_id
  where l.user_id = auth.uid() and p.account_status = 'active'
  limit 1;
  if v_player_id is null then raise exception 'Your login is not linked to an active BASE25 player'; end if;
  if p_opponent_player_id is null or p_opponent_player_id = v_player_id then
    raise exception 'Choose another player';
  end if;
  if not exists (select 1 from public.players p where p.id = p_opponent_player_id and p.account_status = 'active' and p.designation = 'regular') then
    raise exception 'That player cannot receive challenges';
  end if;
  update public.player_challenges
  set status='expired'
  where status='pending' and expires_at <= now()
    and (
      (challenger_player_id=v_player_id and challenged_player_id=p_opponent_player_id)
      or (challenger_player_id=p_opponent_player_id and challenged_player_id=v_player_id)
    );
  insert into public.player_challenges(challenger_player_id, challenged_player_id)
  values (v_player_id, p_opponent_player_id)
  returning id into v_challenge_id;
  return v_challenge_id;
exception when unique_violation then
  raise exception 'There is already an active challenge between these players';
end;
$$;

create or replace function public.respond_to_player_challenge(p_challenge_id uuid, p_accept boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_player_id uuid;
  v_challenge public.player_challenges%rowtype;
begin
  if auth.uid() is null then raise exception 'Sign-in required'; end if;
  select l.player_id into v_player_id from private.player_account_links l where l.user_id = auth.uid() limit 1;
  if v_player_id is null then raise exception 'Player profile not linked'; end if;
  select * into v_challenge from public.player_challenges where id = p_challenge_id for update;
  if not found or v_challenge.challenged_player_id <> v_player_id then raise exception 'Challenge not found'; end if;
  if v_challenge.status <> 'pending' then raise exception 'This challenge is no longer pending'; end if;
  if v_challenge.expires_at <= now() then
    update public.player_challenges set status='expired' where id=p_challenge_id;
    raise exception 'This challenge has expired';
  end if;
  update public.player_challenges
  set status = case when p_accept then 'accepted' else 'declined' end,
      responded_at = now(),
      accepted_at = case when p_accept then now() else null end
  where id = p_challenge_id;
end;
$$;

create or replace function public.cancel_player_challenge(p_challenge_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_player_id uuid;
  v_challenge public.player_challenges%rowtype;
begin
  if auth.uid() is null then raise exception 'Sign-in required'; end if;
  select l.player_id into v_player_id from private.player_account_links l where l.user_id=auth.uid() limit 1;
  if v_player_id is null then raise exception 'Player profile not linked'; end if;
  select * into v_challenge from public.player_challenges where id=p_challenge_id for update;
  if not found or v_challenge.challenger_player_id <> v_player_id then raise exception 'Challenge not found'; end if;
  if v_challenge.status <> 'pending' then raise exception 'Only pending challenges can be cancelled'; end if;
  update public.player_challenges set status='cancelled', responded_at=now() where id=p_challenge_id;
end;
$$;

create or replace function public.admin_complete_player_challenge(p_challenge_id uuid, p_match_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_challenge public.player_challenges%rowtype;
  v_match public.matches%rowtype;
begin
  if not private.is_base25_admin() then raise exception 'Admin access required'; end if;
  select * into v_challenge from public.player_challenges where id=p_challenge_id for update;
  if not found or v_challenge.status <> 'accepted' then raise exception 'Accepted challenge not found'; end if;
  select * into v_match from public.matches where id=p_match_id;
  if not found then raise exception 'Official match not found'; end if;
  if not (
    (v_match.player_one_id=v_challenge.challenger_player_id and v_match.player_two_id=v_challenge.challenged_player_id)
    or (v_match.player_two_id=v_challenge.challenger_player_id and v_match.player_one_id=v_challenge.challenged_player_id)
  ) then raise exception 'The official match players do not match this challenge'; end if;
  update public.player_challenges
  set status='completed', official_match_id=p_match_id, completed_at=now()
  where id=p_challenge_id;
end;
$$;

create or replace function public.admin_complete_matching_player_challenge(p_match_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $
declare
  v_match public.matches%rowtype;
  v_challenge_id uuid;
begin
  if auth.uid() is null or not private.can_operate_base25() then raise exception 'Staff access required'; end if;
  select * into v_match from public.matches where id=p_match_id;
  if not found then raise exception 'Official match not found'; end if;
  select id into v_challenge_id
  from public.player_challenges
  where status='accepted'
    and (
      (challenger_player_id=v_match.player_one_id and challenged_player_id=v_match.player_two_id)
      or (challenger_player_id=v_match.player_two_id and challenged_player_id=v_match.player_one_id)
    )
  for update;
  if v_challenge_id is null then return false; end if;
  update public.player_challenges
  set status='completed', official_match_id=p_match_id, completed_at=now()
  where id=v_challenge_id;
  return true;
end;
$;

revoke all on public.player_challenges from anon, authenticated;
grant select on public.player_challenges to authenticated;
revoke all on function public.create_player_challenge(uuid) from public, anon;
revoke all on function public.respond_to_player_challenge(uuid, boolean) from public, anon;
revoke all on function public.cancel_player_challenge(uuid) from public, anon;
revoke all on function public.admin_complete_player_challenge(uuid, uuid) from public, anon;
revoke all on function public.admin_complete_matching_player_challenge(uuid) from public, anon;
grant execute on function public.create_player_challenge(uuid) to authenticated;
grant execute on function public.respond_to_player_challenge(uuid, boolean) to authenticated;
grant execute on function public.cancel_player_challenge(uuid) to authenticated;
grant execute on function public.admin_complete_player_challenge(uuid, uuid) to authenticated;
grant execute on function public.admin_complete_matching_player_challenge(uuid) to authenticated;
