/**
 * Merge OSV findings with NVD CVSS data and CISA KEV entries into one
 * prioritized list. Pure functions: no I/O, so the same ranking runs in the
 * ametherian-audit command, a CI job or a Worker that caches each source.
 */

export const SEVERITY_ORDER = Object.freeze(['CRITICAL', 'HIGH', 'MODERATE', 'LOW', 'NONE', 'UNKNOWN']);
const RANK = Object.freeze({ CRITICAL: 4, HIGH: 3, MODERATE: 2, MEDIUM: 2, LOW: 1, NONE: 0, UNKNOWN: 0 });
const CVE_ID = /^CVE-\d{4}-\d{4,}$/;

/**
 * Normalize a severity label from OSV, GitHub or NVD to this package's
 * vocabulary (MEDIUM becomes MODERATE); anything unknown is UNKNOWN.
 * @param {unknown} value
 */
export function normalizeSeverity(value) {
  const upper = String(value ?? '').toUpperCase();
  if (upper === 'MEDIUM') return 'MODERATE';
  return SEVERITY_ORDER.includes(upper) ? upper : 'UNKNOWN';
}

/** The higher of two severities. */
export function maxSeverity(a, b) {
  const x = normalizeSeverity(a);
  const y = normalizeSeverity(b);
  return RANK[y] > RANK[x] ? y : x;
}

/** The CVE id among an advisory's id and aliases, or null. */
export function cveOf(finding) {
  return [finding?.advisoryId, finding?.id, ...(Array.isArray(finding?.aliases) ? finding.aliases : [])].find((id) => typeof id === 'string' && CVE_ID.test(id)) ?? null;
}

function lookup(source, cve) {
  if (!source || !cve) return null;
  if (typeof source.get === 'function') return source.get(cve) ?? null;
  return Object.hasOwn(source, cve) ? source[cve] ?? null : null;
}

/**
 * @param {readonly object[]} findings OSV findings (auditLockfile() findings or similar: advisoryId/id, aliases, severity, package, dev)
 * @param {{ nvd?: Map<string, object> | Record<string, object> | { get(cve: string): object | null },
 *           kev?: Map<string, object> | Record<string, object> | { get(cve: string): object | null } }} [sources]
 *        nvd: summarizeNvd()/getCve() records by CVE; kev: fetchCatalog(), findKevEntries() or entries by CVE
 * @returns {readonly object[]} findings with `cve`, `nvd`, `knownExploited` and the effective `severity`,
 *          known-exploited first, then by severity, production before development, then package name
 */
export function mergeIntelligence(findings, sources = {}) {
  const merged = findings.map((finding) => {
    const cve = cveOf(finding);
    const nvd = lookup(sources.nvd, cve);
    const fromCisa = lookup(sources.kev, cve);
    const knownExploited = fromCisa ?? nvd?.knownExploited ?? null;
    const advisorySeverity = normalizeSeverity(finding.severity);
    const severity = maxSeverity(advisorySeverity, nvd?.cvss?.severity);
    return Object.freeze({ ...finding, cve, advisorySeverity, severity, nvd: nvd ?? finding.nvd ?? null, knownExploited: knownExploited ?? finding.knownExploited ?? null });
  });
  const name = (f) => String(f.package ?? f.name ?? '');
  merged.sort(
    (a, b) =>
      Number(Boolean(b.knownExploited)) - Number(Boolean(a.knownExploited)) ||
      RANK[b.severity] - RANK[a.severity] ||
      Number(Boolean(a.dev)) - Number(Boolean(b.dev)) ||
      name(a).localeCompare(name(b)),
  );
  return Object.freeze(merged);
}

/**
 * Counts for a dashboard: total, known exploited, and per severity.
 * @param {readonly object[]} merged result of mergeIntelligence()
 */
export function summarizeFindings(merged) {
  const bySeverity = Object.fromEntries(SEVERITY_ORDER.map((s) => [s.toLowerCase(), 0]));
  for (const f of merged) bySeverity[normalizeSeverity(f.severity).toLowerCase()]++;
  return Object.freeze({ total: merged.length, knownExploited: merged.filter((f) => f.knownExploited).length, bySeverity: Object.freeze(bySeverity) });
}
