import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Link, useNavigate } from 'react-router-dom';
import { Linkedin, Search, Loader2, X, Send, Check, AlertCircle } from 'lucide-react';
import Page, { Notice } from './Page';
import { getCommunitySession, memberAuthHeaders, clearMemberSession } from '../lib/memberSession';
import { clearAdminSession } from '../lib/adminSession';
import { jobsTabIsNew } from '../lib/jobsClient';
import { ROLE_OPTIONS, LOOKING_FOR_OPTIONS, roleLabel, lookingForLabel, lookingForPhrase } from '../lib/communityOptions';

const API_URL = import.meta.env.VITE_API_URL || '';

const FLATS = ['bg-itc-basil text-white', 'bg-itc-red text-white', 'bg-[#ffd23f] text-slate-900', 'bg-[#ff8a2a] text-slate-900'];

const initialsOf = (profile) =>
  `${profile.firstName?.[0] || ''}${profile.lastName?.[0] || ''}`.toUpperCase();

const Avatar = ({ profile, index = 0, className = '', textClass = 'text-4xl' }) => {
  if (profile.profilePic) {
    return (
      <img
        src={profile.profilePic}
        alt={`${profile.firstName} ${profile.lastName}`}
        className={`object-cover ${className}`}
      />
    );
  }
  return (
    <div className={`${FLATS[index % FLATS.length]} flex items-center justify-center ${className}`}>
      <span className={`type-poster ${textClass}`}>{initialsOf(profile)}</span>
    </div>
  );
};

const roleLine = (roles = []) => roles.map(roleLabel).join(', ');
const jobLine = (person) => `${person.profession || ''}${person.company ? `, ${person.company}` : ''}`;

// Member-to-member connect (double opt-in: the other member accepts by email
// before any contact info is shared)
const ConnectSection = ({ profile, viewer }) => {
  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState('');
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState('');
  const [error, setError] = useState('');

  const isSelf = viewer && String(profile._id) === String(viewer.profileId);
  if (!viewer || isSelf) return null;

  if (!profile.openToConnect) {
    return (
      <p className="text-slate-700 dark:text-slate-300">
        {profile.firstName} isn't accepting connect requests right now.
      </p>
    );
  }

  const send = async () => {
    if (sending) return;
    setSending(true);
    setError('');
    try {
      const response = await fetch(`${API_URL}/api/community/connect`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...memberAuthHeaders() },
        body: JSON.stringify({ toProfileId: profile._id, message }),
      });
      const data = await response.json();
      if (!response.ok || !data.success) throw new Error(data.message || 'Something went wrong.');
      setSent(data.message);
    } catch (err) {
      setError(err.message || 'Something went wrong. Please try again.');
    } finally {
      setSending(false);
    }
  };

  if (sent) {
    return (
      <p className="flex items-center justify-center gap-2 text-sm text-itc-basil dark:text-emerald-400 font-medium">
        <Check className="w-4 h-4 flex-shrink-0" /> {sent}
      </p>
    );
  }

  if (!open) {
    return (
      <button
        onClick={() => setOpen(true)}
        className="btn-ink w-full"
      >
        <Send className="w-4 h-4" />
        Ask for an intro
      </button>
    );
  }

  return (
    <div className="space-y-3">
      <textarea
        value={message}
        onChange={(e) => setMessage(e.target.value)}
        rows={3}
        maxLength={500}
        autoFocus
        placeholder={`Tell ${profile.firstName} why you'd like to connect...`}
        className="field resize-none"
      />
      <p className="text-sm text-slate-600 dark:text-slate-300">
        {profile.firstName} gets an email with your message. If they accept, we introduce you both. Your email stays private until then.
      </p>
      {error && (
        <p className="flex items-center gap-2 text-sm font-semibold text-itc-red dark:text-red-400">
          <AlertCircle className="w-4 h-4 flex-shrink-0" /> {error}
        </p>
      )}
      <button
        onClick={send}
        disabled={sending}
        className="btn-ink w-full"
      >
        {sending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
        Send the request
      </button>
    </div>
  );
};

