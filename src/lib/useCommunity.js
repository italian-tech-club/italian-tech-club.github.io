import { useEffect, useState } from 'react';

const API_URL = import.meta.env.VITE_API_URL || '';

// Several homepage sections read the same public directory response, so it is
// fetched once per page load. A failed load is forgotten so a remount retries.
let request = null;

const load = () => {
  request ??= fetch(`${API_URL}/api/community/profiles`)
    .then((res) => res.json())
    .then((data) => {
      if (!data.success) throw new Error(data.message || 'Directory unavailable');
      return {
        // Always the visitor's view: the homepage never shows member-only fields.
        people: data.memberView ? data.profiles : data.teaser || [],
        count: data.count,
        roles: data.stats?.roles || null,
        lookingFor: data.stats?.lookingFor || null,
      };
    })
    .catch((error) => {
      request = null;
      throw error;
    });
  return request;
};

export const useCommunity = () => {
  const [community, setCommunity] = useState({ people: [], count: null, roles: null, lookingFor: null });

  useEffect(() => {
    let cancelled = false;
    load()
      .then((data) => { if (!cancelled) setCommunity(data); })
      // Every section that uses this has something to show without it.
      .catch((error) => console.error('Failed to load the community:', error));
    return () => { cancelled = true; };
  }, []);

  return community;
};
