import mongoose from 'mongoose';
import {
  VISA_OPTIONS, CATEGORY_OPTIONS, WORKPLACE_OPTIONS, TYPE_OPTIONS, SENIORITY_OPTIONS, RELATION_OPTIONS, JOB_LIMITS,
} from '../../src/lib/jobOptions.js';

const values = (options) => options.map((option) => option.value);

// A role a member posted to the job board. Validation lives in validateJob
// (src/lib/jobOptions.js), shared with the form; the schema only guards the
// shape. `open` posts are listed until `expiresAt`; `closed` is the poster
// marking it filled; `removed` is an admin taking it down.
const jobSchema = new mongoose.Schema({
  postedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'CommunityProfile', required: true },
  title: { type: String, required: true, trim: true, maxlength: JOB_LIMITS.title },
  company: { type: String, required: true, trim: true, maxlength: JOB_LIMITS.company },
  companyUrl: { type: String, default: '' },
  companyLogo: { type: String, default: '' }, // small PNG data URL, see validateJob
  location: { type: String, trim: true, maxlength: JOB_LIMITS.location, default: '' },
  workplace: { type: String, enum: values(WORKPLACE_OPTIONS), required: true },
  employmentType: { type: String, enum: values(TYPE_OPTIONS), required: true },
  seniority: { type: String, enum: ['', ...values(SENIORITY_OPTIONS)], default: '' },
  category: { type: String, enum: values(CATEGORY_OPTIONS), required: true },
  visa: { type: [String], enum: values(VISA_OPTIONS), default: [] },
  salaryMin: { type: Number, default: null },
  salaryMax: { type: Number, default: null },
  description: { type: String, required: true, maxlength: JOB_LIMITS.description },
  applyUrl: { type: String, default: '' },
  referralBonus: { type: String, trim: true, maxlength: JOB_LIMITS.referralBonus, default: '' },
  relation: { type: String, enum: values(RELATION_OPTIONS), required: true },
  status: { type: String, enum: ['open', 'closed', 'removed'], default: 'open' },
  expiresAt: { type: Date, required: true },
  closedAt: { type: Date, default: null },
  removedAt: { type: Date, default: null },
  removedBy: { type: String, default: '' },
  // How many members asked the poster about this role. Shown to the poster only.
  askCount: { type: Number, default: 0 },
}, {
  timestamps: true,
  collection: 'jobs',
});
jobSchema.index({ status: 1, expiresAt: 1, createdAt: -1 });
jobSchema.index({ postedBy: 1, createdAt: -1 });

// One member asking a poster about one role. The unique index is what makes
// "one ask per role per member" hold under double clicks.
const jobAskSchema = new mongoose.Schema({
  jobId: { type: mongoose.Schema.Types.ObjectId, ref: 'Job', required: true },
  fromProfileId: { type: mongoose.Schema.Types.ObjectId, ref: 'CommunityProfile', required: true },
  message: { type: String, maxlength: JOB_LIMITS.askMax, default: '' },
}, {
  timestamps: true,
  collection: 'job_asks',
});
jobAskSchema.index({ jobId: 1, fromProfileId: 1 }, { unique: true });
jobAskSchema.index({ fromProfileId: 1, createdAt: -1 });

export const JobAsk = mongoose.models.JobAsk || mongoose.model('JobAsk', jobAskSchema);
const Job = mongoose.models.Job || mongoose.model('Job', jobSchema);
export default Job;
