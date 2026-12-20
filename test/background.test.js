const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const core = require('../src/core.js');

const LUMEN = 'https://lumendatabase.org/';
const GOOGLE = 'https://www.google.com/search?q=test';
const SENDER = { tab: { id: 7, windowId: 1, index: 0, url: GOOGLE }, url: GOOGLE };

function storageArea(map) {
  return {
    async get(keys) {
      if (keys == null) return Object.fromEntries(map);
      if (typeof keys === 'string') return map.has(keys) ? { [keys]: map.get(keys) } : {};
      if (Array.isArray(keys)) return Object.fromEntries(keys.filter((k) => map.has(k)).map((k) => [k, map.get(k)]));
      return { ...keys, ...Object.fromEntries([...map].filter(([k]) => k in keys)) };
    },
    async set(obj) {
      for (const [k, v] of Object.entries(obj)) map.set(k, v);
    },
  };
}

function makeEnv() {
  const tabs = [];
  const updates = [];
  const targets = new Map();
  const listeners = { updated: [], removed: [], message: [] };
  const local = new Map();
  const session = new Map();
  let nextId = 1;

  const emit = (type, ...args) => {
    for (const fn of listeners[type].slice()) fn(...args);
  };

  const chrome = {
    storage: { local: storageArea(local), session: storageArea(session) },
    tabs: {
      async get(id) {
        const tab = tabs.find((t) => t.id === id);
        if (!tab) throw new Error('no tab');
        return { ...tab };
      },
      async query({ url } = {}) {
        const prefix = (url || '').replace(/\*$/, '');
        return tabs.filter((t) => t.url.startsWith(prefix)).map((t) => ({ ...t }));
      },
      async create(props) {
        const tab = { id: nextId++, url: props.url, status: 'complete', active: false, windowId: 1, index: 0, title: 'Lumen', html: '<html></html>' };
        tabs.push(tab);
        return { ...tab };
      },
      async update(id, props) {
        updates.push({ id, props });
        const tab = tabs.find((t) => t.id === id);
        if (!tab) throw new Error('no tab');
        if (!props.url) return { ...tab };
        tab.url = props.url;
        tab.status = 'loading';
        emit('updated', id, { status: 'loading' }, { ...tab });
        setImmediate(() => {
          const target = targets.get(props.url);
          if (target) {
            tab.url = target.url;
            tab.html = target.html;
            tab.title = target.title || 'Lumen notice';
          } else {
            tab.html = '<html></html>';
            tab.title = 'Lumen notice';
          }
          tab.status = 'complete';
          emit('updated', id, { status: 'complete' }, { ...tab });
        });
        return { ...tab };
      },
      async remove(id) {
        const at = tabs.findIndex((t) => t.id === id);
        if (at !== -1) {
          tabs.splice(at, 1);
          emit('removed', id);
        }
      },
      async sendMessage() {},
      onUpdated: {
        addListener(fn) { listeners.updated.push(fn); },
        removeListener(fn) { const i = listeners.updated.indexOf(fn); if (i !== -1) listeners.updated.splice(i, 1); },
      },
      onRemoved: {
        addListener(fn) { listeners.removed.push(fn); },
        removeListener(fn) { const i = listeners.removed.indexOf(fn); if (i !== -1) listeners.removed.splice(i, 1); },
      },
    },
    scripting: {
      async executeScript({ target, func, args }) {
        const tab = tabs.find((t) => t.id === target.tabId);
        if (!tab) throw new Error('no tab');
        const source = String(func);
        if (source.includes('document.title')) return [{ result: tab.title }];
        if (source.includes("fetch('/notices/'")) {
          const id = args && args[0];
          return [{ result: { status: 200, url: LUMEN + 'notices/' + id, html: tab.html } }];
        }
        return [{ result: tab.html || '<html></html>' }];
      },
    },
    runtime: { onMessage: { addListener(fn) { listeners.message.push(fn); } } },
    windows: { async update() {} },
  };

  const context = {
    chrome,
    console: { log() {}, warn() {}, error() {} },
    URL,
    Promise,
    setTimeout: (fn, ms, ...args) => {
      const timer = setTimeout(fn, ms, ...args);
      if (ms >= 5000) timer.unref();
      return timer;
    },
    clearTimeout,
  };
  context.globalThis = context;
  context.GoogleUnlocked = core;
  vm.createContext(context);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'extension', 'background.js'), 'utf8'), context, { filename: 'background.js' });

  return { tabs, updates, targets, listeners, local, session };
}

