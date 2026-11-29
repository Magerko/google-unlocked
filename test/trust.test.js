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

test('trustStatus: unverified by default', () => {
  assert.strictEqual(core.trustStatus('kinozal.tv', { base: { trusted: ['archive.org'], disputed: [], malware: [] } }), 'unverified');
  assert.strictEqual(core.trustStatus('kinozal.tv', {}), 'unverified');
});

test('trustStatus: base list marks domains and their subdomains', () => {
  const trust = { base: { trusted: ['archive.org'], disputed: ['dubious.org'], malware: ['bad.example'] } };
  assert.strictEqual(core.trustStatus('archive.org', trust), 'trusted');
  assert.strictEqual(core.trustStatus('web.archive.org', trust), 'trusted');
  assert.strictEqual(core.trustStatus('dubious.org', trust), 'disputed');
  assert.strictEqual(core.trustStatus('bad.example', trust), 'malware');
  assert.strictEqual(core.trustStatus('x.bad.example', trust), 'malware');
});

test('trustStatus: user list overrides the base list in both directions', () => {
  const trust = {
    base: { trusted: ['archive.org'], disputed: [], malware: ['bad.example'] },
    user: { trusted: ['bad.example'], disputed: ['archive.org'], malware: [] },
  };
  assert.strictEqual(core.trustStatus('bad.example', trust), 'trusted');
  assert.strictEqual(core.trustStatus('archive.org', trust), 'disputed');
});

test('trustStatus: user list alone works without a base list', () => {
  const trust = { user: { trusted: ['my.site'], disputed: ['meh.site'], malware: ['nope.site'] } };
  assert.strictEqual(core.trustStatus('my.site', trust), 'trusted');
  assert.strictEqual(core.trustStatus('meh.site', trust), 'disputed');
  assert.strictEqual(core.trustStatus('nope.site', trust), 'malware');
  assert.strictEqual(core.trustStatus('other.site', trust), 'unverified');
});

test('trustStatus: the more dangerous mark wins inside one source', () => {
  const trust = { user: { trusted: ['both.com'], disputed: ['both.com'], malware: ['both.com'] } };
  assert.strictEqual(core.trustStatus('both.com', trust), 'malware');
});

test('run: every domain gets a rating badge', async () => {
  const { document } = parseHTML(fx('serp.html'));
  const storage = { get: async () => null, set: async () => {} };
  const trust = { base: { trusted: ['kinozal.tv'], disputed: ['nnmclub.to'], malware: ['rezka-ua.pub'] }, user: { trusted: [], disputed: [], malware: [] } };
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
  assert.ok(text.includes('доверенный'), 'trusted badge is missing');
  assert.ok(text.includes('спорный'), 'disputed badge is missing');
  assert.ok(text.includes('малварь'), 'malware badge is missing');
});

test('run: results are sorted by rating, safest first', async () => {
  const { document } = parseHTML(fx('serp.html'));
  const storage = { get: async () => null, set: async () => {} };
  const trust = { base: { trusted: ['rezka-ua.pub'], disputed: ['nnmclub.to'], malware: ['1337x.unblockninja.com'] }, user: { trusted: [], disputed: [], malware: [] } };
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
  const domains = [...block.querySelectorAll('li > a:first-child')].map((a) => a.textContent);
  assert.deepStrictEqual(domains, ['rezka-ua.pub', 'kinozal.tv', 'nnmclub.to', '1337x.unblockninja.com']);
});

test('run: hideUnsafe removes disputed and malware domains', async () => {
  const { document } = parseHTML(fx('serp.html'));
  const storage = { get: async () => null, set: async () => {} };
  const trust = { base: { trusted: ['kinozal.tv'], disputed: ['nnmclub.to'], malware: ['rezka-ua.pub'] }, user: { trusted: [], disputed: [], malware: [] } };
  await core.run({
    document,
    location: { href: 'https://www.google.com/search?q=wick' },
    fetchNotice: async () => ({ status: 200, url: 'x', html: fx('notice.html') }),
    storage,
    sleep: async () => {},
    DOMParser,
    trust,
    hideUnsafe: true,
  });
  const text = document.getElementById(core.BLOCK_ID).textContent;
  assert.ok(text.includes('kinozal.tv'), 'trusted domain must stay visible');
  assert.ok(!text.includes('nnmclub.to'), 'disputed domain must be hidden');
  assert.ok(!text.includes('rezka-ua.pub'), 'malware domain must be hidden');
});
