// The job board as production serves it: the community Vercel function with
// ?action=jobs, which is how /api/community/jobs reaches it.
import { jobsSuite } from './jobsSuite.js';

jobsSuite('vercel', async () => {
  const { default: handler } = await import('../api/community/[action].js');
  return (req, res) => handler({ ...req, query: { ...req.query, action: 'jobs' } }, res);
});
