// Run the npm CLI that ships with this Node.js, without a shell, on every platform.
// On Windows `npm` is a .cmd shim that execFile cannot start, and a shell would need
// quoting for paths with spaces, so call npm-cli.js through node instead.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const nodeDir = path.dirname(process.execPath);
const candidates = [
  process.env.npm_execpath,
  path.join(nodeDir, 'node_modules', 'npm', 'bin', 'npm-cli.js'),
  path.join(nodeDir, '..', 'lib', 'node_modules', 'npm', 'bin', 'npm-cli.js'),
].filter((p) => p && /npm-cli\.js$/.test(p) && fs.existsSync(p));

export function npm(args, options = {}) {
  if (candidates.length) return execFileSync(process.execPath, [candidates[0], ...args], options);
  return execFileSync('npm', args, { ...options, shell: process.platform === 'win32' });
}
