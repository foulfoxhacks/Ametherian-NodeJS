export type BuildTask<T = unknown> = {
  id: string;
  dependsOn?: string[];
  run(context: { context?: unknown; results: Readonly<Record<string, unknown>> }): T | Promise<T>;
};

export type BuildGraphOptions = {
  maxTasks?: number;
  maxDependenciesPerTask?: number;
  maxTotalDependencies?: number;
};

export declare function createBuildGraph(
  tasks: BuildTask[],
  options?: BuildGraphOptions
): {
  plan(): string[];
  run(context?: unknown): Promise<Readonly<Record<string, unknown>>>;
};
