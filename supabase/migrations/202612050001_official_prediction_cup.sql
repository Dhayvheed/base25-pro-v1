-- BASE25 PRO Official Prediction Cup (isolated from legacy prediction tables)
create sequence if not exists public.prediction_cup_predictor_seq;

create table if not exists public.prediction_cups (
  id uuid primary key default gen_random_uuid(),
  title text not null default 'BASE25 Saturday Prediction Cup',
  event_date date not null,
  entry_fee_ngn integer not null default 500 check (entry_fee_ngn = 500),
  first_pct integer not null default 50 check (first_pct = 50),
  second_pct integer not null default 30 check (second_pct = 30),
  third_pct integer not null default 20 check (third_pct = 20),
  status text not null default 'draft' check (status in ('draft','registration_open','locked','live','settled','closed','cancelled')),
  predictions_lock_at timestamptz not null,
  match_start_at timestamptz not null,
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  settled_at timestamptz,
  closed_at timestamptz,
  check (predictions_lock_at < match_start_at)
);

create table if not exists public.prediction_cup_predictors (
  id uuid primary key default gen_random_uuid(),
  cup_id uuid not null references public.prediction_cups(id) on delete cascade,
  prediction_id text not null unique,
  display_name text not null,
  payment_confirmed boolean not null default false,
  code_hash text not null,
  code_used_at timestamptz,
  session_hash text,
  session_expires_at timestamptz,
  status text not null default 'active' check (status in ('active','revoked','paid_out')),
  created_at timestamptz not null default now(),
  unique(cup_id, display_name, prediction_id)
);

create table if not exists public.prediction_cup_questions (
  id uuid primary key default gen_random_uuid(),
  cup_id uuid not null references public.prediction_cups(id) on delete cascade,
  question_key text not null,
  stage_key text not null check (stage_key in ('playin','semi_a','semi_b','final')),
  question_type text not null check (question_type in ('winner','score')),
  title text not null,
  points integer not null check (points between 1 and 100),
  sort_order integer not null default 0,
  options jsonb not null check (jsonb_typeof(options)='array' and jsonb_array_length(options)>=2),
  correct_option_key text,
  status text not null default 'open' check (status in ('open','settled','voided')),
  settled_at timestamptz,
  created_at timestamptz not null default now(),
  unique(cup_id,question_key)
);

create table if not exists public.prediction_cup_answers (
  id uuid primary key default gen_random_uuid(),
  question_id uuid not null references public.prediction_cup_questions(id) on delete cascade,
  predictor_id uuid not null references public.prediction_cup_predictors(id) on delete cascade,
  option_key text not null,
  points_awarded integer not null default 0,
  updated_at timestamptz not null default now(),
  unique(question_id,predictor_id)
);

create table if not exists public.prediction_cup_stage_slots (
  cup_id uuid not null references public.prediction_cups(id) on delete cascade,
  stage_key text not null check (stage_key in ('playin','semi_a','semi_b','final')),
  player_one_id uuid not null references public.players(id),
  player_two_id uuid not null references public.players(id),
  match_id uuid references public.matches(id),
  primary key(cup_id,stage_key),
  check(player_one_id<>player_two_id)
);

create table if not exists public.prediction_cup_payouts (
  id uuid primary key default gen_random_uuid(),
  cup_id uuid not null references public.prediction_cups(id) on delete cascade,
  predictor_id uuid not null references public.prediction_cup_predictors(id),
  final_rank integer not null,
  points integer not null,
  amount_ngn bigint not null default 0,
  status text not null default 'pending' check(status in ('pending','paid','void')),
  paid_at timestamptz,
  paid_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  unique(cup_id,predictor_id)
);

alter table public.prediction_cups enable row level security;
alter table public.prediction_cup_predictors enable row level security;
alter table public.prediction_cup_questions enable row level security;
alter table public.prediction_cup_answers enable row level security;
alter table public.prediction_cup_stage_slots enable row level security;
alter table public.prediction_cup_payouts enable row level security;

