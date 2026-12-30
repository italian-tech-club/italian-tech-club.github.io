import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { BadgeCheck, Ban, HelpCircle, MapPin, Briefcase, Wallet, MessageSquareText, Check, Gift } from 'lucide-react';
import Page from './Page';
import {
  VISA_OPTIONS, VISA_FRIENDLY, WORKPLACE_OPTIONS, TYPE_OPTIONS, SENIORITY_OPTIONS, RELATION_OPTIONS,
  labelOf, formatSalary, postedAgo,
} from '../lib/jobOptions';

// Pieces shared by the job board, the post form's live preview and the admin
// tab, so a post looks the same everywhere it appears.

const MARK_TONES = ['bg-itc-basil text-white', 'bg-itc-red text-white', 'bg-[#ffd23f] text-slate-900', 'bg-[#ff8a2a] text-slate-900', 'bg-slate-900 text-white'];

const hashOf = (value) => [...String(value)].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);

// Rounded like an app icon: many logos carry those corners in the image, and a
// square box would show white around them.
const MARK_SIZES = {
  sm: 'h-10 w-10 rounded-[10px] text-sm',
  md: 'h-12 w-12 rounded-xl text-base',
  lg: 'h-16 w-16 rounded-2xl text-xl',
};

/**
 * The poster's uploaded logo, or a monogram without one. Logos are stored with
 * the post, already squared (see logoImage.js); nothing is fetched from a
 * favicon service, which would learn who views which post.
 */
export const CompanyMark = ({ name = '', size = 'md', logo = '' }) => {
  const [broken, setBroken] = useState(false);
  if (logo && !broken) {
    return (
      <div aria-hidden="true" className={`flex-shrink-0 overflow-hidden bg-white ring-1 ring-slate-900/10 dark:ring-white/10 ${MARK_SIZES[size]}`}>
        <img src={logo} alt="" onError={() => setBroken(true)} className="h-full w-full object-cover" />
      </div>
    );
  }
  const initials = name.trim().split(/\s+/).slice(0, 2).map((word) => word[0]).join('').toUpperCase() || '?';
  return (
    <div
      aria-hidden="true"
      className={`flex flex-shrink-0 select-none items-center justify-center type-poster ${MARK_TONES[hashOf(name.toLowerCase()) % MARK_TONES.length]} ${MARK_SIZES[size]}`}
    >
      {initials}
    </div>
  );
};

const VISA_TONE = {
  friendly: 'bg-itc-basil text-white',
  none: 'bg-slate-200 text-slate-800 dark:bg-slate-700 dark:text-slate-100',
  unsure: 'bg-[#ffd23f] text-slate-900',
};

/** One visa tag. Always icon + words, never color alone. */
export const VisaBadge = ({ value }) => {
  const friendly = VISA_FRIENDLY.includes(value);
  const tone = friendly ? 'friendly' : value === 'none' ? 'none' : 'unsure';
  const Icon = friendly ? BadgeCheck : value === 'none' ? Ban : HelpCircle;
  return (
    <span className={`inline-flex items-center gap-1 whitespace-nowrap px-2 py-1 text-xs font-semibold ${VISA_TONE[tone]}`}>
      <Icon className="h-3.5 w-3.5 flex-shrink-0" aria-hidden="true" />
      {labelOf(VISA_OPTIONS, value)}
    </span>
  );
};

export const VisaBadges = ({ visa = [], limit = Infinity, className = '' }) => {
  if (!visa.length) return null;
  const shown = visa.slice(0, limit);
  const rest = visa.slice(limit);
  return (
    <div className={`flex flex-wrap gap-1.5 ${className}`}>
      {shown.map((value) => <VisaBadge key={value} value={value} />)}
      {rest.length > 0 && (
        <span
          title={rest.map((value) => labelOf(VISA_OPTIONS, value)).join(', ')}
          className="inline-flex items-center px-1 py-1 text-xs font-bold"
        >
          +{rest.length}<span className="sr-only"> more: {rest.map((value) => labelOf(VISA_OPTIONS, value)).join(', ')}</span>
        </span>
      )}
    </div>
  );
};

