import React from 'react';
import { useCommunity } from '../lib/useCommunity';

const teamMembers = [
  { name: 'Giuseppe Concialdi', linkedin: 'https://www.linkedin.com/in/giuseppe-concialdi/' },
  { name: 'Enrico Fontana', linkedin: 'https://www.linkedin.com/in/enrico-fontana/' },
  { name: 'Noemi Gozzi', linkedin: 'https://www.linkedin.com/in/noemi-gozzi-a87a2215a/' },
  { name: 'Michela Tarantino', linkedin: 'https://www.linkedin.com/in/michela-tarantino/' },
  { name: 'Nicole Bizzini', linkedin: 'https://www.linkedin.com/in/nicolebizzini/' },
];

const Team = () => {
  const { people } = useCommunity();
  const photoOf = (name) =>
    people.find((person) => person.isFounder && `${person.firstName} ${person.lastName}` === name)?.profilePic;

  return (
    <section id="team" className="bg-white py-24 text-slate-900 dark:bg-slate-950 dark:text-white md:py-32">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <h2 className="type-poster text-6xl md:text-8xl">Your hosts</h2>
        <p className="mt-6 max-w-xl text-lg leading-relaxed text-slate-700 dark:text-slate-300">
          The five of us run the New York chapter. Come and find one of us when you walk in.
        </p>
        <ul className="mt-14 grid grid-cols-2 gap-x-5 gap-y-10 md:grid-cols-5">
          {teamMembers.map(({ name, linkedin }) => {
            const photo = photoOf(name);
            return (
              <li key={name}>
                <a href={linkedin} target="_blank" rel="noopener noreferrer" className="group block">
                  <span className="type-poster grid aspect-[4/5] place-items-center overflow-hidden bg-itc-red text-7xl text-white">
                    {photo ? (
                      <img src={photo} alt="" className="h-full w-full object-cover transition-transform duration-700 ease-out-quint group-hover:scale-105" />
                    ) : (
                      name.split(' ').map((part) => part[0]).join('')
                    )}
                  </span>
                  <span className="mt-4 block text-lg font-bold leading-tight">{name}</span>
                  <span className="mt-1 block text-slate-600 underline underline-offset-4 dark:text-slate-400">LinkedIn</span>
                </a>
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
};

export default Team;
