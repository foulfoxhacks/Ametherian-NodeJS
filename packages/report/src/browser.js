/**
 * Browser build. init() returns a reporter whose events carry the page URL
 * (without its query string or fragment), the browser's user agent and time
 * zone, and nothing else about the visitor: no cookies, storage, IP address or
 * user identity. Sends use fetch with keepalive and credentials omitted, and
 * authenticate in the query string so no CORS preflight is needed.
 *
 * Nothing is captured until the caller opts in: `globalHandlers: true` adds
 * window "error" and "unhandledrejection" listeners (removed by dispose());
 * `pageload: true` times a sample of page loads with Web Vitals measurements.
 * No browser API is replaced or wrapped.
 */
import { createReporter } from './reporter.js';
import { maskPath } from './scrub.js';

export { createReporter };

function timezone() {
  try { return Intl.DateTimeFormat().resolvedOptions().timeZone; } catch { return undefined; }
}

function observe(type, callback) {
  try {
    const observer = new PerformanceObserver((list) => list.getEntries().forEach(callback));
    observer.observe({ type, buffered: true });
    return () => observer.disconnect();
  } catch {
    return () => {};
  }
}

function timePageLoad(reporter, win) {
  const perf = win.performance;
  if (!perf?.timeOrigin) return () => {};
  const vitals = {};
  let cls = 0;
  let session = 0;
  let sessionStart = 0;
  let sessionLast = 0;
  const stops = [
    observe('paint', (e) => { if (e.name === 'first-contentful-paint') vitals.fcp = e.startTime; }),
    observe('largest-contentful-paint', (e) => { vitals.lcp = e.startTime; }),
    observe('layout-shift', (e) => {
      if (e.hadRecentInput) return;
      // Session windows: shifts less than 1 s apart, at most 5 s long; CLS is the worst window.
      if (session && e.startTime - sessionLast < 1000 && e.startTime - sessionStart < 5000) session += e.value;
      else { session = e.value; sessionStart = e.startTime; }
      sessionLast = e.startTime;
      cls = Math.max(cls, session);
    }),
  ];
  let sent = false;
  const send = () => {
    if (sent) return;
    sent = true;
    stops.forEach((stop) => stop());
    const nav = perf.getEntriesByType?.('navigation')?.[0];
    const measurements = {};
    if (nav?.responseStart > 0) measurements.ttfb = { value: nav.responseStart, unit: 'millisecond' };
    if (vitals.fcp !== undefined) measurements.fcp = { value: vitals.fcp, unit: 'millisecond' };
    if (vitals.lcp !== undefined) measurements.lcp = { value: vitals.lcp, unit: 'millisecond' };
    measurements.cls = { value: cls, unit: '' };
    const end = Math.max(nav?.loadEventEnd || 0, vitals.lcp || 0, vitals.fcp || 0) || perf.now();
    reporter.captureTransaction({ name: maskPath(win.location.pathname), op: 'pageload', start: perf.timeOrigin, end: perf.timeOrigin + end, status: 'ok', measurements, sampled: true });
  };
  const onHidden = () => { if (win.document?.visibilityState === 'hidden') send(); };
  win.addEventListener('pagehide', send, { once: true });
  win.document?.addEventListener('visibilitychange', onHidden);
  return () => {
    sent = true;
    stops.forEach((stop) => stop());
    win.removeEventListener('pagehide', send);
    win.document?.removeEventListener('visibilitychange', onHidden);
  };
}

/**
 * @param {import('./index.js').ReporterOptions & { globalHandlers?: boolean, pageload?: boolean, window?: any }} options
 */
export function init(options = {}) {
  const { globalHandlers = false, pageload = false, window: winOption, ...rest } = options;
  const win = winOption ?? globalThis.window;
  const zone = timezone();
  const reporter = createReporter({
    authIn: 'query',
    fetchInit: { keepalive: true, credentials: 'omit', mode: 'cors', referrerPolicy: 'origin' },
    userAgent: win?.navigator?.userAgent ? String(win.navigator.userAgent).slice(0, 512) : undefined,
    pageUrl: () => win?.location?.href,
    ...rest,
    contexts: { ...(zone ? { culture: { timezone: zone } } : {}), ...(rest.contexts ?? {}) },
  });
  const cleanups = [];
  if (globalHandlers && win?.addEventListener) {
    const onError = (event) => {
      // Without event.error the browser hid the details (a cross-origin "Script error."); skip it.
      if (event?.error !== undefined && event.error !== null) reporter.captureException(event.error, { handled: false, mechanism: 'onerror' });
    };
    const onRejection = (event) => reporter.captureException(event?.reason, { handled: false, mechanism: 'onunhandledrejection' });
    win.addEventListener('error', onError);
    win.addEventListener('unhandledrejection', onRejection);
    cleanups.push(() => {
      win.removeEventListener('error', onError);
      win.removeEventListener('unhandledrejection', onRejection);
    });
  }
  if (pageload && win && reporter.shouldSampleTrace()) cleanups.push(timePageLoad(reporter, win));
  return Object.freeze({
    reporter,
    captureException: (error, hint) => reporter.captureException(error, hint),
    captureMessage: (message, hint) => reporter.captureMessage(message, hint),
    flush: (ms) => reporter.flush(ms),
    dispose: () => cleanups.splice(0).forEach((fn) => fn()),
  });
}
