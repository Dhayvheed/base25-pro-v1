-- Official BASE25 Saturday Prediction Cup v1. Isolated tables/RPCs; does not alter existing prediction or match systems.
create table if not exists public.prediction_cup_events (
  id uuid primary key default gen_random_uuid(),
  event_date date not null unique,
  starts_at timestamptz not null,
  lock_at timestamptz not null,
  status text not null default 'open' check (status in ('open','locked','settled','void')),
  entry_fee_ngn integer not null default 500 check (entry_fee_ngn > 0),
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  settled_at timestamptz,
  constraint prediction_cup_event_times check (lock_at < starts_at)
);

create table if not exists public.prediction_cup_qualifiers (
  event_id uuid not null references public.prediction_cup_events(id) on delete cascade,
  rank_position integer not null check (rank_position between 1 and 5),
  player_id uuid not null references public.players(id) on delete restrict,
  primary key(event_id, rank_position),
  unique(event_id, player_id)
);

create table if not exists public.prediction_cup_games (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.prediction_cup_events(id) on delete cascade,
  game_key text not null check (game_key in ('play_in','semi_a','semi_b','final')),
  player_one_id uuid references public.players(id) on delete restrict,
  player_two_id uuid references public.players(id) on delete restrict,
  official_match_id uuid unique references public.matches(id) on delete restrict,
  winner_id uuid references public.players(id) on delete restrict,
  score_text text,
  settled_at timestamptz,
  unique(event_id, game_key),
  check (player_one_id is null or player_two_id is null or player_one_id <> player_two_id)
);

create table if not exists public.prediction_cup_questions (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.prediction_cup_events(id) on delete cascade,
  question_key text not null,
  game_key text not null check (game_key in ('play_in','semi_a','semi_b','final')),
  prompt text not null,
  answer_type text not null check (answer_type in ('winner','score')),
  points integer not null check (points > 0),
  correct_answer text,
  voided boolean not null default false,
  created_at timestamptz not null default now(),
  unique(event_id, question_key)
);

create table if not exists public.prediction_cup_entries (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.prediction_cup_events(id) on delete cascade,
  player_id uuid not null references public.players(id) on delete restrict,
  payment_reference text,
  paid_amount_ngn integer not null default 500 check (paid_amount_ngn > 0),
  access_code_hash text unique,
  code_created_at timestamptz,
  redeemed_at timestamptz,
  user_id uuid,
  submitted_at timestamptz,
  created_at timestamptz not null default now(),
  unique(event_id, player_id),
  unique(event_id, user_id)
);

create table if not exists public.prediction_cup_answers (
  entry_id uuid not null references public.prediction_cup_entries(id) on delete cascade,
  question_id uuid not null references public.prediction_cup_questions(id) on delete cascade,
  answer text not null,
  updated_at timestamptz not null default now(),
  primary key(entry_id, question_id)
);

create table if not exists public.prediction_cup_payouts (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.prediction_cup_events(id) on delete cascade,
  entry_id uuid not null references public.prediction_cup_entries(id) on delete restrict,
  place integer not null check (place between 1 and 3),
  amount_ngn integer not null check (amount_ngn >= 0),
  status text not null default 'pending' check (status in ('pending','paid','void')),
  paid_at timestamptz,
  paid_by uuid,
  created_at timestamptz not null default now(),
  unique(event_id, entry_id)
);

create index if not exists prediction_cup_entries_event_idx on public.prediction_cup_entries(event_id);
create index if not exists prediction_cup_answers_question_idx on public.prediction_cup_answers(question_id);

