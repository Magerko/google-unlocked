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

test('normalizeDomain: scheme, www, port, path, punycode', () => {
  for (const [input, expected] of [
    ['https://www.Example.com:8080/a/b?c#d', 'example.com'],
    ['//example.com/x', 'example.com'],
    ['www.example.co.uk', 'example.co.uk'],
    ['example.com:443', 'example.com'],
    ['Пример.РФ', 'xn--e1afmkfd.xn--p1ai'],
    ['*.пример.рф', 'xn--e1afmkfd.xn--p1ai'],
    // Stripping these would leave a whole registry zone.
    ['www.co.uk', 'www.co.uk'],
    ['www.com', 'www.com'],
    ['foo.github.io', 'foo.github.io'],
    ['a'.repeat(63) + '.com', 'a'.repeat(63) + '.com'],
    ['a'.repeat(64) + '.com', ''],
    [('a'.repeat(49) + '.').repeat(5) + 'com', ('a'.repeat(49) + '.').repeat(5) + 'com'],
    [('a'.repeat(49) + '.').repeat(5) + 'comm', ''],
    ['-a.com', ''], ['a-.com', ''], ['a.-b.com', ''], ['a_b.com', ''], ['_dmarc.example.com', ''],
    ['192.168.0.1', ''], ['http://192.168.0.1:80/x', ''], ['0x7f.1', ''],
    ['1.5', ''], ['5', ''], ['localhost', ''], ['user@example.com', ''], ['javascript:alert(1)', ''],
    ['ftp://example.com', ''], ['not a domain', ''], ['[::1]', ''], [null, ''], [{}, ''], [5, ''],
  ]) assert.strictEqual(core.normalizeDomain(input), expected, String(input));
});

test('parseDomainList: rejects dotless names and registry zones, removes duplicates', () => {
  assert.deepStrictEqual(core.parseDomainList('example.com, https://www.example.com/x\ncom co.uk *.com.ua localhost'), {
    domains: ['example.com'],
    rejected: ['com', 'co.uk', '*.com.ua', 'localhost'],
  });
  assert.deepStrictEqual(core.parseDomainList(undefined), { domains: [], rejected: [] });
});

test('parseDomainList: a hosting suffix is rejected, a concrete subdomain is kept', () => {
  const suffixes = ['github.io', 'pages.dev', 'vercel.app', 'netlify.app', 'blogspot.com', 'web.app', 'workers.dev'];
  assert.deepStrictEqual(core.parseDomainList([...suffixes, 'foo.github.io']).rejected, suffixes);
  assert.ok(core.parseDomainList(['foo.github.io']).domains.includes('foo.github.io'));
  const trust = { user: { trusted: ['github.io', 'foo.github.io'] } };
  assert.strictEqual(core.trustStatus('foo.github.io', trust), 'trusted');
  assert.strictEqual(core.trustStatus('bar.github.io', trust), 'unverified');
});

test('trustStatus: raw user entries and complaint domains are brought to one form', () => {
  const trust = { user: { trusted: ['https://WWW.Good.example/x', 'co.uk', 'com'], disputed: [], malware: ['плохой.рф'] } };
  assert.strictEqual(core.trustStatus('www.good.example', trust), 'trusted');
  assert.strictEqual(core.trustStatus('*.good.example', trust), 'trusted');
  assert.strictEqual(core.trustStatus('плохой.рф', trust), 'malware');
  assert.strictEqual(core.trustStatus(core.normalizeDomain('sub.плохой.рф'), trust), 'malware');
  assert.strictEqual(core.trustStatus('any.co.uk', trust), 'unverified');
  assert.strictEqual(core.trustStatus('any.com', trust), 'unverified');
});

test('trustStatus: a dangerous parent beats a safe subdomain in one source, the user list beats both', () => {
  const list = { trusted: ['safe.bad.example'], disputed: [], malware: ['bad.example'] };
  assert.strictEqual(core.trustStatus('safe.bad.example', { base: list }), 'malware');
  assert.strictEqual(core.trustStatus('safe.bad.example', { base: list, user: { trusted: ['bad.example'] } }), 'trusted');
});

