const api = globalThis.browser ?? chrome;
// Chrome loads core.js here; Firefox lists it before background.js in the manifest.
if (typeof importScripts === "function") importScripts("core.js", "captcha-background.js");
const GU = globalThis.GoogleUnlocked;

const LUMEN = 'https://lumendatabase.org/';
const LOAD_TIMEOUT_MS = 20000;
const IDLE_CLOSE_MS = 20000;

// The service worker can be killed at any time, so state lives in storage.session
// (with an in-memory fallback if a browser lacks it).
let memState = {};
const sess = api.storage && api.storage.session;
async function loadState() {
  if (!sess) return memState;
  const o = await sess.get('state');
  return o.state || {};
}
async function saveState(s) {
  if (!sess) memState = s;
  else await sess.set({ state: s });
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const isCaptchaUrl = (u) => /\/captcha_gateway/i.test(u || '');
const isAnubisTitle = (t) => /not a bot/i.test(t || '');

async function getTab(id) {
  try {
    return await api.tabs.get(id);
  } catch (e) {
    return null;
  }
}

async function tabTitle(tabId) {
  try {
    const [r] = await api.scripting.executeScript({ target: { tabId }, func: () => document.title });
    return r && r.result;
  } catch (e) {
    console.warn('[Google Unlocked] title probe failed on tab', tabId, String((e && e.message) || e));
    return '';
  }
}

// Resolves when the tab reports "complete" or the time runs out.
function waitComplete(tabId, ms) {
  return new Promise((resolve) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      api.tabs.onUpdated.removeListener(onUpdated);
      clearTimeout(timer);
      resolve();
    };
    const onUpdated = (id, info) => {
      if (id === tabId && info.status === 'complete') finish();
    };
    const timer = setTimeout(finish, ms);
    api.tabs.onUpdated.addListener(onUpdated);
    getTab(tabId).then((t) => {
      if (!t || t.status === 'complete') finish();
    });
  });
}

// Anubis is a proof-of-work page that the browser solves by itself, so I wait for it to navigate away.
async function settle(tabId) {
  const deadline = Date.now() + LOAD_TIMEOUT_MS;
  while (Date.now() < deadline) {
    await waitComplete(tabId, Math.max(0, deadline - Date.now()));
    const tab = await getTab(tabId);
    if (!tab) return 'gone';
    if (isCaptchaUrl(tab.url)) return 'captcha';
    if (!isAnubisTitle(await tabTitle(tabId))) return 'ok';
    await sleep(500);
  }
  return 'anubis';
}

// Navigates a tab and resolves once the whole redirect chain has finished loading.
async function navigateTab(tabId, url) {
  let targetOrigin = '';
  try {
    targetOrigin = new URL(url).origin;
  } catch (e) { /* the caller already validated it */ }
  const lumenOrigin = new URL(LUMEN).origin;
  const targetIsLumen = targetOrigin === lumenOrigin;
  const targetAbout = url === LUMEN + 'pages/about';
  let cleanup = () => {};
  const done = new Promise((resolve) => {
    let timer;
    let loading = false;
    const onUpdated = (id, info) => {
      if (id !== tabId) return;
      if (info.status === 'loading') {
        loading = true;
        return;
      }
      if (info.status !== 'complete' || !loading) return;
      getTab(tabId).then((tab) => {
        if (!tab) {
          cleanup();
          resolve(false);
          return;
        }
        // A new tab may finish its about page after update() has already been called; that is not our navigation.
        if (tab.url === LUMEN + 'pages/about') {
          if (targetAbout) {
            cleanup();
            resolve(true);
          }
          return;
        }
        try {
          if (targetIsLumen) {
            cleanup();
            resolve(true);
            return;
          }
          const final = new URL(tab.url);
          // A redirect can briefly look complete on the Google side; wait for the real destination,
          // unless Google already shows an error/rate-limit page.
          if (final.origin === targetOrigin) {
            if (/^\/(sorry|httpservice|recaptcha|search|goto)(\/|$)/.test(final.pathname)) {
              cleanup();
              resolve(true);
            }
            return;
          }
        } catch (e) { /* about:blank and error pages are handled by the caller */ }
        cleanup();
        resolve(true);
      });
    };
    const onRemoved = (id) => {
      if (id === tabId) {
        cleanup();
        resolve(false);
      }
    };
    cleanup = () => {
      clearTimeout(timer);
      api.tabs.onUpdated.removeListener(onUpdated);
      api.tabs.onRemoved.removeListener(onRemoved);
    };
    timer = setTimeout(() => {
      cleanup();
      resolve(true);
    }, LOAD_TIMEOUT_MS);
    api.tabs.onUpdated.addListener(onUpdated);
    api.tabs.onRemoved.addListener(onRemoved);
  });
  try {
    await api.tabs.update(tabId, { url });
  } catch (e) {
    cleanup();
    throw e;
  }
  return done;
}

