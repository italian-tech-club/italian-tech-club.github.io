# ITC WhatsApp sender

Tiny Baileys sender for Italian Tech Club NYC group-invite DMs. It is built
for Render's free web service: it sleeps when idle, wakes on `/wake`, reconnects
to WhatsApp using auth state stored in MongoDB, drains queued invite jobs, and
then goes back to sleep.

## Mongo collection

Everything lives in one collection, `whatsapp_sender`:

- `kind: "job"` documents are queued invite DMs, unique per member profile.
- `kind: "auth"` documents are Baileys credentials and signal keys.
- Pairing state is kept in memory and shown on the protected `/pair` page.

The site enqueues jobs on approval and stamps `whatsappInviteSentAt` only after
this sender confirms the WhatsApp send.

## Render setup

1. Create a Render Blueprint from this repository, or a free Web Service with
   root directory `whatsapp-sender`.
2. Build command: `npm ci --omit=dev --ignore-scripts`
3. Start command: `npm start`
4. Environment variables:
   - `MONGODB_URI`: same MongoDB database as the site.
   - `SENDER_SECRET`: long random secret, shared with Vercel.
   - `WHATSAPP_SENDER_COLLECTION`: optional, defaults to `whatsapp_sender`.
5. In Vercel, set:
   - `WHATSAPP_SENDER_URL`: the Render service URL, no trailing slash.
   - `WHATSAPP_SENDER_SECRET`: same value as Render `SENDER_SECRET`.
   - `CRON_SECRET`: optional but recommended for the daily Vercel Cron.
6. Open `https://<render-service>/pair?secret=<SENDER_SECRET>` and scan the QR
   with WhatsApp > Linked devices > Link a device.

## Endpoints

- `GET /health`: public health check.
- `GET /pair?secret=...`: QR pairing page.
- `GET /status` with `x-sender-secret`: connection and due-job count.
- `POST /wake` with `x-sender-secret`: start reconnecting and draining.
- `POST /process` with `x-sender-secret`: wait for connection, drain, report.

## Notes

This is an unofficial WhatsApp Web linked-device session on Giuseppe's personal
number. It can break if WhatsApp changes the protocol, and the number carries
the usual automation risk. The confirmation email still carries the group
invite link, so this DM is a reminder channel, not the only path into the group.
