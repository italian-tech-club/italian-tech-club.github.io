import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Link, Navigate, useParams, useSearchParams } from 'react-router-dom';
import {
  AlertCircle, ArrowLeft, Briefcase, CalendarClock, Check, CheckCircle2, ExternalLink, Gift, Link2,
  Linkedin, Loader2, Lock, MessageSquareText, Pencil, Plus, RefreshCw, RotateCcw, Search, Send, ShieldCheck,
  SlidersHorizontal, Eye, Paperclip,
} from 'lucide-react';
import { Notice } from './Page';
import ConfirmButton from './ConfirmButton';
import {
  CompanyMark, JobFacts, JobRow, JobRowSkeleton, JobsPageShell, PersonAvatar, VisaBadge, VisaBadges, relationShort,
} from './JobBits';
import {
  CATEGORY_OPTIONS, VISA_OPTIONS, VISA_FRIENDLY, WORKPLACE_OPTIONS, JOB_LIMITS, labelOf, daysLeft, postedAgo, normalizeUrl, byRelevance,
} from '../lib/jobOptions';
import { getCommunitySession, clearMemberSession } from '../lib/memberSession';
import { jobsApi, markJobsSeen } from '../lib/jobsClient';
import { copyText } from '../utils/clipboard';
import { EASE } from '../lib/motion';

// Only the tags that open a role to someone on a visa are filters: nobody
// searches for "no sponsorship".
const FILTER_VISA = VISA_OPTIONS.filter((option) => VISA_FRIENDLY.includes(option.value));
const isVisaFriendly = (job) => job.visa.some((value) => VISA_FRIENDLY.includes(value));
const byNewest = (a, b) => new Date(b.createdAt) - new Date(a.createdAt);

const PRIMARY_BUTTON = 'btn-ink btn-small';
const SECONDARY_BUTTON = 'btn-line btn-small';

function useMediaQuery(query) {
  const [matches, setMatches] = useState(() => typeof window !== 'undefined' && window.matchMedia(query).matches);
  useEffect(() => {
    const list = window.matchMedia(query);
    const onChange = () => setMatches(list.matches);
    onChange();
    list.addEventListener('change', onChange);
    return () => list.removeEventListener('change', onChange);
  }, [query]);
  return matches;
}

const FilterChip = ({ pressed, onClick, title, children }) => (
  <button type="button" aria-pressed={pressed} title={title} onClick={onClick} className={`pick ${pressed ? 'pick-on' : ''}`}>
    {pressed && <Check className="h-4 w-4" aria-hidden="true" />}
    {children}
  </button>
);

