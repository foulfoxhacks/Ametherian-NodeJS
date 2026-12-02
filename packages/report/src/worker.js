/**
 * Cloudflare Workers build: wrap a module Worker's handlers so an unhandled
 * error is reported (and still thrown, so the request fails exactly as it
 * would without the wrapper), and optionally time a sample of requests.
 *
 * Reports are sent inside ctx.waitUntil(), after the response. Request data
 * is limited to the method and the URL without its query string; headers,
 * cookies, bodies and the client IP are never read.
 *
 * captureException() can be called from anywhere inside a wrapped handler
 * when an AsyncLocalStorage is available (pass it, or enable nodejs_compat
 * so process.getBuiltinModule('node:async_hooks') provides one).
 */
import { createReporter } from './reporter.js';
import { maskPath } from './scrub.js';

export * from './index.js';

const WRAPPED = ['scheduled', 'queue', 'email', 'tail', 'trace'];
let storage;

function storageFor(AsyncLocalStorageClass) {
  if (storage) return storage;
  const Als = AsyncLocalStorageClass ?? globalThis.process?.getBuiltinModule?.('node:async_hooks')?.AsyncLocalStorage;
  if (typeof Als === 'function') storage = new Als();
  return storage;
}

function run(store, fn) {
  return storage ? storage.run(store, fn) : fn();
}

/**
 * @param {object | ((env: any) => object)} config reporter options, or a function of env returning them
 * @param {Record<string, Function>} handler the Worker's default export
 * @param {{ AsyncLocalStorage?: new () => any, transactionName?: (request: Request) => string }} [settings]
 */
export function withReporter(config, handler, settings = {}) {
  if (!handler || typeof handler !== 'object') throw new TypeError('withReporter: handler must be the Worker module object');
  storageFor(settings.AsyncLocalStorage);
  const byEnv = new WeakMap();
  let shared;
  const reporterFor = (env) => {
    if (typeof config !== 'function') return (shared ??= createReporter(config));
    const key = env && typeof env === 'object' ? env : null;
    if (key && byEnv.has(key)) return byEnv.get(key);
    const reporter = createReporter(config(env));
    if (key) byEnv.set(key, reporter);
    return reporter;
  };
  const wrapped = { ...handler };

  if (typeof handler.fetch === 'function') {
    wrapped.fetch = function fetch(request, env, ctx) {
      const reporter = reporterFor(env);
      return run({ reporter, ctx }, async () => {
        const timed = reporter.shouldSampleTrace();
        const start = Date.now();
        const record = (status) => {
          if (!timed) return;
          let name;
          try { name = settings.transactionName ? settings.transactionName(request) : `${request.method} ${maskPath(new URL(request.url).pathname)}`; } catch { name = request.method; }
          ctx?.waitUntil?.(reporter.captureTransaction({ name, op: 'http.server', start, end: Date.now(), status, request, sampled: true }));
        };
        try {
          const response = await handler.fetch.call(handler, request, env, ctx);
          record(response?.status);
          return response;
        } catch (error) {
          ctx?.waitUntil?.(reporter.captureException(error, { request, handled: false, mechanism: 'cloudflare' }));
          record('internal_error');
          throw error;
        }
      });
    };
  }

  for (const name of WRAPPED) {
    if (typeof handler[name] !== 'function') continue;
    wrapped[name] = function wrappedHandler(event, env, ctx) {
      const reporter = reporterFor(env);
      return run({ reporter, ctx }, async () => {
        try {
          return await handler[name].call(handler, event, env, ctx);
        } catch (error) {
          const tags = { 'cloudflare.handler': name };
          if (name === 'scheduled' && typeof event?.cron === 'string') tags.cron = event.cron;
          ctx?.waitUntil?.(reporter.captureException(error, { handled: false, mechanism: `cloudflare.${name}`, tags }));
          throw error;
        }
      });
    };
  }
  return wrapped;
}

/** The reporter of the wrapped handler currently running, if any. */
export function getActiveReporter() {
  return storage?.getStore()?.reporter ?? null;
}

/**
 * Report a handled error from code running inside a wrapped handler. The send
 * is passed to ctx.waitUntil(). Resolves to the event id, or null when there
 * is no active reporter or the event was not sent.
 */
export function captureException(error, hint) {
  const store = storage?.getStore();
  if (!store?.reporter) return Promise.resolve(null);
  const sent = store.reporter.captureException(error, hint);
  store.ctx?.waitUntil?.(sent);
  return sent;
}

/** Report a message from code running inside a wrapped handler. */
export function captureMessage(message, hint) {
  const store = storage?.getStore();
  if (!store?.reporter) return Promise.resolve(null);
  const sent = store.reporter.captureMessage(message, hint);
  store.ctx?.waitUntil?.(sent);
  return sent;
}
