import React from 'react';
import { Link, useParams } from 'react-router-dom';
import { Repeat, Ticket } from 'lucide-react';
import Page from './Page';
import NotFound from './NotFound';
import PartnerLogo from './PartnerLogo';
import { findPartner, activeBenefits } from '../data/partners';
import { getCommunitySession } from '../lib/memberSession';

// A partner's own page — shareable, so we can send a partner the URL of the page
// about them. Describes the perks and open access; the codes themselves live
// behind the member wall at /community/perks.
const PartnerDetail = () => {
  const { slug } = useParams();
  const partner = findPartner(slug);
  const signedIn = !!getCommunitySession();

  if (!partner) return <NotFound />;

  const benefits = activeBenefits(partner);
  const access = partner.access || [];

  return (
    <Page
      tone="red"
      back={{ to: '/partners', label: 'All partners' }}
      title={partner.name}
      lead={(
        <>
          {partner.tagline && <p className="font-semibold">{partner.tagline}</p>}
          <p className="mt-2">{partner.blurb}</p>
        </>
      )}
      actions={<a href={partner.url} target="_blank" rel="noopener noreferrer" className="btn-white">Visit their site</a>}
    >
      <div className="grid gap-12 lg:grid-cols-[18rem_minmax(0,1fr)] lg:gap-16">
        <aside>
          <PartnerLogo partner={partner} className="h-44 border-2 !border-slate-900 dark:!border-slate-500" imageClassName="max-h-16" />
          <dl className="mt-6 space-y-4">
            {partner.location && <div><dt className="font-bold">Where</dt><dd>{partner.location}</dd></div>}
            {partner.partnerSince && <div><dt className="font-bold">Partner since</dt><dd>{partner.partnerSince}</dd></div>}
          </dl>
        </aside>

        <div className="space-y-16">
          {/* Open access: no code needed */}
          {access.length > 0 && (
            <section>
              <h2 className="panel-title mb-6">What {partner.shortName} opens up for the community</h2>
              <ul className="border-t-[3px] border-slate-900 dark:border-slate-300">
                {access.map((item) => (
                  <li key={item.title} className="grid gap-2 border-b-[3px] border-slate-900 py-6 dark:border-slate-300 md:grid-cols-[14rem_1fr] md:gap-8">
                    <h3 className="text-xl font-bold leading-tight">{item.title}</h3>
                    <p className="leading-relaxed text-slate-700 dark:text-slate-300">{item.details}</p>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {/* How to get in on it */}
          {partner.signup && (
            <section className="bg-[#ffd23f] p-8 text-slate-900 sm:p-10">
              <p className="max-w-xl text-xl font-semibold leading-snug">{partner.signup.blurb}</p>
              <a href={partner.signup.url} target="_blank" rel="noopener noreferrer" className="btn-ink mt-6">{partner.signup.label}</a>
            </section>
          )}

          {/* What they hold open for members */}
          {benefits.length > 0 && (
            <section>
              <h2 className="panel-title mb-6">What {partner.shortName} offers ITC members</h2>
              <ul className="border-t-[3px] border-slate-900 dark:border-slate-300">
                {benefits.map((benefit) => (
                  <li key={benefit.id} className="grid gap-3 border-b-[3px] border-slate-900 py-6 dark:border-slate-300 md:grid-cols-[14rem_1fr] md:gap-8">
                    <span className="type-poster text-5xl text-itc-basil dark:text-emerald-400">{benefit.discount}</span>
                    <div>
                      <h3 className="text-xl font-bold leading-tight">{benefit.title}</h3>
                      <p className="mt-2 leading-relaxed text-slate-700 dark:text-slate-300">{benefit.details}</p>
                      <p className="mt-3 flex items-center gap-2 font-semibold">
                        {benefit.oneTime ? <Ticket className="h-4 w-4" /> : <Repeat className="h-4 w-4" />}
                        {benefit.eligibility}
                      </p>
                    </div>
                  </li>
                ))}
              </ul>

              {/* Route to the codes */}
              <div className="mt-12 bg-[#ffd23f] p-8 text-slate-900 sm:p-10">
                <p className="max-w-xl text-xl font-semibold leading-snug">
                  {signedIn
                    ? `Your personal ${partner.shortName} codes are in the community area. Send one over when you sign up and they'll confirm you're a current ITC member.`
                    : `These are ITC member perks. Join the community and you get a personal code for each one, which ${partner.shortName} checks against our roster.`}
                </p>
                <div className="mt-6 flex flex-wrap gap-3">
                  <Link to={signedIn ? '/community/perks' : '/community/join'} className="btn-ink">
                    {signedIn ? 'See my perk codes' : 'Apply to join'}
                  </Link>
                  {!signedIn && <Link to="/community/manage" className="btn-line">Member sign in</Link>}
                </div>
              </div>
            </section>
          )}
        </div>
      </div>
    </Page>
  );
};

export default PartnerDetail;
