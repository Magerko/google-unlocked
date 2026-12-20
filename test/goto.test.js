const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { parseHTML, DOMParser } = require('linkedom');
const core = require('../src/core.js');

const fx = (n) => fs.readFileSync(path.join(__dirname, 'fixtures', n), 'utf8');
const location = { href: 'https://www.google.com/search?q=%D1%81%D0%BA%D0%B0%D1%87%D0%B0%D1%82%D1%8C+%D0%9E%D0%B4%D0%B8%D1%81%D1%81%D0%B5%D1%8F&hl=ru' };

function makeEnv() {
  const { document, window } = parseHTML(fx('serp-goto.html'));
  const store = new Map();
  const storage = { get: async (k) => store.get(k), set: async (k, v) => { store.set(k, v); } };
  return { document, window, store, storage, location };
}

const base = (env, fetchNotice, extra) => ({
  document: env.document, location: env.location, fetchNotice, storage: env.storage,
  sleep: async () => {}, DOMParser, ...extra,
});

test('findNoticeLinks: Google /goto complaint links, direct links and result links apart', () => {
  const { document } = parseHTML(fx('serp-goto.html'));
  assert.deepStrictEqual(core.findNoticeIds(document), ['34117760']);
  assert.deepStrictEqual(core.findNoticeLinks(document, location), [
    { gotoUrl: 'https://www.google.com/goto?url=CAESTOKEN1&gsessionid=SESSION' },
    { gotoUrl: 'https://www.google.com/goto?url=CAESTOKEN2&gsessionid=SESSION' },
    { id: '34117760' },
  ]);
});

test('findNoticeLinks: foreign origin and unrelated /goto links are ignored', () => {
  const html = '<body><div id="search"><a href="https://example.com/goto?url=X">x</a></div>' +
    '<div><i>See LumenDatabase.org: <a href="https://evil.example/goto?url=X">bad</a> ' +
    '<a href="/goto?noturl=1">nope</a> <a href="/goto?url=OK">ok</a></i></div></body>';
  const { document } = parseHTML(html);
  assert.deepStrictEqual(core.findNoticeLinks(document, location), [
    { gotoUrl: 'https://www.google.com/goto?url=OK' },
  ]);
});

test('findNoticeLinks: the marker may be written with a space', () => {
  const { document } = parseHTML('<body><div><i>Read the complaints at Lumen Database: <a href="/goto?url=OK">Complaint</a></i></div></body>');
  assert.deepStrictEqual(core.findNoticeLinks(document, location), [
    { gotoUrl: 'https://www.google.com/goto?url=OK' },
  ]);
});

test('findNoticeLinks: a Lumen Database mention inside search results is not a notice', () => {
  const html = '<body><div id="search"><div id="rso"><div>' +
    '<span>Lumen Database</span> <a href="/goto?url=RESULT">Result</a></div></div></div>' +
    '<div id="botstuff"><div><i>LumenDatabase.org: <a href="/goto?url=OK">Жалоба</a></i></div></div></body>';
  const { document } = parseHTML(html);
  assert.deepStrictEqual(core.findNoticeLinks(document, location), [
    { gotoUrl: 'https://www.google.com/goto?url=OK' },
  ]);
});

test('parseNoticeIdFromUrl: direct, double-encoded captcha destination and legacy sID', () => {
  assert.strictEqual(core.parseNoticeIdFromUrl('https://lumendatabase.org/notices/86196188'), '86196188');
  assert.strictEqual(core.parseNoticeIdFromUrl('https://lumendatabase.org/captcha_gateway?destination=https%253A%252F%252Flumendatabase.org%252Fnotices%252F86196188%253Fx%253D1'), '86196188');
  assert.strictEqual(core.parseNoticeIdFromUrl('http://www.chillingeffects.org/notice.cgi?sID=15710816'), '15710816');
  assert.strictEqual(core.parseNoticeIdFromUrl('https://lumendatabase.org/notice.cgi?sID=15710816'), '15710816');
  assert.strictEqual(core.parseNoticeIdFromUrl('https://www.google.com/goto?url=CAESTOKEN'), null);
  assert.strictEqual(core.parseNoticeIdFromUrl('https://example.com/notices/123'), null);
  assert.strictEqual(core.parseNoticeIdFromUrl('https://example.com/captcha_gateway?destination=https%3A%2F%2Fexample.com%2Fnotices%2F123'), null);
  assert.strictEqual(core.parseNoticeIdFromUrl(''), null);
});