// Profile Modal
const ProfileModal = ({ profile, index, viewer, isHot = false, onClose }) => {
  useEffect(() => {
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = 'unset'; };
  }, []);

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
      onClick={onClose}
    >
      <motion.div
        role="dialog"
        aria-modal="true"
        aria-label={`${profile.firstName} ${profile.lastName}`}
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, y: 20 }}
        onClick={(e) => e.stopPropagation()}
        className="relative grid max-h-[90vh] w-full max-w-4xl overflow-y-auto bg-white dark:bg-slate-950 md:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]"
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="absolute right-4 top-4 z-10 grid h-11 w-11 place-items-center rounded-full bg-slate-900 text-white transition-colors hover:bg-itc-basil"
        >
          <X className="h-5 w-5" />
        </button>
        <Avatar profile={profile} index={index} className="h-72 w-full md:h-full md:min-h-[30rem]" textClass="text-9xl" />

        <div className="flex flex-col gap-5 p-6 md:p-8">
          <div>
            <h2 className="type-poster pr-12 text-5xl md:text-6xl">{profile.firstName} {profile.lastName}</h2>
            <p className="mt-3 text-lg font-semibold">{jobLine(profile)}</p>
            {profile.roles?.length > 0 && <p className="mt-1 text-slate-700 dark:text-slate-300">{roleLine(profile.roles)}</p>}
            <p className="mt-1 text-slate-700 dark:text-slate-300">
              {profile.memberNumber != null && `Member #${String(profile.memberNumber).padStart(3, '0')}`}
              {profile.isFounder && `${profile.memberNumber != null ? ', ' : ''}founding team`}
              {isHot && <span className="ml-2 bg-[#ffd23f] px-2 py-0.5 font-semibold text-slate-900">Most viewed today</span>}
            </p>
          </div>
          {profile.lookingFor?.length > 0 && (
            <p className="bg-itc-basil p-4 font-semibold text-white">Looking for {profile.lookingFor.map((item) => lookingForLabel(item).toLowerCase()).join(', ')}</p>
          )}
          {profile.bio && <p className="whitespace-pre-line leading-relaxed">{profile.bio}</p>}
          <div className="mt-auto flex flex-col gap-3 pt-2">
            <ConnectSection profile={profile} viewer={viewer} />
            {profile.linkedIn && (
              <a href={profile.linkedIn} target="_blank" rel="noopener noreferrer" className="btn-line w-full">
                <Linkedin className="h-5 w-5" /> See their LinkedIn
              </a>
            )}
          </div>
        </div>
      </motion.div>
    </motion.div>
  );
};

// One person: a photo, a name, what they do. Members' view.
const ProfileCard = React.forwardRef(({ profile, onClick, index = 0, isSelf = false, isHot = false }, ref) => (
  <motion.button
    ref={ref}
    type="button"
    initial={{ opacity: 0 }}
    animate={{ opacity: 1 }}
    exit={{ opacity: 0 }}
    transition={{ duration: 0.3, delay: Math.min(index * 0.03, 0.3) }}
    onClick={onClick}
    className="group block w-full self-start text-left"
  >
    <span className="face relative block aspect-[4/5]">
      <Avatar profile={profile} index={index} className="h-full w-full" textClass="text-7xl" />
      {(isSelf || isHot) && (
        <span className="absolute left-0 top-0 bg-[#ffd23f] px-3 py-1.5 text-sm font-bold text-slate-900">
          {isSelf ? 'You, tap to edit' : 'Most viewed today'}
        </span>
      )}
    </span>
    <span className="mt-3 block text-lg font-bold leading-tight underline-offset-4 group-hover:underline">{profile.firstName} {profile.lastName}</span>
    <span className="mt-1 line-clamp-2 block text-slate-700 dark:text-slate-300">{jobLine(profile)}</span>
    {profile.lookingFor?.length > 0 && !isSelf && (
      <span className="mt-1 block text-sm font-semibold text-itc-basil dark:text-emerald-400">
        Looking for {lookingForLabel(profile.lookingFor[0]).toLowerCase()}{profile.lookingFor.length > 1 ? ` +${profile.lookingFor.length - 1}` : ''}
      </span>
    )}
  </motion.button>
));
ProfileCard.displayName = 'ProfileCard';

// The founding team is public, so visitors see them as they are.
const FounderCard = ({ entry, index = 0 }) => (
  <div>
    <div className="face aspect-[4/5]">
      <Avatar profile={entry} index={index} className="h-full w-full" textClass="text-7xl" />
    </div>
    <h3 className="mt-3 text-lg font-bold leading-tight">{entry.firstName} {entry.lastName}</h3>
    <p className="mt-1 line-clamp-2 text-slate-700 dark:text-slate-300">{entry.profession}</p>
  </div>
);

const FilterChip = ({ active, onClick, children }) => (
  <button type="button" aria-pressed={active} onClick={onClick} className={`pick ${active ? 'pick-on' : ''}`}>{children}</button>
);

