# BASE25 PRO Web Push setup

Web Push uses browser push services and the open web standard. No paid notification vendor is required.

## 1. Generate VAPID keys

Run locally from the repository:

```bash
npx web-push generate-vapid-keys
```

Keep the private key secret. Add the public key as `NEXT_PUBLIC_VAPID_PUBLIC_KEY` and the private key as `VAPID_PRIVATE_KEY`.

## 2. Configure Vercel environment variables

Set these for the BASE25 PRO Vercel project (Preview and Production as appropriate):

- `NEXT_PUBLIC_VAPID_PUBLIC_KEY`: generated VAPID public key
- `VAPID_PRIVATE_KEY`: generated VAPID private key (secret)
- `VAPID_SUBJECT`: a real contact, for example `mailto:your-admin-email`
- `BASE25_PUSH_WEBHOOK_SECRET`: a long random secret
- `SUPABASE_SERVICE_ROLE_KEY`: Supabase service-role key (secret; never use a NEXT_PUBLIC_ prefix)

Redeploy after adding environment variables.

## 3. Apply the database migration

Apply `supabase/migrations/202612050001_web_push_subscriptions.sql` to the BASE25 Supabase project. The table has RLS enabled and client roles have no access; only the server service-role client stores or reads subscriptions.

## 4. Create the Supabase Database Webhook

In Supabase Dashboard, create a Database Webhook:

- Table: `public.notifications`
- Event: `INSERT`
- Method: `POST`
- URL: `https://base25-pro-v1.vercel.app/api/push/webhook`
- Header: `x-base25-push-secret: <same BASE25_PUSH_WEBHOOK_SECRET>`
- Content type: `application/json`

The webhook forwards the new notification record to the server route, which sends it to the recipient's saved devices. The endpoint rejects requests without the matching secret.

## 5. Player setup

Players log in, open Notifications, and tap **Enable phone alerts**. On iPhone/iPad, they must first add BASE25 PRO to the Home Screen and open it from that icon before granting permission. Each device must opt in separately.

## Notes

- Push is best-effort; devices can disable it or revoke permission.
- Expired push endpoints (HTTP 404/410) are removed automatically.
- Do not put the service-role key, VAPID private key, or webhook secret in client-side code.
- Test with a non-production Vercel deployment and a test player before enabling the webhook in production.