const FilterSelect = ({ id, label, value, onChange, options, allLabel }) => (
  <div className="relative min-w-0 md:w-48 md:flex-shrink-0">
    <label htmlFor={id} className="sr-only">{label}</label>
    <select
      id={id}
      value={value}
      onChange={(event) => onChange(event.target.value)}
      className={`field h-12 cursor-pointer appearance-none !pr-10 ${value ? 'font-semibold' : ''}`}
    >
      <option value="">{allLabel}</option>
      {options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
    </select>
    <svg className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-600 dark:text-slate-300" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
      <path fillRule="evenodd" d="M5.23 7.21a.75.75 0 011.06.02L10 11.17l3.71-3.94a.75.75 0 111.08 1.04l-4.25 4.5a.75.75 0 01-1.08 0l-4.25-4.5a.75.75 0 01.02-1.06z" clipRule="evenodd" />
    </svg>
  </div>
);

// ---------------------------------------------------------------- detail pane

const CopyLinkButton = ({ id }) => {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    if (await copyText(`${window.location.origin}/community/jobs/${id}`)) {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };
  return (
    <button type="button" onClick={copy} className={SECONDARY_BUTTON}>
      {copied ? <Check className="h-4 w-4 text-itc-basil dark:text-emerald-400" aria-hidden="true" /> : <Link2 className="h-4 w-4" aria-hidden="true" />}
      <span aria-live="polite">{copied ? 'Link copied' : 'Copy link'}</span>
    </button>
  );
};

// The one line the member has to write themselves; it starts selected.
const FIT_LINE = '[One or two lines on why you fit this role]';

const draftAsk = (job, viewer) => {
  const role = [viewer?.profession, viewer?.company].filter(Boolean).join(' at ');
  const me = viewer?.firstName ? `I'm ${viewer.firstName}${role ? `, ${role}` : ''}, and ` : '';
  return [
    `Ciao ${job.poster?.firstName || ''},`.replace(' ,', ','),
    '',
    `${me}I'm interested in the ${job.title} role at ${job.company}.`,
    '',
    FIT_LINE,
    '',
    `Would you be open to a quick chat${job.relation === 'referrer' ? ' or a referral' : ''}?`,
    '',
    'Grazie,',
    viewer?.firstName || '',
  ].join('\n').trim();
};

// What the poster gets with every ask: the member's ITC profile.
const AttachedProfile = ({ viewer }) => {
  if (!viewer?.firstName) return null;
  const role = [viewer.profession, viewer.company].filter(Boolean).join(' at ');
  return (
    <div className="mt-3 flex items-center gap-3 border-2 border-slate-900 bg-white px-3 py-2.5 dark:border-slate-500 dark:bg-slate-900">
      <PersonAvatar person={viewer} className="h-9 w-9 text-xs" />
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-semibold text-slate-900 dark:text-white">
          {viewer.firstName} {viewer.lastName}
          {viewer.memberNumber ? <span className="ml-1.5 font-normal tabular-nums text-slate-600 dark:text-slate-300">#{String(viewer.memberNumber).padStart(3, '0')}</span> : null}
        </p>
        {role && <p className="truncate text-xs text-slate-600 dark:text-slate-300">{role}</p>}
      </div>
      <span className="inline-flex flex-shrink-0 items-center gap-1 rounded-full bg-itc-green/10 px-2.5 py-1 text-xs font-semibold text-emerald-800 dark:text-emerald-300">
        <Paperclip className="h-3 w-3" aria-hidden="true" /> ITC profile attached
      </span>
    </div>
  );
};

const AskComposer = ({ job, viewer, onSent, onCancel }) => {
  const [message, setMessage] = useState(() => draftAsk(job, viewer));
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const field = useRef(null);
  const first = job.poster?.firstName || 'the poster';

  // Focus with the fit line selected, so typing replaces it.
  const selectFitLine = () => {
    const el = field.current;
    if (!el) return;
    el.focus();
    const at = el.value.indexOf(FIT_LINE);
    if (at >= 0) el.setSelectionRange(at, at + FIT_LINE.length);
  };
  useEffect(selectFitLine, []); // eslint-disable-line react-hooks/exhaustive-deps

  const submit = async (event) => {
    event.preventDefault();
    if (sending) return;
    if (message.includes(FIT_LINE)) {
      setError('Replace the line in brackets with why you fit this role.');
      selectFitLine();
      return;
    }
    if (message.trim().length < JOB_LIMITS.askMin) {
      setError(`Write at least ${JOB_LIMITS.askMin} characters: who you are and why this role fits.`);
      field.current?.focus();
      return;
    }
    if (job.preview) {
      onSent(`Preview: this is where ${first} would get your message by email, with your ITC profile attached. Nothing was sent.`);
      return;
    }
    setSending(true);
    setError('');
    try {
      const payload = await jobsApi(`?id=${job._id}&op=ask`, { method: 'POST', body: { message } });
      onSent(payload.message);
    } catch (err) {
      setError(err.message);
    } finally {
      setSending(false);
    }
  };

  return (
    <motion.form
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.25, ease: EASE }}
      onSubmit={submit}
      onKeyDown={(event) => { if (event.key === 'Escape') onCancel(); }}
      className="mt-5 border-2 border-slate-900 bg-white p-4 dark:border-slate-500 dark:bg-slate-950 sm:p-5"
    >
      <label htmlFor="ask-message" className="text-sm font-semibold text-slate-900 dark:text-white">
        Message to {first}
      </label>
      <textarea
        id="ask-message"
        ref={field}
        rows={10}
        maxLength={JOB_LIMITS.askMax}
        value={message}
        onChange={(event) => { setMessage(event.target.value); if (error) setError(''); }}
        aria-invalid={!!error}
        aria-describedby="ask-help ask-count"
        className="field mt-2 resize-y"
      />
      <AttachedProfile viewer={viewer} />
      <div className="mt-2 flex items-start justify-between gap-4 text-xs text-slate-600 dark:text-slate-300">
        <p id="ask-help" className="flex items-start gap-1.5">
          <Lock className="mt-px h-3.5 w-3.5 flex-shrink-0" aria-hidden="true" />
          {first} gets this by email with your ITC profile and LinkedIn, and your address as Reply-To so they can answer you.
        </p>
        <span id="ask-count" className="flex-shrink-0 tabular-nums">{message.length}/{JOB_LIMITS.askMax}</span>
      </div>
      {error && (
        <p role="alert" className="mt-3 flex items-start gap-1.5 text-sm font-semibold text-itc-red dark:text-red-400">
          <AlertCircle className="mt-0.5 h-4 w-4 flex-shrink-0" aria-hidden="true" /> {error}
        </p>
      )}
      <div className="mt-4 flex flex-wrap gap-2">
        <button type="submit" disabled={sending} className={PRIMARY_BUTTON}>
          {sending ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Send className="h-4 w-4" aria-hidden="true" />}
          {sending ? 'Sending…' : `Send to ${first}`}
        </button>
        <button type="button" onClick={onCancel} className="min-h-[44px] rounded-full px-4 text-sm font-semibold text-slate-600 transition-colors hover:text-slate-900 dark:text-slate-300 dark:hover:text-white">
          Cancel
        </button>
      </div>
    </motion.form>
  );
};

