const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const core = require('../src/core.js');

const base = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'src', 'trusted-sites.json'), 'utf8'));
const DOMAIN_RE = /^(\*\.)?[\p{L}\p{N}]([\p{L}\p{N}-]*[\p{L}\p{N}])?(\.[\p{L}\p{N}]([\p{L}\p{N}-]*[\p{L}\p{N}])?)+$/u;

test('base list: every level holds entries with a known source', () => {
  for (const level of ['trusted', 'disputed', 'malware']) {
    assert.ok(Array.isArray(base[level]), level + ' must be an array');
    assert.ok(base[level].length > 0, level + ' must not be empty');
    for (const entry of base[level]) {
      assert.ok(entry.domain, level + ' entry needs a domain');
      assert.ok(entry.source, level + ' entry needs a source');
      assert.ok(base.sources[entry.source], level + ' entry points at an unknown source: ' + entry.source);
    }
  }
});

test('base list: every source keeps a title, an url and a date', () => {
  for (const [id, src] of Object.entries(base.sources)) {
    assert.ok(src.title, id + ' needs a title');
    assert.ok(src.url, id + ' needs an url');
    assert.match(src.date, /^\d{4}-\d{2}-\d{2}$/, id + ' needs an ISO date');
  }
});

test('base list: domains are valid and unique inside a level', () => {
  for (const level of ['trusted', 'disputed', 'malware']) {
    const seen = new Set();
    for (const entry of base[level]) {
      assert.match(entry.domain, DOMAIN_RE, 'invalid domain: ' + entry.domain);
      assert.strictEqual(entry.domain, entry.domain.toLowerCase(), 'domain must be lowercase: ' + entry.domain);
      assert.ok(!seen.has(entry.domain), 'duplicate domain in ' + level + ': ' + entry.domain);
      seen.add(entry.domain);
    }
  }
});

test('base list: a domain is never trusted and dangerous at the same time', () => {
  const trusted = new Set(base.trusted.map((e) => e.domain));
  for (const entry of base.disputed) assert.ok(!trusted.has(entry.domain), entry.domain + ' is both trusted and disputed');
  for (const entry of base.malware) {
    assert.ok(!trusted.has(entry.domain), entry.domain + ' is both trusted and malware');
    for (const d of base.disputed) assert.ok(d.domain !== entry.domain, entry.domain + ' is both disputed and malware');
  }
});

test('base list: dangerous entries explain why', () => {
  for (const entry of [...base.disputed, ...base.malware]) {
    assert.ok(entry.reason, entry.domain + ' needs a reason');
  }
});

test('base list: the matcher accepts every entry', () => {
  for (const level of ['trusted', 'disputed', 'malware']) {
    for (const entry of base[level]) assert.deepStrictEqual(core.parseDomainList([entry.domain]).domains, [entry.domain]);
  }
});

test('base list: no brands, every source is in use', () => {
  assert.ok(!('brands' in base));
  const used = new Set([...base.trusted, ...base.disputed, ...base.malware].map((e) => e.source));
  assert.deepStrictEqual(Object.keys(base.sources).filter((id) => !used.has(id)), []);
});
