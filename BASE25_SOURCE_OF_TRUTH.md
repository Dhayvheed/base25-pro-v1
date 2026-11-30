# BASE25 PRO — Official Source of Truth

**Status:** Active project reference  
**Last verified:** 30 November 2026  
**Documentation branch:** `docs/official-project-documentation`  
**Documentation base commit:** `fdd7653099d2a8da1295f66bf3870ead930e4df9`

This document records verified product, code, database, and deployment facts alongside approved product decisions. It does not turn planned work into implemented functionality.

## 1. Evidence and precedence

Use these sources in this order when establishing the current state:

1. **Live production deployment** identified by the canonical Vercel domain alias and its exact commit.
2. **Live Supabase schema, functions, triggers, policies, and migration history.**
3. **Source code at the verified production commit.**
4. **Explicit product decisions approved by Sensei** where implementation is incomplete or not yet connected.
5. Feature branches, previews, historical documents, chat summaries, and the README are supporting context only.

If two sources conflict, record the conflict and stop before making a consequential change. Never silently resolve a conflict by guessing.

## 2. Canonical project identifiers

| System | Verified identifier |
|---|---|
| Product | BASE25 PRO |
| Canonical production URL | https://base25-pro-v1.vercel.app/ |
| GitHub repository | `Dhayvheed/base25-pro-v1` |
| GitHub default branch | `main` |
| Supabase project name | `base25-pro-v1` |
| Supabase project ref | `alqfeigvhrcufgcqcucx` |
| Supabase region | `eu-central-1` |
| Supabase database | PostgreSQL 17.11 |
| Vercel project | `base25-pro-v1` |
| Vercel project ID | `prj_PB0m7sWeglSDfxAgZOrSgs6yMJ6m` |
| Vercel team ID | `team_FOzvihqdTLUhC0A5UHRAnR1n` |

### Verified production deployment

- Deployment: `dpl_5d8GBEneJuCbzcesCxX4Gs9dhLc2`
- State: `READY`
- Target: `production`
- Branch: `feature/player-challenges-v1`
- Commit: `fdd7653099d2a8da1295f66bf3870ead930e4df9`
- Commit message: `Correct challenge page auth refresh state handling`
- The deployment's alias list includes `base25-pro-v1.vercel.app`.

**Important:** Production is not currently running the default `main` branch. At verification, `main` pointed to `2a77590e8de7ea0bb0ad9dd06300bf0235e874da`, which is behind the production commit. Never use `main` as the assumed production baseline.

Vercel's latest overall deployment at verification was a failed, non-production preview on `ui/kombat-pick-fighters` (deployment `dpl_BNfAntEBHPpkV97YWV7MzgaRvvPQ`, commit `9b631d00c7e4dde8dd99197fa52bfa3aae4b23a6`, build error `missing_name`). This does **not** change the verified production deployment above.

## 3. Product mission and architecture

BASE25 PRO is the competition platform for BASE25. Its purpose is to make player performance, rankings, official match records, titles, and competitive activity visible and accountable.

Verified application stack:
- Next.js 15.5.29
- React 19.1.0
- TypeScript 5.9.2
- Supabase JavaScript client 2.57.4
- Supabase Postgres, Auth, and Row Level Security
- Vercel deployment using Node.js 26.x

The current application uses public pages for competition information and Supabase Auth/RPC/RLS for player and staff workflows. Staff-only operations are guarded in database functions and policies. The `private` schema contains account links, private player information, and staff access records.

### Game separation — non-negotiable approved product rule

Billiards, FIFA/EA SPORTS FC, and Mortal Kombat must remain distinct competition modes.

- Do not mix match records, ratings/Elo, leaderboards, match histories, pots, fighter statistics, or game-specific scoring between games.
- Shared identity, navigation, notifications, challenge infrastructure, achievements, or other common platform services may be reused only where their design does not merge game-specific records or rules.
- A player identity may be shared across the platform; each game's competition records and rating model remain separate.
- Never create placeholder or fabricated match, fighter, player, rivalry, or statistics data to make a screen look populated.

## 4. Verified implementation by game

### 4.1 Billiards

The production database uses:
- `public.players`
- `public.matches`
- `public.match_racks`
- `public.player_leaderboard` and `public.player_public_leaderboard` views
- Weekly archive, champion, and pot tables described below.

The verified production code includes player profiles, public rankings, match history, match recording/admin functions, weekly competition pages, Hall of Fame, predictions, player accounts, Player Challenges, and notifications.

### 4.2 FIFA / EA SPORTS FC

