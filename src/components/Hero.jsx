import React from 'react';
import Diner from './Diner';
import Plate from './Plate';
import { MEMBER_FORM_URL } from '../config';

// A long dinner table seen from above, laid across the Italian flag: green floor,
// white cloth, red floor. Scrolling walks along it while the invitation stays put.

// Who sits where, by what they do. `null` is a free chair, kept for the visitor.
const LEFT = ['Engineer', null, 'Founder', 'Researcher', 'Engineer', 'Investor', 'Product manager', 'Founder'];
const RIGHT = ['Investor', 'Founder', 'Engineer', 'Designer', 'Researcher', 'Engineer', 'Investor', null];
const LEFT_DISHES = ['spaghetti', 'empty', 'pizza', 'olives', 'cannoli', 'caprese', 'gelato', 'focaccia'];
const RIGHT_DISHES = ['caprese', 'pizza', 'tiramisu', 'focaccia', 'spaghetti', 'gelato', 'cannoli', 'empty'];

const Seat = ({ role, dish, person }) => {
  const scene = (
    <>
      <span className="seat-scene">
        <Diner index={person} empty={!role} />
        <span className="seat-dish"><Plate kind={dish} /></span>
      </span>
      <span className="seat-label">
        {role || <><strong className="type-poster">You</strong><span className="seat-free">This chair is free</span></>}
      </span>
    </>
  );
  return (
    <li className="seat">
      {role ? <div className="seat-body">{scene}</div> : (
        <a href={MEMBER_FORM_URL} target="_blank" rel="noopener noreferrer" className="seat-body seat-open" aria-label="This chair is free. Become a member">
          {scene}
        </a>
      )}
    </li>
  );
};

const Side = ({ side, roles, dishes, people }) => (
  <ul className={`table-side table-side-${side}`} aria-label={`Seated on the ${side}`}>
    {roles.map((role, row) => (
      <Seat key={row} role={role} dish={dishes[row]} person={people + row * 2} />
    ))}
  </ul>
);

const Hero = () => (
  <section className="dinner" aria-labelledby="hero-title">
    <div className="dinner-table">
      <Side side="left" roles={LEFT} dishes={LEFT_DISHES} people={0} />
      <div className="table-middle">
        <div className="table-invite">
          <h1 id="hero-title" className="type-poster table-title">
            <span className="sr-only">Italian Tech Club New York: </span>
            <span className="table-line"><span>Pull</span></span>{' '}
            <span className="table-line"><span>up a</span></span>{' '}
            <span className="table-line"><span>chair.</span></span>
          </h1>
          <div className="table-copy">
            <p>
              Founders, engineers, researchers and investors from Italy, all living in New York, around the same
              table every month.
            </p>
            <a href={MEMBER_FORM_URL} target="_blank" rel="noopener noreferrer" className="btn-ink">
              Become a member
            </a>
          </div>
        </div>
      </div>
      <Side side="right" roles={RIGHT} dishes={RIGHT_DISHES} people={3} />
    </div>
  </section>
);

export default Hero;
