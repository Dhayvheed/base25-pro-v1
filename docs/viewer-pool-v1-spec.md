# BASE25 PRO — Viewer Pool V1 Product & Engineering Spec

## Status
Implementation branch: `feature/viewer-pool-v1`
Production remains unchanged. Do not merge, apply migrations, or deploy to production without explicit approval.

## Product concept
Viewer Pool is a separate pari-mutuel pool for viewers backing one of two players in an official BASE25 match. Players do not participate financially and cannot stake on their own match. Staff and owner accounts cannot stake. BASE25 does not guarantee payouts from its own funds.

## Manual payment model
- No payment provider, deposit flow, wallet debit, or automatic transfer is integrated.
- Viewer submits a stake request with an optional payment reference.
- The request starts as pending and does not count toward public totals or settlement.
- Viewer pays BASE25 staff outside the app.
- Active owner confirms the payment in the admin page. Only then is the stake recorded as confirmed and added to the pool.
- Staff may reject pending requests. Requests cannot be confirmed after the pool locks.
- After settlement, winners and refund recipients receive pending payout/refund records.
- Staff manually sends the payment and marks the record paid with an optional transfer reference.
- The app records status; it never moves money.

## Viewer experience
- Public pool status and confirmed totals are readable without signing in.
- Viewers see both players, confirmed amount on each side, unique confirmed backer count, percentage share, total confirmed pool, fee percentage, and lock countdown.
- Viewers see only their own stake requests and payout/refund records.
- Minimum stake is ₦100, in ₦100 steps.
- Payout estimate is clearly labelled as an estimate and can change as additional payments are confirmed.
- The Viewer Pool uses the BASE25 dark sports design with lemon green accent `#C5F36A`.
- No sample pools, fabricated players, fake balances, or local-only demo stakes are permitted on the real page.

## Pool lifecycle
1. Active owner opens a pool for two real BASE25 players and sets the scheduled match time and fee.
2. Pool opens immediately. A Supabase Cron job auto-locks it at the configured lock time; stake requests and payment confirmations are server-rejected at or after lock even if the cron update has not run yet.
3. Owner can lock the pool early. Pending, unconfirmed payment requests are rejected at lock.
4. Owner selects the official match from the existing `matches` table. The match's two player IDs must exactly match the pool's two players.
5. Winner is read only from the official match's `winner_id`; the admin cannot type a winner.
6. Settlement is atomic and can run only once.
7. Winner payouts or refunds are recorded as pending manual payments.
8. Owner marks each payout/refund paid only after sending the transfer.

## Settlement rules
- Fee is stored in basis points and configured when the pool is created. Allowed range: 0–30%; standard fee: 10%.
- Fee is displayed to viewers as a percentage.
- Total pool is the sum of confirmed stakes only.
- House fee = floor(total confirmed stakes × fee basis points / 10,000).
- Net pool = total confirmed stakes − house fee.
- Each winning backer's payout = floor(winning stake × net pool / total confirmed winning stakes).
- Payout includes the backer's original stake.
- No fixed odds. Losing stakes fund winning payouts.
- If either side has no confirmed backers, refund all confirmed stakes with no fee.
- If nobody backed the official winner, refund all confirmed stakes with no fee.
- If the official match has no valid winner, or the pool is voided, refund all confirmed stakes with no fee.
- If no confirmed stakes exist, no money movement is recorded.

### Conservation invariant
All financial values are integer kobo. Never use floating-point arithmetic for settlement.

`confirmed stakes = winning payouts + house fee + rounding remainder`

Winning payouts must never exceed the net pool. The remainder from flooring individual payouts stays with the house and is recorded separately from the percentage fee. Total payouts plus fee and remainder must never exceed confirmed stakes.

## Security and data integrity
- All writes go through SECURITY DEFINER Postgres functions.
- No direct viewer insert/update/delete on pools, stakes, payment requests, payouts, or audit records.
- Public can read open/locked/settled/voided pool information and aggregate confirmed totals.
- Viewers can read only their own requests, stakes, and payouts.
- Admin functions and private admin data are owner-only; owner must be active.
- All staff accounts, including inactive staff accounts, are blocked from staking.
- Player identity is resolved through the existing authenticated BASE25 player profile link; user-supplied IDs are not trusted for own-match checks.
- Settlement locks the pool row, validates the official match and winner, and rejects duplicate settlement.
- Prevent negative amounts, post-lock writes, duplicate confirmation, duplicate payout/refund records, and overpayment.
- Audit pool creation, stake request, payment confirm/reject, lock, official match attachment, settlement, void/refund, and mark-paid actions with actor and timestamp.

## Separation from existing BASE25 PRO
Viewer Pool is its own module and accounting domain. Do not change Billiards, Elo, weekly leaderboard, King's Pot, FIFA, Kombat Arena, Prediction Cup, Matchup Calculator, player profiles, shared navigation, or existing admin permissions. Use real existing player and match IDs; never fabricate data.

## Required tests before release
- Manual stake request remains pending and does not change pool totals.
- Confirmed payment updates totals and unique backer count once.
- Retrying the same stake request key does not create a duplicate request.
- Rejected request does not affect totals.
- Stake/payment confirmation after lock is rejected, and the scheduled auto-lock job changes the pool state.
- Player cannot stake on own match.
- Owner and all staff accounts cannot stake.
- Match player IDs must match pool player IDs.
- Both sides backed: correct fee, pro-rata payout, and rounding remainder.
- Payout total never exceeds net pool; accounting reconciles exactly.
- Settlement stops if confirmed stake rows do not match the stored pool aggregates.
- One-sided pool: full refund, zero fee.
- No-winner/invalid-winner match: full refund, zero fee.
- Void pool: full refund, zero fee.
- Duplicate settlement/confirmation/mark-paid is blocked.
- Only active owner can use admin functions or read private admin records.
- Viewers cannot read another user's requests, stakes, or payout records.
- Build, lint, mobile, and desktop layouts pass.

## Setup before real-money operation
- Apply the new Viewer Pool migrations to the intended development database and verify them there first.
- Configure and publish the outside-app payment instructions to viewers.
- Confirm legal/licensing, age/identity, responsible-gambling, and payment/reconciliation requirements for the operating jurisdiction before accepting real stakes.
- No migration is applied and no production deployment is authorized by this implementation task.
