import React from 'react';
import { Link } from 'react-router-dom';
import Page from './Page';

const NotFound = () => (
  <Page
    tone="yellow"
    dish="spaghetti"
    title="404. This page is al dente"
    lead="It isn't ready, or it got lost somewhere between Rome and New York."
    actions={(
      <>
        <Link to="/" className="btn-ink">Back to the homepage</Link>
        <a href="/#contact" className="btn-line">Contact us</a>
      </>
    )}
  >
    <h2 className="panel-title">Maybe you were looking for one of these</h2>
    <ul className="mt-6 border-t-[3px] border-slate-900 dark:border-slate-300">
      {[['/events', 'Events'], ['/community', 'The members'], ['/community/jobs', 'The job board'], ['/partners', 'Our partners']].map(([to, label]) => (
        <li key={to} className="border-b-[3px] border-slate-900 dark:border-slate-300">
          <Link to={to} className="type-poster block py-4 text-4xl transition-colors hover:text-itc-red md:text-6xl">{label}</Link>
        </li>
      ))}
    </ul>
  </Page>
);

export default NotFound;
