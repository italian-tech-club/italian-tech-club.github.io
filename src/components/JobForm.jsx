import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { AlertCircle, Check, Eye, Gift, ImageUp, Loader2, Send, ShieldCheck } from 'lucide-react';
import { Notice } from './Page';
import { CompanyMark, JobFacts, JobRow, JobsPageShell, VisaBadge } from './JobBits';
import {
  VISA_OPTIONS, CATEGORY_OPTIONS, WORKPLACE_OPTIONS, TYPE_OPTIONS, SENIORITY_OPTIONS, RELATION_OPTIONS, JOB_LIMITS,
  validateJob, labelOf,
} from '../lib/jobOptions';
import { getCommunitySession, memberAuthHeaders } from '../lib/memberSession';
import { jobsApi } from '../lib/jobsClient';
import { LOGO_ACCEPT, logoFromFile } from '../lib/logoImage';

const API_URL = import.meta.env.VITE_API_URL || '';
const DRAFT_KEY = 'itc_job_draft';

const EMPTY = {
  title: '',
  company: '',
  companyUrl: '',
  companyLogo: '',
  location: 'New York, NY',
  workplace: '',
  employmentType: 'full-time',
  seniority: '',
  category: '',
  visa: [],
  salaryMin: '',
  salaryMax: '',
  description: '',
  applyUrl: '',
  referralBonus: '',
  relation: '',
};

// Field order on the page, so the error summary lists problems top to bottom.
const ORDER = ['title', 'company', 'companyUrl', 'companyLogo', 'category', 'seniority', 'location', 'workplace', 'employmentType', 'visa', 'salaryMin', 'salaryMax', 'description', 'applyUrl', 'relation', 'referralBonus'];
const LABELS = {
  title: 'Job title', company: 'Company', companyUrl: 'Company website', companyLogo: 'Company logo', category: 'Team', seniority: 'Level',
  location: 'Location', workplace: 'Workplace', employmentType: 'Contract', visa: 'Visa', salaryMin: 'Pay from',
  salaryMax: 'Pay to', description: 'About the role', applyUrl: 'Link to apply', relation: 'Your connection', referralBonus: 'Referral bonus',
};

const fromJob = (job) => ({
  ...EMPTY,
  ...Object.fromEntries(Object.keys(EMPTY).map((key) => [key, job[key] ?? EMPTY[key]])),
  salaryMin: job.salaryMin ? String(job.salaryMin) : '',
  salaryMax: job.salaryMax ? String(job.salaryMax) : '',
});

const inputClass = (invalid) => `field ${invalid ? 'field-wrong' : ''}`;

const Field = ({ id, label, required = false, hint, error, counter, children }) => (
  <div>
    <div className="mb-1.5 flex items-baseline justify-between gap-3">
      <label htmlFor={id} className="text-sm font-semibold text-slate-800 dark:text-slate-200">
        {label}
        {required ? <span className="text-itc-red" aria-hidden="true"> *</span> : <span className="font-normal text-slate-600 dark:text-slate-300"> (optional)</span>}
      </label>
      {counter}
    </div>
    {children}
    {error ? (
      <p id={`${id}-error`} className="mt-1.5 flex items-start gap-1.5 text-sm font-semibold text-itc-red dark:text-red-400">
        <AlertCircle className="mt-0.5 h-4 w-4 flex-shrink-0" aria-hidden="true" /> {error}
      </p>
    ) : hint ? (
      <p id={`${id}-hint`} className="mt-1.5 text-sm leading-relaxed text-slate-600 dark:text-slate-300">{hint}</p>
    ) : null}
  </div>
);

const describedBy = (id, error, hint) => (error ? `${id}-error` : hint ? `${id}-hint` : undefined);

