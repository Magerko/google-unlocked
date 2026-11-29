(function () {
  'use strict';
  const api = globalThis.browser ?? chrome;

  // Promise form works in both Chrome MV3 and Firefox.
  const fetchNotice = async (id) => {
    const res = await api.runtime.sendMessage({ type: 'fetchNotice', id });
    if (!res || res.error) throw new Error((res && res.error) || 'no response');
    // Core recognises the gate by this URL and stops the queue.
    if (res.gate) return { status: 403, url: 'https://lumendatabase.org/captcha_gateway', html: '' };
    return res;
  };

  const storage = {
    async get(key) {
      const o = await api.storage.local.get(key);
      return o[key];
    },
    async set(key, val) {
      await api.storage.local.set({ [key]: val });
    },
  };

  const openLumen = () => api.runtime.sendMessage({ type: 'openLumen' }).catch(() => {});

  api.runtime.onMessage.addListener((msg) => {
    if (msg && msg.type === 'lumenReady') document.dispatchEvent(new CustomEvent('google-unlocked:retry'));
  });

  // The base list is inlined into core.js at build time; the user list lives in storage.
  async function loadTrust() {
    const o = await api.storage.local.get(['userTrusted', 'userDisputed', 'userMalware', 'hideUnsafe', 'lang']);
    return {
      trust: {
        base: globalThis.GoogleUnlocked.TRUSTED_BASE,
        user: {
          trusted: o.userTrusted || [],
          disputed: o.userDisputed || [],
          malware: o.userMalware || [],
        },
      },
      hideUnsafe: o.hideUnsafe === true,
      // The interface language chosen in the settings wins over the language of the page.
      language: o.lang || 'ru',
    };
  }

  loadTrust().then(({ trust, hideUnsafe, language }) => {
    globalThis.GoogleUnlocked.run({
      document,
      location,
      fetchNotice,
      storage,
      gateMode: 'tab',
      openWindow: openLumen,
      onGate: openLumen,
      trust,
      hideUnsafe,
      language,
    });
  });
})();
