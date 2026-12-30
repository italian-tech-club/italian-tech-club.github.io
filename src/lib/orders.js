const people = (count, one, many) => `${count} ${count === 1 ? one : many}`;

// What people come to the club for. `served` turns the directory's own numbers
// into the line on the receipt; `plain` is the line when they haven't loaded.
export const ORDERS = [
  { id: 'dinner', label: 'Dinner with Italians', plain: 'Once a month, in Manhattan' },
  {
    id: 'cofounder', label: 'A co-founder', plain: 'Co-founder matching',
    served: ({ lookingFor }) => lookingFor?.cofounder && `${people(lookingFor.cofounder, 'member is', 'members are')} looking for one too`,
  },
  {
    id: 'investor', label: 'An investor', plain: 'Investors in the directory',
    served: ({ roles }) => roles?.investor && `${people(roles.investor, 'investor', 'investors')} in the directory`,
  },
  {
    id: 'engineer', label: 'An engineer', plain: 'Engineers in the directory',
    served: ({ roles }) => roles?.engineer && `${people(roles.engineer, 'engineer', 'engineers')} in the directory`,
  },
  {
    id: 'job', label: 'A new job', plain: 'Members’ job board',
    served: ({ lookingFor }) => lookingFor?.hiring && `${people(lookingFor.hiring, 'member is', 'members are')} hiring, plus a job board`,
  },
  {
    id: 'coffee', label: 'Someone who gets the coffee thing', plain: 'All of us',
    served: ({ count }) => count && `All ${count} of us`,
  },
];

export const FIRST_ORDER = ['dinner', 'coffee'];
