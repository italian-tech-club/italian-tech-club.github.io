import React from 'react';
import { Link } from 'react-router-dom';
import Plate from './Plate';

const Sponsor = () => (
  <section id="sponsor" className="overflow-hidden bg-[#ff8a2a] py-24 text-slate-900 md:py-32">
    <div className="mx-auto grid max-w-7xl items-center gap-12 px-4 sm:px-6 lg:grid-cols-2 lg:gap-20 lg:px-8">
      <div>
        <h2 className="type-poster text-6xl md:text-8xl">The next round is on you</h2>
        <p className="mt-8 max-w-lg text-lg leading-relaxed">
          Sponsor an aperitivo, a tech talk or a demo day. You put your company in front of 500+ Italian tech
          professionals in New York, with the chance to speak and to meet the founders, investors and engineers who come.
        </p>
        <Link to="/sponsor" className="btn-ink mt-8">Sponsor an event</Link>
      </div>
      <img
        src="/images/home/sponsor.webp"
        alt="A full room listening to a speaker at the Italian Job tech talk"
        loading="lazy"
        className="aspect-[4/3] w-full object-cover"
      />
    </div>
    <div className="round" aria-hidden="true">
      {Array.from({ length: 12 }, (_, i) => <Plate key={i} kind="spritz" className="round-glass" />)}
    </div>
  </section>
);

export default Sponsor;
