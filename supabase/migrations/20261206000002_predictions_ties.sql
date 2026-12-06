-- Allow staff to mark multiple winners for tied outcomes.
create or replace function public.predictions_score_question()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_correct text[];
begin
  if new.correct_option is distinct from old.correct_option and new.correct_option is not null then
    v_correct := string_to_array(new.correct_option, '|');
    update public.prediction_picks
      set points_awarded = case when selected_option = any(v_correct) then points_locked else 0 end,
          updated_at = now()
      where question_id = new.id;
    new.status := 'settled';
  end if;
  return new;
end;
$$;
