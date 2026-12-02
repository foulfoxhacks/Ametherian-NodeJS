import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ErrorCodes } from '@foulfoxhacks/ametherian-core';
import { fuzzStrings, seededRandom } from '@foulfoxhacks/ametherian-testing';
import { parseRobots, isAllowed, matchingRule, policyFor, robotsFromResponse, robotsUrl, normalizePath, matchPattern } from '../src/index.js';

test('RFC 9309 examples: group selection, longest match, allow on ties', () => {
  const robots = parseRobots(`
User-Agent: *
Disallow: *.gif$
Disallow: /example/
Allow: /publications/

User-Agent: foobot
Disallow:/
Allow:/example/page.html
Allow:/example/allowed.gif

User-Agent: barbot
User-Agent: bazbot
Disallow: /example/page.html

User-Agent: quxbot
`);
  assert.equal(isAllowed(robots, 'foobot', '/example/page.html'), true);
  assert.equal(isAllowed(robots, 'foobot', '/example/allowed.gif'), true);
  assert.equal(isAllowed(robots, 'foobot', '/other'), false);
  assert.equal(isAllowed(robots, 'FooBot/2.1', '/other'), false, 'product token, any case');
  assert.equal(isAllowed(robots, 'barbot', '/example/page.html'), false);
  assert.equal(isAllowed(robots, 'bazbot', '/example/page.html'), false);
  assert.equal(isAllowed(robots, 'bazbot', '/example/other.html'), true, 'a named group replaces *');
  assert.equal(isAllowed(robots, 'quxbot', '/anything'), true, 'an empty group allows everything');
  assert.equal(isAllowed(robots, 'otherbot', '/example/x'), false);
  assert.equal(isAllowed(robots, 'otherbot', '/a/b.gif'), false);
  assert.equal(isAllowed(robots, 'otherbot', '/a/b.gif?x=1'), true, '$ anchors the end of path+query');
  assert.equal(isAllowed(robots, 'otherbot', '/publications/x'), true);
  const tie = parseRobots('User-agent: *\nAllow: /page\nDisallow: /page\n');
  assert.equal(isAllowed(tie, 'x', '/page'), true);
  assert.equal(matchingRule(tie, 'x', '/page').allow, true);
});

test('groups for the same agent merge; /robots.txt is always allowed; no file allows all', () => {
  const robots = parseRobots('User-agent: a\nDisallow: /x\n\nUser-agent: b\nDisallow: /y\n\nUser-agent: a\nDisallow: /z\nUser-agent: *\nDisallow: /\n');
  assert.equal(isAllowed(robots, 'a', '/x'), false);
  assert.equal(isAllowed(robots, 'a', '/z'), false);
  assert.equal(isAllowed(robots, 'a', '/y'), true);
  assert.equal(isAllowed(robots, 'c', '/robots.txt'), true);
  assert.equal(isAllowed(robots, 'c', '/index.html'), false);
  assert.equal(isAllowed(parseRobots(''), 'a', '/x'), true);
});

test('wildcards, anchors and percent-encoding normalization', () => {
  assert.equal(matchPattern('/fish*.php', '/fish.php'), true);
  assert.equal(matchPattern('/fish*.php', '/fishheads/catfish.php?parameters'), true);
  assert.equal(matchPattern('/fish*.php', '/Fish.PHP'), false);
  assert.equal(matchPattern('/*.php$', '/filename.php'), true);
  assert.equal(matchPattern('/*.php$', '/filename.php?parameters'), false);
  assert.equal(matchPattern('/fish', '/fish/salmon.html'), true);
  assert.equal(matchPattern('/fish$', '/fish/'), false);
  assert.equal(matchPattern('*', ''), true);
  assert.equal(normalizePath('/a%7e/%2F/ä b'), '/a~/%2F/%C3%A4%20b');
  const robots = parseRobots('User-agent: *\nDisallow: /a~b\nDisallow: /café\n');
  assert.equal(isAllowed(robots, 'x', '/a%7Eb'), false);
  assert.equal(isAllowed(robots, 'x', '/caf%C3%A9/menu'), false);
  assert.equal(isAllowed(robots, 'x', 'https://example.com/caf%c3%a9?x'), false);
});

