import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fuzzStrings } from '@foulfoxhacks/ametherian-testing';
import {
  summarizeNvd, severityFromScore, findKevEntries, createKevClient, mergeIntelligence, summarizeFindings,
  normalizeSeverity, maxSeverity, cveOf,
} from '../src/index.js';
import { createMockTransport } from '@foulfoxhacks/ametherian-testing';

// Synthetic NVD CVE API 2.0 record with CVSS 4.0, 3.1 (Primary and Secondary) and KEV fields; not a real CVE.
const nvd = (cve = {}) => ({
  totalResults: 1,
  vulnerabilities: [{
    cve: {
      id: 'CVE-2099-1000',
      published: '2099-01-01T00:00:00.000',
      lastModified: '2099-01-02T00:00:00.000',
      descriptions: [{ lang: 'en', value: 'Synthetic' }],
      metrics: {
        cvssMetricV40: [{ source: 'nvd@nist.gov', type: 'Primary', cvssData: { version: '4.0', baseScore: 9.3, baseSeverity: 'CRITICAL', vectorString: 'CVSS:4.0/AV:N/AC:L/AT:N/PR:N/UI:N/VC:H/VI:H/VA:H/SC:N/SI:N/SA:N' } }],
        cvssMetricV31: [
          { source: 'cna@example.com', type: 'Secondary', cvssData: { version: '3.1', baseScore: 5.3, baseSeverity: 'MEDIUM', vectorString: 'CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:L/I:N/A:N' } },
          { source: 'nvd@nist.gov', type: 'Primary', cvssData: { version: '3.1', baseScore: 9.8, baseSeverity: 'CRITICAL', vectorString: 'CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H' } },
        ],
      },
      cisaExploitAdd: '2099-01-05',
      cisaActionDue: '2099-01-26',
      cisaRequiredAction: 'Apply mitigations per vendor instructions.',
      cisaVulnerabilityName: 'Example RCE',
      ...cve,
    },
  }],
});

test('summarizeNvd prefers CVSS 4.0, takes NVD\'s Primary entry, and keeps NVD\'s KEV fields', () => {
  const r = summarizeNvd(nvd(), { retrievedAt: '2099-01-03T00:00:00Z' });
  assert.equal(r.cvss.version, '4.0');
  assert.equal(r.cvss.score, 9.3);
  assert.equal(r.cvss.severity, 'CRITICAL');
  assert.equal(r.cvss3.score, 9.8);
  assert.equal(r.cvss3.type, 'Primary');
  assert.deepEqual({ ...r.knownExploited }, { dateAdded: '2099-01-05', dueDate: '2099-01-26', requiredAction: 'Apply mitigations per vendor instructions.', name: 'Example RCE', source: 'nvd.nist.gov' });
  assert.equal(r.provenance.retrievedAt, '2099-01-03T00:00:00Z');
});

test('summarizeNvd: 3.x fallback, MEDIUM becomes MODERATE, unknown CVE is null, bad input is refused', () => {
  const r = summarizeNvd(nvd({ metrics: { cvssMetricV31: [{ cvssData: { version: '3.1', baseScore: 5.3, baseSeverity: 'MEDIUM', vectorString: 'v' } }] }, cisaExploitAdd: undefined }));
  assert.equal(r.cvss.version, '3.1');
  assert.equal(r.cvss.severity, 'MODERATE');
  assert.equal(r.cvss4, null);
  assert.equal(r.knownExploited, null);
  const noSeverity = summarizeNvd(nvd({ metrics: { cvssMetricV30: [{ cvssData: { version: '3.0', baseScore: 7.2, vectorString: 'v' } }] } }));
  assert.equal(noSeverity.cvss.severity, 'HIGH');
  assert.equal(summarizeNvd({ totalResults: 0, vulnerabilities: [] }), null);
  for (const bad of [null, 'x', { vulnerabilities: [] }, nvd({ id: 'CVE-1' }), nvd({ metrics: { cvssMetricV40: [{ cvssData: { version: '4.0', baseScore: 11, vectorString: 'v' } }] } })]) {
    assert.throws(() => summarizeNvd(bad), { code: 'AMETHERIAN_SCHEMA_INVALID' });
  }
});

test('severityFromScore follows the CVSS rating scale', () => {
  assert.deepEqual([0, 0.1, 3.9, 4, 6.9, 7, 8.9, 9, 10].map(severityFromScore), ['NONE', 'LOW', 'LOW', 'MODERATE', 'MODERATE', 'HIGH', 'HIGH', 'CRITICAL', 'CRITICAL']);
  assert.deepEqual([-1, 11, NaN, '9'].map(severityFromScore), ['UNKNOWN', 'UNKNOWN', 'UNKNOWN', 'UNKNOWN']);
});