revoke all on public.prediction_cups, public.prediction_cup_predictors, public.prediction_cup_questions,
  public.prediction_cup_answers, public.prediction_cup_stage_slots, public.prediction_cup_payouts from anon, authenticated;

create or replace function public.admin_prediction_cup_create(
  p_event_date date, p_predictions_lock_at timestamptz, p_match_start_at timestamptz
) returns uuid language plpgsql security definer set search_path=public,private,pg_temp as $$
declare v_id uuid;
begin
  if not coalesce(private.is_base25_owner(),false) then raise exception 'Owner access required.'; end if;
  if p_event_date < current_date or p_predictions_lock_at <= now() or p_match_start_at <= p_predictions_lock_at then
    raise exception 'Check event date and lock/start times.';
  end if;
  insert into public.prediction_cups(event_date,predictions_lock_at,match_start_at,created_by)
  values(p_event_date,p_predictions_lock_at,p_match_start_at,auth.uid()) returning id into v_id;
  return v_id;
end $$;

create or replace function public.admin_prediction_cup_set_status(p_cup_id uuid,p_status text)
returns void language plpgsql security definer set search_path=public,private,pg_temp as $$
begin
  if not coalesce(private.is_base25_owner(),false) then raise exception 'Owner access required.'; end if;
  if p_status not in ('registration_open','locked','live','closed','cancelled') then raise exception 'Invalid status.'; end if;
  update public.prediction_cups set status=p_status, closed_at=case when p_status in ('closed','cancelled') then now() else null end
  where id=p_cup_id and status not in ('closed','cancelled') and (status<>'settled' or p_status='closed');
  if not found then raise exception 'Cup not found or already finalized.'; end if;
  if p_status in ('closed','cancelled') then
    update public.prediction_cup_predictors set code_hash=md5(gen_random_uuid()::text),session_hash=null,session_expires_at=now()
    where cup_id=p_cup_id and status='active';
  end if;
end $$;

create or replace function public.admin_prediction_cup_register(
  p_cup_id uuid,p_display_name text,p_payment_confirmed boolean
) returns jsonb language plpgsql security definer set search_path=public,private,pg_temp as $$
declare v_id uuid; v_pid text; v_code text;
begin
  if not coalesce(private.is_base25_owner(),false) then raise exception 'Owner access required.'; end if;
  if not p_payment_confirmed then raise exception 'Confirm the ₦500 entry payment before issuing access.'; end if;
  if length(trim(coalesce(p_display_name,''))) not between 2 and 40 then raise exception 'Enter a player name (2–40 characters).'; end if;
  if not exists(select 1 from public.prediction_cups where id=p_cup_id and status='registration_open' and now()<predictions_lock_at) then
    raise exception 'Registration is closed.';
  end if;
  v_pid:='B25-P-'||lpad(nextval('public.prediction_cup_predictor_seq')::text,6,'0');
  v_code:=upper(replace(gen_random_uuid()::text,'-',''));
  insert into public.prediction_cup_predictors(cup_id,prediction_id,display_name,payment_confirmed,code_hash)
  values(p_cup_id,v_pid,trim(p_display_name),true,md5(v_code)) returning id into v_id;
  return jsonb_build_object('predictor_id',v_id,'prediction_id',v_pid,'display_name',trim(p_display_name),'access_code',v_code);
end $$;

create or replace function public.admin_prediction_cup_add_question(
  p_cup_id uuid,p_question_key text,p_stage_key text,p_question_type text,
  p_title text,p_points integer,p_options jsonb
) returns uuid language plpgsql security definer set search_path=public,private,pg_temp as $$
declare v_id uuid;
begin
  if not coalesce(private.is_base25_owner(),false) then raise exception 'Owner access required.'; end if;
  if p_stage_key not in ('playin','semi_a','semi_b','final') or p_question_type not in ('winner','score') then raise exception 'Invalid match question type.'; end if;
  if p_points not between 1 and 100 or length(trim(coalesce(p_title,''))) not between 5 and 180 then raise exception 'Check question and points.'; end if;
  if jsonb_typeof(p_options)<>'array' or jsonb_array_length(p_options)<2 then raise exception 'Add at least two answer choices.'; end if;
  if not exists(select 1 from public.prediction_cups where id=p_cup_id and status='registration_open') then raise exception 'Cup must be open for registration.'; end if;
  insert into public.prediction_cup_questions(cup_id,question_key,stage_key,question_type,title,points,options)
  values(p_cup_id,trim(p_question_key),p_stage_key,p_question_type,trim(p_title),p_points,p_options) returning id into v_id;
  return v_id;
