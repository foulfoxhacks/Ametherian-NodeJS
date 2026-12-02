/**
 * NIST National Vulnerability Database (NVD) CVE API 2.0 adapter
 * (https://nvd.nist.gov/developers/vulnerabilities).
 *
 * HTTPS-only, locked to services.nvd.nist.gov, bounded responses, and
 * spaced requests to respect NVD's public rate limits (about 5 requests per
 * 30 s without an API key, 50 with one). The API key, if any, is sent only
 * in the `apiKey` header and never logged or included in results.
 */
import { createHttpClient } from '@foulfoxhacks/ametherian-http';
import { createDestinationPolicy } from '@foulfoxhacks/ametherian-guard';
import { validateOptions, redactUrl } from '@foulfoxhacks/ametherian-core';
import { sleep } from '@foulfoxhacks/ametherian-resilience';
import { object, string, number, array } from '@foulfoxhacks/ametherian-schema';

export const NVD_API = 'https://services.nvd.nist.gov';
const CVE_ID = /^CVE-\d{4}-\d{4,}$/;

const Cvss = object(
  {
    source: string({ max: 200 }).optional(),
    type: string({ max: 32 }).optional(),
    cvssData: object({ baseScore: number({ min: 0, max: 10 }), baseSeverity: string({ max: 16 }).optional(), vectorString: string({ max: 400 }), version: string({ max: 8 }) }, { unknownKeys: 'strip' }),
  },
  { unknownKeys: 'strip' },
);
const NvdResponse = object(
  {
    totalResults: number({ integer: true, min: 0 }),
    vulnerabilities: array(
      object(
        {
          cve: object(
            {
              id: string({ pattern: CVE_ID }),
              published: string({ max: 64 }),
              lastModified: string({ max: 64 }),
              vulnStatus: string({ max: 64 }).optional(),
              descriptions: array(object({ lang: string({ max: 8 }), value: string({ max: 20_000 }) }, { unknownKeys: 'strip' }), { max: 20 }).optional(),
              metrics: object(
                {
                  cvssMetricV40: array(Cvss, { max: 10 }).optional(),
                  cvssMetricV31: array(Cvss, { max: 10 }).optional(),
                  cvssMetricV30: array(Cvss, { max: 10 }).optional(),
                },
                { unknownKeys: 'strip' },
              ).optional(),
              cisaExploitAdd: string({ max: 32 }).optional(),
              cisaActionDue: string({ max: 32 }).optional(),
              cisaRequiredAction: string({ max: 2000 }).optional(),
              cisaVulnerabilityName: string({ max: 1000 }).optional(),
              weaknesses: array(object({ description: array(object({ value: string({ max: 64 }) }, { unknownKeys: 'strip' }), { max: 20 }) }, { unknownKeys: 'strip' }), { max: 20 }).optional(),
            },
            { unknownKeys: 'strip' },
          ),
        },
        { unknownKeys: 'strip' },
      ),
      { max: 2000 },
    ),
  },
  { unknownKeys: 'strip' },
);

/**
 * @param {{ apiKey?: string, transport?: Function, client?: object, now?: () => number,
 *           minIntervalMs?: number, sleep?: (ms: number) => Promise<void> }} [options]
 */
export function createNvdClient(options) {
  const o = validateOptions(options, {
    apiKey: { type: 'string', min: 1, max: 200 },
    transport: { type: 'function' },
    client: { type: 'object' },
    now: { type: 'function', default: () => Date.now() },
    minIntervalMs: { type: 'integer', min: 0 },
    sleep: { type: 'function', default: sleep },
  }, { name: 'NVD client options' });
  const minInterval = o.minIntervalMs ?? (o.apiKey ? 700 : 6500);
  const http =
    o.client ??
    createHttpClient({
      baseUrl: NVD_API,
      transport: o.transport,
      timeoutMs: 30_000,
      maxResponseBytes: 16 * 1024 * 1024,
      headers: o.apiKey ? { apikey: o.apiKey } : {},
      stripHeadersOnRedirect: ['apikey'],
      policy: createDestinationPolicy({ allowedProtocols: ['https:'], allowHosts: ['services.nvd.nist.gov'] }),
    });
  let last = -Infinity;

  async function spaced() {
    const wait = last + minInterval - o.now();
    if (wait > 0) await o.sleep(wait);
    last = o.now();
  }

  /**
   * CVE record with CVSS and CWE data, or null if NVD does not know the ID.
   * @param {string} id
   */
  async function getCve(id) {
    const cveId = string({ pattern: CVE_ID }).parse(id);
    await spaced();
    const path = `/rest/json/cves/2.0?cveId=${encodeURIComponent(cveId)}`;
    // 403/429/503 from NVD are retryable (rate limiting); the client honours Retry-After.
    const res = await http.get(path, { retry: { retries: 3, minDelayMs: 6000, maxDelayMs: 30_000 } });
    const data = res.json({ schema: NvdResponse, maxDepth: 32 });
    return summarizeNvd(data, { retrievedAt: new Date(o.now()).toISOString(), url: redactUrl(`${NVD_API}${path}`) });
  }

  return Object.freeze({ getCve, close: () => http.close?.() });
}