function plain(value) {
  return value === undefined ? undefined : JSON.parse(JSON.stringify(value));
}

function send(env, msg, sender = SENDER) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('background response timed out')), 3000);
    const done = (value) => {
      clearTimeout(timer);
      resolve(plain(value));
    };
    const ret = env.listeners.message[0](msg, sender, done);
    if (ret === false) done(undefined);
  });
}

test('background: an unsolved captcha tab is not navigated again, even on retry', async () => {
  const env = makeEnv();
  env.tabs.push({
    id: 1,
    url: LUMEN + 'captcha_gateway?destination=https%3A%2F%2Flumendatabase.org%2Fnotices%2F86196188',
    status: 'complete',
    active: false,
    windowId: 1,
    index: 0,
    title: 'Lumen',
    html: '<html></html>',
  });
  env.session.set('state', { ownedTabId: 1, waiting: { lumenTabId: 1, requesters: [] } });

  const msg = { type: 'fetchNotice', gotoUrl: GOOGLE.replace('/search?q=test', '/goto?url=TOKEN') };
  const first = await send(env, msg);
  const second = await send(env, msg);

  assert.strictEqual(first.gate, 'captcha');
  assert.strictEqual(first.id, '86196188');
  assert.strictEqual(second.gate, 'captcha');
  assert.strictEqual(second.id, '86196188');
  assert.strictEqual(env.updates.length, 0);
  assert.ok(!env.local.has('lumenBudget'));
  const state = env.session.get('state');
  assert.strictEqual(state.waiting.lumenTabId, 1);
  assert.deepStrictEqual(plain(state.waiting.requesters), [{ tabId: 7, windowId: 1 }]);
});

test('background: a captcha tab without a resolvable id still gates retries without navigating', async () => {
  const env = makeEnv();
  env.tabs.push({
    id: 1,
    url: LUMEN + 'captcha_gateway',
    status: 'complete',
    active: false,
    windowId: 1,
    index: 0,
    title: 'Lumen',
    html: '<html></html>',
  });

  const msg = { type: 'fetchNotice', gotoUrl: GOOGLE.replace('/search?q=test', '/goto?url=TOKEN') };
  const first = await send(env, msg);
  const second = await send(env, msg);

  assert.strictEqual(first.gate, 'captcha');
  assert.strictEqual(first.id, undefined);
  assert.strictEqual(second.gate, 'captcha');
  assert.strictEqual(second.id, undefined);
  assert.strictEqual(env.updates.length, 0);
  assert.ok(!env.local.has('lumenBudget'));
  assert.deepStrictEqual(plain(env.session.get('state').waiting.requesters), [{ tabId: 7, windowId: 1 }]);
});

test('background: cross-origin goto urls are rejected before any tab work', async () => {
  const env = makeEnv();
  const res = await send(env, { type: 'fetchNotice', gotoUrl: 'https://evil.example/goto?url=TOKEN' });
  assert.deepStrictEqual(res, { error: 'bad goto url' });
  assert.strictEqual(env.updates.length, 0);
  assert.strictEqual(env.tabs.length, 0);
});

test('background: a same-origin goto is resolved through the Lumen tab', async () => {
  const env = makeEnv();
  const gotoUrl = GOOGLE.replace('/search?q=test', '/goto?url=TOKEN');
  env.targets.set(gotoUrl, {
    url: LUMEN + 'notices/86196188',
    html: '<html><head><title>Lumen notice</title></head><body><li class="work"></li></body></html>',
  });

  const res = await send(env, { type: 'fetchNotice', gotoUrl });

  assert.strictEqual(res.status, 200);
  assert.strictEqual(res.id, '86196188');
  assert.strictEqual(env.updates.length, 1);
  assert.strictEqual(env.updates[0].props.url, gotoUrl);
  assert.strictEqual(env.tabs.length, 1);
  assert.strictEqual(env.tabs[0].url, LUMEN + 'notices/86196188');
  assert.strictEqual(env.local.get('lumenBudget').stamps.length, 1);
});

