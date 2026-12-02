import type { AmetherianError } from '@foulfoxhacks/ametherian-core';

export declare const GITHUB_APP_ERROR: 'AMETHERIAN_GITHUB_APP';
export declare const GITHUB_API: string;
export declare class GitHubAppError extends AmetherianError {
  constructor(message: string, details?: { status?: number; path?: string; cause?: string });
}
export type PermissionLevel = 'read' | 'write' | 'admin';
export interface InstallationTarget { installationId?: number; repositoryId?: number; owner?: string; repo?: string; org?: string; user?: string }
export interface InstallationToken {
  readonly token: string;
  readonly expiresAt: string | null;
  readonly installationId: number;
  readonly permissions: Readonly<Record<string, PermissionLevel>>;
  readonly repositorySelection: string | null;
}
export interface GitHubApp {
  jwt(): Promise<string>;
  installationId(target: Omit<InstallationTarget, 'installationId'>): Promise<number>;
  installationToken(request: InstallationTarget & { repositoryIds?: number[]; repositories?: string[]; permissions?: Record<string, PermissionLevel>; fresh?: boolean }): Promise<InstallationToken>;
  forgetTokens(): void;
}
/** A Web Crypto `CryptoKey` (typed structurally so the declarations need no DOM or Node lib). */
export interface WebCryptoKey { readonly type: string; readonly algorithm: object; readonly extractable: boolean; readonly usages: readonly string[] }
export declare function privateKeyToPkcs8(pem: string): Uint8Array;
export declare function createAppJwt(options: { appId: string | number; privateKey: string | WebCryptoKey; now?: number; expiresInSeconds?: number; backdateSeconds?: number }): Promise<string>;
export declare function createGitHubApp(options: {
  appId: string | number;
  privateKey: string;
  fetch?: (url: string, init: RequestInit) => Promise<Response>;
  apiUrl?: string;
  userAgent?: string;
  timeoutMs?: number;
  maxResponseBytes?: number;
  refreshBeforeMs?: number;
  now?: () => number;
}): GitHubApp;
