import React from 'react';

// What sits on the table, seen from above.
// Flat shapes on a 100×100 grid so every setting weighs the same.

const Dish = ({ children }) => (
  <>
    <circle cx="50" cy="50" r="47" fill="#E9EEF1" />
    <circle cx="50" cy="50" r="36" fill="#F8FAFB" />
    {children}
  </>
);

const Leaf = ({ x, y, turn = 0, size = 1 }) => (
  <path
    d="M0 -9 C7 -5 7 5 0 9 C-7 5 -7 -5 0 -9Z"
    fill="#00803D"
    transform={`translate(${x} ${y}) rotate(${turn}) scale(${size})`}
  />
);

const SETTINGS = {
  pizza: (
    <>
      <circle cx="50" cy="50" r="47" fill="#E9A23B" />
      <circle cx="50" cy="50" r="39" fill="#CE2B37" />
      {[[36, 34, 9], [62, 31, 7], [68, 56, 9], [44, 62, 10], [28, 54, 5], [57, 74, 5]].map(([x, y, r]) => (
        <circle key={`${x}-${y}`} cx={x} cy={y} r={r} fill="#FFF6E5" />
      ))}
      <Leaf x={51} y={46} turn={35} />
      <Leaf x={33} y={70} turn={-50} size={0.8} />
      <Leaf x={73} y={40} turn={80} size={0.8} />
      <path d="M50 3V97M9 27L91 73M9 73L91 27" stroke="#8E1B24" strokeWidth="1.5" opacity=".55" />
    </>
  ),
  espresso: (
    <>
      <circle cx="50" cy="50" r="42" fill="#CE2B37" />
      <circle cx="50" cy="50" r="31" fill="#B0202B" />
      <rect x="68" y="44" width="22" height="12" rx="6" fill="#FFFFFF" />
      <circle cx="50" cy="50" r="25" fill="#FFFFFF" />
      <circle cx="50" cy="50" r="20" fill="#3B1D10" />
      <path d="M36 46C42 36 58 36 64 46C58 43 42 43 36 46Z" fill="#B9743A" />
    </>
  ),
  spaghetti: (
    <Dish>
      <g fill="none" stroke="#F2B632" strokeWidth="4" strokeLinecap="round">
        <circle cx="50" cy="50" r="27" strokeDasharray="120 14" />
        <circle cx="50" cy="50" r="20" strokeDasharray="86 12" stroke="#E3A11F" />
        <circle cx="50" cy="50" r="13" strokeDasharray="60 9" />
        <path d="M27 38C38 24 62 26 73 40M29 64C40 78 62 75 72 60" />
      </g>
      <circle cx="50" cy="50" r="12" fill="#CE2B37" />
      <Leaf x={50} y={48} turn={-30} size={0.9} />
      <Leaf x={57} y={53} turn={60} size={0.7} />
    </Dish>
  ),
  spritz: (
    <>
      <circle cx="50" cy="50" r="38" fill="#DCE5EA" />
      <circle cx="50" cy="50" r="33" fill="#FF7A1A" />
      <rect x="29" y="35" width="19" height="19" rx="4" fill="#FFB27A" transform="rotate(-14 38 44)" />
      <rect x="49" y="55" width="17" height="17" rx="4" fill="#FFB27A" transform="rotate(20 57 63)" />
      <circle cx="62" cy="38" r="17" fill="#FFC24B" />
      <circle cx="62" cy="38" r="13.5" fill="#FF9A2E" />
      <path d="M62 24.5V51.5M50.3 31.2L73.7 44.8M50.3 44.8L73.7 31.2" stroke="#FFC24B" strokeWidth="2" />
      <path d="M16 90L46 54" stroke="#0F172A" strokeWidth="5" strokeLinecap="round" />
    </>
  ),
  caprese: (
    <Dish>
      {Array.from({ length: 10 }, (_, i) => {
        const angle = (i / 10) * Math.PI * 2;
        return (
          <circle
            key={i}
            cx={50 + Math.cos(angle) * 22}
            cy={50 + Math.sin(angle) * 22}
            r="11"
            fill={i % 2 ? '#CE2B37' : '#FFFFFF'}
            stroke={i % 2 ? '#B0202B' : '#D5DDE2'}
            strokeWidth="1.5"
          />
        );
      })}
      <Leaf x={46} y={50} turn={-35} />
      <Leaf x={55} y={50} turn={35} />
    </Dish>
  ),
  olives: (
    <>
      <circle cx="50" cy="50" r="38" fill="#2F6FDE" />
      <circle cx="50" cy="50" r="31" fill="#1F55B5" />
      {[[40, 36], [60, 38], [34, 55], [52, 54], [68, 57], [46, 71]].map(([x, y]) => (
        <g key={`${x}-${y}`}>
          <circle cx={x} cy={y} r="9" fill="#9DB53C" />
          <circle cx={x + 1.5} cy={y - 1} r="3" fill="#CE2B37" />
        </g>
      ))}
    </>
  ),
  tiramisu: (
    <Dish>
      <rect x="22" y="26" width="56" height="48" rx="5" fill="#F7E3BE" />
      <rect x="22" y="26" width="56" height="40" rx="5" fill="#5A2D17" />
      {[33, 44, 56, 67].map((x) => <path key={x} d={`M${x} 31V61`} stroke="#7A4326" strokeWidth="6" strokeLinecap="round" />)}
      <path d="M22 70H78" stroke="#C98F55" strokeWidth="2.5" />
    </Dish>
  ),
  cannoli: (
    <Dish>
      {[[-13, 0], [13, 6]].map(([y, x]) => (
        <g key={y} transform={`rotate(-28 50 50) translate(${50 + x} ${50 + y})`}>
          <rect x="-29" y="-8" width="58" height="16" rx="8" fill="#FFF6E5" stroke="#E6D8BC" strokeWidth="1.5" />
          <rect x="-21" y="-10" width="42" height="20" rx="4" fill="#C9813A" />
          <path d="M-12 -10L-4 10M2 -10L10 10" stroke="#A9652A" strokeWidth="2.5" />
          <circle cx="-26" cy="0" r="3" fill="#7FB069" />
          <circle cx="26" cy="0" r="3" fill="#CE2B37" />
        </g>
      ))}
    </Dish>
  ),
  gelato: (
    <>
      <circle cx="50" cy="50" r="44" fill="#FFD23F" />
      <circle cx="50" cy="50" r="37" fill="#F2B632" />
      <circle cx="37" cy="42" r="18" fill="#A9CF8B" />
      <circle cx="64" cy="43" r="18" fill="#F48A94" />
      <circle cx="50" cy="64" r="18" fill="#FFF6E5" />
      <path d="M44 62l4 3M53 58l3 4M51 71l5-2" stroke="#5A2D17" strokeWidth="2.5" strokeLinecap="round" />
      <path d="M66 26L88 8" stroke="#2F6FDE" strokeWidth="6" strokeLinecap="round" />
    </>
  ),
  focaccia: (
    <>
      <rect x="8" y="14" width="84" height="72" rx="8" fill="#B9743A" />
      <rect x="15" y="21" width="70" height="58" rx="12" fill="#F2C572" />
      {[[30, 35], [50, 33], [70, 37], [29, 53], [69, 56], [38, 68], [58, 69]].map(([x, y], i) => (
        <circle key={`${x}-${y}`} cx={x} cy={y} r="5.5" fill={i % 2 ? '#DDA04A' : '#CE2B37'} />
      ))}
      <Leaf x={50} y={51} turn={50} size={0.9} />
    </>
  ),
  // Not dinner: these three stand in the "Who we are" sentence.
  laptop: (
    <>
      <rect x="6" y="14" width="88" height="72" rx="7" fill="#1E293B" stroke="#64748B" strokeWidth="1.5" />
      <rect x="6" y="14" width="88" height="9" rx="4" fill="#0F172A" />
      {[0, 1, 2, 3].map((row) =>
        Array.from({ length: 10 }, (_, key) => (
          <rect key={`${row}-${key}`} x={13 + key * 7.5} y={28 + row * 7.5} width="6" height="6" rx="1.2" fill={row === 1 && key === 4 ? '#00A651' : '#475569'} />
        ))
      )}
      <rect x="34" y="62" width="32" height="19" rx="3" fill="#334155" />
    </>
  ),
  coin: (
    <>
      <circle cx="50" cy="50" r="45" fill="#E9A23B" />
      <circle cx="50" cy="50" r="37" fill="#FFD23F" />
      <path d="M62 38C58 30 40 31 40 41C40 52 62 47 62 59C62 70 42 70 38 61M50 24V76" fill="none" stroke="#8A5A12" strokeWidth="6.5" strokeLinecap="round" />
    </>
  ),
  chip: (
    <>
      <path d="M30 8V92M43 8V92M57 8V92M70 8V92M8 30H92M8 43H92M8 57H92M8 70H92" stroke="#E9A23B" strokeWidth="5" strokeLinecap="round" />
      <rect x="17" y="17" width="66" height="66" rx="7" fill="#0F172A" stroke="#64748B" strokeWidth="1.5" />
      <rect x="33" y="33" width="34" height="34" rx="4" fill="#00A651" />
      <path d="M41 33V26M50 33V26M59 33V26M41 67V74M50 67V74M59 67V74M33 41H26M33 50H26M33 59H26M67 41H74M67 50H74M67 59H74" stroke="#00A651" strokeWidth="2.5" strokeLinecap="round" />
    </>
  ),
  empty: (
    <Dish>
      <circle cx="50" cy="50" r="28" fill="none" stroke="#CBD5DB" strokeWidth="1.5" />
    </Dish>
  ),
};

// One of each, for the dishes circling the saved plate.
export const PLATES = ['pizza', 'espresso', 'caprese', 'cannoli', 'spaghetti', 'spritz', 'olives', 'tiramisu'];

const Plate = ({ kind, className = '', style }) => (
  <svg viewBox="0 0 100 100" className={className} style={style} aria-hidden="true">
    {SETTINGS[kind]}
  </svg>
);

export default Plate;
