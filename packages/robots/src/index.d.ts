export interface RobotsRule {
  readonly allow: boolean;
  /** Normalized pattern; `*` matches any sequence, a final `$` anchors the end. */
  readonly pattern: string;
}

export interface RobotsGroup {
  /** Lower-cased product tokens, or `*`. */
  readonly agents: readonly string[];
  readonly rules: readonly RobotsRule[];
  readonly crawlDelay: number | null;
  readonly contentSignal: Readonly<Record<string, string>> | null;
}

export interface Robots {
  readonly groups: readonly RobotsGroup[];
  /** http(s) sitemap URLs, at most 1000. */
  readonly sitemaps: readonly string[];
  /** Lines that were ignored: unknown keys, rules before any group, over-long lines, bad sitemaps. */
  readonly skippedLines: number;
  /** True when the file was longer than `maxBytes` and only the start was parsed. */
  readonly truncated: boolean;
}

export interface RobotsPolicy {
  /** Whether any group (named or `*`) applies to this crawler. */
  readonly matched: boolean;
  readonly crawlDelay: number | null;
  readonly contentSignal: Readonly<Record<string, string>> | null;
}

/** Parse robots.txt. Only the first `maxBytes` (default 500 KiB) characters are read. */
export function parseRobots(text: string, options?: { maxBytes?: number }): Robots;
/** Whether `userAgent` (a product token such as "Googlebot") may fetch `target` (a URL or path with query). */
export function isAllowed(robots: Robots, userAgent: string, target: string | URL): boolean;
/** The deciding rule, or null when no rule matches. */
export function matchingRule(robots: Robots, userAgent: string, target: string | URL): RobotsRule | null;
/** Crawl-delay and Content-Signal for the groups that apply to a crawler. */
export function policyFor(robots: Robots, userAgent: string): RobotsPolicy;
/** RFC 9309 §2.3.1: 2xx parses, 4xx allows everything, 5xx or unreachable (status 0) disallows everything. */
export function robotsFromResponse(response: { status: number; text?: string }): Robots;
/** `https://host[:port]/robots.txt` for any http(s) URL; throws ConfigError for other schemes. */
export function robotsUrl(url: string | URL): string;
/** Normalize percent-encoding for comparison. */
export function normalizePath(value: string): string;
/** Whether a normalized pattern matches the start of a normalized path. */
export function matchPattern(pattern: string, path: string): boolean;
