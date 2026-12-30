import React, { useState } from 'react';
import { motion } from 'framer-motion';
import { Link } from 'react-router-dom';
import { MapPin, Lock, CalendarPlus, Repeat, Images, Clock, MessageCircle, ArrowRight } from 'lucide-react';
import { describeRecurrence, formatShortDate, formatWeekdayDate, isAnnounced } from '../lib/eventSchedule';
import { getCommunitySession } from '../lib/memberSession';
import { buildEventIcs, downloadIcs } from '../lib/ics';
import { EASE, hoverSpring } from '../lib/motion';

/**
 * The standing-series card. One per recurring event, and the only inverted card in
 * the list — a fixed appointment outranks a one-off.
 *
 * One poster covers the whole series. Photos belong to the nights, not to the
 * artwork: they live behind a single entry point and stay grouped by date inside
 * the carousel.
 */
const SeriesCard = ({ event, editions = [], following = [], onOpenPhotos }) => {
  // Remember which poster failed, not just that one did: the bundled fallback's
  // poster can fail before the real one arrives on the same card.
  const [failedPoster, setFailedPoster] = useState(null);
  const showPoster = event.poster && failedPoster !== event.poster;
  // Once a month, date announced in the WhatsApp chat: no dates to show.
  const announced = isAnnounced(event.recurrence);
  const [isMember] = useState(() => !!getCommunitySession());

  const nightsWithPhotos = editions.filter(
    (edition) => (edition.galleryCount ?? edition.gallery?.length ?? 0) > 0
  );
  const photoCount = nightsWithPhotos.reduce(
    (total, edition) => total + (edition.galleryCount ?? edition.gallery?.length ?? 0),
    0
  );

  const addToCalendar = () =>
    downloadIcs(
      event.title,
      buildEventIcs({
        title: event.title,
        subtitle: event.subtitle,
        location: event.location,
        date: event.date,
        time: event.time,
        url: event.link,
        recurrence: event.recurrence,
      })
    );

  return (
    <motion.article
      initial={{ opacity: 0, y: 20 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: '-60px' }}
      transition={{ duration: 0.6, ease: EASE }}
      className="relative overflow-hidden bg-slate-950 text-white"
    >
      <div className="relative p-6 md:p-8">
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          {/* The cadence leads — it's the whole premise of the series */}
          <span className="flex items-center gap-2.5 text-sm md:text-base font-bold text-white">
            <Repeat className="w-4 h-4 text-emerald-400 flex-shrink-0" />
            {describeRecurrence(event.recurrence)}
          </span>
          <span className="flex items-center gap-1.5 text-xs font-medium text-white/80">
            <Lock className="w-3.5 h-3.5" /> Members only
          </span>
        </div>

        <div className="mt-6 flex flex-col sm:flex-row gap-6 md:gap-8">
          {/* One poster for the whole series — the same artwork every occurrence.
              self-start keeps the row height from stretching the slot and cropping
              it: every poster is square and has to stay that way. */}
          {showPoster && (
            <div className="flex-shrink-0 self-start w-full sm:w-40 md:w-44 aspect-square overflow-hidden bg-slate-900">
              <img
                src={event.poster}
                alt={`${event.title} poster`}
                className="w-full h-full object-cover"
                onError={() => setFailedPoster(event.poster)}
              />
            </div>
          )}

          <div className="min-w-0">
            <h3 className="type-poster text-5xl md:text-7xl">
              {event.title}
            </h3>
            {event.subtitle && (
              <p className="mt-3 text-lg text-white/80 max-w-xl leading-relaxed">{event.subtitle}</p>
            )}

            {/* The next date, set large enough to be the second thing you read */}
            <div className="mt-5 pt-5 border-t-[3px] border-white flex flex-wrap items-baseline gap-x-3.5 gap-y-1">
              <span className="text-lg font-bold text-[#ffd23f]">Next</span>
              {announced ? (
                <span className="text-xl md:text-2xl font-bold text-white">
                  Date announced in the members' WhatsApp chat
                </span>
              ) : (
                <>
                  <span className="text-2xl md:text-3xl font-bold text-white">
                    {formatWeekdayDate(event.date)}
                  </span>
                  {event.time && (
                    <span className="text-base font-medium text-white/80">{event.time}</span>
                  )}
                </>
              )}
            </div>

            <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-2 text-sm text-white/80">
              <span className="flex items-center gap-2">
                <MapPin className="w-4 h-4 text-white/80 flex-shrink-0" />
                {event.location}
              </span>
              {announced && event.time && (
                <span className="flex items-center gap-2">
                  <Clock className="w-4 h-4 text-white/80 flex-shrink-0" />
                  {event.time}
                </span>
              )}
            </div>

            {event.note && (
              <p className="mt-4 inline-block bg-itc-red px-3 py-1.5 font-semibold text-white">
                {event.note}
              </p>
            )}

            {photoCount > 0 && (
              <motion.button
                type="button"
                onClick={onOpenPhotos}
                whileHover={{ y: -2 }}
                whileTap={{ scale: 0.98 }}
                transition={hoverSpring}
                className="mt-5 inline-flex items-center gap-2 px-5 py-2.5 rounded-full text-sm font-bold bg-white text-slate-900 hover:bg-itc-basil hover:text-white transition-colors"
              >
                <Images className="w-4 h-4" />
                {photoCount} photos from {nightsWithPhotos.length} {nightsWithPhotos.length === 1 ? 'night' : 'nights'}
              </motion.button>
            )}
          </div>
        </div>
      </div>

      {/* The cadence ahead: evenly spaced cells, so the rhythm is visible */}
      <div className="relative flex flex-col md:flex-row md:items-stretch border-t-[3px] border-white">
        {following.length > 0 && (
          <ul className="flex flex-grow divide-x divide-dashed divide-white/15 overflow-x-auto">
            <li className="flex items-center pl-6 md:pl-8 pr-5 py-4 font-bold whitespace-nowrap">
              Then
            </li>
            {following.map((occurrence, index) => (
              <motion.li
                key={occurrence.occurrence}
                initial={{ opacity: 0, x: -8 }}
                whileInView={{ opacity: 1, x: 0 }}
                viewport={{ once: true }}
                transition={{ delay: 0.12 + index * 0.08, duration: 0.45, ease: EASE }}
                className="flex-1 flex flex-col justify-center items-center px-5 py-4"
              >
                <span className="font-semibold text-white/80 whitespace-nowrap">
                  {formatShortDate(occurrence.date)}
                </span>
                {occurrence.isMoved && (
                  <span className="mt-0.5 text-sm font-semibold text-[#ffd23f]">Moved</span>
                )}
              </motion.li>
            ))}
          </ul>
        )}

        {announced ? (
          <div className="flex flex-grow flex-wrap items-center justify-between gap-x-6 gap-y-3 px-6 md:px-8 py-4">
            <span className="flex items-center gap-2 text-sm text-white/80">
              <MessageCircle className="w-4 h-4 text-emerald-400 flex-shrink-0" />
              {isMember ? 'Watch the members\' WhatsApp chat for this month\'s date.' : 'The date goes out in the members\' WhatsApp chat.'}
            </span>
            {!isMember && (
              <Link
                to="/community/join"
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full text-sm font-bold bg-itc-basil text-white hover:bg-white hover:text-slate-900 transition-colors whitespace-nowrap"
              >
                Become a member to join the chat <ArrowRight className="w-4 h-4" />
              </Link>
            )}
          </div>
        ) : (
          <div className="flex items-center px-6 md:px-8 py-4 md:border-l md:border-white/10">
            <motion.button
              type="button"
              onClick={addToCalendar}
              whileHover={{ y: -1 }}
              transition={hoverSpring}
              className="flex items-center gap-2 text-sm font-medium text-white/80 hover:text-white transition-colors whitespace-nowrap"
            >
              <CalendarPlus className="w-4 h-4" />
              Add the series to your calendar
            </motion.button>
          </div>
        )}
      </div>
    </motion.article>
  );
};

export default SeriesCard;
