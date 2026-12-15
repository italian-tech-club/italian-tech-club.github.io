import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertCircle, Briefcase, ExternalLink, Loader2, MessageSquareText, RefreshCw, Undo2, EyeOff } from 'lucide-react';
import ConfirmButton from './ConfirmButton';
import { CompanyMark, VisaBadges } from './JobBits';
import { daysLeft } from '../lib/jobOptions';

const API_URL = import.meta.env.VITE_API_URL || '';

const FILTERS = [
  { key: 'live', label: 'Live', test: (job) => job.live },
  { key: 'off', label: 'Filled or expired', test: (job) => !job.live && job.status !== 'removed' },
  { key: 'removed', label: 'Taken down', test: (job) => job.status === 'removed' },
  { key: 'all', label: 'All', test: () => true },
];

const statusOf = (job) => {
  if (job.status === 'removed') return { label: 'Taken down', tone: 'bg-itc-red/10 text-itc-red' };
  if (job.status === 'closed') return { label: 'Filled', tone: 'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400' };
  if (!job.live) return { label: 'Expired', tone: 'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400' };
  return { label: `Live · ${daysLeft(job.expiresAt)}d left`, tone: 'bg-itc-green/10 text-itc-green' };
};

const formatDate = (iso) => new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });

/**
 * Job board moderation. Posts go live without review, so this is where an
 * admin takes one down (or puts it back). Each row links to the post itself.
 */
const AdminJobs = ({ authHeaders, onUnauthorized }) => {
  const [jobs, setJobs] = useState(null);
  const [filter, setFilter] = useState('live');
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState('');

  const load = useCallback(async () => {
    setError('');
    try {
      const response = await fetch(`${API_URL}/api/community/jobs?op=admin`, { headers: authHeaders() });
      if (response.status === 401) return onUnauthorized();
      const payload = await response.json();
      if (!payload.success) throw new Error(payload.message);
      setJobs(payload.jobs);
    } catch (err) {
      setError(err.message || 'Could not load job posts.');
    }
    return undefined;
  }, [authHeaders, onUnauthorized]);

  useEffect(() => { load(); }, [load]);

  const act = async (job, op) => {
    setBusyId(job._id);
    setError('');
    try {
      const response = await fetch(`${API_URL}/api/community/jobs?id=${job._id}&op=${op}`, { method: 'POST', headers: authHeaders() });
      if (response.status === 401) return onUnauthorized();
      const payload = await response.json();
      if (!payload.success) throw new Error(payload.message);
      setJobs((prev) => prev.map((item) => (item._id === job._id ? payload.job : item)));
    } catch (err) {
      setError(err.message || 'That didn\'t work. Try again.');
    } finally {
      setBusyId('');
    }
    return undefined;
  };

  if (!jobs && !error) {
    return <div className="flex justify-center py-20"><Loader2 className="h-8 w-8 animate-spin text-slate-400" /></div>;
  }

  const active = FILTERS.find((f) => f.key === filter);
  const shown = (jobs || []).filter(active.test);

  return (
    <div>
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2">
          {FILTERS.map((f) => (
            <button
              key={f.key}
              type="button"
              aria-pressed={filter === f.key}
              onClick={() => setFilter(f.key)}
              className={`rounded-full border px-3.5 py-1.5 text-sm font-medium transition-colors ${
                filter === f.key
                  ? 'border-itc-green bg-itc-green text-white'
                  : 'border-slate-200 bg-white text-slate-600 hover:border-itc-green hover:text-itc-green dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
              }`}
            >
              {f.label}
              <span className="ml-1.5 tabular-nums opacity-70">{(jobs || []).filter(f.test).length}</span>
            </button>
          ))}
        </div>
        <button type="button" onClick={load} className="flex items-center gap-1.5 text-sm font-semibold text-slate-500 hover:text-itc-green">
          <RefreshCw className="h-4 w-4" /> Refresh
        </button>
      </div>

      {error && (
        <p role="alert" className="mb-4 flex items-center gap-2 rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700 dark:bg-red-500/10 dark:text-red-300">
          <AlertCircle className="h-4 w-4 flex-shrink-0" /> {error}
        </p>
      )}

      {shown.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 py-16 text-center text-slate-500 dark:border-slate-700 dark:text-slate-400">
          <Briefcase className="mx-auto mb-3 h-8 w-8 text-slate-300 dark:text-slate-600" />
          No posts here.
        </div>
      ) : (
        <ul className="space-y-3">
          {shown.map((job) => {
            const status = statusOf(job);
            return (
              <li key={job._id} className="flex flex-col gap-4 rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900 sm:flex-row sm:items-start">
                <CompanyMark name={job.company} logo={job.companyLogo} size="sm" />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <Link to={`/community/jobs/${job._id}`} className="font-bold text-slate-900 hover:text-itc-green hover:underline dark:text-white">
                      {job.title}
                    </Link>
                    <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${status.tone}`}>{status.label}</span>
                  </div>
                  <p className="mt-0.5 text-sm text-slate-600 dark:text-slate-400">
                    {job.company}{job.location ? ` · ${job.location}` : ''}
                  </p>
                  <VisaBadges visa={job.visa} className="mt-2" />
                  <p className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
                    <span>
                      {job.poster ? `${job.poster.firstName} ${job.poster.lastName}` : 'Unknown member'}
                      {job.poster?.email && (
                        <a href={`mailto:${job.poster.email}`} className="ml-1 text-itc-green hover:underline">{job.poster.email}</a>
                      )}
                    </span>
                    <span>Posted {formatDate(job.createdAt)}</span>
                    <span className="flex items-center gap-1"><MessageSquareText className="h-3.5 w-3.5" /> {job.askCount || 0} asked</span>
                    {job.applyUrl && (
                      <a href={job.applyUrl} target="_blank" rel="noopener noreferrer" className="flex items-center gap-1 hover:text-itc-green">
                        Apply link <ExternalLink className="h-3 w-3" />
                      </a>
                    )}
                  </p>
                </div>
                <div className="flex-shrink-0 self-end sm:self-start">
                  {job.status === 'removed' ? (
                    <button
                      type="button"
                      disabled={busyId === job._id}
                      onClick={() => act(job, 'restore')}
                      className="flex items-center gap-1.5 rounded-full border border-slate-200 px-3.5 py-1.5 text-sm font-semibold text-slate-600 hover:border-itc-green hover:text-itc-green disabled:opacity-50 dark:border-slate-700 dark:text-slate-300"
                    >
                      <Undo2 className="h-4 w-4" /> Put back
                    </button>
                  ) : (
                    <ConfirmButton
                      question={`Take down "${job.title}"? Members stop seeing it.`}
                      confirmLabel="Take down"
                      disabled={busyId === job._id}
                      onConfirm={() => act(job, 'remove')}
                      className="flex items-center gap-1.5 rounded-full border border-slate-200 px-3.5 py-1.5 text-sm font-semibold text-slate-600 hover:border-itc-red hover:text-itc-red disabled:opacity-50 dark:border-slate-700 dark:text-slate-300"
                    >
                      <EyeOff className="h-4 w-4" /> Take down
                    </ConfirmButton>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
};

export default AdminJobs;