test('run: /goto complaint links are resolved and shown', async () => {
  const env = makeEnv();
  const calls = [];
  const fetchNotice = async (id, opts) => {
    calls.push({ id, gotoUrl: opts && opts.gotoUrl });
    if (opts && opts.gotoUrl) {
      const resolved = opts.gotoUrl.includes('TOKEN1') ? '86196188' : '104137710';
      return { status: 200, url: 'https://lumendatabase.org/notices/' + resolved, html: fx('notice.html'), id: resolved };
    }
    return { status: 200, url: 'https://lumendatabase.org/notices/' + id, html: fx('notice.html'), id };
  };
  const ctl = await core.run(base(env, fetchNotice, { language: 'ru' }));
  assert.strictEqual(ctl.status, 'done');
  assert.deepStrictEqual(calls, [
    { id: 'goto:https://www.google.com/goto?url=CAESTOKEN1&gsessionid=SESSION', gotoUrl: 'https://www.google.com/goto?url=CAESTOKEN1&gsessionid=SESSION' },
    { id: 'goto:https://www.google.com/goto?url=CAESTOKEN2&gsessionid=SESSION', gotoUrl: 'https://www.google.com/goto?url=CAESTOKEN2&gsessionid=SESSION' },
    { id: '34117760', gotoUrl: undefined },
  ]);
  const block = env.document.getElementById(core.BLOCK_ID);
  assert.match(block.textContent, /Загружено 3 из 3 жалоб/);
  const links = [...block.querySelectorAll('a')].filter((a) => a.textContent.startsWith('#'));
  assert.deepStrictEqual(links.map((a) => [a.textContent, a.getAttribute('href')]), [
    ['#86196188', 'https://lumendatabase.org/notices/86196188'],
    ['#104137710', 'https://lumendatabase.org/notices/104137710'],
    ['#34117760', 'https://lumendatabase.org/notices/34117760'],
  ]);
});

