/**
 * Stack trace parsing for V8 (Node.js, Workers, Chromium) and
 * SpiderMonkey/JavaScriptCore (Firefox, Safari) formats. Output frames are in
 * Sentry's order, oldest call first. Input is bounded before parsing (32 KiB,
 * 200 lines, 1 KiB per line) and parsed with indexOf plus one end-anchored
 * pattern, so a hostile error message cannot cause slow backtracking.
 */
import { cleanUrl } from './scrub.js';

const LOCATION = /:(\d{1,9}):(\d{1,9})$/;
const NOT_IN_APP = /(?:^|[\\/])node_modules[\\/]|^node:|^internal[\\/]|^native$|^\[native code\]$/;

function cleanFilename(file, options) {
  return /^[a-z][a-z0-9+.-]*:\/\//i.test(file) ? cleanUrl(file, options) : file.slice(0, 512);
}

function parseLine(line) {
  const trimmed = line.trim();
  let fn = '';
  let loc;
  if (trimmed.startsWith('at ')) {
    let rest = trimmed.slice(3);
    for (const prefix of ['async ', 'new ']) if (rest.startsWith(prefix)) rest = rest.slice(prefix.length);
    const open = rest.endsWith(')') ? rest.lastIndexOf(' (') : -1;
    if (open >= 0) {
      fn = rest.slice(0, open);
      loc = rest.slice(open + 2, -1);
    } else {
      loc = rest;
    }
  } else {
    const at = trimmed.indexOf('@');
    if (at < 0) return null;
    fn = trimmed.slice(0, at);
    loc = trimmed.slice(at + 1);
  }
  const m = LOCATION.exec(loc);
  if (!m) return null;
  return { fn, file: loc.slice(0, m.index), lineno: Number(m[1]), colno: Number(m[2]) };
}

/**
 * @param {unknown} stack
 * @param {{ maxFrames?: number, query?: 'drop' | 'redact' }} [options]
 * @returns {Array<{ filename: string, function: string, lineno: number, colno: number, in_app: boolean }>}
 */
export function parseStack(stack, options = {}) {
  if (typeof stack !== 'string' || !stack) return [];
  const maxFrames = options.maxFrames ?? 50;
  const frames = [];
  for (const raw of stack.slice(0, 32 * 1024).split('\n', 200)) {
    if (frames.length >= maxFrames) break;
    if (raw.length > 1024) continue;
    const parsed = parseLine(raw);
    if (!parsed || !parsed.file) continue;
    const filename = cleanFilename(parsed.file, options);
    frames.push({
      filename,
      function: (parsed.fn || '?').slice(0, 200),
      lineno: parsed.lineno,
      colno: parsed.colno,
      in_app: !NOT_IN_APP.test(filename),
    });
  }
  return frames.reverse();
}