async function getLumenTab(sender) {
  const state = await loadState();
  const tabs = await api.tabs.query({ url: LUMEN + '*' });
  let recovered = null;
  if (state.ownedTabId && !tabs.some((t) => t.id === state.ownedTabId)) {
    const stale = await getTab(state.ownedTabId);
    delete state.ownedTabId;
    if (stale) {
      if (stale.active) {
        // A tab the user is on must not disappear; bring it back to Lumen and reuse it.
        try {
          await api.tabs.update(stale.id, { url: LUMEN + 'pages/about' });
          recovered = stale;
        } catch (e) { /* fall through to a fresh tab */ }
      } else {
        try {
          await api.tabs.remove(stale.id);
        } catch (e) { /* already gone */ }
      }
    }
  }
  let tab = recovered || tabs.find((t) => t.id === state.ownedTabId) || tabs[0];
  if (!tab) {
    // pages/about is outside Lumen's notices/search rate limit.
    const props = { url: LUMEN + 'pages/about', active: false };
    if (sender.tab) {
      props.windowId = sender.tab.windowId;
      props.index = sender.tab.index + 1;
    }
    tab = await api.tabs.create(props);
    state.ownedTabId = tab.id;
  } else if (recovered) {
    state.ownedTabId = recovered.id;
  }
  await saveState(state);
  return tab.id;
}

async function addWaiter(lumenTabId, sender) {
  const state = await loadState();
  if (!state.waiting || state.waiting.lumenTabId !== lumenTabId) state.waiting = { lumenTabId, requesters: [] };
  if (sender.tab) {
    state.waiting.requesters = state.waiting.requesters.filter((r) => r.tabId !== sender.tab.id);
    state.waiting.requesters.push({ tabId: sender.tab.id, windowId: sender.tab.windowId });
  }
  await saveState(state);
}

async function pageFetch(tabId, id) {
  const [r] = await api.scripting.executeScript({
    target: { tabId },
    func: async (nid) => {
      const res = await fetch('/notices/' + nid, { credentials: 'include' });
      return { status: res.status, url: res.url, html: await res.text() };
    },
    args: [id],
  });
  if (!r || !r.result) {
    console.warn('[Google Unlocked] notice', id, 'executeScript returned no result');
    throw new Error('no result from tab');
  }
  return r.result;
}

const titleOf = (html) => ((/<title[^>]*>([\s\S]*?)<\/title>/i.exec(html) || [])[1] || '');

const MAX_MINUTE_WAIT_MS = 25000;
const HOUR_MS = 3600000;

async function getBudget(key) {
  const o = await api.storage.local.get(key);
  return o[key] || { stamps: [], blockedUntil: 0 };
}

function freshStamps(b, now) {
  return b.stamps.filter((t) => t > now - HOUR_MS);
}

// Checks the budget without spending it.
async function peekBudget(key, limits) {
  const b = await getBudget(key);
  const now = Date.now();
  return GU.budgetCheck(freshStamps(b, now), now, b.blockedUntil, limits);
}

// Spends one request. Short minute waits are done here, long ones are handed back to the page.
async function reserve(key, limits) {
  for (;;) {
    const b = await getBudget(key);
    const now = Date.now();
    b.stamps = freshStamps(b, now);
    const v = GU.budgetCheck(b.stamps, now, b.blockedUntil, limits);
    if (v.ok) {
      b.stamps.push(now);
      await api.storage.local.set({ [key]: b });
      return v;
    }
    if (v.limited === 'minute' && v.resumeAt - now <= MAX_MINUTE_WAIT_MS) {
      await sleep(v.resumeAt - now);
      continue;
    }
    return v;
  }
}

async function recordStamp(key) {
  const b = await getBudget(key);
  const now = Date.now();
  b.stamps = freshStamps(b, now);
  b.stamps.push(now);
  await api.storage.local.set({ [key]: b });
}

