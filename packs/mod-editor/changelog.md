# Mod Editor for REDnode changelog

What changed in each release of the Mod Editor pack, for its Nexus page and its GitHub release. The same rules as REDnode's own changelog (`docs/changelog.md`): a line under **Unreleased** with each change a player would notice, grouped **New**, **Changed**, **Fixed**, **Other**; before a release, rename **Unreleased** to `## <version> (<date>)`, with the version from `pack.json`. `npm run release:pack` stops if that version has no section. Each released section also has a short Nexus summary under its heading (`<!-- nexus` ... `-->`, one plain line per change, at most 120 characters), as `docs/changelog.md` describes; the release workflow posts it and stops without it.

## Unreleased

## 0.3.2 (2026-12-27)

<!-- nexus
Needs: REDnode 0.85.0 or later
Changed: paths show from your user folder on, so your Windows user name stays out of screenshots
-->

### Changed

- The paths the Mod Editor shows (its status line, the line over the files, the copy question) start at your user folder, as `Documents\REDnode\Mods\...`, so your Windows user name stays out of pictures of it. The full path is in the tooltip of the line over the files.

## 0.3.1 (2026-12-14)

<!-- nexus
Needs: REDnode 0.85.0 or later
New: Edit in Mod Editor in any app's title bar opens that app here at once
-->

### New

- **Edit in a window's title bar** (REDnode 0.85.0 or later): any app's title bar offers **Edit in Mod Editor**, which opens that app here at once. An installed app is copied to `Documents\REDnode\Mods` without the question the Mod Manager's Edit asks, and the status line says the copy now runs instead of the installed one.

### Other

- Needs REDnode 0.85.0 or later.

## 0.3.0 (2026-12-01)

<!-- nexus
Needs: REDnode 0.80.0 or later, game 2.5
New: API Docs: search REDnode's calls and the game's API, with signatures, examples and REDnode's notes
New: F1 or the API Docs button looks up the word at the cursor
New: completion as you type: REDnode's calls after a dot, the game's after api., rednode-app.json's fields
New: hover help: rest the pointer on a name for its signature and description
-->

### New

- **API Docs**, a window of its own: search the `rednode` package (every call with its description, parameters and example) and the game's API (its classes, structs, enums and functions, with the signatures `api` uses, how to call each, and REDnode's notes). Type part of a name, or a name with a dot to look inside it (`world.sp`, `PlayerPuppet.Get`). Type names in a signature open their entry; **Back** (Alt+Left) goes back; **Copy link** copies the entry's page on the docs site.
- **F1** in the Mod Editor, or its new **API Docs** button, looks up the word at the cursor (`world.spawn`, `GameInstance.GetPlayer`) in API Docs.
- **Completion as you type** in the Mod Editor: after a dot, the `rednode` package's calls (`world.sp` offers `spawn` and `spawned`, `game.player.` its calls), each with its signature and a line of its description; after `api.`, the game's functions and the classes with static functions (`api.GameInstance.` lists them); the package's own names as a word starts (Ctrl+Space for one letter). In `rednode-app.json`, its fields, the permission names and the values of `kind`, `anchor`, `hideWith`, `fill` and `isolation`. Nothing is offered inside strings and comments.
- **Hover help**: rest the pointer on a name (`world.spawn`, `api.GetPlayer`, `PlayerPuppet`) for its signature and the start of its description; F1 opens the full entry.

## 0.1.3 (2026-11-30)

<!-- nexus
Needs: REDnode 0.80.0 or later, game 2.5
New: Mod Editor, from REDnode's launcher (F10) or Edit in the Mod Manager: edit a REDnode mod's files in the game
New: errors as you type in JavaScript and JSON, underlined where they go wrong
New: Save runs the change: a running mod restarts and its window reloads; Run and Stop switch it on and off
New: Debug opens a Node mod's debugger in the game; Inspect page opens DevTools for its window
New: the mod's own log, live, under the editor
New: New mod makes a working page app, Node mod, HUD widget or service from a template
New: an installed mod is copied to Documents\REDnode\Mods before editing, so its own files stay as they are
-->

### New

- **Mod Editor**, opened from REDnode's launcher (F10) or with **Edit** on a mod in the Mod Manager: a code editor for a REDnode mod's files (JavaScript, HTML, CSS, JSON), with each mod's files in a tree and open files in tabs.
- Errors as you type: JavaScript and JSON are checked as you type, underlined at the error and named under the log.
- **Save** (Ctrl+S) writes the file and runs the change: a running mod restarts and its open window reloads. **Save all** (Ctrl+Shift+S) saves every changed file.
- **Run** and **Stop** switch the mod on and off. **Debug** restarts it with Node's inspector and opens its debugger in the game once the inspector starts (it waits up to 45 seconds, counting in the status line); **Inspect page** opens DevTools for its window.
- The mod's own log, live, under the editor.
- **New mod**: a page app, a Node mod, a HUD widget or a service, each a working mod from the start, made in `Documents\REDnode\Mods`.
- An installed mod is copied to `Documents\REDnode\Mods` before editing (asked first), and the copy runs instead of it, so the installed files, and EDGEdeck's library, stay as they are.
