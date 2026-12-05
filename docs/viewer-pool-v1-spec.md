# BASE25 PRO — Viewer Pool V1 Product & Engineering Spec

## Status
Planning/implementation branch: `feature/viewer-pool-v1`
Base: `production-baseline`
This is a separate feature. Do not merge or deploy to production without explicit approval.

## Product concept
Logged-in viewers can stake on one of the two players in an official BASE25 match. Players themselves do not participate in the Viewer Pool. The pool is funded only by viewer stakes; BASE25 does not guarantee payouts from its own funds.

## User experience
- Viewer must be authenticated.
- Each user has a personal staking profile linked to their authenticated account/user ID.
- Profile shows available balance, total staked, active stakes, settled stakes, refunds, and staking history.
- A personal share/profile link may identify the profile. It is never an authentication credential and must not grant account access or reveal private account details.
- During an open match pool, viewers see both players, total stake on each side, backer counts, total pool, and their own stake(s).
- Pool updates live or near-live while open.
- Viewer selects a player and stakes at least ₦100, subject to available balance and any admin-configured limits.
- Display potential payout as an estimate until pool lock. The estimate changes as more stakes are added.
- After lock, stakes cannot be placed, edited, or cancelled by viewers.

## Match lifecycle
1. Admin creates/opens a Viewer Pool attached to a real official match and its two player IDs.
2. Admin sets or accepts the short staking window. Duration should be configurable; do not assume a fixed duration until product owner chooses it.
3. Pool is open; authenticated viewers may stake. Admin can see pool totals and backer counts.
4. Admin manually locks the pool shortly before the match starts. Lock must be server-enforced and immutable for that pool.
5. Admin records the official match result through the existing authorized match flow or a dedicated authorized settlement action.
6. Settlement is idempotent: repeated requests must not double-credit.
7. Every stake receives a ledger outcome: payout, refund, or loss. The pool retains an auditable settlement record.

## Settlement rules
- Proposed house fee: 10% of total pool, only when both sides have at least one valid stake and the match has a valid winner.
- Winning backers share the net pool pro-rata by stake size:
  - net pool = total stakes × (1 - fee rate)
  - user payout = user's winning-side stake / total winning-side stakes × net pool
  - payout includes return of the user's winning stake.
- If only one side has any stakes at lock, refund 100% of every stake on that side. No house fee is deducted.
- If match is void/cancelled or has no valid result, refund 100% of all stakes. No house fee.
- If there are no stakes, no settlement movement is required.
- Do not describe the platform fee as a tax. Any tax/legal treatment must be reviewed separately by qualified advisers.

## Money and security requirements
- Do not use client-side balance values as authoritative.
- Use an append-only wallet/ledger model with integer amounts in kobo; no floating-point money.
- Stake placement, balance debit, pool aggregate update, payout/refund credit, and settlement status must be atomic database operations.
- Use authenticated user ID from the server session, never a user-supplied ID or shared profile code as authorization.
- Enforce minimum stake, available balance, pool state, match linkage, lock time, and one permitted stake/action policy server-side.
- Prevent negative balances, duplicate stakes caused by retries, race conditions, double settlement, and post-lock writes.
- Personal staking code/link is a profile identifier only. It must not expose balance, private transactions, or enable impersonation.
- Restrict admin open/lock/settle/void actions to existing authorized admin roles and audit each action.
- RLS and database functions must prevent users from reading another user's private wallet or transaction history.
- No real-money deposits, withdrawals, or payout integrations in the demo/UI phase until legal, regulatory, age/identity, payment-provider, and responsible-gambling review is complete.

## Admin controls
- Open pool for a specific official match.
- Set/adjust staking window before opening.
- Lock pool manually.
- View aggregate pool and backer counts; do not expose unnecessary private user data.
- Record/confirm official winner or void the match.
- View settlement preview before confirming.
- Audit log for open, lock, result, void, settlement, refunds, and administrative adjustments.
- Admin must not be able to change stakes or pool totals directly.

## Separation from existing BASE25 PRO
- Viewer Pool is a separate module and accounting domain.
- Do not alter Billiards Elo, weekly leaderboard, King’s Pot, FIFA, Kombat, Prediction Cup, existing match records, or player fees.
- Link to existing official match/player IDs; do not duplicate or fabricate match/player records.
- No production deployment or merge without Sensei's explicit approval.

## Required tests before release
- Stake succeeds with sufficient balance and open pool.
- Stake fails for insufficient balance, under minimum, unauthenticated user, wrong match, locked/settled pool, and unauthorized user.
- Concurrent stake requests cannot overspend or corrupt totals.
- Live aggregate totals/backer counts match ledger entries.
- Both sides backed: correct fee and pro-rata payouts.
- One-sided pool: full refund and zero fee.
- Void/cancelled match: full refund and zero fee.
- Retry settlement: no duplicate credits.
- User can see own balance/history only; cannot access another user's private data by changing IDs or profile links.
- Existing BASE25 PRO features and match/leaderboard behavior remain unchanged.

## Open decisions before real-money release
- Final fee percentage (10% currently proposed).
- Minimum/maximum stake and per-user/per-match caps.
- Exact staking window duration and whether admin may extend it.
- Balance funding and withdrawal model, provider, and reconciliation process.
- Legal/regulatory approval and age/identity controls for the intended jurisdiction.
