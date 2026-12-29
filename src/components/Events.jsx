import React, { useMemo, useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { MapPin, ArrowRight, CalendarCheck, Clock, Image as ImageIcon, X, ChevronLeft, ChevronRight, Lock } from 'lucide-react';
import { Link } from 'react-router-dom';
import eventsData from '../data/events.json';
import { EASE, fadeRise, hoverSpring, VIEWPORT } from '../lib/motion';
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
import SectionEyebrow from './SectionEyebrow';
import SeriesCard from './SeriesCard';

const API_URL = import.meta.env.VITE_API_URL || '';

const HOMEPAGE_EVENTS_LIMIT = 4;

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
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/95 backdrop-blur-sm p-4"
    >
      <button 
        onClick={onClose}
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
            className="max-h-[85vh] max-w-full object-contain rounded-lg shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          />}
        </AnimatePresence>

        {images.length > 1 && (
          <>
            <button
              onClick={prevImage}
              className="absolute left-4 p-3 rounded-full bg-black/50 text-white hover:bg-white/20 transition-colors backdrop-blur-sm"
            >
              <ChevronLeft className="w-6 h-6" />
            </button>
            <button
              onClick={nextImage}
              className="absolute right-4 p-3 rounded-full bg-black/50 text-white hover:bg-white/20 transition-colors backdrop-blur-sm"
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
                      className={`font-mono text-[10px] uppercase tracking-widest transition-colors ${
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
              {current?.label && <span className="font-mono uppercase tracking-widest text-white/80">{current.label} · </span>}
              {currentIndex + 1} / {slides.length}
            </>
          )}
        </p>
      </div>
    </motion.div>
  );
};

const EventCard = ({ date, month, title, subtitle, location, time, type, link, isPast, delay, poster, gallery, galleryCount, onOpenGallery }) => {
  // A poster path can be wired up before the artwork lands in the repo — fall
  // back to the date tile instead of showing a broken image.
  const [posterFailed, setPosterFailed] = useState(false);
  const showPoster = poster && !posterFailed;
  const hasGallery = isPast && ((gallery?.length || 0) > 0 || (galleryCount || 0) > 0);

  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: "-60px" }}
      transition={{ delay, duration: 0.55, ease: EASE }}
      whileHover={isPast ? undefined : { y: -3, transition: hoverSpring }}
      className={`flex flex-col md:flex-row gap-6 items-start md:items-center p-6 rounded-2xl border transition-[border-color,box-shadow,background-color] duration-300 ease-out-quint group relative overflow-hidden ${
        isPast
          ? 'bg-slate-50 dark:bg-slate-900 border-slate-100 dark:border-slate-800'
          : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 shadow-sm hover:shadow-xl hover:border-itc-green/30 dark:hover:border-itc-green/30'
      }`}
    >
      {/* Media column (fixed size so poster & calendar match) */}
      <div className="flex-shrink-0 w-32 aspect-square">
        {showPoster ? (
          <div
            onClick={() => hasGallery && onOpenGallery()}
            className={`w-full h-full rounded-xl overflow-hidden shadow-sm border border-slate-100 dark:border-slate-800 ${hasGallery ? 'cursor-pointer hover:shadow-md transition-shadow' : ''}`}
          >
            <img
              src={poster}
              alt={`${title} poster`}
              className="w-full h-full object-cover"
              onError={() => setPosterFailed(true)}
            />
          </div>
        ) : (
          <div className={`w-full h-full rounded-xl relative flex flex-col items-center justify-center border ${
            isPast ? 'bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700' : 'bg-white dark:bg-slate-800 border-slate-100 dark:border-slate-700 shadow-inner'
          }`}>
            <span
              className={`absolute top-4 text-base font-extrabold uppercase tracking-widest ${
                isPast ? 'text-slate-500 dark:text-slate-400' : 'text-itc-red'
              }`}
            >
              {month}
            </span>
            <span className={`text-5xl font-bold leading-none mt-4 ${isPast ? 'text-slate-400 dark:text-slate-500' : 'text-slate-900 dark:text-white'}`}>{date}</span>
          </div>
        )}
      </div>
      
      <div className="flex-grow space-y-2 py-1">
        {/* Date Row (Only shown if poster exists) */}
        {showPoster && (
          <div className={`text-sm font-bold uppercase tracking-wider mb-1 ${isPast ? 'text-slate-500 dark:text-slate-400' : 'text-itc-red'}`}>
            {month} {date}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-3">
          <span className={`px-3 py-1 rounded-full text-xs font-medium ${
              isPast ? 'bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-400' : 'bg-slate-900 dark:bg-white text-white dark:text-slate-900'
          }`}>
            {type}
          </span>
          {isPast && (
              <span className="flex items-center gap-1 text-xs font-medium text-slate-500 dark:text-slate-400">
                  <CalendarCheck className="w-3 h-3" /> Past Event
              </span>
          )}
          {!isPast && time && (
               <span className="flex items-center gap-1 text-xs font-medium text-slate-500 dark:text-slate-400">
                  <Clock className="w-3 h-3" /> {time}
              </span>
          )}
        </div>
        
        <div>
          <h3 className={`text-xl font-bold mb-1 transition-colors ${
              isPast ? 'text-slate-600 dark:text-slate-400' : 'text-slate-900 dark:text-white group-hover:text-itc-green'
          }`}>
              {title}
          </h3>
          {subtitle && <p className="text-slate-600 dark:text-slate-400 text-sm">{subtitle}</p>}
        </div>

        <div className="flex items-center gap-2 text-slate-500 dark:text-slate-400 text-sm">
          <MapPin className="w-4 h-4" />
          {location}
        </div>
      </div>

      <div className="flex-shrink-0 mt-4 md:mt-0 w-full md:w-auto flex flex-col gap-2">
        {!isPast && !link && (
          <span className="w-full md:w-auto inline-flex items-center justify-center gap-2 px-6 py-2.5 rounded-full text-sm font-medium bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 border border-slate-200 dark:border-slate-700">
            <Lock className="w-4 h-4 flex-shrink-0" />
            {type && /members?/i.test(type) ? 'Members event' : 'Private event'}
          </span>
        )}

        {((!isPast && link) || (isPast && !hasGallery)) && (
          <a
            href={link}
            target="_blank"
            rel="noopener noreferrer"
            className={`w-full md:w-auto px-6 py-2.5 rounded-full text-sm font-bold transition-colors flex items-center justify-center gap-2 ${
              isPast
                  ? 'bg-slate-100 dark:bg-slate-800 text-slate-400 dark:text-slate-500 cursor-not-allowed'
                  : 'bg-itc-green text-white group-hover:bg-itc-red shadow-lg shadow-itc-green/20'
            }`}
            onClick={isPast ? (e) => e.preventDefault() : undefined}
          >
            {isPast ? 'Event Ended' : 'Register Now'}
            {!isPast && <ArrowRight className="w-4 h-4 group-hover:translate-x-1 transition-transform" />}
          </a>
        )}

        {hasGallery && (
          <button
            onClick={() => onOpenGallery()}
            className="w-full md:w-auto px-6 py-2.5 rounded-full text-sm font-bold bg-slate-900 dark:bg-white text-white dark:text-slate-900 hover:bg-itc-green dark:hover:bg-itc-green dark:hover:text-white transition-colors flex items-center justify-center gap-2 shadow-sm hover:shadow-md"
          >
            <ImageIcon className="w-4 h-4" />
            View Photos
          </button>
        )}
      </div>
    </motion.div>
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

  const totalEvents = upcomingEvents.length + pastEvents.length;
  const displayedUpcoming = showAll
    ? upcomingEvents
    : upcomingEvents.slice(0, HOMEPAGE_EVENTS_LIMIT);
  const remainingSlots = Math.max(HOMEPAGE_EVENTS_LIMIT - displayedUpcoming.length, 0);
  const displayedPast = showAll ? pastEvents : pastEvents.slice(0, remainingSlots);
  const showViewAllCTA = !showAll && totalEvents > HOMEPAGE_EVENTS_LIMIT;

  return (
    <section id="events" className="py-24 bg-white dark:bg-slate-950 transition-colors duration-300 relative">
      <AnimatePresence>
        {selectedGalleryEvent && (
          <GalleryModal 
            event={selectedGalleryEvent} 
            onClose={() => setSelectedGalleryEvent(null)} 
          />
        )}
      </AnimatePresence>
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex flex-col md:flex-row justify-between items-end mb-12 gap-4">
          <motion.div
            variants={fadeRise}
            initial="hidden"
            whileInView="show"
            viewport={VIEWPORT}
          >
            <SectionEyebrow className="mb-4">Where we gather</SectionEyebrow>
            <h2 className="text-3xl md:text-4xl font-bold text-slate-900 dark:text-white mb-4">
                Events
            </h2>
            <p className="text-lg text-slate-600 dark:text-slate-400 max-w-2xl">
              Join our exclusive gatherings in the heart of New York City.
              Connect with fellow Italian innovators over tech talks, aperitivos, and dinners —
              plus <span className="font-medium text-slate-900 dark:text-white">Il Posto Fisso</span>,
              our standing aperitivo, once a month.
            </p>
          </motion.div>
        </div>

        <div className="space-y-6">
          {/* Upcoming Events */}
          <div className="mb-12">
              <h3 className="text-sm font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500 mb-6">Upcoming</h3>
              {displayedUpcoming.length > 0 ? (
                <div className="space-y-6">
                  {displayedUpcoming.map((event, index) => {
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
                          isPast={false}
                          delay={Math.min(index * 0.1, 0.5)}
                          poster={event.poster}
                          gallery={event.gallery}
                          galleryCount={event.galleryCount}
                          onOpenGallery={() => openGallery(event)}
                      />
                    );
                  })}
                </div>
              ) : (
                <div className="p-8 rounded-2xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-center">
                    <h4 className="text-xl font-bold text-slate-900 dark:text-white mb-2">No upcoming events at the moment</h4>
                    <p className="text-slate-600 dark:text-slate-400 mb-6">
                        We are working on the next gathering. Follow us to get notified when new events are announced.
                    </p>
                    <a 
                        href="https://www.gomry.com/form/Italian-Tech-Club-General-application-form-68uJSn7PbLmevuO2T0c5"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-2 px-6 py-3 rounded-full bg-slate-900 dark:bg-white text-white dark:text-slate-900 font-bold hover:bg-itc-green dark:hover:bg-itc-green dark:hover:text-white transition-colors"
                    >
                        Join the Club
                    </a>
                </div>
              )}
          </div>

          {/* Past Events */}
          {displayedPast.length > 0 && (
            <div>
                <h3 className="text-sm font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500 mb-6">Past Events</h3>
                <div className="space-y-6">
                  {displayedPast.map((event, index) => {
                    const { date, month } = formatEventDate(event.date);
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
                          isPast={true}
                          delay={Math.min(index * 0.1, 0.5)}
                          poster={event.poster}
                          gallery={event.gallery}
                          galleryCount={event.galleryCount}
                          onOpenGallery={() => openGallery(event)}
                      />
                    );
                  })}
                </div>
            </div>
          )}

          {showViewAllCTA && (
            <div className="flex justify-center pt-6">
              <Link
                to="/events"
                className="inline-flex items-center gap-2 px-6 py-3 rounded-full bg-slate-900 dark:bg-white text-white dark:text-slate-900 font-bold hover:bg-itc-green dark:hover:bg-itc-green dark:hover:text-white transition-colors"
              >
                View all events
                <ArrowRight className="w-4 h-4" />
              </Link>
            </div>
          )}
        </div>
      </div>
    </section>
  );
};

export default Events;
