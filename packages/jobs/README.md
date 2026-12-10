# @foulfoxhacks/ametherian-jobs

A bounded in-process job queue with a concurrency limit, de-duplication by id, and cancellation.

**Status: 0.1 preview.** Apache-2.0. Not independently security audited; the API may change before 1.0.

```sh
npm install @foulfoxhacks/ametherian-jobs
```

No runtime dependencies. ESM only, Node.js 22 or later. TypeScript declarations are included.

```js
import { createJobRunner } from '@foulfoxhacks/ametherian-jobs';

const jobs = createJobRunner({ concurrency: 4, maxPending: 100 });
const result = await jobs.enqueue('resize:42', async ({ signal }) => resize(42, { signal }), { signal });
jobs.stats(); // { pending, running }
jobs.close();
```

- **De-duplication:** enqueueing an id that is already queued or running returns the existing promise. The new job function is ignored.
- **Bounded:** when `maxPending` jobs are waiting, `enqueue` rejects with `RangeError('queue full')`.
- **Cancellation:** a job whose `signal` is aborted before it starts rejects with the abort reason. A running job receives the signal and has to honour it itself.
- **Shutdown semantics:** `close()` rejects every queued job with `Error('closed')` and refuses new work, but does not abort jobs that are already running. They finish and settle normally. To stop them too, give your jobs an `AbortSignal` you control and abort it alongside `close()`.
- In-process only. Jobs are lost if the process exits.

## License

Apache-2.0. See `LICENSE` and `NOTICE`.
