# ITC WhatsApp sender

Sends the WhatsApp group-invite DM to each approved Italian Tech Club NYC
member. No server: a GitHub Action (`.github/workflows/whatsapp-invites.yml`)
runs `run.js`. The site starts it the moment it queues a DM; its 30-minute
schedule is only a backstop for retries, since GitHub fires schedules late or
not at all. It reconnects to WhatsApp with the session stored in MongoDB, sends the due DMs,
and disconnects. Standard runners are free on a public repo.

The welcome email already carries the group link, so this DM is a second
nudge, not the only way in.

## How it flows

1. Gomry acceptance → the site's webhook creates the profile, sends the welcome
   email, and queues one `kind: "job"` document in `whatsapp_sender`. Only
   for newly created members: people who predate the sender are not DMed.
2. The webhook then dispatches the Action (`GH_DISPATCH_TOKEN`). Within about
   a minute it runs `run.js`, sends the DM, and stamps
   `CommunityProfile.whatsappInviteSentAt`. Vercel logs show
   `whatsapp sender -> started` or why not.
3. A daily keepalive run connects even with an empty queue, because WhatsApp
   unlinks a companion device that stays offline for 30 days.

## One-time setup

1. Repo → Settings → Secrets and variables → Actions, two repository secrets:
   - `MONGODB_URI`: the same database as the site.
   - `WA_AUTH_KEY`: `openssl rand -base64 32`. Put the same value in the
     site's `.env` (not in Vercel: the site never reads the session).
2. Link WhatsApp from your own machine (reads both from `../.env`):

   ```sh
   cd whatsapp-sender && npm ci && npm run pair
   ```

   Scan the terminal QR in WhatsApp → Linked devices → Link a device.
3. `npm run send-test` sends the real invite DM to your own number through
   the production path; `npm run send-test -- +39 ...` sends it to another.
4. Actions → WhatsApp invites → Run workflow, with keepalive ticked, to check
   the session works from GitHub.
5. A fine-grained GitHub token (owner `italian-tech-club`, only this
   repository, Repository permissions → Actions: Read and write) in Vercel as
   `GH_DISPATCH_TOKEN`, Production. Without it DMs wait for the schedule.

## When it breaks

A failed scheduled run emails the workflow's owner. `run.js` exits 1 when:

- WhatsApp unlinked the device: run `npm run pair -- --force` again.
- A member's DM used its last of 5 attempts: their job has `status: "failed"`
  and a `lastError`. Send the link by hand.

A number WhatsApp does not know is marked `status: "skipped"` straight away,
without retries. The admin panel's DM-pending count shows who never got one.

## Risks

This is an unofficial WhatsApp Web linked-device session on Giuseppe's personal
number (Baileys). WhatsApp protocol changes can break it, and the number
carries the usual automation risk. The `kind: "auth"` documents are that
session, encrypted with `WA_AUTH_KEY`: the database alone is not enough to
act as the account, the key is needed too. Run logs are public, so the sender
prints counts only and keeps Baileys silent. To cut it off at any time:
WhatsApp → Linked devices → log out "Italian Tech Club".
