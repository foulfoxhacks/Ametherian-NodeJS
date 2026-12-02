export function createJobRunner({ concurrency = 2, maxPending = 100 } = {}) {
  if (!Number.isSafeInteger(concurrency) || concurrency < 1 ||
      !Number.isSafeInteger(maxPending) || maxPending < 1) {
    throw new RangeError("invalid queue bounds");
  }

  const queue = [];
  const active = new Map();
  let running = 0;
  let closed = false;

  function finish(task, succeeded, value) {
    running--;
    active.delete(task.id);
    pump();
    if (succeeded) task.resolve(value);
    else task.reject(value);
  }

  function pump() {
    while (!closed && running < concurrency && queue.length) {
      const task = queue.shift();
      running++;
      Promise.resolve()
        .then(() => {
          if (task.signal?.aborted) throw task.signal.reason ?? new Error("job aborted");
          return task.job({ signal: task.signal });
        })
        .then(
          value => finish(task, true, value),
          error => finish(task, false, error)
        );
    }
  }

  return Object.freeze({
    enqueue(id, job, { signal } = {}) {
      if (closed) return Promise.reject(new Error("closed"));
      if (typeof id !== "string" || !id.trim() || id.length > 200 || typeof job !== "function") {
        return Promise.reject(new TypeError("id and job required"));
      }
      if (active.has(id)) return active.get(id).promise;
      if (queue.length >= maxPending) return Promise.reject(new RangeError("queue full"));

      let resolve;
      let reject;
      const promise = new Promise((res, rej) => {
        resolve = res;
        reject = rej;
      });
      const task = { id, job, signal, resolve, reject, promise };
      active.set(id, task);
      queue.push(task);
      pump();
      return promise;
    },

    close() {
      if (closed) return;
      closed = true;
      for (const task of queue.splice(0)) {
        active.delete(task.id);
        task.reject(new Error("closed"));
      }
    },

    stats() {
      return Object.freeze({ pending: queue.length, running });
    }
  });
}
