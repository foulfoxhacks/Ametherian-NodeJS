import type { AmetherianError } from '@foulfoxhacks/ametherian-core';

export declare const SEAL_INVALID: 'AMETHERIAN_SEAL_INVALID';
export declare class SealError extends AmetherianError {
  constructor(options?: { cause?: unknown });
}

export interface SealerOptions {
  /** One 64-hex-character key, or up to 16 keys by id. */
  keys: string | Record<string, string>;
  /** Key id used to seal (required with more than one key). */
  current?: string;
  /** Envelope version written by seal(): 2 (default) or 1 (sealed.js compatible). */
  version?: 1 | 2;
  /** Default context bound into version 2 envelopes. */
  context?: string;
  /** Largest plaintext accepted, in bytes (default 64 KiB). */
  maxBytes?: number;
}

export interface Sealer {
  readonly currentKeyId: string;
  seal(value: unknown, options?: { context?: string }): Promise<string>;
  unseal<T = unknown>(stored: string | null | undefined, options?: { context?: string }): Promise<T | null>;
  tryUnseal<T = unknown>(stored: string | null | undefined, options?: { context?: string }): Promise<T | null>;
  needsReseal(stored: string, options?: { context?: string }): Promise<boolean>;
  reseal(stored: string, options?: { context?: string }): Promise<string | null>;
}

export declare function createSealer(options: SealerOptions): Sealer;
export declare function seal(keyHex: string, value: unknown, options?: Omit<SealerOptions, 'keys'>): Promise<string>;
export declare function unseal<T = unknown>(keyHex: string, stored: string | null | undefined, options?: Omit<SealerOptions, 'keys'>): Promise<T | null>;
export declare function toBase64url(bytes: Uint8Array | ArrayBuffer): string;
export declare function fromBase64url(text: string): Uint8Array;
