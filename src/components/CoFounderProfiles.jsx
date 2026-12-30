import React, { useState, useEffect, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Linkedin, Search, Loader2, X, ThumbsUp } from 'lucide-react';
import { Link } from 'react-router-dom';
import Page, { Notice } from './Page';

const API_URL = import.meta.env.VITE_API_URL || '';

const ROLE_CONFIG = {
  technical: { label: 'Technical' },
  'non-technical': { label: 'Non-technical' },
  design: { label: 'Design' },
  hybrid: { label: 'Hybrid' },
};

const STAGE_CONFIG = {
  idea: { label: 'Has an idea' },
  exploring: { label: 'Exploring' },
  building: { label: 'Already building' },
  experienced: { label: 'Serial founder' },
};

const COMMITMENT_CONFIG = {
  fulltime: { label: 'Full-time ready' },
  parttime: { label: 'Part-time to start' },
  depends: { label: 'Flexible' },
};

const PROMPT_CONFIG = {
  superpower: { label: 'Superpower' },
  obsession: { label: 'Obsessed with' },
  cofounder_type: { label: 'As a co-founder' },
  looking_for: { label: 'Looking for' },
  dealbreaker: { label: 'Dealbreaker' },
};

// Profile Modal Component
const ProfileModal = ({ profile, onClose, onLike, hasLiked }) => {
  const roleConfig = ROLE_CONFIG[profile.role] || ROLE_CONFIG.technical;
  const stageConfig = STAGE_CONFIG[profile.stage] || STAGE_CONFIG.exploring;
  const filledPrompts = Object.entries(profile.prompts || {}).filter(([_, value]) => value?.trim());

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
        className="relative grid max-h-[90vh] w-full max-w-5xl overflow-y-auto bg-white dark:bg-slate-950 md:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]"
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="absolute right-4 top-4 z-10 grid h-11 w-11 place-items-center rounded-full bg-slate-900 text-white transition-colors hover:bg-itc-basil"
        >
          <X className="h-5 w-5" />
        </button>
        <img src={profile.profilePic} alt={`${profile.firstName} ${profile.lastName}`} className="h-72 w-full object-cover md:h-full" />

        <div className="flex flex-col gap-6 p-6 md:p-8">
          <div>
            <h2 className="type-poster pr-12 text-5xl md:text-6xl">{profile.firstName} {profile.lastName}</h2>
            <p className="mt-3 text-lg font-semibold">
              {[roleConfig.label, stageConfig.label, COMMITMENT_CONFIG[profile.commitment]?.label].filter(Boolean).join(', ')}
            </p>
            {profile.industries?.length > 0 && <p className="mt-1 text-slate-700 dark:text-slate-300">Into {profile.industries.join(', ')}</p>}
            {(profile.views > 0 || profile.likes > 0) && (
              <p className="mt-1 text-slate-700 dark:text-slate-300">
                {[profile.views > 0 && `${profile.views} view${profile.views === 1 ? '' : 's'}`, profile.likes > 0 && `${profile.likes} like${profile.likes === 1 ? '' : 's'}`].filter(Boolean).join(', ')}
              </p>
            )}
          </div>

          {filledPrompts.length > 0 && (
            <dl className="border-t-[3px] border-slate-900 dark:border-slate-300">
              {filledPrompts.map(([key, value]) => PROMPT_CONFIG[key] && (
                <div key={key} className="border-b-[3px] border-slate-900 py-4 dark:border-slate-300">
                  <dt className="font-bold">{PROMPT_CONFIG[key].label}</dt>
                  <dd className="mt-1 leading-relaxed">{value}</dd>
                </div>
              ))}
            </dl>
          )}
          {profile.bio && <p className="whitespace-pre-line leading-relaxed">{profile.bio}</p>}

          <div className="mt-auto flex flex-wrap gap-3">
            <a href={profile.linkedIn} target="_blank" rel="noopener noreferrer" className="btn-ink">
              <Linkedin className="h-5 w-5" /> Connect on LinkedIn
            </a>
            <button type="button" aria-pressed={hasLiked} onClick={() => onLike(profile._id)} className={`btn-line ${hasLiked ? '!border-itc-red !bg-itc-red !text-white' : ''}`}>
              <ThumbsUp className="h-5 w-5" /> {hasLiked ? 'Liked' : 'Like'}
            </button>
          </div>
        </div>
      </motion.div>
    </motion.div>
  );
};

const ProfileCard = React.forwardRef(({ profile, onClick, index = 0 }, ref) => {
  const roleConfig = ROLE_CONFIG[profile.role] || ROLE_CONFIG.technical;
  const stageConfig = STAGE_CONFIG[profile.stage] || STAGE_CONFIG.exploring;
  const firstPrompt = Object.entries(profile.prompts || {}).find(([_, v]) => v?.trim());

  return (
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
      <span className="face block aspect-[4/5]">
        <img src={profile.profilePic} alt={`${profile.firstName} ${profile.lastName}`} className="h-full w-full object-cover" />
      </span>
      <span className="mt-3 block text-lg font-bold leading-tight underline-offset-4 group-hover:underline">{profile.firstName} {profile.lastName}</span>
      <span className="mt-1 block font-semibold text-itc-basil dark:text-emerald-400">{roleConfig.label}, {stageConfig.label.toLowerCase()}</span>
      {firstPrompt && <span className="mt-1 line-clamp-2 block text-slate-700 dark:text-slate-300">{firstPrompt[1]}</span>}
    </motion.button>
  );
});
ProfileCard.displayName = 'ProfileCard';

