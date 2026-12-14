// Shared vocabulary and validation for job posts. Imported by the board and the
// jobs API (server/utils/jobsApi.js), so a value the form offers is always one
// the API accepts, and the form reports the same errors the API would.

// The reason the board exists: whether a role works for someone on a visa.
// `exclusive` options can't be combined with any other.
export const VISA_OPTIONS = [
  { value: 'h1b-transfer', label: 'H-1B transfer', hint: 'Will file a change of employer for someone already on H-1B.' },
  { value: 'h1b-sponsor', label: 'New H-1B', hint: 'Will register a new hire in the H-1B lottery.' },
  { value: 'opt', label: 'OPT / STEM OPT', hint: 'Hires on F-1 OPT or STEM OPT.' },
  { value: 'cap-exempt', label: 'Cap-exempt', hint: 'University, nonprofit research or government employer: no lottery.' },
  { value: 'o1', label: 'O-1', hint: 'Will petition for an O-1 for the right candidate.' },
  { value: 'j1', label: 'J-1', hint: 'Hosts J-1 interns, trainees or researchers, including Academic Training.' },
  { value: 'none', label: 'No sponsorship', hint: 'Needs existing US work authorization.', exclusive: true },
  { value: 'unsure', label: 'Not sure yet', hint: 'Ask the poster.', exclusive: true },
];

// The tags that mean "this role can work for someone who needs a visa".
export const VISA_FRIENDLY = ['h1b-transfer', 'h1b-sponsor', 'opt', 'cap-exempt', 'o1', 'j1'];

export const CATEGORY_OPTIONS = [
  { value: 'engineering', label: 'Engineering' },
  { value: 'data-ai', label: 'Data & AI' },
  { value: 'product', label: 'Product' },
  { value: 'design', label: 'Design' },
  { value: 'sales', label: 'Sales & BD' },
  { value: 'marketing', label: 'Marketing' },
  { value: 'operations', label: 'Ops & Finance' },
  { value: 'research', label: 'Research' },
  { value: 'other', label: 'Other' },
];

export const WORKPLACE_OPTIONS = [
  { value: 'onsite', label: 'On-site' },
  { value: 'hybrid', label: 'Hybrid' },
  { value: 'remote', label: 'Remote' },
];

export const TYPE_OPTIONS = [
  { value: 'full-time', label: 'Full-time' },
  { value: 'part-time', label: 'Part-time' },
  { value: 'contract', label: 'Contract' },
  { value: 'internship', label: 'Internship' },
];

export const SENIORITY_OPTIONS = [
  { value: 'entry', label: 'Entry' },
  { value: 'mid', label: 'Mid' },
  { value: 'senior', label: 'Senior' },
  { value: 'lead', label: 'Lead / Staff' },
  { value: 'exec', label: 'Executive' },
];

// How the poster is connected to the role. Shown on the post as a trust signal.
export const RELATION_OPTIONS = [
  { value: 'hiring-manager', label: "I'm the hiring manager", short: 'Hiring manager' },
  { value: 'founder', label: "I'm a founder there", short: 'Founder' },
  { value: 'team', label: "I'm on the team", short: 'On the team' },
  { value: 'referrer', label: 'I work there and can refer', short: 'Can refer' },
  { value: 'recruiter', label: "I'm the recruiter", short: 'Recruiter' },
];

export const JOB_LIMITS = {
  title: 100,
  company: 80,
  location: 80,
  description: 3000,
  descriptionMin: 40,
  referralBonus: 80,
  url: 300,
  askMin: 20,
  askMax: 1000,
  logo: 60000, // characters of the stored data URL, about 45 KB
};

// A post stays up this long unless renewed, so the board never fills with roles
// that were filled weeks ago and nobody closed.
export const JOB_TTL_DAYS = 30;

const values = (options) => options.map((option) => option.value);
export const labelOf = (options, value, key = 'label') => options.find((o) => o.value === value)?.[key] || value;

/** "140k", "$140,000" and 140000 all mean 140000. Empty means no value. */
export function parseSalary(input) {
  if (input === null || input === undefined || input === '') return null;
  if (typeof input === 'number') return Number.isFinite(input) ? Math.round(input) : NaN;
  const text = String(input).trim().toLowerCase().replace(/[$,\s]/g, '');
  if (!text) return null;
  const match = text.match(/^(\d+(?:\.\d+)?)(k)?$/);
  if (!match) return NaN;
  return Math.round(Number(match[1]) * (match[2] ? 1000 : 1));
}

/** "$140k–$180k", "From $140k", "Up to $180k", or '' when there's no range. */
export function formatSalary(min, max) {
  const short = (n) => (n >= 1000 ? `$${Math.round(n / 1000)}k` : `$${n}`);
  if (min && max) return min === max ? short(min) : `${short(min)}–${short(max)}`;
  if (min) return `From ${short(min)}`;
  if (max) return `Up to ${short(max)}`;
  return '';
}

/** Accepts "acme.com" as https://acme.com. Returns '' for empty, null when not a web address. */
export function normalizeUrl(input) {
  const text = String(input ?? '').trim();
  if (!text) return '';
  if (text.length > JOB_LIMITS.url) return null;
  const withScheme = /^[a-z][a-z\d+.-]*:/i.test(text) ? text : `https://${text}`;
  try {
    const url = new URL(withScheme);
    if (!['http:', 'https:'].includes(url.protocol) || !url.hostname.includes('.')) return null;
    return url.toString();
  } catch {
    return null;
  }
}

const text = (value) => (typeof value === 'string' ? value.trim() : '');

