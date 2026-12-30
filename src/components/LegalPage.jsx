import React, { useEffect } from 'react';
import Page from './Page';

// Shared layout for static legal pages (Privacy Policy, Terms of Service).
const LegalPage = ({ title, lastUpdated, children }) => {
  useEffect(() => {
    document.title = `${title} · Italian Tech Club NYC`;
  }, [title]);

  return (
    <Page tone="yellow" compact title={title} lead={<>Last updated: {lastUpdated}</>} width="max-w-7xl">
      <div className="max-w-3xl space-y-6 text-lg leading-relaxed text-slate-700 dark:text-slate-300 [&_a]:font-semibold [&_a]:text-itc-basil [&_a]:underline [&_a]:underline-offset-4 dark:[&_a]:text-emerald-400 [&_h2]:!mt-14 [&_h2]:border-t-[3px] [&_h2]:border-slate-900 [&_h2]:pt-5 [&_h2]:font-bold [&_h2]:text-2xl [&_h2]:text-slate-900 dark:[&_h2]:border-slate-300 dark:[&_h2]:text-white [&_ul]:list-disc [&_ul]:space-y-1 [&_ul]:pl-6">
        {children}
      </div>
    </Page>
  );
};

export default LegalPage;
