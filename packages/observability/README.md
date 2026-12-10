# @foulfoxhacks/ametherian-observability

**Status: 0.1 preview.** Apache-2.0. Not independently security audited; the API may change before 1.0.

```sh
npm install @foulfoxhacks/ametherian-observability
```

Logging, metrics and event bridges with no third-party dependencies.

- **`createLogger`**: structured records (default sink is JSON lines on stderr).
  - Redaction is on by default for secret-looking keys (`password`, `token`, `apiKey`, `authorization`, `cookie`, `session`, …), `headers` objects and `url`/`href` fields.
  - Values are bounded: cycles, depth, long strings and binary data.
  - Sink errors never reach the caller.
  - Error *messages* are logged as-is, so don't put secrets in messages.
- **`createMetrics`**: counters, gauges and histograms.
  - Label cardinality is capped (`maxSeries`); extra label combinations fold into an `__overflow__` series.
  - Output via `snapshot()` or `toPrometheus()`.
- **`attachEventHub(hub, { logger, metrics })`**: logs and counts every event from a core `createEventHub`.
- **`publishToDiagnosticsChannel(hub, prefix)`**: forwards events to `node:diagnostics_channel` (`ametherian:<event>`) for APM tools. Publishing is skipped when nobody subscribes.
