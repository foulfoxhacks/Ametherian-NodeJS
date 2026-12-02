/**
 * CISA Known Exploited Vulnerabilities (KEV) catalog adapter
 * (https://www.cisa.gov/known-exploited-vulnerabilities-catalog).
 *
 * KEV lists CVEs with evidence of active exploitation. Ametherian uses it to
 * flag lockfile findings that are being exploited in the wild, which is the
 * strongest signal for what to fix first. HTTPS-only, host-locked to
 * www.cisa.gov, bounded response, schema-checked, provenance attached.
 */
import { createHttpClient } from '@foulfoxhacks/ametherian-http';
import { createDestinationPolicy } from '@foulfoxhacks/ametherian-guard';
import { validateOptions, LimitExceededError } from '@foulfoxhacks/ametherian-core';
import { object, string, number, array, SchemaError } from '@foulfoxhacks/ametherian-schema';

export const KEV_URL = 'https://www.cisa.gov/sites/default/files/feeds/known_exploited_vulnerabilities.json';
const CVE_ID = /^CVE-\d{4}-\d{4,}$/;

const Entry = object(
  {
    cveID: string({ pattern: CVE_ID }),
    vendorProject: string({ max: 300 }),
    product: string({ max: 300 }),
    vulnerabilityName: string({ max: 1000 }),
    dateAdded: string({ max: 32 }),
    shortDescription: string({ max: 10_000 }).optional(),
    requiredAction: string({ max: 10_000 }).optional(),
    dueDate: string({ max: 32 }).optional(),
    knownRansomwareCampaignUse: string({ max: 32 }).optional(),
    cwes: array(string({ max: 32 }), { max: 50 }).optional(),
  },
  { unknownKeys: 'strip' },
);
const Catalog = object(
  {
    title: string({ max: 300 }).optional(),
    catalogVersion: string({ max: 64 }),
    dateReleased: string({ max: 64 }),
    count: number({ integer: true, min: 0 }),
    vulnerabilities: array(Entry, { max: 100_000 }),
  },
  { unknownKeys: 'strip' },
);

/**
 * @param {{ transport?: Function, now?: () => number, maxResponseBytes?: number }} [options]
 */
export function createKevClient(options) {
  const o = validateOptions(options, {
    transport: { type: 'function' },
    now: { type: 'function', default: () => Date.now() },
    maxResponseBytes: { type: 'integer', min: 1, default: 32 * 1024 * 1024 },
  }, { name: 'KEV client options' });
  const url = new URL(KEV_URL);
  const http = createHttpClient({
    baseUrl: url.origin,
    transport: o.transport,
    timeoutMs: 60_000,
    maxResponseBytes: o.maxResponseBytes,
    policy: createDestinationPolicy({ allowedProtocols: ['https:'], allowHosts: [url.hostname] }),
  });

  /**
   * Download and validate the catalog. Returns a lookup by CVE id.
   */
  async function fetchCatalog() {
    const res = await http.get(url.pathname, { retry: { retries: 2 } });
    const data = res.json({ schema: Catalog, maxDepth: 8 });
    const byCve = new Map();
    for (const v of data.vulnerabilities) {
      byCve.set(v.cveID, entryRecord(v));
    }
    return Object.freeze({
      version: data.catalogVersion,
      released: data.dateReleased,
      count: data.count,
      get: (cve) => byCve.get(cve) ?? null,
      has: (cve) => byCve.has(cve),
      size: byCve.size,
      provenance: Object.freeze({ source: url.hostname, retrievedAt: new Date(o.now()).toISOString(), url: KEV_URL, confidence: 'high' }),
    });
  }

  /**
   * Download the catalog as text and look up only the given CVEs, without
   * parsing the whole catalog (see findKevEntries). For runtimes with a
   * tight CPU budget, such as Workers.
   * @param {Iterable<string>} cves
   */
  async function lookup(cves) {
    const res = await http.get(url.pathname, { retry: { retries: 2 } });
    const result = findKevEntries(await res.text(), cves, { maxBytes: o.maxResponseBytes });
    return Object.freeze({ ...result, provenance: Object.freeze({ source: url.hostname, retrievedAt: new Date(o.now()).toISOString(), url: KEV_URL, confidence: 'high' }) });
  }

  return Object.freeze({ fetchCatalog, lookup, close: () => http.close() });
}

/**
 * Mark lockfile-audit findings whose advisory aliases include a CVE in the
 * KEV catalog, and sort exploited findings first. Pure function.
 *
 * @param {{ findings: readonly object[] }} report result of auditLockfile()
 * @param {{ get(cve: string): object | null, version: string, provenance: object }} catalog
 */