end $$;


create or replace function public.admin_prediction_cup_set_stage(
  p_cup_id uuid,p_stage_key text,p_player_one_id uuid,p_player_two_id uuid
) returns void language plpgsql security definer set search_path=public,private,pg_temp as $$
declare v_one text; v_two text; v_cup_status text;
begin
  if not coalesce(private.is_base25_owner(),false) then raise exception 'Owner access required.'; end if;
  if p_stage_key not in ('playin','semi_a','semi_b','final') or p_player_one_id=p_player_two_id then raise exception 'Invalid bracket slot.'; end if;
  select username into v_one from public.players where id=p_player_one_id and account_status='active';
  if not found then raise exception 'Player one is inactive or missing.'; end if;
  select username into v_two from public.players where id=p_player_two_id and account_status='active';
  if not found then raise exception 'Player two is inactive or missing.'; end if;
  select status into v_cup_status from public.prediction_cups where id=p_cup_id;
  if v_cup_status not in ('registration_open','locked','live') then raise exception 'Cup is not editable.'; end if;
  insert into public.prediction_cup_stage_slots(cup_id,stage_key,player_one_id,player_two_id)
  values(p_cup_id,p_stage_key,p_player_one_id,p_player_two_id)
  on conflict(cup_id,stage_key) do update set player_one_id=excluded.player_one_id,player_two_id=excluded.player_two_id,match_id=null;
  if p_stage_key='semi_a' then
    update public.prediction_cup_questions q
    set options=jsonb_build_array(
      jsonb_build_object('key',p_player_one_id::text,'label',v_one),
      jsonb_build_object('key',p_player_two_id::text,'label',v_two))
    where q.cup_id=p_cup_id and q.stage_key=p_stage_key and q.question_type='winner' and q.status='open';
  end if;
end $$;

create or replace function public.prediction_cup_redeem_code(p_cup_id uuid,p_access_code text)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare v_p public.prediction_cup_predictors; v_c public.prediction_cups; v_token text;
begin
  select * into v_c from public.prediction_cups where id=p_cup_id;
  if not found or v_c.status not in ('registration_open','locked','live') or now()>=v_c.closed_at then raise exception 'Prediction Cup access is closed.'; end if;
  if now()>=v_c.match_start_at + interval '1 day' then raise exception 'Saturday access has expired.'; end if;
  select * into v_p from public.prediction_cup_predictors
  where cup_id=p_cup_id and code_hash=md5(upper(trim(p_access_code))) and payment_confirmed and status='active'
  for update;
  if not found then raise exception 'Invalid access code. Ask the admin to verify your registration.'; end if;
  if v_p.code_used_at is not null then raise exception 'This access code has already been used. Use your existing session or ask admin to reset access.'; end if;
  v_token:=gen_random_uuid()::text||gen_random_uuid()::text;
  update public.prediction_cup_predictors set code_used_at=now(),session_hash=md5(v_token),session_expires_at=least(v_c.match_start_at+interval '1 day',now()+interval '24 hours') where id=v_p.id;
  return jsonb_build_object('session_token',v_token,'prediction_id',v_p.prediction_id,'display_name',v_p.display_name,'cup_id',v_c.id,'cup_title',v_c.title,'locks_at',v_c.predictions_lock_at);
end $$;

