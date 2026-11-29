// Скрипт обновления базы доверенных сайтов
//
// Собирает `src/trusted-sites.json` из комьюнити-источников:
//   - r/Piracy Wiki — Megathread (10 категорий безопасных ссылок);
//   - r/Piracy Wiki — Unsafe Sites (список сайтов, которых избегает сообщество);
//   - FMHY — список ссылок сообщества, снимок из репозитория Stintik-123/MegaThread.
//
// Шаги:
//   1. Выгрузить живую вики в TSV-файлы (см. README раздела «Обновление базы»).
//   2. Положить выгрузки и снимок FMHY рядом со скриптом.
//   3. Запустить: node scripts/update-trust-base.mjs [папка с выгрузками]
//
// Вердикты в базе — цитаты сообщества, а не собственная оценка: каждый домен
// помнит источник, а источник — дату.

import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dataDir = process.argv[2] || join(root, 'data');
const out = join(root, 'src', 'trusted-sites.json');

// Даты последней правки страниц r/Piracy Wiki, снятые из HTML страницы.
const REVISIONS = {
  all_purpose: '2026-10-28',
  anime: '2026-11-02',
  books: '2026-11-09',
  emulators: '2026-05-12',
  games: '2026-11-23',
  mobile: '2026-08-31',
  movies_and_tv: '2026-11-27',
  music: '2026-09-12',
  software: '2026-11-24',
  tools: '2026-05-28',
  unsafe: '2025-05-24',
};

// Снимок FMHY в репозитории MegaThread; дата — коммит, который его собрал.
const FMHY_DATE = '2026-11-10';
const SEED_DATE = '2026-11-29';

const CATEGORY_TITLE = {
  all_purpose: 'All Purpose',
  anime: 'Anime',
  books: 'Books',
  emulators: 'Emulators',
  games: 'Games',
  mobile: 'Mobile',
  movies_and_tv: 'Movies & TV',
  music: 'Music',
  software: 'Software',
  tools: 'Tools',
};

// Сайты, для которых рейтинг бессмыслен: хостинги кода, поисковики, мессенджеры, оплата.
const NEUTRAL = new Set([
  'github.com', 'gitlab.com', 'codeberg.org', 'bitbucket.org', 'sourceforge.net',
  'google.com', 'googleapis.com', 'gstatic.com', 'googlesource.com', 'youtube.com',
  'youtu.be', 'discord.com', 'discord.gg', 'discordapp.com', 't.me', 'telegram.me',
  'twitter.com', 'x.com', 'facebook.com', 'instagram.com', 'reddit.com', 'redd.it',
  'patreon.com', 'paypal.com', 'amazon.com', 'mega.nz', 'mega.co.nz',
  'greasyfork.org', 'wotaku.wiki', 'releases.moe', 'theindex.moe', 'everythingmoe.com',
  'blogspot.com', 'wordpress.com', 'wixsite.com', 'weebly.com',
  'webcache.googleusercontent.com', 'translate.google.com', 'docs.google.com',
  'drive.google.com', 'cyberdrop.me',
]);

// Вики пишет домены через дефис вместо точки: "1377x-to" = 1377x.to.
// В имя дефис сохраняется: "app-valley-vip" = app-valley.vip.
function unDashDomain(s) {
  const t = s.trim().toLowerCase();
  const i = t.lastIndexOf('-');
  if (i < 0) return t;
  const head = t.slice(0, i);
  const tail = t.slice(i + 1);
  if (!head || !tail || !/^[a-z]{2,4}$/.test(tail)) return t;
  return head + '.' + tail;
}

const sources = {};
const source = (id, title, url, date, kind) => {
  sources[id] = { title, url, date, kind };
  return id;
};

const WIKI = (cat) =>
  source(
    'wiki/' + cat,
    'r/Piracy Wiki — Megathread / ' + CATEGORY_TITLE[cat],
    'https://www.reddit.com/r/Piracy/wiki/megathread/' + cat + '/',
    REVISIONS[cat],
    'moderator-approved link list',
  );
const UNSAFE_SRC = source(
  'wiki/unsafe-sites',
  'r/Piracy Wiki — Unsafe Sites',
  'https://www.reddit.com/r/Piracy/wiki/megathread/unsafe-sites/',
  REVISIONS.unsafe,
  'community warning list',
);
const FMHY_SRC = source('fmhy', 'FMHY (freemoviesathome)', 'https://fmhy.net/', FMHY_DATE, 'community link list');
const SEED_SRC = source('seed', 'Seed list of the project author', 'https://github.com/Stintik-123/google-unlocked', SEED_DATE, 'hand-picked');

