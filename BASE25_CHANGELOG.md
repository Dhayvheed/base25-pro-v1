# BASE25 PRO — Changelog and Cleanup Record

**Updated:** 2 December 2026  
**Scope of this entry:** repository/source-of-truth cleanup; documentation only.

## 1. Verified production baseline

- Canonical URL: https://base25-pro-v1.vercel.app/
- Vercel project: `base25-pro-v1`
- Deployment ID: `dpl_Csv69F4RakuQpCjbxuZABq4uGy5e`
- Deployment state/target: `READY` / `production`
- Branch: `feature/player-challenges-v1`
- Commit: `653b9e9a16b69a3b874c21770d09dfb857504c3e`
- Commit message: `Release FIFA Arena homepage updates`

## 2. Production preservation branches

Created and verified:
- `production-baseline`
- `backup/production-baseline-20261202`

Both were created at the exact production commit above. These are preservation refs, not replacements for the Vercel production branch.

## 3. Supabase read-only verification

Project ref: `alqfeigvhrcufgcqcucx`

On 2 December, a read-only schema inspection found:
- 104 applied migration records.
- RLS enabled on the public tables returned by the inspection.
- Dedicated Billiards, FIFA (`fc_*`), and Kombat (`kombat_*`) table families.
- Current schema includes player challenges, notifications, achievements, challenge progress, XP events, and mission assignments.

No schema, migration, row, function, or policy was changed during this cleanup.

Migration reproducibility remains unresolved: the live database reports 104 applied migrations, and the repository must be audited to determine whether the complete historical SQL set is tracked.

## 4. Branch audit outcome

The repository contains a large set of historical and feature branches. The audit identified:
- branches with unique Kombat/FIFA integration work that should be preserved for review;
- Billiards-specific historical fixes that may contain useful unique changes;
- branches that appear fully behind production and have no unique commits, but still require a final tree/ref check before deletion;
- `main` is not the verified production source and contains PWA-related files requiring a separate preservation/reconciliation review.

No branches were deleted. No default-branch or branch-protection settings were changed.

## 5. Documentation refreshed on a separate branch

Documentation branch: `docs/source-of-truth-refresh-20261202`

Files created:
- `BASE25_SOURCE_OF_TRUTH.md`
- `BASE25_DEVELOPMENT_RULES.md`
- `BASE25_CHANGELOG.md`

This branch starts from the verified production commit. Documentation changes do not alter application code.

## 6. Cleanup actions deliberately not performed

- No production merge or deployment.
- No Supabase migration or data change.
- No branch deletion.
- No change to GitHub default branch.
- No change to Vercel production branch/domain/settings.
- No application code edits.

## 7. Remaining work

1. Review and reconcile the full migration history so a fresh environment can be reproduced safely.
2. Complete per-branch unique-file review before deleting any historical branch.
3. Review PWA assets on `main` and decide how to preserve or reintroduce them without replacing current production behavior.
4. Review live functions, triggers, grants, and RLS policies as a separate security/behavior audit.
5. Merge this documentation branch only after review and explicit approval. It has not been merged or deployed.