create or replace function public.prediction_cup_public_event()
returns jsonb language sql security definer set search_path=public,pg_temp as $$
  select coalesce((select jsonb_build_object('id',c.id,'title',c.title,'event_date',c.event_date,'entry_fee_ngn',c.entry_fee_ngn,
    'status',c.status,'predictions_lock_at',c.predictions_lock_at,'match_start_at',c.match_start_at,
    'paid_entries',(select count(*) from public.prediction_cup_predictors p where p.cup_id=c.id and p.payment_confirmed),
    'pool_ngn',(select count(*)*c.entry_fee_ngn from public.prediction_cup_predictors p where p.cup_id=c.id and p.payment_confirmed),
    'questions',coalesce((select jsonb_agg(jsonb_build_object('id',q.id,'question_key',q.question_key,'stage_key',q.stage_key,
      'question_type',q.question_type,'title',q.title,'points',q.points,'options',q.options,'status',q.status,'correct_option_key',case when q.status='settled' then q.correct_option_key else null end) order by q.sort_order,q.created_at)
      from public.prediction_cup_questions q where q.cup_id=c.id),'[]'::jsonb))
  from public.prediction_cups c where c.status in ('registration_open','locked','live','settled','closed') order by c.event_date desc limit 1),'{}'::jsonb)
$$;

create or replace function public.prediction_cup_submit_answers(p_cup_id uuid,p_session_token text,p_answers jsonb)
returns integer language plpgsql security definer set search_path=public,pg_temp as $$
declare v_p public.prediction_cup_predictors; v_c public.prediction_cups; v_a jsonb; v_count integer:=0;
begin
  select * into v_c from public.prediction_cups where id=p_cup_id for update;
  if not found or v_c.status<>'registration_open' or now()>=v_c.predictions_lock_at then raise exception 'Predictions are locked.'; end if;
  select * into v_p from public.prediction_cup_predictors where cup_id=p_cup_id and session_hash=md5(p_session_token)
    and status='active' and payment_confirmed and session_expires_at>now() for update;
  if not found then raise exception 'Your Prediction Cup session expired. Ask admin for access reset.'; end if;
  if jsonb_typeof(p_answers)<>'array' then raise exception 'Prediction answers must be a list.'; end if;
  for v_a in select value from jsonb_array_elements(p_answers) loop
    if not exists(select 1 from public.prediction_cup_questions q where q.id=(v_a->>'question_id')::uuid and q.cup_id=p_cup_id and q.status='open') then
      raise exception 'A prediction question is unavailable.';
    end if;
    if not exists(select 1 from public.prediction_cup_questions q,jsonb_array_elements(q.options) as opt(value)
      where q.id=(v_a->>'question_id')::uuid and opt.value->>'key'=v_a->>'option_key') then raise exception 'Choose a valid answer.'; end if;
    insert into public.prediction_cup_answers(question_id,predictor_id,option_key)
    values((v_a->>'question_id')::uuid,v_p.id,v_a->>'option_key')
    on conflict(question_id,predictor_id) do update set option_key=excluded.option_key,points_awarded=0,updated_at=now();
    v_count:=v_count+1;
  end loop;
  return v_count;
end $$;

create or replace function public.prediction_cup_live_board(p_cup_id uuid)
returns table(prediction_id text,display_name text,points integer,correct_count integer,rank bigint)
language sql security definer set search_path=public,pg_temp as $$
  with scores as (
    select p.id,p.prediction_id,p.display_name,coalesce(sum(a.points_awarded),0)::integer points,
      count(*) filter(where q.status='settled' and a.points_awarded>0)::integer correct_count
    from public.prediction_cup_predictors p left join public.prediction_cup_answers a on a.predictor_id=p.id
    left join public.prediction_cup_questions q on q.id=a.question_id
    where p.cup_id=p_cup_id and p.payment_confirmed and p.status in ('active','paid_out')
    group by p.id,p.prediction_id,p.display_name
  )
  select s.prediction_id,s.display_name,s.points,s.correct_count,
    rank() over(order by s.points desc) from scores s order by s.points desc,s.correct_count desc,s.prediction_id
$$;

