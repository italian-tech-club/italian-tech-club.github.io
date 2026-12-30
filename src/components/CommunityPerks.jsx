import React, { useState, useEffect } from 'react';
import { motion } from 'framer-motion';
import { Link } from 'react-router-dom';
import { AlertCircle, Check, Copy, ExternalLink, Loader2, Repeat, ShieldCheck, Ticket } from 'lucide-react';
import Page, { Notice } from './Page';
import PartnerLogo from './PartnerLogo';
import { perkPartners, activeBenefits } from '../data/partners';
import { getCommunitySession, memberAuthHeaders, clearMemberSession } from '../lib/memberSession';
import { fadeRise, staggerContainer, VIEWPORT } from '../lib/motion';

const API_URL = import.meta.env.VITE_API_URL || '';

const CodeBlock = ({ code }) => {
  const [copied, setCopied] = useState(false);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard blocked (http, permissions) — the code is on screen to type.
    }
  };

  return (
    <button
      onClick={copy}
      className="group flex w-full items-center justify-between gap-3 border-2 border-dashed border-itc-green/40 bg-itc-green/5 px-4 py-3 text-left transition-colors hover:border-itc-green"
    >
      <span className="font-serial text-sm font-bold tracking-wider text-slate-900 dark:text-white sm:text-base">
        {code}
      </span>
      <span className="flex flex-shrink-0 items-center gap-1.5 text-sm font-semibold text-itc-basil dark:text-emerald-400">
        {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
        {copied ? 'Copied' : 'Copy'}
      </span>
    </button>
  );
};

const PerkCard = ({ partner, benefit, claim, onClaim, claiming, error }) => (
  <motion.div
    variants={fadeRise}
    className="slab flex flex-col p-6"
  >
    <div className="mb-4 flex items-start justify-between gap-4">
      <div>
        <span className="type-poster text-5xl text-itc-basil dark:text-emerald-400">
          {benefit.discount}
        </span>
        <h3 className="mt-3 text-lg font-bold leading-tight text-slate-900 dark:text-white">
          {benefit.title}
        </h3>
      </div>
      <span
        title={benefit.eligibility}
        className="flex flex-shrink-0 items-center gap-1.5 rounded-full border-2 border-slate-900 px-2.5 py-1 text-sm font-medium text-slate-600 dark:border-slate-500 dark:text-slate-300"
      >
        {benefit.oneTime ? <Ticket className="h-3.5 w-3.5" /> : <Repeat className="h-3.5 w-3.5" />}
        {benefit.oneTime ? 'One-time' : 'Reusable'}
      </span>
    </div>

    <p className="text-sm leading-relaxed text-slate-700 dark:text-slate-300">{benefit.details}</p>
    <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">{benefit.eligibility}</p>

    <div className="mt-5 border-t-2 border-slate-900 pt-5 dark:border-slate-500">
      {claim ? (
        <>
          <CodeBlock code={claim.code} />
          {claim.status === 'redeemed' ? (
            <p className="mt-2.5 flex items-start gap-1.5 text-sm text-slate-600 dark:text-slate-300">
              <Check className="mt-0.5 h-3.5 w-3.5 flex-shrink-0" />
              Marked as used by {partner.shortName}
              {claim.redeemedAt ? ` on ${new Date(claim.redeemedAt).toLocaleDateString()}` : ''}.
            </p>
          ) : (
            <p className="mt-2.5 flex items-start gap-1.5 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
              <ShieldCheck className="mt-0.5 h-3.5 w-3.5 flex-shrink-0 text-itc-basil dark:text-emerald-400" />
              {benefit.howTo}
            </p>
          )}
        </>
      ) : (
        <>
          <button
            onClick={() => onClaim(benefit.id)}
            disabled={claiming}
            className="btn-ink w-full"
          >
            {claiming ? <Loader2 className="h-4 w-4 animate-spin" /> : <Ticket className="h-4 w-4" />}
            Unlock my code
          </button>
          <p className="mt-2.5 text-sm leading-relaxed text-slate-600 dark:text-slate-400">
            {partner.shortName} will see your name, member number, and a masked version of your email
            when they check the code — nothing else.
          </p>
        </>
      )}

      {error && (
        <p className="mt-2.5 flex items-center gap-1.5 text-sm text-red-500">
          <AlertCircle className="h-3.5 w-3.5 flex-shrink-0" /> {error}
        </p>
      )}
    </div>
  </motion.div>
);

