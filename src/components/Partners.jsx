import React from 'react';
import { Link } from 'react-router-dom';
import Page from './Page';
import PartnerCard from './PartnerCard';
import { listedPartners, perkPartners } from '../data/partners';
import { getCommunitySession } from '../lib/memberSession';

// Only code-based perks need explaining; open access is just a link.
const HOW_CODES_WORK = [
  'Join the community',
  'Unlock your personal code',
  'The partner checks it against our roster',
];

const Partners = () => {
  const partners = listedPartners();
  const hasCodePerks = perkPartners().length > 0;
  // Local token only — no request. A stale one just means the perks page asks
  // them to sign in again, which is the right place for that conversation.
  const signedIn = !!getCommunitySession();

  return (
    <Page
      tone="red"
      dish="caprese"
      title="The people we build with"
      lead="Organizations working alongside the club, and the perks, events and people they open up for our members."
    >
      <div className="grid gap-x-8 gap-y-14 sm:grid-cols-2 lg:grid-cols-3">
        {partners.map((partner) => <PartnerCard key={partner.slug} partner={partner} fill />)}
      </div>

      {/* Only shown when somebody has codes: open access is just a link. */}
      {hasCodePerks && (
        <section className="panel mt-20">
          <h2 className="panel-title">How perk codes work</h2>
          <ol className="mt-8 grid gap-8 md:grid-cols-3">
            {HOW_CODES_WORK.map((step, index) => (
              <li key={step} className="flex items-baseline gap-4 text-lg font-semibold">
                <span className="type-poster text-6xl text-itc-red">{index + 1}</span> {step}
              </li>
            ))}
          </ol>
        </section>
      )}

      {/* Join CTA: the whole point of this page for a visitor */}
      <section className="mt-20 bg-[#ffd23f] p-8 text-slate-900 sm:p-12">
        <h2 className="type-poster max-w-3xl text-5xl md:text-7xl">Membership opens every door</h2>
        <p className="mt-6 max-w-xl text-lg leading-relaxed">
          {signedIn
            ? 'You are signed in, and your perk codes are waiting in the community area.'
            : 'Already one of us? Sign in with your email, no password needed. New here? Apply to join and every partner perk comes with it.'}
        </p>
        <div className="mt-8 flex flex-wrap gap-3">
          {signedIn ? (
            <Link to="/community/perks" className="btn-ink">See my perk codes</Link>
          ) : (
            <>
              <Link to="/community/join" className="btn-ink">Apply to join</Link>
              <Link to="/community/manage" className="btn-line">Member sign in</Link>
            </>
          )}
        </div>
      </section>

      <p className="mt-10">
        Want to partner with the club?{' '}
        <a href="mailto:ciao@italiantechclubnyc.com" className="font-semibold underline underline-offset-4">ciao@italiantechclubnyc.com</a>
      </p>
    </Page>
  );
};

export default Partners;
