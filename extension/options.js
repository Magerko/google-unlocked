(function () {
  'use strict';
  const api = globalThis.browser ?? chrome;

  // The project ships in Russian; the interface can be switched to Ukrainian or English at any time.
  const DEFAULT_LANG = 'ru';

  const I18N = {
    ru: {
      lang: 'Язык интерфейса',
      hint: 'Необязательно. С токеном исследователя Lumen расширение запрашивает жалобы напрямую (лимит 60 в минуту, без часового) и показывает полные URL.',
      label: 'Токен Lumen',
      save: 'Сохранить',
      saved: 'Сохранено',
      link: 'Получить токен на lumendatabase.org',
      autoCaptcha: 'Автоматически решать reCAPTCHA Lumen локальными моделями',
      extensionNote: 'Один раз установите локальный обработчик командой из README. ID этого расширения:',
      testModels: 'Проверить модели',
      modelsLoading: 'Загрузка моделей…',
      modelsOk: 'Обе модели готовы к работе',
      modelsFailed: 'Не удалось проверить модели:',
      trustLegend: 'Рейтинг сайтов',
      trustHint: 'Сайты из репозитория получают рейтинг и сортируются: сначала доверенные, потом непроверенные, потом спорные и малварь. Добавьте свои домены — они имеют приоритет над общим списком.',
      trusted: 'Доверенные',
      disputed: 'Спорные',
      malware: 'Малварь',
      saveTrust: 'Сохранить список',
      hide: 'Скрывать спорные сайты и малварь в результатах',
    },
    uk: {
      lang: 'Мова інтерфейсу',
      hint: 'Необов’язково. З токеном дослідника Lumen розширення запитує скарги напряму (ліміт 60 за хвилину, без погодинного) і показує повні URL.',
      label: 'Токен Lumen',
      save: 'Зберегти',
      saved: 'Збережено',
      link: 'Отримати токен на lumendatabase.org',
      autoCaptcha: 'Автоматично вирішувати reCAPTCHA Lumen локальними моделями',
      extensionNote: 'Один раз встановіть локальний обробник командою з README. ID цього розширення:',
      testModels: 'Перевірити моделі',
      modelsLoading: 'Завантаження моделей…',
      modelsOk: 'Обидві моделі готові до роботи',
      modelsFailed: 'Не вдалося перевірити моделі:',
      trustLegend: 'Рейтинг сайтів',
      trustHint: 'Сайти з репозиторію отримують рейтинг і сортуються: спочатку довірені, потім неперевірені, потім спірні та малвар. Додайте свої домени — вони мають пріоритет над спільним списком.',
      trusted: 'Довірені',
      disputed: 'Спірні',
      malware: 'Малвар',
      saveTrust: 'Зберегти список',
      hide: 'Ховати спірні сайти та малвар у результатах',
    },
    en: {
      lang: 'Interface language',
      hint: 'Optional. With a Lumen researcher token the extension queries complaints directly (60 per minute, no hourly cap) and shows full URLs.',
      label: 'Lumen token',
      save: 'Save',
      saved: 'Saved',
      link: 'Get a token at lumendatabase.org',
      autoCaptcha: 'Solve Lumen reCAPTCHA automatically with local models',
      extensionNote: 'Install the local handler once with the command from the README. This extension ID:',
      testModels: 'Check models',
      modelsLoading: 'Loading models…',
      modelsOk: 'Both models are ready',
      modelsFailed: 'Could not check the models:',
      trustLegend: 'Site rating',
      trustHint: 'Sites from the repository get a rating and are sorted: trusted first, then unverified, then disputed and malware. Add your own domains — they take priority over the shared list.',
      trusted: 'Trusted',
      disputed: 'Disputed',
      malware: 'Malware',
      saveTrust: 'Save list',
      hide: 'Hide disputed sites and malware in the results',
    },
  };

  const $ = (id) => document.getElementById(id);
  let lang = DEFAULT_LANG;

  function applyLang(next) {
    lang = I18N[next] ? next : DEFAULT_LANG;
    const t = I18N[lang];
    document.documentElement.lang = lang;
    $('lang').value = lang;
    $('lang-label').textContent = t.lang;
    $('hint').textContent = t.hint;
    $('label').textContent = t.label;
    $('save').textContent = t.save;
    $('link').textContent = t.link;
    $('auto-captcha-label').textContent = t.autoCaptcha;
    $('extension-note').textContent = t.extensionNote;
    $('test-models').textContent = t.testModels;
    $('trust-legend').textContent = t.trustLegend;
    $('trust-hint').textContent = t.trustHint;
    $('trusted-label').textContent = t.trusted;
    $('disputed-label').textContent = t.disputed;
    $('malware-label').textContent = t.malware;
    $('save-trust').textContent = t.saveTrust;
    $('hide-unsafe-label').textContent = t.hide;
    // The extension ID follows the note in a code block.
    if (!$('extension-id')) {
      const code = document.createElement('code');
      code.id = 'extension-id';
      $('extension-note').appendChild(document.createTextNode(' '));
      $('extension-note').appendChild(code);
    }
    $('extension-id').textContent = api.runtime.id;
  }

  api.storage.local.get(['lang', 'autoCaptcha', 'captchaStatus']).then((o) => {
    applyLang(o.lang);
    $('auto-captcha').checked = o.autoCaptcha !== false;
    $('model-status').textContent = o.captchaStatus || '';
  });

  $('lang').addEventListener('change', () => {
    const next = $('lang').value;
    api.storage.local.set({ lang: next }).then(() => applyLang(next));
  });

  $('auto-captcha').addEventListener('change', () => api.storage.local.set({ autoCaptcha: $('auto-captcha').checked }));

  $('test-models').addEventListener('click', async () => {
    const t = I18N[lang];
    $('model-status').textContent = t.modelsLoading;
    try {
      const result = await api.runtime.sendMessage({ type: 'captchaTest' });
      $('model-status').textContent = result?.ok ? t.modelsOk : (result?.error || t.modelsFailed);
    } catch (error) {
      $('model-status').textContent = t.modelsFailed + ' ' + error.message;
    }
  });

  api.storage.local.get('lumenToken').then((o) => {
    $('token').value = o.lumenToken || '';
  });

  $('save').addEventListener('click', async () => {
    // A new token gets a fresh chance even if the previous one was rejected.
    await api.storage.local.set({ lumenToken: $('token').value.trim(), tokenRejected: false });
    $('status').textContent = I18N[lang].saved;
  });

  // Trust lists: one domain per line.
  const parseList = (text) => String(text || '')
    .split(/[\s,;]+/)
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);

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
    $('trust-status').textContent = I18N[lang].saved;
  });

  $('hide-unsafe').addEventListener('change', () => {
    api.storage.local.set({ hideUnsafe: $('hide-unsafe').checked });
  });
})();
