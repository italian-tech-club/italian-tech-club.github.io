import React from 'react';
import { motion } from 'framer-motion';
import { Link } from 'react-router-dom';
import PartnerLogo from './PartnerLogo';
import { activeBenefits } from '../data/partners';
import { fadeRise } from '../lib/motion';

// One partner, one shape — on the homepage and on /partners alike. Uniform tile
// regardless of what they carry: the wall has to read as a set, not a ranking.
// Perks and open access both surface as highlights, so a code-based partner and
// an events partner sit side by side without either looking half-empty.
const PartnerCard = ({ partner, fill = false }) => {
  const perks = activeBenefits(partner);
  const highlights = [
    ...perks.map((benefit) => ({ key: benefit.id, text: `${benefit.discount} · ${benefit.title}` })),
    ...(partner.access || []).map((item) => ({ key: item.title, text: item.title })),
  ];
  const detailPath = `/partners/${partner.slug}`;
  // One outbound action per card: the partner's signup when they have one,
  // otherwise their site.
  const action = partner.signup
    ? { label: partner.signup.shortLabel || partner.signup.label, href: partner.signup.url }
    : { label: 'Website', href: partner.url };

  return (
    <motion.div
      variants={fadeRise}
      className={fill ? 'h-full' : 'w-full sm:w-[calc(50%-0.5rem)] lg:w-[calc(33.333%-0.75rem)]'}
    >
      <div className="flex h-full flex-col">
        <Link to={detailPath} tabIndex={-1} aria-hidden="true">
          <PartnerLogo partner={partner} className="h-44 border-2 !border-slate-900 dark:!border-slate-500" imageClassName="max-h-14" />
        </Link>
        <div className="flex flex-1 flex-col pt-5">
          <h3 className="text-xl font-bold leading-tight">
            <Link to={detailPath} className="underline-offset-4 hover:underline">
              {partner.name}
            </Link>
          </h3>
          {partner.location && <p className="mt-1.5 text-slate-700 dark:text-slate-300">{partner.location}</p>}

          <ul className="mt-5 flex-1 border-t-2 border-slate-900 dark:border-slate-500">
            {highlights.map(({ key, text }) => (
              <li key={key} className="border-b-2 border-slate-900 py-2.5 dark:border-slate-500">{text}</li>
            ))}
          </ul>

          <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
            <Link to={detailPath} className="font-semibold underline underline-offset-4">
              {perks.length > 0
                ? `${perks.length} member perk${perks.length === 1 ? '' : 's'}`
                : 'Events and access'}
            </Link>
            <a
              href={action.href}
              target="_blank"
              rel="noopener noreferrer"
              className="btn-ink btn-small dark:!bg-white dark:!text-slate-900"
            >
              {action.label}
            </a>
          </div>
        </div>
      </div>
    </motion.div>
  );
};

export default PartnerCard;
