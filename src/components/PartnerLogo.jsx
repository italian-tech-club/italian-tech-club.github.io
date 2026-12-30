import React from 'react';

// A partner's logo on the tile its asset needs. Some logos are light-on-dark
// variants, so the tile follows `logoOnDark` rather than the page theme —
// otherwise a white wordmark disappears in light mode. Every other logo sits on
// white in both themes: colour marks lose their darker parts on a dark tile.
const PartnerLogo = ({ partner, className = '', imageClassName = 'max-h-12' }) => (
  <div
    className={`flex items-center justify-center px-6 py-5 ${
      partner.logoOnDark
        ? 'bg-slate-900 dark:bg-black'
        : 'border-2 border-slate-900 bg-white dark:border-slate-500'
    } ${className}`}
  >
    <img src={partner.logo} alt={partner.name} className={`${imageClassName} w-auto object-contain`} />
  </div>
);

export default PartnerLogo;
