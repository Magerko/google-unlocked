(function () {
  'use strict';
  const api = globalThis.browser ?? chrome;
  const lang = (navigator.language || '').toLowerCase();
  const T = lang.startsWith('ru')
    ? { hint: 'Необязательно. С токеном исследователя Lumen расширение запрашивает жалобы напрямую (лимит 60 в минуту, без часового) и показывает полные URL.', label: 'Токен Lumen', save: 'Сохранить', saved: 'Сохранено', link: 'Получить токен на lumendatabase.org' }
    : lang.startsWith('uk')
      ? { hint: 'Необов’язково. З токеном дослідника Lumen розширення запитує скарги напряму (ліміт 60 на хвилину, без годинного) і показує повні URL.', label: 'Токен Lumen', save: 'Зберегти', saved: 'Збережено', link: 'Отримати токен на lumendatabase.org' }
      : { hint: 'Optional. With a Lumen researcher token the extension queries complaints directly (60 per minute, no hourly cap) and shows full URLs.', label: 'Lumen token', save: 'Save', saved: 'Saved', link: 'Get a token at lumendatabase.org' };

  const TT = lang.startsWith('ru')
    ? { hint: 'Сайты из репозитория получают рейтинг и сортируются: сначала доверенные, потом непроверенные, потом спорные и малварь. Добавьте свои домены — они имеют приоритет над общим списком.', trusted: 'Доверенные', disputed: 'Спорные', malware: 'Малварь', save: 'Сохранить список', saved: 'Сохранено', hide: 'Скрывать спорные сайты и малварь в результатах' }
    : lang.startsWith('uk')
      ? { hint: 'Сайти з репозиторію отримують рейтинг і сортуються: спершу довірені, потім неперевірені, потім спірні та малвар. Додайте свої домени — вони мають пріоритет над спільним списком.', trusted: 'Довірені', disputed: 'Спірні', malware: 'Малвар', save: 'Зберегти список', saved: 'Збережено', hide: 'Приховувати спірні сайти й малвар у результатах' }
      : { hint: 'Sites from the repository get a rating and are sorted: trusted first, then unverified, then disputed and malware. Add your own domains — they take priority over the shared list.', trusted: 'Trusted', disputed: 'Disputed', malware: 'Malware', save: 'Save list', saved: 'Saved', hide: 'Hide disputed sites and malware in the results' };

  const $ = (id) => document.getElementById(id);
  $('hint').textContent = T.hint;
  $('label').textContent = T.label;
  $('save').textContent = T.save;
  $('link').textContent = T.link;

  $('extension-id').textContent = api.runtime.id;
  api.storage.local.get(['autoCaptcha', 'captchaStatus']).then(o => {
    $('auto-captcha').checked = o.autoCaptcha !== false;
    $('model-status').textContent = o.captchaStatus || '';
  });
  $('auto-captcha').addEventListener('change', () => api.storage.local.set({ autoCaptcha: $('auto-captcha').checked }));
  $('test-models').addEventListener('click', async () => {
    $('model-status').textContent = 'Загрузка моделей…';
    try {
      const result = await api.runtime.sendMessage({ type: 'captchaTest' });
      $('model-status').textContent = result?.ok ? 'Обе модели готовы к работе' : (result?.error || 'Нет ответа');
    } catch (error) { $('model-status').textContent = error.message; }
  });

  api.storage.local.get('lumenToken').then((o) => {
    $('token').value = o.lumenToken || '';
  });

  $('save').addEventListener('click', async () => {
    // A new token gets a fresh chance even if the previous one was rejected.
    await api.storage.local.set({ lumenToken: $('token').value.trim(), tokenRejected: false });
    $('status').textContent = T.saved;
  });

  // Trust lists: one domain per line.
  const parseList = (text) => String(text || '')
    .split(/[\s,;]+/)
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);

  $('trust-hint').textContent = TT.hint;
  $('trusted-label').textContent = TT.trusted;
  $('disputed-label').textContent = TT.disputed;
  $('malware-label').textContent = TT.malware;
  $('save-trust').textContent = TT.save;
  $('hide-unsafe-label').textContent = TT.hide;

  api.storage.local.get(['userTrusted', 'userDisputed', 'userMalware', 'hideUnsafe']).then((o) => {
    $('trusted').value = (o.userTrusted || []).join('\n');
    $('disputed').value = (o.userDisputed || []).join('\n');
    $('malware').value = (o.userMalware || []).join('\n');
    $('hide-unsafe').checked = o.hideUnsafe === true;
  });

  $('save-trust').addEventListener('click', async () => {
    await api.storage.local.set({
      userTrusted: parseList($('trusted').value),
      userDisputed: parseList($('disputed').value),
      userMalware: parseList($('malware').value),
    });
    $('trust-status').textContent = TT.saved;
  });

  $('hide-unsafe').addEventListener('change', () => {
    api.storage.local.set({ hideUnsafe: $('hide-unsafe').checked });
  });
})();
