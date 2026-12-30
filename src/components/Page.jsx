import React, { useEffect, useState } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import { ArrowLeft, Menu, X } from 'lucide-react';
import { useTheme } from '../context/ThemeContext';
import ThemeToggle from './ThemeToggle';
import Footer from './Footer';
import Plate from './Plate';
import './pages.css';

// The frame of every page except the homepage. Each part of the club has its
// own colour and its own dish, so you know where you are before you read.

const LINKS = [
  ['/events', 'Events'],
  ['/community', 'Community'],
  ['/community/jobs', 'Jobs'],
  ['/community/perks', 'Perks'],
  ['/partners', 'Partners'],
  ['/sponsor', 'Sponsor'],
];

// `dark` says which logo and text colour the flat colour needs.
const TONES = {
  green: { className: 'bg-[#00803d] text-white', dark: true },
  red: { className: 'bg-itc-red text-white', dark: true },
  ink: { className: 'bg-slate-950 text-white', dark: true },
  yellow: { className: 'bg-[#ffd23f] text-slate-900', dark: false },
  orange: { className: 'bg-[#ff8a2a] text-slate-900', dark: false },
};

const PageBar = ({ dark, links }) => {
  const [open, setOpen] = useState(false);
  const { pathname } = useLocation();
  useEffect(() => setOpen(false), [pathname]);
  const linkClass = ({ isActive }) => `page-link ${isActive ? 'page-link-here' : ''}`;

  return (
    <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
      <div className="flex h-20 items-center justify-between gap-6">
        <Link to="/" className="shrink-0">
          <img src={dark ? '/logo-white.png' : '/logo.png'} alt="Italian Tech Club, home" className="h-9 w-auto sm:h-10" />
        </Link>
        <div className="flex items-center gap-2 lg:gap-7">
          {links && (
            <nav aria-label="Main" className="hidden items-center gap-6 lg:flex">
              {LINKS.map(([to, label]) => <NavLink key={to} to={to} end className={linkClass}>{label}</NavLink>)}
            </nav>
          )}
          <ThemeToggle />
          {links && (
            <button
              type="button"
              onClick={() => setOpen((value) => !value)}
              aria-expanded={open}
              aria-label={open ? 'Close menu' : 'Open menu'}
              className="grid h-11 w-11 place-items-center lg:hidden"
            >
              {open ? <X className="h-6 w-6" /> : <Menu className="h-6 w-6" />}
            </button>
          )}
        </div>
      </div>
      {open && (
        <nav aria-label="Main" className="flex flex-col pb-6 lg:hidden">
          {LINKS.map(([to, label]) => (
            <NavLink key={to} to={to} end className="type-poster border-t-[3px] border-current py-3 text-4xl">{label}</NavLink>
          ))}
        </nav>
      )}
    </div>
  );
};

/**
 * `title` prints in poster type on the flat colour; `lead` and `actions` sit
 * under it. `dish` is a Plate kind. Leave `tone` out for a plain page.
 */
export const Page = ({
  tone, title, lead, actions, dish, back, links = true, footer = true, width = 'max-w-7xl', compact = false, children,
}) => {
  const { theme } = useTheme();
  // A page without a title has no band to colour.
  const { className, dark } = (title && TONES[tone]) || { className: 'text-slate-900 dark:text-white', dark: theme === 'dark' };

  return (
    <div className="page flex min-h-screen flex-col bg-white font-display text-slate-900 selection:bg-itc-green selection:text-white dark:bg-slate-950 dark:text-white">
      <a href="#main" className="btn-ink sr-only z-50 focus:not-sr-only focus:fixed focus:left-4 focus:top-4">Skip to content</a>
      <header className={`overflow-hidden ${className}`}>
        <PageBar dark={dark} links={links} />
        {(title || back) && (
          <div className={`mx-auto flex items-center justify-between gap-10 px-4 sm:px-6 lg:px-8 ${tone ? 'max-w-7xl' : width} ${!title ? 'pt-2' : compact ? 'pb-10 pt-4' : 'pb-14 pt-6 md:pb-20 md:pt-10'}`}>
            <div className="min-w-0">
              {back && (
                <Link to={back.to} className="mb-4 inline-flex min-h-[44px] items-center gap-2 font-semibold underline-offset-4 hover:underline">
                  <ArrowLeft className="h-5 w-5" aria-hidden="true" /> {back.label}
                </Link>
              )}
              {title && <h1 className={`type-poster max-w-4xl [overflow-wrap:anywhere] ${compact ? 'text-5xl md:text-6xl' : 'text-6xl md:text-8xl'}`}>{title}</h1>}
              {lead && <div className="mt-6 max-w-2xl text-lg leading-relaxed">{lead}</div>}
              {actions && <div className="mt-8 flex flex-wrap items-center gap-3">{actions}</div>}
            </div>
            {dish && <Plate kind={dish} className={`page-dish ${compact ? 'page-dish-small' : ''}`} />}
          </div>
        )}
      </header>
      <main id="main" className={`mx-auto w-full flex-1 px-4 py-12 sm:px-6 md:py-16 lg:px-8 ${width}`}>
        {children}
      </main>
      {footer && <Footer />}
    </div>
  );
};

/** One message in the middle of the page: signed out, sent, expired, done. */
export const Notice = ({ dish = 'espresso', title, children, actions, as: Heading = 'h2' }) => (
  <div className="mx-auto flex max-w-xl flex-col items-center py-6 text-center">
    <Plate kind={dish} className="h-40 w-40" />
    <Heading className="type-poster mt-8 text-5xl md:text-6xl">{title}</Heading>
    {children && <div className="mt-5 text-lg leading-relaxed text-slate-700 dark:text-slate-300">{children}</div>}
    {actions && <div className="mt-8 flex flex-wrap justify-center gap-3">{actions}</div>}
  </div>
);

export default Page;
