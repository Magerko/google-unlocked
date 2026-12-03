(function () {
  'use strict';
  const api = globalThis.browser ?? chrome;

  const { parseDomainList } = globalThis.GoogleUnlocked;

  const I18N = {
    ru: {
      lang: 'Язык интерфейса',
      auto: 'Авто',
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
      modelsNotInstalled: 'Автоматическое решение капчи не установлено. Это необязательно: капчу можно пройти руками. Как установить — в README.',
      trustLegend: 'Рейтинг сайтов',
      trustHint: 'Сайты из репозитория получают рейтинг и сортируются: сначала «в списке сообщества», потом непроверенные, потом спорные и малварь. Отметка «в списке сообщества» — не гарантия безопасности. Добавьте свои домены — они имеют приоритет над общим списком.',
      trusted: 'Отмечать как «в вашем списке»',
      disputed: 'Спорные',
      malware: 'Малварь',
      saveTrust: 'Сохранить список',
      rejected: 'Не сохранено, нужен домен вида example.com:',
      rejectedStored: 'Не учитываются, нужен домен вида example.com:',
      hide: 'Скрывать спорные сайты и малварь в результатах',
    },
    uk: {
      lang: 'Мова інтерфейсу',
      auto: 'Авто',
      hint: 'Необов’язково. З токеном дослідника Lumen розширення запитує скарги напряму (ліміт 60 на хвилину, без годинного) і показує повні URL.',
      label: 'Токен Lumen',
      save: 'Зберегти',
      saved: 'Збережено',
      link: 'Отримати токен на lumendatabase.org',
      autoCaptcha: 'Автоматично розв’язувати reCAPTCHA Lumen локальними моделями',
      extensionNote: 'Один раз установіть локальний обробник командою з README. ID цього розширення:',
      testModels: 'Перевірити моделі',
      modelsLoading: 'Завантаження моделей…',
      modelsOk: 'Обидві моделі готові до роботи',
      modelsFailed: 'Не вдалося перевірити моделі:',
      modelsNotInstalled: 'Автоматичне розв’язання капчі не встановлено. Це необов’язково: капчу можна пройти вручну. Як установити — у README.',
      trustLegend: 'Рейтинг сайтів',
      trustHint: 'Сайти з репозиторію отримують рейтинг і сортуються: спочатку «у списку спільноти», потім неперевірені, потім спірні та малвар. Позначка «у списку спільноти» — не гарантія безпеки. Додайте свої домени — вони мають пріоритет над спільним списком.',
      trusted: 'Позначати як «у вашому списку»',
      disputed: 'Спірні',
      malware: 'Малвар',
      saveTrust: 'Зберегти список',
      rejected: 'Не збережено, потрібен домен на зразок example.com:',
      rejectedStored: 'Не враховуються, потрібен домен на зразок example.com:',
      hide: 'Приховувати спірні сайти та малвар у результатах',
    },
    en: {
      lang: 'Interface language',
      auto: 'Auto',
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
      modelsNotInstalled: 'Automatic captcha solving is not installed. It is optional: you can pass the captcha by hand. See the README for how to install it.',
      trustLegend: 'Site rating',
      trustHint: 'Sites from the repository get a rating and are sorted: community-listed first, then unverified, then disputed and malware. A community-listed mark is not a guarantee of safety. Add your own domains — they take priority over the shared list.',
      trusted: 'Mark as "in your list"',
      disputed: 'Disputed',
      malware: 'Malware',
      saveTrust: 'Save list',
      rejected: 'Not saved, a domain like example.com is expected:',
      rejectedStored: 'Ignored, a domain like example.com is expected:',
      hide: 'Hide disputed sites and malware in the results',
    },
  };

  const $ = (id) => document.getElementById(id);
  const platform = api.runtime.getPlatformInfo ? api.runtime.getPlatformInfo() : Promise.resolve(null);
  platform.then((info) => {
    if ((info && info.os === 'android') || (!info && (navigator.userAgent || '').includes('Android'))) {
      document.body.classList.add('android');
    }
  }).catch(() => {
    if ((navigator.userAgent || '').includes('Android')) document.body.classList.add('android');
  });
  let lang = 'en';

  function applyLang(choice) {
    const chosen = Object.keys(I18N).includes(choice);
    const browserLang = (navigator.language || '').toLowerCase();
    lang = chosen ? choice : Object.keys(I18N).find((code) => browserLang.startsWith(code)) || 'en';
    const t = I18N[lang];
    document.documentElement.lang = lang;
    $('lang').value = chosen ? choice : 'auto';
    $('lang-auto').textContent = t.auto;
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

  const langReady = api.storage.local.get(['lang', 'autoCaptcha', 'captchaStatus']).then((o) => {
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
      $('model-status').textContent = result?.ok ? t.modelsOk : result?.notInstalled ? t.modelsNotInstalled : (result?.error || t.modelsFailed);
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

  const TRUST_FIELDS = { trusted: 'userTrusted', disputed: 'userDisputed', malware: 'userMalware' };

  // Rejected entries stay in the field so they can be fixed instead of silently vanishing.
  function showTrustLists(lists, message) {
    const rejected = [];
    for (const id of Object.keys(TRUST_FIELDS)) {
      $(id).value = [...lists[id].domains, ...lists[id].rejected].join('\n');
      rejected.push(...lists[id].rejected);
    }
    $('trust-status').textContent = message(rejected);
  }

  langReady.then(() => api.storage.local.get([...Object.values(TRUST_FIELDS), 'hideUnsafe'])).then((o) => {
    const lists = {};
    // Older versions stored whatever was typed, so the stored values are parsed again.
    for (const [id, key] of Object.entries(TRUST_FIELDS)) lists[id] = parseDomainList(Array.isArray(o[key]) ? o[key] : []);
    showTrustLists(lists, (rejected) => (rejected.length ? I18N[lang].rejectedStored + ' ' + rejected.join(', ') : ''));
    $('hide-unsafe').checked = o.hideUnsafe === true;
  });

  $('save-trust').addEventListener('click', async () => {
    const lists = {};
    const stored = {};
    for (const [id, key] of Object.entries(TRUST_FIELDS)) {
      lists[id] = parseDomainList($(id).value);
      stored[key] = lists[id].domains;
    }
    await api.storage.local.set(stored);
    showTrustLists(lists, (rejected) => I18N[lang].saved + (rejected.length ? '. ' + I18N[lang].rejected + ' ' + rejected.join(', ') : ''));
  });

  $('hide-unsafe').addEventListener('change', () => {
    api.storage.local.set({ hideUnsafe: $('hide-unsafe').checked });
  });
})();
