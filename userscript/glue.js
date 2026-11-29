const fetchNotice = (id) =>
  new Promise((resolve, reject) => {
    GM_xmlhttpRequest({
      method: 'GET',
      url: 'https://lumendatabase.org/notices/' + id,
      anonymous: false,
      onload: (r) => resolve({ status: r.status, url: r.finalUrl || 'https://lumendatabase.org/notices/' + id, html: r.responseText }),
      onerror: () => reject(new Error('network error')),
      ontimeout: () => reject(new Error('timeout')),
    });
  });

const storage = {
  async get(key) {
    return GM_getValue(key, undefined);
  },
  async set(key, val) {
    GM_setValue(key, val);
  },
};

// The base list is inlined into core.js at build time; users can add their own lists.
async function loadTrust() {
  const trusted = (await storage.get('userTrusted')) || [];
  const disputed = (await storage.get('userDisputed')) || [];
  const malware = (await storage.get('userMalware')) || [];
  return {
    trust: {
      base: globalThis.GoogleUnlocked.TRUSTED_BASE,
      user: { trusted, disputed, malware },
    },
    hideUnsafe: (await storage.get('hideUnsafe')) === true,
  };
}

loadTrust().then(({ trust, hideUnsafe }) => {
  globalThis.GoogleUnlocked.run({ document, location, fetchNotice, storage, trust, hideUnsafe });
});
