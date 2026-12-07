/**
 * The "you're in" email for a member created by the Gomry sync.
 *
 * Acceptance on Gomry is now the only approval step — there is no separate ITC
 * review — so the person is a member before they know a profile exists. This is
 * what tells them, and it carries the sign-in link that claims it.
 *
 * Distinct from the admin claim campaign in the community route: that one chases
 * the historical CSV roster ("we set this up from our records"), while this
 * responds to a specific acceptance that just happened.
 *
 * Takes the caller's CommunityProfile model rather than importing one, because
 * the Vercel function registers its own copy of the schema — importing
 * server/models here would double-register the mongoose model and throw.
 */
import crypto from 'crypto';
import { sendEmail, campaignHtml, fillTemplate, SITE_URL, BCC_EMAILS } from './email.js';
import { GROUP_INVITE_URL } from './whatsapp.js';

// Matches APPROVAL_TOKEN_TTL_MS in the community route — the sign-in link in an
// acceptance email is good for a week.
const TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000;

const SUBJECT = "You're in — your Italian Tech Club NYC profile is ready 🇮🇹";
const BUTTON_LABEL = 'Claim & Sign In';

const BODY = `Ciao {{firstName}}!

Your application to the Italian Tech Club was accepted — benvenuto/a nella community di New York! 🎉

We've already created your member profile from your application, so there's nothing to fill in. Claim it to make it live in the member directory, browse the other members, and start connecting.

Join the community WhatsApp group too: <a href="${GROUP_INVITE_URL}">${GROUP_INVITE_URL}</a>

Click below to sign in and claim your profile. The link expires in 7 days.`;

/**
 * The exact subject + HTML a member receives, for a given claim link.
 *
 * Split out so a preview send renders through the same path as the real thing —
 * a hand-copied test email drifts from production the first time the copy changes.
 */
export function renderMemberWelcome({ profile, link }) {
  const context = { firstName: profile.firstName, lastName: profile.lastName, link };
  return {
    subject: SUBJECT,
    html: campaignHtml({
      bodyHtml: fillTemplate(BODY, context),
      link,
      buttonLabel: BUTTON_LABEL,
    }),
  };
}

/**
 * The profiles `sync:gomry --notify` still owes a welcome email: synced from
 * Gomry, unclaimed, approved, and never emailed. Excludes members the agent API
 * approved with notifyApplicant=false: they were accepted silently on purpose.
 *
 * Takes the AgentApproval model for the same reason sendMemberWelcome takes
 * the profile model.
 */
export async function awaitingWelcomeFilter({ AgentApproval }) {
  const silent = await AgentApproval.distinct('applicationId', { notifyApplicant: false });
  return {
    gomryApplicationId: { $ne: null, $nin: silent },
    claimed: false,
    status: 'approved',
    claimEmailCount: 0,
    lastClaimEmailAt: null,
  };
}

/**
 * Send the welcome/claim email for one new member.
 *
 * Returns 'sent', 'already-notified' (a welcome or claim email has gone out
 * before, or another caller is sending it right now — never mail the same
 * person twice automatically), or 'failed'. Never throws: a mail problem must
 * not undo a member's profile.
 *
 * The send is claimed atomically first, because two paths can finish the same
 * approval at once (the Gomry webhook and the agent API). The claim stamps
 * lastClaimEmailAt; a failed send clears it again, so the next run retries. If
 * the process dies mid-send the stamp stays: at most once, never twice.
 */
export async function sendMemberWelcome({ profile, model }) {
  if (!profile?.email) return 'failed';
  if (profile.claimEmailCount > 0 || profile.lastClaimEmailAt) return 'already-notified';

  const token = crypto.randomBytes(32).toString('hex');
  const link = `${SITE_URL}/community/manage?token=${token}`;
  const claimedAt = new Date();
  let claimed = false;

  try {
    // Claim + token in one write, so the link already works when the mail lands.
    const claim = await model.updateOne(
      { _id: profile._id, lastClaimEmailAt: null, claimEmailCount: { $in: [0, null] } },
      {
        $set: {
          lastClaimEmailAt: claimedAt,
          manageTokenHash: crypto.createHash('sha256').update(token).digest('hex'),
          manageTokenExpiry: new Date(Date.now() + TOKEN_TTL_MS),
        },
      },
    );
    if (!claim.modifiedCount) return 'already-notified';
    claimed = true;

    const { subject, html } = renderMemberWelcome({ profile, link });
    // Copied to MEMBER_EMAIL_BCC so an admin sees what new members receive.
    // Note this shares the member's claim token with those addresses — fine for
    // a welcome nobody has acted on yet, which is why it is opt-in per call site.
    const ok = await sendEmail({ to: profile.email, subject, html, bcc: BCC_EMAILS });
    if (!ok) throw new Error('send failed');

    // Sent: from here the claim stays, even if counting the send fails.
    await model.updateOne({ _id: profile._id }, { $inc: { claimEmailCount: 1 } })
      .catch((error) => console.error(`sendMemberWelcome(${profile._id}) sent, but could not count it:`, error.message));
    return 'sent';
  } catch (error) {
    console.error(`sendMemberWelcome(${profile._id}) failed:`, error.message);
    if (claimed) {
      // Release the claim so the member shows as "never emailed" and is retried.
      await model.updateOne({ _id: profile._id, lastClaimEmailAt: claimedAt }, { $set: { lastClaimEmailAt: null } })
        .catch((releaseError) => console.error(`sendMemberWelcome(${profile._id}) could not release its claim:`, releaseError.message));
    }
    return 'failed';
  }
}
