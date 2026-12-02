export interface ReporterOptions {
  /** Public Sentry DSN (https://<key>@<host>/<project>). No DSN: the reporter is disabled. */
  dsn?: string;
  enabled?: boolean;
  release?: string;
  environment?: string;
  /** Share of errors sent, 0–1 (default 1). */
  sampleRate?: number;
  /** Share of requests / page loads timed, 0–1 (default 0). */
  tracesSampleRate?: number;
  maxEventBytes?: number;
  maxEventsPerMinute?: number;
  maxPending?: number;
  maxFrames?: number;
  maxCauses?: number;
  maxString?: number;
  dedupeWindowMs?: number;
  timeoutMs?: number;
  /** Query strings in reported URLs: dropped (default) or kept with secret values redacted. */
  query?: 'drop' | 'redact';
  scrubEmails?: boolean;
  scrubIps?: boolean;
  maskPaths?: boolean;
  tags?: Record<string, string | number | boolean>;
  contexts?: Record<string, unknown>;
  allowUrls?: Array<RegExp | string>;
  denyUrls?: Array<RegExp | string>;
  beforeSend?: (event: SentryEvent, hint: unknown) => SentryEvent | null | Promise<SentryEvent | null>;
  fetch?: (url: string, init: RequestInit) => Promise<Response>;
  fetchInit?: RequestInit;
  authIn?: 'header' | 'query';
  userAgent?: string;
  pageUrl?: () => string | undefined;
  random?: () => number;
  now?: () => number;
}

export type SentryEvent = Record<string, unknown> & { event_id: string };
export type Level = 'fatal' | 'error' | 'warning' | 'log' | 'info' | 'debug';

export interface CaptureHint {
  request?: Request | { method?: string; url?: string | URL };
  tags?: Record<string, string | number | boolean>;
  extra?: unknown;
  contexts?: Record<string, unknown>;
  level?: Level;
  handled?: boolean;
  mechanism?: string;
  fingerprint?: string[];
}

export interface Transaction {
  name: string;
  op?: string;
  start: number;
  end?: number;
  status?: number | string;
  request?: CaptureHint['request'];
  tags?: Record<string, string | number | boolean>;
  measurements?: Record<string, { value: number; unit?: string }>;
  sampled?: boolean;
}

export interface ReporterStats {
  sent: number; failed: number; sampled: number; filtered: number; duplicate: number;
  rateLimited: number; serverRateLimited: number; beforeSend: number; tooLarge: number; queueFull: number; pending: number;
}

export interface Reporter {
  readonly enabled: boolean;
  readonly dsn: ParsedDsn | null;
  captureException(error: unknown, hint?: CaptureHint): Promise<string | null>;
  captureMessage(message: string, hint?: CaptureHint): Promise<string | null>;
  shouldSampleTrace(): boolean;
  captureTransaction(tx: Transaction): Promise<string | null>;
  flush(timeoutMs?: number): Promise<boolean>;
  stats(): Readonly<ReporterStats>;
}

export interface ParsedDsn { publicKey: string; host: string; projectId: string; origin: string; envelopeUrl: string }

export declare const SDK: { readonly name: string; readonly version: string };
export declare function createReporter(options?: ReporterOptions): Reporter;
export declare function parseDsn(dsn: string): Readonly<ParsedDsn>;
export declare function parseRateLimits(header: string, now: number): Record<string, number>;
export declare function spanStatus(status: number | undefined): string;
export declare function parseStack(stack: unknown, options?: { maxFrames?: number; query?: 'drop' | 'redact' }): Array<{ filename: string; function: string; lineno: number; colno: number; in_app: boolean }>;
export interface ScrubOptions { query?: 'drop' | 'redact'; scrubEmails?: boolean; scrubIps?: boolean; maxString?: number; maskPaths?: boolean }
export declare function scrubText(value: unknown, options?: ScrubOptions): string;
export declare function scrubValue(value: unknown, options?: ScrubOptions): unknown;
export declare function cleanUrl(value: string | URL, options?: ScrubOptions): string;
export declare function maskPath(pathname: string): string;
export declare function serializeEnvelope(header: Record<string, unknown>, items: Array<{ type: string; payload: unknown }>): string;
export declare function parseEnvelope(text: string): { header: Record<string, unknown>; items: Array<{ header: Record<string, unknown>; payload: any }> };
