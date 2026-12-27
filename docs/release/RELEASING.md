# Releasing a new version

Pushing a tag like `v1.0.1` makes GitHub build the zip, upload it to the Chrome Web Store, submit it for review, and create a GitHub Release. Nothing is published until you push the tag.

Use a new version number every time. The store refuses a number it has already received.

**Before you start, follow the release sequence and checklist in [TESTING.md](TESTING.md).** This page covers its steps 2, 6 and 7.

## 1. Change the version number

Open `extension/manifest.json` and change the `version` line, then save (`Ctrl+S`):

```json
  "version": "1.0.1",
```

Use `1.0.1` for fixes, `1.1.0` for new features, and `2.0.0` for big changes.

## 2. Commit and push the change (VS Code)

1. Open **Source Control** with `Ctrl+Shift+G`, or the branch icon in the left bar.
2. Type a message in the box, for example `v1.0.1: fix …`.
3. Click **Commit**. If VS Code asks whether to stage all changes, choose **Yes**.
4. Click **Sync Changes**.

## 3. Create and push the tag (VS Code)

1. Press `Ctrl+Shift+P`, type **Git: Create Tag**, and press Enter.
2. Type the tag name: `v` plus the exact manifest version, for example `v1.0.1`. Press Enter.
3. If it asks for a message, just press Enter.
4. Press `Ctrl+Shift+P` again, type **Git: Push Tags**, and press Enter.

Sync Changes doesn't push tags, so you need step 4.

**Terminal alternative** for steps 3 and 4:
```
git tag v1.0.1
git push origin v1.0.1
```

## 4. Watch the run

Go to the repo's **Actions** tab and choose **Release** in the left sidebar. Your run appears at the top, named after your commit. A yellow dot means it's running, which takes about 30 seconds. A green check means it's done.

![Actions → Release, with the tag's run at the top](4-actions.png)

## 5. If it fails

Click the run, then the **release** job on the left, to see which step failed.

![A run's page; the release job is on the left](5-run.png)

| Failed step | Cause | Fix |
|---|---|---|
| Check tag matches manifest version | The tag and `manifest.json` disagree | Delete the tag (below), fix one of them, then tag again |
| Upload and submit to Chrome Web Store: "invalid_grant" or 401/403 | Store credentials | Check the `CWS_SA_KEY` secret and that the service account is still listed in Dashboard → Account |
| Upload and submit to Chrome Web Store: version already exists | That version number was used before | Bump the version again |
| Upload and submit to Chrome Web Store: 400 "does not meet the requirements" (INVALID_ITEM_METADATA) | The new version was **uploaded**, but the dashboard is missing something, usually the reason for a newly added permission | Open the Developer Dashboard → **Privacy** tab, fill in what it asks for, save, then click **Submit for review**. No need to re-tag. Then create the GitHub Release by hand: `gh release create vX.Y.Z dist/soopcap-X.Y.Z.zip dist/soopcap-X.Y.Z.zip.sha256 --generate-notes` (build the zip with `scripts\package.ps1`) |

**To delete a tag** so you can reuse it after a fix:
```
git tag -d v1.0.1
git push origin :refs/tags/v1.0.1
```
If a GitHub Release was already created for it, delete that too on the Releases page.

## 6. Check the result

On the repo's **Releases** page, the new version shows the store zip and its checksum.

![The release page with the zip](6-release.png)

In the [Developer Dashboard](https://chrome.google.com/webstore/devconsole), the item shows **Pending review**. Google's review usually takes a few hours to a couple of days. When it passes, users get the update automatically.
