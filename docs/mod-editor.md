---
title: Mod Editor
---

# Mod Editor for REDnode

**Mod Editor for REDnode** is an optional app pack (`packs/mod-editor`, released on its own Nexus page) for writing REDnode mods inside the game: a code editor for a mod's page and its Node mod, with save to run, the debugger a button away, and REDnode's and the game's APIs searchable beside it, with completion as you type. Asked for by the owner on 2026-11-30, to release with the Proton Tools pack.

Status: **ME1 passed in game** on 2026-11-30 (laptop, REDnode 0.80.0, Mod Editor 0.1.0, all 9 steps). **Released:** Mod Editor 0.1.3 on 2026-11-30, with REDnode 0.81.0, on [Nexus Mods](https://www.nexusmods.com/cyberpunk2077/mods/40125) and the [GitHub release](https://github.com/Edgemodders/REDnode/releases). **ME2 passed in game** on 2026-12-01 (Windows laptop, REDnode 0.83.0, Mod Editor 0.2.1, all 8 steps; [results](#me2-test-results)); **ME3 passed in game** on 2026-12-01 (Windows laptop, Mod Editor 0.3.0, all 8 steps). **Released:** Mod Editor 0.3.0 on 2026-12-01, with REDnode 0.84.0 (run 46712783956); it still needs REDnode 0.80.0 or later. **Built, awaiting its in-game test:** **Edit in Mod Editor** in every app's title bar, in REDnode 0.85.0 with Mod Editor 0.3.1 ([build](#edit-in-a-title-bar-built), [test](#edit-in-a-title-bar-test)). ME4 is planned.

## Plan (agreed with the owner on 2026-11-30)

### What it reuses

| Need | Already in REDnode |
|---|---|
| The editor | The UI Workbench's CodeMirror 6 bundle (JavaScript, HTML, lint, completion) and acorn, from `tools/ui-tools/build-editor.mjs` |
| Run | Hot reload: a saved file restarts the mod, and a page reloads |
| Debug | A mod's **Debug** switch (Node's DevTools on its worker) and the window debugger (Chromium's DevTools for a page), from O9 |
| The player's own mods | Development folders (#16): a copy there wins over the installed one, marked **DEV** in the Mod Manager. `admin.projectsFolder` makes and watches one under `Documents\REDnode` |
| The Edit button | Roles (#20): a package that says `"provides": ["mod-editor"]` and exports `edit` from its service file answers the Mod Manager's **Edit**. Any editor can provide the role |
| Game API data | `game.d.ts`, generated from `gameapi/2.5/rtti.json`, with `gameapi/notes`, as the MCP tool `gameapi_lookup` reads them (`packages/overlay/gameapi-lookup.js`) |
| rednode API data | The `rednode` package's TSDoc, in its built `.d.ts` files |

### The pack

| | |
|---|---|
| Name | **Mod Editor for REDnode** (the owner's naming: the mod's name first, REDnode for search) |
| Id | `mod-editor`, in `packs/mod-editor` |
| Apps | **Mod Editor** (`mod-editor`) and **API Docs** (`api-docs`) |
| Permission | `admin`, as the UI Workbench has: it changes other packages' files and restarts them |
| Needs | REDnode 0.80.0 or later (the host parts below) |
| Release | Released on 2026-11-30 (pack 0.1.3) in the same run as Proton Tools and REDnode 0.81.0, on its own Nexus page, mod 40125 |

### Phases

Each phase stops for an in-game test.

| Phase | What it builds |
|---|---|
| **ME1 Editor** | A resizable window: the mod's file tree, editor tabs and a log panel. Opens `.html`, `.js`, `.mjs`, `.css`, `.json` and `rednode-app.json`. **Save** writes the file, and hot reload runs it. **New mod** from templates (page app, Node mod, ui builder window, HUD widget, service), in `Documents\REDnode\Mods`. Syntax errors underlined as you type (acorn). In REDnode: the Mod Manager's **Edit** through the `mod-editor` role, and the host calls the editor needs (restart a package, its Debug switch, open its debugger, its log lines) |
| **ME2 API Docs** | A window that searches the game API (classes, functions, enums, with REDnode's notes) and the `rednode` API (every export with its doc comment and example). A hit shows its signature, notes and a link to the full page on the docs site. F1 on a word in the editor opens it there |
| **ME3 Completion** | Completion and hover docs from an index built at pack build time: the `rednode` exports (`world.` then `spawn`, `load`, ...), `api.<Class>.` members, game class and enum names, `rednode-app.json` fields and permissions |
| **ME4 Polish and release** | This page as the pack's guide, the example page, the Nexus page text and brand images, fixes from the tests. (The **Debug** and **Inspect page** buttons and the mod's own log, planned here, came in ME1, since the host calls were there.) |

### Decisions

| # | Question | Decided |
|---|---|---|
| 1 | Editing an installed mod, whose files may be hardlinks into EDGEdeck's library or be overwritten by its next Nexus update | **Edit** on an installed mod first copies it to `Documents\REDnode\Mods\<id>` (a development folder), and the copy wins. A mod already in a development folder is edited in place |
| 2 | How smart completion is | A built index (ME3). TypeScript's language service (about 20 MB with the game's types) later, only if the index falls short |
| 3 | API docs: a tab or a window | Its own window, also opened with F1 from the editor |
| 4 | Permission | `admin` |
| 5 | Name | Mod Editor for REDnode |

## ME1: built

Built on 2026-11-30 in REDnode 0.80.0 with Mod Editor 0.1.0 (pack 0.1.0, unreleased).

| Part | Where | What |
|---|---|---|
| **Edit** in the Mod Manager | `editPackage`, `editorName`, `rednode:apps:edit` in main.js; `editWith` in `appList`; the Mod Manager's details (`manager/app.js`) | Shown for every package not built into REDnode when one installed package provides `mod-editor` (several: the player's choice under Provides). The host switches the editor on if it is off, or brings its window to the front, and calls its service's `edit({ id, name, version, dir, dev, kind })` as REDnode |
| Admin calls | `rednode:tasks:packages`, `:debug`, `:inspect`, `:log` in main.js; preload.js; `admin.packages()`, `setDebug`, `inspect`, `log`, `onLog` in `packages/rednode/src/admin.ts` | For packages the player allowed `admin`. The log: the newest 500 lines, and new lines as `{ event: "mod-log" }` once a page asks (`watchLog`) |
| Restart reloads a page | `rednode:tasks:restart` | `admin.restartTask` also reloads the package's open window, so Save runs a page app's change with hot reload off (players' default) |
| The editor | `packs/mod-editor/apps/mod-editor`: `index.html`, `app.js` | A resizable window (1280 x 780, 760 x 420 at the least): the package list (development copies first), New mod, Save (Ctrl+S), Save all (Ctrl+Shift+S), Run, Stop, Debug, Inspect page; the file tree with New file, Rename, Delete; tabs; the log, live, with a splitter. CodeMirror 6 with JavaScript, HTML, CSS and JSON, the bundle shared with the UI Workbench (`tools/ui-tools/build-editor.mjs` now writes both, and adds CSS). Errors as you type: acorn for JavaScript, `JSON.parse` for JSON |
| Its files | `service.mjs` | `edit`, `takeEdit`, `tree`, `read`, `write`, `trash`, `rename`, `templates`, `create`, `copyToMods`. Only the editor's own page, or REDnode, may call them. Writes only in a development copy, through a temp file; a file never outside its package; deleted files go to the Mods folder's `.trash` |
| New mod | `templates.mjs` | Page app, Node mod, HUD widget, service; each a working package with `"open": true`, made in `Documents\REDnode\Mods\<id>` (written beside it, then moved in whole) |

Checked in the mock game (scratchpad `me1/run.sh`, 24 checks, dev host): Edit offered and answered; the copy asked for and made, the installed files untouched; the tree and the main file; Save writes and the mod restarts with the change (its log line in the editor's log); a syntax error named; ✕ asks with unsaved changes; Debug opens the mod's debugger; New mod makes, finds and runs a page app; another package's call of the editor's files refused.

## ME1 test

REDnode 0.80.0 and the pack's Mod Editor (copied by hand into the game's apps folder, since the pack is not in the player zip), in a loaded save.

1. F10. In the Mod Manager, select **Mod Editor**, allow its **admin** permission, and switch it on. Expect: its window opens, and its status line names the Mods folder, `Documents\REDnode\Mods`.
2. In the Mod Manager, select **Hello mod** (or any mod of yours that is installed). Expect: an **Edit** button with "in Mod Editor". Press it. Expect: the Mod Editor comes to the front and asks to copy Hello mod to the Mods folder.
3. Press **Copy and edit**. Expect: the line under the toolbar says "Development copy" with the Mods folder's path, `mod.mjs` is open, and the Mod Manager shows Hello mod with **DEV**.
4. In `mod.mjs`, change `const VERSION = 'first version';` to `'second version'` and press Ctrl+S. Expect: the status says the mod restarted with the change, and Hello mod's window shows "Mod code: second version".
5. Type `const = ;` on a new line. Expect: a red wavy line there, and "mod.mjs line N: Unexpected token" under the log's head. Delete it again and save.
6. Press **New mod**, choose **Page app**, name it `My first mod`, press **Make it**. Expect: a "My first mod" window opens in the game, the editor shows its `index.html`, and **Run** and **Stop** switch it on and off.
7. Open `app.js` of My first mod, change "Where is V?" handling or any text in `index.html`, press Ctrl+S. Expect: its window reloads with the change.
8. In the Mod Editor, open Hello mod again from its list and press the Mod Editor's own **Debug** button, at the top right of its toolbar (not the Mod Manager's Debug switch, which only turns Debug on). Expect: the status line counts while the mod restarts, then the Node debugger opens in the game by itself. Press **Debug off** in the Mod Editor: the debugger closes and the mod runs as before.
9. Make a change, don't save, and press the Mod Editor's ✕. Expect: it asks first; **Keep editing** keeps it open.

