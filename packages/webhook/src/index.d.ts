import type { AmetherianError } from '@foulfoxhacks/ametherian-core';

export type WebhookScheme = 'twitch' | 'github' | 'stripe' | 'standard';
export declare const WebhookErrorCodes: {
  readonly INVALID: 'AMETHERIAN_WEBHOOK_INVALID';
  readonly STALE: 'AMETHERIAN_WEBHOOK_STALE';
  readonly REPLAY: 'AMETHERIAN_WEBHOOK_REPLAY';
};
export declare class WebhookError extends AmetherianError {
  constructor(kind: 'INVALID' | 'STALE' | 'REPLAY', message: string);
}
export interface ReplayStore {
  /** Atomically claim the replay key; false means it was already claimed. */
  claim(id: string, ttlMs: number): boolean | Promise<boolean>;
}
export interface VerifiedWebhook {
  readonly id: string | null;
  readonly timestamp: number | null;
  readonly type: string | null;
  readonly body: Uint8Array;
  text(): string;
  json<T = any>(): T;
}
export interface WebhookVerifier {
  readonly scheme: WebhookScheme;
  verify(input: Request | { headers: Headers | Record<string, string | string[] | undefined>; body: string | Uint8Array | ArrayBuffer | ReadableStream<Uint8Array> | AsyncIterable<Uint8Array> }): Promise<VerifiedWebhook>;
}
export declare function createWebhookVerifier(options: {
  scheme: WebhookScheme;
  secrets: string | Uint8Array | Array<string | Uint8Array>;
  toleranceMs?: number;
  maxBodyBytes?: number;
  replay?: ReplayStore;
  requireId?: boolean;
  now?: () => number;
}): WebhookVerifier;
export declare function createMemoryReplayStore(options?: { max?: number; now?: () => number }): ReplayStore & { has(id: string): Promise<boolean>; readonly size: number };
export declare function signWebhook(scheme: WebhookScheme, secret: string | Uint8Array, message: { body: string | Uint8Array; id?: string; timestamp?: number }): Promise<Record<string, string>>;