// A logo is stored with the post as a small image, never as a link to another
// site, so no third party learns who views which post. The form makes it a PNG.
const LOGO_PATTERN = /^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$/;
const cleanLogo = (value) => {
  const logo = text(value);
  if (!logo) return '';
  return logo.length <= JOB_LIMITS.logo && LOGO_PATTERN.test(logo) ? logo : null;
};

/**
 * Clean a submitted post. Returns `{ job, errors }`: `job` holds normalized
 * values, `errors` maps a field name to a message that says how to fix it.
 * Empty `errors` means the post can be saved.
 */
// The board's default order: best-paid roles first (top of the range, then the
// bottom), roles without pay after them, newest first within a tie.
const topPay = (job) => job.salaryMax || job.salaryMin || 0;
export const byRelevance = (a, b) => (
  topPay(b) - topPay(a)
  || (b.salaryMin || 0) - (a.salaryMin || 0)
  || new Date(b.createdAt) - new Date(a.createdAt)
);

export function validateJob(input = {}) {
  const errors = {};
  const job = {
    title: text(input.title),
    company: text(input.company),
    companyUrl: normalizeUrl(input.companyUrl),
    companyLogo: cleanLogo(input.companyLogo),
    location: text(input.location),
    workplace: text(input.workplace),
    employmentType: text(input.employmentType),
    seniority: text(input.seniority),
    category: text(input.category),
    visa: Array.isArray(input.visa) ? [...new Set(input.visa.map(text).filter(Boolean))] : [],
    salaryMin: parseSalary(input.salaryMin),
    salaryMax: parseSalary(input.salaryMax),
    description: text(input.description).replace(/\r\n/g, '\n').replace(/\n{3,}/g, '\n\n'),
    applyUrl: normalizeUrl(input.applyUrl),
    referralBonus: text(input.referralBonus),
    relation: text(input.relation),
  };

  if (!job.title) errors.title = 'Add the job title, e.g. Senior Backend Engineer.';
  else if (job.title.length > JOB_LIMITS.title) errors.title = `Keep the title under ${JOB_LIMITS.title} characters.`;

  if (!job.company) errors.company = 'Add the company name.';
  else if (job.company.length > JOB_LIMITS.company) errors.company = `Keep the company name under ${JOB_LIMITS.company} characters.`;

  if (job.companyUrl === null) errors.companyUrl = 'Enter a web address like acme.com, or leave it empty.';
  if (job.companyLogo === null) errors.companyLogo = 'Upload the logo again as a PNG, JPG, SVG or WebP file.';

  if (job.location.length > JOB_LIMITS.location) errors.location = `Keep the location under ${JOB_LIMITS.location} characters.`;
  else if (!job.location && job.workplace !== 'remote') errors.location = 'Add where the role is based, e.g. New York, NY.';

  if (!values(WORKPLACE_OPTIONS).includes(job.workplace)) errors.workplace = 'Pick on-site, hybrid or remote.';
  if (!values(TYPE_OPTIONS).includes(job.employmentType)) errors.employmentType = 'Pick the type of contract.';
  if (job.seniority && !values(SENIORITY_OPTIONS).includes(job.seniority)) errors.seniority = 'Pick a level from the list.';
  if (!values(CATEGORY_OPTIONS).includes(job.category)) errors.category = 'Pick the team this role is on.';

  const visaValues = values(VISA_OPTIONS);
  const exclusive = VISA_OPTIONS.filter((o) => o.exclusive).map((o) => o.value);
  if (!job.visa.length) errors.visa = 'Pick at least one. Choose "Not sure yet" if you don\'t know.';
  else if (job.visa.some((v) => !visaValues.includes(v))) errors.visa = 'Pick visa options from the list.';
  else if (job.visa.length > 1 && job.visa.some((v) => exclusive.includes(v))) {
    errors.visa = '"No sponsorship" and "Not sure yet" can\'t be combined with other options.';
  }

  const salaryOk = (n) => n === null || (Number.isFinite(n) && n >= 1000 && n <= 2000000);
  if (!salaryOk(job.salaryMin)) errors.salaryMin = 'Enter a yearly amount in USD, like 140k.';
  if (!salaryOk(job.salaryMax)) errors.salaryMax = 'Enter a yearly amount in USD, like 180k.';
  if (!errors.salaryMin && !errors.salaryMax && job.salaryMin && job.salaryMax && job.salaryMin > job.salaryMax) {
    errors.salaryMax = 'The top of the range must be at least the bottom.';
  }

  if (!job.description) errors.description = 'Describe the role: what the person will do and who you need.';
  else if (job.description.length < JOB_LIMITS.descriptionMin) errors.description = `Add a little more detail (at least ${JOB_LIMITS.descriptionMin} characters).`;
  else if (job.description.length > JOB_LIMITS.description) errors.description = `Keep it under ${JOB_LIMITS.description} characters.`;

  if (job.applyUrl === null) errors.applyUrl = 'Enter the link to the job posting, or leave it empty.';
  if (job.referralBonus.length > JOB_LIMITS.referralBonus) errors.referralBonus = `Keep it under ${JOB_LIMITS.referralBonus} characters.`;
  if (!values(RELATION_OPTIONS).includes(job.relation)) errors.relation = 'Tell members how you\'re connected to this role.';

  return { job, errors };
}

/** Days until a post expires, rounded up; 0 once it has. */
export function daysLeft(expiresAt, now = new Date()) {
  const ms = new Date(expiresAt) - now;
  return ms > 0 ? Math.ceil(ms / 86400000) : 0;
}

/** "today", "yesterday", "3d ago", "2w ago". */
export function postedAgo(date, now = new Date()) {
  const days = Math.floor((now - new Date(date)) / 86400000);
  if (days <= 0) return 'today';
  if (days === 1) return 'yesterday';
  if (days < 14) return `${days}d ago`;
  return `${Math.floor(days / 7)}w ago`;
}