After the test, delete `Documents\REDnode\Mods\hello-mod` (or keep it: it runs instead of the installed Hello mod until it is deleted).

## ME2: built

Built on 2026-12-01 in Mod Editor 0.2.0 (pack 0.2.0, unreleased). Nothing in REDnode changed: the pack still needs REDnode 0.80.0 or later.

| Part | Where | What |
|---|---|---|
| **API Docs** window | `packs/mod-editor/apps/api-docs`: `index.html`, `app.js` | Resizable (1000 x 680, 640 x 380 at the least). A search field (Enter opens the name it names exactly, else the first hit), a choice of **Everything**, **rednode package** or **Game API**, the hits on the left (a splitter sizes them), the entry on the right. An entry shows its signatures (each with **Copy**), how to call it, its doc or REDnode's notes, parameters, examples (with **Copy**), members, static functions, enum values, parents, and its page on the docs site with **Copy link** (no page opens a browser from the game). Type names in a signature and names in a doc open their entry; **Back** and Alt+Left go back. The last search and entry are kept in the page's localStorage |
| Its service | `service.mjs` | `search(query, { source, limit })`, `entry(id)`, `lookup(word)`, `show(word)`, `takeShow()`, `info()`, `prepare()`. All read only, so any package may call them. Ranks exact names, then starts, then word starts, then contains; a dotted query looks inside one name (`world.sp`, `PlayerPuppet.Get`, `api.GameInstance.`); two letters search names of types only. About 10 to 30 ms a search |
| The rednode API | `rednode-api.mjs`, built by `tools/mod-editor/api-index.mjs` (`npm run mod-editor:index`) | The `rednode` package read by TypeDoc, the reader of the docs site's API reference, so each entry's link is TypeDoc's own page and anchor: 1,209 entries for REDnode 0.83.0 (`world.spawn`, `game.player.addItem`, `SpawnOptions.position`, ...), with signatures, doc comments, parameters and examples; 307 KB. `npm run release:pack` warns when it was built for another REDnode |
| The game API | Read by the service at the first search from the copy REDnode ships: `resources/gameapi/game.d.ts` and `notes` beside the SDK (in a development host, `packages/rednode/dist/generated` and `gameapi/notes`) | The signatures `api` uses, read in about 0.1 s: 17,694 types and 54,250 functions on game 2.5. Classes and structs by their script name with the native one beside it, methods, fields, static functions as `api.<Class>.Name(...)`, globals as `api.Name(...)`, enum values, and links to the game reference's pages. `GameInstance.GetPlayer`, as scripts write it, finds the global `GetPlayer` |
| F1 | The Mod Editor's `openDocs` (app.js), its **API Docs** button | The name under the cursor with what leads to it through dots (`world.spawn`, `api.GameInstance.GetPlayer`), or the selection. The Mod Editor switches API Docs on (`admin.setOpen`) and calls its `show`; the window opens on the entry that name names, else on a search for it |
| The examples site | `tools/examples/build.mjs` | Files over 100 KB (the editor bundle, the index) are linked on an app's example page, not shown |