create or replace function public.admin_prediction_cup_finalize(p_cup_id uuid)
returns jsonb language plpgsql security definer set search_path=public,private,pg_temp as $$
declare v_pool bigint; v_done integer; v_result jsonb;
begin
  if not coalesce(private.is_base25_owner(),false) then raise exception 'Owner access required.'; end if;
  if exists(select 1 from public.prediction_cup_questions where cup_id=p_cup_id and status='open') then raise exception 'Settle or void every question first.'; end if;
  select count(*)*500 into v_pool from public.prediction_cup_predictors where cup_id=p_cup_id and payment_confirmed and status in ('active','paid_out');
  with scored as (
    select p.id predictor_id,p.prediction_id,coalesce(sum(a.points_awarded),0)::integer points,
      rank() over(order by coalesce(sum(a.points_awarded),0) desc) rnk,
      count(*) over(partition by coalesce(sum(a.points_awarded),0)) tied
    from public.prediction_cup_predictors p left join public.prediction_cup_answers a on a.predictor_id=p.id
    where p.cup_id=p_cup_id and p.payment_confirmed and p.status='active'
    group by p.id,p.prediction_id
  ), payouts as (
    select predictor_id,points,rnk,
      case when rnk<=3 then round(v_pool * coalesce((
        select sum(case pos when 1 then 50 when 2 then 30 when 3 then 20 else 0 end)
        from generate_series(rnk::integer,(rnk+tied-1)::integer) pos where pos<=3
      ),0) / 100.0 / greatest(tied,1))::bigint else 0 end amount
    from scored
  )
  insert into public.prediction_cup_payouts(cup_id,predictor_id,final_rank,points,amount_ngn)
  select p_cup_id,predictor_id,rnk,points,amount from payouts
  on conflict(cup_id,predictor_id) do update set final_rank=excluded.final_rank,points=excluded.points,amount_ngn=excluded.amount_ngn;
  update public.prediction_cups set status='settled',settled_at=now() where id=p_cup_id and status not in ('closed','cancelled');
  select coalesce(jsonb_agg(jsonb_build_object('prediction_id',p.prediction_id,'rank',p.final_rank,'points',p.points,'amount_ngn',p.amount_ngn) order by p.final_rank),'[]'::jsonb)
  into v_result from public.prediction_cup_payouts p where p.cup_id=p_cup_id;
  return jsonb_build_object('pool_ngn',v_pool,'payouts',v_result);
end $$;



create or replace function public.prediction_cup_my_answers(p_cup_id uuid,p_session_token text)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $
declare v_p public.prediction_cup_predictors;
begin
  select * into v_p from public.prediction_cup_predictors where cup_id=p_cup_id and session_hash=md5(p_session_token)
    and status='active' and payment_confirmed and session_expires_at>now();
  if not found then raise exception 'Prediction Cup session expired.'; end if;
  return jsonb_build_object('prediction_id',v_p.prediction_id,'display_name',v_p.display_name,
    'answers',coalesce((select jsonb_agg(jsonb_build_object('question_id',a.question_id,'option_key',a.option_key,'points_awarded',a.points_awarded))
      from public.prediction_cup_answers a join public.prediction_cup_questions q on q.id=a.question_id
      where a.predictor_id=v_p.id and q.cup_id=p_cup_id),'[]'::jsonb));
end $;

create or replace function public.admin_prediction_cup_list()
returns jsonb language plpgsql security definer set search_path=public,private,pg_temp as $
begin
  if not coalesce(private.is_base25_owner(),false) then raise exception 'Owner access required.'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id',c.id,'title',c.title,'event_date',c.event_date,
    'entry_fee_ngn',c.entry_fee_ngn,'status',c.status,'predictions_lock_at',c.predictions_lock_at,'match_start_at',c.match_start_at,
    'paid_entries',(select count(*) from public.prediction_cup_predictors p where p.cup_id=c.id and p.payment_confirmed),
    'pool_ngn',(select count(*)*c.entry_fee_ngn from public.prediction_cup_predictors p where p.cup_id=c.id and p.payment_confirmed))
    order by c.event_date desc) from public.prediction_cups c),'[]'::jsonb);
end $;

