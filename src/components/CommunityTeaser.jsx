import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { useCommunity } from '../lib/useCommunity';
import Pantry, { INGREDIENTS, IngredientIcon } from './Pantry';

const CommunityTeaser = () => {
  const { count, roles } = useCommunity();
  const [sorted, setSorted] = useState(false);

  return (
    <section id="community" className="overflow-hidden bg-[#00803d] pt-24 text-white md:pt-28">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="flex flex-col gap-8 lg:flex-row lg:items-end lg:justify-between">
          <h2 className="type-poster max-w-3xl text-6xl md:text-8xl">
            {count ? `${count} members, all good ingredients` : 'All good ingredients'}
          </h2>
          <div className="flex shrink-0 flex-wrap gap-3 lg:pb-3">
            <Link to="/community" className="inline-flex min-h-12 items-center rounded-full bg-white px-6 py-3 font-semibold text-slate-900 transition-colors hover:bg-slate-900 hover:text-white">
              Browse profiles
            </Link>
            <Link to="/community/join" className="inline-flex min-h-12 items-center rounded-full border-2 border-white px-6 py-3 font-semibold transition-colors hover:bg-white hover:text-slate-900">
              Create your profile
            </Link>
          </div>
        </div>

        <div className="mt-8 flex flex-wrap items-center gap-x-6 gap-y-3 text-lg">
          {roles && (
            <button
              type="button"
              aria-pressed={sorted}
              onClick={() => setSorted((value) => !value)}
              className="min-h-12 min-w-[9.5rem] rounded-full bg-[#ffd23f] px-6 py-3 font-semibold text-slate-900 transition-colors hover:bg-white"
            >
              {sorted ? 'Mix them up' : 'Sort by role'}
            </button>
          )}
          {Object.entries(INGREDIENTS).map(([role, { label }]) => (
            <span key={role} className="flex items-center gap-2.5">
              <IngredientIcon role={role} />
              {roles?.[role] ? `${roles[role]} ` : ''}{label}
            </span>
          ))}
        </div>
        {roles && <p className="mt-4">Some of us do two jobs, so we are counted twice.</p>}
      </div>
      {roles ? <Pantry roles={roles} sorted={sorted} /> : <div className="h-24" />}
    </section>
  );
};

export default CommunityTeaser;
