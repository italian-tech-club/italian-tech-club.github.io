import React, { useMemo, useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { MapPin, X, ChevronLeft, ChevronRight, Lock } from 'lucide-react';
import { Link } from 'react-router-dom';
import eventsData from '../data/events.json';
import { EASE, fadeRise, VIEWPORT } from '../lib/motion';
import {
  editionsOf,
  expandOccurrences,
  formatEventDate,
  formatShortDate,
  isAnnounced,
  isRecurring,
  lastOccurrence,
  nextOccurrence,
  parseLocalDate,
  startOfToday,
  toISODate,
} from '../lib/eventSchedule';
import SeriesCard from './SeriesCard';
import PastNights, { Night, hasPhotos } from './PastNights';

const API_URL = import.meta.env.VITE_API_URL || '';

const HOMEPAGE_UPCOMING_LIMIT = 4;

// How many future dates of a series to show after the next one.
const FOLLOWING_DATES = 3;

const GalleryModal = ({ event, onClose }) => {
  const [currentIndex, setCurrentIndex] = useState(0);
  // Photos arrive grouped by night for a series, or as one unlabelled group for a
  // single event. Either way they flatten into one strip the arrows walk through,
  // while the dots below stay split per date.
  const groups = event.groups || [{ label: null, images: event.gallery || [] }];
  const slides = groups.flatMap((group, groupIndex) =>
    group.images.map((src) => ({ src, label: group.label, groupIndex }))
  );
  const images = slides;
  const isLoading = event.loading && slides.length === 0;
  const current = slides[currentIndex];

  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'ArrowLeft') prevImage();
      if (e.key === 'ArrowRight') nextImage();
    };
    window.addEventListener('keydown', handleKeyDown);
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      document.body.style.overflow = 'unset';
    };
  }, [images.length]);

  const nextImage = (e) => {
    e?.stopPropagation();
    if (images.length === 0) return;
    setCurrentIndex((prev) => (prev + 1) % images.length);
  };

  const prevImage = (e) => {
    e?.stopPropagation();
    if (images.length === 0) return;
    setCurrentIndex((prev) => (prev - 1 + images.length) % images.length);
  };

  // Where each group starts in the flattened strip, so a date jumps to its first photo
  const groupOffsets = groups.reduce((offsets, group) => {
    const previous = offsets[offsets.length - 1];
    offsets.push(previous + group.images.length);
    return offsets;
  }, [0]);

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/95 p-4"
    >
      <button 
        onClick={onClose}
        aria-label="Close"
        className="absolute top-4 right-4 p-2 text-white/50 hover:text-white transition-colors z-50"
      >
        <X className="w-8 h-8" />
      </button>

      <div className="relative w-full max-w-5xl aspect-video flex items-center justify-center">
        {isLoading && (
          <div className="w-10 h-10 border-2 border-white/30 border-t-white rounded-full animate-spin" />
        )}
        <AnimatePresence mode="wait">
          {images.length > 0 && <motion.img
            key={currentIndex}
            initial={{ opacity: 0, scale: 0.985 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.985 }}
            transition={{ duration: 0.3, ease: EASE }}
            src={current.src}
            alt={`Gallery image ${currentIndex + 1}`}
            className="max-h-[85vh] max-w-full object-contain"
            onClick={(e) => e.stopPropagation()}
          />}
        </AnimatePresence>

        {images.length > 1 && (
          <>
            <button
              onClick={prevImage}
              className="absolute left-4 p-3 rounded-full bg-black/50 text-white hover:bg-white/20 transition-colors"
            >
              <ChevronLeft className="w-6 h-6" />
            </button>
            <button
              onClick={nextImage}
              className="absolute right-4 p-3 rounded-full bg-black/50 text-white hover:bg-white/20 transition-colors"
            >
              <ChevronRight className="w-6 h-6" />
            </button>
            
            {/* Dots stay grouped by night, each cluster under its own date */}
            <div className="absolute -bottom-16 left-0 right-0 flex justify-center items-start gap-6">
              {groups.map((group, groupIndex) => (
                <div key={group.label || groupIndex} className="flex flex-col items-center gap-2">
                  <div className="flex gap-2">
                    {group.images.map((_, imageIndex) => {
                      const index = groupOffsets[groupIndex] + imageIndex;
                      return (
                        <button
                          key={index}
                          onClick={(e) => {
                            e.stopPropagation();
                            setCurrentIndex(index);
                          }}
                          className={`w-2 h-2 rounded-full transition-all ${
                            index === currentIndex ? 'bg-white w-4' : 'bg-white/30 hover:bg-white/50'
                          }`}
                        />
                      );
                    })}
                  </div>
                  {group.label && (
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        setCurrentIndex(groupOffsets[groupIndex]);
                      }}
                      className={`text-sm font-semibold transition-colors ${
                        current?.groupIndex === groupIndex ? 'text-white' : 'text-white/40 hover:text-white/70'
                      }`}
                    >
                      {group.label}
                    </button>
                  )}
                </div>
              ))}
            </div>
          </>
        )}
      </div>
      
      <div className="absolute top-4 left-4 text-white">
        <h3 className="text-xl font-bold">{event.title}</h3>
        <p className="text-white/60 text-sm">
          {slides.length === 0 ? 'Loading photos…' : (
            <>
              {current?.label && <span className="font-semibold text-white">{current.label} · </span>}
              {currentIndex + 1} / {slides.length}
            </>
          )}
        </p>
      </div>
    </motion.div>
  );
};

