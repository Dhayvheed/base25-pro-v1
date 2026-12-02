# BASE25 PRO — Source of Truth

**Verified:** 2 December 2026 (Africa/Lagos)  
**Repository:** `Dhayvheed/base25-pro-v1`  
**Canonical production URL:** https://base25-pro-v1.vercel.app/  
**Vercel project:** `base25-pro-v1`  
**Supabase project ref:** `alqfeigvhrcufgcqcucx`

## 1. Production baseline

The verified Vercel production deployment is:

- Deployment: `dpl_Csv69F4RakuQpCjbxuZABq4uGy5e`
- State/target: `READY` / `production`
- Production branch: `feature/player-challenges-v1`
- Commit: `653b9e9a16b69a3b874c21770d09dfb857504c3e`
- Commit message: `Release FIFA Arena homepage updates`
- Canonical alias: `https://base25-pro-v1.vercel.app/`

The GitHub default branch `main` is not the verified production source. Do not treat it as authoritative or change the default branch without a separate review. The verified production baseline is also preserved by:
- `production-baseline`
- `backup/production-baseline-20261202`

Both preservation branches were created at the exact production commit above.

## 2. Source-of-truth hierarchy

When records disagree, use this order:

1. The current Vercel production deployment and its exact commit.
2. The live Supabase schema, functions, triggers, RLS policies, and applied migration history.
3. The source code at the exact production commit.
4. Explicitly approved product rules and decisions.
5. Feature branches, preview deployments, old documentation, and conversation history.

A branch existing does not mean its feature is live. A READY preview proves deployment/build readiness, not feature correctness or production release.

## 3. Product structure

BASE25 PRO contains three distinct competition modes:

- **Billiards** — the established snooker/billiards competition.
- **FIFA / EA SPORTS FC** — FC Arena.
- **Mortal Kombat 11** — Kombat Arena.

The production homepage source at the verified baseline imports and switches between Billiards, FIFA, and Mortal Kombat experiences. The live database also contains dedicated game-specific table families.

### Database boundaries verified on 2 December

- Billiards core: `players`, `matches`, `match_racks`, weekly archive/champion tables, King's Pot ledgers and related competition tables.
- FIFA: `fc_clubs`, `fc_matches`, `fc_player_ratings`, `fc_rating_history`.
- Kombat: `kombat_fighters`, `kombat_matches`, `kombat_match_games`, `kombat_ratings`, `kombat_rating_history`.

The shared `players` table supplies player identity. Game-specific match and rating records must remain in their own game tables. Do not infer that a game has meaningful live activity merely because its tables exist; verify actual records and the feature flow before making activity claims.

The public tables returned by the Supabase inspection had RLS enabled. This is a point-in-time observation, not a full policy/security audit.

## 4. Verified live database state

Read-only inspection of Supabase project `alqfeigvhrcufgcqcucx` on 2 December found the following public tables:

- Core: `admin_users`, `players`, `matches`, `match_racks`.
- Weekly competition: `weekly_champions`, `weekly_leaderboard_archives`, `weekly_leaderboard_archive_entries`, `weekly_rating_overrides`, `weekly_second_chances`.
- Predictions: `prediction_profiles`, `prediction_questions`, `prediction_options`, `prediction_entries`, `prediction_points_ledger`, `prediction_question_templates`, `prediction_question_audit_log`.
- King's Pot and wagers: `kings_pot_contributions`, `kings_pot_match_contributions`, `match_wagers`.
- FIFA: `fc_clubs`, `fc_matches`, `fc_player_ratings`, `fc_rating_history`.
- Kombat: `kombat_fighters`, `kombat_matches`, `kombat_match_games`, `kombat_ratings`, `kombat_rating_history`.
- Accounts and engagement: `player_challenges`, `notifications`, `achievement_definitions`, `player_achievements`, `challenge_definitions`, `player_challenge_progress`, `player_xp_events`, `player_mission_assignments`.

Supabase reported **104 applied migration records** at this inspection. The repository's production migration folder must not be assumed to contain the full historical migration set. The complete migration history and reproducibility still require a separate reconciliation.

This document intentionally does not publish player-level data or treat row counts as product metrics.

## 5. Important implementation rules

- Keep Billiards, FIFA, and Kombat matches, ratings, histories, leaderboards, pots, and game-specific statistics isolated.
- Never write a Kombat or FIFA match to `public.matches` or `public.match_racks`.
- Never reuse Billiards Elo or weekly calculations for another game unless that game's approved rules explicitly require it.
- Do not present sample/demo data as production records.
- Do not invent match history, fighters, rivalries, player stats, or rating values.
- Shared identity does not mean shared competition data.
- Preserve existing routes, layouts, auth, RLS, functions, and game behavior unless the task explicitly authorizes a change.

## 6. Known documentation and repository drift

- The repository README describes an earlier lean V1 and says there are no player accounts, challenges, stakes, or player-side score submission. That README is stale relative to the current production source and live schema. Do not use it as the feature inventory.
- Older governance documents on other branches contain obsolete production commits and claims that Kombat does not exist in the live database. Those claims are contradicted by the 2 December read-only Supabase inspection and must not be copied forward.
- `main` differs materially from production and contains PWA-related files not present in the production tree. Preserve and review those files before any future branch consolidation.

## 7. What is not certified by this document

This is a source-of-truth and baseline record, not a complete QA/security audit. It does not certify:
- every screen or admin workflow works end-to-end;
- every RLS policy is correct;
- every database function/trigger is safe;
- all game tables contain valid or publishable match records;
- the full historical migration set can recreate production;
- all feature branches are obsolete or safe to delete.

Record unknowns as **Unknown** or **Pending verification** rather than guessing.
