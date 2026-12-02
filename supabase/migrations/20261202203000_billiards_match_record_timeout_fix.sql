-- Billiards match recording timeout fix
-- Keep Elo replay out of the INSERT statement trigger because
-- record_match_with_racks() performs the replay after match_racks are inserted.
-- Keep Elo-only row updates from refreshing challenges/achievements for every
-- historical match during a full Elo replay. The mission activity trigger
-- already refreshes challenge progress on INSERT; this trigger handles DELETE
-- and meaningful match edits without duplicating the INSERT refresh.

begin;

drop trigger if exists matches_recalculate_elo on public.matches;
create trigger matches_recalculate_elo
after delete or update of played_at, player_one_id, player_two_id, winner_id
on public.matches
for each statement
execute function public.handle_match_elo();

drop trigger if exists refresh_player_challenges_after_match on public.matches;
create trigger refresh_player_challenges_after_match
after delete or update of played_at, player_one_id, player_two_id, winner_id
on public.matches
for each row
execute function private.refresh_all_player_challenge_progress();

drop trigger if exists sync_player_achievements_after_match on public.matches;
create trigger sync_player_achievements_after_match
after insert or delete or update of played_at, player_one_id, player_two_id, winner_id
on public.matches
for each row
execute function private.sync_player_achievements_from_match();

commit;
