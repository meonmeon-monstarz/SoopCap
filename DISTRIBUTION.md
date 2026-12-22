# Distributing SoopCap without looking like malware

## Why the store is the only real option
- Since 2014, Chrome on Windows refuses to install `.crx` files from outside the store, so a self-signed `.crx` won't even install.
- A zip loaded with "Load unpacked" makes Chrome warn on every launch that developer-mode extensions are on, and antivirus software and users both treat that as suspicious.
- A store listing is reviewed and signed by Google. It installs in one click and updates automatically, and the "Available in the Chrome Web Store" label is what builds trust.

## Recommended setup
1. **Chrome Web Store** (one-time $5 developer registration)
   - Visibility: **Unlisted** for friends or a channel (link only), or **Public**.
   - Upload `dist/soopcap-<ver>.zip` (built with `scripts/package.ps1`).
   - Copy the description, permission justifications and data-use answers from `store/listing.md`.
   - Review usually takes 1–3 business days. Minimal permissions and no remote code speed it up.
2. **Microsoft Edge Add-ons** (free): upload the same zip. This covers Edge users, and Whale/Chrome users can install from there too.
3. **Public GitHub repository**: the source, `PRIVACY.md` (the privacy policy URL the store asks for), and Releases with the zip plus its `.sha256`. Anyone can then check that the store version matches the source.

## What is already in place to avoid looking malicious
- **Minimal permissions:** `storage`, `downloads`, `scripting` (re-attaches to open SOOP tabs after an update), `offscreen` (blob URLs for large downloads), `declarativeNetRequestWithHostAccess` (sets the Referer on SoopCap's own requests to SOOP's Clip API, nothing else), and SOOP domains only. No `<all_urls>`, `tabs`, `cookies` or `webRequest`.
- **Code:** no external network requests and no remote code. Bundled libraries are readable and not minified (mp4-muxer MIT, Pretendard OFL).
- **Not presented as SOOP's own product:**
  - The name and description say "비공식" (unofficial).
  - The icon is our own, not SOOP's logo.
  - The privacy policy states it isn't affiliated with SOOP.
- **Store-ready package:** the zip uses forward-slash paths, which the store requires, and comes with a checksum.

## Release checklist
1. Bump `version` in `extension/manifest.json`.
2. Run `powershell -ExecutionPolicy Bypass -File scripts\package.ps1`.
3. Upload the new zip in the store dashboards.
4. Create a GitHub Release and attach the zip and `.sha256`.

## Automatic Chrome Web Store releases (GitHub Actions)

Store listing: https://chromewebstore.google.com/detail/fchdnajblnlaaajfbegonbhfpggokejh

Pushing a version tag runs [.github/workflows/release.yml](.github/workflows/release.yml), which:
1. checks that the tag equals `version` in `extension/manifest.json`,
2. builds the zip and its `.sha256`,
3. uploads the zip to the store and submits it for review (Chrome Web Store API v2, via `scripts/cws-publish.mjs`),
4. creates the GitHub Release with both files.

Google still reviews every version. If a version adds a permission, enter its justification in the Developer Dashboard before (or right after) tagging.

### One-time setup
1. **Google Cloud**: https://console.cloud.google.com → create or select a project → search **Chrome Web Store API** → **Enable**.
2. **Service account**: IAM & Admin → [Service accounts](https://console.cloud.google.com/iam-admin/serviceaccounts) → **Create service account** (any name, e.g. `soopcap-publisher`). You don't need to add any roles.
3. **JSON key**: open the service account → **Keys** → **Add key** → **Create new key** → **JSON**. A `.json` file downloads. Treat it like a password and never commit it.
4. **Give it store access**: [Developer Dashboard](https://chrome.google.com/webstore/devconsole) → **Account** → add the service account's email (`…@….iam.gserviceaccount.com`). A publisher can only have one service account.
5. **GitHub secret**: repo → Settings → Secrets and variables → Actions → **New repository secret**. Name it `CWS_SA_KEY` and paste the **entire contents** of the JSON file.
6. **Check**: Actions → **Release** → **Run workflow**. (Release only shows up once the workflow file is pushed to `main`.) The "check-credentials" job should print `Credentials OK`. Then you can delete the downloaded JSON file.

Your Google account also needs 2-Step Verification turned on to publish updates.

### Releasing a new version
Step-by-step guide with screenshots: [docs/release/RELEASING.md](docs/release/RELEASING.md). In short:
```
# 1. bump "version" in extension/manifest.json, commit, push
git tag v1.0.1
git push origin v1.0.1
```
