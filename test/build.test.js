const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { spawnSync } = require('node:child_process');

const root = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
const lib = import('../build-lib.mjs');

test('inlineBase: replacement patterns in the data stay literal', async () => {
  const { inlineBase, assertParses } = await lib;
  const note = "$& $` $' $1 $$";
  const code = inlineBase(read('src/core.js'), { sources: {}, trusted: [{ domain: 'a.example', note }], disputed: [], malware: [] });
  assertParses(code, 'core.js');
  const ctx = { URL };
  vm.runInNewContext(code, ctx);
  assert.strictEqual(ctx.GoogleUnlocked.TRUSTED_BASE.trusted[0].note, note);
});

test('inlineBase: a missing or duplicated marker is an error', async () => {
  const { inlineBase } = await lib;
  assert.throws(() => inlineBase('no marker', {}), /marker/);
  assert.throws(() => inlineBase(read('src/core.js') + read('src/core.js'), {}), /marker/);
});

test('assertParses: a broken bundle is an error', async () => {
  const { assertParses } = await lib;
  assert.throws(() => assertParses('const = 1', 'core.js'), SyntaxError);
});

test('buildZip: input order does not matter, manifest.json is first, dates are fixed', async () => {
  const { buildZip } = await lib;
  const files = ['b.js', 'manifest.json', 'B.js', 'a/ä.js', 'a.js'].map((name) => ({ name, data: Buffer.from('data of ' + name) }));
  const one = buildZip(files);
  assert.ok(one.equals(buildZip([...files].reverse())));
  const names = [];
  for (let at = 0; one.readUInt32LE(at) === 0x04034b50;) {
    assert.strictEqual(one.readUInt16LE(at + 10), 0);
    assert.strictEqual(one.readUInt16LE(at + 12), 0x21);
    const len = one.readUInt16LE(at + 26);
    names.push(one.toString('utf8', at + 30, at + 30 + len));
    at += 30 + len + one.readUInt32LE(at + 18);
  }
  assert.deepStrictEqual(names, ['manifest.json', 'B.js', 'a.js', 'a/ä.js', 'b.js']);
});

test('toLf: a Windows checkout gives the same text', async () => {
  const { toLf } = await lib;
  assert.strictEqual(toLf('a\r\nb\r\n'), 'a\nb\n');
});

test('versions agree everywhere', () => {
  const { version } = JSON.parse(read('package.json'));
  assert.strictEqual(JSON.parse(read('extension/manifest.template.json')).version, version);
  assert.strictEqual(/@version\s+(\S+)/.exec(read('userscript/header.js'))[1], version);
});

test('manifest: Firefox ESR 128 and Android 142 are supported', () => {
  const bss = JSON.parse(read('extension/manifest.template.json')).browser_specific_settings;
  assert.deepStrictEqual(Object.keys(bss), ['gecko', 'gecko_android']);
  assert.strictEqual(bss.gecko.strict_min_version, '128.0');
  assert.deepStrictEqual(bss.gecko.data_collection_permissions, { required: ['none'] });
  assert.strictEqual(bss.gecko_android.strict_min_version, '142.0');
});

test('release workflow: actions are pinned, only publish may write', () => {
  const yml = read('.github/workflows/release.yml');
  for (const [, ref] of yml.matchAll(/uses:\s*\S+@(\S+)/g)) assert.match(ref, /^[0-9a-f]{40}$/);
  assert.strictEqual(yml.match(/contents: write/g).length, 1);
  assert.ok(yml.indexOf('contents: write') > yml.indexOf('  publish:'));
  assert.match(yml, /persist-credentials: false/);
  assert.match(yml, /npm ci --ignore-scripts/);
});

const CATEGORIES = ['all_purpose', 'anime', 'books', 'emulators', 'games', 'mobile', 'movies_and_tv', 'music', 'software', 'tools'];

function rebuild(t, { links = [], wiki = {}, unsafe = '', skip = null }) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gu-base-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const cat of CATEGORIES) if (cat !== skip) fs.writeFileSync(path.join(dir, `wiki-${cat}.tsv`), wiki[cat] || '');
  fs.writeFileSync(path.join(dir, 'wiki-unsafe-sites-rows.tsv'), unsafe);
  fs.writeFileSync(path.join(dir, 'fmhy-links.json'), JSON.stringify({ items: links.map((d) => ({ url: `https://${d}/` })) }));
  const out = path.join(dir, 'out.json');
  const res = spawnSync(process.execPath, [path.join(root, 'scripts', 'update-trust-base.mjs'), dir, out], { encoding: 'utf8' });
  return { status: res.status, stderr: res.stderr, base: fs.existsSync(out) ? JSON.parse(fs.readFileSync(out, 'utf8')) : null };
}

test('update-trust-base: excluded domains and their subdomains never come back', (t) => {
  const { base } = rebuild(t, {
    links: ['good.example', 'update.greasyfork.org', 'cse.google.com', 'github.com', 'litterbox.catbox.moe', 'ebooks.i2p', 'x.onion', '1vegamovies.cc', 'zipyshare.com'],
    wiki: { tools: 'tools\tmediafire.com\tMediaFire\tGOAT\ntools\twww.pixeldrain.com\tPixeldrain\t\n' },
  });
  assert.deepStrictEqual(base.trusted.map((e) => e.domain), ['good.example', 'openlibrary.org', 'wikimedia.org', 'wikipedia.org']);
  assert.ok(!('brands' in base));
});

test('update-trust-base: a warning about a neutral host is kept, brand rows are skipped', (t) => {
  const { base } = rebuild(t, {
    links: ['bad-blog.blogspot.com'],
    unsafe: 'Bad\tbad.blogspot-com\tFake clone\nZoro\tEvery single domain\tFake clone\n',
  });
  assert.ok(base.disputed.some((e) => e.domain === 'bad.blogspot.com'));
  assert.ok(!JSON.stringify(base.disputed).includes('oro'));
});

test('update-trust-base: a missing category export is an error', (t) => {
  const { status, stderr, base } = rebuild(t, { skip: 'music' });
  assert.notStrictEqual(status, 0);
  assert.match(stderr, /wiki-music\.tsv/);
  assert.strictEqual(base, null);
});

test('update-trust-base: the shipped list passes its own filters', (t) => {
  const shipped = JSON.parse(read('src/trusted-sites.json')).trusted.map((e) => e.domain);
  const { base } = rebuild(t, { links: shipped });
  assert.deepStrictEqual(base.trusted.map((e) => e.domain).sort(), [...shipped].sort());
});

test('docs and workflow name the same Node version', () => {
  for (const f of ['README.md', 'README.en.md']) {
    assert.match(read(f), /Node\.js 22\+/);
    assert.doesNotMatch(read(f), /Node\.js 20/);
  }
  assert.match(read('.github/workflows/release.yml'), /node-version: 22/);
});
