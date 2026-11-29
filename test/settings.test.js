const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { parseHTML } = require('linkedom');
const core = require('../src/core.js');

const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const tick = () => new Promise((r) => setTimeout(r, 10));

async function runContent(get) {
  const runs = [];
  vm.runInNewContext(read('extension/content.js'), {
    chrome: { runtime: { onMessage: { addListener() {} } }, storage: { local: { get } } },
    GoogleUnlocked: { ...core, run: (o) => runs.push(o) },
    document: {}, location: {}, console: { warn() {} },
  });
  await tick();
  return runs;
}

async function runGlue(getValue) {
  const runs = [];
  const menu = [];
  const stored = {};
  let reloads = 0;
  vm.runInNewContext(read('userscript/glue.js'), {
    GM_getValue: getValue,
    GM_setValue: (k, v) => { stored[k] = v; },
    GM_registerMenuCommand: (label, fn) => menu.push({ label, fn }),
    GoogleUnlocked: { ...core, run: (o) => runs.push(o) },
    document: {}, location: { reload: () => reloads++ }, console: { warn() {} },
  });
  await tick();
  return { runs, menu, stored, reloads: () => reloads };
}

const assertDefaults = (runs) => {
  assert.strictEqual(runs.length, 1);
  assert.strictEqual(runs[0].trust.base, core.TRUSTED_BASE);
  assert.deepStrictEqual(runs[0].trust.user, { trusted: [], disputed: [], malware: [] });
  assert.strictEqual(runs[0].hideUnsafe, false);
  assert.strictEqual(runs[0].language, undefined);
};

test('content: a storage failure still starts the block with the base list', async () => {
  assertDefaults(await runContent(async () => { throw new Error('boom'); }));
  assertDefaults(await runContent(() => { throw new Error('boom'); }));
});

test('content: broken stored values fall back to the defaults', async () => {
  assertDefaults(await runContent(async () => ({ userTrusted: 'example.com', userDisputed: { length: 1 }, userMalware: 7, hideUnsafe: 'yes', lang: 'auto' })));
  assertDefaults(await runContent(async () => undefined));
});

test('content: stored settings are passed on, old list values are normalized', async () => {
  const [o] = await runContent(async () => ({ userTrusted: ['https://WWW.Good.example/path', 'com', 5, null], hideUnsafe: true, lang: 'uk' }));
  assert.deepStrictEqual(o.trust.user.trusted, ['good.example']);
  assert.strictEqual(o.hideUnsafe, true);
  assert.strictEqual(o.language, 'uk');
});

test('userscript: a storage failure still starts the block and the menu', async () => {
  const { runs, menu } = await runGlue(() => { throw new Error('boom'); });
  assertDefaults(runs);
  assert.strictEqual(menu.length, 5);
});

test('userscript: the menu offers Auto and marks the current language', async () => {
  const auto = await runGlue(() => undefined);
  assert.deepStrictEqual(auto.menu.filter((m) => m.label.startsWith('✓')).map((m) => m.label), ['✓ Language / Мова / Язык: Авто / Auto']);
  const en = await runGlue((k) => (k === 'lang' ? 'en' : undefined));
  assert.strictEqual(en.runs[0].language, 'en');
  assert.ok(en.menu.find((m) => m.label === '✓ Language / Мова / Язык: English'));
  await en.menu.find((m) => m.label.endsWith('Авто / Auto')).fn();
  assert.strictEqual(en.stored.lang, 'auto');
  assert.strictEqual(en.reloads(), 1);
});

