// The job board as the local express server mounts it (server/routes/community.js).
import { jobsSuite } from './jobsSuite.js';

jobsSuite('express', async () => {
  const { handleJobsRequest } = await import('../server/routes/community.js');
  return (req, res) => handleJobsRequest(req, res);
});
