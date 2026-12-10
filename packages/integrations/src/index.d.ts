export type IntegrationAdapter = {
  id: string;
  capabilities?: string[];
  initialize?: (context?: unknown) => void | Promise<void>;
  close?: () => void | Promise<void>;
};

export interface IntegrationRegistry {
  register(adapter: IntegrationAdapter): IntegrationRegistry;
  get(id: string): Readonly<IntegrationAdapter> | undefined;
  findByCapability(capability: string): ReadonlyArray<Readonly<IntegrationAdapter>>;
  initializeAll(context?: unknown): Promise<void>;
  closeAll(): Promise<void>;
}

export declare function createIntegrationRegistry(): IntegrationRegistry;