const OwnerPanel = ({ job, onChange }) => {
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const left = daysLeft(job.expiresAt);

  const run = async (op) => {
    setBusy(op);
    setError('');
    try {
      const payload = await jobsApi(`?id=${job._id}&op=${op}`, { method: 'POST' });
      onChange(payload.job);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy('');
    }
  };

  const state = job.status === 'removed'
    ? 'An admin took this post down. Write to ciao@italiantechclubnyc.com if that looks wrong.'
    : job.status === 'closed'
      ? 'Marked filled. It is off the board and no one can message you about it.'
      : left === 0
        ? 'Expired and off the board. Renew it to bring it back for 30 days.'
        : `On the board for ${left} more day${left === 1 ? '' : 's'}.`;

  return (
    <div className="mt-6 border-2 border-slate-900 bg-white p-4 dark:border-slate-500 dark:bg-slate-950 sm:p-5">
      <p className="text-xs font-bold text-slate-600 dark:text-slate-300">Your post</p>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <div className="flex items-center gap-3">
          <MessageSquareText className="h-5 w-5 flex-shrink-0 text-itc-basil dark:text-emerald-400" aria-hidden="true" />
          <p className="text-sm text-slate-700 dark:text-slate-300">
            <span className="font-bold tabular-nums text-slate-900 dark:text-white">{job.askCount || 0}</span>{' '}
            member{job.askCount === 1 ? '' : 's'} asked about it
          </p>
        </div>
        <div className="flex items-center gap-3">
          <CalendarClock className="h-5 w-5 flex-shrink-0 text-itc-basil dark:text-emerald-400" aria-hidden="true" />
          <p className="text-sm text-slate-700 dark:text-slate-300">{state}</p>
        </div>
      </div>
      {job.status !== 'removed' && (
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <Link to={`/community/jobs/${job._id}/edit`} className={SECONDARY_BUTTON}>
            <Pencil className="h-4 w-4" aria-hidden="true" /> Edit
          </Link>
          {job.status === 'open' && left <= 7 && (
            <button type="button" onClick={() => run('renew')} disabled={!!busy} className={SECONDARY_BUTTON}>
              {busy === 'renew' ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <RefreshCw className="h-4 w-4" aria-hidden="true" />}
              Renew for 30 days
            </button>
          )}
          {job.status === 'open' && left > 0 && (
            <ConfirmButton
              question="Mark this role filled? It leaves the board."
              confirmLabel="Mark filled"
              tone="primary"
              disabled={!!busy}
              onConfirm={() => run('close')}
              className={SECONDARY_BUTTON}
            >
              {busy === 'close' ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <CheckCircle2 className="h-4 w-4" aria-hidden="true" />}
              Mark filled
            </ConfirmButton>
          )}
          {job.status === 'closed' && (
            <button type="button" onClick={() => run('reopen')} disabled={!!busy} className={SECONDARY_BUTTON}>
              {busy === 'reopen' ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <RotateCcw className="h-4 w-4" aria-hidden="true" />}
              Reopen
            </button>
          )}
        </div>
      )}
      {error && (
        <p role="alert" className="mt-3 flex items-start gap-1.5 text-sm font-semibold text-itc-red dark:text-red-400">
          <AlertCircle className="mt-0.5 h-4 w-4 flex-shrink-0" aria-hidden="true" /> {error}
        </p>
      )}
    </div>
  );
};

const VisaPanel = ({ visa }) => {
  const friendly = visa.some((value) => VISA_FRIENDLY.includes(value));
  return (
    <section
      aria-labelledby="visa-heading"
      className="border-2 border-slate-900 p-4 dark:border-slate-500 sm:p-5"
    >
      <h3 id="visa-heading" className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
        <ShieldCheck className={`h-4 w-4 ${friendly ? 'text-itc-basil dark:text-emerald-400' : 'text-slate-600'}`} aria-hidden="true" /> Visa
      </h3>
      <ul className="mt-3 space-y-3">
        {visa.map((value) => (
          <li key={value} className="flex flex-col items-start gap-1 sm:flex-row sm:items-center sm:gap-3">
            <VisaBadge value={value} />
            <span className="text-sm text-slate-700 dark:text-slate-300">{labelOf(VISA_OPTIONS, value, 'hint')}</span>
          </li>
        ))}
      </ul>
    </section>
  );
};

const PosterCard = ({ job }) => {
  const poster = job.poster;
  if (!poster) return null;
  const linkedIn = normalizeUrl(poster.linkedIn);
  return (
    <section aria-label="Posted by" className="flex items-center gap-4 border-2 border-slate-900 p-4 dark:border-slate-500">
      <PersonAvatar person={poster} className="h-12 w-12 text-sm" />
      <div className="min-w-0 flex-1">
        <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">Posted by</p>
        <p className="font-bold text-slate-900 dark:text-white">
          {poster.firstName} {poster.lastName}
          {poster.memberNumber != null && (
            <span className="ml-1.5 font-serial text-xs font-medium text-slate-600 dark:text-slate-300">#{String(poster.memberNumber).padStart(3, '0')}</span>
          )}
        </p>
        <p className="text-sm text-slate-700 [overflow-wrap:anywhere] dark:text-slate-300">
          {relationShort(job.relation)}
          {poster.profession && ` · ${poster.profession}`}
          {poster.company && ` at ${poster.company}`}
        </p>
      </div>
      {linkedIn && (
        <a
          href={linkedIn}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={`${poster.firstName} on LinkedIn`}
          className="flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-full border-2 border-slate-900 text-slate-600 transition-colors hover:border-itc-green hover:text-itc-green dark:border-slate-500 dark:text-slate-300"
        >
          <Linkedin className="h-5 w-5" aria-hidden="true" />
        </a>
      )}
    </section>
  );
};

