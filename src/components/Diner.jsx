import React from 'react';

// One seat at the table from above, facing right: chair, person, and their fork,
// knife and glass. The table's edge is at x = 100. The dish itself is separate
// (see Hero), so that it can turn.

const HAIR = {
  short: (hair) => <circle cx="63" cy="80" r="23" fill={hair} />,
  bun: (hair) => (
    <>
      <circle cx="37" cy="80" r="11" fill={hair} />
      <circle cx="63" cy="80" r="23" fill={hair} />
    </>
  ),
  long: (hair) => <path d="M66 56C88 58 88 102 66 104C44 108 24 98 24 80C24 62 44 52 66 56Z" fill={hair} />,
  curly: (hair) => (
    <g fill={hair}>
      <circle cx="61" cy="80" r="20" />
      {[[78, 64], [66, 56], [51, 59], [41, 71], [41, 88], [51, 101], [66, 104], [78, 96]].map(([x, y]) => (
        <circle key={`${x}-${y}`} cx={x} cy={y} r="9.5" />
      ))}
    </g>
  ),
  bald: (hair) => <path d="M66 56C40 54 38 106 66 104C52 98 52 62 66 56Z" fill={hair} />,
  cap: (hair) => (
    <>
      <path d="M72 60C100 62 100 98 72 100Z" fill={hair} />
      <circle cx="64" cy="80" r="23" fill={hair} />
      <circle cx="64" cy="80" r="3" fill="#fff" />
    </>
  ),
};

const PEOPLE = [
  { style: 'short', hair: '#2b1a12', skin: '#e8b48f', top: '#ffd23f' },
  { style: 'long', hair: '#6b3a1e', skin: '#f3c9a8', top: '#ffffff' },
  { style: 'curly', hair: '#1c1310', skin: '#a86b45', top: '#ff8a2a' },
  { style: 'bun', hair: '#b9743a', skin: '#f3c9a8', top: '#0f172a' },
  { style: 'bald', hair: '#4a3527', skin: '#e0a880', top: '#8ec5ff' },
  { style: 'long', hair: '#17110f', skin: '#d99e76', top: '#f48a94' },
  { style: 'cap', hair: '#2f6fde', skin: '#e8b48f', top: '#e9eef1' },
  { style: 'curly', hair: '#8a4a22', skin: '#f3c9a8', top: '#2f6fde' },
  { style: 'short', hair: '#8b8f96', skin: '#e8b48f', top: '#0f172a' },
];

const DRINKS = ['#8e1b24', '#ff7a1a', '#d6ecf5', '#f2d98a'];

const Chair = () => (
  <g>
    <rect x="16" y="42" width="66" height="76" rx="12" fill="#d9a05f" />
    <rect x="25" y="51" width="50" height="58" rx="7" fill="#f0cd96" />
    <rect x="5" y="36" width="14" height="88" rx="7" fill="#a86a33" />
  </g>
);

const Person = ({ style, hair, skin, top }) => (
  <g>
    <g fill="none" strokeLinecap="round" strokeLinejoin="round">
      <path d="M58 44L84 34L112 43M58 116L84 126L112 117" stroke={top} strokeWidth="17" />
      <path d="M104 40L117 45M104 120L117 115" stroke={skin} strokeWidth="11" />
    </g>
    <ellipse cx="56" cy="80" rx="22" ry="45" fill={top} />
    <circle cx="69" cy="80" r="22" fill={skin} />
    <path d="M89 75L96 80L89 85Z" fill={skin} />
    {HAIR[style](hair)}
  </g>
);

const Cutlery = () => (
  <g fill="none" stroke="#8a99a6" strokeLinecap="round">
    {/* fork on the left hand, knife on the right */}
    <path d="M128 33H165" strokeWidth="4" />
    <path d="M165 33C172 33 170 27 176 27H188M165 33H188M165 33C172 33 170 39 176 39H188" strokeWidth="2.6" />
    <path d="M128 127H156" strokeWidth="5" />
    <path d="M156 124H184C190 124 190 131 184 131H156Z" fill="#b9c5ce" stroke="none" />
  </g>
);

const Diner = ({ index, empty = false }) => (
  <svg viewBox="0 0 230 160" aria-hidden="true">
    <g className={empty ? 'diner-chair-out' : undefined}><Chair /></g>
    <Cutlery />
    <g className="diner-glass">
      <circle cx="212" cy="122" r="14" fill="#cfdbe2" />
      <circle cx="212" cy="122" r="10" fill={empty ? '#f4f8fa' : DRINKS[index % DRINKS.length]} />
    </g>
    {!empty && <Person {...PEOPLE[index % PEOPLE.length]} />}
  </svg>
);

export default Diner;
