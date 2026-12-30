import React from 'react';
import Plate from './Plate';

const Inline = ({ kind }) => <Plate kind={kind} className="statement-plate" />;

const About = () => (
  <section id="who-we-are" className="overflow-hidden bg-white py-24 text-slate-900 dark:bg-slate-950 dark:text-white md:py-36">
    <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
      <h2 className="type-poster statement">
        We build<Inline kind="laptop" />, fund<Inline kind="coin" /> and research<Inline kind="chip" /> in New York.
        Then we eat<Inline kind="spaghetti" /> together.
      </h2>
      <div className="mt-14 grid gap-6 text-lg leading-relaxed text-slate-700 dark:text-slate-300 md:grid-cols-2 md:gap-16 md:text-xl md:leading-relaxed">
        <p>
          We are the New York chapter of the Italian Tech Club, a network with sister chapters from Barcelona to
          San Francisco. Our members are Italian founders, engineers, researchers and investors.
        </p>
        <p>
          New York is the most competitive market in the world, and it is easier with people who know it. The club
          is where you meet them, informally and usually over food.
        </p>
      </div>
    </div>
  </section>
);

export default About;
