export function inspectMedia({ bytes, mimeType, maxBytes = 26214400 }) {
  if (!(bytes instanceof Uint8Array) ||
      !Number.isSafeInteger(maxBytes) || maxBytes < 0 ||
      bytes.byteLength > maxBytes ||
      typeof mimeType !== "string" ||
      !/^[\w.+-]+\/[\w.+-]+$/.test(mimeType)) {
    throw new TypeError("invalid or oversized media");
  }
  return Object.freeze({ size: bytes.byteLength, mimeType: mimeType.toLowerCase() });
}

export function createMediaPipeline() {
  const steps = [];
  return Object.freeze({
    add(name, fn) {
      if (!name || typeof fn !== "function" || steps.some(step => step[0] === name)) {
        throw new TypeError("invalid/duplicate step");
      }
      steps.push([name, fn]);
      return this;
    },
    async run(input, { signal } = {}) {
      let value = input;
      for (const [, fn] of steps) {
        if (signal?.aborted) throw signal.reason ?? new Error("media pipeline aborted");
        value = await fn(value, { signal });
      }
      if (signal?.aborted) throw signal.reason ?? new Error("media pipeline aborted");
      return value;
    }
  });
}
