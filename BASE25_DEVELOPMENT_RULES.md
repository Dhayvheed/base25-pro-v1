# BASE25 PRO — Development Rules

**Updated:** 2 December 2026  
**Applies to:** `Dhayvheed/base25-pro-v1` and its connected Supabase/Vercel production environment.

## 1. Start from the real production baseline

Before coding:
1. Verify the current Vercel production deployment.
2. Record its branch, commit SHA, deployment ID, and canonical URL.
3. Inspect the relevant production source at that exact commit.
4. Inspect the live Supabase schema and relevant policies/functions when the change touches data.
5. Create a focused feature branch from the verified production SHA.

Do not start from `main` by habit. At the 2 December baseline, `main` was not the Vercel production branch.

## 2. Protect production

Without explicit approval for the specific release, do not:
- merge into the production branch;
- deploy or promote a production deployment;
- change Vercel production branch/domain/environment settings;
- apply a production database migration;
- change or delete production records;
- reset, truncate, seed, or backfill production data;
- delete branches, tags, or historical source files.

Preview first. Verify the exact preview branch and commit. Never claim a feature is live just because a branch exists or a preview is READY.

## 3. Keep game data isolated

Billiards, FIFA/FC Arena, and Mortal Kombat/Kombat Arena are separate competition modes.

- Billiards uses its own match/rack and rating logic.
- FIFA uses the dedicated `fc_*` tables and its approved game-version scope.
- Kombat uses the dedicated `kombat_*` tables.
- Never cross-write matches, ratings, histories, pots, or game-specific stats.
- Shared player identity must retain the game context.
- Do not infer feature activity from table existence alone.
- Do not use sample data as if it were real.

If a query or mutation does not clearly target the correct game, stop and resolve the boundary first.

## 4. Database safety

- Treat Supabase as production data.
- Inspect actual columns, constraints, indexes, foreign keys, triggers, functions, grants, and RLS policies before changing data-dependent code.
- Keep RLS enabled and use least-privilege access.
- Do not weaken policies to make a screen load.
- Never expose a service-role or secret key in browser code.
- Do not delete, rewrite, or backfill historical records without explicit approval.
- Use reviewable, versioned migrations for schema changes.
- Obtain explicit approval before applying a production migration.
- Do not assume the checked-in migration directory reproduces the full live schema. Supabase reported 104 applied migrations on 2 December; migration-history reconciliation remains open.
- Do not create a fresh/reset database and call it equivalent to production until migration reproducibility is proven.

## 5. Preserve established product behavior

Unless the task specifically authorizes it, do not alter:
- Billiards Elo formulas or recalculation behavior;
- weekly competition boundaries, snapshots, archives, or reset behavior;
- Boardman/house-player rules;
- King's Pot contribution, ledger, or payout behavior;
- authentication, admin permissions, RLS, or player identity linking;
- existing routes, navigation, responsive behavior, or shared UI.

If code and an approved product rule disagree, document the discrepancy and ask before changing either side.

## 6. Branch and change discipline

- One task, one focused branch.
- Branch from the latest verified production commit.
- Keep commits small and descriptive.
- Avoid broad refactors for narrow feature work.
- Preserve useful historical branches until their unique work has been reviewed.
- Never delete a branch solely because it is behind production; it may contain unique work.
- Do not merge an integration or feature branch blindly. Compare files and inspect its diff first.
- Update the source-of-truth and changelog after meaningful production changes.

## 7. Preview and QA checklist

For every feature:
1. Confirm the branch and base commit.
2. Build and deploy to Preview.
3. Confirm the deployed commit SHA matches the intended commit.
4. Inspect build logs.
5. Test the actual user/admin workflow.
6. Test authorized and unauthorized access.
7. Verify reads/writes use the correct game-specific tables.
8. Check empty states and error states without inserting fake production data.
9. Check mobile and desktop layouts.
10. Confirm unaffected modes still work.
11. Compare the preview homepage and core flows with production.
12. Record passed, failed, blocked, and untested checks separately.

A successful build is not proof of feature correctness.

## 8. Release checklist

Before requesting production approval, provide:
- branch and commit SHA;
- exact files and database objects changed;
- preview URL and deployment ID;
- build result and logs;
- functional test results;
- permission/RLS test results;
- game-isolation test results;
- mobile/desktop review;
- known limitations and rollback plan.

Only after explicit approval may the release be merged/promoted/deployed. Verify the canonical production URL and deployment afterward.

## 9. Stop conditions

Stop and ask before proceeding if:
- production baseline cannot be verified;
- a change may affect financial records, ratings, snapshots, or payouts;
- a required table/function/policy is missing;
- game boundaries are unclear;
- a branch contains unrelated or unreviewed work;
- the change requires a production migration or release approval;
- current code conflicts with an approved product rule.

Do not guess. Mark uncertain facts **Unknown** or **Pending verification**.