const trusted = new Map();
const disputed = new Map();
const malware = new Map();

function add(map, domain, src, extra) {
  const d = domain.toLowerCase().replace(/^www\./, '');
  if (!d.includes('.')) return;
  if (NEUTRAL.has(d)) return;
  if (!map.has(d)) map.set(d, { domain: d, source: src, ...(extra || {}) });
}

// 1. Безопасные категории вики r/Piracy.
for (const cat of Object.keys(CATEGORY_TITLE)) {
  let text = '';
  try {
    text = readFileSync(join(dataDir, 'wiki-' + cat + '.tsv'), 'utf8');
  } catch (e) {
    console.warn('нет выгрузки для категории', cat);
    continue;
  }
  const src = WIKI(cat);
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    const parts = line.split('\t');
    if (parts.length < 2) continue;
    add(trusted, parts[1], src, parts[3] === 'GOAT' ? { note: 'GOAT status' } : {});
  }
}

// 2. Снимок FMHY.
const fmhy = JSON.parse(readFileSync(join(dataDir, 'fmhy-links.json'), 'utf8'));
for (const item of fmhy.items) {
  let host;
  try {
    host = new URL(item.url).hostname.replace(/^www\./, '');
  } catch (e) {
    continue;
  }
  add(trusted, host, FMHY_SRC, {});
}

// 3. Домены из стартового списка автора.
for (const d of ['archive.org', 'openlibrary.org', 'github.com', 'gitlab.com', 'wikimedia.org', 'wikipedia.org']) {
  trusted.set(d, { domain: d, source: SEED_SRC });
}

// 4. Опасные сайты из вики.
const brands = [];
const rows = readFileSync(join(dataDir, 'wiki-unsafe-sites-rows.tsv'), 'utf8').split('\n').filter((l) => l.trim());
for (const line of rows) {
  const parts = line.split('\t');
  if (parts.length < 3) continue;
  const rawName = parts[0].trim();
  const poop = rawName.startsWith('💩');
  const name = rawName.replace('💩', '').trim();
  const urlField = parts[1].trim();
  const reason = parts.slice(2).join(' ');
  const isMalware = /Unethical conduct/i.test(reason);
  const level = isMalware ? malware : disputed;
  const kind = isMalware ? 'Unethical conduct: injection of insidious malware' : 'Fake clone';
  const note = poop ? 'Particularly avoided by the pirate community' : '';

  if (/every single domain/i.test(urlField)) {
    brands.push({ name, level: isMalware ? 'malware' : 'disputed', reason: kind, source: UNSAFE_SRC });
    continue;
  }
  for (const raw of urlField.split('/')) {
    const d = unDashDomain(raw);
    if (!d.includes('.')) continue;
    add(level, d, UNSAFE_SRC, { reason: kind, ...(note ? { note } : {}) });
  }
}

// Конкретные домены брендов «every single domain», найденные в других списках сообщества.
add(disputed, 'soap2day.com', UNSAFE_SRC, { reason: 'Fake clone', note: 'Brand Soap2day: every domain is a fake clone' });
add(malware, 'coolrom.com', UNSAFE_SRC, { reason: 'Unethical conduct: injection of insidious malware', note: 'Brand CoolROM: every domain injects malware' });

// Предупреждение важнее упоминания: опасный домен убирается из доверенных.
for (const d of [...malware.keys()]) {
  trusted.delete(d);
  disputed.delete(d);
}
for (const d of [...disputed.keys()]) trusted.delete(d);

const byDomain = (a, b) => a.domain.localeCompare(b.domain);
const base = {
  _comment:
    'Base rating of sites, taken from community sources. Four levels: trusted, disputed, malware and unverified (everything not listed here). Each entry keeps the source it comes from, and each source keeps its own date, so the list explains where every verdict comes from. The build inlines this file into core.js; users can extend or override it in the extension settings.',
  sources,
  brands,
  trusted: [...trusted.values()].sort(byDomain),
  disputed: [...disputed.values()].sort(byDomain),
  malware: [...malware.values()].sort(byDomain),
};

writeFileSync(out, JSON.stringify(base, null, 2) + '\n');
console.log('trusted', base.trusted.length, 'disputed', base.disputed.length, 'malware', base.malware.length, 'brands', brands.length);
