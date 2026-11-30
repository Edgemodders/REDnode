# Mod Editor for REDnode on Nexus Mods

The source of the Mod Editor pack's own Nexus Mods page, beside REDnode's (`nexus/` at the repo root). **The page is [mod 40125](https://www.nexusmods.com/cyberpunk2077/mods/40125)**, made by the owner on 2026-11-30, with no file yet. Pulled the same day (`nexus.json` has the ids the tool keeps); the live description was Nexus's empty template, so `description.bbcode` here replaces it. REDnode's Release zip workflow keeps the page through `nexus.json`, like the other packs' pages: the pack's first release uploads its zip as the main file and pushes `description.bbcode`.

**Not released yet.** `packs/mod-editor/pack.json` says `"unreleased": true` until its tests pass (docs/mod-editor.md); until then `pack-zip.mjs --all` and the release workflow's Nexus steps leave the pack out. To release it: remove `"unreleased"`, rename **Unreleased** in `packs/mod-editor/changelog.md` to `## <version> (<date>)` with its Nexus summary, fill the placeholders below, and start the Release zip run with **Update Nexus Mods**.

| File | What it is |
|---|---|
| `nexus.json` | The page (40125), how the file is uploaded, and the ids `pull` adds |
| `description.bbcode` | The page's description, in Nexus's BBCode. The release pushes it |
| `brand/banner.png` | 2560 x 640, at the top of the description (loaded from GitHub's `main`) |
| `brand/social.png` | 1280 x 640, for links shared on social sites |
| `brand/nexus.png` | 1280 x 640, the page's primary image: the social layout moved down 55 px, with the top left empty for the EDGEmodders header, which the owner adds by hand. Drawing it again clears the header: add it again after |
| `brand/icon.png` | 256 x 256 |
| `brand/source.html` | What the images are drawn from: the motif is a few lines of a Node mod in the editor |
| `README.md` | This page |

## Before the first release: the placeholders

| In `description.bbcode` | Replace with |
|---|---|
| `Screenshot 1` to `Screenshot 3` (cyan italics) | Upload each picture to the page's Images tab, then replace its line with `[img]<the image's Nexus URL>[/img]`: the editor with a mod open, Debug with the debugger beside it, and Edit in the Mod Manager, taken in the game |

Also check the STATUS box and "What is planned?" against what ships: API Docs (ME2) and completion (ME3) are planned, not built.

## The Nexus form

| Field | Value |
|---|---|
| Mod name | Mod Editor for REDnode |
| Version | The pack's version, from `packs/mod-editor/pack.json` |
| Category | Modders Resources and Tutorials |
| Brief overview | A code editor inside Cyberpunk 2077 for REDnode mods: edit a mod's files, Save to run the change at once, its log live beside it, and its debuggers a button away. New mod starts one from a template. An app pack for REDnode. (255 characters at most) |
| Author | Edgemodders |
| Primary image | `brand/nexus.png`. The banner is already at the top of the description |
| Requirements | REDnode (its Nexus page; note: "0.80.0 or later") |
| Permissions | MIT, as REDnode |
| Tags | Utility, Modders Resources |

## The download

One main file: `Mod-Editor-for-REDnode-<version>.zip` (from the pack's name), laid out like the game folder. It holds only the pack's app, so it never overwrites REDnode's files:

```
red4ext/plugins/REDnode/apps/
  mod-editor/
```

The app's manifest asks for `"requires": { "rednode": ">=0.80.0" }`, the REDnode in `pack.json`. `npm run release:pack -- mod-editor` builds the zip into `native/build/release/`; `-- mod-editor --draft` builds a test zip without the changelog checks (and with the pack unreleased).

## The images

From PowerShell at the repo root, one image per run (Electron fails on a second page in the same run; from Git Bash the run stalled on 2026-11-30):

```powershell
Remove-Item Env:ELECTRON_RUN_AS_NODE -ErrorAction SilentlyContinue
foreach ($j in 'banner=2560x640','social=1280x640','nexus=1280x640','icon=256x256') {
  Start-Process -Wait -NoNewWindow node_modules\electron\dist\electron.exe -ArgumentList 'tools/brand/render.cjs','packs/mod-editor/nexus/brand/source.html','packs/mod-editor/nexus/brand',$j
}
```

## Updating the page

As every page the workflow keeps: `node ../EDGErepo/tools/nexus/nexus.mjs status packs/mod-editor/nexus` shows the live version and whether the description matches; after an edit on Nexus, `node ../EDGErepo/tools/nexus/nexus.mjs pull packs/mod-editor/nexus`, check the diff, commit. A release stops before uploading anything if the live description changed since the last pull.
