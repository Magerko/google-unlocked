import { readFileSync, writeFileSync, mkdirSync, rmSync, copyFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { assertParses, inlineBase, toLf } from './build-lib.mjs';

const root = dirname(fileURLToPath(import.meta.url));
const p = (...a) => join(root, ...a);
const read = (f) => toLf(readFileSync(p(f), 'utf8'));

const tlds = JSON.parse(read('src/google-domains.json'));
const matches = tlds.map((t) => `*://www.google.${t}/search*`);
const connects = ['lumendatabase.org', ...tlds.map((t) => `www.google.${t}`)];

const trustedSites = JSON.parse(read('src/trusted-sites.json'));
// The base list keeps its sources and dates, so the badge can show where a verdict comes from.
const base = {
  sources: trustedSites.sources || {},
  trusted: (trustedSites.trusted || []).map((d) => (typeof d === 'string' ? { domain: String(d).toLowerCase() } : { ...d, domain: String(d.domain).toLowerCase() })),
  disputed: (trustedSites.disputed || []).map((d) => (typeof d === 'string' ? { domain: String(d).toLowerCase() } : { ...d, domain: String(d.domain).toLowerCase() })),
  malware: (trustedSites.malware || []).map((d) => (typeof d === 'string' ? { domain: String(d).toLowerCase() } : { ...d, domain: String(d.domain).toLowerCase() })),
};

// The trusted list is data, not code, so it is inlined into the bundle at build time.
const core = inlineBase(read('src/core.js'), base);
const header = read('userscript/header.js')
  .replace('// __MATCHES__', () => matches.map((m) => `// @match        ${m}`).join('\n'))
  .replace('// __CONNECTS__', () => connects.map((h) => `// @connect      ${h}`).join('\n'));
const userscript = header + `\n(function () {\n'use strict';\n${core}\n${read('userscript/glue.js')}\n})();\n`;
// A broken bundle must fail the build, not the user's page.
assertParses(core, 'core.js');
assertParses(userscript, 'google-unlocked.user.js');

rmSync(p('dist'), { recursive: true, force: true });

// Chrome warns on background.scripts and Firefox ignores service_worker, so I emit one manifest per browser.
for (const target of ['chrome', 'firefox']) {
  const out = `dist/${target}`;
  mkdirSync(p(out), { recursive: true });
  const manifest = JSON.parse(read('extension/manifest.template.json'));
  manifest.content_scripts[0].matches = matches;
  if (target === 'chrome') {
    delete manifest.background.scripts;
    delete manifest.browser_specific_settings;
  } else {
    delete manifest.background.service_worker;
    delete manifest.key;
    manifest.background.scripts = ['core.js', 'captcha-background.js', 'background.js'];
  }
  writeFileSync(p(out, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
  writeFileSync(p(out, 'core.js'), core);
  for (const f of ['captcha.js', 'captcha-background.js', 'content.js', 'background.js', 'options.html', 'options.js']) {
    writeFileSync(p(out, f), read(join('extension', f)));
  }
  for (const f of ['16.png', '32.png', '48.png', '128.png', '512.png']) {
    copyFileSync(p('extension', f), p(out, f));
  }
}

writeFileSync(p('dist/google-unlocked.user.js'), userscript);

console.log(`built: ${matches.length} match patterns`);