test('trustStatus: the base is read once, not on every lookup', () => {
  let reads = 0;
  const trusted = Array.from({ length: 50 }, (_, i) => ({ get domain() { reads++; return `site${i}.example`; } }));
  const trust = { base: { trusted } };
  for (let i = 0; i < 20; i++) assert.strictEqual(core.trustStatus(`www.site${i}.example`, trust), 'trusted');
  assert.strictEqual(reads, 50);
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
  assert.ok(text.includes('в списке сообщества'), 'trusted badge is missing');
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

test('strings: English is the fallback, the green badge never claims trust', () => {
  assert.strictEqual(core.strings('').title, 'Sites removed from results by DMCA complaints');
  assert.strictEqual(core.strings(undefined).title, 'Sites removed from results by DMCA complaints');
  assert.strictEqual(core.strings('ru').trusted, 'в списке сообщества');
  assert.strictEqual(core.strings('uk').trusted, 'у списку спільноти');
  assert.strictEqual(core.strings('en').trusted, 'community-listed');
  assert.strictEqual(core.strings('en').title, 'Sites removed from results by DMCA complaints');
  assert.strictEqual(core.strings('ru').title, 'Сайты, удалённые из выдачи по жалобам DMCA');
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

test('run: hideUnsafe tells how many domains are hidden in every language', async () => {
  const some = { trusted: [], disputed: ['nnmclub.to'], malware: ['rezka-ua.pub'] };
  const all = { trusted: [], disputed: ['nnmclub.to', 'kinozal.tv'], malware: ['rezka-ua.pub', 'unblockninja.com'] };
  for (const [language, base, hideUnsafe, expected] of [
    ['ru', some, true, 'скрыто: 2'],
    ['uk', some, true, 'приховано: 2'],
    ['en', all, true, 'hidden: 4'],
    ['en', all, false, null],
  ]) {
    const { document } = parseHTML(fx('serp.html'));
    await core.run({
      document,
      location: { href: 'https://www.google.com/search?q=wick' },
      fetchNotice: async () => ({ status: 200, url: 'x', html: fx('notice.html') }),
      storage: { get: async () => null, set: async () => {} },
      sleep: async () => {},
      DOMParser,
      trust: { base },
      hideUnsafe,
      language,
    });
    const text = document.getElementById(core.BLOCK_ID).textContent;
    if (expected) assert.ok(text.includes(expected), text);
    else assert.ok(!text.includes('hidden:'), text);
  }
});

test('run: only the trusted badge of a user entry has its own text', async () => {
  for (const [language, own, community, disputed] of [
    ['ru', 'в вашем списке', 'в списке сообщества', 'спорный'],
    ['uk', 'у вашому списку', 'у списку спільноти', 'спірний'],
    ['en', 'in your list', 'community-listed', 'disputed'],
  ]) {
    const { document } = parseHTML(fx('serp.html'));
    await core.run({
      document,
      location: { href: 'https://www.google.com/search?q=wick' },
      fetchNotice: async () => ({ status: 200, url: 'x', html: fx('notice.html') }),
      storage: { get: async () => null, set: async () => {} },
      sleep: async () => {},
      DOMParser,
      trust: { base: { trusted: ['rezka-ua.pub'] }, user: { trusted: ['kinozal.tv'], disputed: ['nnmclub.to'] } },
      language,
    });
    const badge = (domain) => [...document.querySelectorAll('li')].find((li) => li.querySelector('a').textContent === domain).querySelector('span');
    assert.strictEqual(badge('kinozal.tv').textContent, own);
    assert.strictEqual(badge('kinozal.tv').getAttribute('title'), core.strings(language).userSource);
    assert.strictEqual(badge('rezka-ua.pub').textContent, community);
    assert.strictEqual(badge('nnmclub.to').textContent, disputed);
  }
});

test('run: with hideUnsafe the button number equals the rows, hidden domains never appear', async () => {
  const { document } = parseHTML('<body><div id="botstuff"></div><a href="https://lumendatabase.org/notices/1">x</a></body>');
  const domains = Array.from({ length: 44 }, (_, i) => `site${i}.example`);
  // Researcher-token data: every row can also unfold a nested list of URLs.
  const json = { dmca: { works: [{ infringing_urls: domains.flatMap((d) => [`https://${d}/a`, `https://${d}/b`]) }] } };
  await core.run({
    document,
    location: { href: 'https://www.google.com/search?q=wick' },
    fetchNotice: async () => ({ status: 200, url: 'x', json }),
    storage: { get: async () => null, set: async () => {} },
    sleep: async () => {},
    DOMParser,
    trust: { base: { disputed: ['site3.example', 'site7.example'], malware: ['site9.example'] } },
    hideUnsafe: true,
    language: 'en',
  });
  const block = document.getElementById(core.BLOCK_ID);
  const rows = () => [...[...block.children].find((c) => c.tagName === 'UL').children];
  const press = (label) => [...block.querySelectorAll('button')].find((b) => b.textContent === label).click();
  assert.strictEqual(rows().length, 30);
  press('Show all (41)');
  press('2 URLs');
  assert.strictEqual(rows().length, 41);
  assert.strictEqual(new Set(rows().map((li) => li.querySelector('a').textContent)).size, 41);
  for (const hidden of ['site3.example', 'site7.example', 'site9.example']) assert.ok(!block.textContent.includes(hidden));
  assert.ok(block.textContent.includes('hidden: 3'));
  press('Show less');
  assert.strictEqual(rows().length, 30);
});
