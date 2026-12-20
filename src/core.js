(function () {
  'use strict';

  const BLOCK_ID = 'google-unlocked-block';
  // Base rating of sites. The build replaces this object with the contents of src/trusted-sites.json.
  const TRUSTED_BASE = /* __TRUSTED_BASE__ */ { sources: {}, trusted: [], disputed: [], malware: [] };
  const CACHE_TTL_MS = 30 * 24 * 60 * 60 * 1000;
  const CACHE_PREFIX = 'gu:notice:';
  const COLLAPSED_LIMIT = 30;
  const NOTICE_HREF = /lumendatabase\.org\/notices\/(\d+)/i;
  const LINE_RE = /^(.+?)\s+-\s+(\d+)\s+URLs?$/i;
  // Letters/digits/hyphens in dot-separated labels, optional leading "*.", at least one dot.
  const DOMAIN_RE = /^(\*\.)?[\p{L}\p{N}]([\p{L}\p{N}-]*[\p{L}\p{N}])?(\.[\p{L}\p{N}]([\p{L}\p{N}-]*[\p{L}\p{N}])?)+$/u;

  const STRINGS = {
    ru: {
      title: 'Сайты, удалённые из выдачи по жалобам DMCA',
      progress: (k, n) => `Загружено ${k} из ${n} жалоб`,
      failed: (f) => `Не удалось загрузить: ${f}`,
      unavailable: (n) => `Недоступно: ${n}`,
      reasonError: (m) => `ошибка: ${m}`,
      reasonGone: 'недоступна (удалена или скрыта в Lumen)',
      reasonRedirect: 'редирект Google не привёл к жалобе Lumen',
      urls: (n) => `${n} URL`,
      search: 'искать на сайте',
      vtTitle: 'Проверить домен на VirusTotal',
      complaints: 'Жалобы:',
      empty: 'В загруженных жалобах доменов не найдено.',
      gate: 'Lumen просит подтвердить, что вы человек. Откройте Lumen, пройдите проверку (достаточно один раз за сессию) и вернитесь на эту вкладку.',
      gateTab: 'Открыли вкладку Lumen — пройдите проверку, мы вернёмся сюда сами.',
      limited: (time) => `Лимит Lumen: продолжим в ${time}`,
      tokenRejected: 'Токен Lumen не принят, работаем без него.',
      open: 'Открыть Lumen',
      retry: 'Повторить',
      showAll: (n) => `Показать все (${n})`,
      showLess: 'Свернуть',
      trusted: 'в списке сообщества',
      userTrusted: 'в вашем списке',
      unverified: 'непроверенный',
      disputed: 'спорный',
      malware: 'малварь',
      source: 'Источник',
      noSource: 'источник не указан',
      userSource: 'ваш список',
      hidden: (n) => `скрыто: ${n}`,
    },
    uk: {
      title: 'Сайти, видалені з видачі за скаргами DMCA',
      progress: (k, n) => `Завантажено ${k} з ${n} скарг`,
      failed: (f) => `Не вдалося завантажити: ${f}`,
      unavailable: (n) => `Недоступно: ${n}`,
      reasonError: (m) => `помилка: ${m}`,
      reasonGone: 'недоступна (видалена або прихована в Lumen)',
      reasonRedirect: 'редирект Google не привів до скарги Lumen',
      urls: (n) => `${n} URL`,
      search: 'шукати на сайті',
      vtTitle: 'Перевірити домен на VirusTotal',
      complaints: 'Скарги:',
      empty: 'У завантажених скаргах доменів не знайдено.',
      gate: 'Lumen просить підтвердити, що ви людина. Відкрийте Lumen, пройдіть перевірку (достатньо один раз за сесію) і поверніться на цю вкладку.',
      gateTab: 'Відкрили вкладку Lumen — пройдіть перевірку, ми повернемося сюди самі.',
      limited: (time) => `Ліміт Lumen: продовжимо о ${time}`,
      tokenRejected: 'Токен Lumen не прийнято, працюємо без нього.',
      open: 'Відкрити Lumen',
      retry: 'Повторити',
      showAll: (n) => `Показати всі (${n})`,
      showLess: 'Згорнути',
      trusted: 'у списку спільноти',
      userTrusted: 'у вашому списку',
      unverified: 'неперевірений',
      disputed: 'спірний',
      malware: 'малвар',
      source: 'Джерело',
      noSource: 'джерело не вказано',
      userSource: 'ваш список',
      hidden: (n) => `приховано: ${n}`,
    },
    en: {
      title: 'Sites removed from results by DMCA complaints',
      progress: (k, n) => `Loaded ${k} of ${n} complaints`,
      failed: (f) => `Failed to load: ${f}`,
      unavailable: (n) => `Unavailable: ${n}`,
      reasonError: (m) => `error: ${m}`,
      reasonGone: 'unavailable (removed or hidden in Lumen)',
      reasonRedirect: 'Google redirect did not reach a Lumen notice',
      urls: (n) => `${n} URL${n === 1 ? '' : 's'}`,
      search: 'search this site',
      vtTitle: 'Check the domain on VirusTotal',
      complaints: 'Complaints:',
      empty: 'No domains found in the loaded complaints.',
      gate: 'Lumen asks you to confirm you are human. Open Lumen, pass the check (once per session is enough) and come back to this tab.',
      gateTab: 'We opened a Lumen tab: pass the check there and we will bring you back here.',
      limited: (time) => `Lumen limit reached: we will continue at ${time}`,
      tokenRejected: 'Lumen token was rejected, working without it.',
      open: 'Open Lumen',
      retry: 'Retry',
      showAll: (n) => `Show all (${n})`,
      showLess: 'Show less',
      trusted: 'community-listed',
      userTrusted: 'in your list',
      unverified: 'unverified',
      disputed: 'disputed',
      malware: 'malware',
      source: 'Source',
      noSource: 'no source given',
      userSource: 'your list',
      hidden: (n) => `hidden: ${n}`,
    },
  };

  const MINUTE = 60000;
  const HOUR = 3600000;
  // Lumen allows 10/min and 30/h for anonymous notices/search paths; I keep a margin for manual browsing.
  const LIMITS_ANON = { minute: 9, hour: 28 };
  const LIMITS_TOKEN = { minute: 55, hour: Infinity };
  const MAX_URLS_PER_DOMAIN = 50;

  function nextHourStart(now) {
    return (Math.floor(now / HOUR) + 1) * HOUR;
  }

  // Lumen uses fixed windows aligned to the UTC epoch, so I count stamps inside the current minute/hour.
  function budgetCheck(stamps, now, blockedUntil, limits) {
    const lim = limits || LIMITS_ANON;
    if (blockedUntil && blockedUntil > now) return { limited: 'hour', resumeAt: blockedUntil };
    const hourStart = Math.floor(now / HOUR) * HOUR;
    const minuteStart = Math.floor(now / MINUTE) * MINUTE;
    let inHour = 0;
    let inMinute = 0;
    for (const t of stamps) {
      if (t >= hourStart) inHour++;
      if (t >= minuteStart) inMinute++;
    }
    if (inHour >= lim.hour) return { limited: 'hour', resumeAt: hourStart + HOUR + 2000 };
    if (inMinute >= lim.minute) return { limited: 'minute', resumeAt: minuteStart + MINUTE + 2000 };
    return { ok: true };
  }

  function parseNoticeJson(json) {
    let root = json && json.works ? json : null;
    if (!root && json && typeof json === 'object') {
      root = Object.values(json).find((v) => v && typeof v === 'object' && Array.isArray(v.works)) || null;
    }
    const works = [];
    for (const w of (root && root.works) || []) {
      const byHost = new Map();
      for (const item of w.infringing_urls || []) {
        const raw = typeof item === 'string' ? item : item && item.url;
        let u;
        try {
          u = new URL(String(raw).trim());
        } catch (e) {
          continue;
        }
        if (u.protocol !== 'http:' && u.protocol !== 'https:') continue;
        u.hash = '';
        const domain = u.hostname.toLowerCase();
        if (!isValidDomain(domain)) continue;
        let e = byHost.get(domain);
        if (!e) {
          e = { domain, count: 0, urls: [] };
          byHost.set(domain, e);
        }
        e.count++;
        if (e.urls.length < MAX_URLS_PER_DOMAIN && !e.urls.includes(u.href)) e.urls.push(u.href);
      }
      works.push({ description: String(w.description || '').replace(/\s+/g, ' ').trim(), domains: [...byHost.values()] });
    }
    return { works };
  }

  function strings(lang) {
    const l = String(lang || '').toLowerCase();
    if (l.startsWith('ru')) return STRINGS.ru;
    if (l.startsWith('uk')) return STRINGS.uk;
    return STRINGS.en;
  }

  function findNoticeIds(doc) {
    const seen = new Set();
    const out = [];
    for (const a of doc.querySelectorAll('a[href*="lumendatabase.org/notices/"]')) {
      const m = NOTICE_HREF.exec(a.getAttribute('href') || '');
      if (m && !seen.has(m[1])) {
        seen.add(m[1]);
        out.push(m[1]);
      }
    }
    return out;
  }

  // Google wrapped the complaint links in a /goto redirect: the Lumen address is no longer in the href.
  // The notice text still names LumenDatabase, so I take the links around that marker and leave out result links.
  function findNoticeRoots(doc) {
    const roots = [];
    const seen = new Set();
    const root = doc.documentElement || doc.body;
    if (!root || typeof doc.createTreeWalker !== 'function') return roots;
    const walker = doc.createTreeWalker(root, 4);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (!/Lumen\s*Database/i.test(node.nodeValue || '')) continue;
      let el = node.parentElement;
      for (let depth = 0; el && depth < 6; depth++, el = el.parentElement) {
        if (el === doc.body || el === doc.documentElement) break;
        if (el.querySelector('a[href]')) {
          // Results can mention Lumen Database too; their links are not complaints.
          if (el.closest && el.closest('#search, #rso')) continue;
          if (!seen.has(el)) {
            seen.add(el);
            roots.push(el);
          }
          break;
        }
      }
    }
    return roots;
  }

  function toGotoUrl(raw, base) {
    if (!raw) return null;
    let u;
    let page;
    try {
      u = new URL(raw, base);
      page = new URL(base);
    } catch (e) {
      return null;
    }
    if ((u.protocol !== 'http:' && u.protocol !== 'https:') || u.origin !== page.origin || u.pathname !== '/goto' || !u.searchParams.has('url')) return null;
    return u.href;
  }

  function parseNoticeIdFromUrl(value) {
    let text = String(value || '');
    for (let i = 0; i < 5; i++) {
      const m = /lumendatabase\.org\/notices\/(\d+)/i.exec(text);
      if (m) return m[1];
      let next;
      try {
        next = decodeURIComponent(text);
      } catch (e) {
        break;
      }
      if (next === text) break;
      text = next;
    }
    try {
      const u = new URL(text);
      if (/(^|\.)(lumendatabase|chillingeffects)\.org$/i.test(u.hostname)) {
        const sid = u.searchParams.get('sID');
        if (sid && /^\d+$/.test(sid)) return sid;
      }
    } catch (e) { /* not a URL */ }
    return null;
  }

  // Direct notice links and /goto complaint links, in page order.
  function findNoticeLinks(doc, loc) {
    const base = (loc && loc.href) || doc.baseURI || 'https://www.google.com/';
    const roots = findNoticeRoots(doc);
    const gotoLinks = new Set();
    for (const root of roots) {
      for (const a of root.querySelectorAll('a[href]')) {
        if (toGotoUrl(a.getAttribute('href') || '', base)) gotoLinks.add(a);
      }
    }
    const seenIds = new Set();
    const seenGoto = new Set();
    const out = [];
    for (const a of doc.querySelectorAll('a[href]')) {
      const raw = a.getAttribute('href') || '';
      const m = NOTICE_HREF.exec(raw);
      if (m) {
        if (!seenIds.has(m[1])) {
          seenIds.add(m[1]);
          out.push({ id: m[1] });
        }
        continue;
      }
      if (!gotoLinks.has(a)) continue;
      const gotoUrl = toGotoUrl(raw, base);
      if (gotoUrl && !seenGoto.has(gotoUrl)) {
        seenGoto.add(gotoUrl);
        out.push({ gotoUrl });
      }
    }
    return out;
  }

  function detectGate(html, finalUrl) {
    const text = String(html || '');
    if (/\/captcha_gateway/i.test(String(finalUrl || '')) || /<form[^>]+action=["']\/captcha_gateway/i.test(text)) {
      return 'captcha';
    }
    const title = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(text);
    const looksLikeNotice = /class="[^"]*\bwork\b/.test(text);
    if ((title && /not a bot/i.test(title[1])) || (/anubis/i.test(text) && !looksLikeNotice)) {
      return 'anubis';
    }
    return null;
  }

  function isValidDomain(d) {
    return d.length <= 253 && DOMAIN_RE.test(d);
  }

  function parseNotice(html, DOMParserCtor) {
    const doc = new DOMParserCtor().parseFromString(String(html), 'text/html');
    const works = [];
    for (const li of doc.querySelectorAll('li.work')) {
      const descEl = li.querySelector('.description .field');
      const description = descEl ? descEl.textContent.replace(/\s+/g, ' ').trim() : '';
      const domains = [];
      for (const item of li.querySelectorAll('li.infringing_url')) {
        const m = LINE_RE.exec(item.textContent.trim());
        if (!m) continue;
        const domain = m[1].trim().toLowerCase();
        if (!isValidDomain(domain)) continue;
        domains.push({ domain, count: parseInt(m[2], 10) });
      }
      works.push({ description, domains });
    }
    return { works };
  }

  function isAscii(s) {
    return /^[\x00-\x7f]*$/.test(s);
  }

  // One site may be listed both in Unicode and in punycode. I merge here, not in the parsers, so old cached complaints merge too.
  // A wildcard and www stay separate rows.
  function rowKey(domain) {
    const bare = bareDomain(domain);
    if (isAscii(bare)) return domain;
    return (bare === domain ? '' : '*.') + (canonicalHost(bare) || bare);
  }

  function aggregate(results) {
    const map = new Map();
    for (const notice of results) {
      if (!notice || !notice.works) continue;
      for (const work of notice.works) {
        for (const { domain, count, urls } of work.domains) {
          const key = rowKey(domain);
          let e = map.get(key);
          if (!e) {
            e = { key, domain, count: 0, descriptions: [], urls: [] };
            map.set(key, e);
          }
          // The readable form wins over punycode, whichever came first.
          if (isAscii(e.domain) && !isAscii(domain)) e.domain = domain;
          e.count += count;
          for (const u of urls || []) {
            if (e.urls.length < MAX_URLS_PER_DOMAIN && !e.urls.includes(u)) e.urls.push(u);
          }
          if (work.description && !e.descriptions.includes(work.description)) {
            e.descriptions.push(work.description);
          }
        }
      }
    }
    return [...map.values()].sort((a, b) => b.count - a.count || a.domain.localeCompare(b.domain));
  }

  function bareDomain(domain) {
    return domain.replace(/^\*\./, '');
  }

  // Rating levels, from the safest to the most dangerous.
  const TRUST_LEVELS = ['trusted', 'unverified', 'disputed', 'malware'];
  const TRUST_RANK = { trusted: 0, unverified: 1, disputed: 2, malware: 3 };

  // I keep only the common registry suffixes here: the full Public Suffix List would outweigh the extension.
  const SECOND_LEVEL = {
    uk: 'ac co gov ltd me net nhs org plc police sch', au: 'asn com edu gov id net org', nz: 'ac co geek gen govt iwi kiwi maori net org school',
    jp: 'ac ad co ed go gr lg ne or', kr: 'ac co go ne or pe re', cn: 'ac com edu gov net org', tw: 'club com edu gov idv net org',
    hk: 'com edu gov idv net org', sg: 'com edu gov net org per', my: 'com edu gov name net org', id: 'ac co go my net or sch web',
    th: 'ac co go in net or', vn: 'com edu gov info net org', ph: 'com edu gov net org', in: 'ac co edu firm gen gov ind net org res',
    pk: 'com edu gov net org', bd: 'ac com edu gov net org', lk: 'com edu gov net org', np: 'com edu gov net org',
    br: 'art blog com edu gov net org tv', ar: 'com edu gob gov int mil net org tur', mx: 'com edu gob net org', co: 'com edu gov net nom org',
    pe: 'com edu gob net nom org', ve: 'co com edu gob info net org web', ec: 'com edu fin gob info net org', uy: 'com edu gub net org',
    py: 'com edu gov net org', bo: 'com edu gob net org', za: 'ac co gov law net nom org web', ng: 'com edu gov name net org',
    ke: 'ac co go info me ne or sc', gh: 'com edu gov org', eg: 'com edu gov net org', ma: 'ac co gov net org', tn: 'com gov net org',
    tr: 'av bel bbs biz com dr edu gen gov info k12 name net org tel tv web', il: 'ac co gov k12 muni net org', sa: 'com edu gov med net org',
    ae: 'ac co gov net org sch', qa: 'com edu gov net org', kw: 'com edu gov net org', lb: 'com edu gov net org', ir: 'ac co gov id net org sch',
    ru: 'ac com edu gov int mil msk net nov org pp spb', ua: 'co com dn dp edu gov if in kh kharkiv kiev km kr ks kyiv lg lutsk lviv mk net odesa odessa od org pl pp rv sm te vn zp zt',
    by: 'com gov mil net of org', kz: 'com edu gov mil net org', uz: 'co com net org', ge: 'com edu gov net org', az: 'com edu gov info net org',
    am: 'co com net org', md: 'com edu gov net org', pl: 'com edu gov info net org waw', hu: 'co info org', ro: 'com info nom org',
    gr: 'com edu gov net org', cy: 'ac com gov net org', rs: 'ac co edu gov in org', hr: 'com from iz name', mk: 'com edu gov inf net org',
    al: 'com edu gov net org', mt: 'com edu net org', pt: 'com edu gov int net nome org', es: 'com edu gob nom org', fr: 'asso com gouv nom prd tm',
    it: 'edu gov', at: 'ac co gv or',
  };
  // Every subdomain of these hostings belongs to a different owner, just like under a registry zone.
  const HOSTING_SUFFIXES = ['github.io', 'pages.dev', 'vercel.app', 'netlify.app', 'blogspot.com', 'web.app', 'workers.dev'];
  const PUBLIC_SUFFIXES = new Set(Object.keys(SECOND_LEVEL)
    .flatMap((tld) => SECOND_LEVEL[tld].split(' ').map((l) => l + '.' + tld))
    .concat(HOSTING_SUFFIXES));
  const LABEL_RE = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/;

  // Turns a typed address or a domain from a complaint into an ASCII host name. Returns '' for anything else, IP addresses included.
  function canonicalHost(value) {
    if (typeof value !== 'string') return '';
    const raw = value.trim().replace(/^\*\./, '');
    if (!raw) return '';
    let u;
    try {
      u = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : 'https://' + raw.replace(/^\/\//, ''));
    } catch (e) {
      return '';
    }
    if ((u.protocol !== 'http:' && u.protocol !== 'https:') || u.username || u.password) return '';
    const host = u.hostname.toLowerCase().replace(/^\*\./, '').replace(/\.+$/, '');
    const labels = host.split('.');
    if (host.length > 253 || labels.length < 2 || !labels.every((l) => LABEL_RE.test(l))) return '';
    if (/^\d+$/.test(labels[labels.length - 1])) return '';
    return host;
  }

  function normalizeDomain(value) {
    const host = canonicalHost(value);
    const bare = host.replace(/^www\./, '');
    return bare !== host && bare.includes('.') && !PUBLIC_SUFFIXES.has(bare) ? bare : host;
  }

  // Same, but for list entries: a bare registry or hosting suffix would rate every site under it.
  function normalizeEntry(value) {
    const d = normalizeDomain(value);
    return PUBLIC_SUFFIXES.has(d) ? '' : d;
  }

  // Accepts the text of a settings field or a stored list of any age and shape.
  function parseDomainList(input) {
    const tokens = Array.isArray(input) ? input : String(input || '').split(/[\s,;]+/);
    const domains = new Set();
    const rejected = [];
    for (const token of tokens) {
      if (token === '') continue;
      const d = normalizeEntry(token);
      if (d) domains.add(d);
      else rejected.push(String(token));
    }
    return { domains: [...domains], rejected };
  }

  // Turns the stored settings into run() options. Missing or broken values mean the defaults.
  function readSettings(stored) {
    const o = stored && typeof stored === 'object' ? stored : {};
    const list = (v) => (Array.isArray(v) ? parseDomainList(v).domains : []);
    return {
      trust: {
        base: TRUSTED_BASE,
        user: { trusted: list(o.userTrusted), disputed: list(o.userDisputed), malware: list(o.userMalware) },
      },
      hideUnsafe: o.hideUnsafe === true,
      // Undefined lets run() pick the language of the page or the browser.
      language: ['ru', 'uk', 'en'].includes(o.lang) ? o.lang : undefined,
    };
  }

  // A list entry is either a plain domain string (user lists) or an object
  // { domain, source, reason, note } taken from the community base list.
  function entryDomain(entry) {
    return normalizeEntry(entry && typeof entry === 'object' ? entry.domain : entry);
  }

  // A list entry matches the domain itself and any of its subdomains.
  function matchesList(domain, list) {
    const d = normalizeDomain(domain);
    if (!d) return false;
    for (const raw of list || []) {
      const entry = entryDomain(raw);
      if (!entry) continue;
      if (d === entry || d.endsWith('.' + entry)) return true;
    }
    return false;
  }

  const trustIndexes = new WeakMap();

  // The base holds about a thousand entries and the block is redrawn after every complaint, so I index each source once.
  function trustIndex(src) {
    let index = trustIndexes.get(src);
    if (index) return index;
    index = new Map();
    for (const level of ['malware', 'disputed', 'trusted']) {
      for (const raw of Array.isArray(src[level]) ? src[level] : []) {
        const domain = entryDomain(raw);
        if (domain && !index.has(domain)) {
          index.set(domain, { level, entry: raw && typeof raw === 'object' ? raw : { domain } });
        }
      }
    }
    trustIndexes.set(src, index);
    return index;
  }

  // The entry that decided the rating, so the badge can show where it came from.
  function trustEntry(domain, trust) {
    const t = trust || {};
    const d = normalizeDomain(domain);
    if (!d) return null;
    for (const origin of ['user', 'base']) {
      const src = t[origin];
      if (!src || typeof src !== 'object') continue;
      const index = trustIndex(src);
      let best = null;
      // Every parent is checked: a dangerous mark on a parent beats a safe one on the subdomain.
      for (let s = d; s; s = s.includes('.') ? s.slice(s.indexOf('.') + 1) : '') {
        const hit = index.get(s);
        if (hit && (!best || TRUST_RANK[hit.level] > TRUST_RANK[best.level])) best = hit;
      }
      if (best) return { level: best.level, entry: best.entry, origin };
    }
    return null;
  }

  // User entries win over the base list, so a user can override any built-in mark.
  // Inside one source the more dangerous mark wins.
  function trustStatus(domain, trust) {
    const found = trustEntry(domain, trust);
    return found ? found.level : 'unverified';
  }

  // Where the verdict comes from: source title, date and reason.
  function trustSource(domain, trust) {
    return describeTrust(trustEntry(domain, trust), trust);
  }

  function describeTrust(found, trust) {
    if (!found) return null;
    const entry = found.entry;
    const src = (trust && trust.base && trust.base.sources) || {};
    const meta = entry.source ? src[entry.source] : null;
    return {
      level: found.level,
      origin: found.origin,
      source: entry.source || null,
      title: meta ? meta.title : null,
      url: meta ? meta.url : null,
      date: meta ? meta.date : null,
      reason: entry.reason || null,
      note: entry.note || null,
    };
  }

  function buildSiteSearchUrl(loc, domain) {
    const base = new URL(loc.href);
    const q = base.searchParams.get('q') || '';
    const url = new URL('/search', base.origin);
    url.searchParams.set('q', ('site:' + bareDomain(domain) + ' ' + q).trim());
    return url.href;
  }

  // The domain only leaves the page when the user clicks this link; nothing is requested automatically.
  function buildVirusTotalUrl(domain) {
    const host = canonicalHost(String(domain));
    if (!host) return null;
    return 'https://www.virustotal.com/gui/domain/' + encodeURIComponent(host);
  }

  function el(doc, tag, props, children) {
    const e = doc.createElement(tag);
    if (props) {
      for (const k of Object.keys(props)) {
        if (k === 'style') e.setAttribute('style', props[k]);
        else if (k === 'text') e.textContent = props[k];
        else e.setAttribute(k, props[k]);
      }
    }
    for (const c of children || []) e.appendChild(c);
    return e;
  }

  const BORDER = '1px solid color-mix(in srgb, currentColor 25%, transparent)';
  const MUTED = 'opacity:.7;';

  // Badge colours per rating level. Green is safe, red is dangerous.
  const TRUST_COLORS = {
    trusted: { color: '#1a7f37', border: '#1a7f37' },
    unverified: { color: '#6e7781', border: '#6e7781' },
    disputed: { color: '#9a6700', border: '#9a6700' },
    malware: { color: '#cf222e', border: '#cf222e' },
  };

  function findInsertion(doc) {
    const botstuff = doc.getElementById('botstuff');
    if (botstuff) return { parent: botstuff, before: botstuff.firstChild };
    const link = doc.querySelector('a[href*="lumendatabase.org/notices/"]');
    if (link) {
      let node = link.closest('div') || link;
      while (node.parentElement && node.parentElement !== doc.body && node.parentElement.children.length === 1) {
        node = node.parentElement;
      }
      if (node.parentNode) return { parent: node.parentNode, before: node };
    }
    return { parent: doc.getElementById('search') || doc.body, before: null };
  }

  async function run(opts) {
    const doc = opts.document;
    const loc = opts.location;
    const { fetchNotice, storage } = opts;
    const pageLang = doc.documentElement && doc.documentElement.getAttribute('lang');
    const t = strings(opts.language !== undefined ? opts.language : (pageLang || (typeof navigator !== 'undefined' ? navigator.language : '')));
    const sleep = opts.sleep || ((ms) => new Promise((r) => setTimeout(r, ms)));
    const now = opts.now || (() => Date.now());
    const delayMs = opts.delayMs !== undefined ? opts.delayMs : 2500;
    const DP = opts.DOMParser || globalThis.DOMParser;

    if (doc.getElementById(BLOCK_ID)) return null;

    const ids = [];
    const results = new Map();
    const failed = new Map();
    const unavailable = new Set();
    const gotoUrls = new Map();
    const resolvedIds = new Map();
    const keyById = new Map();
    const seenKeys = new Set();
    let status = 'idle'; // idle | loading | done | gate | rate
    let pumping = false;
    let expanded = false;
    let block = null;
    let observer = null;
    let gateAnnounced = false;
    let limitedUntil = 0;
    let limitTimer = null;
    let tokenRejected = false;
    const cacheData = new Map();
    const openDomains = new Set();
    const formatTime = opts.formatTime || ((ms) => new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }));
    const setTimer = opts.setTimer || ((fn, ms) => setTimeout(fn, ms));

    async function readCache(id) {
      try {
        const rec = await storage.get(CACHE_PREFIX + id);
        if (rec && rec.data && now() - rec.t < CACHE_TTL_MS) return rec.data;
      } catch (e) { /* cache is optional */ }
      return null;
    }

    async function writeCache(id, data) {
      try {
        await storage.set(CACHE_PREFIX + id, { t: now(), data });
      } catch (e) { /* cache is optional */ }
    }

    function firstPendingId() {
      return ids.find((id) => !results.has(id));
    }

    function noticeUrl(id) {
      return 'https://lumendatabase.org/notices/' + id;
    }

    // Direct ids are their own key; a /goto link stays a key until its redirect reveals the notice id.
    function idForKey(key) {
      if (resolvedIds.has(key)) return resolvedIds.get(key);
      return /^\d+$/.test(key) ? key : '';
    }

    function complaintUrl(key) {
      const id = idForKey(key);
      if (id) return noticeUrl(id);
      return gotoUrls.get(key) || '';
    }

    function dropKey(key) {
      const at = ids.indexOf(key);
      if (at !== -1) ids.splice(at, 1);
      gotoUrls.delete(key);
      results.delete(key);
      failed.delete(key);
      unavailable.delete(key);
    }

    // One complaint can be linked twice, for example in two notices or as both a direct and a /goto link.
    function rememberResolved(key, res) {
      if (!res || typeof res.id !== 'string' || !/^\d+$/.test(res.id)) return true;
      const existing = keyById.get(res.id);
      if (existing && existing !== key) {
        dropKey(key);
        return false;
      }
      keyById.set(res.id, key);
      resolvedIds.set(key, res.id);
      return true;
    }

    function button(label, onClick) {
      const b = el(doc, 'button', {
        type: 'button',
        text: label,
        style: 'cursor:pointer;color:inherit;background:color-mix(in srgb, currentColor 10%, transparent);border:' + BORDER + ';border-radius:6px;padding:4px 10px;margin:6px 8px 0 0;font:inherit;',
      });
      b.addEventListener('click', onClick);
      return b;
    }

    function render() {
      if (!block) {
        block = el(doc, 'div', {
          id: BLOCK_ID,
          style: 'color:inherit;border:' + BORDER + ';border-radius:8px;padding:12px 16px;margin:12px 0;font-size:14px;line-height:1.5;',
        });
        const pos = findInsertion(doc);
        pos.parent.insertBefore(block, pos.before);
      }
      while (block.firstChild) block.removeChild(block.firstChild);

      block.appendChild(el(doc, 'div', { style: 'font-weight:600;font-size:16px;margin-bottom:4px;', text: t.title }));

      let progress = t.progress(results.size - unavailable.size, ids.length);
      if (unavailable.size) progress += '. ' + t.unavailable(unavailable.size);
      if (failed.size) progress += '. ' + t.failed(failed.size);
      block.appendChild(el(doc, 'div', { style: MUTED + 'margin-bottom:8px;', text: progress }));

      if (tokenRejected) {
        block.appendChild(el(doc, 'div', { style: MUTED + 'margin-bottom:8px;', text: t.tokenRejected }));
      }

      if (status === 'gate' || status === 'limited') {
        const box = el(doc, 'div', { style: 'border:' + BORDER + ';border-radius:6px;padding:8px 12px;margin-bottom:8px;' });
        box.appendChild(el(doc, 'div', { text: status === 'gate' ? (opts.gateMode === 'tab' ? t.gateTab : t.gate) : t.limited(formatTime(limitedUntil)) }));
        if (status === 'gate') {
          box.appendChild(button(t.open, () => {
            const key = firstPendingId() || ids[0];
            const href = key ? complaintUrl(key) : '';
            if (href) opts.openWindow ? opts.openWindow(href) : doc.defaultView.open(href, '_blank', 'noopener,noreferrer');
          }));
        }
        box.appendChild(button(t.retry, retry));
        block.appendChild(box);
      } else if (failed.size && status === 'done') {
        block.appendChild(button(t.retry, retry));
      }

      const rows = aggregate(ids.map((id) => results.get(id)).filter(Boolean));
      const trust = opts.trust || {};
      const hideUnsafe = opts.hideUnsafe === true;
      if (!rows.length && status === 'done') {
        block.appendChild(el(doc, 'div', { style: MUTED, text: t.empty }));
      }
      // Safer sites come first, then the ones we know nothing about.
      const rated = rows.map((row) => {
        const found = trustEntry(row.domain, trust);
        return { row, found, level: found ? found.level : 'unverified' };
      });
      rated.sort((a, b) => TRUST_RANK[a.level] - TRUST_RANK[b.level] || b.row.count - a.row.count || a.row.domain.localeCompare(b.row.domain));
      const visible = hideUnsafe ? rated.filter((r) => r.level === 'trusted' || r.level === 'unverified') : rated;
      const shown = expanded ? visible : visible.slice(0, COLLAPSED_LIMIT);
      const list = el(doc, 'ul', { style: 'list-style:none;margin:0;padding:0;' });
      for (const { row, found, level: mark } of shown) {
        const li = el(doc, 'li', { style: 'display:flex;flex-wrap:wrap;gap:4px 12px;align-items:baseline;padding:2px 0;' });
        const href = 'https://' + bareDomain(row.domain) + '/';
        const a = el(doc, 'a', { href, target: '_blank', rel: 'noopener noreferrer', style: 'color:inherit;font-weight:600;text-decoration:underline;', text: row.domain });
        if (row.descriptions.length) a.setAttribute('title', row.descriptions.slice(0, 10).join('\n'));
        li.appendChild(a);
        const badge = el(doc, 'span', {
          style: 'font-size:12px;border:1px solid ' + TRUST_COLORS[mark].border + ';color:' + TRUST_COLORS[mark].color + ';border-radius:4px;padding:0 5px;',
          text: mark === 'trusted' && found.origin === 'user' ? t.userTrusted : t[mark],
        });
        // The badge shows where the verdict comes from: source, its date and the reason.
        const info = describeTrust(found, trust);
        if (info) {
          const parts = [];
          if (info.title) parts.push(info.title + (info.date ? ' (' + info.date + ')' : ''));
          if (info.reason) parts.push(info.reason);
          if (info.note) parts.push(info.note);
          badge.setAttribute('title', parts.join(' — ') || (info.origin === 'user' ? t.userSource : t.noSource));
        }
        li.appendChild(badge);
        if (row.urls.length) {
          const toggle = button(t.urls(row.count), () => {
            if (openDomains.has(row.key)) openDomains.delete(row.key);
            else openDomains.add(row.key);
            render();
          });
          toggle.setAttribute('style', 'cursor:pointer;color:inherit;background:none;border:0;padding:0;font:inherit;opacity:.7;text-decoration:underline dotted;');
          li.appendChild(toggle);
        } else {
          li.appendChild(el(doc, 'span', { style: MUTED, text: t.urls(row.count) }));
        }
        li.appendChild(el(doc, 'a', {
          href: buildSiteSearchUrl(loc, row.domain),
          style: 'color:inherit;opacity:.7;text-decoration:underline;',
          text: t.search,
        }));
        const vtUrl = buildVirusTotalUrl(row.domain);
        if (vtUrl) {
          li.appendChild(el(doc, 'a', {
            href: vtUrl,
            target: '_blank',
            rel: 'noopener noreferrer',
            title: t.vtTitle,
            style: 'color:inherit;opacity:.7;text-decoration:underline;',
            text: 'VirusTotal',
          }));
        }
        if (row.urls.length && openDomains.has(row.key)) {
          const sub = el(doc, 'ul', { style: 'flex-basis:100%;margin:0 0 4px 16px;padding:0;list-style:none;font-size:12px;word-break:break-all;' });
          for (const u of row.urls) {
            sub.appendChild(el(doc, 'li', null, [el(doc, 'a', { href: u, target: '_blank', rel: 'noopener noreferrer', style: 'color:inherit;opacity:.85;', text: u })]));
          }
          li.appendChild(sub);
        }
        list.appendChild(li);
      }
      block.appendChild(list);
      if (visible.length < rated.length) {
        block.appendChild(el(doc, 'div', { style: MUTED, text: t.hidden(rated.length - visible.length) }));
      }
      if (visible.length > COLLAPSED_LIMIT) {
        block.appendChild(button(expanded ? t.showLess : t.showAll(visible.length), () => {
          expanded = !expanded;
          render();
        }));
      }

      if (ids.length) {
        const foot = el(doc, 'div', { style: MUTED + 'margin-top:8px;font-size:12px;word-break:break-word;' });
        foot.appendChild(doc.createTextNode(t.complaints + ' '));
        ids.forEach((key, i) => {
          if (i) foot.appendChild(doc.createTextNode(', '));
          const id = idForKey(key);
          const reason = failed.get(key) || (unavailable.has(key) ? t.reasonGone : '');
          const link = el(doc, 'a', { href: complaintUrl(key), target: '_blank', rel: 'noopener noreferrer', style: 'color:inherit;', text: (id ? '#' + id : '\u2026') + (reason ? ' \u2715' : '') });
          if (reason) link.setAttribute('title', reason);
          else if (!id) link.setAttribute('title', complaintUrl(key));
          foot.appendChild(link);
        });
        block.appendChild(foot);
      }
    }

    async function ensureCached(key) {
      const id = idForKey(key);
      if (!id) return;
      if (!cacheData.has(id)) cacheData.set(id, await readCache(id));
      const cached = cacheData.get(id);
      if (cached) {
        results.set(key, cached);
        if (cached.unavailable) unavailable.add(key);
      }
    }

    function fail(id, reason, detail) {
      failed.set(id, reason);
      console.warn('[Google Unlocked] notice', id, detail || reason);
    }

    function enterLimited(at) {
      status = 'limited';
      limitedUntil = at;
      clearTimeout(limitTimer);
      limitTimer = setTimer(() => {
        if (status === 'limited' && !pumping) retry();
      }, Math.max(0, at - now()));
      if (limitTimer && limitTimer.unref) limitTimer.unref();
    }

    async function pump() {
      if (pumping) return;
      pumping = true;
      status = 'loading';
      render();
      try {
        // Cached complaints are shown first, regardless of any limit.
        for (const key of [...ids]) await ensureCached(key);
        render();
        let fetchedLive = false;
        for (const key of [...ids]) {
          if (results.has(key) || failed.has(key)) continue;
          await ensureCached(key);
          if (results.has(key)) {
            render();
            continue;
          }
          const gotoUrl = gotoUrls.get(key);
          const resolved = idForKey(key);
          const requestedGoto = !!gotoUrl && !resolved;
          if (fetchedLive) await sleep(delayMs);
          fetchedLive = true;
          let res;
          try {
            res = requestedGoto ? await fetchNotice(key, { gotoUrl }) : await fetchNotice(resolved || key);
          } catch (e) {
            const msg = String((e && e.message) || e);
            fail(key, t.reasonError(msg));
            render();
            continue;
          }
          if (!rememberResolved(key, res)) {
            render();
            continue;
          }
          if (res.limited) {
            enterLimited(res.resumeAt);
            return;
          }
          if (res.tokenRejected) tokenRejected = true;
          if (!res.json && detectGate(res.html, res.url)) {
            status = 'gate';
            if (!gateAnnounced) {
              gateAnnounced = true;
              if (opts.onGate) opts.onGate();
            }
            return;
          }
          if (res.status === 429) {
            // Lumen sends no Retry-After and 429s count towards the limit, so I wait for the next UTC hour.
            enterLimited(nextHourStart(now()));
            return;
          }
          const id = idForKey(key);
          if (res.status === 404 || res.status === 410) {
            // Removed or hidden in Lumen: cache it as empty so it never costs request budget again.
            const gone = { works: [], unavailable: true };
            results.set(key, gone);
            unavailable.add(key);
            if (id) await writeCache(id, gone);
            render();
            continue;
          }
          if (res.status !== 200) {
            const text = String(res.html || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 200);
            fail(key, 'HTTP ' + res.status, 'HTTP ' + res.status + ' ' + res.url + ' ' + text);
            render();
            continue;
          }
          if (requestedGoto && !res.id) {
            // A 200 Google consent/error page must stay retryable, not become an empty "loaded" complaint.
            fail(key, t.reasonError(t.reasonRedirect));
            render();
            continue;
          }
          const parsed = res.json ? parseNoticeJson(res.json) : parseNotice(res.html, DP);
          results.set(key, parsed);
          // A goto-derived empty page may be a Lumen error page, not a real empty notice; do not poison the cache.
          if (id && !(requestedGoto && !parsed.works.length)) await writeCache(id, parsed);
          render();
        }
        status = 'done';
        if (observer) {
          observer.disconnect();
          observer = null;
        }
      } finally {
        pumping = false;
        render();
      }
    }

    function retry() {
      clearTimeout(limitTimer);
      failed.clear();
      return pump();
    }

    function addItems(found) {
      let added = false;
      for (const item of found || []) {
        let key;
        if (item && item.id) {
          key = String(item.id);
          if (keyById.has(key)) continue;
          keyById.set(key, key);
        } else if (item && item.gotoUrl) {
          key = 'goto:' + item.gotoUrl;
          if (!gotoUrls.has(key)) gotoUrls.set(key, item.gotoUrl);
        } else {
          continue;
        }
        if (!seenKeys.has(key)) {
          seenKeys.add(key);
          ids.push(key);
          added = true;
        }
      }
      return added;
    }

    function scan() {
      const links = findNoticeLinks(doc, loc);
      if (addItems(links) && !pumping && (status === 'idle' || status === 'done')) {
        pump();
      }
    }

    doc.addEventListener('visibilitychange', () => {
      if (doc.visibilityState === 'visible' && status === 'gate' && !pumping) retry();
    });

    // Lets the extension resume the queue once the user has passed the check in the Lumen tab.
    doc.addEventListener('google-unlocked:retry', () => {
      if (status === 'gate' && !pumping) retry();
    });

    const MO = (doc.defaultView && doc.defaultView.MutationObserver) || globalThis.MutationObserver;
    if (MO && doc.body) {
      let timer = null;
      observer = new MO(() => {
        clearTimeout(timer);
        timer = setTimeout(scan, 300);
      });
      observer.observe(doc.body, { childList: true, subtree: true });
      const giveUp = setTimeout(() => {
        if (observer) observer.disconnect();
        observer = null;
      }, 60000);
      if (giveUp && giveUp.unref) giveUp.unref();
    }

    addItems(findNoticeLinks(doc, loc));
    if (ids.length) await pump();

    return {
      retry,
      get status() { return status; },
      get ids() { return ids.map(idForKey).filter(Boolean); }, // resolved numeric ids; unresolved goto keys are not ids
    };
  }

  const api = { budgetCheck, parseNoticeJson, nextHourStart, LIMITS_ANON, LIMITS_TOKEN, findNoticeIds, findNoticeLinks, parseNoticeIdFromUrl, detectGate, parseNotice, aggregate, buildSiteSearchUrl, buildVirusTotalUrl, run, strings, trustStatus, trustSource, matchesList, normalizeDomain, parseDomainList, readSettings, TRUSTED_BASE, TRUST_LEVELS, BLOCK_ID };
  globalThis.GoogleUnlocked = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
