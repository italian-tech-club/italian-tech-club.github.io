import React, { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { formatShortDate } from '../lib/eventSchedule';

// Posters announce a night; once it has happened, only photos represent it.
// These are homepage-sized covers. A night that isn't listed loads the first
// photo of its gallery instead, so new events need nothing added here.
const COVERS = {
  '2026-09-23': '/images/home/italian-job-sep-2026.webp',
  '2026-07-22': '/images/home/antico-vinaio-jul-2026.webp',
  '2026-06-17': '/images/home/casa-piada-jun-2026.webp',
  '2026-06-14': '/images/home/antico-vinaio-jun-2026.webp',
  '2026-04-30': '/images/home/meet-eat-apr-2026.webp',
  '2026-03-28': '/images/home/brunch-mar-2026.webp',
  '2026-02-26': '/images/home/meet-eat-2026.webp',
  '2026-02-12': '/images/home/tech-lovers-2026.webp',
  '2026-01-22': '/images/home/jan-dinner-2026.webp',
  '2025-12-02': '/images/home/tech-talk-dec-2025.webp',
  '2025-09-18': '/images/home/launch-sep-2025.webp',
};

const photoCount = (event) => event.galleryCount ?? event.gallery?.length ?? 0;

export const hasPhotos = (event) => !!COVERS[event.date] || photoCount(event) > 0;

export const Night = ({ event, onOpen, loadPhotos }) => {
  const photos = photoCount(event);
  const [cover, setCover] = useState(COVERS[event.date] || null);
  const frame = useRef(null);

  // Galleries run to megabytes, so an unlisted one loads only as it comes near.
  useEffect(() => {
    if (cover) return undefined;
    let cancelled = false;
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      observer.disconnect();
      loadPhotos(event).then(([first]) => { if (!cancelled && first) setCover(first); });
    }, { rootMargin: '300px' });
    observer.observe(frame.current);
    return () => { cancelled = true; observer.disconnect(); };
  }, [cover, event, loadPhotos]);

  const Tag = photos > 0 ? 'button' : 'div';
  return (
    <Tag className="night" {...(photos > 0 ? { type: 'button', onClick: onOpen } : {})}>
      <div ref={frame} className="night-photo">
        {cover ? <img src={cover} alt="" /> : <div className="aspect-[4/3] h-full bg-slate-200 dark:bg-slate-800" />}
      </div>
      <div className="w-0 min-w-full pt-4">
        <p className="text-lg font-bold leading-snug">{event.title}</p>
        <p className="mt-1 text-slate-600 dark:text-slate-400">
          {formatShortDate(event.date)}, {event.date.slice(0, 4)}
          {photos > 0 && <span className="ml-3 underline underline-offset-4">See {photos} photos</span>}
        </p>
      </div>
    </Tag>
  );
};

const PastNights = ({ events, onOpen, loadPhotos }) => {
  const strip = useRef(null);
  const push = (direction) =>
    strip.current?.scrollBy({ left: direction * strip.current.clientWidth * 0.7, behavior: 'smooth' });

  const nights = events.filter(hasPhotos);
  if (!nights.length) return null;

  return (
    <div className="mt-20">
      <div className="mx-auto mb-6 flex max-w-7xl items-end justify-between px-4 sm:px-6 lg:px-8">
        <h3 className="text-2xl font-bold md:text-3xl">Nights so far</h3>
        <div className="flex gap-2">
          {[[-1, ChevronLeft, 'Newer nights'], [1, ChevronRight, 'Older nights']].map(([direction, Icon, label]) => (
            <button
              key={label}
              type="button"
              onClick={() => push(direction)}
              aria-label={label}
              className="grid h-11 w-11 place-items-center rounded-full border border-slate-300 transition-colors hover:bg-slate-900 hover:text-white dark:border-slate-700 dark:hover:bg-white dark:hover:text-slate-900"
            >
              <Icon className="h-5 w-5" />
            </button>
          ))}
        </div>
      </div>
      {/* Keyed on the newest night: when the live list replaces the bundled one,
          the strip starts over instead of holding its place mid-list. */}
      <div key={nights[0].date + nights[0].title} ref={strip} className="nights" tabIndex={0} role="group" aria-label="Past events">
        {nights.map((event) => (
          <Night key={event.date + event.title} event={event} onOpen={() => onOpen(event)} loadPhotos={loadPhotos} />
        ))}
      </div>
    </div>
  );
};

export default PastNights;