/** Location, workplace, contract and pay as one row of icon + text facts. */
export const JobFacts = ({ job, className = '' }) => {
  const where = [job.location, labelOf(WORKPLACE_OPTIONS, job.workplace)].filter(Boolean).join(' · ');
  const kind = [labelOf(TYPE_OPTIONS, job.employmentType), job.seniority && labelOf(SENIORITY_OPTIONS, job.seniority)].filter(Boolean).join(' · ');
  const pay = formatSalary(job.salaryMin, job.salaryMax);
  const facts = [
    where && { icon: MapPin, text: where, label: 'Location' },
    kind && { icon: Briefcase, text: kind, label: 'Contract' },
    pay && { icon: Wallet, text: pay, label: 'Pay per year' },
  ].filter(Boolean);
  return (
    <ul className={`flex flex-wrap gap-x-4 gap-y-1.5 text-sm text-slate-700 dark:text-slate-300 ${className}`}>
      {facts.map(({ icon: Icon, text, label }) => (
        <li key={label} className="flex items-center gap-1.5">
          <Icon className="h-4 w-4 flex-shrink-0 text-slate-600 dark:text-slate-300" aria-hidden="true" />
          <span className="sr-only">{label}: </span>
          <span className={label === 'Pay per year' ? 'font-semibold tabular-nums text-slate-800 dark:text-slate-200' : ''}>{text}</span>
        </li>
      ))}
    </ul>
  );
};

const initialsOf = (person) => `${person?.firstName?.[0] || ''}${person?.lastName?.[0] || ''}`.toUpperCase();

export const PersonAvatar = ({ person, className = 'h-6 w-6 text-[10px]' }) => (
  person?.profilePic ? (
    <img src={person.profilePic} alt="" loading="lazy" className={`flex-shrink-0 rounded-full object-cover ${className}`} />
  ) : (
    <span aria-hidden="true" className={`flex flex-shrink-0 items-center justify-center rounded-full bg-itc-basil font-bold text-white ${className}`}>
      {initialsOf(person)}
    </span>
  )
);

export const relationShort = (relation) => labelOf(RELATION_OPTIONS, relation, 'short');

const isNew = (job) => Date.now() - new Date(job.createdAt) < 3 * 86400000;

/**
 * A post in the list. A link, not a button: selecting a post changes the URL
 * (?job=), so it can be shared, bookmarked and reached with Back.
 */
// "$250" reads as "$250 referral bonus"; anything longer keeps its own words.
const bonusLabel = (text) => (/^\$?\d[\d,.]*k?$/i.test(text) ? `${text} referral bonus` : `Referral bonus: ${text}`);

export const ReferralChip = ({ text }) => (
  <span className="inline-flex min-w-0 max-w-full items-center gap-1 bg-[#ff8a2a] px-2 py-1 text-xs font-semibold text-slate-900">
    <Gift className="h-3 w-3 flex-shrink-0" aria-hidden="true" />
    <span className="truncate">{bonusLabel(text)}</span>
  </span>
);

