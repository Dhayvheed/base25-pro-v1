# BASE25 PRO — Changelog and Work Status

**Last verified:** 30 November 2026  
**Documentation branch:** `docs/official-project-documentation`

This is a factual record of meaningful project changes and current status. It distinguishes live production functionality from preview work and approved plans.

## 1. Current production baseline

- Canonical URL: https://base25-pro-v1.vercel.app/
- Vercel project: `base25-pro-v1`
- Production deployment: `dpl_5d8GBEneJuCbzcesCxX4Gs9dhLc2`
- State: `READY`
- Target: `production`
- Branch: `feature/player-challenges-v1`
- Commit: `fdd7653099d2a8da1295f66bf3870ead930e4df9`
- Commit message: `Correct challenge page auth refresh state handling`
- Verified alias: `base25-pro-v1.vercel.app`

The default branch `main` was at `2a77590e8de7ea0bb0ad9dd06300bf0235e874da` at verification and is behind production. It is not the live baseline.

The latest overall deployment was not production:
- Deployment: `dpl_BNfAntEBHPpkV97YWV7MzgaRvvPQ`
- Branch: `ui/kombat-pick-fighters`
- Commit: `9b631d00c7e4dde8dd99197fa52bfa3aae4b23a6`
- State: `ERROR`
- Build error code: `missing_name`
- Build message: `npm run build exited with 1`

The latest production deployment remains the READY deployment listed above.

## 2. Documentation history

- The three governance files were found on `project-governance-baseline`, commit `6c9d095daefb6d4ce070bc7dbb763b1caf82fd3e`.
- Those documents recorded a 27 November production baseline and were not present on the verified production tree or default `main`.
- This documentation set is being re-established from the 30 November production commit, current Supabase schema, current migration history, and approved product decisions.
- No application code or database objects were changed as part of this documentation work.

## 3. Verified production feature inventory

| Area | Status at verification | Evidence / notes |
|---|---|---|
| Billiards player profiles | Production | `app/players/[id]/page.tsx`, `public.players` |
| Billiards matches and racks | Production | `public.matches`, `public.match_racks`; 336 matches and 384 racks |
| All-time Billiards rating | Production | `public.recalculate_player_elo()` and match triggers |
| Weekly leaderboard | Production | Weekly leaderboard RPCs and homepage/competition pages |
| Weekly archive snapshots | Production | Archive tables; 3 archives at verification |
| Weekly champion records | Production | `public.weekly_champions`; 3 records at verification |
| King's Pot | Production, ledger caveat | Current ₦100 per-match ledger plus legacy ₦200 ledger; both included in totals |
| Predictions | Production | Questions, entries, points, templates, audit log, scheduled functions |
| Player accounts | Production | Supabase Auth and private player-account links |
| Staff/admin access | Production | Private staff records and guarded RPCs |
| Player Challenges | Production | Challenge table, RPCs, RLS, page; 2 challenge rows at verification |
| Notifications | Production | Notification table, trigger, RLS, page; 3 notification rows at verification |
| Direct challenge action from profile | Preview only | Commit `2598faf5f7400e4c942dbabe664d6b803230d417`; not in verified production commit |
| FIFA schema | Database foundation present | `fc_*` tables exist; zero FC matches at verification |
| Mortal Kombat data model | Not in production database | No Kombat match/fighter/rating tables found |
| Dedicated Kombat production routes | Not verified / absent at production commit | Production source tree has no dedicated Kombat route tree |
| King's Reign streaks/title defences | Pending confirmation | Weekly champions exist; reign counters/defence logic not verified |

## 4. Verified rating and weekly competition behavior

### All-time Billiards rating

The live database function initializes player ratings at 1000 and replays matches chronologically. Its K-factor is 40 until both players have at least 10 prior matches, then 24. It adds a rack-margin bonus to the winner of each non-black-ball-finish rack, capped at 7 balls remaining per rack. Match insert/update/delete triggers call the rating recalculation function.

The README's fixed K=32 description is stale.

### Weekly snapshot

The live snapshot function:
- requires a Saturday week start;
- calculates weekly ratings separately from all-time ratings;
- replays that week's matches from 1000 starting ratings;
- uses K=40/24 and rack-margin bonuses;
- inserts one archive per week and returns the existing archive on duplicate week start rather than overwriting it.

The weekly freeze cron runs Friday at 23:00 UTC (Saturday 00:00 in Nigeria) and snapshots the previous competition week before settling supported weekly prediction questions.

### Boardman

The source helper derives +10 bonuses for the first three qualifying wins per player/week against a match opponent where exactly one participant is Boardman. It does not change the Elo function.

Approved rule says Boardman starts the week at 1500. The snapshot function currently initializes its replay ratings at 1000 for every player and does not read the weekly rating override table. This needs explicit reconciliation before changing snapshot behavior.

## 5. King's Pot and financial ledger status

Live database objects:
- `kings_pot_contributions`: legacy table, enforced ₦200 per row.
- `kings_pot_match_contributions`: current per-match table, enforced ₦100 per row and unique per match.

The match-rack trigger writes the current ₦100 contribution once per qualifying match. The current contribution function excludes `house_ghost` versus `boardman`. Current pot RPCs sum both contribution tables.

