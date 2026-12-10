# @foulfoxhacks/ametherian-media

Bounded media metadata validation and an adapter-driven processing pipeline. The actual image or video work is done by the steps you plug in.

**Status: 0.1 preview.** Apache-2.0. Not independently security audited; the API may change before 1.0.

```sh
npm install @foulfoxhacks/ametherian-media
```

No runtime dependencies. ESM only, Node.js 22 or later. TypeScript declarations are included.

```js
import { inspectMedia, createMediaPipeline } from '@foulfoxhacks/ametherian-media';

const info = inspectMedia({ bytes, mimeType: 'image/png', maxBytes: 5_000_000 });
const pipeline = createMediaPipeline()
  .add('resize', (input, { signal }) => resizeWithSharp(input, { signal }))
  .add('optimize', (input) => optimize(input));
const output = await pipeline.run(bytes, { signal });
```

- **`inspectMedia` validates metadata, not content.** It checks that `bytes` is a `Uint8Array` no larger than `maxBytes` (default 25 MiB), and that `mimeType` looks like `type/subtype`. It returns the size and the lower-cased MIME type. It does **not** read file signatures, so it cannot prove the bytes are really the claimed type. Sniff or decode with a real library before trusting a user upload.
- **Pipeline:** steps run in the order added, each receiving the previous step's output. Step names must be unique. The signal is checked before each step and after the last one, and an abort rejects with the signal's reason.

## License

Apache-2.0. See `LICENSE` and `NOTICE`.
