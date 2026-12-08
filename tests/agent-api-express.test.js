// The agent API as the local express server mounts it (server/index.js).
import { agentApiSuite } from './agentApiSuite.js';

agentApiSuite('express', async () => {
  const { handleAgentRequest } = await import('../server/routes/community.js');
  const invoke = (req, res, params) => handleAgentRequest(req, res, params);
  invoke.photo = (req, res, params) => handleAgentRequest.handlePhoto(req, res, params);
  return invoke;
});
