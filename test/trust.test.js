const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { parseHTML, DOMParser } = require('linkedom');
const core = require('../src/core.js');

const fx = (n) => fs.readFileSync(path.join(__dirname, 'fixtures', n), 'utf8');

test('normalizeDomain: lowercase, wildcard and trailing dot stripped', () => {
  assert.strictEqual(core.normalizeDomain('*.Example.COM'), 'example.com');
  assert.strictEqual(core.normalizeDomain(' example.com. '), 'example.com');
  assert.strictEqual(core.normalizeDomain(''), '');
});

test('matchesList: exact match and subdomains, not suffixes of other labels', () => {
  const list = ['example.com'];
  assert.ok(core.matchesList('example.com', list));
  assert.ok(core.matchesList('www.example.com', list));
  assert.ok(core.matchesList('a.b.example.com', list));
  assert.ok(!core.matchesList('notexample.com', list));
  assert.ok(!core.matchesList('example.com.evil.net', list));
  assert.ok(!core.matchesList('', list));
});

test('trustStatus: unknown by default', () => {
  assert.strictEqual(core.trustStatus('kinozal.tv', { base: { trusted: ['archive.org'], untrusted: [] } }), 'unknown');
  assert.strictEqual(core.trustStatus('kinozal.tv', {}), 'unknown');
});

test('trustStatus: base list marks domains and their subdomains', () => {
  const trust = { base: { trusted: ['archive.org'], untrusted: ['bad.example'] } };
  assert.strictEqual(core.trustStatus('archive.org', trust), 'trusted');
  assert.strictEqual(core.trustStatus('web.archive.org', trust), 'trusted');
  assert.strictEqual(core.trustStatus('bad.example', trust), 'untrusted');
  assert.strictEqual(core.trustStatus('x.bad.example', trust), 'untrusted');
});

test('trustStatus: user list overrides the base list in both directions', () => {
  const trust = {
    base: { trusted: ['archive.org'], untrusted: ['bad.example'] },
    user: { trusted: ['bad.example'], untrusted: ['archive.org'] },
  };
  assert.strictEqual(core.trustStatus('bad.example', trust), 'trusted');
  assert.strictEqual(core.trustStatus('archive.org', trust), 'untrusted');
});

test('trustStatus: user list alone works without a base list', () => {
  const trust = { user: { trusted: ['my.site'], untrusted: ['nope.site'] } };
  assert.strictEqual(core.trustStatus('my.site', trust), 'trusted');
  assert.strictEqual(core.trustStatus('nope.site', trust), 'untrusted');
  assert.strictEqual(core.trustStatus('other.site', trust), 'unknown');
});

test('run: trusted and untrusted domains get a badge', async () => {
  const { document } = parseHTML(fx('serp.html'));
  const storage = { get: async () => null, set: async () => {} };
  const trust = { base: { trusted: ['kinozal.tv'], untrusted: ['nnmclub.to'] }, user: { trusted: [], untrusted: [] } };
  await core.run({
    document,
    location: { href: 'https://www.google.com/search?q=wick' },
    fetchNotice: async () => ({ status: 200, url: 'x', html: fx('notice.html') }),
    storage,
    sleep: async () => {},
    DOMParser,
    trust,
  });
  const block = document.getElementById(core.BLOCK_ID);
  const text = block.textContent;
  assert.ok(text.includes('kinozal.tv'));
  assert.ok(text.includes('доверенный'), 'trusted badge is missing');
  assert.ok(text.includes('недоверенный'), 'untrusted badge is missing');
});

test('run: hideUntrusted removes untrusted domains from the list', async () => {
  const { document } = parseHTML(fx('serp.html'));
  const storage = { get: async () => null, set: async () => {} };
  const trust = { base: { trusted: ['kinozal.tv'], untrusted: ['nnmclub.to', 'rezka-ua.pub'] }, user: { trusted: [], untrusted: [] } };
  await core.run({
    document,
    location: { href: 'https://www.google.com/search?q=wick' },
    fetchNotice: async () => ({ status: 200, url: 'x', html: fx('notice.html') }),
    storage,
    sleep: async () => {},
    DOMParser,
    trust,
    hideUntrusted: true,
  });
  const text = document.getElementById(core.BLOCK_ID).textContent;
  assert.ok(text.includes('kinozal.tv'), 'trusted domain must stay visible');
  assert.ok(!text.includes('nnmclub.to'), 'untrusted domain must be hidden');
  assert.ok(!text.includes('rezka-ua.pub'), 'untrusted domain must be hidden');
});
