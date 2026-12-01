# Save Manager for REDnode on Nexus Mods

The source of the Save Manager pack's own Nexus Mods page, beside REDnode's (`nexus/` at the repo root). **The page is [mod 39757](https://www.nexusmods.com/cyberpunk2077/mods/39757)**, made by the owner on 2026-12-01, with no file yet. Pulled the same day (`nexus.json` has the ids the tool keeps); the live description was Nexus's empty template, so `description.bbcode` here replaces it. REDnode's Release zip workflow keeps the page through `nexus.json`, like the other packs' pages: the pack's first release uploads its zip as the main file and pushes `description.bbcode`.

| File | What it is |
|---|---|
| `nexus.json` | The page (39757), how the file is uploaded, and the ids `pull` adds |
| `description.bbcode` | The page's description, in Nexus's BBCode. The release pushes it |
| `brand/banner.png` | 2560 x 640, at the top of the description (loaded from GitHub's `main`) |
| `brand/social.png` | 1280 x 640, for links shared on social sites |
| `brand/nexus.png` | 1280 x 640, the page's primary image: the social layout moved down 55 px, with the top left empty for the EDGEmodders header, which the owner adds by hand. Drawing it again clears the header: add it again after |
| `brand/icon.png` | 256 x 256 |
| `brand/source.html` | What the images are drawn from: the motif is Save Manager's large icons, a folder and two saves |
| `README.md` | This page |

## Before the first release: the placeholders

| In `description.bbcode` | Replace with |
|---|---|
| `Screenshot 1` to `Screenshot 3` (cyan italics) | Upload each picture to the page's Images tab, then replace its line with `[img]<the image's Nexus URL>[/img]`: All saves as large icons, a folder in Details with a column sorted, and Save here's name dialog, taken in the game |

## The Nexus form

| Field | Value |
|---|---|
| Mod name | Save Manager for REDnode |
| Version | The pack's version, from `packs/save-manager/pack.json` |
| Category | Utilities |
| Brief overview | Your Cyberpunk 2077 saves like files in File Explorer: folders of your own, the game's pictures as large icons or a sortable details list, Save here with a name, Load and Delete. The saves stay in the game's folder, untouched. An app pack for REDnode. (255 characters at most) |
| Author | Edgemodders |
| Primary image | `brand/nexus.png`. The banner is already at the top of the description |
| Requirements | REDnode (its Nexus page; note: "0.84.0 or later") |
| Permissions | MIT, as REDnode |
| Tags | Utility, Save Games |

## The download

One main file: `Save-Manager-for-REDnode-<version>.zip` (from the pack's name), laid out like the game folder. It holds only the pack's app, so it never overwrites REDnode's files:

```
red4ext/plugins/REDnode/apps/
  save-manager/
```

The app's manifest asks for `"requires": { "rednode": ">=0.84.0" }`, the REDnode in `pack.json`. `npm run release:pack -- save-manager` builds the zip into `native/build/release/`; `-- save-manager --draft` builds a test zip without the changelog checks.

## The images

From PowerShell at the repo root, one image per run. On 2026-12-01 every capture failed with Chromium's `UnknownVizError` until `--disable-gpu` was added after the job (the script ignores arguments starting with `--`; Chromium reads it):

```powershell
Remove-Item Env:ELECTRON_RUN_AS_NODE -ErrorAction SilentlyContinue
foreach ($j in 'banner=2560x640','social=1280x640','nexus=1280x640','icon=256x256') {
  Start-Process -Wait -NoNewWindow node_modules\electron\dist\electron.exe -ArgumentList 'tools/brand/render.cjs','packs/save-manager/nexus/brand/source.html','packs/save-manager/nexus/brand',$j,'--disable-gpu'
}
```

## Updating the page

As every page the workflow keeps: `node ../EDGErepo/tools/nexus/nexus.mjs status packs/save-manager/nexus` shows the live version and whether the description matches; after an edit on Nexus, `node ../EDGErepo/tools/nexus/nexus.mjs pull packs/save-manager/nexus`, check the diff, commit. A release stops before uploading anything if the live description changed since the last pull.