async function blockUntilNextHour() {
  const b = await getBudget('lumenBudget');
  b.blockedUntil = GU.nextHourStart(Date.now());
  await api.storage.local.set({ lumenBudget: b });
  return { limited: 'hour', resumeAt: b.blockedUntil };
}

async function toCaptcha(tabId, url) {
  const tab = await getTab(tabId);
  // Every captcha pass counts against Lumen's own limit, so I never re-navigate a tab that is already there.
  if (tab && !isCaptchaUrl(tab.url) && url.startsWith(LUMEN)) await api.tabs.update(tabId, { url });
}

async function loadViaTab(id, sender) {
  const pre = await peekBudget('lumenBudget');
  if (pre.limited === 'hour') return pre;
  const tabId = await getLumenTab(sender);
  let st = await settle(tabId);
  if (st === 'gone') {
    console.warn('[Google Unlocked] notice', id, 'Lumen tab was closed');
    throw new Error('Lumen tab was closed');
  }
  for (let attempt = 0; st === 'ok' && attempt < 2; attempt++) {
    const v = await reserve('lumenBudget');
    if (v.limited) return v;
    const res = await pageFetch(tabId, id);
    if (isCaptchaUrl(res.url)) {
      await toCaptcha(tabId, res.url);
      st = 'captcha';
      break;
    }
    if (isAnubisTitle(titleOf(res.html))) {
      // A normal navigation lets the browser solve Anubis; this page is outside the notices limit.
      await api.tabs.update(tabId, { url: LUMEN + 'pages/about' });
      st = await settle(tabId);
      continue;
    }
    if (res.status === 429) return blockUntilNextHour();
    return res;
  }
  await addWaiter(tabId, sender);
  return { gate: st === 'ok' ? 'anubis' : st, lumenTabId: tabId };
}

// A failed /goto leaves the shared tab on Google; put it back where it was, or remove an owned tab.
async function restoreLumenTab(tabId, previousUrl) {
  const target = previousUrl && previousUrl.startsWith(LUMEN) ? previousUrl : LUMEN + 'pages/about';
  const back = await navigateTab(tabId, target).catch(() => false);
  let tab = await getTab(tabId);
  if (back && tab && tab.url.startsWith(LUMEN)) return;
  const state = await loadState();
  if (state.ownedTabId !== tabId) return;
  if (tab) {
    try {
      await api.tabs.remove(tabId);
    } catch (e) { /* already gone */ }
  }
  delete state.ownedTabId;
  await saveState(state);
}