const CommunityPerks = () => {
  // The catalog ships with the bundle, so the page paints before the API answers;
  // the request only decides whether codes are shown.
  const [memberView, setMemberView] = useState(null); // null = still checking
  const [claims, setClaims] = useState({});
  const [claiming, setClaiming] = useState(null);
  const [errors, setErrors] = useState({});

  useEffect(() => {
    const load = async () => {
      try {
        const hadSession = !!getCommunitySession();
        const response = await fetch(`${API_URL}/api/partners/list`, { headers: memberAuthHeaders() });
        const payload = await response.json();
        if (!payload.success) {
          setMemberView(false);
          return;
        }
        // Session was revoked or expired server-side — drop the stale token.
        if (hadSession && !payload.memberView) clearMemberSession();
        setMemberView(!!payload.memberView);
        setClaims(Object.fromEntries((payload.claims || []).map((claim) => [claim.benefitId, claim])));
      } catch (err) {
        console.error('Failed to load partner benefits:', err);
        setMemberView(false);
      }
    };
    load();
  }, []);

  const handleClaim = async (benefitId) => {
    if (claiming) return;
    setClaiming(benefitId);
    setErrors((prev) => ({ ...prev, [benefitId]: '' }));
    try {
      const response = await fetch(`${API_URL}/api/partners/claim`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...memberAuthHeaders() },
        body: JSON.stringify({ benefitId }),
      });
      const payload = await response.json();
      if (!response.ok || !payload.success) throw new Error(payload.message || 'Something went wrong.');
      setClaims((prev) => ({ ...prev, [benefitId]: payload.claim }));
    } catch (err) {
      setErrors((prev) => ({ ...prev, [benefitId]: err.message || 'Something went wrong.' }));
    } finally {
      setClaiming(null);
    }
  };

  const partners = perkPartners();
  const perkCount = partners.reduce((total, partner) => total + activeBenefits(partner).length, 0);

  return (
    <Page
      tone="yellow"
      dish="cannoli"
      title="Your perk codes"
      lead={`${perkCount} offer${perkCount === 1 ? '' : 's'} from our partners, reserved for members of the club.`}
    >
      {memberView === false && (
        <Notice
          dish="caprese"
          title="Sign in to unlock your codes"
          actions={(
            <>
              <Link to="/community/manage" className="btn-ink">Member sign in</Link>
              <Link to="/community/join" className="btn-line">Apply to join</Link>
            </>
          )}
        >
          Codes are tied to your member profile. Sign in with your email, no password needed. Not a member yet?
          Apply to join and the perks come with it. You can also{' '}
          <Link to="/partners" className="font-semibold underline underline-offset-4">see who our partners are</Link> first.
        </Notice>
      )}

        {memberView && partners.map((partner) => (
          <section key={partner.slug} className="mb-12">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-4">
                <PartnerLogo partner={partner} className="px-4 py-3" imageClassName="max-h-7" />
                <div>
                  <h2 className="font-bold leading-tight text-slate-900 dark:text-white">{partner.name}</h2>
                  <Link
                    to={`/partners/${partner.slug}`}
                    className="text-sm font-medium text-itc-basil dark:text-emerald-400 hover:underline"
                  >
                    About this partner
                  </Link>
                </div>
              </div>
              <a
                href={partner.url}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-itc-green dark:text-slate-300"
              >
                {partner.url.replace(/^https?:\/\//, '')} <ExternalLink className="h-3.5 w-3.5" />
              </a>
            </div>

            <motion.div
              variants={staggerContainer(0.1)}
              initial="hidden"
              whileInView="show"
              viewport={VIEWPORT}
              className="grid gap-4 md:grid-cols-2"
            >
              {activeBenefits(partner).map((benefit) => (
                <PerkCard
                  key={benefit.id}
                  partner={partner}
                  benefit={benefit}
                  claim={claims[benefit.id]}
                  onClaim={handleClaim}
                  claiming={claiming === benefit.id}
                  error={errors[benefit.id]}
                />
              ))}
            </motion.div>
          </section>
        ))}

        <p className="mt-10">
          A code not working?{' '}
          <a href="mailto:ciao@italiantechclubnyc.com" className="font-medium text-itc-basil dark:text-emerald-400 hover:underline">
            ciao@italiantechclubnyc.com
          </a>
        </p>
    </Page>
  );
};

export default CommunityPerks;
