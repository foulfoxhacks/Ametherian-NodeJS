export function createIntegrationRegistry() {
  const adapters = new Map();
  const active = [];
  let state = "open";
  let initializePromise;
  let closePromise;

  return Object.freeze({
    register(adapter) {
      if (state !== "open" || !adapter ||
          typeof adapter.id !== "string" || !adapter.id.trim() ||
          adapters.has(adapter.id) ||
          (adapter.initialize !== undefined && typeof adapter.initialize !== "function") ||
          (adapter.close !== undefined && typeof adapter.close !== "function")) {
        throw new TypeError("unique adapter id and valid lifecycle hooks required");
      }
      const capabilities = adapter.capabilities ?? [];
      if (!Array.isArray(capabilities) ||
          capabilities.some(value => typeof value !== "string" || !value)) {
        throw new TypeError("capabilities must be non-empty strings");
      }
      adapters.set(adapter.id, Object.freeze({
        ...adapter,
        capabilities: Object.freeze([...capabilities])
      }));
      return this;
    },

    get(id) {
      return adapters.get(id);
    },

    findByCapability(capability) {
      return Object.freeze([...adapters.values()].filter(adapter =>
        adapter.capabilities.includes(capability)
      ));
    },

    initializeAll(context) {
      if (state === "initialized") return Promise.resolve();
      if (initializePromise) return initializePromise;
      if (state !== "open") return Promise.reject(new Error("integration registry is not open"));

      state = "initializing";
      initializePromise = (async () => {
        try {
          for (const adapter of adapters.values()) {
            active.push(adapter);
            await adapter.initialize?.(context);
          }
          state = "initialized";
        } catch (cause) {
          const errors = [cause];
          for (const adapter of active.reverse()) {
            try { await adapter.close?.(); } catch (error) { errors.push(error); }
          }
          active.length = 0;
          state = "failed";
          if (errors.length > 1) {
            throw new AggregateError(errors, "integration initialization failed and rollback was incomplete", { cause });
          }
          throw cause;
        }
      })().finally(() => {
        initializePromise = undefined;
      });
      return initializePromise;
    },

    closeAll() {
      if (closePromise) return closePromise;
      closePromise = (async () => {
        if (initializePromise) {
          try { await initializePromise; } catch {
            // Initialization already attempted rollback for every started adapter.
          }
        }
        if (state === "closed") return;
        state = "closing";
        const errors = [];
        for (const adapter of [...active].reverse()) {
          try { await adapter.close?.(); } catch (error) { errors.push(error); }
        }
        active.length = 0;
        state = "closed";
        if (errors.length) throw new AggregateError(errors, "one or more integrations failed to close");
      })().finally(() => {
        closePromise = undefined;
      });
      return closePromise;
    }
  });
}