test('Content-Signal, Crawl-delay and Sitemap extensions', () => {
  const robots = parseRobots(`# comment
User-agent: Googlebot
User-agent: GPTBot-Search
Content-Signal: search=yes,ai-train=no,use=reference
Crawl-delay: 5
Allow: /

User-agent: GPTBot
Disallow: /

Sitemap: https://example.com/sitemap.xml
Sitemap: javascript:alert(1)
Sitemap: not a url
`);
  assert.deepEqual({ ...policyFor(robots, 'Googlebot').contentSignal }, { search: 'yes', 'ai-train': 'no', use: 'reference' });
  assert.equal(policyFor(robots, 'Googlebot').crawlDelay, 5);
  assert.equal(policyFor(robots, 'GPTBot').contentSignal, null);
  assert.equal(policyFor(robots, 'unknownbot').matched, false);
  assert.equal(isAllowed(robots, 'GPTBot', '/blog/'), false);
  assert.equal(isAllowed(robots, 'GPTBot-Search', '/blog/'), true);
  assert.deepEqual([...robots.sitemaps], ['https://example.com/sitemap.xml']);
  assert.equal(robots.skippedLines, 2);
});

test('RFC 9309 status handling and robots URL', () => {
  assert.equal(isAllowed(robotsFromResponse({ status: 404 }), 'x', '/a'), true);
  assert.equal(isAllowed(robotsFromResponse({ status: 503 }), 'x', '/a'), false);
  assert.equal(isAllowed(robotsFromResponse({ status: 0 }), 'x', '/a'), false);
  assert.equal(isAllowed(robotsFromResponse({ status: 200, text: 'User-agent: *\nDisallow: /a' }), 'x', '/a'), false);
  assert.equal(robotsUrl('https://user:pw@example.com:8443/a/b?c#d'), 'https://example.com:8443/robots.txt');
  assert.throws(() => robotsUrl('ftp://example.com/'), { code: ErrorCodes.CONFIG });
});

test('the site\'s robots.txt shape: search agents allowed, training crawlers refused', () => {
  const robots = parseRobots(`User-agent: Googlebot
User-agent: Claude-SearchBot
Content-Signal: search=yes,ai-train=no,use=reference
Allow: /

User-agent: GPTBot
User-agent: CCBot
User-agent: ClaudeBot
Disallow: /

User-agent: *
Allow: /
Disallow: /admin/
`);
  assert.equal(isAllowed(robots, 'Googlebot', '/posts/hello/'), true);
  assert.equal(isAllowed(robots, 'Claude-SearchBot', '/admin/'), true, 'a named group does not inherit * rules');
  assert.equal(isAllowed(robots, 'CCBot', '/'), false);
  assert.equal(isAllowed(robots, 'SomeBot', '/admin/x'), false);
  assert.equal(isAllowed(robots, 'SomeBot', '/'), true);
});

test('limits: file size, line length, user-agent tokens', () => {
  const big = `User-agent: *\nDisallow: /a\n${'#'.repeat(600 * 1024)}\nDisallow: /b\n`;
  const r = parseRobots(big);
  assert.equal(r.truncated, true);
  assert.equal(isAllowed(r, 'x', '/b'), true, 'rules past 500 KiB are ignored');
  assert.equal(parseRobots(`User-agent: *\nDisallow: /${'x'.repeat(20_000)}\n`).skippedLines, 1);
  for (const ua of ['', '(compatible)', '../x', 'bot.v2', 'a'.repeat(300)]) assert.throws(() => isAllowed(r, ua, '/'), { code: ErrorCodes.CONFIG }, ua);
  assert.throws(() => parseRobots(1), TypeError);
  assert.throws(() => parseRobots('', { maxBytes: 0 }), { code: ErrorCodes.CONFIG });
  const bom = parseRobots('﻿User-agent: *\r\nDisallow: /x\r');
  assert.equal(isAllowed(bom, 'x', '/x'), false);
});

test('fuzz: hostile patterns and paths stay fast', () => {
  const rand = seededRandom(17);
  const t0 = performance.now();
  const evil = parseRobots(`User-agent: *\nDisallow: ${'/*a'.repeat(1300)}b$\n`);
  assert.equal(isAllowed(evil, 'x', `/${'a'.repeat(16_000)}`), true);
  assert.ok(performance.now() - t0 < 2000, `${(performance.now() - t0).toFixed(0)} ms`);
  const corpus = fuzzStrings({ seed: 3, count: 200, maxLength: 1024 });
  for (const s of corpus) {
    const robots = parseRobots(`User-agent: *\nDisallow: ${s}\nAllow: ${corpus[Math.floor(rand() * corpus.length)]}\n${s}`);
    const start = performance.now();
    for (const path of [s, `/${s}`, '/']) {
      try { isAllowed(robots, 'x', path); } catch (e) { assert.ok(e instanceof TypeError || e.code === ErrorCodes.CONFIG, e.message); }
    }
    assert.ok(performance.now() - start < 200);
  }
});