Checked outside the game: plain Node, scratchpad `me2/plain.mjs` (28 checks: search ranks, dotted search, entries of every kind, links, lookup, show); the mock game, scratchpad `me2/run.sh` (22 checks on the dev host and on the packaged 0.83.0 host: F1 on `world.spawn` in a mod's file opens API Docs there, its signature, example and link, a type link and Back, the game API read where the host keeps it, `PlayerPuppet` with notes, 411 methods and its parents, `GameObject` with its native name and 54 static functions, `GameInstance.GetPlayer`, the rednode-only choice, the API Docs button).

Unverified until the test: whether F1 reaches a page in the game (Ctrl+S does), and how it feels to read at the game's resolution.

## ME2 test

REDnode 0.80.0 or later and the pack's two apps, Mod Editor 0.2.0 and API Docs 0.2.0, copied by hand into the game's apps folder (the pack is not in the player zip), in a loaded save. The Mod Editor keeps its **admin** permission from ME1; API Docs needs none.

1. F10. Open the Mod Editor and open any mod of yours (Hello mod's development copy from ME1 will do). Put the cursor inside a `rednode` call's name, such as `on` in `game.on` or `window` in `ui.window`, and press **F1**. Expect: the **API Docs** window opens on that call's entry: its signature, description and, for most calls, an example. If F1 does nothing, press the Mod Editor's **API Docs** button instead and say so.
2. In API Docs, press a yellow type name in the signature (such as `SpawnOptions`). Expect: its entry opens with its properties. Press **◀ Back** (or Alt+Left). Expect: the call again.
3. Type `PlayerPuppet` in the search and press Enter. Expect: the game's PlayerPuppet: "class", REDnode's notes, its parents ("Extends ScriptedPuppet < ..."), its methods (over 400) and static functions. The status line names the game's types and functions it read.
4. Press any method in PlayerPuppet's list. Expect: its signature as `api` takes it, and a **Call it** line.
5. Search `GameInstance.GetPlayer`, then `gamedataQuality`. Expect: the global function `api.GetPlayer` (as scripts write it, after GameInstance), then the enum with its values (Common, Rare, Legendary and the rest).
6. Pick **rednode package** in the choice beside the search and type `player`. Expect: only rednode results (`game.player`, `game.player.position`, ...). Pick **Everything** again.
7. On any entry, press **Copy link** at the bottom, and paste it into a browser outside the game (or into the Mod Editor). Expect: the docs site's page for that entry.
8. Drag the API Docs window's corner to resize it, and the line between the list and the entry. Close API Docs and open it again from the launcher. Expect: it opens on the last search and entry.

### ME2 test: results

**Passed** on 2026-12-01 on the Windows laptop (REDnode 0.83.0), all 8 steps, F1 included. Step 7 first showed `gamedataQuality` with 15 "methods" named undefined: the service put an enum's values into its member list as well as its values list. Mod Editor 0.2.1 (pack 0.2.1) lists only the values, and the retest passed. **ME2 is done**; next for the pack, ME3 Completion.

## ME3: built

Built on 2026-12-01 in Mod Editor 0.3.0 and API Docs 0.3.0 (pack 0.3.0, unreleased), at the owner's word to build it before REDnode's next release. Nothing in REDnode changed: the pack still needs REDnode 0.80.0 or later.

| Part | Where | What |
|---|---|---|
| The data, shared | `api-docs/apidata.mjs` (was API Docs' service.mjs, moved with git) | Search, entries and lookup as before, plus `complete(request)` and `hover(word)`. Plain functions with no service of their own: API Docs' `service.mjs` wraps them, and the Mod Editor's service imports the file from beside it in the same pack |
| Completion | `complete` | After a dot: the `rednode` package's members (`world.sp`, `game.player.`, `ui.`, `pkg.`), each with its signature as detail and its doc's first paragraph as info. After `api.`: the game's global functions and the classes with static functions; after `api.<Class>.` that class's static functions. A word's start (two letters, or one with Ctrl+Space): the package's own lower-case names (`world`, `game`, `ui`, ...). An unknown chain answers nothing, so CodeMirror's own completion (local names, keywords) stays |
| The manifest | `rednode-app.json` in `complete`; `manifest` in the index | Its 26 fields with type and a line each; inside `"permissions": [` the names, `keys:<service>` included; the values of `hideWith`, `kind`, `anchor`, `fill` and `isolation`. The permission, `hideWith` and `anchor` lists are read from the host's `main.js` by `tools/mod-editor/api-index.mjs`, so they follow it |
| Hover help | `hover`; the Mod Editor's `hoverHelp` | The name under the pointer with what leads to it through dots, looked up as F1 does: its signatures, a call line for a game function, the doc's first part, and "F1: the full entry in API Docs". In scripts and pages' scripts, not in strings or comments |
| The editor | `mod-editor/app.js` (`assistFor`, `completionSource`, `inCode`, `nameAt`); `mod-editor/service.mjs` (`complete`, `hover`, loading `../api-docs/apidata.mjs` at the first ask) | Completion in `.js`, `.mjs`, `.cjs`, `.ts`, a page's scripts and `rednode-app.json`; nothing inside strings and comments (the syntax tree, `Script` as an ancestor). Without API Docs beside it the editor works as before |
| The bundle | `tools/ui-tools/editor-entry.mjs` | Exports `hoverTooltip`, `syntaxTree`, `startCompletion`, `currentCompletions`, `completionStatus` too (the UI Workbench's copy gains them; nothing there uses them) |

Found on the way: a completion source made anew at each ask of CodeMirror's language data never shows its list. CodeMirror matches a result to its source by identity, so it discarded each result and asked again every 110 ms, the list "pending" for good. The source is now made once per file.

Checked outside the game: plain Node, scratchpad `me3/plain.mjs` (23 checks: every completion kind, the manifest's, hover on rednode and game names, nothing for an unknown chain or name); the mock game, scratchpad `me3/run.sh` (11 checks on the dev host and on the packaged 0.83.4 host: `world.sp` offers spawn and spawned with signatures and the info panel, Enter takes the first, `api.GameInstance.GetTra` the game's statics, nothing in a comment or a string, hover on `spawn`, the permissions in `rednode-app.json`); ME2's checks again after the move (29 and 23, both hosts).

Unverified until the test: how the list and the hover look and feel at the game's resolution, and whether typing in the game (keys through the plugin) opens the list as in the mock.

## ME3 test

REDnode 0.80.0 or later (0.83.4 on the laptop) and the pack's two apps, Mod Editor 0.3.0 and API Docs 0.3.0, copied over 0.2.x in the game's apps folder, in a loaded save. The Mod Editor keeps its **admin** permission.

1. F10. In the Mod Editor, open any mod of yours (Hello mod's copy will do) and its `mod.mjs`. On a new line type `world.sp`. Expect: a list under the cursor with `spawn` and `spawned`, each with its signature beside it, and beside the list the first line of the selected one's description. Press Enter. Expect: `world.spawn`.
2. On a new line type `game.player.`. Expect: `addItem`, `teleport`, `position` and the rest. Press Esc.
3. On a new line type `api.GameInstance.GetTra`. Expect: `GetTransactionSystem` (and `GetTrafficSystem`) with the game's signature. Then `api.GetPla`: `GetPlayer` among the game's functions.
4. Type `// world.` and then `"world.`. Expect: no list in a comment or a string.
5. Type `wo` on a new line. Expect: `world`. Delete it, type `w` and press Ctrl+Space. Expect: `world` again.
6. Rest the pointer on `spawn` in a `world.spawn` line for half a second. Expect: a box above it with `world.spawn`, its signature and the start of its description, ending with "F1: the full entry in API Docs". Do the same on `GetPlayer` in `api.GetPlayer`: the game's signature and a call line.
7. Open `rednode-app.json`. Inside the object type `"perm` and pick `permissions`. Then inside `"permissions": [` type `"`. Expect: the permission names (`admin`, `saves`, `keys:anthropic` and the rest), each with what it allows beside the list. Undo your changes, or don't save.
8. Delete the test lines from `mod.mjs` (or don't save), and close the Mod Editor (it asks about unsaved changes: **Close and lose them**).

**Result**: **passed** on 2026-12-01 on the Windows laptop (REDnode 0.83.4, Mod Editor 0.3.0), all 8 steps. **ME3 is done.**

## Edit in a title bar: built

Asked for by the owner on 2026-12-01, after the 0.84.0 release: an **Edit** item in every REDnode app's title bar that copies the app and opens it in the Mod Editor at once. Built the same day in REDnode 0.85.0 with Mod Editor 0.3.1 (pack 0.3.1, unreleased; it now needs REDnode 0.85.0 or later).

| Part | Where | What |
|---|---|---|
| The flag | `editWithFor` and `windowInfo`'s `editWith` in main.js | The editor's name ("Mod Editor") when a package provides `mod-editor` and the window's package is neither built into REDnode (launcher, Mod Manager, Mod log, Console, prompts, pins) nor the editor itself; else null. Sent again to every window when a rescan finds an editor installed or removed |
| The action | `rednode:app:action` `edit` in main.js | Refused when the flag is null; else `editPackage(id, { copy: true })`, the Mod Manager's own path: the editor is switched on or brought to the front, and its service's `edit` gets `copy: true` |
| The menu item | `actions()` in `packages/ui/src/rednode-ui.js` | **Edit in Mod Editor**, with the kit's pencil icon, after Reset position and before Debug, so it is in the ⋯ menu when the window has three actions before it (most do: Roll up, Pin to HUD, Key binding). Every `rn-window` of the page offers it, as with the key; the `no-edit` attribute leaves it out |
| The editor | `openEdit` and `openPackage(p, { copyNow })` in `mod-editor/app.js` | With `copy`, an installed package is copied to `Documents\REDnode\Mods` without the question the Mod Manager's Edit asks. The status line says the copy now runs instead of the installed one, and how to go back. A development copy opens as before |

Checked in the mock game, scratchpad `te/run.sh` (16 checks, dev host and the packaged 0.85.0 host): an installed page app (the UI kit sample) offers "Edit in Mod Editor" and `editWith`; the Mod Manager and the Mod Editor's own window offer none, and the action is refused for the Mod Manager; running it opens the editor, copies the app with no question, opens the copy and says the copy runs instead; the copy's window offers Edit too and opens it with no question; one copy only. ME1's check (24) passes as before: the Mod Manager's Edit still asks.

## Edit in a title bar: test

REDnode 0.85.0 deployed, and Mod Editor 0.3.1 in the game's apps folder, in a loaded save. The Mod Editor keeps its **admin** permission. Use the **UI kit** sample (in the player zip); if `Documents\REDnode\Mods\kit` exists from an earlier test, delete it first.

1. F10. In the Mod Manager, switch **UI kit** on. In its window's title bar, open **⋯**. Expect: **Edit in Mod Editor** with a pencil, below Reset position (if shown).
2. Press it. Expect: the Mod Editor opens (or comes to the front) with no question, its status line says "Copied UI kit to ...\Documents\REDnode\Mods\kit: your copy runs now instead of the installed one", and `index.html` is open. In the Mod Manager, UI kit has the DEV tag.
3. In the Mod Editor's `index.html`, change `title="UI kit // O2"` to `title="UI kit // edited"` and press **Save**. Expect: the UI kit window reloads with the new title.
4. In the UI kit window's ⋯, press **Edit in Mod Editor** again. Expect: no question, and the editor still shows the copy.
5. Open ⋯ in the Mod Manager, the launcher, the Mod log and the Mod Editor itself. Expect: no Edit in any of them.
6. In the Mod Manager, select **Hello mod** and press its **Edit** button. Expect: the Mod Editor still asks before copying, as before. Press **Only read it**.
7. Close the game, delete `Documents\REDnode\Mods\kit` in File Explorer, and start the game again. Expect: UI kit is the installed one again (no DEV tag, its old title).

### Edit in a title bar: results

Run by the owner on 2026-12-07 on the dev PC (REDnode 0.88.0, Mod Editor 0.3.1). **Passed, all 7 steps**: Edit in Mod Editor in UI kit's ⋯, the copy made and opened with no question, a saved title change shown at once, no second question, no Edit on REDnode's own windows or the editor, the Mod Manager's Edit still asking, and the installed UI kit back once the copy was deleted.

## Notes: the Mod Editor with the UI Workbench (not planned)

Raised by the owner on 2026-11-30: is there a preview, and should the Mod Editor and the UI Workbench work together? The owner agrees in principle but wants to use both tools in the game first, so nothing here is planned yet and it may change after that.

- **Preview:** none is needed. A saved change runs at once and the mod's own window, HUD widget or ink panel shows on screen beside the editor, drawn by the game. A simulated preview, like the docs site's, would only copy that worse in the game; it might suit editing outside the game later (REDcode).
- **Two tools, linked, not merged:** each pack works alone, and the links show only when both are installed.
  - The UI Workbench keeps what only it does: Inspect, Pick, To source, Try.
  - It hands writing to the Mod Editor: To source and New project open in it, and each project gets **Open in Mod Editor**, through the `mod-editor` role (a host call for `admin` packages, like the Mod Manager's Edit). Its own Edit tab would retire once the Mod Editor covers it, so no file has two editors.
- **The Mod Editor learns ink markup:** `ink.check` and `ink.markupTags` for `.ink.html` files, as the Workbench has, and a **Native UI panel** template in New mod (the Workbench's starter project).
- **Pick to the line:** a widget picked in the game that the player's own mod drew opens its `.ink.html` at the line that made it. Unverified: whether the markup reader can keep line numbers through to the drawn widgets.
- **Layout helps instead of a preview pane:** **Side by side** (the editor snaps to the left of the screen) and **Peek** (a key hides the editor until pressed again).

If taken up, this would be a phase ME5, before the first release or as an update after it, with small changes to the UI Workbench in the UI Tools pack.