async function openOptions(stored, navigatorLanguage = 'de-DE', sendMessage) {
  const { document, window } = parseHTML(read('extension/options.html'));
  // linkedom has no form state, so I keep the value as a plain property.
  for (const id of ['lang', 'token', 'trusted', 'disputed', 'malware']) {
    Object.defineProperty(document.getElementById(id), 'value', { value: '', writable: true });
  }
  const local = {
    get: async (keys) => Object.fromEntries([].concat(keys).filter((k) => k in stored).map((k) => [k, stored[k]])),
    set: async (o) => { Object.assign(stored, JSON.parse(JSON.stringify(o))); },
  };
  vm.runInNewContext(read('extension/options.js'), {
    chrome: { runtime: { id: 'test-id', sendMessage }, storage: { local } },
    GoogleUnlocked: core, document, navigator: { language: navigatorLanguage }, console,
  });
  await tick();
  const $ = (id) => document.getElementById(id);
  return { $, fire: async (id, type) => { $(id).dispatchEvent(new window.Event(type)); await tick(); } };
}

test('options: core.js is loaded before options.js', () => {
  assert.match(read('extension/options.html'), /<script src="core\.js"><\/script>\s*<script src="options\.js">/);
});

test('options: Auto is the default and follows the browser, English is the fallback', async () => {
  for (const [browser, label] of [['ru-RU', 'Язык интерфейса'], ['uk', 'Мова інтерфейсу'], ['en-GB', 'Interface language'], ['de', 'Interface language']]) {
    const { $ } = await openOptions({}, browser);
    assert.strictEqual($('lang').value, 'auto');
    assert.strictEqual($('lang-label').textContent, label);
  }
});

test('options: an explicit choice wins over the browser, Auto can be restored', async () => {
  const stored = { lang: 'uk' };
  const { $, fire } = await openOptions(stored, 'ru-RU');
  assert.strictEqual($('lang').value, 'uk');
  assert.strictEqual($('save').textContent, 'Зберегти');
  $('lang').value = 'auto';
  await fire('lang', 'change');
  assert.strictEqual(stored.lang, 'auto');
  assert.strictEqual($('save').textContent, 'Сохранить');
});

test('options: every language has every string', () => {
  const src = read('extension/options.js');
  const I18N = vm.runInNewContext('(' + /const I18N = (\{[\s\S]*?\n  \});/.exec(src)[1] + ')');
  const keys = Object.keys(I18N.ru).sort();
  for (const code of ['uk', 'en']) assert.deepStrictEqual(Object.keys(I18N[code]).sort(), keys, code);
});

test('options: saved entries are normalized, rejected ones are shown and kept in the field', async () => {
  const stored = { lang: 'en' };
  const { $, fire } = await openOptions(stored);
  $('trusted').value = 'https://www.Good.example:8080/a?b#c\nco.uk, com';
  $('malware').value = 'плохой.рф';
  await fire('save-trust', 'click');
  assert.deepStrictEqual(stored.userTrusted, ['good.example']);
  assert.deepStrictEqual(stored.userMalware, [core.normalizeDomain('плохой.рф')]);
  assert.match($('trust-status').textContent, /^Saved\. Not saved.*: co\.uk, com$/);
  assert.strictEqual($('trusted').value, 'good.example\nco.uk\ncom');
});

test('options: old stored entries are normalized on load and bad ones are reported', async () => {
  const { $ } = await openOptions({ lang: 'ru', userTrusted: ['http://Old.example/x', 'localhost'], userDisputed: 'not a list' });
  assert.strictEqual($('trusted').value, 'old.example\nlocalhost');
  assert.strictEqual($('disputed').value, '');
  assert.match($('trust-status').textContent, /Не учитываются.*: localhost$/);
});

test('options: a missing native host gets a clear message, other errors stay as they are', async () => {
  for (const [lang, expected] of [['ru', /не установлено\. Это необязательно.*руками/], ['uk', /не встановлено\. Це необов’язково.*вручну/], ['en', /not installed\. It is optional.*by hand/]]) {
    const { $, fire } = await openOptions({ lang }, 'de', async () => ({ error: 'Specified native messaging host not found.', notInstalled: true }));
    await fire('test-models', 'click');
    assert.match($('model-status').textContent, expected);
  }
  const { $, fire } = await openOptions({ lang: 'en' }, 'de', async () => ({ error: 'Native host has exited.' }));
  await fire('test-models', 'click');
  assert.strictEqual($('model-status').textContent, 'Native host has exited.');
});
