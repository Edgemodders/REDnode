---
title: Mod Editor
---

# Mod Editor for REDnode

**Mod Editor for REDnode** is an optional app pack (`packs/mod-editor`, released on its own Nexus page) for writing REDnode mods inside the game: a code editor for a mod's page and its Node mod, with save to run, the debugger a button away, and REDnode's and the game's APIs searchable beside it, with completion as you type. Asked for by the owner on 2026-11-30, to release with the Proton Tools pack.

Status: **planned**. Nothing is built yet.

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
| Release | `"unreleased": true` until its tests pass; released in the same run as Proton Tools, on its own Nexus page (the owner makes it) |

### Phases

Each phase stops for an in-game test.

| Phase | What it builds |
|---|---|
| **ME1 Editor** | A resizable window: the mod's file tree, editor tabs and a log panel. Opens `.html`, `.js`, `.mjs`, `.css`, `.json` and `rednode-app.json`. **Save** writes the file, and hot reload runs it. **New mod** from templates (page app, Node mod, ui builder window, HUD widget, service), in `Documents\REDnode\Mods`. Syntax errors underlined as you type (acorn). In REDnode: the Mod Manager's **Edit** through the `mod-editor` role, and the host calls the editor needs (restart a package, its Debug switch, open its debugger, its log lines) |
| **ME2 API Docs** | A window that searches the game API (classes, functions, enums, with REDnode's notes) and the `rednode` API (every export with its doc comment and example). A hit shows its signature, notes and a link to the full page on the docs site. F1 on a word in the editor opens it there |
| **ME3 Completion** | Completion and hover docs from an index built at pack build time: the `rednode` exports (`world.` then `spawn`, `load`, ...), `api.<Class>.` members, game class and enum names, `rednode-app.json` fields and permissions |
| **ME4 Debug and polish** | **Debug** and **Inspect page** buttons, the mod's own log filtered in the panel, this page as the pack's guide, the Nexus page text and brand images, the in-game test |

### Decisions

| # | Question | Decided |
|---|---|---|
| 1 | Editing an installed mod, whose files may be hardlinks into EDGEdeck's library or be overwritten by its next Nexus update | **Edit** on an installed mod first copies it to `Documents\REDnode\Mods\<id>` (a development folder), and the copy wins. A mod already in a development folder is edited in place |
| 2 | How smart completion is | A built index (ME3). TypeScript's language service (about 20 MB with the game's types) later, only if the index falls short |
| 3 | API docs: a tab or a window | Its own window, also opened with F1 from the editor |
| 4 | Permission | `admin` |
| 5 | Name | Mod Editor for REDnode |
