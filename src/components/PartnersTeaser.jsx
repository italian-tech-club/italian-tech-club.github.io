import React from 'react';
import { motion } from 'framer-motion';
import { Link } from 'react-router-dom';
import PartnerCard from './PartnerCard';
import { listedPartners } from '../data/partners';
import { fadeRise, staggerContainer, VIEWPORT } from '../lib/motion';

const PartnersTeaser = () => {
  const partners = listedPartners();
  if (!partners.length) return null;

  return (
    <section id="partners" className="py-24 bg-slate-100 dark:bg-slate-900 md:py-32">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <motion.div
          variants={fadeRise}
          initial="hidden"
          whileInView="show"
          viewport={VIEWPORT}
          className="mb-14"
        >
          <h2 className="type-poster mb-6 text-6xl text-slate-900 dark:text-white md:text-8xl">
            Who we build with
          </h2>
          <p className="max-w-xl text-lg leading-relaxed text-slate-700 dark:text-slate-300">
            Organizations that give our members something real: discounts, events, talks and introductions.
          </p>
        </motion.div>

        <motion.div
          variants={staggerContainer(0.1)}
          initial="hidden"
          whileInView="show"
          viewport={VIEWPORT}
          className="mb-12 flex flex-wrap gap-4"
        >
          {partners.map((partner) => (
            <PartnerCard key={partner.slug} partner={partner} />
          ))}
        </motion.div>

        <Link to="/partners" className="btn-ink dark:!bg-white dark:!text-slate-900">Meet our partners</Link>
      </div>
    </section>
  );
};

export default PartnersTeaser;
