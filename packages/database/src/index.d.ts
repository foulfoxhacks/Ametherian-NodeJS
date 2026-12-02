export type DatabaseMigration = {
  id: string;
  up: Function;
  [key: string]: unknown;
};

export type MigrationAdapter = {
  getAppliedMigrations(): Promise<string[]>;
  applyMigration(migration: Readonly<DatabaseMigration>): Promise<void>;
};

export declare function assertDatabaseAdapter(adapter: Record<string, unknown>): void;

export declare function createMigrationRunner(adapter: MigrationAdapter): {
  run(migrations: DatabaseMigration[]): Promise<string[]>;
};