// What visitors get: the founding team, what members are after (never who),
// and the way in. No blurred faces or half names of people who are members-only.
const LockedDirectory = ({ data }) => {
  const founders = data.teaser
    .filter((t) => t.isFounder)
    .sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));
  const wishes = data.teaser
    .filter((t) => !t.isFounder && t.lookingFor?.length)
    .flatMap((t) => t.lookingFor.map((l) => ({ profession: t.profession, phrase: lookingForPhrase(l) })))
    .slice(0, 6);
  const roles = Object.entries(data.stats.roles || {});

  return (
    <div className="space-y-20">
      {founders.length > 0 && (
        <section>
          <h2 className="type-poster mb-8 text-5xl md:text-7xl">The founding team</h2>
          <div className="grid grid-cols-2 gap-x-5 gap-y-10 md:grid-cols-3 lg:grid-cols-4">
            {founders.map((entry, index) => <FounderCard key={index} entry={entry} index={index} />)}
          </div>
        </section>
      )}

      <section className="grid gap-12 lg:grid-cols-2 lg:gap-20">
        {wishes.length > 0 && (
          <div>
            <h2 className="type-poster mb-6 text-5xl md:text-6xl">Right now, inside</h2>
            <ul className="border-t-[3px] border-slate-900 dark:border-slate-300">
              {wishes.map((item, i) => (
                <li key={i} className="border-b-[3px] border-slate-900 py-4 text-lg dark:border-slate-300">
                  <strong>{item.profession}</strong> is {item.phrase}
                </li>
              ))}
            </ul>
          </div>
        )}
        <div className="self-start bg-[#ffd23f] p-7 text-slate-900 md:p-10">
          <h2 className="type-poster text-5xl md:text-6xl">The rest is for members</h2>
          <p className="mt-5 text-lg leading-relaxed">
            Members see every profile, filter by role and ask for intros. Already one of us? Sign in with your email, no password needed.
          </p>
          {roles.length > 0 && (
            <p className="mt-4 text-lg font-semibold">
              {roles.map(([role, n]) => `${n} ${roleLabel(role).toLowerCase()}${n > 1 ? 's' : ''}`).join(', ')}.
            </p>
          )}
          <div className="mt-7 flex flex-wrap gap-3">
            <Link to="/community/manage" className="btn-ink !bg-slate-900 !text-white">Member sign in</Link>
            <Link to="/community/join" className="btn-line">Apply to join</Link>
          </div>
        </div>
      </section>
    </div>
  );
};

