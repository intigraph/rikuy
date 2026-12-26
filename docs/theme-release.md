# Theme releases

A theme release is a small folder of static files. Each page copies the folder into
its own source, serves it from its own origin and pins its digest. No page loads the
theme from another site. A page needs only its own server, not the internet.

`scripts/package-theme.mjs` builds and checks releases. It uses Node 22 or newer and
nothing else. It does not publish, tag or deploy.

## What is in a release

```text
<version>-<first 12 characters of bundle>/
  manifest.json
  tokens.css  tokens.json  tokens-alt.css  theme.css
  fonts.css  fonts/*.woff2  fonts/*.txt        only when the theme has fonts
rikuy-theme-<version>-<first 12 characters of bundle>.tar
```

The `.tar` holds the same folder. It is not compressed, so its bytes do not depend on a
compression library. Owner, mode, time and order are fixed.

`manifest.json` has these fields:

| Field | Meaning |
|---|---|
| `schema`, `name` | `rikuy-theme/1` and `rikuy-theme` |
| `version` | the version given to the build |
| `bundle` | SHA-256 over the file list and the styles |
| `styles` | the stylesheets a page links, in this order |
| `files` | `path`, `bytes` and `sha256` of every other file, sorted by path |

`bundle` is the SHA-256 of `{"files": ..., "styles": ...}` as JSON with sorted keys and
no spaces. It does not cover `version`, so a pin always has both.

`tokens-alt.css` is the optional second palette. It is not in `styles`. A page that
wants it links it last.

## Build

```sh
node scripts/package-theme.mjs build --source web/theme --out <folder> --version <X.Y.Z>
```

The person who approves the release chooses the version. The script has no default and
does not read `package.json`. Building the same source again gives the same bytes.

The build refuses:

- a missing file, or a file it does not know. `README.md`, `starter.html`, `gallery/`
  and `releases/` may be in the source folder and are left out.
- links, and anything that is not a regular file
- CSS that loads something outside the release. `@import "./file.css";` and a quoted
  `url("./fonts/name.woff2")` are accepted when the release has that file. Backslash
  escapes, `data:` addresses and unquoted `url()` are refused.
- a font without a licence text, or one that no stylesheet uses
- a version that is already in the output folder with other bytes

The script cannot judge whether a licence permits copying, or whether a file has
private text in it. A person checks both before the release is approved.

## Start a new page

For a quick preview, open [the starter](../web/starter.html) or the
[component gallery](../web/theme/gallery/index.html) directly in your browser.
For a new page in another project, use a reviewed theme archive or folder.
Run this from the Rikuy checkout with Node 22 or newer. Set `RELEASE` to the
archive or folder path. Get the other four values from the release review.

```sh
node scripts/package-theme.mjs starter --release "$RELEASE" \
  --version "$THEME_VERSION" --bundle "$THEME_BUNDLE" \
  --tag "$RIKUY_TAG" --commit "$RIKUY_COMMIT" --out ../my-page
node scripts/package-theme.mjs verify-lock \
  --lock ../my-page/theme.lock.json --theme ../my-page/theme
```

Use the full 64-character bundle digest and 40-character commit. The command
checks the files against the version and digest. It checks the format of the
tag and commit, so confirm their relationship in the reviewed source first.
The theme version can differ from the Rikuy tag.

The parent directory must exist and `my-page` must be new. Open
`../my-page/index.html` offline. The page links local styles in manifest order,
including fonts when present. Move the whole directory into your project.
It contains the page, a versioned `theme/` folder and `theme.lock.json` with
`previous` set to `null`. Keep the lock in source control.

Replace the sample data and remove or connect the example buttons. They send
nothing. For daylight, uncomment the last stylesheet in the generated head.
Check your final page at phone and desktop widths with the network off.
For existing pages, follow the manual steps below.

## Copy a release into a page

1. Get the release at a reviewed commit, with its `version` and full 64-character
   `bundle` from the release review. Do not take the pin from the copy itself: a
   changed copy can carry a matching changed manifest.
2. Verify the archive or the folder:

   ```sh
   node scripts/package-theme.mjs verify --release <folder or .tar> --version <X.Y.Z> --bundle <sha256>
   ```

   Add `--source web/theme` in a checkout of the release commit to prove that the
   source gives this release.
3. Copy the folder, unchanged and with its full name, to `theme/` beside the page.
   From an archive: `tar -xf <archive> -C <page folder>/theme`.
4. Link the `styles` in order, with relative addresses:

   ```html
   <link rel="stylesheet" href="./theme/<version>-<digest>/tokens.css">
   <link rel="stylesheet" href="./theme/<version>-<digest>/theme.css">
   ```

5. Record the pin in the page's source as `theme.lock.json`:

   ```json
   {
     "schema": "rikuy-theme-lock/1",
     "tag": "rikuy-vX.Y.Z",
     "commit": "<40 hex characters>",
     "version": "<X.Y.Z>",
     "bundle": "<64 hex characters>",
     "previous": null
   }
   ```

6. Run this in the page's own checks:

   ```sh
   node scripts/package-theme.mjs verify-lock --lock theme.lock.json --theme theme
   ```

`verify-lock` checks the files, not the page. The page's own checks must also confirm
that its HTML links exactly the `styles` of the pinned release.

### One origin per page

Every page serves its own copy. Do not link another page's copy: a strict content
policy blocks it, fonts from another origin need extra headers, and one page's outage
or update would change the others.

### A fresh address for changed bytes

The folder name has the version and the digest, so changed files always have a new
address and a browser cannot show an old cached copy for them. Never edit a copied
file and never reuse a folder name. Files unpacked from the archive have a fixed old
date. That is safe only because the address changes, so do not copy them to an address
without the digest.

## Update and roll back

To update, add the new folder next to the old one. In the same change, move the links
and the lock to the new release, and set `previous` to the old `version` and `bundle`.
Keep the old folder until the next update.

To roll back:

```sh
node scripts/package-theme.mjs rollback --lock theme.lock.json --theme theme
```

This verifies the release named in `previous` and prints it. It changes nothing. It
works when the current release is damaged. It never picks another folder: with no
`previous`, or when that release does not verify, it fails.

Then revert the page's update change, which restores the old links and lock together,
and deploy the page in its usual way. Each page rolls back alone.

## Exit codes

| Code | Meaning |
|---|---|
| 0 | done; the result is JSON on standard output |
| 1 | refused; the reason is on standard error |
| 2 | wrong command or a missing option |

## Not covered

- Use while the page's own server is down, or from a `file://` address.
- Proof of who made a release. The pin comes from review of the source commit.
- How the theme looks. The theme has its own tests for that.