const JobDetail = ({ job, viewer, backTo, onChange }) => {
  const [asking, setAsking] = useState(false);
  const [sent, setSent] = useState('');
  const first = job.poster?.firstName || 'the poster';
  const statusNote = !job.live && !job.mine && (
    job.status === 'closed' ? 'This role has been filled.' : 'This post has expired.'
  );

  return (
    <article aria-labelledby="job-title">
      <div className="p-5 sm:p-7">
        <Link to={backTo} preventScrollReset className="mb-5 inline-flex min-h-[44px] items-center gap-2 text-sm font-semibold text-slate-700 hover:text-itc-green dark:text-slate-300 lg:hidden">
          <ArrowLeft className="h-4 w-4" aria-hidden="true" /> All roles
        </Link>
        {statusNote && (
          <p className="mb-5 flex items-center gap-2 bg-slate-100 px-4 py-3 text-sm font-medium text-slate-700 dark:bg-slate-800 dark:text-slate-200">
            <AlertCircle className="h-4 w-4 flex-shrink-0" aria-hidden="true" /> {statusNote}
          </p>
        )}
        <div className="flex items-start gap-4">
          <CompanyMark name={job.company} logo={job.companyLogo} size="lg" />
          <div className="min-w-0">
            <h2 id="job-title" className="type-poster text-4xl [overflow-wrap:anywhere] sm:text-5xl">
              {job.title}
            </h2>
            <p className="mt-1 text-base font-medium text-slate-700 dark:text-slate-300">
              {job.companyUrl ? (
                <a href={job.companyUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 hover:text-itc-green hover:underline">
                  {job.company} <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                  <span className="sr-only">(company website, opens in a new tab)</span>
                </a>
              ) : job.company}
            </p>
            <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
              Posted {postedAgo(job.createdAt)} · {labelOf(CATEGORY_OPTIONS, job.category)}
            </p>
          </div>
        </div>
        <JobFacts job={job} className="mt-5" />

        {job.mine ? (
          <OwnerPanel job={job} onChange={onChange} />
        ) : (
          <>
            <div className="mt-6 flex flex-wrap gap-2">
              {job.live && !job.asked && !asking && (
                <button type="button" onClick={() => { setSent(''); setAsking(true); }} className={PRIMARY_BUTTON}>
                  <MessageSquareText className="h-4 w-4" aria-hidden="true" /> Ask {first} about this role
                </button>
              )}
              {job.asked && (
                <span className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-itc-green/10 px-5 text-sm font-semibold text-emerald-800 dark:text-emerald-300">
                  <CheckCircle2 className="h-4 w-4" aria-hidden="true" /> You asked {first}
                </span>
              )}
              {job.applyUrl && job.live && (
                <a href={job.applyUrl} target="_blank" rel="noopener noreferrer" className={SECONDARY_BUTTON}>
                  Apply on their site <ExternalLink className="h-4 w-4" aria-hidden="true" />
                  <span className="sr-only">(opens in a new tab)</span>
                </a>
              )}
              <CopyLinkButton id={job._id} />
            </div>
            {sent && (
              <p role="status" className="mt-4 flex items-start gap-2 text-sm font-medium text-emerald-700 dark:text-emerald-300">
                <Check className="mt-0.5 h-4 w-4 flex-shrink-0" aria-hidden="true" /> {sent}
              </p>
            )}
            {asking && (
              <AskComposer
                job={job}
                viewer={viewer}
                onCancel={() => setAsking(false)}
                onSent={(message) => {
                  setAsking(false);
                  setSent(message);
                  if (!job.preview) onChange({ ...job, asked: true });
                }}
              />
            )}
          </>
        )}
      </div>

      <div className="space-y-6 border-t-2 border-slate-900 p-5 dark:border-slate-500 sm:p-7">
        <VisaPanel visa={job.visa} />
        {job.referralBonus && (
          <div className="flex gap-3 bg-[#ff8a2a] p-4 text-slate-900">
            <Gift className="mt-0.5 h-5 w-5 flex-shrink-0" aria-hidden="true" />
            <div>
              <p className="font-bold [overflow-wrap:anywhere]">Referral bonus: {job.referralBonus}</p>
              <p className="mt-0.5">
                Paid by the company to employees who refer. Ask {first} to refer you.
              </p>
            </div>
          </div>
        )}
        <section aria-labelledby="about-heading">
          <h3 id="about-heading" className="text-sm font-bold text-slate-900 dark:text-white">About the role</h3>
          <p className="mt-2 max-w-prose whitespace-pre-line text-[15px] leading-relaxed text-slate-700 [overflow-wrap:anywhere] dark:text-slate-300">
            {job.description}
          </p>
        </section>
        <PosterCard job={job} />
      </div>
    </article>
  );
};

const DetailSkeleton = () => (
  <div className="space-y-4 p-7" aria-hidden="true">
    <div className="flex gap-4">
      <div className="h-16 w-16 animate-pulse bg-slate-200 dark:bg-slate-800" />
      <div className="flex-1 space-y-3 pt-1">
        <div className="h-6 w-3/4 animate-pulse rounded bg-slate-200 dark:bg-slate-800" />
        <div className="h-4 w-1/3 animate-pulse rounded bg-slate-200 dark:bg-slate-800" />
      </div>
    </div>
    <div className="h-24 animate-pulse bg-slate-100 dark:bg-slate-800/60" />
    <div className="h-40 animate-pulse bg-slate-100 dark:bg-slate-800/60" />
  </div>
);

// ---------------------------------------------------------------- empty and locked states

const EmptyState = ({ dish = 'empty', title, children, action }) => (
  <Notice dish={dish} title={title} actions={action}>{children}</Notice>
);

const PostRoleLink = ({ label = 'Post a role' }) => (
  <Link to="/community/jobs/new" className={PRIMARY_BUTTON}>
    <Plus className="h-4 w-4" aria-hidden="true" /> {label}
  </Link>
);

const LockedRow = ({ entry }) => (
  <li className="flex gap-4 border-b-[3px] border-slate-900 py-5 dark:border-slate-300">
    <span className="flex h-12 w-12 flex-shrink-0 items-center justify-center bg-slate-900 text-white dark:bg-white dark:text-slate-900">
      <Lock className="h-5 w-5" aria-hidden="true" />
    </span>
    <div className="min-w-0 flex-1">
      <p className="text-xl font-bold">{entry.title}</p>
      <p className="mt-1 text-slate-700 dark:text-slate-300">Company for members only, {labelOf(WORKPLACE_OPTIONS, entry.workplace).toLowerCase()}</p>
      <VisaBadges visa={entry.visa} limit={3} className="mt-3" />
    </div>
  </li>
);

const LockedBoard = ({ data }) => {
  const ghosts = [
    { title: 'Senior Software Engineer', workplace: 'hybrid', visa: ['h1b-transfer', 'opt'] },
    { title: 'Product Designer', workplace: 'onsite', visa: ['o1'] },
    { title: 'ML Engineer', workplace: 'remote', visa: ['cap-exempt'] },
  ];
  // Three rows: enough to show what's there, few enough that the sign-in card is on screen.
  const rows = (data.teaser?.length ? data.teaser : ghosts).slice(0, 3);
  return (
    <div className="grid items-start gap-12 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] lg:gap-20">
      <div>
        <h2 className="type-poster mb-6 text-5xl md:text-6xl">{data.teaser?.length ? 'Latest roles' : 'The kind of role you\'ll find'}</h2>
        <ul className="border-t-[3px] border-slate-900 dark:border-slate-300">
          {rows.map((entry, index) => <LockedRow key={`${entry.title}-${index}`} entry={entry} />)}
        </ul>
      </div>
      <div className="bg-itc-basil p-7 text-white md:p-10">
        <h2 className="type-poster text-5xl md:text-6xl">
          {data.count > 0 ? 'Sign in to see who is hiring' : 'The job board is open'}
        </h2>
        <p className="mt-5 text-lg leading-relaxed">
          {data.count > 0
            ? `${data.count} open role${data.count === 1 ? '' : 's'} posted by members, ${data.visaFriendly} open to visa holders. Companies and contacts are for members only.`
            : 'Members post roles from their own teams here, tagged by visa: H-1B transfer, OPT, new sponsorship. Sign in to post the first one.'}
        </p>
        <div className="mt-7 flex flex-wrap gap-3">
          <Link to="/community/manage" className="btn-white">Member sign in</Link>
          <Link to="/community/join" className="btn-line">Apply to join</Link>
        </div>
      </div>
    </div>
  );
};

// ---------------------------------------------------------------- the board

/** /community/jobs/:id, the address emails and "Copy link" hand out, opens the post on the board. */
export const JobLink = () => {
  const { id } = useParams();
  return <Navigate to={`/community/jobs?job=${encodeURIComponent(id)}`} replace />;
};

const JobsBoard = () => {
  const [params, setParams] = useSearchParams();
  const isDesktop = useMediaQuery('(min-width: 1024px)');
  const [data, setData] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [reload, setReload] = useState(0);
  const [linked, setLinked] = useState(null); // a post opened by link that isn't in either list
  const [linkedError, setLinkedError] = useState('');
  const [notice, setNotice] = useState('');
  const listScroll = useRef(0);

  const q = params.get('q') || '';
  const visaSel = (params.get('visa') || '').split(',').filter((value) => FILTER_VISA.some((o) => o.value === value));
  const team = params.get('team') || '';
  const where = params.get('where') || '';
  const viewAsMember = params.get('view') === 'member';
  const tabParam = params.get('tab') === 'mine' ? 'mine' : 'all';
  const jobParam = params.get('job') || '';
  const [search, setSearch] = useState(q);
  const [filtersOpen, setFiltersOpen] = useState(false);

  useEffect(markJobsSeen, []);

  // Filters live in the URL so Back, reload and a shared link all keep them.
  const update = useCallback((changes) => {
    setParams((prev) => {
      const next = new URLSearchParams(prev);
      for (const [key, value] of Object.entries(changes)) {
        if (value) next.set(key, value);
        else next.delete(key);
      }
      return next;
    }, { replace: true, preventScrollReset: true });
  }, [setParams]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoadError('');
      try {
        const hadSession = !!getCommunitySession();
        const payload = await jobsApi();
        // A session revoked or expired server-side: drop the stale token.
        if (hadSession && !payload.memberView) clearMemberSession();
        if (!cancelled) setData(payload);
      } catch (err) {
        if (!cancelled) setLoadError(err.message);
      }
    })();
    return () => { cancelled = true; };
  }, [reload]);

  // The form sends members back with ?posted=1 or ?saved=1: confirm, then tidy the URL.
  useEffect(() => {
    const flag = params.get('posted') ? 'posted' : params.get('saved') ? 'saved' : '';
    if (!flag) return undefined;
    setNotice(flag === 'posted' ? 'Your role is live. Members can see it now.' : 'Changes saved.');
    update({ posted: '', saved: '' });
    const timer = setTimeout(() => setNotice(''), 5000);
    return () => clearTimeout(timer);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const timer = setTimeout(() => {
      if (search.trim() !== q) update({ q: search.trim() });
    }, 250);
    return () => clearTimeout(timer);
  }, [search]); // eslint-disable-line react-hooks/exhaustive-deps

  const own = useMemo(
    () => [...(data?.jobs || []).filter((job) => job.mine), ...(data?.ownPast || [])].sort(byNewest),
    [data],
  );
  // "See it as a member": a poster's own posts lose the owner tools and show the
  // Ask button, as everyone else sees them. Display only; nothing is sent.
  const asMember = viewAsMember && own.length > 0;
  const present = useCallback((job) => (
    asMember && job?.mine ? { ...job, mine: false, asked: false, askCount: undefined, preview: true } : job
  ), [asMember]);
  const jobs = useMemo(() => (data?.jobs || []).map(present), [data, present]);
  const tab = asMember ? 'all' : tabParam;
  const source = tab === 'mine' ? own : jobs;
  const filtered = useMemo(() => {
    const needle = q.toLowerCase();
    return source.filter((job) => {
      if (visaSel.length && !job.visa.some((value) => visaSel.includes(value))) return false;
      if (team && job.category !== team) return false;
      if (where && job.workplace !== where) return false;
      if (needle && !`${job.title} ${job.company} ${job.location}`.toLowerCase().includes(needle)) return false;
      return true;
    });
  }, [source, q, visaSel.join(','), team, where]); // eslint-disable-line react-hooks/exhaustive-deps
  const filtersActive = !!(q || visaSel.length || team || where);
  const activeFilters = visaSel.length + (team ? 1 : 0) + (where ? 1 : 0);

  const findJob = useCallback((id) => (
    jobs.find((job) => job._id === id)
    || data?.ownPast?.find((job) => job._id === id)
    || (linked?._id === id ? linked : null)
  ), [jobs, data, linked]);

  // On a wide screen the first match is open by default, as in any mail client.
  const selectedId = jobParam || (isDesktop ? filtered[0]?._id : '');
  const selected = selectedId ? present(findJob(selectedId)) : null;

  useEffect(() => {
    if (!data?.memberView || !jobParam || findJob(jobParam)) return undefined;
    let cancelled = false;
    setLinkedError('');
    jobsApi(`?id=${encodeURIComponent(jobParam)}`)
      .then((payload) => { if (!cancelled) setLinked(payload.job); })
      .catch((err) => { if (!cancelled) setLinkedError(err.message); });
    return () => { cancelled = true; };
  }, [data, jobParam]); // eslint-disable-line react-hooks/exhaustive-deps

  // On a phone the post replaces the list; coming back restores where you were.
  useEffect(() => {
    if (isDesktop) return;
    window.scrollTo(0, jobParam ? 0 : listScroll.current);
  }, [jobParam, isDesktop]);

  const linkFor = (id) => {
    const next = new URLSearchParams(params);
    next.set('job', id);
    return `?${next}`;
  };
  const backTo = (() => {
    const next = new URLSearchParams(params);
    next.delete('job');
    return `?${next}`;
  })();

  const upsert = (job) => {
    setData((prev) => {
      const strip = (list = []) => list.filter((item) => item._id !== job._id);
      const next = { ...prev, jobs: strip(prev.jobs), ownPast: strip(prev.ownPast) };
      if (job.live) next.jobs = [job, ...next.jobs].sort(byRelevance);
      else if (job.mine) next.ownPast = [job, ...next.ownPast].sort(byNewest);
      return next;
    });
    if (linked?._id === job._id) setLinked(job);
  };

  const toggleVisa = (value) => {
    const next = visaSel.includes(value) ? visaSel.filter((v) => v !== value) : [...visaSel, value];
    update({ visa: next.join(','), job: '' });
  };
  const clearFilters = () => {
    setSearch('');
    update({ q: '', visa: '', team: '', where: '', job: '' });
  };

  const memberView = data?.memberView;
  const hideOnPhone = jobParam ? 'hidden lg:block' : '';

  return (
    <JobsPageShell
      compact={!!memberView}
      dish={jobParam ? undefined : 'focaccia'}
      title="Roles from the community"
      lead={(
        <>
          Posted by members who can get you in the door. Filter for the ones that take an H-1B transfer, OPT or a new sponsorship.
          {memberView && (
            <span className="mt-3 block font-bold">
              {jobs.length} open, {jobs.filter(isVisaFriendly).length} visa-friendly
            </span>
          )}
        </>
      )}
      actions={memberView && <PostRoleLink />}
    >
      <AnimatePresence>
        {notice && (
          <motion.p
            role="status"
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            className="mb-6 flex items-center gap-2 border-2 border-itc-green/30 bg-itc-green/10 px-4 py-3 text-sm font-semibold text-emerald-800 dark:text-emerald-300"
          >
            <CheckCircle2 className="h-4 w-4 flex-shrink-0" aria-hidden="true" /> {notice}
          </motion.p>
        )}
      </AnimatePresence>

      {loadError && (
        <EmptyState
          title="The board didn't load"
          action={<button type="button" onClick={() => setReload((n) => n + 1)} className={PRIMARY_BUTTON}><RefreshCw className="h-4 w-4" aria-hidden="true" /> Try again</button>}
        >
          {loadError}
        </EmptyState>
      )}

      {!data && !loadError && (
        <div className="grid gap-6 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]" aria-busy="true" aria-label="Loading roles">
          <div className="border-t-[3px] border-slate-900 dark:border-slate-300">{[0, 1, 2, 3].map((i) => <JobRowSkeleton key={i} />)}</div>
          <div className="slab hidden lg:block"><DetailSkeleton /></div>
        </div>
      )}

      {data && !memberView && <LockedBoard data={data} />}

      {memberView && (
        <>
          <div className={`mb-6 space-y-4 ${hideOnPhone}`}>
            <div className="flex flex-wrap gap-3 md:flex-nowrap">
              <div className="relative min-w-0 flex-1">
                <label htmlFor="job-search" className="sr-only">Search roles</label>
                <Search className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 h-5 w-5 text-slate-600 dark:text-slate-300" aria-hidden="true" />
                <input
                  id="job-search"
                  type="search"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder="Search roles"
                  autoComplete="off"
                  className="field h-12 !pl-12"
                />
              </div>
              <button
                type="button"
                onClick={() => setFiltersOpen((open) => !open)}
                aria-expanded={filtersOpen}
                aria-controls="job-filters job-visa-filters"
                className={`pick !h-12 md:!hidden ${filtersOpen || activeFilters ? 'pick-on' : ''}`}
              >
                <SlidersHorizontal className="h-4 w-4" aria-hidden="true" /> Filters
                {activeFilters > 0 && (
                  <span className="flex h-5 min-w-[20px] items-center justify-center rounded-full bg-itc-basil px-1 text-xs tabular-nums text-white">{activeFilters}</span>
                )}
              </button>
              {/* Folded behind the button on a phone, so the roles start on the first screen. */}
              <div id="job-filters" className={`basis-full grid-cols-2 gap-3 md:contents ${filtersOpen ? 'grid' : 'hidden'}`}>
                <FilterSelect id="job-team" label="Team" value={team} onChange={(value) => update({ team: value, job: '' })} options={CATEGORY_OPTIONS} allLabel="All teams" />
                <FilterSelect id="job-where" label="Workplace" value={where} onChange={(value) => update({ where: value, job: '' })} options={WORKPLACE_OPTIONS} allLabel="Any workplace" />
              </div>
            </div>
            <div id="job-visa-filters" className={`flex-wrap items-center gap-2 md:flex ${filtersOpen ? 'flex' : 'hidden'}`} role="group" aria-labelledby="visa-filter-label">
              <span id="visa-filter-label" className="mr-1 flex items-center gap-1.5 text-xs font-bold text-slate-600 dark:text-slate-300">
                <ShieldCheck className="h-4 w-4 text-itc-basil dark:text-emerald-400" aria-hidden="true" /> Works with
              </span>
              {FILTER_VISA.map((option) => (
                <FilterChip key={option.value} pressed={visaSel.includes(option.value)} onClick={() => toggleVisa(option.value)} title={option.hint}>
                  {option.label}
                </FilterChip>
              ))}
              {filtersActive && (
                <button type="button" onClick={clearFilters} className="ml-auto min-h-[36px] px-2 text-sm font-semibold text-itc-basil dark:text-emerald-400 hover:underline">
                  Clear filters
                </button>
              )}
            </div>
          </div>

          {asMember && (
            <p role="status" className={`mb-4 items-center gap-2 border-2 border-itc-green/30 bg-itc-green/5 px-4 py-3 text-sm text-slate-700 dark:text-slate-200 ${jobParam ? 'hidden lg:flex' : 'flex'}`}>
              <Eye className="h-4 w-4 flex-shrink-0 text-itc-basil dark:text-emerald-400" aria-hidden="true" />
              You're seeing the board as other members do. Your owner tools are hidden.
            </p>
          )}
          <div className={`mb-4 flex-wrap items-center justify-between gap-3 ${jobParam ? 'hidden lg:flex' : 'flex'}`}>
            <div className="flex flex-wrap gap-2">
              {(asMember ? [['all', 'All roles', jobs.length]] : [['all', 'All roles', jobs.length], ['mine', 'Your posts', own.length]]).map(([key, label, count]) => (
                <button
                  key={key}
                  type="button"
                  aria-pressed={tab === key}
                  onClick={() => update({ tab: key === 'mine' ? 'mine' : '', job: '' })}
                  className={`pick ${tab === key ? 'pick-on' : ''}`}
                >
                  {label}
                  <span className="tabular-nums">{count}</span>
                </button>
              ))}
            </div>
            <div className="flex items-center gap-3">
              <p className="text-sm text-slate-600 dark:text-slate-300" aria-live="polite">
                {filtersActive ? `${filtered.length} match${filtered.length === 1 ? '' : 'es'}` : ''}
              </p>
              {own.length > 0 && (
                <button
                  type="button"
                  aria-pressed={asMember}
                  onClick={() => update({ view: asMember ? '' : 'member', tab: '' })}
                  className={`pick ${asMember ? 'pick-on' : ''}`}
                >
                  <Eye className="h-4 w-4" aria-hidden="true" /> {asMember ? 'Back to your view' : 'See it as a member'}
                </button>
              )}
            </div>
          </div>

          <div className="grid gap-6 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:items-start">
            <section aria-label="Roles" className={hideOnPhone} onClickCapture={() => { listScroll.current = window.scrollY; }}>
              {filtered.length > 0 ? (
                <ul className="border-t-[3px] border-slate-900 dark:border-slate-300">
                  {filtered.map((job, index) => (
                    <motion.li
                      key={job._id}
                      initial={{ opacity: 0, y: 10 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: 0.35, ease: EASE, delay: Math.min(index * 0.04, 0.3) }}
                    >
                      <JobRow job={job} to={linkFor(job._id)} selected={job._id === selectedId} />
                    </motion.li>
                  ))}
                </ul>
              ) : filtersActive ? (
                <EmptyState
                  title="No roles match these filters"
                  action={<button type="button" onClick={clearFilters} className={SECONDARY_BUTTON}>Clear filters</button>}
                >
                  Try fewer visa options, or search for a broader title.
                </EmptyState>
              ) : tab === 'mine' ? (
                <EmptyState title="You haven't posted a role yet" action={<PostRoleLink />}>
                  Hiring, or know a team that is? Post it and members can ask you about it directly.
                </EmptyState>
              ) : (
                <EmptyState title="No open roles yet" action={<PostRoleLink label="Post the first role" />}>
                  The board is new. Post a role your team is hiring for and tag the visas it works with.
                </EmptyState>
              )}
            </section>

            <aside aria-label="Role details" className={`${jobParam ? '' : 'hidden lg:block'} lg:sticky lg:top-6`}>
              <div className="slab overflow-hidden lg:max-h-[calc(100dvh-3rem)] lg:overflow-y-auto">
                <AnimatePresence mode="wait" initial={false}>
                  <motion.div
                    key={selected?._id || (linkedError ? 'gone' : jobParam ? 'loading' : 'none')}
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    transition={{ duration: 0.15 }}
                  >
                    {selected ? (
                      <JobDetail job={selected} viewer={data?.viewer} backTo={backTo} onChange={upsert} />
                    ) : linkedError ? (
                      <div className="p-7">
                        <Link to={backTo} className="mb-4 inline-flex min-h-[44px] items-center gap-2 text-sm font-semibold text-slate-700 hover:text-itc-green dark:text-slate-300 lg:hidden">
                          <ArrowLeft className="h-4 w-4" aria-hidden="true" /> All roles
                        </Link>
                        <EmptyState title="This role is no longer on the board">
                          {linkedError} Browse the open roles instead.
                        </EmptyState>
                      </div>
                    ) : jobParam ? (
                      <DetailSkeleton />
                    ) : (
                      <div className="flex min-h-[20rem] flex-col items-center justify-center p-10 text-center text-sm text-slate-600 dark:text-slate-300">
                        <Briefcase className="mb-3 h-8 w-8 text-slate-300 dark:text-slate-600" aria-hidden="true" />
                        Pick a role to see the details.
                      </div>
                    )}
                  </motion.div>
                </AnimatePresence>
              </div>
            </aside>
          </div>
        </>
      )}
    </JobsPageShell>
  );
};

export default JobsBoard;