create or replace function public.admin_prediction_cup_list_predictors(p_cup_id uuid)
returns jsonb language plpgsql security definer set search_path=public,private,pg_temp as $
begin
  if not coalesce(private.is_base25_owner(),false) then raise exception 'Owner access required.'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id',p.id,'prediction_id',p.prediction_id,'display_name',p.display_name,
    'payment_confirmed',p.payment_confirmed,'code_used',p.code_used_at is not null,'status',p.status) order by p.created_at)
    from public.prediction_cup_predictors p where p.cup_id=p_cup_id),'[]'::jsonb);
end $;

create or replace function public.admin_prediction_cup_list_payouts(p_cup_id uuid)
returns jsonb language plpgsql security definer set search_path=public,private,pg_temp as $
begin
  if not coalesce(private.is_base25_owner(),false) then raise exception 'Owner access required.'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id',p.id,'prediction_id',r.prediction_id,'display_name',r.display_name,
    'rank',p.final_rank,'points',p.points,'amount_ngn',p.amount_ngn,'status',p.status,'paid_at',p.paid_at)
    order by p.final_rank) from public.prediction_cup_payouts p
    join public.prediction_cup_predictors r on r.id=p.predictor_id where p.cup_id=p_cup_id),'[]'::jsonb);
end $;

create or replace function public.admin_prediction_cup_mark_paid(p_payout_id uuid)
returns void language plpgsql security definer set search_path=public,private,pg_temp as $
begin
  if not coalesce(private.is_base25_owner(),false) then raise exception 'Owner access required.'; end if;
  update public.prediction_cup_payouts set status='paid',paid_at=now(),paid_by=auth.uid()
  where id=p_payout_id and status='pending';
  if not found then raise exception 'Payout not found or already marked paid.'; end if;
end $;

grant execute on function public.prediction_cup_my_answers(uuid,text) to anon,authenticated;
grant execute on function public.admin_prediction_cup_list() to authenticated;
grant execute on function public.admin_prediction_cup_list_predictors(uuid) to authenticated;
grant execute on function public.admin_prediction_cup_list_payouts(uuid) to authenticated;
grant execute on function public.admin_prediction_cup_mark_paid(uuid) to authenticated;


create or replace function public.admin_prediction_cup_void_question(p_question_id uuid)
returns void language plpgsql security definer set search_path=public,private,pg_temp as $
begin
  if not coalesce(private.is_base25_owner(),false) then raise exception 'Owner access required.'; end if;
  update public.prediction_cup_questions set status='voided',correct_option_key=null,settled_at=now()
  where id=p_question_id and status='open';
  if not found then raise exception 'Question not found or already settled.'; end if;
  update public.prediction_cup_answers set points_awarded=0,updated_at=now() where question_id=p_question_id;
end $;
grant execute on function public.admin_prediction_cup_void_question(uuid) to authenticated;


