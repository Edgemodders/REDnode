# Proton Tools for REDnode on Nexus Mods

The source of the Proton Tools pack's own Nexus Mods page, beside REDnode's (`nexus/` at the repo root). **The page is [mod 40102](https://www.nexusmods.com/cyberpunk2077/mods/40102)**, made by the owner on 2026-11-29, with no file yet. Still to do, on a machine with EDGErepo checked out: `node ../EDGErepo/tools/nexus/nexus.mjs pull packs/proton-tools/nexus` adds the ids the tool keeps (`mod`, `pulled`) and the page's live description; merge it with `description.bbcode` here, check the diff, commit. REDnode's Release zip workflow then keeps the page through `nexus.json`, like Sound Tools' and UI Tools' pages: the pack's first release uploads its zip as the main file and pushes `description.bbcode`.

**Not released yet.** `packs/proton-tools/pack.json` says `"unreleased": true`, and the work lives on the `proton` branch until it passes in game; until then `pack-zip.mjs --all` and the release workflow's Nexus steps leave the pack out. To release it: merge to main, remove `"unreleased"`, rename **Unreleased** in `packs/proton-tools/changelog.md` to `## <version> (<date>)`, fill the placeholders below, and start the Release zip run with **Update Nexus Mods**.

| File | What it is |
|---|---|
| `nexus.json` | The page (40102), how the file is uploaded, and the ids `pull` adds |
| `description.bbcode` | The page's description, in Nexus's BBCode, with the full Proton setup for REDnode (Linux players land here). The release pushes it |
| `brand/banner.png` | 2560 x 640, at the top of the description (loaded from GitHub's `main`, so it shows once the branch is merged) |
| `brand/social.png` | 1280 x 640, for links shared on social sites |
| `brand/nexus.png` | 1280 x 640, the page's primary image: the social layout moved down 55 px, with the top left empty for the EDGEmodders header, which the owner adds by hand. Drawing it again clears the header: add it again after |
| `brand/icon.png` | 256 x 256 |
| `brand/source.html` | What the images are drawn from: the motif is the Paths tab, the prefix's drives with their Linux folders |
| `README.md` | This page |

## Before the first release: the placeholders

| In `description.bbcode` | Replace with |
|---|---|
| `Screenshot 1` to `Screenshot 3` (cyan italics) | Upload each picture to the page's Images tab, then replace its line with `[img]<the image's Nexus URL>[/img]`: the Check, Paths and Logs tabs, taken in the game under Proton |

Also check the description's Questions on REDbridge against what has shipped: it says Get REDbridge needs the next REDnode release (the fix on the `proton` branch).

## The Nexus form

| Field | Value |
|---|---|
| Mod name | Proton Tools for REDnode (or as the owner names the page) |
| Version | The pack's version, from `packs/proton-tools/pack.json` |
| Category | Utilities |
| Brief overview | REDnode on Linux: set up Cyberpunk 2077's mods under Proton, then check the setup from inside the game, find every file in its Windows and Linux form, and read the logs. An app pack for REDnode. (255 characters at most) |
| Author | Edgemodders |
| Primary image | `brand/nexus.png`. The banner is already at the top of the description |
| Requirements | REDnode (its Nexus page; note: "0.75.0 or later") |
| Permissions | MIT, as REDnode |
| Tags | Utility, Linux |

## The download

One main file: `REDnode-Proton-Tools-<version>.zip`, laid out like the game folder. It holds only the pack's app, so it never overwrites REDnode's files:

```
red4ext/plugins/REDnode/apps/
  proton-tools/
```

The app's manifest asks for `"requires": { "rednode": ">=0.75.0" }`, the REDnode in `pack.json`. `npm run release:pack -- proton-tools` builds the zip into `native/build/release/`; `-- proton-tools --draft` builds a test zip without the changelog checks (and with the pack unreleased).

## The images

From the repo root, one image per run (Electron fails on a second page in the same run):

```bash
unset ELECTRON_RUN_AS_NODE
for j in banner=2560x640 social=1280x640 nexus=1280x640 icon=256x256; do
  node_modules/electron/dist/electron.exe tools/brand/render.cjs packs/proton-tools/nexus/brand/source.html packs/proton-tools/nexus/brand $j
done
```

On Linux without Electron, headless Chrome draws the same (how the first images were made, 2026-11-29):

```bash
cd packs/proton-tools/nexus/brand
for j in banner=2560,640 social=1280,640 nexus=1280,640 icon=256,256; do
  google-chrome --headless=new --disable-gpu --hide-scrollbars --force-device-scale-factor=1 --virtual-time-budget=4000 \
    --window-size=${j#*=} --screenshot="$PWD/${j%%=*}.png" "file://$PWD/source.html?kind=${j%%=*}"
done
```

## Updating the page

As every page the workflow keeps: `node ../EDGErepo/tools/nexus/nexus.mjs status packs/proton-tools/nexus` shows the live version and whether the description matches; after an edit on Nexus, `node ../EDGErepo/tools/nexus/nexus.mjs pull packs/proton-tools/nexus`, check the diff, commit. A release stops before uploading anything if the live description changed since the last pull.