The live database has separate tables:
- `public.fc_clubs`
- `public.fc_matches`
- `public.fc_player_ratings`
- `public.fc_rating_history`

The schema restricts `game_version` to `FC26` or `FC27`. At verification, these tables existed but `fc_matches`, `fc_clubs`, `fc_player_ratings`, and `fc_rating_history` had no records. FIFA match functionality and rating behavior must be tested against real records before being described as operational.

### 4.3 Mortal Kombat / MK11

Approved direction: Mortal Kombat is a separate competition engine inside BASE25 PRO, not a separate application and not an extension of Billiards or FIFA data.

**Verified production state:** no `kombat_matches`, `kombat_fighters`, `kombat_player_ratings`, or `kombat_rating_history` tables exist in the live database. The production source tree at the verified commit has no dedicated Kombat route tree. The production homepage offers a Mortal Kombat selection state, but that is not evidence of a connected Kombat competition engine.

Kombat UI work exists on feature branches and preview deployments. It is not verified as production functionality or connected to a production Kombat data model. The planned fighter roster, match recording, rankings, character statistics, rivalries, Hall of Fame, and Kombat Pot remain pending until the real isolated schema and workflows are implemented and tested.

## 5. Billiards rating and weekly competition rules

### All-time rating

The live `public.recalculate_player_elo()` function is the implementation authority.

Verified behavior:
- Players are initialized at 1000 when ratings are recalculated.
- Matches are replayed chronologically by `played_at`, `created_at`, then `id`.
- The K-factor is 40 unless both players have at least 10 prior matches; then it is 24.
- Expected score uses the standard Elo 400-point divisor.
- Rack-margin bonus points are added to the winner of each rack when the rack did not finish on the black ball. The bonus for that rack is the loser's balls remaining, capped at 7.
- Match insert, update, and delete triggers recalculate ratings.

The README's statement that the product uses a fixed K=32 is outdated and conflicts with the live database function. Do not use K=32 as the current formula.

### Weekly leaderboard and archive

Verified database behavior:
- Competition week starts on Saturday in `Africa/Lagos` time.
- `private.snapshot_weekly_leaderboard(date, uuid)` requires a Saturday week-start date.
- The weekly snapshot replays matches within the week, independently starting each player's weekly rating at 1000, using K=40/24 and rack-margin bonuses.
- A unique archive per `week_start` is enforced. If a snapshot already exists, the function returns the existing archive instead of replacing it. The function explicitly treats existing snapshots as immutable.
- The scheduled `base25-weekly-freeze` job runs at 23:00 UTC on Friday, which is 00:00 Saturday in Nigeria.
- The scheduled close function snapshots the previous week and then settles eligible weekly predictions.

Approved competition presentation rule: the Saturday Top 5 is based on real-player qualification; Boardman and house ghosts may appear in the standings but do not qualify as real players for the Top 5. The current homepage code excludes Boardman and house ghosts from its real-player qualification count.

### Boardman rules

Approved product decisions:
- Boardman is a house player.
- Boardman has a weekly starting rating of 1500.
- A player defeating Boardman can earn a +10 bonus on each of their first three qualifying wins in a Lagos Saturday-to-Saturday week.
- The bonus is separate from the underlying Elo calculation.

Verified implementation detail:
- `lib/boardman-bonus.ts` derives bonuses from ordered match history. It awards +10 for a player's first three wins in a week against a match opponent where exactly one participant is designated Boardman. It does not modify the Elo calculation.
- The live database contains `public.weekly_rating_overrides`.
- **Pending validation:** the live weekly archive snapshot function initializes replay ratings at 1000 for all players and does not read `weekly_rating_overrides`. Confirm how the approved 1500 Boardman starting rating is expected to affect immutable snapshots before changing this logic.

## 6. King's Pot, champions, and weekly history

Verified live objects include:
- `public.kings_pot_contributions` — legacy contribution table with an enforced amount of ₦200 per row.
- `public.kings_pot_match_contributions` — current per-match contribution table with an enforced amount of ₦100 and a unique `match_id`.
- `public.weekly_champions`
- `public.weekly_leaderboard_archives`
- `public.weekly_leaderboard_archive_entries`

The current match-rack trigger creates a ₦100 contribution for a qualifying match, once per match. The current contribution function excludes the specific `house_ghost` versus `boardman` pairing. Other Boardman pairings are not excluded by that function.

**Important ledger inconsistency:** the live pot-reading functions add amounts from both the legacy ₦200 table and the current ₦100-per-match table. Both tables contain historical rows. Do not delete, rewrite, or consolidate either ledger without a separate reconciliation plan and explicit approval. The exact business intent and historical treatment of legacy rows remain pending confirmation.