// Catalog text in CISA's published layout (pretty-printed, cveID first); synthetic entries.
const entry = (n, extra = {}) => ({ cveID: `CVE-2099-${String(n).padStart(4, '0')}`, vendorProject: 'V', product: `p${n}`, vulnerabilityName: `Bug ${n}`, dateAdded: '2099-01-01', shortDescription: 'Contains "cveID": "CVE-2099-0002" and { braces }', requiredAction: 'Patch.', dueDate: '2099-02-01', knownRansomwareCampaignUse: n % 2 ? 'Known' : 'Unknown', notes: '', cwes: ['CWE-79'], ...extra });
const catalogText = (entries) => JSON.stringify({ title: 'CISA Catalog of Known Exploited Vulnerabilities', catalogVersion: '2099.02.01', dateReleased: '2099-02-01T12:00:00.000Z', count: entries.length, vulnerabilities: entries }, null, 4);

test('findKevEntries finds only the wanted CVEs without being fooled by text inside other entries', () => {
  const text = catalogText([entry(1), entry(3), entry(2)]);
  const r = findKevEntries(text, ['CVE-2099-0002', 'CVE-2099-0003', 'CVE-2099-9999', 'CVE-2099-0002']);
  assert.equal(r.version, '2099.02.01');
  assert.equal(r.found, 2);
  assert.equal(r.get('CVE-2099-0002').product, 'p2');
  assert.equal(r.get('CVE-2099-0002').requiredAction, 'Patch.');
  assert.equal(r.get('CVE-2099-0003').ransomware, true);
  assert.equal(r.get('CVE-2099-9999'), null);
  assert.equal(r.has('CVE-2099-0001'), false, 'not asked for');
  assert.equal(findKevEntries(JSON.stringify(JSON.parse(text)), ['CVE-2099-0002']).found, 1, 'compact JSON too');
  assert.equal(findKevEntries(text, []).found, 0);
});

test('findKevEntries refuses non-catalogs, bad CVE ids and oversized input', () => {
  assert.throws(() => findKevEntries('{"vulnerabilities":[]}', []), { code: 'AMETHERIAN_SCHEMA_INVALID' });
  assert.throws(() => findKevEntries('<html>blocked</html>', []), { code: 'AMETHERIAN_SCHEMA_INVALID' });
  const text = catalogText([entry(1)]);
  assert.throws(() => findKevEntries(text, ['CVE-2099-1".*']), { code: 'AMETHERIAN_SCHEMA_INVALID' });
  assert.throws(() => findKevEntries(text, ['x']), { code: 'AMETHERIAN_SCHEMA_INVALID' });
  assert.throws(() => findKevEntries(text, Array.from({ length: 1001 }, (_, i) => `CVE-2099-${10000 + i}`)), { code: 'AMETHERIAN_LIMIT_EXCEEDED' });
  assert.throws(() => findKevEntries(text, [], { maxBytes: 100 }), { code: 'AMETHERIAN_LIMIT_EXCEEDED' });
  assert.throws(() => findKevEntries(42, []), TypeError);
});

test('findKevEntries ignores a forged entry that does not validate and a key whose object never closes', () => {
  const text = catalogText([entry(1)]).replace('"vulnerabilities": [', '"vulnerabilities": [\n        { "cveID": "CVE-2099-0007", "vendorProject": 5 },\n        { "cveID": "CVE-2099-0008", "x": "');
  const r = findKevEntries(text, ['CVE-2099-0007', 'CVE-2099-0008', 'CVE-2099-0001']);
  assert.equal(r.get('CVE-2099-0007'), null);
  assert.equal(r.get('CVE-2099-0008'), null);
});

test('findKevEntries is linear: a large catalog and many CVEs stay fast', () => {
  const entries = Array.from({ length: 1500 }, (_, i) => entry(i + 1));
  const text = catalogText(entries);
  const wanted = Array.from({ length: 1000 }, (_, i) => `CVE-2099-${String(i * 3 + 1).padStart(4, '0')}`);
  const t0 = performance.now();
  const r = findKevEntries(text, wanted);
  const ms = performance.now() - t0;
  assert.equal(r.found, 500);
  assert.ok(ms < 1500, `${ms.toFixed(0)} ms`);
});

