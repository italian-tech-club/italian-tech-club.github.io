# Agent API

The New York application queue for an AI agent (Muse, as a custom connector),
without the admin magic link or a browser driving `/admin`.

- **Host:** `https://italiantechclubnyc.com`
- **Auth:** `Authorization: Bearer <ITC_AGENT_API_KEY>`, the only credential the
  API reads. It ignores session cookies, magic links and query-string keys. If
  the key is unset or shorter than 32 characters, every request gets `503`.
- **Scope:** New York chapter only. Each id is re-read from Gomry and refused
  (`403 other-hub`) unless the applicant picked the New York hub.
- **Privacy:** responses never include an email, phone or WhatsApp number, or a
  LinkedIn URL. They carry flags instead: `hasLinkedIn`, `hasWhatsApp`, `hasPhoto`.
  The one exception is a photo link (below): it redirects to the applicant's
  LinkedIn profile, and each one handed out is audited.
  Contact details typed into the free-text answers (`motivation`, `special`,
  `referredBy`) are replaced with `[email removed]`, `[phone removed]` or
  `[LinkedIn link removed]`.

Code: `server/utils/agentApi.js`. Production serves it from the
`api/community/[action].js` function, because the Hobby plan's 12-function cap
is already reached. `vercel.json` rewrites `/api/agent/applications/*` there.

## Setup

1. Generate a key: `openssl rand -hex 32`.
2. Add it in Vercel → Settings → Environment Variables as `ITC_AGENT_API_KEY`
   (Production), then redeploy.
3. In Muse, create a custom connector: host `https://italiantechclubnyc.com`,
   API key auth, header placement, header `Authorization`, value
   `Bearer <the key>`.

To rotate the key, change the env var and the connector together. The old key
stops working on the next deploy.

## Endpoints

### `GET /api/agent/applications?status=pending&hub=new-york`

- `status`: `pending` (default), `accepted` (applications submitted in the last
  30 days) or `rejected`.
- `hub`: `new-york` (default). Any other value returns `400`.

This call takes 3–15s, because Gomry is slow to list every chapter's pending
applications.

```json
{
  "success": true,
  "hub": "new-york",
  "status": "pending",
  "count": 1,
  "applications": [
    {
      "id": "a1B2c3D4e5F6g7H8i9J0",
      "firstName": "Sofia",
      "lastName": "Conti",
      "status": "Pending",
      "hub": "New York",
      "city": "New York, United States",
      "jobTitle": "Senior Growth Marketing Manager",
      "company": "Example Labs",
      "appliedAt": "2026-11-25T12:00:00.000Z",
      "referredBy": "Marco Bianchi (Example Co)",
      "expertise": ["Marketing", "AI", "Data Analysis"],
      "motivation": "Why they want to join",
      "special": "What makes them special (the form's self-description)",
      "gdprConsent": true,
      "hasLinkedIn": true,
      "hasWhatsApp": true,
      "hasPhoto": false,
      "member": null,
      "whatsappInvite": null
    }
  ]
}
```

`gdprConsent: false` still makes a member, but their profile stays out of the
public directory until they claim it.

### `GET /api/agent/applications/:id`

Returns `{success, hub, application}`, where `application` has the same shape
as a list item. After approval, `member` and `whatsappInvite` are filled in:

```json
"member": {
  "id": "6b0000000000000000000001",
  "status": "approved",
  "memberNumber": null,
  "claimed": false,
  "hasPhoto": true,
  "welcomeEmailSentAt": "2026-12-07T14:00:00.000Z"
},
"whatsappInvite": { "status": "queued", "queuedAt": "2026-12-07T14:00:00.010Z", "sentAt": null, "attempts": 0 }
```

`whatsappInvite.status` is one of the following:

- `queued`, `sending`, `sent`, `failed` or `skipped`: the scheduled sender
  (`whatsapp-sender/`, every 30 minutes) owns the DM.
- `not-queued`: no DM was queued. `reason` says why:
  - `no-number` / `bad-number`: the form gave no usable number.
  - `never-queued`: the member was approved outside this API and already had
    a profile, was a member before this application, or joined before invites
    were automated.

### `POST /api/agent/applications/:id/approve`

```json
{
  "notifyApplicant": true,
  "profilePic": "data:image/jpeg;base64,...",
  "profilePicUrl": "https://media.licdn.com/..."
}
```

- `notifyApplicant` is required (`true`/`false`). `true` means Gomry sends its
  acceptance email and we send the welcome email with the claim link. `false`
  approves silently: no email from Gomry or from us, now or later (the Gomry
  webhook and `npm run sync:gomry -- --notify` both respect it). The WhatsApp
  invite DM is queued either way.
- No photo in the body: a photo dropped off through a photo link (below) is
  used, if there is one.
- `profilePic` (optional): a JPEG/PNG/WebP/GIF `data:` URL, between 500 bytes
  and 3 MB.
- `profilePicUrl` (optional, fallback): fetched by the server. Only
  `*.licdn.com` URLs are accepted, and redirects are refused. LinkedIn's
  `media.licdn.com` usually answers a server with `403`, so send bytes. A photo
  that cannot be used fails the whole request with `400 bad-photo` before
  anything is written, so retrying is safe.

Approving a Pending application does the following:

1. Moves the application to Accepted on Gomry.
2. Creates the member profile. A profile the applicant started on the site's
   own member form (status `pending`) is made a member instead.
3. Saves the photo.
4. Sends the welcome email (only if `notifyApplicant` is `true`).
5. Queues the WhatsApp invite DM.
6. Adds the contact to Gomry's New York Chapter list (best-effort; waits at
   most 8 seconds).