// An upcoming night. Past ones are shown by their photos, not by a card.
const EventCard = ({ date, month, title, subtitle, location, time, type, link, poster }) => {
  // A poster path can be wired up before the artwork lands in the repo: fall
  // back to the date tile instead of showing a broken image.
  const [posterFailed, setPosterFailed] = useState(false);

  return (
    <article className="flex flex-col gap-6 border-[3px] border-slate-900 bg-white p-5 text-slate-900 dark:border-slate-300 dark:bg-slate-950 dark:text-white md:flex-row md:items-center md:gap-8 md:p-6">
      <div className="aspect-square w-40 flex-shrink-0 md:w-44">
        {poster && !posterFailed ? (
          <img src={poster} alt={`${title} poster`} className="h-full w-full object-cover" onError={() => setPosterFailed(true)} />
        ) : (
          <div className="type-poster flex h-full flex-col items-center justify-center bg-itc-red text-white">
            <span className="text-3xl">{month}</span>
            <span className="text-8xl">{date}</span>
          </div>
        )}
      </div>
      <div className="min-w-0 flex-grow">
        <p className="font-bold text-itc-red dark:text-red-400">{month} {date}{time && `, ${time}`}</p>
        <h3 className="type-poster mt-1 text-4xl md:text-5xl">{title}</h3>
        {subtitle && <p className="mt-2">{subtitle}</p>}
        <p className="mt-2 flex items-center gap-2 text-slate-700 dark:text-slate-300"><MapPin className="h-4 w-4 flex-shrink-0" /> {location}</p>
        {type && <p className="mt-1 text-slate-700 dark:text-slate-300">{type}</p>}
      </div>
      {link ? (
        <a href={link} target="_blank" rel="noopener noreferrer" className="btn-ink flex-shrink-0">Save your seat</a>
      ) : (
        <span className="flex flex-shrink-0 items-center gap-2 font-semibold">
          <Lock className="h-4 w-4" /> {type && /members?/i.test(type) ? 'Members only' : 'Private event'}
        </span>
      )}
    </article>
  );
};

