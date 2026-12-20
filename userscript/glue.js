const fetchNotice = (id, opts) =>
  new Promise((resolve, reject) => {
    const gotoUrl = opts && opts.gotoUrl;
    const url = gotoUrl || 'https://lumendatabase.org/notices/' + id;
    GM_xmlhttpRequest({
      method: 'GET',
      url,
      anonymous: false,
      onload: (r) => {
        const finalUrl = r.finalUrl || url;
        const parsed = globalThis.GoogleUnlocked && globalThis.GoogleUnlocked.parseNoticeIdFromUrl;
        const noticeId = parsed ? parsed(finalUrl) : null;
        resolve({ status: r.status, url: finalUrl, html: r.responseText, id: noticeId || undefined });
      },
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

async function loadSettings() {
  const { readSettings } = globalThis.GoogleUnlocked;
  try {
    const stored = {};
    for (const key of ['userTrusted', 'userDisputed', 'userMalware', 'hideUnsafe', 'lang']) stored[key] = await storage.get(key);
    return readSettings(stored);
  } catch (e) {
    // Broken storage must not cost the user the whole block.
    console.warn('[Google Unlocked] settings', e);
    return readSettings();
  }
}

loadSettings().then(({ trust, hideUnsafe, language }) => {
  globalThis.GoogleUnlocked.run({ document, location, fetchNotice, storage, trust, hideUnsafe, language });

  // There is no settings page in a userscript, so the options live in the manager's menu.
  if (typeof GM_registerMenuCommand !== 'function') return;
  const names = { auto: 'Авто / Auto', ru: 'Русский', uk: 'Українська', en: 'English' };
  for (const code of Object.keys(names)) {
    GM_registerMenuCommand((code === (language || 'auto') ? '✓ ' : '') + 'Language / Мова / Язык: ' + names[code], async () => {
      await storage.set('lang', code);
      location.reload();
    });
  }
  GM_registerMenuCommand('Hide disputed and malware sites / Скрывать спорные и вредоносные: ' + (hideUnsafe ? 'ON' : 'OFF'), async () => {
    await storage.set('hideUnsafe', !hideUnsafe);
    location.reload();
  });
});
