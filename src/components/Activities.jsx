import React from 'react';
import { Check } from 'lucide-react';
import { ORDERS } from '../lib/orders';
import Receipt from './Receipt';

const Activities = ({ picked, onPick }) => {
  const toggle = (id) => onPick(picked.includes(id) ? picked.filter((other) => other !== id) : [...picked, id]);

  return (
    <section id="what-we-do" className="bg-[#ffd23f] py-24 text-slate-900 md:py-32">
      <div className="mx-auto grid max-w-7xl gap-14 px-4 sm:px-6 lg:grid-cols-[1fr_25rem] lg:gap-20 lg:px-8">
        <div>
          <h2 className="type-poster text-6xl md:text-8xl">What are you hungry for?</h2>
          <ul className="mt-10">
            {ORDERS.map((order) => (
              <li key={order.id}>
                <button type="button" aria-pressed={picked.includes(order.id)} onClick={() => toggle(order.id)} className="order">
                  <span className="order-box"><Check strokeWidth={4} aria-hidden="true" /></span>
                  <span className="type-poster order-label">{order.label}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
        <div className="lg:sticky lg:top-28 lg:self-start">
          <Receipt picked={picked} note="Your order" live />
        </div>
      </div>
    </section>
  );
};

export default Activities;
