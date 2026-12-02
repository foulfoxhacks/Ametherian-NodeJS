import type { ReporterOptions, CaptureHint, Reporter } from './index.js';
export { createReporter } from './index.js';
export interface BrowserReporter {
  readonly reporter: Reporter;
  captureException(error: unknown, hint?: CaptureHint): Promise<string | null>;
  captureMessage(message: string, hint?: CaptureHint): Promise<string | null>;
  flush(timeoutMs?: number): Promise<boolean>;
  dispose(): void;
}
export declare function init(options?: ReporterOptions & { globalHandlers?: boolean; pageload?: boolean; window?: any }): BrowserReporter;