At verification, the legacy table had 20 rows and the current per-match table had 204 rows. These are historical database counts, not a reconciliation or an endorsement of the legacy rule. Do not consolidate or delete ledger rows without approval.

## 6. Player Challenges and notifications

Applied Supabase migration history includes:
- `20261129123429` — `player_challenges_v1`
- `20261130021557` — `notifications_center_v1`

The live challenge table had 2 rows. The live notifications table had 3 rows.

Challenge rules implemented in the database:
- statuses: pending, accepted, declined, expired, cancelled, completed;
- 48-hour default expiry;
- one active pending/accepted challenge per unordered player pair;
- linked player account required to create/respond;
- Boardman excluded as an opponent;
- completion links an already-recorded official Billiards match with the same two players;
- no second match record is created by challenge completion.

Production profile UI links to the challenges page with the opponent preselected. The direct send-from-profile control is on preview commit `2598faf5f7400e4c942dbabe664d6b803230d417`, whose preview deployment `dpl_FQpnSjvemV5t4m9zqhi7uaLLHdvN` reached READY. That preview is not the verified production deployment.

## 7. FIFA and Mortal Kombat status

### FIFA

Live schema tables exist for clubs, matches, ratings, and rating history. The allowed game versions are FC26 and FC27. The four FC data tables had zero rows at verification. No match/rating claims should be made until real records are recorded and tested.

### Mortal Kombat / MK11

The live database had no Kombat match, fighter, player-rating, or rating-history tables. The verified production source tree had no dedicated Kombat routes. Multiple Kombat UI/feature branches exist, including:
- `feature/kombat-arena-phase1-preserved`
- `feature/kombat-phase-1-design-preserved`
- `feature/kombat-phase-1`
- `feature/mk11-arena-foundation`
- `feature/mk11-character-ratings`
- `ui/kombat-pick-fighters`
- other `ui/kombat-*` branches

These branch names do not prove production readiness. The latest deployment on `ui/kombat-pick-fighters` failed its build with `missing_name`. An earlier deployment on that branch (commit `96973385af42cc4984ef6379aba6f3fae6f459d7`) reached READY, but it was a preview and does not prove a complete or production-connected feature.

Approved direction remains: build Kombat as an isolated competition engine inside BASE25 PRO. Do not reuse Billiards or FIFA match/rating tables.

## 8. Supabase migration tracking

At verification, Supabase reported 88 applied migration records. The production Git tree tracked only two SQL migration files:
- `supabase/migrations/202611290001_player_challenges_v1.sql`
- `supabase/migrations/202611300001_notifications_center.sql`

The latest database migration versions are `20261129123429` and `20261130021557`, which do not match the filenames of those checked-in files. The historical SQL set is incomplete in Git. Reconstructing or resetting a database from the current repository migration folder is not verified as safe.

## 9. Applied migration timeline — major milestones

The database migration history shows these major stages:
- 11 November: initial Billiards schema, Elo fixes, player privacy, admin/staff security.
- 13–14 November: weekly leaderboard, Hall of Fame, weekly archives, player account linking, predictions core, prediction access controls, Saturday-to-Friday competition week.
- 15–16 November: King's Pot ledgers, contribution/payout controls, first qualifying rack contribution logic.
- 18 November: prediction points, ladders, five default question seeds, weekly generation/settlement and admin controls.
- 18–22 November: match wagers, player designations, ₦100 per-eligible-match pot logic, house-player exclusions, Boardman weekly rating work, historical pot preservation and access controls.
- 24 November: FIFA/FC schema and rating foundation.
- 27 November: homepage financial totals, weekly Second Chance, staff grant permissions, reset boundary fixes, isolated weekly rating override.
- 29 November: Player Challenges v1.
- 30 November: Notifications Center v1.

This is a milestone summary of the applied migration names, not a substitute for the missing full SQL migration history.

## 10. Current issues and pending confirmations

1. **Migration reproducibility:** 88 applied migrations vs. two tracked SQL files.
2. **King's Pot reconciliation:** legacy ₦200 and current ₦100 ledgers are both included in current pot totals.
3. **Boardman archive rating:** approved 1500 starting rating versus snapshot replay initialized at 1000.
4. **Kombat foundation:** no production Kombat schema or dedicated production routes.
5. **FIFA data:** schema exists, no match data.
6. **King's Reign:** consecutive reign and title-defence tracking not verified.
7. **README:** contradicts current player account/challenge functionality and live Elo formula.
8. **Player Challenges profile CTA:** direct action remains preview-only at the verified production commit.
9. **Challenge expiry:** database expiry is applied when the recipient responds or a new challenge for the same pair is created; a general scheduled expiry process was not found during this inspection. Confirm whether a scheduled global expiry is required.

## 11. Documentation work record

### 30 November 2026 — Official documentation baseline established

- Created/updated: `BASE25_SOURCE_OF_TRUTH.md`, `BASE25_DEVELOPMENT_RULES.md`, `BASE25_CHANGELOG.md`.
- Documentation branch: `docs/official-project-documentation`.
- Branch base: verified production commit `fdd7653099d2a8da1295f66bf3870ead930e4df9`.
- Scope: documentation only.
- Application code changed: No.
- Supabase schema/data changed: No.
- Production deployment initiated: No.
- Build/test status: Not run; no application code was changed.
