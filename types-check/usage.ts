// Compile-only usage of every package's public types. Run: npm run typecheck
import {
  AmetherianError, ErrorCodes, TimeoutError, LimitExceededError, isAmetherianError,
  createDeadline, abortable, collectBytes, createByteLimitStream, redactHeaders, redactUrl,
  getRuntimeCapabilities, requireCapability, validateOptions, createResourceScope, createEventHub,
  detectPrototypePollution, assertNoPrototypePollution, checkNodeVersion, NODE_SECURITY_MINIMUMS,
  type ErrorCode,
} from '@foulfoxhacks/ametherian-core';
import { createDestinationPolicy, classifyAddress, type AddressCategory, DestinationBlockedError } from '@foulfoxhacks/ametherian-guard';
import { object, string, number, literal, array, record, union, parseJson, type Infer } from '@foulfoxhacks/ametherian-schema';
import { createCache } from '@foulfoxhacks/ametherian-cache';
import { retry, createConcurrencyLimit, createRateLimiter, createCircuitBreaker } from '@foulfoxhacks/ametherian-resilience';
import { createLogger, createMetrics, attachEventHub, publishToDiagnosticsChannel } from '@foulfoxhacks/ametherian-observability';
import { createHttpClient, createFetch, createFetchTransport, HttpStatusError, type HttpResponse } from '@foulfoxhacks/ametherian-http';
import { createMockTransport, createFakeClock, fuzzStrings } from '@foulfoxhacks/ametherian-testing';
import { summarizeNvd, findKevEntries, mergeIntelligence, summarizeFindings, createNvdClient, type NvdRecord } from '@foulfoxhacks/ametherian-security';
import { normalizeOsv, auditLockfile, compareSemver, createOsvClient, createNodeReleaseClient, compareNodeMinimums } from '@foulfoxhacks/ametherian-security';
import matterParse, { parseYaml } from '@foulfoxhacks/ametherian-frontmatter';
import { createReporter, parseDsn, type Reporter } from '@foulfoxhacks/ametherian-report';
import { withReporter, captureException as reportException } from '@foulfoxhacks/ametherian-report/worker';
import { init as initBrowserReporter } from '@foulfoxhacks/ametherian-report/browser';
import { createSealer, SealError, type Sealer } from '@foulfoxhacks/ametherian-seal';
import { findLiveChat, fetchChat, liveChat, parseTarget, type ChatMessage } from '@foulfoxhacks/ametherian-youtube-chat';
import * as ametherian from '@foulfoxhacks/ametherian';
import { createWebhookVerifier, createMemoryReplayStore, signWebhook, WebhookError } from '@foulfoxhacks/ametherian-webhook';
import { createAppJwt, createGitHubApp, privateKeyToPkcs8, GitHubAppError } from '@foulfoxhacks/ametherian-github-app';
import { parseRobots, isAllowed, policyFor, robotsFromResponse, robotsUrl, type Robots } from '@foulfoxhacks/ametherian-robots';