export const JobRow = ({ job, to, selected = false, preview = false }) => {
  const body = (
    <>
      <CompanyMark name={job.company || job.title} logo={job.companyLogo} />
      <div className="min-w-0 flex-1">
        <div className="flex items-start justify-between gap-3">
          <h3 className={`text-lg font-bold leading-snug [overflow-wrap:anywhere] ${job.title ? 'text-slate-900 dark:text-white' : 'text-slate-600'}`}>
            {job.title || 'Job title'}
          </h3>
          {!preview && job.live && isNew(job) && (
            <span className="mt-0.5 flex-shrink-0 rounded-full bg-itc-red px-2 py-0.5 text-[11px] font-bold text-white">New</span>
          )}
          {!preview && !job.live && (
            <span className="mt-0.5 flex-shrink-0 rounded-full bg-slate-200 px-2 py-0.5 text-[11px] font-bold text-slate-700 dark:bg-slate-800 dark:text-slate-300">
              {job.status === 'removed' ? 'Taken down' : job.status === 'closed' ? 'Filled' : 'Expired'}
            </span>
          )}
        </div>
        <p className={`mt-0.5 text-sm [overflow-wrap:anywhere] ${job.company ? 'font-medium text-slate-700 dark:text-slate-300' : 'text-slate-600'}`}>
          {job.company || 'Company'}
          {job.location && <span className="font-normal text-slate-600 dark:text-slate-300"> · {job.location}</span>}
          {job.workplace && <span className="font-normal text-slate-600 dark:text-slate-300"> · {labelOf(WORKPLACE_OPTIONS, job.workplace)}</span>}
        </p>
        {(job.visa?.length > 0 || job.referralBonus) && (
          <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
            <VisaBadges visa={job.visa} limit={3} />
            {job.referralBonus && <ReferralChip text={job.referralBonus} />}
          </div>
        )}
        <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-slate-600 dark:text-slate-300">
          {formatSalary(job.salaryMin, job.salaryMax) && (
            <span className="font-semibold tabular-nums text-slate-700 dark:text-slate-300">{formatSalary(job.salaryMin, job.salaryMax)}</span>
          )}
          {job.poster && (
            <span className="flex items-center gap-1.5">
              <PersonAvatar person={job.poster} className="h-5 w-5 text-[9px]" />
              {job.mine ? 'Your post' : `${job.poster.firstName} · ${relationShort(job.relation)}`}
            </span>
          )}
          {job.createdAt && <span>{postedAgo(job.createdAt)}</span>}
          {job.asked && (
            <span className="flex items-center gap-1 font-medium text-itc-basil dark:text-emerald-400">
              <Check className="h-3.5 w-3.5" aria-hidden="true" /> Asked
            </span>
          )}
          {job.mine && job.askCount > 0 && (
            <span className="flex items-center gap-1 font-medium text-itc-basil dark:text-emerald-400">
              <MessageSquareText className="h-3.5 w-3.5" aria-hidden="true" /> {job.askCount} asked
            </span>
          )}
        </div>
      </div>
    </>
  );

  const base = 'group relative flex gap-4 border-b-[3px] border-slate-900 p-4 transition-colors duration-200 dark:border-slate-300 sm:p-5';
  if (preview) {
    return <div className={`${base} border-t-[3px]`}>{body}</div>;
  }
  return (
    <Link
      to={to}
      preventScrollReset
      aria-current={selected ? 'true' : undefined}
      className={`${base} cursor-pointer ${
        selected
          ? 'bg-[#ffd23f]/40 dark:bg-slate-800'
          : 'hover:bg-slate-100 dark:hover:bg-slate-900'
      }`}
    >
      {body}
    </Link>
  );
};

/** Placeholder rows while the board loads, sized like real rows so nothing jumps. */
export const JobRowSkeleton = () => (
  <div className="flex gap-4 border-b-[3px] border-slate-900 p-4 dark:border-slate-300 sm:p-5" aria-hidden="true">
    <div className="h-12 w-12 flex-shrink-0 animate-pulse bg-slate-200 dark:bg-slate-800" />
    <div className="flex-1 space-y-2.5 py-0.5">
      <div className="h-4 w-2/3 animate-pulse rounded bg-slate-200 dark:bg-slate-800" />
      <div className="h-3 w-1/2 animate-pulse rounded bg-slate-200 dark:bg-slate-800" />
      <div className="flex gap-1.5 pt-1">
        <div className="h-5 w-24 animate-pulse rounded-full bg-slate-200 dark:bg-slate-800" />
        <div className="h-5 w-20 animate-pulse rounded-full bg-slate-200 dark:bg-slate-800" />
      </div>
    </div>
  </div>
);

/** The frame every job board page sits in. */
export const JobsPageShell = ({ back, children, ...page }) => (
  <Page tone="yellow" back={back} {...page}>{children}</Page>
);