const CoFounderProfiles = () => {
  const [profiles, setProfiles] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [filter, setFilter] = useState('all');
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedProfile, setSelectedProfile] = useState(null);
  const [likedProfiles, setLikedProfiles] = useState(new Set());

  useEffect(() => {
    fetchProfiles();
  }, []);

  const fetchProfiles = async () => {
    try {
      setLoading(true);
      const response = await fetch(`${API_URL}/api/cofounder/profiles`);
      const data = await response.json();
      
      if (data.success) {
        setProfiles(data.profiles);
      } else {
        setError(data.message);
      }
    } catch (err) {
      setError('Failed to load profiles. Please try again later.');
    } finally {
      setLoading(false);
    }
  };

  const trackView = useCallback(async (profileId) => {
    try {
      await fetch(`${API_URL}/api/cofounder/interact`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ profileId, type: 'view' }),
      });
    } catch (err) {
      // Silent fail for view tracking
    }
  }, []);

  const handleLike = useCallback(async (profileId) => {
    try {
      const response = await fetch(`${API_URL}/api/cofounder/interact`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ profileId, type: 'like' }),
      });
      const data = await response.json();
      
      if (data.success) {
        setLikedProfiles(prev => {
          const newSet = new Set(prev);
          if (data.action === 'liked') {
            newSet.add(profileId);
          } else {
            newSet.delete(profileId);
          }
          return newSet;
        });
        
        setProfiles(prev => prev.map(p => {
          if (p._id === profileId) {
            return { ...p, likes: (p.likes || 0) + (data.action === 'liked' ? 1 : -1) };
          }
          return p;
        }));

        // Update selected profile too
        setSelectedProfile(prev => {
          if (prev && prev._id === profileId) {
            return { ...prev, likes: (prev.likes || 0) + (data.action === 'liked' ? 1 : -1) };
          }
          return prev;
        });
      }
    } catch (err) {
      console.error('Failed to like:', err);
    }
  }, []);

  const openProfile = useCallback((profile) => {
    setSelectedProfile(profile);
    trackView(profile._id);
  }, [trackView]);

  const filteredProfiles = profiles.filter(profile => {
    const matchesFilter = filter === 'all' || profile.role === filter;
    const matchesSearch = searchTerm === '' || 
      `${profile.firstName} ${profile.lastName}`.toLowerCase().includes(searchTerm.toLowerCase()) ||
      profile.industries?.some(i => i.toLowerCase().includes(searchTerm.toLowerCase()));
    return matchesFilter && matchesSearch;
  });

  return (
    <Page
      tone="orange"
      dish="focaccia"
      title={profiles.length > 0 ? `${profiles.length} possible co-founders` : 'Find your match'}
      lead="Browse profiles from the club and find the person you want to build with."
      actions={<Link to="/cofounder-matching" className="btn-ink">Add your profile</Link>}
    >
      {/* Profile Modal */}
      <AnimatePresence>
        {selectedProfile && (
          <ProfileModal 
            profile={selectedProfile} 
            onClose={() => setSelectedProfile(null)}
            onLike={handleLike}
            hasLiked={likedProfiles.has(selectedProfile._id)}
          />
        )}
      </AnimatePresence>

      <div>
        {profiles.length > 0 && (
          <div className="mb-12 space-y-5">
            <div className="relative">
              <Search className="absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-slate-600 dark:text-slate-300" />
              <input
                type="text"
                aria-label="Search by name or industry"
                placeholder="Search by name or industry..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="field !pl-12 text-lg"
              />
            </div>
            <div className="pick-row">
              {[['all', 'Everyone', profiles.length], ...Object.entries(ROLE_CONFIG).map(([key, config]) => [key, config.label, profiles.filter((p) => p.role === key).length])]
                .filter(([, , count]) => count > 0)
                .map(([key, label, count]) => (
                  <button key={key} type="button" aria-pressed={filter === key} onClick={() => setFilter(key)} className={`pick ${filter === key ? 'pick-on' : ''}`}>
                    {label} ({count})
                  </button>
                ))}
            </div>
          </div>
        )}

        {/* Loading */}
        {loading && (
          <div className="flex flex-col items-center justify-center py-20">
            <Loader2 className="w-10 h-10 text-itc-basil dark:text-emerald-400 animate-spin mb-4" />
            <p className="text-slate-600 dark:text-slate-300">Loading profiles...</p>
          </div>
        )}

        {/* Error */}
        {error && !loading && (
          <Notice dish="empty" title="The profiles didn't load" actions={<button type="button" onClick={fetchProfiles} className="btn-ink">Try again</button>}>{error}</Notice>
        )}

        {/* Empty */}
        {!loading && !error && profiles.length === 0 && (
          <Notice dish="empty" title="No profiles yet" actions={<Link to="/cofounder-matching" className="btn-ink">Create your profile</Link>}>Be the first at the table.</Notice>
        )}

        {/* No Results */}
        {!loading && !error && profiles.length > 0 && filteredProfiles.length === 0 && (
          <Notice dish="empty" title="Nobody by that description">Try another search, or pick everyone.</Notice>
        )}

        {/* Profiles Grid */}
        {!loading && !error && filteredProfiles.length > 0 && (
          <div className="grid grid-cols-2 gap-x-5 gap-y-10 md:grid-cols-3 lg:grid-cols-4">
            <AnimatePresence mode="popLayout">
              {filteredProfiles.map((profile, index) => (
                <ProfileCard 
                  key={profile._id} 
                  profile={profile} 
                  index={index}
                  onClick={() => openProfile(profile)}
                />
              ))}
            </AnimatePresence>
          </div>
        )}

      </div>
    </Page>
  );
};

export default CoFounderProfiles;