/** Logo upload: shrunk in the browser to a small PNG that is saved with the post. */
const LogoPicker = ({ value, company, onChange, error }) => {
  const inputRef = useRef(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const message = problem || error;

  const pick = async (file) => {
    if (!file) return;
    setBusy(true);
    setProblem('');
    try {
      onChange(await logoFromFile(file));
    } catch (err) {
      setProblem(err.message);
    } finally {
      setBusy(false);
      if (inputRef.current) inputRef.current.value = '';
    }
  };

  return (
    <div>
      <p className="mb-1.5 text-sm font-semibold text-slate-800 dark:text-slate-200">
        Company logo<span className="font-normal text-slate-600 dark:text-slate-300"> (optional)</span>
      </p>
      <div className="flex items-center gap-4">
        <CompanyMark name={company || '?'} logo={value} size="lg" />
        <div className="flex flex-wrap items-center gap-2">
          <label className="btn-line focus-within:ring-2 focus-within:ring-itc-basil focus-within:ring-offset-2">
            <input
              ref={inputRef} id="companyLogo" type="file" accept={LOGO_ACCEPT} className="sr-only" disabled={busy}
              onChange={(e) => pick(e.target.files?.[0])}
              aria-invalid={!!message} aria-describedby={message ? 'companyLogo-error' : 'companyLogo-hint'}
            />
            {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <ImageUp className="h-4 w-4" aria-hidden="true" />}
            {value ? 'Replace logo' : 'Upload logo'}
          </label>
          {value && (
            <button type="button" onClick={() => { setProblem(''); onChange(''); }} className="min-h-[44px] rounded-full px-3 text-sm font-semibold text-slate-600 dark:text-slate-300 hover:text-itc-red">
              Remove
            </button>
          )}
        </div>
      </div>
      {message ? (
        <p id="companyLogo-error" role="alert" className="mt-1.5 flex items-start gap-1.5 text-sm font-semibold text-itc-red dark:text-red-400">
          <AlertCircle className="mt-0.5 h-4 w-4 flex-shrink-0" aria-hidden="true" /> {message}
        </p>
      ) : (
        <p id="companyLogo-hint" className="mt-1.5 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
          PNG, JPG, SVG or WebP. It's trimmed to a small square and saved with the post. Without one, members see the company's initials.
        </p>
      )}
    </div>
  );
};

/** A radio group drawn as pills. Native radios underneath, so arrow keys and screen readers work. */
const PillRadios = ({ name, legend, options, value, onChange, error, required = true }) => (
  <fieldset id={name} tabIndex={-1} className="outline-none" aria-describedby={error ? `${name}-error` : undefined}>
    <legend className="mb-2 text-sm font-semibold text-slate-800 dark:text-slate-200">
      {legend}{required && <span className="text-itc-red" aria-hidden="true"> *</span>}
    </legend>
    <div className="flex flex-wrap gap-2">
      {options.map((option) => (
        <label key={option.value} className="cursor-pointer">
          <input
            type="radio"
            name={name}
            value={option.value}
            checked={value === option.value}
            onChange={() => onChange(option.value)}
            className="peer sr-only"
          />
          <span className="pick peer-checked:bg-itc-basil peer-checked:border-itc-basil peer-checked:text-white peer-focus-visible:ring-2 peer-focus-visible:ring-itc-basil peer-focus-visible:ring-offset-2">
            {option.label}
          </span>
        </label>
      ))}
    </div>
    {error && (
      <p id={`${name}-error`} className="mt-1.5 flex items-start gap-1.5 text-sm font-semibold text-itc-red dark:text-red-400">
        <AlertCircle className="mt-0.5 h-4 w-4 flex-shrink-0" aria-hidden="true" /> {error}
      </p>
    )}
  </fieldset>
);

const Section = ({ title, intro, children }) => (
  <section className="panel">
    <h2 className="panel-title">{title}</h2>
    {intro && <p className="mt-2 text-slate-700 dark:text-slate-300">{intro}</p>}
    <div className="mt-6 space-y-6">{children}</div>
  </section>
);

const Gate = () => (
  <Notice
    as="h1"
    dish="focaccia"
    title="Sign in to post a role"
    actions={(
      <>
        <Link to="/community/manage" className="btn-ink">Member sign in</Link>
        <Link to="/community/join" className="btn-line">Apply to join</Link>
      </>
    )}
  >
    The job board is for members. Sign in with your email, no password needed.
  </Notice>
);

const JobForm = () => {
  const { id } = useParams();
  const editing = !!id;
  const navigate = useNavigate();
  const [values, setValues] = useState(EMPTY);
  const [touched, setTouched] = useState({});
  const [submitted, setSubmitted] = useState(false);
  const [serverErrors, setServerErrors] = useState({});
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);
  const [phase, setPhase] = useState('loading'); // loading | ready | gate | missing
  const [restored, setRestored] = useState(false);
  const [dirty, setDirty] = useState(false);
  const summaryRef = useRef(null);

  // Who's here, and what are we editing?
  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (!getCommunitySession()) { setPhase('gate'); return; }
      try {
        if (editing) {
          const { job } = await jobsApi(`?id=${encodeURIComponent(id)}`);
          if (cancelled) return;
          if (!job.mine) { setFormError('Only the member who posted this role can edit it.'); setPhase('missing'); return; }
          setValues(fromJob(job));
        } else {
          const response = await fetch(`${API_URL}/api/community/session`, { headers: memberAuthHeaders() });
          if (cancelled) return;
          if (response.status === 401) { setPhase('gate'); return; }
          try {
            const draft = JSON.parse(localStorage.getItem(DRAFT_KEY) || 'null');
            if (draft && typeof draft === 'object') {
              setValues({ ...EMPTY, ...draft, visa: Array.isArray(draft.visa) ? draft.visa : [] });
              setRestored(true);
            }
          } catch {
            // A corrupt draft is just dropped.
          }
        }
        setPhase('ready');
      } catch (err) {
        if (cancelled) return;
        if (err.status === 401) { setPhase('gate'); return; }
        setFormError(err.message);
        setPhase('missing');
      }
    })();
    return () => { cancelled = true; };
  }, [editing, id]);

  // Keep a draft of a new post, so a closed tab doesn't lose it.
  useEffect(() => {
    if (editing || phase !== 'ready' || !dirty) return undefined;
    const timer = setTimeout(() => {
      try { localStorage.setItem(DRAFT_KEY, JSON.stringify(values)); } catch { /* storage full or blocked */ }
    }, 400);
    return () => clearTimeout(timer);
  }, [values, editing, phase, dirty]);

  useEffect(() => {
    if (!dirty || !editing) return undefined;
    const warn = (event) => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty, editing]);

  const { job: clean, errors: liveErrors } = useMemo(() => validateJob(values), [values]);
  // Errors show once a field has been left, or after a submit; a server error
  // shows until that field changes.
  const errorFor = (field) => serverErrors[field] || ((touched[field] || submitted) ? liveErrors[field] : '');
  const shownErrors = ORDER.filter((field) => errorFor(field));

  const set = (field, value) => {
    setValues((prev) => ({ ...prev, [field]: value }));
    setDirty(true);
    if (serverErrors[field]) setServerErrors(({ [field]: _gone, ...rest }) => rest);
  };
  const blur = (field) => () => setTouched((prev) => ({ ...prev, [field]: true }));

  const toggleVisa = (value) => {
    const option = VISA_OPTIONS.find((o) => o.value === value);
    let next;
    if (values.visa.includes(value)) next = values.visa.filter((v) => v !== value);
    else if (option.exclusive) next = [value];
    else next = [...values.visa.filter((v) => !VISA_OPTIONS.find((o) => o.value === v)?.exclusive), value];
    set('visa', next);
    setTouched((prev) => ({ ...prev, visa: true }));
  };

  const focusField = (field) => {
    const target = document.getElementById(field);
    target?.focus();
    target?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };

  const discardDraft = () => {
    try { localStorage.removeItem(DRAFT_KEY); } catch { /* ignore */ }
    setValues(EMPTY);
    setTouched({});
    setSubmitted(false);
    setRestored(false);
    setDirty(false);
  };

  const submit = async (event) => {
    event.preventDefault();
    if (saving) return;
    setSubmitted(true);
    setFormError('');
    if (Object.keys(liveErrors).length) {
      requestAnimationFrame(() => summaryRef.current?.focus());
      return;
    }
    setSaving(true);
    try {
      const payload = await jobsApi(editing ? `?id=${encodeURIComponent(id)}` : '', { method: editing ? 'PUT' : 'POST', body: values });
      try { if (!editing) localStorage.removeItem(DRAFT_KEY); } catch { /* ignore */ }
      setDirty(false);
      navigate(`/community/jobs?job=${payload.job._id}&${editing ? 'saved' : 'posted'}=1`);
    } catch (err) {
      if (err.status === 401) { setPhase('gate'); return; }
      if (err.errors) {
        setServerErrors(err.errors);
        requestAnimationFrame(() => summaryRef.current?.focus());
      }
      setFormError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const back = editing ? { to: `/community/jobs/${id}`, label: 'Back to the post' } : { to: '/community/jobs', label: 'Job board' };

  if (phase === 'gate') return <JobsPageShell back={back}><Gate /></JobsPageShell>;
  if (phase === 'missing') {
    return (
      <JobsPageShell back={back}>
        <Notice as="h1" dish="empty" title="This post can't be edited here" actions={<Link to="/community/jobs" className="btn-ink">Go to the job board</Link>}>
          {formError}
        </Notice>
      </JobsPageShell>
    );
  }
  if (phase === 'loading') {
    return (
      <JobsPageShell back={back}>
        <div className="flex items-center justify-center gap-2 py-24 text-slate-600 dark:text-slate-300" role="status">
          <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" /> Loading…
        </div>
      </JobsPageShell>
    );
  }

  const previewJob = { ...clean, title: values.title.trim(), company: values.company.trim(), visa: values.visa, salaryMin: null, salaryMax: null };
  // Show pay only once it's a valid range, so the preview never reads "$150k–$120k".
  if (!liveErrors.salaryMin && !liveErrors.salaryMax) Object.assign(previewJob, { salaryMin: clean.salaryMin, salaryMax: clean.salaryMax });

  return (
    <JobsPageShell
      back={back}
      compact
      dish="focaccia"
      title={editing ? 'Update the role' : 'Help a fellow Italian get hired'}
      lead="Members see the post and can message you about it. It stays up for 30 days, and you can renew it or mark it filled any time."
    >
      {restored && !editing && (
        <p className="mb-6 flex flex-wrap items-center gap-x-3 gap-y-1 border-2 border-slate-900 bg-white px-4 py-3 text-sm text-slate-700 dark:border-slate-500 dark:bg-slate-900 dark:text-slate-300" role="status">
          <Check className="h-4 w-4 text-itc-basil dark:text-emerald-400" aria-hidden="true" /> We restored the draft you started earlier.
          <button type="button" onClick={discardDraft} className="font-semibold text-itc-red hover:underline">Start over</button>
        </p>
      )}

      <div className="grid gap-8 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] lg:items-start">
        <form onSubmit={submit} noValidate className="space-y-14">
          {submitted && shownErrors.length > 0 && (
            <div ref={summaryRef} tabIndex={-1} role="alert" className="border-2 border-red-300 bg-red-50 p-4 outline-none focus:ring-2 focus:ring-red-400 dark:border-red-500/30 dark:bg-red-500/10 sm:p-5">
              <p className="flex items-center gap-2 font-bold text-red-800 dark:text-red-300">
                <AlertCircle className="h-5 w-5" aria-hidden="true" />
                Fix {shownErrors.length} field{shownErrors.length === 1 ? '' : 's'} to {editing ? 'save' : 'post'}
              </p>
              <ul className="mt-2 space-y-1 pl-7 text-sm">
                {shownErrors.map((field) => (
                  <li key={field}>
                    <button type="button" onClick={() => focusField(field)} className="text-left text-red-700 underline underline-offset-2 hover:text-red-900 dark:text-red-300">
                      {LABELS[field]}: {errorFor(field)}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <Section title="The role">
            <Field id="title" label="Job title" required error={errorFor('title')} counter={<span className="text-sm tabular-nums text-slate-600 dark:text-slate-300">{values.title.length}/{JOB_LIMITS.title}</span>}>
              <input
                id="title" value={values.title} maxLength={JOB_LIMITS.title} onChange={(e) => set('title', e.target.value)} onBlur={blur('title')}
                placeholder="Senior Backend Engineer" autoComplete="off" aria-invalid={!!errorFor('title')} aria-describedby={describedBy('title', errorFor('title'))}
                className={`h-12 ${inputClass(errorFor('title'))}`}
              />
            </Field>
            <div className="grid gap-5 sm:grid-cols-2">
              <Field id="company" label="Company" required error={errorFor('company')}>
                <input
                  id="company" value={values.company} maxLength={JOB_LIMITS.company} onChange={(e) => set('company', e.target.value)} onBlur={blur('company')}
                  placeholder="Acme" autoComplete="organization" aria-invalid={!!errorFor('company')} aria-describedby={describedBy('company', errorFor('company'))}
                  className={`h-12 ${inputClass(errorFor('company'))}`}
                />
              </Field>
              <Field id="companyUrl" label="Company website" error={errorFor('companyUrl')}>
                <input
                  id="companyUrl" type="url" inputMode="url" value={values.companyUrl} onChange={(e) => set('companyUrl', e.target.value)} onBlur={blur('companyUrl')}
                  placeholder="acme.com" autoComplete="url" aria-invalid={!!errorFor('companyUrl')} aria-describedby={describedBy('companyUrl', errorFor('companyUrl'))}
                  className={`h-12 ${inputClass(errorFor('companyUrl'))}`}
                />
              </Field>
            </div>
            <LogoPicker value={values.companyLogo} company={values.company} onChange={(logo) => set('companyLogo', logo)} error={errorFor('companyLogo')} />
            <PillRadios name="category" legend="Team" options={CATEGORY_OPTIONS} value={values.category} onChange={(v) => { set('category', v); setTouched((p) => ({ ...p, category: true })); }} error={errorFor('category')} />
            <Field id="seniority" label="Level" error={errorFor('seniority')}>
              <select id="seniority" value={values.seniority} onChange={(e) => set('seniority', e.target.value)} className={`h-12 cursor-pointer sm:w-64 ${inputClass(errorFor('seniority'))}`}>
                <option value="">Not specified</option>
                {SENIORITY_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
            </Field>
          </Section>

          <Section title="Where and how">
            <PillRadios name="workplace" legend="Workplace" options={WORKPLACE_OPTIONS} value={values.workplace} onChange={(v) => { set('workplace', v); setTouched((p) => ({ ...p, workplace: true })); }} error={errorFor('workplace')} />
            <Field id="location" label="Location" required={values.workplace !== 'remote'} hint={values.workplace === 'remote' ? 'For remote roles, add any time zone or country limits.' : undefined} error={errorFor('location')}>
              <input
                id="location" value={values.location} maxLength={JOB_LIMITS.location} onChange={(e) => set('location', e.target.value)} onBlur={blur('location')}
                placeholder="New York, NY" aria-invalid={!!errorFor('location')} aria-describedby={describedBy('location', errorFor('location'), values.workplace === 'remote')}
                className={`h-12 ${inputClass(errorFor('location'))}`}
              />
            </Field>
            <PillRadios name="employmentType" legend="Contract" options={TYPE_OPTIONS} value={values.employmentType} onChange={(v) => set('employmentType', v)} error={errorFor('employmentType')} />
          </Section>

          <Section title="Visa" intro="The question every member on a visa asks first. Pick everything the company will do.">
            <fieldset id="visa" tabIndex={-1} className="outline-none" aria-describedby={errorFor('visa') ? 'visa-error' : 'visa-hint'}>
              <legend className="sr-only">Visa options this role works with</legend>
              <div className="grid gap-2.5 sm:grid-cols-2">
                {VISA_OPTIONS.map((option) => {
                  const checked = values.visa.includes(option.value);
                  return (
                    <label key={option.value} className="cursor-pointer">
                      <input type="checkbox" checked={checked} onChange={() => toggleVisa(option.value)} className="peer sr-only" />
                      <span className={`choice flex h-full items-start gap-3 peer-focus-visible:ring-2 peer-focus-visible:ring-itc-basil peer-focus-visible:ring-offset-2 ${checked ? 'choice-on' : ''}`}>
                        <span className={`mt-0.5 flex h-5 w-5 flex-shrink-0 items-center justify-center border-2 transition-colors ${checked ? 'border-white' : 'border-current'}`} aria-hidden="true">
                          {checked && <Check className="h-3.5 w-3.5" strokeWidth={3} />}
                        </span>
                        <span>
                          <span className="block font-bold">{option.label}</span>
                          <span className="mt-0.5 block text-sm leading-relaxed">{option.hint}</span>
                        </span>
                      </span>
                    </label>
                  );
                })}
              </div>
              {errorFor('visa') ? (
                <p id="visa-error" className="mt-2 flex items-start gap-1.5 text-sm font-semibold text-itc-red dark:text-red-400">
                  <AlertCircle className="mt-0.5 h-4 w-4 flex-shrink-0" aria-hidden="true" /> {errorFor('visa')}
                </p>
              ) : (
                <p id="visa-hint" className="mt-2 text-sm text-slate-600 dark:text-slate-300">
                  "No sponsorship" and "Not sure yet" can't be combined with the others.
                </p>
              )}
            </fieldset>
          </Section>

          <Section title="Pay and details">
            <div>
              <div className="grid gap-5 sm:grid-cols-2">
                {['salaryMin', 'salaryMax'].map((field) => (
                  <Field key={field} id={field} label={field === 'salaryMin' ? 'Pay from' : 'Pay to'} error={errorFor(field)}>
                    <div className="relative">
                      <span className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-slate-600 dark:text-slate-300" aria-hidden="true">$</span>
                      <input
                        id={field} inputMode="decimal" value={values[field]} onChange={(e) => set(field, e.target.value)} onBlur={blur(field)}
                        placeholder={field === 'salaryMin' ? '140k' : '180k'} aria-invalid={!!errorFor(field)} aria-describedby={errorFor(field) ? `${field}-error` : 'pay-hint'}
                        className={`h-12 !pl-8 tabular-nums ${inputClass(errorFor(field))}`}
                      />
                    </div>
                  </Field>
                ))}
              </div>
              <p id="pay-hint" className="mt-1.5 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
                Yearly, in USD. New York City requires a pay range on job ads for NYC-based roles, and posts with one get more replies.
              </p>
            </div>
            <Field
              id="description" label="About the role" required error={errorFor('description')}
              hint="What the person will do, the team, and must-haves. Line breaks are kept."
              counter={<span className={`text-sm tabular-nums ${values.description.length > JOB_LIMITS.description ? 'text-red-600' : 'text-slate-600'}`}>{values.description.length}/{JOB_LIMITS.description}</span>}
            >
              <textarea
                id="description" rows={8} value={values.description} onChange={(e) => set('description', e.target.value)} onBlur={blur('description')}
                aria-invalid={!!errorFor('description')} aria-describedby={describedBy('description', errorFor('description'), true)}
                className={`resize-y py-3 leading-relaxed ${inputClass(errorFor('description'))}`}
              />
            </Field>
            <Field id="applyUrl" label="Link to apply" hint="The public job posting, if there is one. Members can also just ask you." error={errorFor('applyUrl')}>
              <input
                id="applyUrl" type="url" inputMode="url" value={values.applyUrl} onChange={(e) => set('applyUrl', e.target.value)} onBlur={blur('applyUrl')}
                placeholder="acme.com/careers/backend" aria-invalid={!!errorFor('applyUrl')} aria-describedby={describedBy('applyUrl', errorFor('applyUrl'), true)}
                className={`h-12 ${inputClass(errorFor('applyUrl'))}`}
              />
            </Field>
          </Section>

          <Section title="You" intro="Members trust a post more when they know who's behind it.">
            <fieldset id="relation" tabIndex={-1} className="outline-none" aria-describedby={errorFor('relation') ? 'relation-error' : undefined}>
              <legend className="mb-2 text-sm font-semibold text-slate-800 dark:text-slate-200">
                Your connection to the role<span className="text-itc-red" aria-hidden="true"> *</span>
              </legend>
              <div className="grid gap-2 sm:grid-cols-2">
                {RELATION_OPTIONS.map((option) => (
                  <label key={option.value} className="cursor-pointer">
                    <input
                      type="radio" name="relation" value={option.value} checked={values.relation === option.value}
                      onChange={() => { set('relation', option.value); setTouched((p) => ({ ...p, relation: true })); }}
                      className="peer sr-only"
                    />
                    <span className="choice flex min-h-[48px] items-center font-semibold peer-checked:border-itc-basil peer-checked:bg-itc-basil peer-checked:text-white peer-focus-visible:ring-2 peer-focus-visible:ring-itc-basil peer-focus-visible:ring-offset-2">
                      {option.label}
                    </span>
                  </label>
                ))}
              </div>
              {errorFor('relation') && (
                <p id="relation-error" className="mt-1.5 flex items-start gap-1.5 text-sm font-semibold text-itc-red dark:text-red-400">
                  <AlertCircle className="mt-0.5 h-4 w-4 flex-shrink-0" aria-hidden="true" /> {errorFor('relation')}
                </p>
              )}
            </fieldset>
            <Field
              id="referralBonus" label="Your company's referral bonus" error={errorFor('referralBonus')}
              hint="Only if your employer pays you for referrals, e.g. $500 after 90 days. The company pays it; the club never handles money."
            >
              <div className="relative">
                <Gift className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-600 dark:text-slate-300" aria-hidden="true" />
                <input
                  id="referralBonus" value={values.referralBonus} maxLength={JOB_LIMITS.referralBonus} onChange={(e) => set('referralBonus', e.target.value)} onBlur={blur('referralBonus')}
                  placeholder="$500 after 90 days" aria-invalid={!!errorFor('referralBonus')} aria-describedby={describedBy('referralBonus', errorFor('referralBonus'), true)}
                  className={`h-12 !pl-10 ${inputClass(errorFor('referralBonus'))}`}
                />
              </div>
            </Field>
          </Section>

          {formError && !shownErrors.length && (
            <p role="alert" className="flex items-start gap-2 border-2 border-red-300 bg-red-50 px-4 py-3 text-sm font-medium text-red-800 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-300">
              <AlertCircle className="mt-0.5 h-4 w-4 flex-shrink-0" aria-hidden="true" /> {formError}
            </p>
          )}

          <div className="flex flex-col-reverse gap-3 sm:flex-row sm:items-center sm:justify-end">
            <Link to={back.to} className="inline-flex min-h-[44px] items-center justify-center rounded-full px-5 text-sm font-semibold text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white">
              Cancel
            </Link>
            <button
              type="submit"
              disabled={saving}
              className="btn-ink"
            >
              {saving ? <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" /> : <Send className="h-5 w-5" aria-hidden="true" />}
              {saving ? (editing ? 'Saving…' : 'Posting…') : (editing ? 'Save changes' : 'Post the role')}
            </button>
          </div>
        </form>

        <aside aria-label="Preview" className="lg:sticky lg:top-6">
          <p className="mb-3 flex items-center gap-2 text-sm font-bold text-slate-600 dark:text-slate-300">
            <Eye className="h-4 w-4" aria-hidden="true" /> How members see it
          </p>
          <JobRow job={previewJob} preview />
          <div className="mt-4 border-2 border-slate-900 bg-white p-5 dark:border-slate-500 dark:bg-slate-900">
            <JobFacts job={previewJob} />
            <div className="mt-4 border-t-2 border-slate-900 pt-4 dark:border-slate-500">
              <p className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
                <ShieldCheck className="h-4 w-4 text-itc-basil dark:text-emerald-400" aria-hidden="true" /> Visa
              </p>
              {values.visa.length ? (
                <ul className="mt-3 space-y-2">
                  {values.visa.map((value) => (
                    <li key={value} className="flex flex-col items-start gap-1">
                      <VisaBadge value={value} />
                      <span className="text-sm text-slate-600 dark:text-slate-300">{labelOf(VISA_OPTIONS, value, 'hint')}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">Pick the visa options in the form.</p>
              )}
            </div>
            {values.description.trim() && (
              <p className="mt-4 line-clamp-6 whitespace-pre-line text-sm leading-relaxed text-slate-700 dark:text-slate-300">{values.description.trim()}</p>
            )}
          </div>
        </aside>
      </div>
    </JobsPageShell>
  );
};

export default JobForm;
