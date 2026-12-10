// Compile-only usage of the additive packages' public types. Run: npm run typecheck
import { createAnalytics } from '@foulfoxhacks/ametherian-analytics';
import { createBuildGraph, type BuildTask } from '@foulfoxhacks/ametherian-build';
import { assertDatabaseAdapter, createMigrationRunner, type MigrationAdapter } from '@foulfoxhacks/ametherian-database';
import { auditPageMetadata, buildPageMetadata, buildJsonLd, JSON_LD_LIMITS } from '@foulfoxhacks/ametherian-discovery';
import { normalizeFeed, mergeFeeds, type NormalizedFeedItem } from '@foulfoxhacks/ametherian-feeds';
import { createTranslator } from '@foulfoxhacks/ametherian-i18n';
import { createIntegrationRegistry, type IntegrationRegistry } from '@foulfoxhacks/ametherian-integrations';
import { createJobRunner } from '@foulfoxhacks/ametherian-jobs';
import { inspectMedia, createMediaPipeline, type MediaPipeline } from '@foulfoxhacks/ametherian-media';
import { createMinificationEngine, MinificationError, DEFAULT_LIMITS, type MinificationResult } from '@foulfoxhacks/ametherian-minification';
import { createJavaScriptMinifier } from '@foulfoxhacks/ametherian-minification/javascript';
import { createCascadeMinifier } from '@foulfoxhacks/ametherian-minification/cascade';
import { createSearchIndex } from '@foulfoxhacks/ametherian-search';

export async function additiveUsage(): Promise<void> {
  const analytics = createAnalytics({ maxDistinctEventNames: 10 });
  analytics.track('view', { page: '/' });
  const views: number = analytics.count('view');

  const tasks: BuildTask[] = [{ id: 'a', run: () => 1 }, { id: 'b', dependsOn: ['a'], run: ({ results }) => results.a }];
  const graph = createBuildGraph(tasks, { maxTasks: 10 });
  const order: string[] = graph.plan();
  await graph.run();

  const adapter: MigrationAdapter = { getAppliedMigrations: async () => [], applyMigration: async () => {} };
  assertDatabaseAdapter({ query: async () => [], transaction: async () => {}, close: async () => {} });
  const applied: string[] = await createMigrationRunner(adapter).run([{ id: '001', up: () => {} }]);

  const problems = auditPageMetadata({ title: 'x' });
  problems[0]?.code satisfies string | undefined;
  buildPageMetadata({ title: 't', description: 'd', canonical: 'https://example.com/' });
  const ld: string = buildJsonLd({ '@type': 'WebPage' }, { maxBytes: JSON_LD_LIMITS.maxBytes, maxDepth: 8 });

  const items: ReadonlyArray<NormalizedFeedItem> = mergeFeeds([[{ id: '1', title: 'one' }]], { maxItems: 5, invalidDates: 'skip' });
  normalizeFeed(items);

  const t = createTranslator({ en: { hi: 'Hello {name}' } }, { defaultLocale: 'en' });
  const greeting: string = t.t('hi', { name: 'Sam' });

  const registry: IntegrationRegistry = createIntegrationRegistry()
    .register({ id: 'a', capabilities: ['x'] })
    .register({ id: 'b' });
  await registry.initializeAll();
  await registry.closeAll();

  const jobs = createJobRunner({ concurrency: 2 });
  const n: number = await jobs.enqueue('job', async ({ signal }) => (signal ? 1 : 2));
  jobs.close();

  inspectMedia({ bytes: new Uint8Array(1), mimeType: 'image/png' }).size satisfies number;
  const pipeline: MediaPipeline = createMediaPipeline().add('a', v => v).add('b', async v => v);
  await pipeline.run(1);

  const js = createJavaScriptMinifier({ transform: async source => ({ code: source }) });
  const css = createCascadeMinifier({ transform: async ({ code }) => ({ code: code as Uint8Array }) });
  const engine = createMinificationEngine({ javascript: js, cascade: css });
  const result: MinificationResult = await engine.minify('javascript', 'let a = 1;');
  DEFAULT_LIMITS.maxInputBytes satisfies number;
  new MinificationError('x') satisfies Error;

  const index = createSearchIndex({ maxDocuments: 10 });
  index.add({ id: '1', text: 'hello world' });
  const hits = index.search('hello', { limit: 3 });

  void [views, order, applied, ld, greeting, n, result, hits];
}
