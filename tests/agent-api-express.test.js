// The agent API as the local express server mounts it (server/index.js).
import { agentApiSuite } from './agentApiSuite.js';

agentApiSuite('express', async () => {
  const { handleAgentRequest } = await import('../server/routes/community.js');
  return (req, res, params) => handleAgentRequest(req, res, params);
});
