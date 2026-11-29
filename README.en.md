# Google Unlocked

[Русская версия](README.md) · English

An extension for Firefox, Chrome and Edge. In Google results it shows the domains removed because of DMCA complaints: it reads the links to the Lumen complaints, collects the domains and adds a search link for each site. Results are cached for 30 days.

For reCAPTCHA v2 on Lumen there is automatic solving with local ONNX models. The models are included in the repository; no paid services and no recognition keys are needed.

## Requirements

- For building: Node.js 20+ and npm.
- For local captcha solving: Windows 10/11, Python 3.12 and Windows PowerShell 5.1.
- Firefox 128+ or a current Chrome / Edge.

The extension works without the local handler too, but then the captcha has to be solved by hand. The handler installer targets Windows.

## 1. Download and build

Download the repository through **Code → Download ZIP** and unpack it into a permanent folder, or use Git:

```powershell
git clone https://github.com/Magerko/google-unlocked.git
cd google-unlocked
npm ci
npm run build
```

If you downloaded the ZIP, open a terminal in the unpacked folder and run the last two commands. The build output appears in `dist/`.

## 2. Install the extension

### Firefox

1. Open `about:debugging#/runtime/this-firefox`.
2. Click **"Load Temporary Add-on…"**.
3. Select `dist/firefox/manifest.json`.

After a Firefox restart the temporary add-on has to be loaded again. For a permanent install grab a ready-made `.xpi` — see section 2.1.

### 2.1. Ready-made builds