const Events = ({ showAll = false }) => {
  const [selectedGalleryEvent, setSelectedGalleryEvent] = useState(null);
  // Bundled events.json renders immediately and stays as fallback if the API is unreachable
  const [events, setEvents] = useState(eventsData);

  useEffect(() => {
    let cancelled = false;
    fetch(`${API_URL}/api/events`)
      .then((res) => res.json())
      .then((data) => {
        if (!cancelled && data.success && Array.isArray(data.events) && data.events.length > 0) {
          setEvents(data.events);
        }
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, []);

  const fetchGallery = async (event) => {
    if (event.gallery?.length) return event.gallery;
    try {
      const res = await fetch(`${API_URL}/api/events?id=${event._id}`);
      const data = await res.json();
      return data.success ? (data.event.gallery || []) : [];
    } catch {
      return [];
    }
  };

  /**
   * A series has no photos of its own — its nights do. Pull them all in one go and
   * keep them grouped by date, most recent night first.
   */
  const openSeriesPhotos = async (series, editions) => {
    const nights = [...editions]
      .filter((edition) => (edition.galleryCount ?? edition.gallery?.length ?? 0) > 0)
      .reverse();

    setSelectedGalleryEvent({ title: series.title, groups: [], loading: true });

    const groups = await Promise.all(
      nights.map(async (night) => ({
        label: formatShortDate(night.date),
        images: await fetchGallery(night),
      }))
    );

    setSelectedGalleryEvent((current) => {
      if (!current || current.title !== series.title) return current; // modal was closed meanwhile
      return { title: series.title, groups: groups.filter((group) => group.images.length > 0) };
    });
  };

  // Galleries are not included in the list payload (only galleryCount);
  // fetch the full event on demand when a gallery is opened.
  const openGallery = async (event) => {
    if (event.gallery?.length) {
      setSelectedGalleryEvent({ title: event.title, gallery: event.gallery });
      return;
    }

    setSelectedGalleryEvent({ title: event.title, gallery: [], loading: true });
    const gallery = await fetchGallery(event);
    setSelectedGalleryEvent((current) => {
      if (!current || current.title !== event.title) return current; // modal was closed meanwhile
      return gallery.length > 0 ? { title: event.title, gallery } : null;
    });
  };

  // Parse events and categorize them based on current date. A recurring series is
  // a single document: it contributes its next gathering to Upcoming (rolling
  // forward on its own), or its final one to Past once the series has ended.
  // Its own past nights stay in the list as the individual events they are.
  const { upcomingEvents, pastEvents } = useMemo(() => {
    const today = startOfToday();

    const upcoming = [];
    const past = [];

    events.forEach((event) => {
      if (isRecurring(event) && isAnnounced(event.recurrence)) {
        // No dates to roll forward: it stays at the top of Upcoming until it ends.
        const editions = editionsOf(events, event.series);
        const until = event.recurrence.until ? parseLocalDate(event.recurrence.until) : null;
        if (!until || until >= today) {
          upcoming.push({
            ...event,
            date: toISODate(today),
            editions: editions.filter((edition) => parseLocalDate(edition.date) < today),
            following: [],
          });
        } else {
          past.push(event);
        }
        return;
      }

      if (isRecurring(event)) {
        const editions = editionsOf(events, event.series);
        // A night that exists as its own event wins over the generated date.
        const exclude = new Set(editions.map((edition) => edition.date));
        const next = nextOccurrence(event, today, { exclude });

        if (next) {
          upcoming.push({
            ...next,
            editions: editions.filter((edition) => parseLocalDate(edition.date) < today),
            following: expandOccurrences(event, { from: today, limit: FOLLOWING_DATES + 1, exclude })
              .filter((occurrence) => occurrence.occurrence !== next.occurrence)
              .slice(0, FOLLOWING_DATES),
          });
        } else {
          past.push(lastOccurrence(event) || event);
        }
        return;
      }

      const eventDate = parseLocalDate(event.date);
      eventDate.setHours(0, 0, 0, 0);

      if (eventDate >= today) {
        upcoming.push(event);
      } else {
        past.push(event);
      }
    });

    // Sort upcoming events by date (ascending)
    upcoming.sort((a, b) => parseLocalDate(a.date) - parseLocalDate(b.date));
    // Sort past events by date (descending - most recent first)
    past.sort((a, b) => parseLocalDate(b.date) - parseLocalDate(a.date));

    return { upcomingEvents: upcoming, pastEvents: past };
  }, [events]);

  const displayedUpcoming = showAll
    ? upcomingEvents
    : upcomingEvents.slice(0, HOMEPAGE_UPCOMING_LIMIT);

  return (
    <section id="events" className={`${showAll ? '' : 'py-24 md:py-32'} bg-white dark:bg-slate-950 text-slate-900 dark:text-white relative`}>
      <AnimatePresence>
        {selectedGalleryEvent && (
          <GalleryModal 
            event={selectedGalleryEvent} 
            onClose={() => setSelectedGalleryEvent(null)} 
          />
        )}
      </AnimatePresence>
      <div className={showAll ? '' : 'mx-auto max-w-7xl px-4 sm:px-6 lg:px-8'}>
        {!showAll && (
        <div className="flex flex-col md:flex-row justify-between items-end mb-12 gap-4">
          <motion.div
            variants={fadeRise}
            initial="hidden"
            whileInView="show"
            viewport={VIEWPORT}
          >
            <h2 className="type-poster text-6xl md:text-8xl text-slate-900 dark:text-white mb-6">
                Next at the table
            </h2>
            <p className="text-lg text-slate-600 dark:text-slate-400 max-w-2xl">
              Join our exclusive gatherings in the heart of New York City.
              Connect with fellow Italian innovators over tech talks, aperitivos, and dinners —
              plus <span className="font-medium text-slate-900 dark:text-white">Il Posto Fisso</span>,
              our standing aperitivo, once a month.
            </p>
          </motion.div>
        </div>
        )}

        <div className="space-y-6">
          {/* Upcoming Events */}
          <div className="gingham">
              
              {displayedUpcoming.length > 0 ? (
                <div className="space-y-6">
                  {displayedUpcoming.map((event) => {
                    const { date, month } = formatEventDate(event.date);

                    if (isRecurring(event)) {
                      return (
                        <SeriesCard
                          key={event.date + event.title}
                          event={event}
                          editions={event.editions}
                          following={event.following}
                          onOpenPhotos={() => openSeriesPhotos(event, event.editions)}
                        />
                      );
                    }

                    return (
                      <EventCard
                          key={event.date + event.title}
                          date={date}
                          month={month}
                          title={event.title}
                          subtitle={event.subtitle || null}
                          location={event.location}
                          time={event.time || null}
                          type={event.type}
                          link={event.link}
                          poster={event.poster}
                      />
                    );
                  })}
                </div>
              ) : (
                <div className="bg-white p-8 text-center text-slate-900">
                    <h4 className="type-poster mb-3 text-5xl">Nothing on the table yet</h4>
                    <p className="mb-6 text-lg">
                        We are setting up the next gathering. Join the club to hear about it first.
                    </p>
                    <a 
                        href="https://www.gomry.com/form/Italian-Tech-Club-General-application-form-68uJSn7PbLmevuO2T0c5"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="btn-ink"
                    >
                        Join the club
                    </a>
                </div>
              )}
          </div>

          {showAll && pastEvents.length > 0 && (
            <div className="pt-14">
              <h2 className="type-poster mb-8 text-6xl md:text-7xl">Nights so far</h2>
              <div className="nights-grid">
                {pastEvents.filter(hasPhotos).map((event) => (
                  <Night key={event.date + event.title} event={event} onOpen={() => openGallery(event)} loadPhotos={fetchGallery} />
                ))}
              </div>
              {pastEvents.some((event) => !hasPhotos(event)) && (
                <>
                  <h3 className="panel-title mt-20">The ones nobody photographed</h3>
                  <ul className="mt-5 border-t-[3px] border-slate-900 dark:border-slate-300">
                    {pastEvents.filter((event) => !hasPhotos(event)).map((event) => (
                      <li key={event.date + event.title} className="flex flex-col gap-1 border-b-[3px] border-slate-900 py-4 dark:border-slate-300 md:flex-row md:items-baseline md:gap-8">
                        <span className="w-40 flex-shrink-0 font-semibold">{formatShortDate(event.date)}, {event.date.slice(0, 4)}</span>
                        <span className="text-xl font-bold">{event.title}</span>
                        <span className="text-slate-700 dark:text-slate-300 md:ml-auto">{event.location}</span>
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </div>
          )}

        </div>
      </div>

      {!showAll && (
        <>
          <PastNights events={pastEvents} onOpen={openGallery} loadPhotos={fetchGallery} />
          <div className="mx-auto mt-10 max-w-7xl px-4 sm:px-6 lg:px-8">
            <Link to="/events" className="btn-ink dark:!bg-white dark:!text-slate-900">See every event</Link>
          </div>
        </>
      )}
    </section>
  );
};

export default Events;
