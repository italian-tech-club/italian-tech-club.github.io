import React, { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { AlertCircle, Loader2 } from 'lucide-react';
import Page, { Notice } from './Page';
import { roleLabel } from '../lib/communityOptions';

const API_URL = import.meta.env.VITE_API_URL || '';

// Accept/decline a connect request (arrived via the emailed decision link).
// Accepting triggers a two-way email intro; declining is silent.
const CommunityConnect = () => {
  const [params] = useState(() => new URLSearchParams(window.location.search));
  const token = params.get('token');

  const [state, setState] = useState(token ? 'loading' : 'invalid'); // loading | ready | deciding | accepted | declined | invalid
  const [request, setRequest] = useState(null);
  const [error, setError] = useState('');

  // Keep the token out of the URL bar (held in state for the API calls)
  useEffect(() => {
    if (token) window.history.replaceState({}, '', window.location.pathname);
  }, [token]);

  useEffect(() => {
    if (!token) return;
    const load = async () => {
      try {
        const response = await fetch(`${API_URL}/api/community/connect?token=${encodeURIComponent(token)}`);
        const data = await response.json();
        if (response.ok && data.success) {
          setRequest(data.request);
          setState('ready');
        } else {
          setError(data.message || 'This link is invalid, expired, or already used.');
          setState('invalid');
        }
      } catch {
        setError('Could not reach the server. Please try again.');
        setState('invalid');
      }
    };
    load();
  }, [token]);

  const decide = async (decision) => {
    if (state === 'deciding') return;
    setState('deciding');
    setError('');
    try {
      const response = await fetch(`${API_URL}/api/community/connect?token=${encodeURIComponent(token)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ decision }),
      });
      const data = await response.json();
      if (!response.ok || !data.success) throw new Error(data.message || 'Something went wrong.');
      setState(decision === 'accept' ? 'accepted' : 'declined');
    } catch (err) {
      setError(err.message || 'Something went wrong. Please try again.');
      setState('ready');
    }
  };

  const from = request?.from;

  const backToCommunity = <Link to="/community" className="btn-ink">Back to the community</Link>;

  return (
    <Page links={false} footer={false}>
      {state === 'loading' && (
        <div className="flex items-center justify-center gap-3 py-20 text-lg">
          <Loader2 className="h-5 w-5 animate-spin" /> Loading the request...
        </div>
      )}

      {state === 'invalid' && (
        <Notice as="h1" dish="olives" title="This link doesn't work" actions={backToCommunity}>
          {error || 'This link is invalid, expired, or already used.'}
        </Notice>
      )}

      {(state === 'ready' || state === 'deciding') && from && (
        <div className="mx-auto max-w-3xl">
          <h1 className="type-poster text-6xl md:text-8xl">{from.firstName} wants to meet you</h1>
          <div className="mt-10 grid gap-8 sm:grid-cols-[12rem_1fr]">
            {from.profilePic ? (
              <img src={from.profilePic} alt={from.firstName} className="aspect-[4/5] w-48 object-cover sm:w-full" />
            ) : (
              <div className="type-poster flex aspect-[4/5] w-48 items-center justify-center bg-itc-basil text-7xl text-white sm:w-full">
                {`${from.firstName?.[0] || ''}${from.lastName?.[0] || ''}`}
              </div>
            )}
            <div>
              <p className="text-2xl font-bold">{from.firstName} {from.lastName}</p>
              <p className="mt-1 text-lg">{from.profession}{from.company ? `, ${from.company}` : ''}</p>
              {from.isFounder && <p className="mt-1 font-semibold text-itc-basil dark:text-emerald-400">Founding team</p>}
              {from.roles?.length > 0 && (
                <p className="mt-1 text-slate-700 dark:text-slate-300">{from.roles.map(roleLabel).join(', ')}</p>
              )}
              {request.message && (
                <blockquote className="mt-6 bg-[#ffd23f] p-5 text-lg leading-relaxed text-slate-900">“{request.message}”</blockquote>
              )}
            </div>
          </div>

          <p className="mt-8 text-lg">
            Accept and we'll introduce you both by email. Decline and they won't be notified.
          </p>

          {error && (
            <p role="alert" className="mt-4 flex items-center gap-2 font-semibold text-itc-red dark:text-red-400">
              <AlertCircle className="h-5 w-5 flex-shrink-0" /> {error}
            </p>
          )}

          <div className="mt-6 flex flex-wrap gap-3">
            <button type="button" onClick={() => decide('accept')} disabled={state === 'deciding'} className="btn-ink">
              {state === 'deciding' && <Loader2 className="h-4 w-4 animate-spin" />} Accept
            </button>
            <button type="button" onClick={() => decide('decline')} disabled={state === 'deciding'} className="btn-line disabled:opacity-60">
              Decline
            </button>
          </div>
        </div>
      )}

      {state === 'accepted' && (
        <Notice as="h1" dish="espresso" title="You're connected" actions={backToCommunity}>
          Check your inbox: we've sent you both an intro email with each other's contact.
        </Notice>
      )}
      {state === 'declined' && (
        <Notice as="h1" dish="empty" title="Request declined" actions={backToCommunity}>
          No worries, they won't be notified.
        </Notice>
      )}
    </Page>
  );
};

export default CommunityConnect;