test('run: /goto gate keeps the resolved id and retries through the normal notice path', async () => {
  const env = makeEnv();
  const calls = [];
  let gated = true;
  const fetchNotice = async (id, opts) => {
    calls.push({ id, gotoUrl: opts && opts.gotoUrl });
    if (gated) return { status: 403, url: 'https://lumendatabase.org/captcha_gateway', html: '', id: '86196188' };
    return { status: 200, url: 'https://lumendatabase.org/notices/' + (id || 'x'), html: fx('notice.html'), id: id };
  };
  const opened = [];
  const ctl = await core.run(base(env, fetchNotice, { language: 'en', openWindow: (u) => opened.push(u) }));
  assert.strictEqual(ctl.status, 'gate');
  assert.strictEqual(calls.length, 1);
  assert.ok(calls[0].gotoUrl);
  const block = env.document.getElementById(core.BLOCK_ID);
  assert.match(block.textContent, /#86196188/);
  [...block.querySelectorAll('button')].find((b) => b.textContent === 'Open Lumen').click();
  assert.deepStrictEqual(opened, ['https://lumendatabase.org/notices/86196188']);
  gated = false;
  env.document.dispatchEvent(new env.window.Event('google-unlocked:retry'));
  await new Promise((r) => setTimeout(r, 50));
  assert.strictEqual(ctl.status, 'done');
  assert.strictEqual(calls[1].id, '86196188');
  assert.strictEqual(calls[1].gotoUrl, undefined);
  assert.ok(calls[2].gotoUrl);
});

test('run: two /goto links to the same complaint are counted and shown once', async () => {
  const env = makeEnv();
  const fetchNotice = async (id, opts) => {
    if (opts && opts.gotoUrl) return { status: 200, url: 'https://lumendatabase.org/notices/86196188', html: fx('notice.html'), id: '86196188' };
    return { status: 200, url: 'u', html: fx('notice.html'), id };
  };
  await core.run(base(env, fetchNotice, { language: 'en' }));
  const block = env.document.getElementById(core.BLOCK_ID);
  assert.match(block.textContent, /Loaded 2 of 2 complaints/);
  const row = [...block.querySelectorAll('li')].find((li) => li.textContent.startsWith('kinozal.tv'));
  assert.match(row.textContent, /44 URLs/);
  const noticeLinks = [...block.querySelectorAll('a')].filter((a) => a.getAttribute('href').startsWith('https://lumendatabase.org/notices/'));
  assert.strictEqual(noticeLinks.filter((a) => a.textContent.startsWith('#86196188')).length, 1);
  assert.strictEqual(noticeLinks.filter((a) => a.textContent.startsWith('#34117760')).length, 1);
});

test('run: a /goto resolve failure is marked and not cached under the redirect url', async () => {
  const env = makeEnv();
  const fetchNotice = async (id, opts) => {
    if (opts && opts.gotoUrl) return { status: 404, url: 'http://www.chillingeffects.org/notice.cgi?sID=15710816', html: '' };
    return { status: 200, url: 'u', html: fx('notice.html'), id };
  };
  const warns = [];
  const origWarn = console.warn;
  console.warn = (...a) => warns.push(a.join(' '));
  try {
    await core.run(base(env, fetchNotice, { language: 'en' }));
  } finally {
    console.warn = origWarn;
  }
  const block = env.document.getElementById(core.BLOCK_ID);
  assert.match(block.textContent, /Unavailable: 2/);
  assert.ok(![...env.store.keys()].some((k) => k.includes('goto')));
});

test('run: a /goto 200 that does not reach Lumen stays retryable', async () => {
  const env = makeEnv();
  let fixed = false;
  const fetchNotice = async (id, opts) => {
    if (opts && opts.gotoUrl) {
      if (!fixed) return { status: 200, url: 'https://www.google.com/sorry/index?continue=x', html: '<html>Google</html>' };
      const resolved = opts.gotoUrl.includes('TOKEN1') ? '86196188' : '104137710';
      return { status: 200, url: 'https://lumendatabase.org/notices/' + resolved, html: fx('notice.html'), id: resolved };
    }
    return { status: 200, url: 'https://lumendatabase.org/notices/' + id, html: fx('notice.html'), id };
  };
  const ctl = await core.run(base(env, fetchNotice, { language: 'en' }));
  const block = env.document.getElementById(core.BLOCK_ID);
  assert.strictEqual(ctl.status, 'done');
  assert.match(block.textContent, /Loaded 1 of 3/);
  assert.match(block.textContent, /Failed to load: 2/);
  const retry = [...block.querySelectorAll('button')].find((b) => b.textContent === 'Retry');
  assert.ok(retry);
  fixed = true;
  retry.click();
  await new Promise((r) => setTimeout(r, 50));
  assert.strictEqual(ctl.status, 'done');
  assert.match(block.textContent, /Loaded 3 of 3/);
  assert.doesNotMatch(block.textContent, /Failed to load/);
});

test('run: an empty /goto notice is shown but not cached', async () => {
  const env = makeEnv();
  const fetchNotice = async (id, opts) => {
    if (opts && opts.gotoUrl) {
      return { status: 200, url: 'https://lumendatabase.org/notices/86196188', html: '<html><body>empty</body></html>', id: '86196188' };
    }
    return { status: 200, url: 'https://lumendatabase.org/notices/' + id, html: fx('notice.html'), id };
  };
  await core.run(base(env, fetchNotice, { language: 'en' }));
  assert.ok(![...env.store.keys()].some((k) => k.includes('86196188')));
  assert.ok([...env.store.keys()].some((k) => k.includes('34117760')));
});
