import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, BadgeCheck, Ban, HelpCircle, MapPin, Briefcase, Wallet, MessageSquareText, Check, Gift } from 'lucide-react';
import ThemeToggle from './ThemeToggle';
import {
  VISA_OPTIONS, VISA_FRIENDLY, WORKPLACE_OPTIONS, TYPE_OPTIONS, SENIORITY_OPTIONS, RELATION_OPTIONS,
  labelOf, formatSalary, postedAgo,
} from '../lib/jobOptions';

// Pieces shared by the job board, the post form's live preview and the admin
// tab, so a post looks the same everywhere it appears.

const MARK_TONES = [
  'from-itc-green to-emerald-700',
  'from-itc-red to-rose-700',
  'from-sky-500 to-indigo-700',
  'from-amber-500 to-orange-700',
  'from-violet-500 to-fuchsia-700',
  'from-slate-600 to-slate-900',
];

const hashOf = (value) => [...String(value)].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);

const MARK_SIZES = {
  sm: 'h-10 w-10 rounded-xl text-sm',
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
      <div aria-hidden="true" className={`flex-shrink-0 overflow-hidden bg-white shadow-sm ring-1 ring-slate-900/10 dark:ring-white/10 ${MARK_SIZES[size]}`}>
        <img src={logo} alt="" onError={() => setBroken(true)} className="h-full w-full object-cover" />
      </div>
    );
  }
  const initials = name.trim().split(/\s+/).slice(0, 2).map((word) => word[0]).join('').toUpperCase() || '?';
  return (
    <div
      aria-hidden="true"
      className={`flex flex-shrink-0 select-none items-center justify-center bg-gradient-to-br font-display font-bold text-white shadow-sm ${MARK_TONES[hashOf(name.toLowerCase()) % MARK_TONES.length]} ${MARK_SIZES[size]}`}
    >
      {initials}
    </div>
  );
};

const VISA_TONE = {
  friendly: 'border-itc-green/25 bg-itc-green/10 text-emerald-800 dark:text-emerald-300',
  none: 'border-slate-200 bg-slate-100 text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300',
  unsure: 'border-amber-300/60 bg-amber-50 text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300',
};

