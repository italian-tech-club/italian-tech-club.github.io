import { MEMBER_FORM_URL } from '../config';

const API_URL = import.meta.env.VITE_API_URL || '';

// Read-only tools for AI agents browsing the site (WebMCP). They return what a
// visitor can already see, so an agent doesn't have to scrape the page for it.
const TOOLS = [
  {
    name: 'list_events',
    description:
      'List Italian Tech Club New York events, newest first: date, title, venue, time, type and registration link. An event with a recurrence repeats; when its frequency is "monthly" the date is announced to members only.',
    inputSchema: { type: 'object', properties: {} },
    annotations: { readOnlyHint: true },
    execute: async () => {
      const response = await fetch(`${API_URL}/api/events`);
      const data = await response.json();
      if (!data.success) throw new Error(data.message || 'Events are unavailable');
      // Posters are inline base64 images: megabytes an agent has no use for.
      return data.events.map(({ date, title, subtitle, location, time, type, link, recurrence }) => ({
        date, title, subtitle, location, time, type, link, recurrence,
      }));
    },
  },
  {
    name: 'how_to_join',
    description: 'How to become a member of the Italian Tech Club New York, with the application link and contact email.',
    inputSchema: { type: 'object', properties: {} },
    annotations: { readOnlyHint: true },
    execute: async () => ({
      applicationForm: MEMBER_FORM_URL,
      note: 'Applications are reviewed by people on a rolling basis. The applicant should fill in the form themselves.',
      contact: 'ciao@italiantechclubnyc.com',
    }),
  },
];

/** Registers the tools where the browser supports it. Returns the cleanup. */
export const registerAgentTools = () => {
  // The API moved from navigator to document while WebMCP was being drafted.
  const context = document.modelContext || navigator.modelContext;
  if (!context?.registerTool) return () => {};

  const controller = new AbortController();
  TOOLS.forEach((tool) => {
    // Still a draft API: a signature change must never take the page down.
    Promise.resolve()
      .then(() => context.registerTool(tool, { signal: controller.signal }))
      .catch((error) => console.warn(`WebMCP tool ${tool.name} not registered:`, error));
  });
  return () => controller.abort();
};