export async function usage(): Promise<void> {
  const code: ErrorCode = ErrorCodes.TIMEOUT;
  const err: AmetherianError = new TimeoutError('t');
  const limit = new LimitExceededError('x', { limit: 1, actual: 2 });
  if (isAmetherianError(err)) err.code satisfies string;

  const deadline = createDeadline(1000);
  await abortable(Promise.resolve(1), deadline.signal);
  const bytes: Uint8Array = await collectBytes([new Uint8Array(1)], { maxBytes: 10 });
  createByteLimitStream(10);
  const safe: Record<string, string | string[] | undefined> = redactHeaders({ authorization: 'x' });
  const u: string = redactUrl('https://example.com');
  const caps = getRuntimeCapabilities();
  if (caps.fetch) requireCapability('fetch', 'webStreams');
  const opts = validateOptions({ a: 1 }, { a: { type: 'integer', min: 0 } });
  opts.a;
  await using scope = createResourceScope();
  scope.defer(() => undefined);
  const hub = createEventHub();
  const off: () => void = hub.on('x', (p) => p);
  off();

  const policy = createDestinationPolicy({ allowCategories: ['loopback'], allowPorts: [443] });
  const url: URL = policy.checkUrl('https://example.com');
  const cat: AddressCategory | null = classifyAddress('127.0.0.1');
  const blocked: DestinationBlockedError | undefined = undefined;

  const User = object({ name: string(), age: number().optional(), role: literal('a', 'b'), tags: array(string()) });
  type User = Infer<typeof User>;
  const user: User = User.parse({});
  const name: string = user.name;
  const role: 'a' | 'b' = user.role;
  const r = User.safeParse({});
  if (r.ok) r.value.tags satisfies string[];
  else r.issues[0]?.path;
  record(number(), { maxKeys: 5 }).parse({});
  union(string(), number()).parse(1) satisfies string | number;
  parseJson<User>('{}', { schema: User });

  const cache = createCache<string>({ maxEntries: 10, ttlMs: 100 });
  const v: string | undefined = cache.get('k');
  await cache.scope('t').getOrLoad('k', async () => 'v');

  await retry(async ({ attempt }) => attempt, { retries: 2 });
  await createConcurrencyLimit({ maxConcurrent: 1 }).run(() => 1);
  createRateLimiter({ capacity: 1, refillPerSecond: 1 }).tryRemove();
  const cb = createCircuitBreaker();
  cb.state satisfies 'closed' | 'open' | 'half-open';

  const logger = createLogger({ level: 'debug' });
  logger.child({ a: 1 }).info('m', { b: 2 });
  const metrics = createMetrics({ maxSeries: 10 });
  metrics.counter('c_total').inc({ a: 'b' });
  attachEventHub(hub, { logger, metrics })();
  publishToDiagnosticsChannel(hub)();

  const transport = createMockTransport({ 'GET /': { json: {} } });
  const client = createHttpClient({ policy, transport, hooks: hub, retry: false });
  const res: HttpResponse = await client.get('https://example.com/', { timeoutMs: 1000 });
  const data: User = res.json({ schema: User });
  res.headers.get('x');
  try {
    await client.post('https://example.com/', { json: { a: 1 } });
  } catch (e) {
    if (e instanceof HttpStatusError) e.response.status satisfies number;
  }
  const streamed = await client.get('https://example.com/', { stream: true });
  for await (const chunk of streamed.body) chunk satisfies Uint8Array;
  (await streamed.text()) satisfies string;
  createHttpClient({ proxy: 'http://proxy:8080', ca: 'pem', stripHeadersOnRedirect: ['x-api-key'] }).close();
  createHttpClient({ http2: true }).close();
  const fetch = createFetch({ policy });
  const fr: Response = await fetch('https://example.com/', { method: 'POST', body: 'x', redirect: 'manual' });
  (await fr.json()) satisfies unknown;
  fetch.close();
  const leaks: string[] = detectPrototypePollution();
  assertNoPrototypePollution();
  checkNodeVersion().ok satisfies boolean;
  NODE_SECURITY_MINIMUMS['22'] satisfies string | undefined;
  const nodeStatus = await createNodeReleaseClient().status([22]);
  compareNodeMinimums(NODE_SECURITY_MINIMUMS, nodeStatus).ok satisfies boolean;
  void leaks;
  const fm = matterParse<{ title: string }>('---\ntitle: x\n---\n', { dates: 'date' });
  fm.data.title satisfies string;
  parseYaml('a: 1');
  createFakeClock().advance(1);
  fuzzStrings({ seed: 1 }) satisfies string[];

  const adv = normalizeOsv({}, { source: 's', retrievedAt: '2026-01-01T00:00:00Z' });
  auditLockfile('{}', [adv]).findings[0]?.requiresHumanReview satisfies true | undefined;
  compareSemver('1.0.0', '2.0.0') satisfies -1 | 0 | 1;
  const osv = createOsvClient({ transport });
  (await osv.queryPackage({ ecosystem: 'npm', name: 'x', version: '1.0.0' }))[0]?.provenance.source satisfies string | undefined;

  ametherian.http.createHttpClient satisfies typeof createHttpClient;
  void [code, limit, bytes, safe, u, url, cat, blocked, name, role, v, data];
  const chat = await findLiveChat('@handle', { view: 'all', timeoutMs: 5000 });
  const next = await fetchChat({ continuation: chat.continuation, clientVersion: chat.clientVersion });
  const first: ChatMessage | undefined = next.messages[0];
  first?.author.badges.moderator satisfies boolean | undefined;
  parseTarget('UCxxxxxxxxxxxxxxxxxxxxxx')?.kind satisfies 'video' | 'channel' | 'handle' | undefined;
  for await (const batch of liveChat('videoId1234', { signal: AbortSignal.timeout(1) })) batch.deleted satisfies string[];
}

