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

test('trustStatus: base entries with a source are matched like plain strings', () => {
  const trust = {
    base: {
      sources: { wiki: { title: 'Wiki', url: 'https://example.org/', date: '2026-01-02' } },
      trusted: [{ domain: 'good.example', source: 'wiki' }],
      disputed: [{ domain: 'meh.example', source: 'wiki' }],
      malware: [{ domain: 'bad.example', source: 'wiki' }],
    },
  };
  assert.strictEqual(core.trustStatus('good.example', trust), 'trusted');
  assert.strictEqual(core.trustStatus('sub.good.example', trust), 'trusted');
  assert.strictEqual(core.trustStatus('meh.example', trust), 'disputed');
  assert.strictEqual(core.trustStatus('bad.example', trust), 'malware');
});

test('trustSource: reports the source, its date and the reason of the verdict', () => {
  const trust = {
    base: {
      sources: { wiki: { title: 'r/Piracy Wiki — Unsafe Sites', url: 'https://example.org/', date: '2025-05-24' } },
      trusted: [],
      disputed: [],
      malware: [{ domain: 'bad.example', source: 'wiki', reason: 'Fake clone', note: 'avoided' }],
    },
  };
  const info = core.trustSource('bad.example', trust);
  assert.strictEqual(info.level, 'malware');
  assert.strictEqual(info.title, 'r/Piracy Wiki — Unsafe Sites');
  assert.strictEqual(info.date, '2025-05-24');
  assert.strictEqual(info.reason, 'Fake clone');
  assert.strictEqual(info.note, 'avoided');
});

test('trustSource: unknown domain has no source', () => {
  assert.strictEqual(core.trustSource('nothing.example', { base: { trusted: [] } }), null);
});

test('run: every domain gets a rating badge', async () => {
  const { document } = parseHTML(fx('serp.html'));
  const storage = { get: async () => null, set: async () => {} };
  const trust = { base: { trusted: ['kinozal.tv'], disputed: ['nnmclub.to'], malware: ['rezka-ua.pub'] }, user: { trusted: [], disputed: [], malware: [] } };
  await core.run({
    document,
    language: 'ru',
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

test('run: the badge title shows the source of the verdict', async () => {
  const { document } = parseHTML(fx('serp.html'));
  const storage = { get: async () => null, set: async () => {} };
  const trust = {
    base: {
      sources: { wiki: { title: 'r/Piracy Wiki — Unsafe Sites', url: 'https://example.org/', date: '2025-05-24' } },
      trusted: [{ domain: 'kinozal.tv', source: 'wiki' }],
      disputed: [],
      malware: [{ domain: 'rezka-ua.pub', source: 'wiki', reason: 'Fake clone' }],
    },
    user: { trusted: [], disputed: [], malware: [] },
  };
  await core.run({
    document,
    language: 'ru',
    location: { href: 'https://www.google.com/search?q=wick' },
    fetchNotice: async () => ({ status: 200, url: 'x', html: fx('notice.html') }),
    storage,
    sleep: async () => {},
    DOMParser,
    trust,
  });
  const block = document.getElementById(core.BLOCK_ID);
  const badges = [...block.querySelectorAll('li > span')];
  const bad = badges.find((b) => b.textContent === 'малварь');
  assert.ok(bad, 'malware badge is missing');
  assert.ok(bad.getAttribute('title').includes('r/Piracy Wiki — Unsafe Sites'), 'source title is missing');
  assert.ok(bad.getAttribute('title').includes('2025-05-24'), 'source date is missing');
  assert.ok(bad.getAttribute('title').includes('Fake clone'), 'reason is missing');
});

test('strings: Russian is the default, English is selectable', () => {
  assert.strictEqual(core.strings('').title, 'Сайты, удалённые из выдачи по жалобам DMCA');
  assert.strictEqual(core.strings(undefined).title, 'Сайты, удалённые из выдачи по жалобам DMCA');
  assert.strictEqual(core.strings('en').title, 'Sites removed from results by DMCA complaints');
  assert.strictEqual(core.strings('ru').title, 'Сайты, удалённые из выдачи по жалобам DMCA');
  assert.strictEqual(core.strings('uk').title, 'Сайти, видалені з видачі за скаргами DMCA');
  assert.strictEqual(core.strings('uk-UA').trusted, 'довірений');
});

test('run: the chosen interface language is used for the block', async () => {
  const { document } = parseHTML(fx('serp.html'));
  const storage = { get: async () => null, set: async () => {} };
  await core.run({
    document,
    location: { href: 'https://www.google.com/search?q=wick' },
    fetchNotice: async () => ({ status: 200, url: 'x', html: fx('notice.html') }),
    storage,
    sleep: async () => {},
    DOMParser,
    trust: { base: { trusted: [], disputed: [], malware: [] }, user: { trusted: [], disputed: [], malware: [] } },
    language: 'en',
  });
  const text = document.getElementById(core.BLOCK_ID).textContent;
  assert.ok(text.includes('Sites removed from results by DMCA complaints'), 'English title is missing');
  assert.ok(!text.includes('Сайты, удалённые'), 'Russian title leaked into the English block');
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
