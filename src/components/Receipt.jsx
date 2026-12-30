import React from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { useCommunity } from '../lib/useCommunity';
import { ORDERS } from '../lib/orders';
import { EASE } from '../lib/motion';
import { MEMBER_FORM_URL } from '../config';

// The visitor's picks, printed. It appears where they order and again, with the
// same picks, where they are asked to join.
const Receipt = ({ picked, note, live = false, printer = true }) => {
  const community = useCommunity();
  const lines = picked.map((id) => ORDERS.find((order) => order.id === id));

  return (
    <div>
      {printer && <div className="printer" aria-hidden="true"><span /></div>}
      <div className="receipt" aria-live={live ? 'polite' : undefined}>
        <p className="text-center text-lg font-bold">Italian Tech Club NYC</p>
        <p className="text-center">{note}</p>
        <hr />
        <ul>
          <AnimatePresence initial={false}>
            {lines.map((line) => (
              <motion.li
                key={line.id}
                initial={{ height: 0, opacity: 0 }}
                animate={{ height: 'auto', opacity: 1 }}
                exit={{ height: 0, opacity: 0 }}
                transition={{ duration: 0.4, ease: EASE }}
                className="overflow-hidden"
              >
                <div className="pb-4 pl-[2.4em]">
                  <p className="-indent-[2.4em] font-bold">1 × {line.label}</p>
                  <p>{line.served?.(community) || line.plain}</p>
                </div>
              </motion.li>
            ))}
          </AnimatePresence>
          {!lines.length && <li className="pb-4 text-center">Pick something from the menu.</li>}
        </ul>
        <hr />
        <p className="flex justify-between text-lg font-bold"><span>Total</span><span>1 free seat</span></p>
        <a href={MEMBER_FORM_URL} target="_blank" rel="noopener noreferrer" className="btn-ink mt-5 w-full font-display">
          Become a member
        </a>
        <div className="barcode" aria-hidden="true" />
      </div>
    </div>
  );
};

export default Receipt;
