#!/usr/bin/env node
// Set one version across the workspace: the root package.json, every package, and every
// internal @foulfoxhacks/ametherian-* dependency pin. Then refresh package-lock.json.
//
//   node tools/release/bump.mjs 0.2.0
//   node tools/release/bump.mjs patch|minor|major
//
// Merging the result to main starts the "Publish to npm" workflow (after approval).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { npm } from './npm.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SEMVER = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(-[0-9A-Za-z.-]+)?$/;

const rootFile = path.join(ROOT, 'package.json');
const rootPkg = JSON.parse(fs.readFileSync(rootFile, 'utf8'));
const current = rootPkg.version;
const arg = process.argv[2];

function next(kind) {
  const m = SEMVER.exec(current);
  if (!m) throw new Error(`current version ${current} is not semver`);
  const [maj, min, pat] = m.slice(1, 4).map(Number);
  if (kind === 'major') return `${maj + 1}.0.0`;
  if (kind === 'minor') return `${maj}.${min + 1}.0`;
  return `${maj}.${min}.${pat + 1}`;
}

const version = ['patch', 'minor', 'major'].includes(arg) ? next(arg) : arg;
// No process.exit(): on Windows console output is asynchronous and would be lost.
if (!version || !SEMVER.test(version)) {
  console.error('usage: node tools/release/bump.mjs <x.y.z | patch | minor | major>');
  process.exitCode = 2;
} else if (version === current) {
  console.error(`already at ${version}`);
  process.exitCode = 1;
} else {
  bump();
}

function bump() {

const write = (file, pkg) => fs.writeFileSync(file, JSON.stringify(pkg, null, 2) + '\n');
rootPkg.version = version;
write(rootFile, rootPkg);

const names = new Set();
const files = fs.readdirSync(path.join(ROOT, 'packages')).sort().map((dir) => {
  const file = path.join(ROOT, 'packages', dir, 'package.json');
  const pkg = JSON.parse(fs.readFileSync(file, 'utf8'));
  names.add(pkg.name);
  return [file, pkg];
});
for (const [file, pkg] of files) {
  pkg.version = version;
  for (const field of ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies']) {
    for (const dep of Object.keys(pkg[field] ?? {})) if (names.has(dep)) pkg[field][dep] = version;
  }
  write(file, pkg);
}

npm(['install', '--package-lock-only', '--no-audit', '--no-fund', '--ignore-scripts'],
  { cwd: ROOT, stdio: 'inherit' });
console.log(`${current} -> ${version} across ${files.length} packages. Add a CHANGELOG section, then open a PR.`);
}