test('createKevClient().lookup reads the feed as text with provenance', async () => {
  const transport = createMockTransport({ 'GET https://www.cisa.gov/sites/default/files/feeds/known_exploited_vulnerabilities.json': { body: catalogText([entry(1), entry(2)]) } });
  const r = await createKevClient({ transport, now: () => Date.parse('2099-02-02T00:00:00Z') }).lookup(['CVE-2099-0002']);
  assert.equal(r.get('CVE-2099-0002').name, 'Bug 2');
  assert.equal(r.provenance.retrievedAt, '2099-02-02T00:00:00.000Z');
});

test('mergeIntelligence ranks known-exploited first, then the higher of OSV and NVD severity, then production', () => {
  const findings = [
    { advisoryId: 'GHSA-aaaa', aliases: ['CVE-2099-0001'], severity: 'LOW', package: 'a', dev: false },
    { advisoryId: 'GHSA-bbbb', aliases: ['CVE-2099-0002'], severity: 'MODERATE', package: 'b', dev: true },
    { advisoryId: 'GHSA-cccc', aliases: [], severity: 'HIGH', package: 'c', dev: true },
    { advisoryId: 'GHSA-dddd', aliases: [], severity: 'HIGH', package: 'd', dev: false },
    { advisoryId: 'CVE-2099-0003', aliases: [], severity: 'unknown', package: 'e', dev: false },
  ];
  const nvdRecords = new Map([['CVE-2099-0001', summarizeNvd(nvd({ id: 'CVE-2099-0001', cisaExploitAdd: undefined }))], ['CVE-2099-0003', summarizeNvd(nvd({ id: 'CVE-2099-0003' }))]]);
  const kev = findKevEntries(catalogText([entry(2)]), ['CVE-2099-0002']);
  const merged = mergeIntelligence(findings, { nvd: nvdRecords, kev });
  assert.deepEqual(merged.map((f) => [f.package, f.severity, Boolean(f.knownExploited)]), [
    ['e', 'CRITICAL', true], // KEV via NVD's copy
    ['b', 'MODERATE', true], // KEV via CISA
    ['a', 'CRITICAL', false], // NVD raises LOW to CRITICAL
    ['d', 'HIGH', false],
    ['c', 'HIGH', false], // dev after production
  ]);
  assert.equal(merged[2].advisorySeverity, 'LOW');
  assert.equal(merged[1].knownExploited.product, 'p2');
  assert.deepEqual({ ...summarizeFindings(merged), bySeverity: { ...summarizeFindings(merged).bySeverity } }, {
    total: 5, knownExploited: 2, bySeverity: { critical: 2, high: 2, moderate: 1, low: 0, none: 0, unknown: 0 },
  });
  assert.deepEqual(mergeIntelligence([]), []);
  const plain = mergeIntelligence(findings, { nvd: { 'CVE-2099-0001': nvdRecords.get('CVE-2099-0001') } });
  assert.equal(plain.find((f) => f.package === 'a').severity, 'CRITICAL');
  assert.equal(mergeIntelligence(findings, { nvd: { __proto__: null } }).length, 5);
});

test('severity helpers and cveOf', () => {
  assert.equal(normalizeSeverity('medium'), 'MODERATE');
  assert.equal(normalizeSeverity('<script>'), 'UNKNOWN');
  assert.equal(maxSeverity('LOW', 'HIGH'), 'HIGH');
  assert.equal(maxSeverity('CRITICAL', undefined), 'CRITICAL');
  assert.equal(cveOf({ advisoryId: 'GHSA-x', aliases: ['GHSA-y', 'CVE-2099-0001'] }), 'CVE-2099-0001');
  assert.equal(cveOf({ aliases: ['CVE-1'] }), null);
  assert.equal(cveOf(null), null);
});

test('fuzz: hostile text through findKevEntries and summarizeNvd fails closed', () => {
  const base = catalogText([entry(1)]);
  for (const s of fuzzStrings({ seed: 21, count: 200, maxLength: 512 })) {
    for (const text of [s, base.replace('Bug 1', s), base.slice(0, 200) + s]) {
      try {
        const r = findKevEntries(text, ['CVE-2099-0001']);
        const e = r.get('CVE-2099-0001');
        assert.ok(e === null || e.cve === 'CVE-2099-0001');
      } catch (err) {
        assert.match(String(err.code), /^AMETHERIAN_(SCHEMA_INVALID|LIMIT_EXCEEDED)$/);
      }
    }
    assert.throws(() => summarizeNvd({ vulnerabilities: [{ cve: { id: s } }], totalResults: 1 }), { code: 'AMETHERIAN_SCHEMA_INVALID' });
  }
});