// Edge transport with an injected fetch (e.g. a Workers service binding).
const edgeClient = createHttpClient({ transport: createFetchTransport({ fetch: globalThis.fetch }) });
void edgeClient;

// Lockfile audit CLI, run programmatically with injected I/O.
{
  const { runAudit, sanitizeForTerminal, EXIT_FINDINGS } = await import('@foulfoxhacks/ametherian-security/cli');
  const status = await runAudit(['package-lock.json', '--fail-on', 'critical', '--json'], {
    readFile: async () => '{}',
    stdout: (text: string) => void text,
    stderr: (text: string) => void text,
  });
  status satisfies 0 | 1 | 2;
  void (status === EXIT_FINDINGS);
  sanitizeForTerminal('\u001b[31m') satisfies string;
}

// Streamed request bodies (single-use; chunked unless contentLength is set).
{
  const { createHttpClient: streamingClient, STREAM_BODY_REDIRECT } = await import('@foulfoxhacks/ametherian-http');
  const c = streamingClient();
  async function* chunks() { yield 'a'; yield new Uint8Array([98]); }
  await c.put('https://example.com/upload', { body: chunks() });
  await c.post('https://example.com/upload', { body: new ReadableStream<Uint8Array>(), contentLength: 1024 });
  STREAM_BODY_REDIRECT satisfies 'AMETHERIAN_STREAM_BODY_REDIRECT';

  const reporter: Reporter = createReporter({ dsn: 'https://0123456789abcdef0123456789abcdef@o1.ingest.sentry.io/1', release: 'r', tracesSampleRate: 0.1 });
  const eventId: string | null = await reporter.captureException(new Error('x'), { tags: { a: 'b' }, handled: false });
  parseDsn('https://0123456789abcdef0123456789abcdef@o1.ingest.sentry.io/1').envelopeUrl satisfies string;
  const worker = withReporter((env: { SENTRY_DSN?: string }) => ({ dsn: env.SENTRY_DSN }), { async fetch(_req: Request) { return new Response('ok'); } });
  await worker.fetch(new Request('https://example.com/'));
  await reportException(new Error('y'));
  initBrowserReporter({ dsn: undefined, globalHandlers: true, pageload: true }).dispose();
  void eventId;

  const sealer: Sealer = createSealer({ keys: { k1: 'aa'.repeat(32) }, current: 'k1', context: 'grant' });
  const sealed: string = await sealer.seal({ a: 1 });
  const opened = await sealer.unseal<{ a: number }>(sealed);
  if (opened) opened.a satisfies number;
  new SealError().code satisfies string;
  const nvdRecord: NvdRecord | null = summarizeNvd({});
  const kevHits = findKevEntries('{}', ['CVE-2099-0001']);
  const ranked = mergeIntelligence([{ severity: 'HIGH', aliases: ['CVE-2099-0001'], dev: false }], { nvd: new Map<string, NvdRecord>(), kev: kevHits });
  summarizeFindings(ranked).bySeverity.critical satisfies number;
  await createNvdClient().getCve('CVE-2099-0001');
  void nvdRecord;
  const hooks = createWebhookVerifier({ scheme: 'twitch', secrets: ['s'.repeat(16)], replay: createMemoryReplayStore() });
  const signed = await signWebhook('twitch', 's'.repeat(16), { body: '{}', id: 'm1', timestamp: Date.now() });
  const hook = await hooks.verify({ headers: signed, body: '{}' });
  hook.id satisfies string | null;
  void (await hook.json());
  void WebhookError;
  const app = createGitHubApp({ appId: 1, privateKey: '-----BEGIN RSA PRIVATE KEY-----' });
  const tok = await app.installationToken({ owner: 'o', repo: 'r', permissions: { contents: 'read' } });
  tok.token satisfies string;
  void createAppJwt; void privateKeyToPkcs8; void GitHubAppError;
  const robotsFile: Robots = parseRobots('User-agent: *\nDisallow: /admin/\n');
  isAllowed(robotsFile, 'Googlebot', '/admin/x') satisfies boolean;
  policyFor(robotsFile, 'GPTBot').contentSignal satisfies Readonly<Record<string, string>> | null;
  robotsFromResponse({ status: 503 }).groups.length satisfies number;
  robotsUrl('https://example.com/a') satisfies string;
}
