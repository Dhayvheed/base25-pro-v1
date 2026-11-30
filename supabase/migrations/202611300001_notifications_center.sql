-- BASE25 PRO in-app notifications v1
create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  recipient_player_id uuid not null references public.players(id) on delete cascade,
  actor_player_id uuid references public.players(id) on delete set null,
  notification_type text not null,
  title text not null,
  body text not null,
  href text not null default '/notifications',
  created_at timestamptz not null default now(),
  read_at timestamptz
);

create index if not exists notifications_recipient_created_idx
  on public.notifications(recipient_player_id, created_at desc);
create index if not exists notifications_unread_idx
  on public.notifications(recipient_player_id, created_at desc)
  where read_at is null;

alter table public.notifications enable row level security;
drop policy if exists "Players can read their own notifications" on public.notifications;
create policy "Players can read their own notifications"
on public.notifications for select to authenticated
using (exists (
  select 1 from private.player_account_links l
  where l.user_id = (select auth.uid())
    and l.player_id = recipient_player_id
));

drop policy if exists "Players can mark their own notifications read" on public.notifications;
create policy "Players can mark their own notifications read"
on public.notifications for update to authenticated
using (exists (
  select 1 from private.player_account_links l
  where l.user_id = (select auth.uid())
    and l.player_id = recipient_player_id
))
with check (exists (
  select 1 from private.player_account_links l
  where l.user_id = (select auth.uid())
    and l.player_id = recipient_player_id
));

revoke all on public.notifications from anon, authenticated;
grant select on public.notifications to authenticated;
grant update (read_at) on public.notifications to authenticated;

create or replace function private.create_player_challenge_notifications()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_challenger_name text;
  v_challenged_name text;
begin
  select username into v_challenger_name from public.players where id = new.challenger_player_id;
  select username into v_challenged_name from public.players where id = new.challenged_player_id;

  if tg_op = 'INSERT' then
    insert into public.notifications(recipient_player_id, actor_player_id, notification_type, title, body, href)
    values (
      new.challenged_player_id,
      new.challenger_player_id,
      'challenge_received',
      'New player challenge',
      coalesce(v_challenger_name, 'A BASE25 player') || ' challenged you to a match.',
      '/challenges'
    );
    return new;
  end if;

  if new.status is distinct from old.status then
    if new.status = 'accepted' then
      insert into public.notifications(recipient_player_id, actor_player_id, notification_type, title, body, href)
      values (new.challenger_player_id, new.challenged_player_id, 'challenge_accepted',
        'Challenge accepted', coalesce(v_challenged_name, 'Your opponent') || ' accepted your challenge.', '/challenges');
    elsif new.status = 'declined' then
      insert into public.notifications(recipient_player_id, actor_player_id, notification_type, title, body, href)
      values (new.challenger_player_id, new.challenged_player_id, 'challenge_declined',
        'Challenge declined', coalesce(v_challenged_name, 'Your opponent') || ' declined your challenge.', '/challenges');
    elsif new.status = 'expired' then
      insert into public.notifications(recipient_player_id, notification_type, title, body, href)
      values (new.challenger_player_id, 'challenge_expired', 'Challenge expired',
        'Your challenge to ' || coalesce(v_challenged_name, 'another player') || ' expired without a response.', '/challenges');
    elsif new.status = 'cancelled' then
      insert into public.notifications(recipient_player_id, actor_player_id, notification_type, title, body, href)
      values (new.challenged_player_id, new.challenger_player_id, 'challenge_cancelled',
        'Challenge cancelled', coalesce(v_challenger_name, 'The challenger') || ' cancelled the challenge.', '/challenges');
    elsif new.status = 'completed' then
      insert into public.notifications(recipient_player_id, notification_type, title, body, href)
      values
        (new.challenger_player_id, 'challenge_completed', 'Challenge completed',
          'Your challenge against ' || coalesce(v_challenged_name, 'your opponent') || ' has an official result.', '/matches/' || coalesce(new.official_match_id::text, '')),
        (new.challenged_player_id, 'challenge_completed', 'Challenge completed',
          'Your challenge against ' || coalesce(v_challenger_name, 'your opponent') || ' has an official result.', '/matches/' || coalesce(new.official_match_id::text, ''));
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists player_challenge_notifications_trigger on public.player_challenges;
create trigger player_challenge_notifications_trigger
after insert or update of status on public.player_challenges
for each row execute function private.create_player_challenge_notifications();

revoke all on function private.create_player_challenge_notifications() from public, anon, authenticated;