create or replace function public.admin_prediction_cup_create_standard_questions(
  p_cup_id uuid,p_seed_ids uuid[],p_seed_labels text[]
) returns integer language plpgsql security definer set search_path=public,private,pg_temp as $
declare v_score jsonb:=jsonb_build_array(jsonb_build_object('key','2-0','label','2–0'),jsonb_build_object('key','2-1','label','2–1'));
begin
  if not coalesce(private.is_base25_owner(),false) then raise exception 'Owner access required.'; end if;
  if coalesce(array_length(p_seed_ids,1),0)<>5 or coalesce(array_length(p_seed_labels,1),0)<>5
    or (select count(distinct x) from unnest(p_seed_ids) x)<>5 then raise exception 'Choose five different qualifiers.'; end if;
  if (select count(*) from public.players where id=any(p_seed_ids) and account_status='active')<>5 then raise exception 'One or more selected players are inactive.'; end if;
  if not exists(select 1 from public.prediction_cups where id=p_cup_id and status='registration_open') then raise exception 'Registration must be open.'; end if;
  if exists(select 1 from public.prediction_cup_questions where cup_id=p_cup_id) then raise exception 'Questions already exist for this event.'; end if;
  insert into public.prediction_cup_questions(cup_id,question_key,stage_key,question_type,title,points,sort_order,options)
  values
    (p_cup_id,'playin_winner','playin','winner','Who will win the Play-In: '||trim(p_seed_labels[4])||' or '||trim(p_seed_labels[5])||'?',10,1,
      jsonb_build_array(jsonb_build_object('key',p_seed_ids[4]::text,'label',trim(p_seed_labels[4])),jsonb_build_object('key',p_seed_ids[5]::text,'label',trim(p_seed_labels[5])))),
    (p_cup_id,'playin_score','playin','score','What will the Play-In score be?',5,2,v_score),
    (p_cup_id,'semi_a_winner','semi_a','winner','Who will win Semi-Final A: '||trim(p_seed_labels[1])||' or the Play-In winner?',15,3,
      jsonb_build_array(jsonb_build_object('key',p_seed_ids[1]::text,'label',trim(p_seed_labels[1])),jsonb_build_object('key',p_seed_ids[4]::text,'label',trim(p_seed_labels[4])),jsonb_build_object('key',p_seed_ids[5]::text,'label',trim(p_seed_labels[5])))),
    (p_cup_id,'semi_a_score','semi_a','score','What will the Semi-Final A score be?',5,4,v_score),
    (p_cup_id,'semi_b_winner','semi_b','winner','Who will win Semi-Final B: '||trim(p_seed_labels[2])||' or '||trim(p_seed_labels[3])||'?',15,5,
      jsonb_build_array(jsonb_build_object('key',p_seed_ids[2]::text,'label',trim(p_seed_labels[2])),jsonb_build_object('key',p_seed_ids[3]::text,'label',trim(p_seed_labels[3])))),
    (p_cup_id,'semi_b_score','semi_b','score','What will the Semi-Final B score be?',5,6,v_score),
    (p_cup_id,'final_winner','final','winner','Who will become Saturday’s King’s Pot champion?',25,7,
      jsonb_build_array(jsonb_build_object('key',p_seed_ids[1]::text,'label',trim(p_seed_labels[1])),jsonb_build_object('key',p_seed_ids[2]::text,'label',trim(p_seed_labels[2])),jsonb_build_object('key',p_seed_ids[3]::text,'label',trim(p_seed_labels[3])),jsonb_build_object('key',p_seed_ids[4]::text,'label',trim(p_seed_labels[4])),jsonb_build_object('key',p_seed_ids[5]::text,'label',trim(p_seed_labels[5])))),
    (p_cup_id,'final_score','final','score','What will the Grand Final score be?',20,8,v_score);
  insert into public.prediction_cup_stage_slots(cup_id,stage_key,player_one_id,player_two_id)
  values(p_cup_id,'playin',p_seed_ids[4],p_seed_ids[5]),(p_cup_id,'semi_b',p_seed_ids[2],p_seed_ids[3]);
  return 8;
end $;
grant execute on function public.admin_prediction_cup_create_standard_questions(uuid,uuid[],text[]) to authenticated;

