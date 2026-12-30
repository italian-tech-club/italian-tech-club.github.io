import React, { useState, useEffect, useRef } from 'react';
import { motion } from 'framer-motion';
import { Link, useNavigate } from 'react-router-dom';
import {
  Upload, Check, AlertCircle, Loader2, Trash2, Save, Clock, Copy, Handshake, CreditCard,
} from 'lucide-react';
import ImageCropper from './ImageCropper';
import Page from './Page';
import { setMemberSession, clearMemberSession, getCommunitySession, memberAuthHeaders } from '../lib/memberSession';
import { ROLE_OPTIONS, LOOKING_FOR_OPTIONS } from '../lib/communityOptions';
import { cardImageKey } from '../lib/cardArt';
import { Credential, CardActions } from './MemberCard';

const PROFILE_PIC_SIZE = 800;
const MAX_FILE_SIZE_MB = 5;
const API_URL = import.meta.env.VITE_API_URL || '';

const inputClasses = (hasError) => `field ${hasError ? 'field-wrong' : ''}`;

const cardClasses = 'w-full';

// Multi-select pill picker for roles / looking-for
const TogglePills = ({ options, selected = [], onToggle }) => (
  <div className="flex flex-wrap gap-2">
    {options.map((option) => {
      const active = selected.includes(option.value);
      return (
        <button
          key={option.value}
          type="button"
          onClick={() => onToggle(option.value)}
          className={`pick ${active ? 'pick-on' : ''}`}
        >
          {option.label}
        </button>
      );
    })}
  </div>
);

// Entry screen (no token): claim/manage by email, or request to claim with a new email
const ManageEntry = () => {
  const [mode, setMode] = useState('link'); // 'link' | 'claim'

  return (
    <div className="mx-auto w-full max-w-xl">
      <div className="mb-10 flex flex-wrap gap-2">
        {[['link', 'I have my email'], ['claim', 'Lost access']].map(([key, label]) => (
          <button
            key={key}
            onClick={() => setMode(key)}
            className={`pick ${mode === key ? 'pick-on' : ''}`}
          >
            {label}
          </button>
        ))}
      </div>
      {mode === 'link' ? <RequestLink /> : <ClaimRequestForm />}
    </div>
  );
};