test('background: a failed goto puts the owned tab back on Lumen instead of stranding it on Google', async () => {
  const env = makeEnv();
  const gotoUrl = GOOGLE.replace('/search?q=test', '/goto?url=TOKEN');
  env.targets.set(gotoUrl, {
    url: 'https://www.google.com/sorry/index?continue=x',
    html: '<html><head><title>Google</title></head><body>rate limited</body></html>',
    title: 'Google',
  });

  const res = await send(env, { type: 'fetchNotice', gotoUrl });

  assert.strictEqual(res.status, 502);
  assert.strictEqual(env.tabs.length, 1);
  assert.strictEqual(env.tabs[0].url, LUMEN + 'pages/about');
  assert.ok(!env.tabs[0].url.includes('google.com'));
  assert.strictEqual(env.updates.length, 2);
  assert.strictEqual(env.updates[1].props.url, LUMEN + 'pages/about');
});

test('background: a stale owned tab outside Lumen is closed before a new fetch tab is created', async () => {
  const env = makeEnv();
  env.tabs.push({
    id: 99,
    url: 'https://www.google.com/sorry/index?continue=x',
    status: 'complete',
    active: false,
    windowId: 1,
    index: 0,
    title: 'Google',
    html: '<html></html>',
  });
  env.session.set('state', { ownedTabId: 99 });
  const gotoUrl = GOOGLE.replace('/search?q=test', '/goto?url=TOKEN');
  env.targets.set(gotoUrl, {
    url: LUMEN + 'notices/86196188',
    html: '<html><head><title>Lumen notice</title></head><body><li class="work"></li></body></html>',
  });

  const res = await send(env, { type: 'fetchNotice', gotoUrl });

  assert.strictEqual(res.status, 200);
  assert.strictEqual(res.id, '86196188');
  assert.strictEqual(env.tabs.length, 1);
  assert.notStrictEqual(env.tabs[0].id, 99);
  assert.strictEqual(env.tabs[0].url, LUMEN + 'notices/86196188');
});

test('background: a user-owned Lumen tab is restored, not closed, after a failed goto', async () => {
  const env = makeEnv();
  const previous = LUMEN + 'notices/555';
  env.tabs.push({
    id: 5,
    url: previous,
    status: 'complete',
    active: false,
    windowId: 1,
    index: 0,
    title: 'Lumen notice',
    html: '<html></html>',
  });
  const gotoUrl = GOOGLE.replace('/search?q=test', '/goto?url=TOKEN');
  env.targets.set(gotoUrl, {
    url: 'https://www.google.com/sorry/index?continue=x',
    html: '<html><head><title>Google</title></head><body>rate limited</body></html>',
    title: 'Google',
  });

  const res = await send(env, { type: 'fetchNotice', gotoUrl });

  assert.strictEqual(res.status, 502);
  assert.strictEqual(env.tabs.length, 1);
  assert.strictEqual(env.tabs[0].id, 5);
  assert.strictEqual(env.tabs[0].url, previous);
  assert.strictEqual(env.session.get('state').ownedTabId, undefined);
});

test('background: sender.url is enough when sender.tab.url is unavailable', async () => {
  const env = makeEnv();
  const gotoUrl = GOOGLE.replace('/search?q=test', '/goto?url=TOKEN');
  env.targets.set(gotoUrl, {
    url: LUMEN + 'notices/86196188',
    html: '<html><head><title>Lumen notice</title></head><body><li class="work"></li></body></html>',
  });

  const res = await send(env, { type: 'fetchNotice', gotoUrl }, { tab: { id: 7, windowId: 1, index: 0 }, url: GOOGLE });

  assert.strictEqual(res.status, 200);
  assert.strictEqual(res.id, '86196188');
});