create or replace function public.prediction_cup_on_match_recorded()
returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
declare v_slot public.prediction_cup_stage_slots; v_outcome text; v_q public.prediction_cup_questions;
begin
  if tg_op='DELETE' then
    if exists(select 1 from public.prediction_cup_stage_slots s join public.prediction_cups c on c.id=s.cup_id
      where s.match_id=old.id and c.status in ('settled','closed')) then
      raise exception 'Prediction Cup is finalized. Official match results cannot be changed after payout calculation.';
    end if;
  else
    if exists(select 1 from public.prediction_cup_stage_slots s join public.prediction_cups c on c.id=s.cup_id
      where s.match_id=new.id and c.status in ('settled','closed')) then
      raise exception 'Prediction Cup is finalized. Official match results cannot be changed after payout calculation.';
    end if;
  end if;
  if tg_op='DELETE' then
    select s.* into v_slot from public.prediction_cup_stage_slots s where s.match_id=old.id limit 1 for update;
    if found then
      update public.prediction_cup_questions set status='open',correct_option_key=null,settled_at=null
      where cup_id=v_slot.cup_id and stage_key=v_slot.stage_key;
      update public.prediction_cup_answers set points_awarded=0,updated_at=now()
      where question_id in(select id from public.prediction_cup_questions where cup_id=v_slot.cup_id and stage_key=v_slot.stage_key);
      update public.prediction_cup_stage_slots set match_id=null where cup_id=v_slot.cup_id and stage_key=v_slot.stage_key;
    end if;
    return old;
  end if;

  if tg_op='UPDATE' then
    select s.* into v_slot from public.prediction_cup_stage_slots s
    join public.prediction_cups c on c.id=s.cup_id
    where s.match_id=new.id and c.status in ('locked','live','settled') limit 1 for update of s;
  else
    select s.* into v_slot from public.prediction_cup_stage_slots s
    join public.prediction_cups c on c.id=s.cup_id
    where c.status in ('locked','live') and s.match_id is null and new.played_at>=c.match_start_at
      and ((s.player_one_id=new.player_one_id and s.player_two_id=new.player_two_id)
        or (s.player_one_id=new.player_two_id and s.player_two_id=new.player_one_id))
    order by c.event_date desc limit 1 for update of s;
  end if;
  if not found then return new; end if;

  update public.prediction_cup_stage_slots set match_id=new.id where cup_id=v_slot.cup_id and stage_key=v_slot.stage_key;
  update public.prediction_cups set status='live' where id=v_slot.cup_id and status='locked';
  for v_q in select * from public.prediction_cup_questions
    where cup_id=v_slot.cup_id and stage_key=v_slot.stage_key and status in ('open','settled') for update loop
    if v_q.question_type='winner' then
      v_outcome:=new.winner_id::text;
    else
      v_outcome:=(case when new.winner_id=new.player_one_id then new.player_one_score else new.player_two_score end)::text||'-'||
        (case when new.winner_id=new.player_one_id then new.player_two_score else new.player_one_score end)::text;
    end if;
    if exists(select 1 from jsonb_array_elements(v_q.options) as opt(value) where opt.value->>'key'=v_outcome) then
      update public.prediction_cup_questions set correct_option_key=v_outcome,status='settled',settled_at=now() where id=v_q.id;
      update public.prediction_cup_answers set points_awarded=case when option_key=v_outcome then v_q.points else 0 end,updated_at=now()
      where question_id=v_q.id;
    else
      update public.prediction_cup_questions set status='voided',correct_option_key=null,settled_at=now() where id=v_q.id;
      update public.prediction_cup_answers set points_awarded=0,updated_at=now() where question_id=v_q.id;
    end if;
  end loop;
  return new;
end $$;

drop trigger if exists prediction_cup_match_scoring on public.matches;
drop trigger if exists prediction_cup_match_scoring_delete on public.matches;
create trigger prediction_cup_match_scoring after insert or update on public.matches
for each row execute function public.prediction_cup_on_match_recorded();
create trigger prediction_cup_match_scoring_delete after delete on public.matches
for each row execute function public.prediction_cup_on_match_recorded();

grant execute on function public.prediction_cup_redeem_code(uuid,text) to anon,authenticated;
grant execute on function public.prediction_cup_public_event() to anon,authenticated;
grant execute on function public.prediction_cup_submit_answers(uuid,text,jsonb) to anon,authenticated;
grant execute on function public.prediction_cup_live_board(uuid) to anon,authenticated;
grant execute on function public.admin_prediction_cup_create(date,timestamptz,timestamptz) to authenticated;
grant execute on function public.admin_prediction_cup_set_status(uuid,text) to authenticated;
grant execute on function public.admin_prediction_cup_register(uuid,text,boolean) to authenticated;
grant execute on function public.admin_prediction_cup_add_question(uuid,text,text,text,text,integer,jsonb) to authenticated;
grant execute on function public.admin_prediction_cup_set_stage(uuid,text,uuid,uuid) to authenticated;
grant execute on function public.admin_prediction_cup_finalize(uuid) to authenticated;
