export interface SemVer { major: number; minor: number; patch: number; pre: (string | number)[] }
export declare function parseSemver(version: string): SemVer | null;
export declare function compareSemver(a: string | SemVer, b: string | SemVer): -1 | 0 | 1;

export interface Provenance { source: string; retrievedAt: string; url?: string; confidence?: 'high' | 'medium' | 'low' }
export interface RangeEvent { introduced?: string; fixed?: string; last_affected?: string; limit?: string }
export interface Advisory {
  readonly id: string;
  readonly aliases: readonly string[];
  readonly summary: string;
  readonly severity: 'CRITICAL' | 'HIGH' | 'MODERATE' | 'LOW' | 'UNKNOWN';
  readonly cvss: readonly { type: string; score: string }[];
  readonly published: string | null;
  readonly modified: string;
  readonly withdrawn: string | null;
  readonly affected: readonly {
    ecosystem: string;
    name: string;
    ranges: readonly { type: 'SEMVER' | 'ECOSYSTEM'; events: RangeEvent[] }[];
    versions: readonly string[];
  }[];
  readonly references: readonly string[];
  readonly provenance: Readonly<Required<Omit<Provenance, 'url'>> & Pick<Provenance, 'url'>>;
}
export declare function normalizeOsv(raw: unknown, provenance: Provenance): Advisory;
export declare function checkAffected(
  advisory: Advisory,
  ecosystem: string,
  name: string,
  version: string,
): { affected: boolean; fixedIn?: string | null; reason?: 'withdrawn' | 'unparseable-version' };

export interface LockPackage { name: string; version: string; path: string; dev: boolean }
export declare function packagesFromLockfile(lockfile: string | object): LockPackage[];

export interface Finding {
  advisoryId: string;
  aliases: readonly string[];
  summary: string;
  severity: Advisory['severity'];
  package: string;
  version: string;
  path: string;
  dev: boolean;
  fixedIn: string | null;
  provenance: Advisory['provenance'];
  stale: boolean;
  requiresHumanReview: true;
}
export declare function auditLockfile(
  lockfile: string | object,
  advisories: Advisory[],
  options?: { now?: () => number; maxAgeMs?: number; ecosystem?: string },
): { scanned: number; advisories: number; findings: readonly Finding[]; generatedAt: string };

export declare const OSV_API: 'https://api.osv.dev';
export interface PackageQuery { ecosystem: string; name: string; version: string }
export interface OsvClient {
  queryPackage(pkg: PackageQuery): Promise<Advisory[]>;
  queryBatch(packages: PackageQuery[]): Promise<Advisory[]>;
  getVuln(id: string): Promise<Advisory>;
  close(): void;
}
export declare function createOsvClient(options?: {
  baseUrl?: string;
  client?: import('@foulfoxhacks/ametherian-http').HttpClient;
  transport?: import('@foulfoxhacks/ametherian-http').Transport;
  now?: () => number;
  timeoutMs?: number;
  maxResponseBytes?: number;
  maxPages?: number;
}): OsvClient;

export interface NodeLineStatus {
  readonly major: number;
  readonly latest: string | null;
  readonly latestSecurity: string | null;
  readonly latestSecurityDate: string | null;
  readonly lts: string | null;
  readonly endOfLife: string | null;
  readonly isEndOfLife: boolean;
}
export interface NodeReleaseStatus {
  readonly lines: Readonly<Record<string, NodeLineStatus>>;
  readonly provenance: readonly Provenance[];
}
export declare function createNodeReleaseClient(options?: {
  transport?: import('@foulfoxhacks/ametherian-http').Transport;
  now?: () => number;
}): { status(majors: number[]): Promise<NodeReleaseStatus>; close(): void };
export declare function compareNodeMinimums(
  minimums: Record<string, string>,
  status: Pick<NodeReleaseStatus, 'lines'>,
): { ok: boolean; problems: readonly { major: number; kind: 'unknown-line' | 'end-of-life' | 'minimum-behind'; detail: string }[] };

