export function createBuildGraph(tasks, {
  maxTasks = 1000,
  maxDependenciesPerTask = 100,
  maxTotalDependencies = 10000
} = {}) {
  for (const value of [maxTasks, maxDependenciesPerTask, maxTotalDependencies]) {
    if (!Number.isSafeInteger(value) || value < 1) throw new RangeError("invalid build graph bounds");
  }
  if (!Array.isArray(tasks) || tasks.length > maxTasks) throw new RangeError("invalid or oversized task list");

  const graph = new Map();
  let dependencyCount = 0;
  for (const task of tasks) {
    if (!task || typeof task.id !== "string" || !task.id.trim() ||
        task.id.length > 200 || typeof task.run !== "function" || graph.has(task.id)) {
      throw new TypeError("unique task id and run function required");
    }
    const dependencies = task.dependsOn ?? [];
    if (!Array.isArray(dependencies) || dependencies.length > maxDependenciesPerTask) {
      throw new RangeError("invalid or excessive task dependencies");
    }
    const seen = new Set();
    const copiedDependencies = dependencies.map(dependency => {
      if (typeof dependency !== "string" || !dependency || dependency.length > 200 || seen.has(dependency)) {
        throw new TypeError("task dependencies must be unique non-empty ids");
      }
      seen.add(dependency);
      dependencyCount++;
      if (dependencyCount > maxTotalDependencies) throw new RangeError("build graph dependency limit exceeded");
      return dependency;
    });
    graph.set(task.id, Object.freeze({ id: task.id, dependsOn: Object.freeze(copiedDependencies), run: task.run }));
  }

  function plan() {
    const indegree = new Map();
    const dependents = new Map();
    for (const id of graph.keys()) {
      indegree.set(id, 0);
      dependents.set(id, []);
    }
    for (const [id, task] of graph) {
      for (const dependency of task.dependsOn) {
        if (!graph.has(dependency)) throw new Error("unknown dependency: " + dependency);
        indegree.set(id, indegree.get(id) + 1);
        dependents.get(dependency).push(id);
      }
    }

    const ready = [...graph.keys()].filter(id => indegree.get(id) === 0);
    const ordered = [];
    for (let cursor = 0; cursor < ready.length; cursor++) {
      const id = ready[cursor];
      ordered.push(id);
      for (const dependent of dependents.get(id)) {
        const remaining = indegree.get(dependent) - 1;
        indegree.set(dependent, remaining);
        if (remaining === 0) ready.push(dependent);
      }
    }
    if (ordered.length !== graph.size) throw new Error("dependency cycle detected");
    return ordered;
  }

  return Object.freeze({
    plan,
    async run(context) {
      const results = [];
      for (const id of plan()) {
        const visibleResults = Object.freeze(Object.fromEntries(results));
        const value = await graph.get(id).run(Object.freeze({ context, results: visibleResults }));
        results.push([id, value]);
      }
      return Object.freeze(Object.fromEntries(results));
    }
  });
}