// Google wraps complaint links in /goto. Only a navigation reveals the Lumen notice id behind that redirect.
async function loadViaGoto(gotoUrl, sender) {
  const pre = await peekBudget('lumenBudget');
  if (pre.limited === 'hour') return pre;
  const tabId = await getLumenTab(sender);
  const state = await loadState();
  let tab = await getTab(tabId);
  if (!tab) throw new Error('Lumen tab was closed');
  // Never navigate a tab that is already waiting for the user to pass Lumen's check.
  if (isCaptchaUrl(tab.url) || (state.waiting && state.waiting.lumenTabId === tabId)) {
    await addWaiter(tabId, sender);
    return {
      gate: isCaptchaUrl(tab.url) ? 'captcha' : 'anubis',
      id: GU.parseNoticeIdFromUrl(tab.url) || undefined,
      lumenTabId: tabId,
    };
  }
  const before = await settle(tabId);
  if (before === 'gone') throw new Error('Lumen tab was closed');
  if (before === 'captcha' || before === 'anubis') {
    tab = await getTab(tabId);
    await addWaiter(tabId, sender);
    return { gate: before, id: GU.parseNoticeIdFromUrl(tab && tab.url) || undefined, lumenTabId: tabId };
  }
  const v = await reserve('lumenBudget');
  if (v.limited) return v;
  tab = await getTab(tabId);
  if (!tab) throw new Error('Lumen tab was closed');
  const previousUrl = tab.url;
  const loaded = await navigateTab(tabId, gotoUrl);
  if (!loaded) {
    console.warn('[Google Unlocked] goto tab was closed');
    throw new Error('Lumen tab was closed');
  }
  const st = await settle(tabId);
  tab = await getTab(tabId);
  if (!tab) throw new Error('Lumen tab was closed');
  const id = GU.parseNoticeIdFromUrl(tab.url);
  if (st === 'captcha' || st === 'anubis' || isCaptchaUrl(tab.url)) {
    await addWaiter(tabId, sender);
    return { gate: st === 'ok' ? 'captcha' : st, id: id || undefined, lumenTabId: tabId };
  }
  if (st === 'gone') throw new Error('Lumen tab was closed');
  if (!id) {
    // The redirect did not end on a Lumen notice (Google error page, removed legacy target, ...).
    await restoreLumenTab(tabId, previousUrl).catch(() => {});
    return { status: 502, url: tab.url, html: '' };
  }
  if (!/lumendatabase\.org\/notices\/\d+/i.test(tab.url)) {
    // An old /notice.cgi?sID= link still names the Lumen notice, but the tab may not be on Lumen.
    let host = '';
    try {
      host = new URL(tab.url).hostname;
    } catch (e) { /* keep the empty host and let loadViaTab handle it */ }
    if (!/(^|\.)lumendatabase\.org$/i.test(host)) {
      const ok = await navigateTab(tabId, LUMEN + 'notices/' + id);
      if (!ok) throw new Error('Lumen tab was closed');
      const navTab = await getTab(tabId);
      if (!navTab || !navTab.url.startsWith(LUMEN)) {
        await restoreLumenTab(tabId, previousUrl).catch(() => {});
        return { status: 502, url: navTab ? navTab.url : '', html: '' };
      }
    }
    const res = await loadViaTab(id, sender);
    return res && typeof res === 'object' ? { ...res, id: res.id || id } : res;
  }
  const [r] = await api.scripting.executeScript({
    target: { tabId },
    func: () => (document.documentElement ? document.documentElement.outerHTML : ''),
  });
  const html = (r && r.result) || '';
  const gate = GU.detectGate(html, tab.url);
  if (gate) {
    await addWaiter(tabId, sender);
    return { gate, id, lumenTabId: tabId };
  }
  return { status: 200, url: tab.url, html, id };
}

async function loadViaToken(id, token) {
  const v = await reserve('tokenBudget', GU.LIMITS_TOKEN);
  if (v.limited) return v;
  const res = await fetch(LUMEN + 'notices/' + id + '.json', {
    credentials: 'omit',
    headers: { 'X-Authentication-Token': token, Accept: 'application/json' },
  });
  if (res.status === 401 || res.status === 403) return { rejected: true };
  if (res.status === 429) return { limited: 'minute', resumeAt: (Math.floor(Date.now() / 60000) + 1) * 60000 + 2000 };
  if (!res.ok) return { status: res.status, url: res.url, html: '' };
  return { status: 200, url: res.url, json: await res.json() };
}

async function loadNotice(id, sender) {
  const cfg = await api.storage.local.get(['lumenToken', 'tokenRejected']);
  const token = (cfg.lumenToken || '').trim();
  if (token && !cfg.tokenRejected) {
    const r = await loadViaToken(id, token);
    if (!r.rejected) return r;
    await api.storage.local.set({ tokenRejected: true });
  }
  const r = await loadViaTab(id, sender);
  if (token) r.tokenRejected = true;
  return r;
}

// Requests go through the tab strictly one after another.
let chain = Promise.resolve();
let closeTimer = null;
let activeJobs = 0;

function enqueue(task, sender) {
  const label = task.gotoUrl ? 'goto' : task.id;
  activeJobs++;
  const job = chain.then(() => (task.gotoUrl ? loadViaGoto(task.gotoUrl, sender) : loadNotice(task.id, sender)));
  job.catch((e) => console.warn('[Google Unlocked] notice', label, String((e && e.message) || e)));
  chain = job.catch(() => {});
  job.finally(() => {
    activeJobs--;
    scheduleClose();
  }).catch(() => {});
  return job;
}

function scheduleClose() {
  clearTimeout(closeTimer);
  closeTimer = setTimeout(maybeClose, IDLE_CLOSE_MS);
}