Ready packages can be downloaded without building from the [Releases](https://github.com/Stintik-123/google-unlocked/releases) page:

- `google-unlocked-<version>.xpi` — Firefox, installed as a permanent add-on;
- `google-unlocked-<version>-chrome.zip` — Chrome / Edge, unpacked and loaded unpacked.

If you prefer to build the packages yourself, `npm run build:artifacts` creates the same two files in `dist/`.

To install the `.xpi` in Nightly as a permanent extension:

1. Download the `.xpi` from the [Releases](https://github.com/Stintik-123/google-unlocked/releases) page or build it:

   ```powershell
   npm ci
   npm run build:artifacts
   ```

2. In Firefox Nightly open `about:config` and set `xpinstall.signatures.required` to `false`.
   Nightly and Developer Edition allow unsigned extensions; regular Firefox does not.
3. Open `about:addons` → gear icon → **"Install Add-on From File…"** → select the `.xpi`.

The extension keeps the ID `google-unlocked@local`, so the local captcha handler keeps working. Building the `.xpi` needs no Mozilla signing.

For Chrome unpack `google-unlocked-<version>-chrome.zip` and load the folder as an unpacked extension.

### Chrome / Edge

1. Open `chrome://extensions` or `edge://extensions`.
2. Turn on **"Developer mode"**.
3. Click **"Load unpacked"** and select the `dist/chrome` folder.

Do not run several copies of Google Unlocked at the same time.

## 3. Connect the automatic captcha solving

In a terminal at the project root run:

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\native\install.ps1
```

The installer creates a Python environment, installs the dependencies, builds the local handler and registers it for the current user of Firefox, Chrome and Edge. Administrator rights are not needed. Internet access is needed to download the dependencies during the installation.

If the `py` command is unavailable, point the installer at Python:

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\native\install.ps1 -Python "C:\Python312\python.exe"
```

Open the Google Unlocked settings:

- Firefox: `about:addons` → Google Unlocked → **Settings**.
- Chrome / Edge: the extensions page → Google Unlocked → **Extension options**.

Click **"Check models"**. You should see **"Both models are ready"**. Automatic solving is on by default; you can turn it off with the checkbox.

Do not move the project folder after installing the handler. If you did, run the installer again.

## How to use

1. Run a search in Google. The results need a notice about removed results and links to Lumen.
2. The extension loads the complaints and shows a block with the domains, the number of URLs and "search this site" links.
3. If Lumen asks for a check, its tab opens. Wait for the captcha to be solved: one attempt takes up to 110 seconds.
4. After a successful check the extension returns to the results and continues loading. If the captcha fails, you can solve it by hand.

If the results contain no links to Lumen complaints, the extension adds nothing. Without a researcher token you usually get the domains and the number of URLs, but not the full addresses of the removed pages.

## Interface language

The extension ships in Russian. In the settings you can switch the interface to English; the choice is stored in the browser profile and applies to the settings page and to the block added to the Google results. The block follows the chosen language even when the Google page itself is in another language.

## Site rating

The extension shows the domains removed from the results. Some of them are perfectly working sites, and some show up in complaints regularly and do not deserve trust. Every domain in the results block gets a rating, and the results are sorted from the safest to the most dangerous:

| Level | Badge | What it means |
| --- | --- | --- |
| Trusted | green | The site is known to be safe |
| Unverified | grey | Nothing is known about the domain |
| Disputed | yellow | The domain looks suspicious |
| Malware | red | The domain distributes malicious software |

The list lives in `src/trusted-sites.json`. Every entry remembers the source the verdict came from, and every source keeps its own date, so any domain shows where it came from and why it is in the list:

```json
{
  "sources": {
    "wiki/all_purpose": {
      "title": "r/Piracy Wiki — Megathread / All Purpose",
      "url": "https://www.reddit.com/r/Piracy/wiki/megathread/all_purpose/",
      "date": "2026-10-28",
      "kind": "moderator-approved link list"
    }
  },
  "trusted": [
    { "domain": "1337x.to", "source": "wiki/all_purpose" },
    { "domain": "rutracker.org", "source": "wiki/all_purpose", "note": "GOAT status" }
  ],
  "disputed": [],
  "malware": [
    { "domain": "app-valley.vip", "source": "wiki/unsafe-sites", "reason": "Unethical conduct: injection of insidious malware" }
  ]
}
```

Hover a badge to see the source title, its date and the reason of the verdict.

A domain that is in none of the lists gets the "unverified" level. An entry for `example.com` covers the domain itself and its subdomains (`www.example.com`). The file is inlined into the extension at build time, so changes are visible after a rebuild.

### Where the verdicts come from

The list is built from community sources, and the verdicts in it are quotes of the community rather than our own assessment:

| Source | What it is | Date |
| --- | --- | --- |
| r/Piracy Wiki — Megathread (10 categories) | Link lists approved by the moderators; some entries carry the GOAT mark — "highly regarded by the pirate community" | Date of the last edit of the page |
| r/Piracy Wiki — Unsafe Sites | The list of sites the pirate community avoids: "fake clone" and "injection of insidious malware" | 2025-05-24 |
| FMHY | The community link list, a snapshot from the [Stintik-123/MegaThread](https://github.com/Stintik-123/MegaThread) repository | 2026-11-10 |
| Author's seed list | A few well-known domains | 2026-11-29 |

The rules the list is built by:

- A domain that one source calls safe and another calls dangerous ends up as dangerous: the warning wins.
- The wiki lists domains with dashes instead of dots (`1377x-to` = `1377x.to`), while a dash inside the name is kept (`app-valley-vip` = `app-valley.vip`).
- Five brands are marked in the wiki as "every single domain" — no domains are listed there, so they are kept in a separate `brands` list, while the concrete domains of those brands found in other community lists go into the `disputed` and `malware` levels.
- Payment and checkout services, code hosts and messengers are left out: a rating makes no sense for them.

You can add your own lists in the extension settings (Firefox: `about:addons` → Google Unlocked → **Settings**). There is also a checkbox **"Hide disputed sites and malware in the results"**. User entries take priority over the list from the repository, so any domain can be overridden in either direction. If a domain ends up in several lists at once, the more dangerous mark wins.

### Updating the list

The list is built by `scripts/update-trust-base.mjs` from exported community sources instead of being edited by hand:

1. Export the live wiki into TSV files — one file per category (`wiki-all_purpose.tsv`, `wiki-anime.tsv` and so on) and `wiki-unsafe-sites-rows.tsv` with the rows of the unsafe sites table. The row format is: `category`, `domain`, `name`, `GOAT`, separated by tabs.
2. Put the FMHY snapshot next to them: `fmhy-links.json` (an object with `source` and `items`, each item has a `url`).
3. Run `node scripts/update-trust-base.mjs <folder with the exports>`.

The script rebuilds `src/trusted-sites.json`. The dates of the last edits of the wiki pages and the date of the FMHY snapshot are set in the script itself — they have to be updated when the sources change.

## Lumen token — optional

A [Lumen researcher token](https://lumendatabase.org/pages/researchers#key) can be pasted into the settings. In this mode the extension queries the API directly and can show the full URLs. If the token is rejected, the normal loading through the tab is used.

The token is stored locally in the browser settings and is only sent to Lumen. Do not put it into the project files.

## Limitations

- The extension limits the normal loading to 9 requests per minute and 28 per hour. When the limit is exhausted it shows the resume time and waits. The Lumen server may apply its own limits.
- Only reCAPTCHA v2 with 3×3 grids, loaded as tiles, and 4×4 challenge images supported by the model are supported. Other captcha types are not supported, and the recognition may be wrong.
- Automatic solving only works on the Lumen check page. Anubis is solved by the browser itself.
- Captcha images are passed to the local process through Native Messaging. This implementation does not send the images to a third-party recognition service.

## If something does not work

| Problem | What to check |
| --- | --- |
| "Check models" returns an error | Run `native/install.ps1` again and check that the project folder was not moved. |
| No block in Google | The results must contain links to Lumen complaints. Reload the page after loading the extension. |
| The captcha is not solved | Check the automatic solving checkbox and the last status in the settings. Solve it by hand if needed. |
| A Lumen limit message | Wait for the time shown; reloading does not lift the limit. |
| Firefox lost the extension after a restart | Load `dist/firefox/manifest.json` as a temporary add-on again. |

For Firefox errors open `about:debugging` → Google Unlocked → **"Inspect"** → **"Console"**. In Chrome / Edge open the extensions page and the console of the Google Unlocked service worker.

The ID of the stock Chrome / Edge build is `mifgnjonedpicacfieeabbfpffednjif`. If your ID differs, pass it to the installer with `-ExtensionId YOUR_ID`. Firefox uses `google-unlocked@local`.

## Updates and checks

After updating the sources:

```powershell
npm ci
npm test
npm run build
```

For Firefox with a permanent install use `npm run build:artifacts` instead of `npm run build` — it builds the regular `dist/` plus the `.xpi` and the Chrome `.zip`.

Reload the extension on the add-ons page and refresh the Google / Lumen tabs. If the Python dependencies or the project location changed, run the installer again.

Checks of the handler after installing it:

```powershell
.\native\.venv\Scripts\python.exe -m unittest discover -s native -p test_host.py
```

## Userscript

An alternative is `dist/google-unlocked.user.js` for Tampermonkey or Violentmonkey. It is produced by the same build command but does not use the local models. Passing Lumen cookies in this variant is not verified.

## Project layout and sources

- `src/` — shared logic for processing the results and the complaints.
- `src/trusted-sites.json` — the base list of trusted and dangerous domains.
- `extension/` — the extension and the browser settings.
- `native/` — the local handler, the installer and the models.
- `userscript/` — the variant for a userscript manager.
- `test/` — tests and small test pages.
- `build.mjs`, `build-artifacts.mjs` — the extension build and the ready-made archives.

The `dist/` builds, the dependencies, the virtual environment and the machine settings are generated locally and are not part of Git.

The project is based on [Ibit-to/google-unlocked](https://github.com/Ibit-to/google-unlocked). The models and the recognition settings come from [Free AI ReCaptcha Solver by Raptor](https://github.com/CaptchaRaptor/captchaplugin); their MIT license is kept in [native/models/LICENSE](native/models/LICENSE).