const SEVERITY_FROM_NVD = { CRITICAL: 'CRITICAL', HIGH: 'HIGH', MEDIUM: 'MODERATE', MODERATE: 'MODERATE', LOW: 'LOW', NONE: 'NONE' };

/**
 * Severity for a CVSS base score (CVSS v3/v4 qualitative rating scale),
 * in this package's vocabulary: CRITICAL, HIGH, MODERATE, LOW or NONE.
 * @param {number} score
 */
export function severityFromScore(score) {
  if (typeof score !== 'number' || !Number.isFinite(score) || score < 0 || score > 10) return 'UNKNOWN';
  if (score >= 9) return 'CRITICAL';
  if (score >= 7) return 'HIGH';
  if (score >= 4) return 'MODERATE';
  if (score > 0) return 'LOW';
  return 'NONE';
}

function pickMetric(list) {
  if (!list?.length) return null;
  return list.find((m) => m.type === 'Primary') ?? list[0];
}

function metricRecord(metric) {
  if (!metric) return null;
  const d = metric.cvssData;
  const severity = SEVERITY_FROM_NVD[String(d.baseSeverity ?? '').toUpperCase()] ?? severityFromScore(d.baseScore);
  return Object.freeze({ version: d.version, score: d.baseScore, severity, vector: d.vectorString, source: metric.source ?? null, type: metric.type ?? null });
}

/**
 * Summarize an NVD CVE API 2.0 response (the JSON for one `cveId` query)
 * without any I/O, for callers that fetch NVD themselves (for example a
 * Worker with its own cache). Validates the response; returns null when NVD
 * does not know the CVE.
 *
 * `cvss` is the preferred metric: CVSS 4.0, then 3.1, then 3.0, taking NVD's
 * Primary entry where there is one. `knownExploited` is NVD's copy of the
 * CISA KEV fields.
 *
 * @param {unknown} json parsed response body
 * @param {{ retrievedAt?: string, url?: string }} [provenance]
 */
export function summarizeNvd(json, provenance = {}) {
  const data = NvdResponse.parse(json);
  const v = data.vulnerabilities[0]?.cve;
  if (!v) return null;
  const v40 = metricRecord(pickMetric(v.metrics?.cvssMetricV40));
  const v31 = metricRecord(pickMetric(v.metrics?.cvssMetricV31));
  const v30 = metricRecord(pickMetric(v.metrics?.cvssMetricV30));
  return Object.freeze({
    id: v.id,
    published: v.published,
    lastModified: v.lastModified,
    status: v.vulnStatus ?? null,
    description: v.descriptions?.find((d) => d.lang === 'en')?.value ?? '',
    cvss: v40 ?? v31 ?? v30,
    cvss3: v31 ?? v30,
    cvss4: v40,
    knownExploited: v.cisaExploitAdd
      ? Object.freeze({ dateAdded: v.cisaExploitAdd, dueDate: v.cisaActionDue ?? null, requiredAction: v.cisaRequiredAction ?? null, name: v.cisaVulnerabilityName ?? null, source: 'nvd.nist.gov' })
      : null,
    cwes: Object.freeze([...new Set((v.weaknesses ?? []).flatMap((w) => w.description.map((d) => d.value)))]),
    provenance: Object.freeze({ source: 'nvd.nist.gov', retrievedAt: provenance.retrievedAt ?? null, url: provenance.url ?? null, confidence: 'high' }),
  });
}

/**
 * Compare current advisory summaries against a baseline (see
 * docs/vulnerability-baseline.json). Returns new, withdrawn-since-baseline
 * and updated advisories. Pure function: no I/O.
 *
 * @param {{ advisories: Array<{ ghsa: string, modified?: string }> }} baseline
 * @param {Array<{ ghsa: string, modified?: string, withdrawn?: boolean }>} current
 */
export function compareWithBaseline(baseline, current) {
  const known = new Map(baseline.advisories.map((a) => [a.ghsa, a]));
  const live = new Map(current.filter((c) => !c.withdrawn).map((c) => [c.ghsa, c]));
  const added = [...live.values()].filter((c) => !known.has(c.ghsa));
  const removed = [...known.values()].filter((k) => !live.has(k.ghsa));
  const updated = [...live.values()].filter((c) => known.has(c.ghsa) && c.modified && known.get(c.ghsa).modified && c.modified > known.get(c.ghsa).modified);
  return Object.freeze({ added, removed, updated, ok: added.length === 0 });
}
