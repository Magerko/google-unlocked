# Google Unlocked

[Русский](README.md) · English

A Firefox, Chrome and Edge extension. Shows domains removed from Google results by DMCA complaints: it reads Lumen notice links, collects the domains and adds per-site search links. Results are cached for 30 days.

reCAPTCHA v2 on Lumen is solved automatically with local ONNX models — no paid services or API keys.

## Requirements

- To build: Node.js 20+ and npm.
- For automatic captcha solving: Windows 10/11, Python 3.12 and PowerShell 5.1. Without it, captchas are solved manually.
- Firefox 140+ or an up-to-date Chrome / Edge.

## 1. Install the extension

Ready packages are on the [Releases](https://github.com/Stintik-123/google-unlocked/releases) page:

- `google-unlocked-<version>.xpi` — Firefox, installed as a permanent add-on;
- `google-unlocked-<version>-chrome.zip` — Chrome / Edge, unpacked and loaded unpacked;
- `SHA256SUMS.txt` — SHA-256 checksums of all files for integrity verification.

The archives are built automatically: when a `v*` tag is pushed, the [`.github/workflows/release.yml`](.github/workflows/release.yml) workflow runs the tests and packs the `.xpi` and `.zip` straight from the tag's code. To verify that a Release contains exactly what is in the repository, rebuild the packages with `npm run build:artifacts` on the same commit and compare the sums with `SHA256SUMS.txt`.

### Firefox

- Permanent install: `about:addons` → gear icon → **"Install Add-on From File…"** → the `.xpi`. Regular Firefox only accepts signed `.xpi` files — see below on how to sign one for free.
- Nightly / Developer Edition without signing: set `xpinstall.signatures.required` to `false` in `about:config`, then install the `.xpi` via `about:addons`.
- Quick check: `about:debugging#/runtime/this-firefox` → **"Load Temporary Add-on…"** → `dist/firefox/manifest.json`. It must be reloaded after every browser restart.

In all cases the `google-unlocked@local` ID is preserved, so the local captcha handler keeps working.

### Signing the .xpi for regular Firefox (Self-distributed)

An unsigned `.xpi` only installs in Nightly / Developer Edition. To make the extension work in regular stable Firefox, sign the file for free on Mozilla Add-ons in the Self-distributed mode — it is not published in the public catalog:

1. Get API keys: [AMO API Keys](https://addons.mozilla.org/developers/addon/api/key/).
2. Sign the built `.xpi`:

   ```powershell
   npm ci
   npm run build:artifacts
   npx web-ext sign --source-dir dist/firefox --channel unlisted --api-key YOUR_ISSUER --api-secret YOUR_SECRET --artifacts-dir dist/signed
   ```

3. The signed file appears in `dist/signed/` and installs into regular Firefox without changing any settings.

### Chrome / Edge

1. Open `chrome://extensions` (or `edge://extensions`) and enable **"Developer mode"**.
2. Click **"Load unpacked"** and select the `dist/chrome` folder.

Do not enable several copies of Google Unlocked at once.

### Building from source

```powershell
git clone https://github.com/Magerko/google-unlocked.git
cd google-unlocked
npm ci
npm run build
```

The files appear in `dist/`. For a permanent Firefox install use `npm run build:artifacts` instead of `npm run build` — it also packs the `.xpi` and the Chrome `.zip`. After updating the sources run the same commands, then reload the extension and refresh the Google / Lumen tabs.

An alternative is `dist/google-unlocked.user.js` for Tampermonkey / Violentmonkey: built by the same command, but without the local models.

## 2. Automatic captcha solving (optional)

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\native\install.ps1
```

The installer creates a Python environment, builds the local handler and registers it for the current user in Firefox, Chrome and Edge. No administrator rights are required; internet is needed to download dependencies. If the `py` command is unavailable, pass the Python path:

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\native\install.ps1 -Python "C:\Python312\python.exe"
```

Then open the Google Unlocked settings and click **"Test models"** — you should see **"Both models are ready"**. Solving is enabled by default and can be turned off with a checkbox. Do not move the project folder after installation; if you moved it, run the installer again.

Handler check after installation:

```powershell
.\native\.venv\Scripts\python.exe -m unittest discover -s native -p test_host.py
```

## How to use

1. Run a search on Google — the results page must show the removal notice with links to Lumen.
2. The extension loads the notices and shows a block with domains, URL counts and "search this site" links.
3. If Lumen asks for verification, its tab opens: the captcha is solved automatically (up to 110 seconds) or manually, and loading then continues.

If the results page has no notice links, the extension adds nothing.

A [Lumen researcher token](https://lumendatabase.org/pages/researchers#key) is optional: without it you get domains and URL counts, with it the extension queries the API directly and shows full URLs of removed pages. The token is entered in the settings; if it is rejected, the regular tab-based loading is used.

The interface language is Russian by default and can be switched to English or Ukrainian in the settings; the choice applies to the settings page and to the block in the results.

## Site rating

Every domain in the block gets a rating, and results are sorted from safest to most dangerous:

| Level | Color | Meaning |
| --- | --- | --- |
| Trusted | green | The site is known as safe |
| Unverified | gray | No data for the domain in the list |
| Disputed | yellow | The domain looks suspicious |
| Malware | red | The domain distributes malware |

The list lives in `src/trusted-sites.json`: every entry remembers the source of its verdict and its date, and hovering a badge shows the source, date and reason. A domain missing from all lists is "unverified"; an `example.com` entry also covers its subdomains.

The base is generated by `scripts/update-trust-base.mjs` from community sources, and the verdicts are community quotes, not our own judgment: r/Piracy Wiki (Megathread, 10 categories, and Unsafe Sites), FMHY, the project author's list. Collection rules: a warning beats a praise (if any source calls a domain dangerous, it is listed as dangerous); a hyphen in a domain name reads as a dot (`1377x-to` = `1377x.to`); wiki brands marked "every single domain" without an explicit domain list are kept in a separate `brands` list; verification and payment services, code hosts and messengers are not rated.

Custom lists and the **"Hide disputed sites and malware in results"** checkbox are available in the extension settings. User entries take priority over the base, and in a conflict the more dangerous mark wins.

To update the base, export the wiki pages as TSV files plus an FMHY snapshot and run `node scripts/update-trust-base.mjs <folder with the exports>` — the expected file format is documented in the script itself.

## Permissions and security

The extension only talks to Google search results and the Lumen database, sends nothing to third-party servers and collects no statistics. What `manifest.json` asks for and why:

| Permission / access | Purpose |
| --- | --- |
| `storage` | Stores settings and data locally in the browser: language, Lumen token, custom trusted-site lists, notice cache. |
| `scripting` | Targeted `executeScript` on Lumen pages to read the page title and complaint links. |
| `nativeMessaging` | Communication with the local Python captcha handler from section 2. The models and recognition run on your machine, nothing goes to the network. |
| `https://lumendatabase.org/*` | Requests to the Lumen database: searching notices and fetching links. |
| `https://www.google.com/recaptcha/*`, `https://www.recaptcha.net/recaptcha/*` | Captcha pages only, for automatic solving. |
| `content_scripts` | Registered only on `*://www.google.<domain>/search*` (the domain list lives in `src/google-domains.json`). The extension's code never runs on any other site. |

All DOM output is built with `createElement` / `textContent` / `setAttribute`, with no `innerHTML` or `document.write`, so data from Lumen or the rating base cannot inject markup into the page. No remote code is loaded: everything that executes lives in the repository and goes into the archive at build time.

## Limitations

- Regular loading is limited to 9 requests per minute and 28 per hour; when the limit is hit, the resume time is shown. Lumen may impose its own limits.
- Only reCAPTCHA v2 with 3×3 and 4×4 grids is supported; other captcha types are not solved, and recognition can make mistakes.
- Captcha images are passed to the local process via Native Messaging and are never sent to any third-party recognition service.

## If something does not work

| Problem | What to check |
| --- | --- |
| "Test models" returns an error | Run `native/install.ps1` again and do not move the project folder. |
| No block on Google | The results page must have Lumen notice links; refresh the page after loading the extension. |
| Captcha is not solved | Check the automatic solving checkbox and the last status in the settings; solve manually if needed. |
| Firefox lost the extension after a restart | Load `dist/firefox/manifest.json` as a temporary add-on again, or install a signed `.xpi`. |

For Firefox errors: `about:debugging` → Google Unlocked → **"Inspect"** → **"Console"**. In Chrome / Edge — the service worker console on the extensions page.

The Chrome / Edge build ID: `mifgnjonedpicacfieeabbfpffednjif` (pass your own ID to the installer as `-ExtensionId YOUR_ID`). Firefox uses `google-unlocked@local`.

## Project layout and sources

- `src/` — shared result and notice processing; `src/trusted-sites.json` — the domain rating base.
- `extension/` — the extension and browser settings.
- `native/` — the local captcha handler, installer and models.
- `userscript/` — the userscript-manager variant.
- `test/` — tests and test pages; `build.mjs`, `build-artifacts.mjs` — the build scripts.

`dist/` builds, dependencies and the virtual environment are generated locally and are not part of Git.

A fork of [Magerko/google-unlocked](https://github.com/Magerko/google-unlocked), based on [Ibit-to/google-unlocked](https://github.com/Ibit-to/google-unlocked). The models and recognition parameters come from [Free AI ReCaptcha Solver by Raptor](https://github.com/CaptchaRaptor/captchaplugin); their MIT license is preserved in [native/models/LICENSE](native/models/LICENSE).