export declare const KEV_URL: string;
export interface KevEntry {
  readonly cve: string;
  readonly vendor: string;
  readonly product: string;
  readonly name: string;
  readonly dateAdded: string;
  readonly dueDate: string | null;
  readonly requiredAction: string | null;
  readonly ransomware: boolean;
  readonly cwes: readonly string[];
}
export interface KevCatalog {
  readonly version: string;
  readonly released: string;
  readonly count: number;
  readonly size: number;
  get(cve: string): KevEntry | null;
  has(cve: string): boolean;
  readonly provenance: Readonly<Provenance>;
}
export declare function createKevClient(options?: {
  transport?: import('@foulfoxhacks/ametherian-http').Transport;
  now?: () => number;
  maxResponseBytes?: number;
}): { fetchCatalog(): Promise<KevCatalog>; lookup(cves: Iterable<string>): Promise<KevLookup & { readonly provenance: Readonly<Provenance> }>; close(): void };
export declare function annotateWithKev<R extends { findings: readonly Finding[] }>(
  report: R,
  catalog: Pick<KevCatalog, 'get' | 'version' | 'provenance'>,
): Omit<R, 'findings'> & {
  findings: readonly (Finding & { knownExploited: (KevEntry & { catalogVersion: string; provenance: Readonly<Provenance> }) | null })[];
  knownExploited: number;
};

export interface KevLookup {
  readonly version: string;
  readonly released: string;
  readonly found: number;
  readonly entries: Readonly<Record<string, KevEntry | null>>;
  get(cve: string): KevEntry | null;
  has(cve: string): boolean;
}
/** Look up CVEs in the KEV catalog text without parsing the whole catalog. */
export declare function findKevEntries(text: string, cves: Iterable<string>, options?: { maxBytes?: number }): KevLookup;

export declare const NVD_API: string;
export type Severity = 'CRITICAL' | 'HIGH' | 'MODERATE' | 'LOW' | 'NONE' | 'UNKNOWN';
export interface CvssMetric {
  readonly version: string;
  readonly score: number;
  readonly severity: Severity;
  readonly vector: string;
  readonly source: string | null;
  readonly type: string | null;
}
export interface NvdRecord {
  readonly id: string;
  readonly published: string;
  readonly lastModified: string;
  readonly status: string | null;
  readonly description: string;
  /** CVSS 4.0, else 3.1, else 3.0 (NVD's Primary entry where present). */
  readonly cvss: CvssMetric | null;
  readonly cvss3: CvssMetric | null;
  readonly cvss4: CvssMetric | null;
  readonly knownExploited: { readonly dateAdded: string; readonly dueDate: string | null; readonly requiredAction: string | null; readonly name: string | null; readonly source: string } | null;
  readonly cwes: readonly string[];
  readonly provenance: Readonly<{ source: string; retrievedAt: string | null; url: string | null; confidence: string }>;
}
export declare function createNvdClient(options?: {
  apiKey?: string;
  transport?: import('@foulfoxhacks/ametherian-http').Transport;
  client?: object;
  now?: () => number;
  minIntervalMs?: number;
  sleep?: (ms: number) => Promise<void>;
}): { getCve(id: string): Promise<NvdRecord | null>; close(): void };
/** Summarize one NVD CVE API 2.0 response without I/O. */
export declare function summarizeNvd(json: unknown, provenance?: { retrievedAt?: string; url?: string }): NvdRecord | null;
export declare function severityFromScore(score: number): Severity;
export declare function compareWithBaseline(
  baseline: { advisories: Array<{ ghsa: string; modified?: string }> },
  current: Array<{ ghsa: string; modified?: string; withdrawn?: boolean }>,
): { added: any[]; removed: any[]; updated: any[]; ok: boolean };

export declare const SEVERITY_ORDER: readonly Severity[];
export declare function normalizeSeverity(value: unknown): Severity;
export declare function maxSeverity(a: unknown, b: unknown): Severity;
export declare function cveOf(finding: { advisoryId?: string; id?: string; aliases?: readonly string[] }): string | null;
type BySource<T> = Map<string, T> | Record<string, T> | { get(cve: string): T | null | undefined };
export declare function mergeIntelligence<F extends { severity?: unknown; aliases?: readonly string[]; dev?: boolean }>(
  findings: readonly F[],
  sources?: { nvd?: BySource<NvdRecord>; kev?: BySource<KevEntry> },
): readonly (F & { cve: string | null; advisorySeverity: Severity; severity: Severity; nvd: NvdRecord | null; knownExploited: KevEntry | NvdRecord['knownExploited'] | null })[];
export declare function summarizeFindings(merged: readonly { severity?: unknown; knownExploited?: unknown }[]): {
  readonly total: number;
  readonly knownExploited: number;
  readonly bySeverity: Readonly<Record<'critical' | 'high' | 'moderate' | 'low' | 'none' | 'unknown', number>>;
};