These are the same steps the admin panel runs, from the same code. Each one
runs only if it has not happened yet, so approving again after a failure or a
timeout finishes what is missing. The welcome email and the DM each happen at
most once per member.

If the applicant already has a member profile here (from the roster, the site
form once approved, or an earlier application), the application is accepted
on Gomry **without notifying them** and nothing else happens. The result is
`already-member`.

```json
{
  "success": true,
  "result": "accepted",
  "message": "Accepted on Gomry. Gomry notified the applicant.",
  "photo": "saved",
  "hub": "new-york",
  "application": { "...": "detail shape, status Accepted, member + whatsappInvite filled" }
}
```

`result` is `accepted`, or `already-member` (see above). `photo` is `saved`,
`not-provided`, or `no-member` (the application has no email, so there is no
profile to put it on).

### `POST /api/agent/applications/:id/photo-link`: the LinkedIn photo

Our server cannot download LinkedIn photos (LinkedIn's image server answers it
`403`), and a photo is too big to pass through an agent's chat. So the agent's
own browser, signed in to LinkedIn, takes the photo and hands it to the site.
No body needed.

```json
{
  "success": true,
  "applicationId": "a1B2c3D4e5F6g7H8i9J0",
  "openUrl": "https://italiantechclubnyc.com/api/agent/photo/<one-use token>",
  "script": "(async () => { ... })()",
  "expiresAt": "2026-12-08T15:30:00.000Z",
  "steps": ["..."]
}
```

1. Open `openUrl` in the browser where you are signed in to LinkedIn. It
   redirects to the applicant's LinkedIn profile. The JSON holds no LinkedIn
   address, but the redirect reveals it, so each link handed out is audited
   (`kind: "photo-link"`).
2. Run `script` in that tab. It finds the profile photo, shrinks it to an 800px
   JPEG, and opens `/agent-photo.html` on our site with the photo in the URL
   fragment. That page shows whether the photo was received.
3. Approve without `profilePic`: the photo is used (`"photo": "saved"`). If the
   application is already approved, the photo goes straight onto the member
   profile at step 2.

How the photo gets out of LinkedIn's tab: LinkedIn's Content-Security-Policy
(`connect-src`, `form-action`) blocks any request from its pages to another site,
so CORS never comes into it. The script navigates instead, which CSP does not
restrict. The fragment never reaches a server. `/agent-photo.html` then posts the
photo to `POST /api/agent/photo/:token` from our own origin.

The link works for 30 minutes and takes one photo. A photo from a different
LinkedIn profile than the applicant's is refused (`409 wrong-profile`), and the
link stays usable. A dropped photo waits a day for approval. This endpoint
reads no API key from the request: the token in its path is the credential, and
it can only set this applicant's photo. An unset key turns it off (`503`) like
the rest of the API, and rotating the key voids every link and waiting photo
made with the old one.

### `POST /api/agent/applications/:id/reject`

```json
{ "notifyApplicant": true }
```

`true` means Gomry sends its rejection email. `false` means no email.

## Idempotency and refusals

| Situation | Response |
| --- | --- |
| Approve an already Accepted application | `200 already-accepted`. Nothing is sent twice. If this API approved it, any step that had not happened yet is completed. If the member profile is missing because Gomry's webhook was lost, it is created, and `notifyApplicant` decides the welcome email. If the member was made in `/admin`, only a supplied photo is saved. |
| Approve again after an admin deleted the member | `409 member-removed`. The profile is not recreated. |
| Reject an already Rejected application | `200 already-rejected`. Nothing is written. |
| Approve a Rejected one, or reject an Accepted one | `409 conflict`. Reversals are left to a human in `/admin`. |
| Another decision on the same application is in flight | `409 in-progress`. Retry after it finishes, at most two minutes. |
| Over 60 decisions in an hour | `429 rate-limited`, with `Retry-After` (and `retryAfter` in the body) set to when the next one fits. Refusals (`4xx` that wrote nothing) do not count. Reads are not limited. |
| Another chapter's application | `403 other-hub`. Gomry is not written. |
| Gomry down or its MCP token revoked | `502 gomry-unavailable` / `502 gomry-write-failed` |
| Gomry takes longer than 50s | `504 timeout`. Send the same request again to finish the decision: it is safe, completes whatever is missing and sends nothing twice. It may answer `409 in-progress` for up to two minutes first. |

Every error has the shape `{success: false, error, message}`.

## Audit

Every approve/reject request writes one `agent_actions` row (`kind:
"decision"`). The row is written before Gomry is called (`result: "started"`)
and updated with the outcome, so even a request the platform kills is
recorded. The row holds the application id, the action, the result, the
HTTP status, `notifyApplicant`, the photo source (`bytes`/`url`/`drop`) and the
duration. If a decision finishes after its caller got `504` while the function
is still running, the row keeps `httpStatus: 504` and gets its real `result`
with `late: true`. This is best-effort, because Vercel can stop the function
once it has answered. Rows are kept
for one year. The row never holds the key, the photo, an email, a phone number
or a LinkedIn URL. The same line goes to the Vercel logs:

```
AgentAPI: approve a1B2c3D4e5F6g7H8i9J0 -> accepted (200, 8123ms, notify=true, photo=bytes)
```

Each photo link handed out writes an `agent_actions` row too (`kind:
"photo-link"`, the application id, `result: "link-created"`), because its
redirect reveals the applicant's LinkedIn profile to whoever holds the key.

Each approval also leaves an `agent_approvals` row: the application id, what
`notifyApplicant` asked for, the member profile id, and whether the applicant
was already a member. It is written before Gomry is called, and it is what
lets a retry finish an approval and keeps a silent one silent.

Tests: `npm run test:agent` runs the same suite against the Vercel function and
the express mirror.