// Claim/manage by the email on file → sends a magic link
const RequestLink = () => {
  const [email, setEmail] = useState('');
  const [loading, setLoading] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!email || loading) return;
    setLoading(true);
    setError('');
    try {
      const response = await fetch(`${API_URL}/api/community/manage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email }),
      });
      if (response.ok) setSent(true);
      else setError('Something went wrong. Please try again.');
    } catch {
      setError('Could not reach the server. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <motion.form initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} onSubmit={handleSubmit} className={cardClasses}>
      <h1 className="type-poster text-6xl md:text-7xl">Member sign in</h1>

      {sent ? (
        <p className="mt-5 mb-6 text-lg leading-relaxed">
          If a profile with <span className="font-medium text-slate-700 dark:text-slate-300">{email}</span> exists,
          a sign-in link is on its way. Check your inbox — the link expires in 60 minutes.
        </p>
      ) : (
        <>
          <p className="mt-5 mb-6 text-lg leading-relaxed">
            Enter the email you registered with — we'll send you a sign-in link. No password needed.
          </p>
          <input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="mario@example.com"
            autoFocus
            className={inputClasses(false)}
          />
          {error && (
            <p className="flex items-center gap-2 text-sm font-semibold text-itc-red dark:text-red-400 mt-3">
              <AlertCircle className="w-4 h-4 flex-shrink-0" /> {error}
            </p>
          )}
          <button
            type="submit"
            disabled={loading || !email}
            className="btn-ink w-full mt-6"
          >
            {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Email me a sign-in link'}
          </button>
          <p className="mt-4 text-sm">
            By signing in you agree to our{' '}
            <Link to="/terms" className="text-itc-basil dark:text-emerald-400 hover:underline">Terms</Link> and{' '}
            <Link to="/privacy" className="text-itc-basil dark:text-emerald-400 hover:underline">Privacy Policy</Link>.
          </p>
        </>
      )}
    </motion.form>
  );
};

// Lost access to the registered email → request to take over with a new one (admin approves)
const ClaimRequestForm = () => {
  const [form, setForm] = useState({ fullName: '', currentEmail: '', newEmail: '', message: '', agreedToTerms: false });
  const [loading, setLoading] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState('');

  const set = (field) => (e) => setForm((f) => ({ ...f, [field]: e.target.value }));

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (loading) return;
    setError('');
    if (!form.fullName.trim() || !form.newEmail.trim()) {
      setError('Your name and the new email are required.');
      return;
    }
    if (!form.agreedToTerms) {
      setError('Please confirm you are 13+ and agree to the Terms and Privacy Policy.');
      return;
    }
    setLoading(true);
    try {
      const response = await fetch(`${API_URL}/api/community/claim-request`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(form),
      });
      const data = await response.json();
      if (response.ok && data.success) setSent(true);
      else setError(data.message || 'Something went wrong. Please try again.');
    } catch {
      setError('Could not reach the server. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  if (sent) {
    return (
      <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} className={`${cardClasses} text-center`}>
        <div className="w-16 h-16 bg-itc-green/10 dark:bg-itc-green/20 rounded-full flex items-center justify-center mx-auto mb-6">
          <Check className="w-8 h-8 text-itc-basil dark:text-emerald-400" />
        </div>
        <h2 className="panel-title mb-2">Request received</h2>
        <p className="text-slate-700 dark:text-slate-300 text-sm">
          An admin will review your request. Once approved, you'll get an email at{' '}
          <span className="font-medium text-slate-700 dark:text-slate-300">{form.newEmail}</span> to sign in.
        </p>
      </motion.div>
    );
  }

  return (
    <motion.form initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} onSubmit={handleSubmit} className={cardClasses}>
      <h1 className="type-poster text-6xl md:text-7xl">Claim with a new email</h1>
      <p className="mt-5 mb-6 text-lg leading-relaxed">
        No longer have access to the email on file? Request to take ownership with a new one — an admin will approve it.
      </p>

      <div className="space-y-3">
        <input type="text" value={form.fullName} onChange={set('fullName')} placeholder="Your full name (as registered) *" className={inputClasses(false)} />
        <input type="email" value={form.currentEmail} onChange={set('currentEmail')} placeholder="Old email on file (if you know it)" className={inputClasses(false)} />
        <input type="email" value={form.newEmail} onChange={set('newEmail')} placeholder="New email you want to use *" className={inputClasses(false)} />
        <textarea value={form.message} onChange={set('message')} rows={3} maxLength={1000} placeholder="Anything that helps us verify it's you (optional)" className={`${inputClasses(false)} resize-none`} />
      </div>

      <label className="flex items-start gap-3 cursor-pointer mt-4">
        <input
          type="checkbox"
          checked={form.agreedToTerms}
          onChange={(e) => setForm((f) => ({ ...f, agreedToTerms: e.target.checked }))}
          className="mt-0.5 w-5 h-5 flex-shrink-0 rounded border-slate-900 dark:border-slate-500 text-itc-basil dark:text-emerald-400 focus:ring-itc-green/30 accent-itc-green"
        />
        <span className="text-sm text-slate-700 dark:text-slate-300">
          I am 13 or older and agree to the{' '}
          <Link to="/terms" target="_blank" className="text-itc-basil dark:text-emerald-400 font-medium hover:underline" onClick={(e) => e.stopPropagation()}>
            Terms of Service
          </Link>{' '}and{' '}
          <Link to="/privacy" target="_blank" className="text-itc-basil dark:text-emerald-400 font-medium hover:underline" onClick={(e) => e.stopPropagation()}>
            Privacy Policy
          </Link>.
        </span>
      </label>

      {error && (
        <p className="flex items-center gap-2 text-sm font-semibold text-itc-red dark:text-red-400 mt-3">
          <AlertCircle className="w-4 h-4 flex-shrink-0" /> {error}
        </p>
      )}

      <button
        type="submit"
        disabled={loading}
        className="btn-ink w-full mt-6"
      >
        {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Send the request'}
      </button>
    </motion.form>
  );
};

// Confirm a pending primary-email change (arrived via emailToken link)
const ConfirmEmailChange = ({ emailToken }) => {
  const [state, setState] = useState('loading'); // 'loading' | 'ok' | 'error'
  const [message, setMessage] = useState('');
  const [email, setEmail] = useState('');

  useEffect(() => {
    const run = async () => {
      try {
        const response = await fetch(`${API_URL}/api/community/manage?emailToken=${encodeURIComponent(emailToken)}`);
        const data = await response.json();
        if (response.ok && data.success) {
          setEmail(data.email || '');
          setState('ok');
        } else {
          setMessage(data.message || 'This confirmation link is invalid or has expired.');
          setState('error');
        }
      } catch {
        setMessage('Could not reach the server. Please try again.');
        setState('error');
      }
    };
    run();
  }, [emailToken]);

  if (state === 'loading') {
    return (
      <div className="flex items-center justify-center gap-3 text-slate-600 dark:text-slate-300 py-20">
        <Loader2 className="w-5 h-5 animate-spin" /> Confirming your new email...
      </div>
    );
  }

  return (
    <div className={`${cardClasses} text-center`}>
      <div className={`w-16 h-16 rounded-full flex items-center justify-center mx-auto mb-6 ${state === 'ok' ? 'bg-itc-green/10 dark:bg-itc-green/20' : 'bg-red-100 dark:bg-red-900/20'}`}>
        {state === 'ok' ? <Check className="w-8 h-8 text-itc-basil dark:text-emerald-400" /> : <AlertCircle className="w-8 h-8 text-red-500" />}
      </div>
      <h2 className="panel-title mb-2">
        {state === 'ok' ? 'Email updated!' : 'Link invalid'}
      </h2>
      <p className="text-slate-700 dark:text-slate-300 mb-6 text-sm">
        {state === 'ok'
          ? <>Your profile now uses <span className="font-medium text-slate-700 dark:text-slate-300">{email}</span> as its primary email.</>
          : message}
      </p>
      <a
        href="/community/manage"
        className="btn-ink"
      >
        Manage my profile
      </a>
    </div>
  );
};

// Change the primary email while signed in (manage token or member session)
const ChangeEmailSection = ({ token, currentEmail }) => {
  const [open, setOpen] = useState(false);
  const [newEmail, setNewEmail] = useState('');
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const submit = async () => {
    if (!newEmail || loading) return;
    setLoading(true);
    setError('');
    setMessage('');
    try {
      const authQS = token ? `?token=${encodeURIComponent(token)}` : '';
      const response = await fetch(`${API_URL}/api/community/manage${authQS}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(token ? {} : memberAuthHeaders()) },
        body: JSON.stringify({ action: 'change-email', newEmail }),
      });
      const data = await response.json();
      if (response.ok && data.success) {
        setMessage(data.message || `Check ${newEmail} to confirm the change.`);
        setNewEmail('');
      } else {
        setError(data.message || 'Something went wrong.');
      }
    } catch {
      setError('Could not reach the server. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="panel">
      <button type="button" onClick={() => setOpen((o) => !o)} className="w-full flex items-center justify-between text-left">
        <span className="flex items-center gap-2 panel-title">
          Primary email
        </span>
        <span className="text-sm text-slate-600 dark:text-slate-300">{open ? 'Cancel' : 'Change'}</span>
      </button>
      <p className="text-sm text-slate-600 dark:text-slate-300 mt-2">
        Currently <span className="font-medium text-slate-700 dark:text-slate-300">{currentEmail}</span> — never shown publicly.
      </p>

      {open && (
        <div className="mt-4 space-y-3">
          <input
            type="email"
            value={newEmail}
            onChange={(e) => setNewEmail(e.target.value)}
            placeholder="new-email@example.com"
            className={inputClasses(false)}
          />
          <p className="text-sm text-slate-600 dark:text-slate-300">We'll send a confirmation link to the new address. It becomes your primary email only after you click it.</p>
          {error && <p className="flex items-center gap-2 text-sm font-semibold text-itc-red dark:text-red-400"><AlertCircle className="w-4 h-4 flex-shrink-0" /> {error}</p>}
          {message && <p className="flex items-center gap-2 text-sm text-itc-basil dark:text-emerald-400"><Check className="w-4 h-4 flex-shrink-0" /> {message}</p>}
          <button
            type="button"
            onClick={submit}
            disabled={loading || !newEmail}
            className="btn-ink btn-small"
          >
            {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Send the confirmation'}
          </button>
        </div>
      )}
    </div>
  );
};

// Personal referral link — invited applicants show up flagged for admins
const InviteCard = ({ inviteCode }) => {
  const [copied, setCopied] = useState(false);
  const inviteUrl = `${window.location.origin}/community/join?ref=${inviteCode}`;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(inviteUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard unavailable — the URL is visible to copy manually.
    }
  };

  return (
    <div className="panel">
      <h2 className="panel-title mb-2 flex items-center gap-2">
        Invite someone
      </h2>
      <p className="text-sm text-slate-600 dark:text-slate-300 mb-4">
        Know an Italian in tech who belongs here? Share your personal link — applications through it carry your name.
      </p>
      <div className="flex gap-2">
        <input
          type="text"
          readOnly
          value={inviteUrl}
          onFocus={(e) => e.target.select()}
          className="field flex-1"
        />
        <button
          type="button"
          onClick={copy}
          className="btn-ink btn-small flex-shrink-0"
        >
          {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
          {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
    </div>
  );
};

// The member's own card, live and shareable. Every approved member has one at
// /m/<cardSlug> — there is nothing to switch on, so this shows the card itself
// rather than settings for it.
const MemberCardSection = ({ profile }) => {
  if (!profile.cardSlug) return null;

  const card = {
    slug: profile.cardSlug,
    firstName: profile.firstName,
    lastName: profile.lastName,
    profession: profile.profession,
    company: profile.company,
    profilePic: profile.profilePic,
    memberNumber: profile.memberNumber,
    memberSince: profile.memberSince,
    isFounder: profile.isFounder,
  };

  return (
    <div className="overflow-hidden border-2 border-slate-900 dark:border-slate-500 bg-card-ink">
      <div className="px-6 pt-6 sm:px-8 sm:pt-8">
        <h2 className="mb-2 flex items-center gap-2 text-base font-bold text-white">
          <CreditCard className="h-5 w-5 text-itc-basil dark:text-emerald-400" /> Your member card
        </h2>
        <p className="text-sm text-card-smoke">
          Live at <span className="font-serial text-card-mute">/m/{profile.cardSlug}</span> — your name, photo,
          what you do, and your number. Nothing else.
        </p>
      </div>

      <div className="flex flex-col items-center gap-8 px-6 py-8 sm:px-8 sm:py-10">
        <Credential card={card} />
        <CardActions card={card} />
      </div>
    </div>
  );
};

// Edit / delete / change-email of own profile. Reached either with a magic-link
// token (?token=) or with a stored member session (token = null).
const EditProfile = ({ token }) => {
  const navigate = useNavigate();
  const [profile, setProfile] = useState(null);
  // What is actually stored, as opposed to what the form currently holds. The
  // card is public, so it has to follow saved data and not keystrokes.
  const [savedProfile, setSavedProfile] = useState(null);
  const [stats, setStats] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [done, setDone] = useState(null); // null | 'saved' | 'deleted'
  const [showCropper, setShowCropper] = useState(false);
  const [selectedFile, setSelectedFile] = useState(null);
  const [picError, setPicError] = useState('');
  const fileInputRef = useRef(null);

  const authQS = token ? `?token=${encodeURIComponent(token)}` : '';
  const authHeaders = token ? {} : memberAuthHeaders();

  useEffect(() => {
    const load = async () => {
      try {
        const response = await fetch(`${API_URL}/api/community/manage${authQS}`, { headers: authHeaders });
        const data = await response.json();
        if (response.ok && data.success) {
          // A magic link is a sign-in, not an edit intent: store the session
          // and land on the directory. Editing happens later via "Edit profile".
          // (Pending applicants get no session — they fall through to the form.)
          if (data.sessionToken) {
            setMemberSession({ token: data.sessionToken, expiresAt: data.sessionExpiresAt, member: data.member });
            navigate('/community', { replace: true });
            return;
          }
          setProfile(data.profile);
          setSavedProfile(data.profile);
          setStats(data.stats || null);
        } else {
          if (!token) clearMemberSession(); // stale session — force the entry screen next time
          setLoadError(data.message || 'This link is invalid or has expired.');
        }
      } catch {
        setLoadError('Could not reach the server. Please try again.');
      } finally {
        setLoading(false);
      }
    };
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  // Keep the stored link preview matching the profile. Rendering needs a canvas
  // and the loaded webfonts, so it can only happen in a browser — which makes
  // this the one place it can be done: the member is here whenever the data
  // that goes on the card changes. Sent on its own rather than folded into the
  // profile save, so the image and a base64 photo never share a request body.
  const storedImageKey = savedProfile?.cardImageKey;
  const wantedImageKey = savedProfile?.cardSlug ? cardImageKey(savedProfile) : null;

  useEffect(() => {
    if (!wantedImageKey || wantedImageKey === storedImageKey) return undefined;
    let cancelled = false;

    (async () => {
      try {
        const { renderCardImage } = await import('../lib/cardArt');
        const cardImage = await renderCardImage(savedProfile);
        if (cancelled) return;
        const response = await fetch(`${API_URL}/api/community/manage${authQS}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json', ...authHeaders },
          body: JSON.stringify({ cardImage, cardImageKey: wantedImageKey }),
        });
        if (!cancelled && response.ok) {
          setSavedProfile((prev) => (prev ? { ...prev, cardImageKey: wantedImageKey } : prev));
        }
      } catch {
        // The preview endpoint falls back to the club banner until this
        // succeeds; nothing the member is doing should fail because of it.
      }
    })();

    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wantedImageKey, storedImageKey]);

  const set = (field) => (e) => setProfile((prev) => ({ ...prev, [field]: e.target.value }));
  const toggleIn = (field) => (value) => setProfile((prev) => {
    const current = prev[field] || [];
    return {
      ...prev,
      [field]: current.includes(value) ? current.filter((v) => v !== value) : [...current, value],
    };
  });

  const handleFileChange = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) { setPicError('Please upload an image file'); return; }
    if (file.size > MAX_FILE_SIZE_MB * 1024 * 1024) { setPicError(`File size must be under ${MAX_FILE_SIZE_MB}MB`); return; }
    const reader = new FileReader();
    reader.onload = (event) => {
      const img = new Image();
      img.onload = () => {
        if (img.width < PROFILE_PIC_SIZE || img.height < PROFILE_PIC_SIZE) {
          setPicError(`Image must be at least ${PROFILE_PIC_SIZE}x${PROFILE_PIC_SIZE}px`);
          return;
        }
        setSelectedFile(file);
        setShowCropper(true);
        setPicError('');
      };
      img.src = event.target?.result;
    };
    reader.readAsDataURL(file);
  };

  const handleSave = async (e) => {
    e.preventDefault();
    setSaveError('');
    setSaving(true);
    try {
      const linkedIn = (profile.linkedIn || '').trim();
      const response = await fetch(`${API_URL}/api/community/manage${authQS}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', ...authHeaders },
        body: JSON.stringify({
          firstName: profile.firstName,
          lastName: profile.lastName,
          linkedIn: linkedIn && !/^https?:\/\//i.test(linkedIn) ? `https://${linkedIn}` : linkedIn,
          profilePic: profile.profilePic,
          profession: profile.profession,
          company: profile.company,
          bio: profile.bio,
          roles: profile.roles || [],
          lookingFor: profile.lookingFor || [],
          openToConnect: profile.openToConnect !== false,
        }),
      });
      const data = await response.json();
      if (!response.ok || !data.success) throw new Error(data.message || 'Failed to save');
      setSavedProfile(profile);
      setDone('saved');
    } catch (error) {
      setSaveError(error.message || 'Something went wrong. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!window.confirm('Delete your profile? This cannot be undone.')) return;
    setDeleting(true);
    setSaveError('');
    try {
      const response = await fetch(`${API_URL}/api/community/manage${authQS}`, { method: 'DELETE', headers: authHeaders });
      const data = await response.json();
      if (!response.ok || !data.success) throw new Error(data.message || 'Failed to delete');
      clearMemberSession();
      setDone('deleted');
    } catch (error) {
      setSaveError(error.message || 'Something went wrong. Please try again.');
    } finally {
      setDeleting(false);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center gap-3 text-slate-600 dark:text-slate-300 py-20">
        <Loader2 className="w-5 h-5 animate-spin" /> {token ? 'Signing you in...' : 'Loading your profile...'}
      </div>
    );
  }

  if (loadError) {
    return (
      <div className={`${cardClasses} text-center`}>
        <AlertCircle className="w-10 h-10 text-red-500 mx-auto mb-4" />
        <p className="text-slate-700 dark:text-slate-300 mb-6">{loadError}</p>
        <a
          href="/community/manage"
          className="btn-ink"
        >
          Request a new link
        </a>
      </div>
    );
  }

  if (done) {
    return (
      <div className={`${cardClasses} text-center`}>
        <div className="w-16 h-16 bg-itc-green/10 dark:bg-itc-green/20 rounded-full flex items-center justify-center mx-auto mb-6">
          <Check className="w-8 h-8 text-itc-basil dark:text-emerald-400" />
        </div>
        <h2 className="panel-title mb-2">
          {done === 'saved' ? 'Profile updated!' : 'Profile deleted'}
        </h2>
        <p className="text-slate-700 dark:text-slate-300 mb-6">
          {done === 'saved'
            ? (profile.status === 'pending'
                ? 'Saved! Your profile will go live once our team approves it.'
                : 'Your changes are live on the community page.')
            : 'Your profile has been removed. Ci vediamo, hopefully at an event!'}
        </p>
        <Link
          to="/community"
          className="btn-ink"
        >
          Back to the community
        </Link>
      </div>
    );
  }

  return (
    <motion.form initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} onSubmit={handleSave} className="mx-auto w-full max-w-3xl space-y-14">
      {showCropper && selectedFile && (
        <ImageCropper
          imageFile={selectedFile}
          onCropComplete={(cropped) => {
            setProfile((prev) => ({ ...prev, profilePic: cropped }));
            setShowCropper(false);
            setSelectedFile(null);
          }}
          onCancel={() => {
            setShowCropper(false);
            setSelectedFile(null);
            if (fileInputRef.current) fileInputRef.current.value = '';
          }}
          outputSize={PROFILE_PIC_SIZE}
        />
      )}

      {profile.status === 'pending' && (
        <div className="flex items-start gap-2 p-4 bg-amber-50 dark:bg-amber-900/20 border-2 border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-300 text-sm">
          <Clock className="w-5 h-5 flex-shrink-0 mt-0.5" />
          <span>Your profile is awaiting admin approval. You can edit it now — it goes live once approved.</span>
        </div>
      )}

      {/* Member stats — private, only the owner ever sees these */}
      {profile.status === 'approved' && (
        <dl className="grid grid-cols-3 gap-5">
          {[
            ['Member', profile.memberNumber != null ? `#${String(profile.memberNumber).padStart(3, '0')}` : 'None yet'],
            ['Views this week', stats?.viewsLast7Days ?? 0],
            ['Views so far', stats?.totalViews ?? 0],
          ].map(([label, value]) => (
            <div key={label} className="flex flex-col-reverse justify-end border-t-[3px] border-slate-900 pt-3 dark:border-slate-300">
              <dt className="font-semibold">{label}</dt>
              <dd className="type-poster text-4xl md:text-6xl">{value}</dd>
            </div>
          ))}
        </dl>
      )}

      <div className="panel">
        <h2 className="type-poster mb-8 text-6xl md:text-7xl">Your profile</h2>

        <div className="flex items-center gap-6 mb-6">
          {profile.profilePic ? (
            <img src={profile.profilePic} alt="Profile" className="w-24 h-24 object-cover" />
          ) : (
            <div className="w-24 h-24 bg-itc-basil flex items-center justify-center">
              <span className="text-2xl font-bold text-white">
                {`${profile.firstName?.[0] || ''}${profile.lastName?.[0] || ''}`.toUpperCase()}
              </span>
            </div>
          )}
          <div>
            <label className="inline-flex items-center gap-2 px-4 py-2.5 rounded-full text-sm font-medium bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700 cursor-pointer transition-colors">
              <Upload className="w-4 h-4" /> {profile.profilePic ? 'Change photo' : 'Add photo'}
              <input ref={fileInputRef} type="file" accept="image/*" className="hidden" onChange={handleFileChange} />
            </label>
            {picError && <p className="text-sm font-semibold text-itc-red dark:text-red-400 mt-2">{picError}</p>}
          </div>
        </div>

        <div className="grid sm:grid-cols-2 gap-4 mb-4">
          <div>
            <label className="mb-2 block font-semibold">First name *</label>
            <input type="text" required value={profile.firstName} onChange={set('firstName')} className={inputClasses(false)} />
          </div>
          <div>
            <label className="mb-2 block font-semibold">Last name *</label>
            <input type="text" required value={profile.lastName} onChange={set('lastName')} className={inputClasses(false)} />
          </div>
        </div>

        <div className="mb-4">
          <label className="mb-2 block font-semibold">LinkedIn profile</label>
          <input type="text" value={profile.linkedIn || ''} onChange={set('linkedIn')} placeholder="linkedin.com/in/yourprofile" className={inputClasses(false)} />
        </div>

        <div className="grid sm:grid-cols-2 gap-4 mb-4">
          <div>
            <label className="mb-2 block font-semibold">Profession *</label>
            <input type="text" required value={profile.profession} onChange={set('profession')} className={inputClasses(false)} />
          </div>
          <div>
            <label className="mb-2 block font-semibold">Company</label>
            <input type="text" value={profile.company} onChange={set('company')} className={inputClasses(false)} />
          </div>
        </div>

        <div>
          <label className="mb-2 block font-semibold">Bio</label>
          <textarea value={profile.bio} onChange={set('bio')} rows={4} maxLength={500} className={`${inputClasses(false)} resize-none`} />
          <p className="text-sm text-slate-600 dark:text-slate-300 text-right mt-1">{(profile.bio || '').length}/500</p>
        </div>
      </div>

      {/* Community signals: roles, looking-for, connect availability */}
      <div className="panel">
        <h2 className="panel-title mb-2">
          How members find you
        </h2>
        <p className="text-sm text-slate-600 dark:text-slate-300 mb-6">
          Help other members find you — these power the directory badges and filters.
        </p>

        <div className="mb-6">
          <label className="mb-3 block font-semibold">I am a...</label>
          <TogglePills options={ROLE_OPTIONS} selected={profile.roles || []} onToggle={toggleIn('roles')} />
        </div>

        <div className="mb-6">
          <label className="mb-3 block font-semibold">I'm looking for...</label>
          <TogglePills options={LOOKING_FOR_OPTIONS} selected={profile.lookingFor || []} onToggle={toggleIn('lookingFor')} />
        </div>

        <div className="flex items-start justify-between gap-4 pt-4 border-t-2 border-slate-900 dark:border-slate-500">
          <div>
            <p className="flex items-center gap-2 text-sm font-medium text-slate-700 dark:text-slate-300">
              <Handshake className="w-4 h-4 text-itc-basil dark:text-emerald-400" /> Open to connect
            </p>
            <p className="text-sm text-slate-600 dark:text-slate-300 mt-1">
              Members can request an intro. You approve by email before anyone gets your contact.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setProfile((prev) => ({ ...prev, openToConnect: prev.openToConnect === false }))}
            className={`relative w-12 h-7 rounded-full transition-colors flex-shrink-0 ${profile.openToConnect !== false ? 'bg-itc-basil' : 'bg-slate-300 dark:bg-slate-700'}`}
            aria-label="Toggle open to connect"
          >
            <span className={`absolute top-1 w-5 h-5 rounded-full bg-white transition-colors ${profile.openToConnect !== false ? 'left-6' : 'left-1'}`} />
          </button>
        </div>
      </div>

      {savedProfile && <MemberCardSection profile={savedProfile} />}

      {profile.inviteCode && <InviteCard inviteCode={profile.inviteCode} />}

      <ChangeEmailSection token={token} currentEmail={profile.email} />

      {saveError && (
        <div className="p-4 bg-red-50 dark:bg-red-900/20 border-2 border-red-200 dark:border-red-800 text-red-700 dark:text-red-300 text-sm flex items-start gap-2">
          <AlertCircle className="w-5 h-5 flex-shrink-0 mt-0.5" />
          <span>{saveError}</span>
        </div>
      )}

      <div className="flex flex-col sm:flex-row gap-3">
        <button
          type="submit"
          disabled={saving || deleting}
          className="btn-ink flex-1"
        >
          {saving ? <Loader2 className="w-5 h-5 animate-spin" /> : <Save className="w-5 h-5" />}
          Save changes
        </button>
        {!profile.isFounder && (
          <button
            type="button"
            onClick={handleDelete}
            disabled={saving || deleting}
            className="btn-line text-itc-red"
          >
            {deleting ? <Loader2 className="w-5 h-5 animate-spin" /> : <Trash2 className="w-5 h-5" />}
            Delete my profile
          </button>
        )}
      </div>
    </motion.form>
  );
};

const CommunityManage = () => {
  const [params] = useState(() => new URLSearchParams(window.location.search));
  const token = params.get('token');
  const emailToken = params.get('emailToken');

  // Strip tokens from the URL bar (kept in state for API calls)
  useEffect(() => {
    if (token || emailToken) {
      window.history.replaceState({}, '', window.location.pathname);
    }
  }, [token, emailToken]);

  return (
    <Page back={{ to: '/community', label: 'The community' }} footer={false}>
      <div className="flex flex-col">
        {emailToken
          ? <ConfirmEmailChange emailToken={emailToken} />
          : token
            ? <EditProfile token={token} />
            : getCommunitySession()
              ? <EditProfile token={null} />
              : <ManageEntry />}
      </div>
    </Page>
  );
};

export default CommunityManage;
