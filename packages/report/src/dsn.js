/**
 * Sentry DSN parsing. A DSN names the ingest host, the project's public key
 * and the project id: https://<public key>@<host>[/<prefix>]/<project id>.
 * Only https is accepted, and a DSN with a secret key (the deprecated
 * `key:secret@` form) is refused so a server secret is never shipped in a
 * browser bundle or sent on every request.
 */
import { ConfigError } from '@foulfoxhacks/ametherian-core';

const PUBLIC_KEY = /^[A-Za-z0-9]{16,64}$/;
const PROJECT_ID = /^\d{1,20}$/;

/**
 * @param {string} dsn
 * @returns {Readonly<{ publicKey: string, host: string, projectId: string, origin: string, envelopeUrl: string }>}
 */
export function parseDsn(dsn) {
  const problem = (why) => new ConfigError(`Invalid Sentry DSN: ${why}`, { problems: [`dsn: ${why}`] });
  if (typeof dsn !== 'string' || dsn.length > 512) throw problem('expected a string of at most 512 characters');
  let url;
  try {
    url = new URL(dsn);
  } catch {
    throw problem('not a URL');
  }
  if (url.protocol !== 'https:') throw problem('must use https');
  if (url.password) throw problem('contains a secret key; use the public DSN');
  if (!PUBLIC_KEY.test(url.username)) throw problem('missing or malformed public key');
  if (url.search || url.hash) throw problem('must not have a query or fragment');
  const parts = url.pathname.split('/').filter(Boolean);
  const projectId = parts.pop();
  if (!projectId || !PROJECT_ID.test(projectId)) throw problem('missing or malformed project id');
  if (parts.some((p) => !/^[A-Za-z0-9._-]{1,64}$/.test(p) || p === '.' || p === '..')) throw problem('malformed path');
  const prefix = parts.length ? `/${parts.join('/')}` : '';
  return Object.freeze({
    publicKey: url.username,
    host: url.host,
    projectId,
    origin: url.origin,
    envelopeUrl: `${url.origin}${prefix}/api/${projectId}/envelope/`,
  });
}
