// The agent API as production serves it: the Vercel function, reached through
// the vercel.json rewrite that fills in ?action=agent&id=&op=.
import { agentApiSuite } from './agentApiSuite.js';

agentApiSuite('vercel', async () => {
  const { default: handler } = await import('../api/community/[action].js');
  const invoke = (req, res, { resource, id, op }) => handler(
    { ...req, query: { ...req.query, action: 'agent', ...(resource ? { resource } : {}), ...(id ? { id } : {}), ...(op ? { op } : {}) } },
    res,
  );
  // Gomry's webhook, as it reaches the same function.
  invoke.webhook = (req, res) => handler({ ...req, query: { ...req.query, action: 'gomry-webhook' } }, res);
  // The browser side of a photo link, through its /api/agent/photo/:token rewrite.
  invoke.photo = (req, res, { token }) => handler({ ...req, query: { ...req.query, action: 'agent-photo', token } }, res);
  return invoke;
});
