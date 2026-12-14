import { memberAuthHeaders } from './memberSession';

const API_URL = import.meta.env.VITE_API_URL || '';
const JOBS_API = `${API_URL}/api/community/jobs`;

/**
 * Call the job board API (server/utils/jobsApi.js) as the signed-in member.
 * `path` is the query string, e.g. `?id=…&op=ask`. Throws an Error carrying the
 * server's message, HTTP status and per-field `errors` when there are any.
 */
export async function jobsApi(path = '', { method = 'GET', body } = {}) {
  let response;
  try {
    response = await fetch(`${JOBS_API}${path}`, {
      method,
      headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...memberAuthHeaders() },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
  } catch {
    throw Object.assign(new Error('Can\'t reach the server. Check your connection and try again.'), { status: 0 });
  }
  let payload = {};
  try {
    payload = await response.json();
  } catch {
    // A non-JSON error page; the status below still says what happened.
  }
  if (!response.ok || !payload.success) {
    throw Object.assign(new Error(payload.message || 'Something went wrong. Please try again.'), {
      status: response.status,
      errors: payload.errors || null,
    });
  }
  return payload;
}
