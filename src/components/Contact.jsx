import React from 'react';
import Plate, { PLATES } from './Plate';
import Receipt from './Receipt';

const LINKS = [
  ['ciao@italiantechclubnyc.com', 'mailto:ciao@italiantechclubnyc.com'],
  ['LinkedIn', 'https://www.linkedin.com/company/italian-tech-club'],
  ['Instagram', 'https://www.instagram.com/italiantechclub.nyc'],
];

const Contact = ({ picked }) => (
  <section id="contact" className="overflow-hidden bg-itc-red py-24 text-white lg:py-40">
    <div className="mx-auto grid max-w-7xl grid-cols-[minmax(0,1fr)] items-center gap-24 px-4 sm:px-6 lg:grid-cols-[minmax(0,1fr)_auto] lg:gap-0 lg:px-8">
      <div>
        <h2 className="type-poster text-[clamp(4.5rem,11vw,10rem)]">We saved you a plate</h2>
        <p className="mt-8 max-w-md text-lg leading-relaxed">
          Apply to join the events, the directory and the members’ chat. We review applications as they come in, so
          there is no deadline.
        </p>
        <ul className="mt-10 flex flex-wrap gap-x-8 gap-y-3 text-lg font-semibold">
          {LINKS.map(([label, href]) => (
            <li key={label}>
              <a
                href={href}
                {...(href.startsWith('http') ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
                className="inline-block py-1 underline decoration-2 underline-offset-4 hover:no-underline"
              >
                {label}
              </a>
            </li>
          ))}
        </ul>
      </div>
      <div className="saved">
        <Plate kind="empty" className="saved-plate" />
        <div className="saved-orbit" aria-hidden="true">
          {PLATES.map((kind, i) => (
            <Plate key={kind} kind={kind} className="saved-dish" style={{ '--turn': `${(i / PLATES.length) * 360}deg` }} />
          ))}
        </div>
        <div className="saved-order"><Receipt picked={picked} note="Your order is ready" printer={false} /></div>
      </div>
    </div>
  </section>
);

export default Contact;
