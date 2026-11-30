-- Match, game, rating and rating-history mutations are owner/manager only.
-- Attendant read access and roster policy remain unchanged.
drop policy if exists "Staff can insert Kombat matches" on public.kombat_matches;
create policy "Managers can insert Kombat matches"
on public.kombat_matches for insert to authenticated
with check (
  (select private.is_kombat_match_manager())
  and recorded_by = (select auth.uid())
);

drop policy if exists "Staff can update Kombat matches" on public.kombat_matches;
create policy "Managers can update Kombat matches"
on public.kombat_matches for update to authenticated
using ((select private.is_kombat_match_manager()))
with check ((select private.is_kombat_match_manager()));

drop policy if exists "Staff can insert Kombat games" on public.kombat_match_games;
create policy "Managers can insert Kombat games"
on public.kombat_match_games for insert to authenticated
with check ((select private.is_kombat_match_manager()));

drop policy if exists "Staff can manage Kombat ratings" on public.kombat_ratings;
create policy "Managers can manage Kombat ratings"
on public.kombat_ratings for all to authenticated
using ((select private.is_kombat_match_manager()))
with check ((select private.is_kombat_match_manager()));

drop policy if exists "Staff can insert Kombat rating history" on public.kombat_rating_history;
create policy "Managers can insert Kombat rating history"
on public.kombat_rating_history for insert to authenticated
with check ((select private.is_kombat_match_manager()));