async function maybeClose() {
  // Never close the fetch tab while another complaint is being loaded through it.
  if (activeJobs > 0) {
    scheduleClose();
    return;
  }
  const state = await loadState();
  if (!state.ownedTabId) return;
  if (activeJobs > 0) {
    scheduleClose();
    return;
  }
  const tab = await getTab(state.ownedTabId);
  if (!tab) {
    delete state.ownedTabId;
    await saveState(state);
    return;
  }
  if (tab.active || isCaptchaUrl(tab.url) || (state.waiting && state.waiting.lumenTabId === tab.id)) {
    scheduleClose();
    return;
  }
  if (activeJobs > 0) {
    scheduleClose();
    return;
  }
  delete state.ownedTabId;
  await saveState(state);
  if (activeJobs > 0) {
    // A request arrived while the state was being saved; keep the tab for it.
    const next = await loadState();
    next.ownedTabId = tab.id;
    await saveState(next);
    scheduleClose();
    return;
  }
  try {
    await api.tabs.remove(tab.id);
  } catch (e) { /* already gone */ }
}

async function focusTab(tabId, windowId) {
  const tab = await getTab(tabId);
  if (!tab) return false;
  await api.tabs.update(tabId, { active: true });
  await api.windows.update(windowId !== undefined ? windowId : tab.windowId, { focused: true });
  return true;
}

async function openLumen() {
  const state = await loadState();
  let tabId = state.waiting && state.waiting.lumenTabId;
  if (!tabId || !(await getTab(tabId))) {
    const tabs = await api.tabs.query({ url: LUMEN + '*' });
    tabId = tabs.length ? tabs[0].id : null;
  }
  if (tabId == null) return { ok: false };
  return { ok: await focusTab(tabId) };
}

async function onLumenTabUpdated(tabId, info, tab) {
  if (info.status !== 'complete') return;
  const state = await loadState();
  const w = state.waiting;
  if (!w || w.lumenTabId !== tabId || isCaptchaUrl(tab.url)) return;
  if (isAnubisTitle(await tabTitle(tabId))) return;
  delete state.waiting;
  await saveState(state);
  // The browser itself loaded the captcha destination, which is usually a notices page.
  if (/^\/(notices|search)/.test(new URL(tab.url).pathname)) await recordStamp('lumenBudget');
  const last = w.requesters[w.requesters.length - 1];
  if (last) await focusTab(last.tabId, last.windowId).catch(() => {});
  for (const r of w.requesters) {
    api.tabs.sendMessage(r.tabId, { type: 'lumenReady' }).catch(() => {});
  }
  scheduleClose();
}

api.tabs.onUpdated.addListener((tabId, info, tab) => {
  onLumenTabUpdated(tabId, info, tab).catch(() => {});
});

api.tabs.onRemoved.addListener(async (tabId) => {
  const state = await loadState();
  let changed = false;
  if (state.ownedTabId === tabId) {
    delete state.ownedTabId;
    changed = true;
  }
  if (state.waiting && state.waiting.lumenTabId === tabId) {
    delete state.waiting;
    changed = true;
  }
  if (changed) await saveState(state);
});

// A goto link is only accepted from the Google page that produced it, so the message cannot become an open proxy.
function isAllowedGoto(url, sender) {
  const pageUrl = sender && ((sender.tab && sender.tab.url) || sender.url);
  if (!pageUrl) return false;
  try {
    const target = new URL(url);
    const page = new URL(pageUrl);
    return (target.protocol === 'http:' || target.protocol === 'https:') &&
      target.origin === page.origin && target.pathname === '/goto' && target.searchParams.has('url');
  } catch (e) {
    return false;
  }
}

api.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg) return false;
  if (msg.type === 'openLumen') {
    openLumen().then(sendResponse, (e) => sendResponse({ error: String((e && e.message) || e) }));
    return true;
  }
  if (msg.type !== 'fetchNotice') return false;
  if (msg.gotoUrl !== undefined) {
    if (typeof msg.gotoUrl !== 'string' || !isAllowedGoto(msg.gotoUrl, sender)) {
      sendResponse({ error: 'bad goto url' });
      return false;
    }
    enqueue({ gotoUrl: msg.gotoUrl }, sender).then(sendResponse, (e) => sendResponse({ error: String((e && e.message) || e) }));
    return true;
  }
  // Only digits are allowed so this can never become an open proxy.
  if (typeof msg.id !== 'string' || !/^\d+$/.test(msg.id)) {
    sendResponse({ error: 'bad id' });
    return false;
  }
  enqueue({ id: msg.id }, sender).then(sendResponse, (e) => sendResponse({ error: String((e && e.message) || e) }));
  return true;
});
