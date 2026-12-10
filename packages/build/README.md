# @foulfoxhacks/ametherian-build

Deterministic dependency-graph task orchestration: validate a task graph, plan it in topological order and run it with each task seeing the results of the tasks before it.

**Status: 0.1 preview.** Apache-2.0. Not independently security audited; the API may change before 1.0.

```sh
npm install @foulfoxhacks/ametherian-build
```

No runtime dependencies. ESM only, Node.js 22 or later. TypeScript declarations are included.

```js
import { createBuildGraph } from '@foulfoxhacks/ametherian-build';

const graph = createBuildGraph([
  { id: 'css', run: () => compileCss() },
  { id: 'html', dependsOn: ['css'], run: ({ results }) => render(results.css) },
]);
graph.plan();                     // ['css', 'html']
const results = await graph.run(); // frozen { css, html }
```

- **Bounded:** `maxTasks` (default 1,000), `maxDependenciesPerTask` (100) and `maxTotalDependencies` (10,000). Task and dependency ids must be unique, non-empty strings of up to 200 characters.
- **Deterministic:** ties are broken by input order. Planning is iterative (Kahn's algorithm), so a long chain cannot overflow the stack, and chain depth is bounded by `maxTasks`.
- Unknown dependencies and cycles throw before any task runs.
- **Sequential:** tasks run one at a time. The results object passed to each task, and the final results, are frozen ordinary objects.

## License

Apache-2.0. See `LICENSE` and `NOTICE`.