const Community = () => {
  const [jobsNew] = useState(jobsTabIsNew);
  const navigate = useNavigate();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [roleFilter, setRoleFilter] = useState(null);
  const [lookingFilter, setLookingFilter] = useState(null);
  const [selected, setSelected] = useState(null);
  const [refresh, setRefresh] = useState(0);

  useEffect(() => {
    const fetchProfiles = async () => {
      setLoading(true);
      try {
        const hadSession = !!getCommunitySession();
        const response = await fetch(`${API_URL}/api/community/profiles`, {
          headers: memberAuthHeaders(),
        });
        const payload = await response.json();
        if (payload.success) {
          // Session was revoked or expired server-side — drop the stale token
          if (hadSession && !payload.memberView) clearMemberSession();
          setData(payload);
        }
      } catch (err) {
        console.error('Failed to load community profiles:', err);
      } finally {
        setLoading(false);
      }
    };
    fetchProfiles();
  }, [refresh]);

  // Count a profile view when a member opens someone's card
  useEffect(() => {
    if (!selected || !data?.memberView) return;
    const profileId = selected.profile._id;
    if (String(profileId) === String(data.viewer?.profileId)) return;
    fetch(`${API_URL}/api/community/view`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...memberAuthHeaders() },
      body: JSON.stringify({ profileId }),
    }).catch(() => {});
  }, [selected, data]);

  const handleSignOut = async () => {
    try {
      await fetch(`${API_URL}/api/community/session`, { method: 'DELETE', headers: memberAuthHeaders() });
    } catch {
      // best effort — local sign-out below is what matters
    }
    clearMemberSession();
    // Admins get in here with their admin session, so a sign-out that left it
    // in place wouldn't lock the directory again.
    clearAdminSession();
    setSelected(null);
    setRefresh((n) => n + 1);
  };

  const memberView = data?.memberView;
  const profiles = memberView ? data.profiles : [];

  // Founders first (oldest-first = seed order), then community members newest-first
  const founders = profiles
    .filter((p) => p.isFounder)
    .sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));
  const members = profiles.filter((p) => !p.isFounder);
  const allProfiles = [...founders, ...members];

  const filteredProfiles = allProfiles.filter((profile) => {
    if (roleFilter && !(profile.roles || []).includes(roleFilter)) return false;
    if (lookingFilter && !(profile.lookingFor || []).includes(lookingFilter)) return false;
    if (!searchTerm) return true;
    const haystack = `${profile.firstName} ${profile.lastName} ${profile.profession || ''} ${profile.company || ''}`.toLowerCase();
    return haystack.includes(searchTerm.toLowerCase());
  });

  return (
    <Page
      tone="green"
      title={data?.count ? `Meet all ${data.count} of us` : 'Meet the community'}
      lead="The founders, engineers, investors and tech people of the Italian Tech Club in New York."
      dish="tiramisu"
      actions={memberView ? (
        <>
          <Link to="/community/manage" className="btn-white">
            <Avatar profile={data.viewer} className="h-8 w-8 rounded-full" textClass="text-sm" />
            {data.viewer?.firstName}, edit your profile
          </Link>
          <Link to="/community/jobs" className="btn-line">
            Jobs {jobsNew && <span className="rounded-full bg-[#ffd23f] px-2 text-sm font-bold text-slate-900">New</span>}
          </Link>
          <Link to="/community/perks" className="btn-line">Perks</Link>
          <button type="button" onClick={handleSignOut} className="min-h-[44px] px-3 font-semibold underline-offset-4 hover:underline">Sign out</button>
        </>
      ) : (
        <>
          <Link to="/community/join" className="btn-white">Apply to join</Link>
          <Link to="/community/manage" className="btn-line">Member sign in</Link>
        </>
      )}
    >
      {/* Modal */}
      <AnimatePresence>
        {selected && (
          <ProfileModal
            profile={selected.profile}
            index={selected.index}
            viewer={data?.viewer}
            isHot={String(selected.profile._id) === String(data?.hotProfileId)}
            onClose={() => setSelected(null)}
          />
        )}
      </AnimatePresence>

      <div>
        {/* Loading indicator */}
        {loading && (
          <div className="flex items-center justify-center gap-2 text-slate-600 dark:text-slate-300 text-sm mb-6 py-12">
            <Loader2 className="w-4 h-4 animate-spin" />
            Loading community members...
          </div>
        )}

        {/* Visitor (locked) experience */}
        {!loading && data && !memberView && <LockedDirectory data={data} />}

        {/* Member experience */}
        {!loading && memberView && (
          <>
            {/* Search + Filters */}
            <div className="mb-12 space-y-5">
              <div className="relative">
                <Search className="absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 text-slate-600 dark:text-slate-300" />
                <input
                  type="text"
                  placeholder="Search by name, profession, or company..."
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  className="field !pl-12 text-lg"
                />
              </div>
              <div className="flex flex-col gap-2 sm:flex-row sm:items-start">
                <span className="w-full font-semibold sm:mr-1 sm:w-24 sm:shrink-0 sm:pt-2">Role</span>
                <div className="pick-row">
                {ROLE_OPTIONS.map((option) => (
                  <FilterChip
                    key={option.value}
                    active={roleFilter === option.value}
                    onClick={() => setRoleFilter(roleFilter === option.value ? null : option.value)}
                  >
                    {option.label}
                  </FilterChip>
                ))}
                </div>
              </div>
              <div className="flex flex-col gap-2 sm:flex-row sm:items-start">
                <span className="w-full font-semibold sm:mr-1 sm:w-24 sm:shrink-0 sm:pt-2">Looking for</span>
                <div className="pick-row">
                {LOOKING_FOR_OPTIONS.map((option) => (
                  <FilterChip
                    key={option.value}
                    active={lookingFilter === option.value}
                    onClick={() => setLookingFilter(lookingFilter === option.value ? null : option.value)}
                  >
                    {option.label}
                  </FilterChip>
                ))}
                </div>
              </div>
            </div>

            {/* No Results */}
            {filteredProfiles.length === 0 && (
              <Notice dish="empty" title="Nobody by that description">Try fewer filters, or another name.</Notice>
            )}

            {/* Grid */}
            {filteredProfiles.length > 0 && (
              <div className="grid grid-cols-2 gap-x-5 gap-y-10 md:grid-cols-3 lg:grid-cols-4">
                <AnimatePresence mode="popLayout">
                  {filteredProfiles.map((profile, index) => {
                    const isSelf = String(profile._id) === String(data.viewer?.profileId);
                    return (
                      <ProfileCard
                        key={profile._id || profile.id}
                        profile={profile}
                        index={index}
                        isSelf={isSelf}
                        isHot={String(profile._id) === String(data.hotProfileId)}
                        onClick={() => (isSelf ? navigate('/community/manage') : setSelected({ profile, index }))}
                      />
                    );
                  })}
                </AnimatePresence>
              </div>
            )}
          </>
        )}
      </div>
    </Page>
  );
};

export default Community;