export function annotateWithKev(report, catalog) {
  const findings = report.findings.map((f) => {
    const hit = (f.aliases ?? []).map((a) => catalog.get(a)).find(Boolean) ?? null;
    return Object.freeze({ ...f, knownExploited: hit ? Object.freeze({ ...hit, catalogVersion: catalog.version, provenance: catalog.provenance }) : null });
  });
  findings.sort((a, b) => Number(Boolean(b.knownExploited)) - Number(Boolean(a.knownExploited)));
  return Object.freeze({ ...report, findings: Object.freeze(findings), knownExploited: findings.filter((f) => f.knownExploited).length });
}

function entryRecord(v) {
  return Object.freeze({
    cve: v.cveID,
    vendor: v.vendorProject,
    product: v.product,
    name: v.vulnerabilityName,
    dateAdded: v.dateAdded,
    dueDate: v.dueDate ?? null,
    requiredAction: v.requiredAction ?? null,
    ransomware: v.knownRansomwareCampaignUse === 'Known',
    cwes: Object.freeze([...(v.cwes ?? [])]),
  });
}

/** End index (exclusive) of the JSON object starting at `start`, honouring strings; -1 if not closed within `limit` chars. */
function objectEnd(text, start, limit) {
  let depth = 0;
  let inString = false;
  const stop = Math.min(text.length, start + limit);
  for (let i = start; i < stop; i++) {
    const c = text.charCodeAt(i);
    if (inString) {
      if (c === 92) i++;
      else if (c === 34) inString = false;
    } else if (c === 34) inString = true;
    else if (c === 123 || c === 91) depth++;
    else if (c === 125 || c === 93) {
      depth--;
      if (depth === 0) return i + 1;
    }
  }
  return -1;
}

/**
 * Look up CVEs in the KEV catalog's JSON text without parsing the whole
 * catalog: each wanted CVE is found by its `"cveID"` key, only its own entry
 * object is parsed and schema-checked, and the entry must name that CVE.
 * Linear in the catalog size per CVE; at most 1 000 CVEs per call.
 *
 * Throws AMETHERIAN_SCHEMA_INVALID if the text is not a KEV catalog.
 *
 * @param {string} text catalog JSON as text
 * @param {Iterable<string>} cves
 * @param {{ maxBytes?: number }} [options]
 * @returns {{ version: string, released: string, found: number, get(cve: string): object | null, has(cve: string): boolean, entries: Readonly<Record<string, object | null>> }}
 */
export function findKevEntries(text, cves, options = {}) {
  const maxBytes = options.maxBytes ?? 32 * 1024 * 1024;
  if (typeof text !== 'string') throw new TypeError('findKevEntries expects the catalog as text');
  if (text.length > maxBytes) throw new LimitExceededError(`KEV catalog exceeds ${maxBytes} bytes`, { limit: maxBytes, actual: text.length, resource: 'kev' });
  const head = text.slice(0, 4096);
  const version = /"catalogVersion"\s*:\s*"([^"\\]{1,64})"/.exec(head)?.[1];
  const released = /"dateReleased"\s*:\s*"([^"\\]{1,64})"/.exec(head)?.[1];
  if (!version || !released || !/"vulnerabilities"\s*:\s*\[/.test(text.slice(0, 64 * 1024))) {
    throw new SchemaError([{ path: [], message: 'not a CISA KEV catalog' }]);
  }
  const wanted = [...new Set(Array.from(cves ?? [], String))];
  if (wanted.length > 1000) throw new LimitExceededError('At most 1000 CVEs per KEV lookup', { limit: 1000, actual: wanted.length, resource: 'kev-cves' });
  const entries = Object.create(null);
  for (const cve of wanted) {
    string({ pattern: CVE_ID }).parse(cve);
    entries[cve] = null;
  }
  if (wanted.length) {
    // One linear pass over every "cveID" key; only wanted entries are parsed.
    const key = /"cveID"\s*:\s*"(CVE-\d{4}-\d{4,7})"/g;
    let match;
    while ((match = key.exec(text))) {
      const cve = match[1];
      if (!(cve in entries) || entries[cve]) continue;
      let start = text.lastIndexOf('{', match.index);
      for (let tries = 0; start >= 0 && tries < 8 && !entries[cve]; tries++) {
        const end = objectEnd(text, start, 64 * 1024);
        if (end > match.index) {
          try {
            const entry = Entry.parse(JSON.parse(text.slice(start, end)));
            if (entry.cveID === cve) entries[cve] = entryRecord(entry);
          } catch {
            /* not the enclosing entry; try an earlier brace */
          }
        }
        start = start > 0 ? text.lastIndexOf('{', start - 1) : -1;
      }
    }
  }
  const frozen = Object.freeze(entries);
  return Object.freeze({
    version,
    released,
    found: Object.values(frozen).filter(Boolean).length,
    entries: frozen,
    get: (cve) => frozen[cve] ?? null,
    has: (cve) => Boolean(frozen[cve]),
  });
}
