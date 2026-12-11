#!/usr/bin/env node
// Release gate for npm: packs every workspace package and checks what npm would publish.
//
//   node tools/release/check-packages.mjs            check metadata and tarball contents
//   node tools/release/check-packages.mjs --install  also install every tarball into a clean
//                                                    project and import every export
//   node tools/release/check-packages.mjs --order    print package directories in publish order
//
// Exits non-zero on any problem. No network access is needed (all dependencies are internal).
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { npm } from './npm.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SCOPE = '@foulfoxhacks/';
const REPO_URL = 'git+https://github.com/foulfoxhacks/Ametherian-NodeJS.git';
const REQUIRED = ['name', 'version', 'description', 'keywords', 'homepage', 'bugs', 'repository', 'license',
  'author', 'type', 'engines', 'types', 'exports', 'files', 'publishConfig'];
const args = new Set(process.argv.slice(2));

const rootVersion = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;
const packages = fs.readdirSync(path.join(ROOT, 'packages')).sort().map((dir) => ({
  dir,
  pkg: JSON.parse(fs.readFileSync(path.join(ROOT, 'packages', dir, 'package.json'), 'utf8')),
}));
const byName = new Map(packages.map((p) => [p.pkg.name, p]));

/** Dependencies first, so every package's dependencies are on the registry before it is. */
export function publishOrder() {
  const order = [];
  const state = new Map();
  const visit = (p, trail) => {
    if (state.get(p.dir) === 'done') return;
    if (state.get(p.dir) === 'visiting') throw new Error(`dependency cycle: ${[...trail, p.dir].join(' -> ')}`);
    state.set(p.dir, 'visiting');
    for (const dep of Object.keys(p.pkg.dependencies ?? {}).sort()) {
      const target = byName.get(dep);
      if (target) visit(target, [...trail, p.dir]);
    }
    state.set(p.dir, 'done');
    order.push(p.dir);
  };
  for (const p of packages) visit(p, []);
  return order;
}

// Set exitCode instead of calling process.exit(): on Windows, console output to a terminal
// or pipe is asynchronous and process.exit() would discard it.
if (args.has('--order')) {
  console.log(publishOrder().join('\n'));
} else {
  check();
}

function check() {
const problems = [];
const out = fs.mkdtempSync(path.join(os.tmpdir(), 'ametherian-pack-'));
const tarballs = [];
const entryPoints = [];
try {
  publishOrder();
  for (const { dir, pkg } of packages) {
    const p = (message) => problems.push(`${pkg.name ?? dir}: ${message}`);
    for (const key of REQUIRED) if (pkg[key] === undefined) p(`package.json lacks "${key}"`);
    if (!pkg.name?.startsWith(SCOPE + 'ametherian')) p(`name must be in the ${SCOPE} scope`);
    if (pkg.private) p('is marked private');
    if (pkg.version !== rootVersion) p(`version ${pkg.version} differs from workspace ${rootVersion}`);
    if (pkg.license !== 'Apache-2.0') p(`license is ${pkg.license}`);
    if (pkg.type !== 'module') p('must be "type": "module"');
    if (pkg.engines?.node !== '>=22') p(`engines.node is ${pkg.engines?.node}`);
    if (/unpublished/i.test(pkg.description ?? '')) p('description still says unpublished');
    if (pkg.publishConfig?.access !== 'public') p('publishConfig.access must be "public"');
    if (pkg.publishConfig?.provenance !== true) p('publishConfig.provenance must be true');
    if (pkg.repository?.url !== REPO_URL) p(`repository.url is ${pkg.repository?.url}`);
    if (pkg.repository?.directory !== `packages/${dir}`) p('repository.directory does not match its folder');
    if (pkg.scripts && Object.keys(pkg.scripts).some((s) => /^(pre|post)?install$|^prepare$/.test(s))) p('has install-time scripts');
    for (const [dep, range] of Object.entries({ ...pkg.dependencies, ...pkg.peerDependencies, ...pkg.optionalDependencies })) {
      const target = byName.get(dep);
      if (!target) p(`third-party runtime dependency ${dep}`);
      else if (range !== target.pkg.version) p(`depends on ${dep}@${range}, but the workspace has ${target.pkg.version}`);
    }

    const [info] = JSON.parse(npm(['pack', '--json', '--pack-destination', out],
      { cwd: path.join(ROOT, 'packages', dir), encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }));
    tarballs.push(path.join(out, info.filename));
    const files = new Set(info.files.map((f) => f.path));
    for (const f of ['README.md', 'LICENSE', 'NOTICE', 'package.json']) if (!files.has(f)) p(`tarball lacks ${f}`);
    for (const f of files) {
      if (/(^|\/)(test|tests|__tests__|fixtures)\//.test(f) || /\.test\.[cm]?js$/.test(f)) p(`tarball ships test file ${f}`);
      if (/(^|\/)\.(env|npmrc)|\.(pem|key|tgz)$/.test(f)) p(`tarball ships sensitive or stray file ${f}`);
    }
    const targets = [];
    const walk = (v) => {
      if (typeof v === 'string') targets.push(v);
      else if (v && typeof v === 'object') Object.values(v).forEach(walk);
    };
    walk(pkg.exports);
    walk(pkg.bin);
    if (pkg.types) targets.push(pkg.types);
    for (const t of targets) if (!files.has(t.replace(/^\.\//, ''))) p(`target ${t} is not in the tarball`);
    for (const sub of Object.keys(pkg.exports ?? {})) entryPoints.push(sub === '.' ? pkg.name : pkg.name + sub.slice(1));
    console.log(`${pkg.name.padEnd(44)} ${String(info.entryCount).padStart(3)} files ${(info.size / 1024).toFixed(1).padStart(6)} KiB`);
  }

  if (args.has('--install') && !problems.length) {
    const consumer = path.join(out, 'consumer');
    fs.mkdirSync(consumer);
    fs.writeFileSync(path.join(consumer, 'package.json'), JSON.stringify({ name: 'consumer', private: true, type: 'module' }));
    npm(['install', '--no-audit', '--no-fund', '--offline', '--ignore-scripts', ...tarballs],
      { cwd: consumer, stdio: ['ignore', 'ignore', 'inherit'] });
    const script = entryPoints.map((e) => `await import(${JSON.stringify(e)});`).join('\n');
    fs.writeFileSync(path.join(consumer, 'smoke.mjs'), script + '\nconsole.log("imported", ' + entryPoints.length + ', "entry points");\n');
    console.log(execFileSync(process.execPath, ['smoke.mjs'], { cwd: consumer, encoding: 'utf8' }).trim());
    for (const { pkg } of packages) {
      for (const bin of Object.keys(typeof pkg.bin === 'string' ? { [pkg.name]: 1 } : pkg.bin ?? {})) {
        if (!fs.existsSync(path.join(consumer, 'node_modules', '.bin', bin))) problems.push(`${pkg.name}: bin ${bin} not installed`);
      }
    }
  }
} finally {
  fs.rmSync(out, { recursive: true, force: true });
}

console.log(`\n${packages.length} packages, ${problems.length} problem(s)`);
for (const x of problems) console.log(' - ' + x);
process.exitCode = problems.length ? 1 : 0;
}