Weekly champion records are unique by `week_start`. The owner-only champion-recording function checks that the competition week has closed, calculates the pot from both ledgers, and invokes the immutable weekly snapshot function. The live database had 3 champion records and 3 weekly archive records at verification.

Approved future direction: King's Reign should track the reigning champion, consecutive wins, title defences, and permanent champion history. The existence of weekly champion and archive tables does not prove that consecutive reign or title-defence tracking is implemented. Those metrics remain pending verification/implementation.

## 7. Player accounts, challenges, and notifications

### Player accounts and staff

The live database contains private player-account links and staff-account records. The production application includes player login, account/profile pages, and staff/admin access. The public README still describes the earlier account-less V1 and is stale.

### Player Challenges

Verified live schema and production UI:
- `public.player_challenges` stores challenge records.
- Status values: `pending`, `accepted`, `declined`, `expired`, `cancelled`, `completed`.
- Default expiry is 48 hours.
- A partial unique index allows only one pending/accepted challenge per unordered player pair.
- A challenge must be between different players; the RPC excludes Boardman and requires the opponent account status to be active or new.
- A linked player account is required to create or respond.
- Challenge completion links an already-recorded official row in `public.matches`; the challenge does not create a second match.
- The official match must contain the same two players.
- The database enforces a unique official match link.
- Challenge records are readable by participants and BASE25 admins under RLS.

The production profile page currently links to `/challenges?opponent=<player-id>`. A direct send-from-profile button exists on preview commit `2598faf5f7400e4c942dbabe664d6b803230d417`, not in the verified production commit. Do not claim that direct-send UI is live in production.

### Notifications

The live `public.notifications` table stores in-app notifications. A database trigger creates notifications for challenge received, accepted, declined, expired, cancelled, and completed events. RLS limits player reads and read-state updates to the linked recipient. The production app includes a notifications page and a homepage unread-notification indicator.

## 8. Other verified features

- Predictions: live prediction questions, options, entries, points ledger, profiles, templates, audit log, and scheduled generation/settlement functions exist.
- Weekly Second Chance: live `public.weekly_second_chances` table and admin/staff RPCs exist. Approved product rule: ₦1,000, one use per player per competition week, activated by the BASE25 admin/staff rather than by a player self-service payment flow. Detailed UI behavior should be checked before modification.
- Match wagers: live `public.match_wagers` table and related functions exist. Do not mix wager accounting with King's Pot accounting.
- Staff roles in the private schema include `owner`, `manager`, and `attendant`.

## 9. Database state at verification

Read-only inventory on 30 November 2026 reported:
- Players: 45
- Billiards matches: 336
- Billiards racks: 384
- Player challenges: 2
- Notifications: 3
- Weekly champions: 3
- Weekly leaderboard archives: 3
- FIFA matches: 0
- Kombat tables checked: absent

These are point-in-time counts, not permanent product facts.

Supabase migration history contained **88 applied migration records** at verification. The production Git tree contains only two checked-in SQL migration files:
- `supabase/migrations/202611290001_player_challenges_v1.sql`
- `supabase/migrations/202611300001_notifications_center.sql`

The database migration history uses different version identifiers for these latest changes (`20261129123429` and `20261130021557`). The full historical SQL migration set is not present in the verified production Git tree. This is a serious migration-reproducibility gap. Do not assume a fresh database can be reconstructed from the currently tracked migration folder.

## 10. Known documentation and implementation gaps

1. The three governance documents existed on `project-governance-baseline` (commit `6c9d095daefb6d4ce070bc7dbb763b1caf82fd3e`) but were absent from the verified production tree and default `main`.
2. The existing README incorrectly says there are no player accounts or challenges and says fixed K=32.
3. The full 88-migration history is not represented by checked-in SQL files.
4. Legacy and current King's Pot ledgers are both included in current pot totals.
5. Boardman's approved weekly 1500 starting rating needs verification against the archive snapshot implementation.
6. FIFA tables exist but contain no match data at verification.
7. Kombat has no live production tables or dedicated production route tree at verification.
8. King's Reign streak/defence statistics are not verified as implemented.
9. Player Challenges direct profile send UI is preview-only at the verified production baseline.

## 11. Change-control rule

Before any implementation task:
- Read this document, `BASE25_DEVELOPMENT_RULES.md`, and `BASE25_CHANGELOG.md`.
- Verify the current production alias and commit in Vercel again.
- Inspect the relevant production code and live database objects.
- Treat approved but unimplemented decisions as requirements, not as proof of implementation.
- Update these documents when verified facts or approved decisions materially change.
