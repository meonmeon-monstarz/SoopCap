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
- **Minimal permissions:** `storage`, `downloads`, `scripting` (re-attaches to open SOOP tabs after an update), `offscreen` (blob URLs for large downloads), and SOOP domains only. No `<all_urls>`, `tabs`, `cookies` or `webRequest`.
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
