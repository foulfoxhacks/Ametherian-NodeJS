import type { ReporterOptions, CaptureHint, Reporter } from './index.js';
export * from './index.js';
export declare function withReporter<H extends Record<string, any>>(
  config: ReporterOptions | ((env: any) => ReporterOptions),
  handler: H,
  settings?: { AsyncLocalStorage?: new () => any; transactionName?: (request: Request) => string },
): H;
export declare function getActiveReporter(): Reporter | null;
export declare function captureException(error: unknown, hint?: CaptureHint): Promise<string | null>;
export declare function captureMessage(message: string, hint?: CaptureHint): Promise<string | null>;