create or replace function private.prediction_cup_can_read_entry(p_entry_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists(
    select 1 from public.prediction_cup_entries e
    where e.id=p_entry_id and (e.user_id=(select auth.uid()) or private.is_base25_admin())
  );
$$;

alter table public.prediction_cup_events enable row level security;
alter table public.prediction_cup_qualifiers enable row level security;
alter table public.prediction_cup_games enable row level security;
alter table public.prediction_cup_questions enable row level security;
alter table public.prediction_cup_entries enable row level security;
alter table public.prediction_cup_answers enable row level security;
alter table public.prediction_cup_payouts enable row level security;

create policy "Prediction Cup events readable" on public.prediction_cup_events for select to anon, authenticated using (true);
create policy "Prediction Cup qualifiers readable" on public.prediction_cup_qualifiers for select to anon, authenticated using (true);
create policy "Prediction Cup games readable" on public.prediction_cup_games for select to anon, authenticated using (true);
create policy "Prediction Cup questions readable" on public.prediction_cup_questions for select to anon, authenticated using (true);
create policy "Prediction Cup entries own or admin" on public.prediction_cup_entries for select to authenticated using (private.prediction_cup_can_read_entry(id));
create policy "Prediction Cup answers own or admin" on public.prediction_cup_answers for select to authenticated using (private.prediction_cup_can_read_entry(entry_id));
create policy "Prediction Cup payouts own or admin" on public.prediction_cup_payouts for select to authenticated using (private.prediction_cup_can_read_entry(entry_id));

revoke all on function private.prediction_cup_can_read_entry(uuid) from public,anon;
grant execute on function private.prediction_cup_can_read_entry(uuid) to authenticated;

revoke all on public.prediction_cup_events, public.prediction_cup_qualifiers, public.prediction_cup_games, public.prediction_cup_questions, public.prediction_cup_entries, public.prediction_cup_answers, public.prediction_cup_payouts from anon, authenticated;
grant select on public.prediction_cup_events, public.prediction_cup_qualifiers, public.prediction_cup_games, public.prediction_cup_questions to anon, authenticated;
grant select on public.prediction_cup_entries(id,event_id,player_id,paid_amount_ngn,redeemed_at,submitted_at) to authenticated;
grant select on public.prediction_cup_answers to authenticated;
grant select on public.prediction_cup_payouts(id,event_id,entry_id,place,amount_ngn,status,paid_at) to authenticated;

create or replace function public.prediction_cup_admin_create_event(p_event_date date, p_lock_at timestamptz, p_starts_at timestamptz, p_qualifier_ids uuid[])
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_event uuid;
begin
  if not private.is_base25_admin() then raise exception 'Admin access required'; end if;
  if p_event_date is null or extract(dow from p_event_date) <> 6 or p_lock_at <= now() or p_lock_at >= p_starts_at or p_starts_at <= now() then raise exception 'Choose a future event date and valid lock/start times'; end if;
  if cardinality(p_qualifier_ids) <> 5 or (select count(distinct u.player_id) from unnest(p_qualifier_ids) as u(player_id)) <> 5 then raise exception 'Select five different Saturday qualifiers in rank order'; end if;
  if exists (select 1 from unnest(p_qualifier_ids) as u(player_id) left join public.players p on p.id=u.player_id where p.id is null or p.account_status not in ('active','new') or p.designation='boardman') then raise exception 'All qualifiers must be active registered players'; end if;
  insert into public.prediction_cup_events(event_date,lock_at,starts_at,status) values(p_event_date,p_lock_at,p_starts_at,'open') returning id into v_event;
  insert into public.prediction_cup_qualifiers(event_id,rank_position,player_id)
  select v_event,ord,player_id from unnest(p_qualifier_ids) with ordinality q(player_id,ord);
  insert into public.prediction_cup_games(event_id,game_key,player_one_id,player_two_id) values
    (v_event,'play_in',p_qualifier_ids[4],p_qualifier_ids[5]),
    (v_event,'semi_a',p_qualifier_ids[1],null),
    (v_event,'semi_b',p_qualifier_ids[2],p_qualifier_ids[3]),
    (v_event,'final',null,null);
  insert into public.prediction_cup_questions(event_id,question_key,game_key,prompt,answer_type,points) values
    (v_event,'play_in_winner','play_in','Who wins the Play-In?','winner',10),
    (v_event,'play_in_score','play_in','What is the exact Play-In score?','score',5),
    (v_event,'semi_a_winner','semi_a','Who wins Semi-Final A?','winner',15),
    (v_event,'semi_a_score','semi_a','What is the exact Semi-Final A score?','score',5),
    (v_event,'semi_b_winner','semi_b','Who wins Semi-Final B?','winner',15),
    (v_event,'semi_b_score','semi_b','What is the exact Semi-Final B score?','score',5),
    (v_event,'final_winner','final','Who wins the Grand Final?','winner',25),
    (v_event,'final_score','final','What is the exact Grand Final score?','score',20);
  return v_event;
end $$;

create or replace function public.prediction_cup_admin_verify_entry(p_event_id uuid,p_player_id uuid,p_payment_reference text default null)
returns text language plpgsql security definer set search_path = '' as $$
declare v_code text; v_fee integer; v_entry uuid;
begin
  if not private.is_base25_admin() then raise exception 'Admin access required'; end if;
  select entry_fee_ngn into v_fee from public.prediction_cup_events where id=p_event_id and status='open' and now()<lock_at;
  if v_fee is null then raise exception 'Open event not found'; end if;
  if not exists(select 1 from public.players where id=p_player_id and account_status in ('active','new') and designation <> 'boardman') then raise exception 'Eligible player not found'; end if;
  v_code := upper(encode(extensions.gen_random_bytes(12),'hex'));
  insert into public.prediction_cup_entries(event_id,player_id,payment_reference,paid_amount_ngn,access_code_hash,code_created_at)
  values(p_event_id,p_player_id,nullif(trim(p_payment_reference),''),v_fee,md5(v_code),now())
  on conflict(event_id,player_id) do update set payment_reference=excluded.payment_reference,paid_amount_ngn=excluded.paid_amount_ngn,access_code_hash=excluded.access_code_hash,code_created_at=now(),redeemed_at=null,user_id=null,submitted_at=null
  returning id into v_entry;
  return v_code;
end $$;

create or replace function public.prediction_cup_redeem_code(p_event_id uuid,p_code text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_player uuid; v_entry uuid;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  select l.player_id into v_player from private.player_account_links l where l.user_id=auth.uid() limit 1;
  if v_player is null then raise exception 'Your login is not linked to a BASE25 player'; end if;
  update public.prediction_cup_entries e set user_id=auth.uid(),redeemed_at=now(),access_code_hash=null
  where e.event_id=p_event_id and e.player_id=v_player and e.access_code_hash=md5(upper(trim(p_code))) and e.redeemed_at is null
  returning e.id into v_entry;
  if v_entry is null then raise exception 'Invalid, already used, or player-mismatched access code'; end if;
  return v_entry;
end $$;

create or replace function public.prediction_cup_submit_answers(p_event_id uuid,p_answers jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare v_entry public.prediction_cup_entries%rowtype; v_question public.prediction_cup_questions%rowtype; v_item jsonb; v_count integer:=0;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  select * into v_entry from public.prediction_cup_entries where event_id=p_event_id and user_id=auth.uid() for update;
  if not found then raise exception 'Redeem your paid entry code first'; end if;
  if (select status from public.prediction_cup_events where id=p_event_id) <> 'open' or now() >= (select lock_at from public.prediction_cup_events where id=p_event_id) then raise exception 'Predictions are locked'; end if;
  if jsonb_typeof(p_answers) <> 'array' or jsonb_array_length(p_answers) <> 8 or (select count(distinct x.item->>'question_key') from jsonb_array_elements(p_answers) as x(item)) <> 8 then raise exception 'Submit all eight distinct answers'; end if;
  for v_item in select value from jsonb_array_elements(p_answers) loop
    select * into v_question from public.prediction_cup_questions where event_id=p_event_id and question_key=v_item->>'question_key';
    if not found then raise exception 'Unknown or voided question'; end if;
    if v_question.voided then v_count:=v_count+1; continue; end if;
    if nullif(trim(v_item->>'answer'),'') is null then raise exception 'Every answer is required'; end if;
    if v_question.answer_type='winner' and not exists(select 1 from public.prediction_cup_qualifiers q where q.event_id=p_event_id and q.player_id::text=v_item->>'answer' and (v_question.game_key <> 'semi_a' or q.rank_position in (1,4,5)) and (v_question.game_key <> 'semi_b' or q.rank_position in (2,3)) and (v_question.game_key <> 'play_in' or q.rank_position in (4,5))) then raise exception 'Choose an eligible player for this winner prediction'; end if;
    if v_question.answer_type='score' and (v_item->>'answer') not in ('2-0','2-1') then raise exception 'Choose a valid Best-of-3 score'; end if;
    insert into public.prediction_cup_answers(entry_id,question_id,answer) values(v_entry.id,v_question.id,trim(v_item->>'answer'))
    on conflict(entry_id,question_id) do update set answer=excluded.answer,updated_at=now();
    v_count:=v_count+1;
  end loop;
  if v_count <> 8 then raise exception 'All eight questions are required'; end if;
  update public.prediction_cup_entries set submitted_at=now() where id=v_entry.id;
end $$;

create or replace function public.prediction_cup_admin_settle_game(p_event_id uuid,p_game_key text,p_match_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v_game public.prediction_cup_games%rowtype; v_match public.matches%rowtype; v_winner uuid; v_score text;
begin
  if not private.is_base25_admin() then raise exception 'Admin access required'; end if;
  if exists(select 1 from public.prediction_cup_payouts where event_id=p_event_id and status='paid') then raise exception 'A payout is already marked paid; result correction needs manual reconciliation'; end if;
  if not exists(select 1 from public.prediction_cup_events where id=p_event_id and status<>'void') then raise exception 'Event is void or not found'; end if;
  select * into v_game from public.prediction_cup_games where event_id=p_event_id and game_key=p_game_key for update;
  if not found then raise exception 'Prediction Cup game not found'; end if;
  select * into v_match from public.matches where id=p_match_id;
  if not found or v_match.winner_id is null then raise exception 'Recorded official match with winner required'; end if;
  if not ((v_match.player_one_id=v_game.player_one_id and v_match.player_two_id=v_game.player_two_id) or (v_match.player_one_id=v_game.player_two_id and v_match.player_two_id=v_game.player_one_id)) then raise exception 'Recorded match players do not match this bracket game'; end if;
  v_winner:=v_match.winner_id;
  if v_winner=v_match.player_one_id then v_score:=v_match.player_one_score::text||'-'||v_match.player_two_score::text; 
  else v_score:=v_match.player_two_score::text||'-'||v_match.player_one_score::text;  end if;
  if greatest(v_match.player_one_score,v_match.player_two_score) <> 2 or least(v_match.player_one_score,v_match.player_two_score) not in (0,1) then raise exception 'Prediction Cup matches must be recorded as Best-of-3 (2-0 or 2-1)'; end if;
  if (select status from public.prediction_cup_events where id=p_event_id)='settled'
     or (p_game_key='play_in' and exists(select 1 from public.prediction_cup_games where event_id=p_event_id and game_key='semi_a' and settled_at is not null))
     or (p_game_key in ('semi_a','semi_b') and exists(select 1 from public.prediction_cup_games where event_id=p_event_id and game_key='final' and settled_at is not null)) then
    update public.prediction_cup_events set status='open',settled_at=null where id=p_event_id;
    update public.prediction_cup_questions set correct_answer=null where event_id=p_event_id;
    delete from public.prediction_cup_payouts where event_id=p_event_id and status='pending';
    if p_game_key='play_in' then
      update public.prediction_cup_games set official_match_id=null,winner_id=null,score_text=null,settled_at=null,player_two_id=null where event_id=p_event_id and game_key='semi_a';
      update public.prediction_cup_games set official_match_id=null,winner_id=null,score_text=null,settled_at=null,player_one_id=null,player_two_id=null where event_id=p_event_id and game_key='final';
    elsif p_game_key in ('semi_a','semi_b') then
      update public.prediction_cup_games set official_match_id=null,winner_id=null,score_text=null,settled_at=null,player_one_id=null,player_two_id=null where event_id=p_event_id and game_key='final';
    end if;
  end if;
  update public.prediction_cup_games set official_match_id=p_match_id,winner_id=v_winner,score_text=v_score,settled_at=now() where id=v_game.id;
  if p_game_key='play_in' then update public.prediction_cup_games set player_two_id=v_winner where event_id=p_event_id and game_key='semi_a';
  elsif p_game_key in ('semi_a','semi_b') then
    update public.prediction_cup_games set player_one_id=case when p_game_key='semi_a' then v_winner else player_one_id end,
      player_two_id=case when p_game_key='semi_b' then v_winner else player_two_id end
    where event_id=p_event_id and game_key='final';
  end if;
  if ( (select count(*) from public.prediction_cup_games where event_id=p_event_id and settled_at is not null)=4 ) then
    update public.prediction_cup_questions q set correct_answer=g.winner_id::text from public.prediction_cup_games g where q.event_id=p_event_id and q.game_key=g.game_key and q.answer_type='winner' and g.event_id=p_event_id;
    update public.prediction_cup_questions q set correct_answer=g.score_text from public.prediction_cup_games g where q.event_id=p_event_id and q.game_key=g.game_key and q.answer_type='score' and g.event_id=p_event_id;
    update public.prediction_cup_events set status='settled',settled_at=now() where id=p_event_id;
    delete from public.prediction_cup_payouts where event_id=p_event_id and status='pending';
    with totals as (
      select e.id entry_id, coalesce(sum(q.points) filter(where a.answer=q.correct_answer and not q.voided),0)::integer score
      from public.prediction_cup_entries e
      left join public.prediction_cup_answers a on a.entry_id=e.id
      left join public.prediction_cup_questions q on q.id=a.question_id
      where e.event_id=p_event_id and e.submitted_at is not null and e.redeemed_at is not null
      group by e.id
    ), ranked as (
      select entry_id,score,rank() over(order by score desc) place,count(*) over(partition by score) tied from totals
    ), pool as (
      select coalesce(sum(paid_amount_ngn),0)::integer total from public.prediction_cup_entries where event_id=p_event_id
    )
    insert into public.prediction_cup_payouts(event_id,entry_id,place,amount_ngn)
    select p_event_id,r.entry_id,r.place,floor(pool.total * (
      (case when r.place <= 1 and r.place+r.tied-1 >= 1 then 0.50 else 0 end) +
      (case when r.place <= 2 and r.place+r.tied-1 >= 2 then 0.30 else 0 end) +
      (case when r.place <= 3 and r.place+r.tied-1 >= 3 then 0.20 else 0 end)
    ) / r.tied)::integer
    from ranked r cross join pool where r.place<=3;
  end if;
end $$;

create or replace function public.prediction_cup_admin_mark_payout_paid(p_payout_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_base25_admin() then raise exception 'Admin access required'; end if;
  update public.prediction_cup_payouts set status='paid',paid_at=now(),paid_by=auth.uid() where id=p_payout_id and status='pending';
  if not found then raise exception 'Pending payout not found'; end if;
end $$;


create or replace function public.prediction_cup_admin_void_question(p_question_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_base25_admin() then raise exception 'Admin access required'; end if;
  update public.prediction_cup_questions q set voided=true,correct_answer=null where q.id=p_question_id and exists(select 1 from public.prediction_cup_events e where e.id=q.event_id and e.status in ('open','locked'));
  if not found then raise exception 'Question not found'; end if;
end $$;

create or replace function public.prediction_cup_admin_void_event(p_event_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_base25_admin() then raise exception 'Admin access required'; end if;
  update public.prediction_cup_events set status='void' where id=p_event_id and status<>'settled';
  if not found then raise exception 'Event not found or already settled'; end if;
  update public.prediction_cup_payouts set status='void' where event_id=p_event_id and status='pending';
end $$;

create or replace function public.prediction_cup_get_leaderboard(p_event_id uuid)
returns table(player_id uuid,username text,player_number bigint,submitted boolean,points integer,place bigint)
language sql security definer set search_path = '' as $$
  with event_state as (
    select status from public.prediction_cup_events where id=p_event_id
  ), scores as (
    select e.player_id,p.username,p.player_number,e.submitted_at is not null submitted,
      coalesce(sum(q.points) filter(where a.answer=q.correct_answer and not q.voided),0)::integer score
    from public.prediction_cup_entries e
    join public.players p on p.id=e.player_id
    left join public.prediction_cup_answers a on a.entry_id=e.id
    left join public.prediction_cup_questions q on q.id=a.question_id
    where e.event_id=p_event_id and e.redeemed_at is not null
    group by e.player_id,p.username,p.player_number,e.submitted_at
  )
  select s.player_id,s.username,s.player_number,s.submitted,
    case when (select status from event_state)='settled' then s.score else null end,
    case when (select status from event_state)='settled' then rank() over(order by s.score desc) else null end
  from scores s order by s.score desc,s.player_number;
$$;

revoke all on function public.prediction_cup_admin_create_event(date,timestamptz,timestamptz,uuid[]) from public,anon;
revoke all on function public.prediction_cup_admin_verify_entry(uuid,uuid,text) from public,anon;
revoke all on function public.prediction_cup_redeem_code(uuid,text) from public,anon;
revoke all on function public.prediction_cup_submit_answers(uuid,jsonb) from public,anon;
revoke all on function public.prediction_cup_admin_settle_game(uuid,text,uuid) from public,anon;
revoke all on function public.prediction_cup_admin_mark_payout_paid(uuid) from public,anon;
revoke all on function public.prediction_cup_admin_void_question(uuid) from public,anon;
revoke all on function public.prediction_cup_admin_void_event(uuid) from public,anon;
revoke all on function public.prediction_cup_get_leaderboard(uuid) from public;
grant execute on function public.prediction_cup_admin_create_event(date,timestamptz,timestamptz,uuid[]) to authenticated;
grant execute on function public.prediction_cup_admin_verify_entry(uuid,uuid,text) to authenticated;
grant execute on function public.prediction_cup_redeem_code(uuid,text) to authenticated;
grant execute on function public.prediction_cup_submit_answers(uuid,jsonb) to authenticated;
grant execute on function public.prediction_cup_admin_settle_game(uuid,text,uuid) to authenticated;
grant execute on function public.prediction_cup_admin_mark_payout_paid(uuid) to authenticated;
grant execute on function public.prediction_cup_admin_void_question(uuid) to authenticated;
grant execute on function public.prediction_cup_admin_void_event(uuid) to authenticated;
grant execute on function public.prediction_cup_get_leaderboard(uuid) to anon, authenticated;