/** One visa tag. Always icon + words, never color alone. */
export const VisaBadge = ({ value }) => {
  const friendly = VISA_FRIENDLY.includes(value);
  const tone = friendly ? 'friendly' : value === 'none' ? 'none' : 'unsure';
  const Icon = friendly ? BadgeCheck : value === 'none' ? Ban : HelpCircle;
  return (
    <span className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full border px-2 py-0.5 text-xs font-semibold ${VISA_TONE[tone]}`}>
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
          className="inline-flex items-center rounded-full border border-slate-200 px-2 py-0.5 text-xs font-semibold text-slate-500 dark:border-slate-700 dark:text-slate-400"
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
    <ul className={`flex flex-wrap gap-x-4 gap-y-1.5 text-sm text-slate-600 dark:text-slate-400 ${className}`}>
      {facts.map(({ icon: Icon, text, label }) => (
        <li key={label} className="flex items-center gap-1.5">
          <Icon className="h-4 w-4 flex-shrink-0 text-slate-400" aria-hidden="true" />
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
    <span aria-hidden="true" className={`flex flex-shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-itc-green to-emerald-700 font-bold text-white ${className}`}>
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
  <span className="inline-flex min-w-0 max-w-full items-center gap-1 rounded-full border border-amber-300 bg-amber-50 px-2 py-0.5 text-xs font-semibold text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300">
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
          <h3 className={`text-base font-bold leading-snug [overflow-wrap:anywhere] ${job.title ? 'text-slate-900 dark:text-white' : 'text-slate-400'}`}>
            {job.title || 'Job title'}
          </h3>
          {!preview && job.live && isNew(job) && (
            <span className="mt-0.5 flex-shrink-0 rounded-full bg-itc-red px-2 py-0.5 text-[11px] font-bold uppercase tracking-wide text-white">New</span>
          )}
          {!preview && !job.live && (
            <span className="mt-0.5 flex-shrink-0 rounded-full bg-slate-200 px-2 py-0.5 text-[11px] font-bold uppercase tracking-wide text-slate-600 dark:bg-slate-800 dark:text-slate-300">
              {job.status === 'removed' ? 'Taken down' : job.status === 'closed' ? 'Filled' : 'Expired'}
            </span>
          )}
        </div>
        <p className={`mt-0.5 text-sm [overflow-wrap:anywhere] ${job.company ? 'font-medium text-slate-700 dark:text-slate-300' : 'text-slate-400'}`}>
          {job.company || 'Company'}
          {job.location && <span className="font-normal text-slate-500 dark:text-slate-400"> · {job.location}</span>}
          {job.workplace && <span className="font-normal text-slate-500 dark:text-slate-400"> · {labelOf(WORKPLACE_OPTIONS, job.workplace)}</span>}
        </p>
        {(job.visa?.length > 0 || job.referralBonus) && (
          <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
            <VisaBadges visa={job.visa} limit={3} />
            {job.referralBonus && <ReferralChip text={job.referralBonus} />}
          </div>
        )}
        <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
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
            <span className="flex items-center gap-1 font-medium text-itc-green">
              <Check className="h-3.5 w-3.5" aria-hidden="true" /> Asked
            </span>
          )}
          {job.mine && job.askCount > 0 && (
            <span className="flex items-center gap-1 font-medium text-itc-green">
              <MessageSquareText className="h-3.5 w-3.5" aria-hidden="true" /> {job.askCount} asked
            </span>
          )}
        </div>
      </div>
    </>
  );

  const base = 'group relative flex gap-4 rounded-2xl border p-4 transition-[border-color,box-shadow,background-color] duration-200 sm:p-5';
  if (preview) {
    return <div className={`${base} border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900`}>{body}</div>;
  }
  return (
    <Link
      to={to}
      preventScrollReset
      aria-current={selected ? 'true' : undefined}
      className={`${base} cursor-pointer ${
        selected
          ? 'border-itc-green bg-white shadow-md ring-1 ring-itc-green dark:bg-slate-900'
          : 'border-slate-200 bg-white hover:border-slate-300 hover:shadow-md dark:border-slate-800 dark:bg-slate-900 dark:hover:border-slate-700'
      }`}
    >
      {body}
    </Link>
  );
};

/** Placeholder rows while the board loads, sized like real rows so nothing jumps. */
export const JobRowSkeleton = () => (
  <div className="flex gap-4 rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900 sm:p-5" aria-hidden="true">
    <div className="h-12 w-12 flex-shrink-0 animate-pulse rounded-xl bg-slate-200 dark:bg-slate-800" />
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

/**
 * The frame every job board page sits in: back pill, theme toggle and the
 * tricolor glow the community pages share. `overflow-x-clip`, not hidden, so
 * the board's sticky detail pane still sticks.
 */
export const JobsPageShell = ({ back, children }) => (
  <div className="relative min-h-screen overflow-x-clip bg-slate-50 transition-colors duration-300 dark:bg-slate-950">
    <a
      href="#main"
      className="sr-only z-50 rounded-full bg-itc-green px-4 py-2 font-semibold text-white focus:not-sr-only focus:fixed focus:left-4 focus:top-4"
    >
      Skip to content
    </a>
    <div className="absolute left-4 right-4 top-5 z-20 flex items-center justify-between sm:left-6 sm:right-6 sm:top-6">
      <Link
        to={back.to}
        className="flex min-h-[44px] items-center gap-2 rounded-full border border-slate-200 bg-white/80 py-2.5 pl-3 pr-5 text-sm font-medium text-slate-600 shadow-sm backdrop-blur-sm transition-[color,box-shadow] hover:text-itc-green hover:shadow-md dark:border-slate-800 dark:bg-slate-900/80 dark:text-slate-400 dark:hover:text-itc-green"
      >
        <ArrowLeft className="h-4 w-4" aria-hidden="true" /> {back.label}
      </Link>
      <ThemeToggle className="shadow-sm hover:shadow-md" />
    </div>
    <div className="pointer-events-none absolute inset-0 z-0 overflow-hidden" aria-hidden="true">
      <div className="absolute -left-40 -top-40 h-[40rem] w-[40rem] rounded-full bg-itc-green/8 blur-3xl dark:bg-itc-green/10" />
      <div className="absolute -right-40 top-1/4 h-[40rem] w-[40rem] rounded-full bg-itc-red/8 blur-3xl dark:bg-itc-red/10" />
    </div>
    <main id="main" className="relative z-10 mx-auto max-w-7xl px-4 pb-20 pt-24 sm:px-6 sm:pt-28">
      {children}
    </main>
  </div>
);
