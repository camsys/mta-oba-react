// How a recording stores and matches responses, shared by the replay fixture (recording.ts) and
// the Node scripts that write recordings (scripts/e2e-har-to-recording.mjs).
// CommonJS, so both can import it on any Node: Playwright loads recording.ts as CommonJS, and
// Node 20 (CI) can't require an ES module unless it's 20.19 or later.

// Varies per run (sessionId) or per environment (key), and has no effect on the response.
const IGNORED_PARAMS = new Set(['sessionId', 'key']);

// The stop endpoint's default ends up as "https://host//api/stop-for-id".
/** @param {string} pathname */
const normalizePath = (pathname) => pathname.replace(/\/{2,}/g, '/');

/** @param {URL} url */
const isApiRequest = (url) => normalizePath(url.pathname).startsWith('/api/');

// The key a response is stored under: method, path and the remaining query
// params, sorted so their order in the URL doesn't matter.
/** @param {string} method @param {URL} url @returns {string} */
function requestKey(method, url) {
  const params = [...url.searchParams]
    .filter(([name]) => !IGNORED_PARAMS.has(name))
    .sort(([a, av], [b, bv]) => a.localeCompare(b) || av.localeCompare(bv));
  const query = new URLSearchParams(params).toString();
  return `${method} ${normalizePath(url.pathname)}${query ? `?${query}` : ''}`;
}

// Parsed when the response is JSON, so diffs of committed recordings stay readable.
/** @param {string} contentType @param {string} text @returns {unknown} */
function parseBody(contentType, text) {
  if (contentType.includes('json')) {
    try {
      return JSON.parse(text);
    } catch {
      // Fall through and keep the raw text.
    }
  }
  return text;
}

module.exports = { IGNORED_PARAMS, normalizePath, isApiRequest, requestKey, parseBody };
